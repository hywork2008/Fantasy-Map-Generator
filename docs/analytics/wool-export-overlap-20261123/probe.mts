/**
 * Wool export against the map's own wool needs, by market and month (docs/plan/wool-export.md).
 * At the monthly by-product export step it records each market's wool stock before and after (the
 * difference is the wool sold off the map), its priced demand (`rawGoodDemand`), this month's recipe
 * draws so far, the families' wool shortfall and need, and the wool routes of the families' home
 * weaving with their limits. After the month it adds each market's town workshop stops for Wool
 * Cloth and Wool Blankets.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/wool-export-overlap-20261123/probe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";
import { getWoolExportPortIds } from "../../../src/extensions/economy/generators/woolExport";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 18);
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
const PLANNED = new Set(["Wool Blankets", "Wool Cloth"].map(n => byName.get(n)?.i));

type Row = Record<string, unknown>;
let rows: Map<number, Row> = new Map();
setTickStepObserver({
  enter(label) {
    if (label !== "production:byproductExport") return;
    const ports = getWoolExportPortIds();
    for (const m of getMarkets()) {
      if (!m) continue;
      const g = m.goods?.[wool.i];
      const rtp = (m as any).ruralTextileProduction;
      const routes = (rtp?.homeDiagnostic?.routes ?? [])
        .filter((r: any) => r.inputGoodId === wool.i)
        .map((r: any) => ({
          product: nameById.get(r.productGoodId),
          pass: r.pass,
          primary: r.primary,
          need: r.needLimitLots,
          cash: r.cashLimitLots,
          stock: r.stockLimitLots,
          labor: r.laborLimitLots,
          made: r.producedLots,
          inputStock: r.inputStock
        }));
      rows.set(m.i, {
        i: m.i,
        port: ports.has(m.i),
        price: g?.price ?? 0,
        priceRatio: g ? g.price / (wool.value || 1) : 0,
        stockBefore: g?.stock ?? 0,
        demand: m.rawGoodDemand?.[wool.i] ?? 0,
        drawSoFar: m.rawProcessingUse?.[wool.i] ?? 0,
        homeShort: rtp?.woolShortLots ?? 0,
        homeNeed: rtp?.woolNeedLots ?? 0,
        routes
      });
    }
  },
  exit(label) {
    if (label !== "production:byproductExport") return;
    for (const m of getMarkets()) {
      const row = m && rows.get(m.i);
      if (!row) continue;
      row.stockAfter = m.goods?.[wool.i]?.stock ?? 0;
      row.exported = Math.max(0, (row.stockBefore as number) - (row.stockAfter as number));
    }
  }
});

const snaps: unknown[] = run.state?.snaps ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  rows = new Map();
  await advanceWorld(host, { months: 1 });
  console.log(`month ${month}`);
  const stops: Record<number, Record<string, number>> = {};
  const burgMarket = new Map(
    (getWorldContext().pack.burgs as any[]).filter(b => b?.i && !b.removed).map(b => [b.i, b.market])
  );
  for (const rec of getUrbanCraftCapacityRecords() as any[]) {
    const market = burgMarket.get(rec.burgId);
    if (market == null) continue;
    for (const row of rec.productionDiagnostics?.rows ?? []) {
      if (!PLANNED.has(row.goodId)) continue;
      const key = `${nameById.get(row.goodId) ?? row.goodId}|${row.stage}|${row.primary ?? "ok"}`;
      const t = (stops[market] ??= {});
      t[key] = (t[key] ?? 0) + (row.outputLots || row.count || 0);
    }
  }
  for (const row of rows.values()) row.townStops = stops[row.i as number] ?? {};
  snaps.push({ month, markets: [...rows.values()] });
  await run.save(host, month, { snaps });
}
setTickStepObserver(null);
const s = getMarketSettings();
writeFileSync(
  output,
  JSON.stringify({
    input,
    settings,
    ruralGoodsStockMonths: s.ruralGoodsStockMonths,
    woolExportDomesticMonths: s.woolExportDomesticMonths,
    snaps
  })
);
run.finish();
