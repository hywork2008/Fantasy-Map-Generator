/**
 * Horse stocks against demand (docs/plan/livestock-values-1300.md §7): loads a map, advances the given months
 * (0 = as saved) and prints the markets' horse stock, the pricing demand and the price-to-value ratio.
 *   npx tsx docs/analytics/livestock-values-20261120/horse-stock.mts <map.fmg> <months>
 */
import { readFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [input, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
for (let m = 0; m < Number(monthsArg ?? 0); m++) await advanceWorld(host, { months: 1 });
const horses = getGoods().find(g => g.name === "Horses")!;
let stock = 0, demand = 0;
const rows = [];
for (const m of getMarkets()) {
  if (!m) continue;
  const row = m.goods?.[horses.i];
  stock += Math.max(0, row?.stock ?? 0);
  demand += m.rawGoodDemand?.[horses.i] ?? 0;
  rows.push([m.i, Math.round(row?.stock ?? 0), +(m.rawGoodDemand?.[horses.i] ?? 0).toFixed(2), +((row?.price ?? 0) / horses.value).toFixed(2)]);
}
console.log(JSON.stringify({ value: horses.value, stock: Math.round(stock), demand: +demand.toFixed(2), rows }));
host.dispose();
