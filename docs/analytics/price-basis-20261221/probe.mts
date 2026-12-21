// Goods priced from the cheapest recipe the market holds (docs/plan/charcoal-value-1300.md, Decision 21A):
// docs/analytics/price-basis-20261221.md. metal-charcoal-20261221/probe.mts, with the crafts' money of every good and,
// each month, every good's median market price (markets pricing it) and stock (allGoods). As there: the furnaces by commodity (ore and charcoal drawn, ingots
// delivered, the gates that stopped them; setExtractionObserver), the standing wood of the whole map and of the furnaces'
// own cells and neighbours, the stock and price of each good by market, the goods made and the crafts' money.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getOrCreateMarketGoodProductionTotals } from "../../../src/extensions/economy/context/cellTables";
import { getApi } from "../../../src/extensions/economy/economyContext";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { setCraftMoneyObserver } from "../../../src/extensions/economy/generators/craftMoneyObserver";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import { getSmelterOperations, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getWoodUnitsPerForestCoverage } from "../../../src/generators/forestStock";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const GOODS = [
  "Charcoal",
  "Wood",
  "Iron Ore",
  "Iron Ingot",
  "Copper Ore",
  "Copper Ingot",
  "Tin Ore",
  "Tin Ingot",
  "Lead Ore",
  "Lead Ingot",
  "Silver Ore",
  "Silver Ingot",
  "Gold Ore",
  "Gold Ingot",
  "Bronze",
  "Pewter",
  "Tools",
  "Nails",
  "Horseshoes",
  "Cauldrons",
  "Arms",
  "Harnesses",
  "Sculptures",
  "Artillery",
  "Bullets",
  "Gunpowder",
  "Saltpeter",
  "Sulfur",
  "Copper Wire",
  "Slag",
  "Grain"
];

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const all = getGoods();
const byId = new Map(all.map(g => [g.i, g.name]));
const scope = GOODS.map(name => all.find(g => g.name === name)).filter((g): g is NonNullable<typeof g> => !!g);
const scopeIds = new Set(scope.map(g => g.i));
const named = (recipe: Record<number, number> | undefined) =>
  recipe ? Object.fromEntries(Object.entries(recipe).map(([id, a]) => [byId.get(Number(id)) ?? id, a])) : null;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

let channels = new Map<string, number>();
addMoneyLedger({
  post(kind, channel, delta) {
    if (kind !== "market") return;
    channels.set(channel, (channels.get(channel) ?? 0) + delta);
  }
});
let goodMoney = new Map<string, [number, number]>();
setMarketGoodMoneyObserver(event => {
  if (event.goodId === undefined || !scopeIds.has(event.goodId)) return;
  const key = `${byId.get(event.goodId)}|${event.channel}`;
  const row = goodMoney.get(key) ?? [0, 0];
  row[0] += event.amount;
  row[1] += event.units;
  goodMoney.set(key, row);
});
type Craft = { makeUnits: number; materials: number; wages: number; reuse: number; saleUnits: number; revenue: number; guild: number; consigned: number; consignPay: number };
let craft = new Map<string, Craft>();
const craftRow = (goodId: number): Craft | null => {
  const name = byId.get(goodId);
  if (!name) return null;
  let row = craft.get(name);
  if (!row) {
    row = { makeUnits: 0, materials: 0, wages: 0, reuse: 0, saleUnits: 0, revenue: 0, guild: 0, consigned: 0, consignPay: 0 };
    craft.set(name, row);
  }
  return row;
};
setCraftMoneyObserver(event => {
  const row = craftRow(event.goodId);
  if (!row) return;
  if (event.kind === "make") {
    row.makeUnits += event.units;
    row.materials += event.materialCost;
    row.wages += event.wages;
    row.reuse += event.reuse;
  } else if (event.kind === "sale") {
    row.saleUnits += event.units;
    row.revenue += event.revenue;
    row.guild += event.guildShare;
  } else if (event.kind === "consigned") row.consigned += event.units;
  else row.consignPay += event.revenue;
});

