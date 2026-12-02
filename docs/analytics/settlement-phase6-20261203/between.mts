/**
 * Phase 6 of docs/plan/economy/advance-time-economy-pipeline.md: what the rest of the day's systems change between
 * the end of `economy.foodCalendar` (where the month's food used to run) and `food:consumption` (where it runs now).
 * That difference is all the food steps see differently on one calendar month start.
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/settlement-phase6-20261203/between.mts <map.fmg> [months=3]
 */
import { readFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/economyContext";
import { readMoneyBalances } from "../../../src/extensions/economy/generators/moneyBalances";
import { granaryStock } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, monthsArg = "3"] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
if (process.env.FMG_CARAVAN_RAIDS === "off") {
  const sim = host.simulation as { worldSettings?: Record<string, string> };
  sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
}
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const sum = (values: Iterable<number> | undefined) => {
  let total = 0;
  for (const v of values ?? []) total += v || 0;
  return total;
};

/** Population in points, goods in units, money in coin. */
function snapshot(): Record<string, number> {
  const { pack } = getWorldContext();
  const cells = pack.cells as unknown as Record<string, Iterable<number>>;
  const out: Record<string, number> = {
    "pop.rural": sum(cells.pop),
    "pop.rural.maleAdults": sum(cells.maleAdults),
    "pop.rural.femaleAdults": sum(cells.femaleAdults),
    "pop.burg": sum(pack.burgs.map(b => (b?.removed ? 0 : (b?.population ?? 0))))
  };
  const granaries: Record<string, number> = {};
  for (const market of getMarkets()) {
    for (const [id, row] of Object.entries(market.goods ?? {})) out[`stock.${id}`] = (out[`stock.${id}`] ?? 0) + row.stock;
    for (const [id, units] of Object.entries(granaryStock(market.foodLedger))) granaries[id] = (granaries[id] ?? 0) + units;
  }
  for (const [id, units] of Object.entries(granaries)) out[`granary.${id}`] = units;
  for (const [kind, amount] of Object.entries(readMoneyBalances())) out[`money.${kind}`] = amount as number;
  return out;
}

let before: Record<string, number> | null = null;
setTickStepObserver({
  enter(label: string) {
    if (label !== "food:consumption" || !before) return;
    const after = snapshot();
    const { currentYear, currentMonth } = host.simulation;
    console.log(`== ${currentYear}-${currentMonth}-1`);
    for (const key of Object.keys(after)) {
      const d = after[key] - (before[key] ?? 0);
      if (Math.abs(d) > 1e-6) console.log(`  ${key}: ${(before[key] ?? 0).toFixed(3)} -> ${after[key].toFixed(3)} (${d.toFixed(4)})`);
    }
    before = null;
  },
  exit(label: string) {
    if (label === "economy:foodCalendar" && host.simulation.currentDay === 1) before = snapshot();
  }
} as never);
for (let i = 0; i < Number(monthsArg); i++) await advanceWorld(host, { months: 1 });
host.dispose();
