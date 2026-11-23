/**
 * Surplus closure step 2 (docs/plan/surplus-closure.md §3.2): loads a saved world and writes the
 * goods with their recipes and values, the goods annual balance of the last twelve months, the
 * staple food ledger of the last month (need, supplied and from the household stores, in lots), and
 * the population.
 *
 *   npx tsx docs/analytics/byproduct-surplus-20261123/dump.mts <world.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();

const world = getWorldContext();
const rate = world.populationRate ?? 1000;
const urbanization = world.urbanization ?? 1;
const burgs = (world.pack.burgs as any[]).filter(b => b?.i && !b.removed);
const townPeople = burgs.reduce((n, b) => n + (b.population ?? 0) * rate * urbanization, 0);
const ruralPeople = Array.from(world.pack.cells.pop as ArrayLike<number>).reduce((n, p) => n + (p || 0), 0) * rate;

const goods = getGoods().map((g: any) => ({ i: g.i, name: g.name, value: g.value, unit: g.unit, tags: g.tags, recipes: g.recipes ?? [] }));
const food: Record<string, number> = {};
for (const m of getMarkets() as any[]) {
  const c = m?.foodLedger?.monthlyConsumption;
  if (!c) continue;
  for (const [k, v] of Object.entries(c)) if (k !== "month" && typeof v === "number") food[k] = (food[k] ?? 0) + v;
}
writeFileSync(output, JSON.stringify({ input, townPeople, ruralPeople, goods, food, balance: getGoodsAnnualBalance() }));
