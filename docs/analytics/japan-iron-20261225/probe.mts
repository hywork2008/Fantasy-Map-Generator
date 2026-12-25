// Where Japan's iron comes from and goes to (docs/plan/iron-production-japan.md): one JSON row a year with the works
// (deposit, place, capacity, what held them back), the markets (ingots made, used, moved, stock, price against rice)
// and the ingots each product took, the last row over the last 12 months. Peace, no caravan raids, normal weather.
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const RICE_LOT_KG = 200 / 0.43;
const world = getWorldContext() as any;
const { cells } = world.pack;
const goods = getGoods();
const byName = new Map(goods.map(good => [good.name, good]));
const nameOf = new Map(goods.map(good => [good.i, good.name]));
const id = (name: string) => byName.get(name)!.i;
const [ORE, INGOT, RICE, CHARCOAL] = ["Iron Ore", "Iron Ingot", "Rice", "Charcoal"].map(id);
const r = (value: number, digits = 2) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
const lonLat = (cell: number) => {
  const { lonW, latN, lonT, latT } = world.mapCoordinates;
  return [r(lonW + (cells.p[cell][0] / world.graphWidth) * lonT), r(latN - (cells.p[cell][1] / world.graphHeight) * latT)];
};
type Row = Record<string, number>;
const add = (row: Row, key: string, value: number) => {
  row[key] = (row[key] ?? 0) + (value || 0);
};
const blank = () => ({ markets: new Map<number, Row>(), works: new Map<number, Row>(), made: {} as Row });
let year = blank();
const marketRow = (i: number) => year.markets.get(i) ?? year.markets.set(i, {}).get(i)!;
const worksRow = (i: number) => year.works.get(i) ?? year.works.set(i, {}).get(i)!;
setGoodFlowObserver(flow => {
  if (flow.category === "burgCraft" && flow.direction === "source") add(year.made, nameOf.get(flow.goodId)!, flow.units);
  if (flow.goodId === INGOT && flow.marketId) add(marketRow(flow.marketId), `${flow.direction}:${flow.category}`, flow.units);
});
setExtractionObserver({
  mine: row => {
    const iron = row.yields.find(y => y.goodId === ORE);
    if (!iron) return;
    const works = worksRow(row.depositId);
    add(works, "ore", iron.suppliedUnits ?? 0);
    add(works, "mineHired", (row.factors?.workers ?? 0) / 12);
    add(works, "mineFactor", (row.extractionFactor ?? 0) / 12);
    add(works, "pitheadPrice", (iron.priceRatio ?? 0) / 12);
  },
  smelter: row => {
    const iron = row.ores.find(o => o.ingotGoodId === INGOT);
    if (!iron) return;
    const works = worksRow(row.depositId);
    add(works, "ingots", iron.ingotsDelivered ?? 0);
    add(works, "smelterFactor", (row.processingFactor ?? 0) / 12);
    add(works, "smelterCapacityTons", iron.capacityTons ?? 0);
    add(works, "charcoalBoundMonths", (iron.charcoalBoundTons ?? 0) < (iron.capacityTons ?? 0) ? 1 : 0);
  }
});
const deposits = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
const recipeIron = (name: string) => Math.max(0, ...(byName.get(name)?.recipes ?? []).map((recipe: any) => recipe[INGOT] ?? recipe["Iron Ingot"] ?? 0));
writeFileSync(output, "");
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  for (const market of getMarkets()) {
    const row = marketRow(market.i);
    add(row, "price", (market.goods[INGOT]?.price ?? 0) / 12);
    add(row, "orePrice", (market.goods[ORE]?.price ?? 0) / 12);
    add(row, "charcoalPrice", (market.goods[CHARCOAL]?.price ?? 0) / 12);
    add(row, "rice", (market.goods[RICE]?.price ?? 0) / 12);
    add(row, "stock", (market.goods[INGOT]?.stock ?? 0) / 12);
    add(row, "demand", (market.rawGoodDemand?.[INGOT] ?? 0) / 12);
  }
  if ((Number(length) - month) % 12) continue;
  const people = (list: number[]) => list.reduce((sum, value) => sum + value, 0);
  const rate = world.populationRate ?? 1000;
  const urban = world.urbanization ?? 1;
  const rural = people([...cells.i].map((cell: number) => cells.pop[cell])) * rate;
  const town = people(world.pack.burgs.filter((b: any) => b?.i && !b.removed).map((b: any) => b.population)) * rate * urban;
  const markets = getMarkets().map(market => {
    const row = marketRow(market.i);
    const centre = world.pack.burgs[market.centerBurgId];
    return {
      i: market.i, name: centre?.name, at: centre ? lonLat(centre.cell) : undefined,
      iron_rice: r(row.price / 1000 / (row.rice / RICE_LOT_KG)),
      ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, r(v, 3)]))
    };
  });
  const used = (row: any) => row["sink:recipeInput"] ?? 0;
  const total = markets.reduce((sum, row) => sum + used(row), 0);
  const works = [...deposits.values()].filter(d => d.commodities.includes("iron")).map(d => ({
    i: d.i, type: d.type, at: lonLat(d.cell), richness: d.richness, depth: d.depth, access: r(d.accessibility), discovered: d.discovered,
    capacity: d.yields.find(y => y.commodity === "iron")?.annualCapacityTons,
    market: getMineOperations().find(m => m.depositId === d.i)?.marketId, active: getMineOperations().find(m => m.depositId === d.i)?.active,
    smelter: getSmelterOperations().some(s => s.depositId === d.i),
    ...Object.fromEntries(Object.entries(year.works.get(d.i) ?? {}).map(([k, v]) => [k, r(v, 3)]))
  }));
  const uses = Object.fromEntries(Object.entries(year.made).map(([name, units]) => [name, r(units * recipeIron(name), 1)]).filter(([, tons]) => (tons as number) > 0));
  appendFileSync(output, `${JSON.stringify({
    year: r(month / 12, 1), people: Math.round(rural + town),
    madeG: r((1e6 * works.reduce((s, w: any) => s + (w.ingots ?? 0), 0)) / (rural + town), 1),
    usedG: r((1e6 * total) / (rural + town), 1),
    iron_rice_byUse: r(markets.reduce((s, row) => s + row.iron_rice * used(row), 0) / total),
    iron_rice_mean: r(markets.reduce((s, row) => s + row.iron_rice, 0) / markets.length),
    uses, markets, works
  })}\n`);
  year = blank();
}
process.exit(0);