type Furnace = { oreConsumed: number; charcoalConsumed: number; ingots: number; gates: Record<string, number> };
let furnaces = new Map<string, Furnace>();
setExtractionObserver({
  smelter(observation) {
    for (const ore of observation.ores) {
      const row = furnaces.get(ore.commodity) ?? { oreConsumed: 0, charcoalConsumed: 0, ingots: 0, gates: {} };
      row.oreConsumed += ore.oreConsumed ?? 0;
      row.charcoalConsumed += ore.charcoalConsumed ?? 0;
      row.ingots += ore.ingotsDelivered ?? 0;
      row.gates[ore.gate] = (row.gates[ore.gate] ?? 0) + 1;
      furnaces.set(ore.commodity, row);
    }
  }
});
const forest = () => {
  const world = getWorldContext();
  const cells = world.pack.cells as any;
  const stock: ArrayLike<number> | undefined = cells.forestStock;
  if (!stock) return { world: 0, furnaces: 0 };
  let total = 0;
  for (let id = 0; id < stock.length; id++) total += (stock[id] ?? 0) * getWoodUnitsPerForestCoverage(world, id);
  const near = new Set<number>();
  for (const smelter of getSmelterOperations()) {
    near.add(smelter.cell);
    for (const c of cells.c?.[smelter.cell] ?? []) near.add(c);
  }
  let around = 0;
  for (const id of near) around += (stock[id] ?? 0) * getWoodUnitsPerForestCoverage(world, id);
  return { world: Math.round(total), furnaces: Math.round(around), furnaceCells: near.size };
};

const intake = () => {
  const totals = getOrCreateMarketGoodProductionTotals() ?? {};
  const out: Record<string, number> = {};
  for (const [key, v] of Object.entries(totals)) {
    const id = Number(key.split(":")[1]);
    if (!scopeIds.has(id)) continue;
    const name = byId.get(id)!;
    out[name] = (out[name] ?? 0) + v;
  }
  return out;
};
const allGoods = () => {
  const out: Record<string, [number, number]> = {};
  const list = getMarkets();
  for (const good of all) {
    const prices = list.map(m => m.goods[good.i]?.price ?? 0).filter(p => p > 0).sort((a, b) => a - b);
    const stock = list.reduce((t, m) => t + (m.goods[good.i]?.stock ?? 0), 0);
    out[good.name] = [r4(prices.length ? prices[Math.floor(prices.length / 2)] : 0), r2(stock)];
  }
  return out;
};
const markets = () =>
  getMarkets().map(m => ({
    i: m.i,
    goods: Object.fromEntries(
      scope.map(g => {
        const row = m.goods[g.i];
        return [g.name, [r2(row?.stock ?? 0), r4(row?.price ?? 0)]];
      })
    )
  }));

writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    goods: Object.fromEntries(
      scope.map(g => [g.name, { value: g.value, recipes: (g.recipes ?? []).map(named), byproducts: (g.byproducts ?? []).map(named) }])
    ),
    markets: markets(),
    forest: forest()
  })}\n`
);
let lastIntake = intake();
for (let month = 1; month <= Number(length); month++) {
  channels = new Map();
  goodMoney = new Map();
  craft = new Map();
  furnaces = new Map();
  await advanceWorld(host, { months: 1 });
  const now = intake();
  const produced = Object.fromEntries(scope.map(g => [g.name, r2((now[g.name] ?? 0) - (lastIntake[g.name] ?? 0))]));
  lastIntake = now;
  const context = getApi().simulationContext as any;
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendar: `${context?.currentYear}-${context?.currentMonth}`,
      intake: produced,
      craft: Object.fromEntries([...craft].map(([k, row]) => [k, Object.fromEntries(Object.entries(row).map(([f, v]) => [f, r2(v)]))])),
      goodMoney: Object.fromEntries([...goodMoney].map(([k, [a, u]]) => [k, [r2(a), r2(u)]])),
      channels: Object.fromEntries([...channels].map(([k, v]) => [k, r2(v)])),
      markets: markets(),
      furnaces: Object.fromEntries(
        [...furnaces].map(([k, row]) => [
          k,
          { oreConsumed: r2(row.oreConsumed), charcoalConsumed: r2(row.charcoalConsumed), ingots: r2(row.ingots), gates: row.gates }
        ])
      ),
      forest: forest(),
      allGoods: allGoods()
    })}\n`
  );
  console.error(`[price-basis] month ${month}`);
}
process.exit(0);
