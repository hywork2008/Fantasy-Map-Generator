/**
 * Spare town hands against the wool cloth and blanket workshops (why no town turns its spare labour
 * into cloth for other markets). Runs the map for <months> and, for the last <recorded> months,
 * records by town the craft workforce, the work charged and left unused (urbanCraftCapacity.ts),
 * the Wool Cloth / Wool Blankets planning and execution stops; and by market the paid textile
 * commissions and the families' home-weaving wool routes (need, made, limits).
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/town-cloth-labor-20261123/probe.mts <map.fmg> <out.json> <months> [recorded]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets, getOrCreateTextileCommissionTable } from "../../../src/extensions/economy/context/trade";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";

const [input, output, monthsArg, recordedArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 30);
const recorded = Number(recordedArg ?? 6);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ snaps: unknown[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);

const byName = new Map(getGoods().map(g => [g.name, g]));
const nameById = new Map(getGoods().map(g => [g.i, g.name]));
const wool = byName.get("Wool")!;
const PLANNED = new Set(["Wool Blankets", "Wool Cloth", "Garments", "Wool Garments"].map(n => byName.get(n)?.i));

const snaps: unknown[] = run.state?.snaps ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  console.log(`month ${month}`);
  if (month <= months - recorded) {
    await run.save(host, month, { snaps });
    continue;
  }
  const world = getWorldContext();
  const rate = world.populationRate ?? 1000;
  const urbanization = world.urbanization ?? 1;
  const burgById = new Map((world.pack.burgs as any[]).filter(b => b?.i && !b.removed).map(b => [b.i, b]));
  const towns = (getUrbanCraftCapacityRecords() as any[]).map(rec => {
    const b = burgById.get(rec.burgId);
    const stops: Record<string, number> = {};
    for (const row of rec.productionDiagnostics?.rows ?? []) {
      if (!PLANNED.has(row.goodId)) continue;
      const key = `${nameById.get(row.goodId) ?? row.goodId}|${row.stage}|${row.primary ?? "ok"}`;
      stops[key] = (stops[key] ?? 0) + (row.outputLots || row.count || 0);
    }
    return {
      i: rec.burgId,
      market: rec.marketId,
      population: (b?.population ?? 0) * rate * urbanization,
      port: Boolean(b?.port),
      treasury: b?.treasury ?? 0,
      workforce: rec.workforcePoints,
      charged: rec.chargedPoints,
      unused: rec.unusedPoints,
      textile: rec.textilePoints,
      stops
    };
  });
  const commissions = Object.values(getOrCreateTextileCommissionTable() ?? {}).map((c: any) => ({
    market: c.marketId,
    year: c.year,
    month: c.month,
    garments: c.garments,
    blankets: c.blankets,
    serviceSpending: c.serviceSpending,
    laborPoints: (c.jobs ?? []).reduce((n: number, j: any) => n + (j.laborPoints ?? 0), 0)
  }));
  const markets = getMarkets()
    .filter(Boolean)
    .map(m => {
      const rtp = (m as any).ruralTextileProduction;
      const routes = (rtp?.homeDiagnostic?.routes ?? [])
        .filter((r: any) => r.inputGoodId === wool.i && r.pass === "initial")
        .map((r: any) => ({
          product: nameById.get(r.productGoodId),
          primary: r.primary,
          need: r.needLimitLots,
          made: r.producedLots,
          labor: r.laborLimitLots,
          cash: r.cashLimitLots,
          stock: r.stockLimitLots
        }));
      return {
        i: m.i,
        woolPrice: m.goods?.[wool.i]?.price ?? 0,
        woolStock: m.goods?.[wool.i]?.stock ?? 0,
        laborUsed: rtp?.laborUsed ?? 0,
        laborCapacity: rtp?.laborCapacity ?? 0,
        routes
      };
    });
  snaps.push({ month, towns, commissions, markets });
  await run.save(host, month, { snaps });
}
writeFileSync(output, JSON.stringify({ input, settings, snaps }));
run.finish();
