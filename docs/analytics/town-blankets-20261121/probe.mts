/**
 * Town blankets and town food budget probe (docs/plan/economy-calibration-standard.md §4 item 3).
 * Runs the map for <months> and, for the last 7 months, records by market and by town:
 * - the town wallet just before and after the monthly food settlement, the town's food need and the
 *   market's retail staple price (the food budget gap is need less wallet / price);
 * - blankets: need, supplied and gaps by buyer, the blanket, wool cloth and wool prices and stocks, and
 *   each town's planning and execution stops for Wool Blankets and Wool Cloth.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/town-blankets-20261121/probe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";
import { getStapleFoodGood } from "../../../src/extensions/economy/generators/foodProduction";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ snaps: unknown[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);

const FOOD_STEPS = new Set(["production:foodConsumption", "food:consumption"]);
const byName = new Map(getGoods().map(g => [g.name, g]));
const nameById = new Map(getGoods().map(g => [g.i, g.name]));
const TRACKED = ["Wool Blankets", "Wool Cloth", "Wool", "Garments", "Wool Garments", "Linen Garments"];
const PLANNED = new Set(["Wool Blankets", "Wool Cloth"].map(n => byName.get(n)?.i));
const liveBurgs = () =>
  (getWorldContext().pack.burgs as any[]).filter(b => b?.i && !b.removed && b.market != null);
let before: Map<number, number> | null = null;
let food: Record<number, { w0: number; w1: number }> = {};
setTickStepObserver({
  enter(label) {
    if (FOOD_STEPS.has(label)) before = new Map(liveBurgs().map(b => [b.i, getHouseholdWealth(b.i)]));
  },
  exit(label) {
    if (!FOOD_STEPS.has(label) || !before) return;
    for (const b of liveBurgs()) food[b.i] = { w0: before.get(b.i) ?? 0, w1: getHouseholdWealth(b.i) };
    before = null;
  }
});

const staple = getStapleFoodGood()!;
const snaps: unknown[] = run.state?.snaps ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  food = {};
  await advanceWorld(host, { months: 1 });
  console.log(`month ${month}`);
  if (month <= months - 7) {
    await run.save(host, month, { snaps });
    continue;
  }
  const world = getWorldContext();
  const rate = world.populationRate ?? 1000;
  const urbanization = world.urbanization ?? 1;
  const stops: Record<number, Record<string, number>> = {};
  for (const rec of getUrbanCraftCapacityRecords() as any[]) {
    for (const row of rec.productionDiagnostics?.rows ?? []) {
      if (!PLANNED.has(row.goodId)) continue;
      const key = `${nameById.get(row.goodId) ?? row.goodId}|${row.stage}|${row.primary ?? "ok"}`;
      const t = (stops[rec.burgId] ??= {});
      t[key] = (t[key] ?? 0) + (row.outputLots || row.count || 0);
    }
  }
  const markets = getMarkets()
    .filter(Boolean)
    .map(m => {
      const goods: Record<string, { price: number; stock: number }> = {};
      for (const name of TRACKED) {
        const g = byName.get(name);
        if (g) goods[name] = { price: m.goods?.[g.i]?.price ?? 0, stock: m.goods?.[g.i]?.stock ?? 0 };
      }
      const blanketBuyers = ((m as any).blanketLedger?.settlementDiagnostics?.buyers ?? []).map((b: any) => ({
        burgId: b.burgId,
        rural: b.rural,
        need: b.need,
        supplied: b.supplied,
        marketPaid: b.marketPaid,
        remainingBudget: b.remainingBudget,
        held: b.priorityAllocatedBudget
      }));
      const c = m.foodLedger?.monthlyConsumption;
      return {
        i: m.i,
        staplePrice: m.goods?.[staple.i]?.price ?? 0,
        urbanFood: c ? { need: c.urbanNeed, supplied: c.urbanSupplied, paid: c.urbanPaid, budgetGap: c.urbanBudgetGap } : null,
        goods,
        blanketBuyers
      };
    });
  const burgs = liveBurgs().map(b => ({
    i: b.i,
    market: b.market,
    port: Boolean(b.port),
    capital: Boolean(b.capital),
    population: (b.population ?? 0) * rate * urbanization,
    wealth: getHouseholdWealth(b.i),
    treasury: b.treasury ?? 0,
    food: food[b.i] ?? null,
    stops: stops[b.i] ?? {}
  }));
  snaps.push({ month, markets, burgs });
  await run.save(host, month, { snaps });
}
setTickStepObserver(null);
writeFileSync(output, JSON.stringify({ input, settings, snaps }));
run.finish();
