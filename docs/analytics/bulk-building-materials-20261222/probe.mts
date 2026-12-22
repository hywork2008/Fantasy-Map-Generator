// The bulky building materials at their c.1300 prices and the masonry quantities that go with them
// (docs/plan/bulk-building-materials-1300.md, stage B2): docs/analytics/bulk-building-materials-20261222.md.
// Each month, for the goods in GOODS: every market's stock and price; the units placed into the markets' stock
// (getOrCreateMarketGoodProductionTotals); every good flow by direction and category, and for recipe inputs by the
// good made (setGoodFlowObserver); the crafts' make and sale events; the markets' money for the good by channel
// (setMarketGoodMoneyObserver, [amount, units]); the markets' account by channel (addMoneyLedger). Also the quarries
// (crew, output) and the towns' construction (dwellings built and needed, masons and carpenters), and the town people.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getOrCreateMarketGoodProductionTotals } from "../../../src/extensions/economy/context/cellTables";
import { getConstructionOperations, getQuarryOperations } from "../../../src/extensions/economy/context/industry";
import { getApi, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { setCraftMoneyObserver } from "../../../src/extensions/economy/generators/craftMoneyObserver";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const GOODS = [
  "Stone",
  "Marble",
  "Brick",
  "Clay",
  "Lime",
  "Slaked Lime",
  "Roman Concrete",
  "Volcanic Ash",
  "Reeds",
  "Ceramics",
  "Wood",
  "Timber",
  "Ropes",
  "Paper",
  "Hemp",
  "Tar",
  "Saltpeter",
  "Glass",
  "White sand",
  "Lead Ingot",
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
let flows = new Map<string, number>();
setGoodFlowObserver(flow => {
  if (!scopeIds.has(flow.goodId)) return;
  const made = flow.relatedGoodId !== undefined ? `>${byId.get(flow.relatedGoodId) ?? flow.relatedGoodId}` : "";
  const key = `${byId.get(flow.goodId)}|${flow.direction}|${flow.category}${made}`;
  flows.set(key, (flows.get(key) ?? 0) + flow.units);
});
type Craft = { makeUnits: number; materials: number; wages: number; reuse: number; saleUnits: number; revenue: number; guild: number; consigned: number; consignPay: number };
let craft = new Map<string, Craft>();
const craftRow = (goodId: number): Craft | null => {
  if (!scopeIds.has(goodId)) return null;
  const name = byId.get(goodId)!;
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
const populationRate = () => Number((getWorldContext() as any).populationRate ?? 1000);
const towns = () => {
  const { pack } = getWorldContext();
  let people = 0;
  let count = 0;
  for (const burg of pack.burgs ?? []) {
    if (!burg?.i || burg.removed) continue;
    people += (burg.population ?? 0) * populationRate();
    count++;
  }
  return { count, people: Math.round(people) };
};
const quarries = () => {
  const ops = getQuarryOperations();
  let workers = 0;
  let stoneTons = 0;
  let active = 0;
  for (const op of ops) {
    if (!op.active) continue;
    active++;
    workers += op.quarryWorkers;
    stoneTons += op.annualOutputTons?.stone ?? 0;
  }
  return { count: ops.length, active, workers: r2(workers), annualStoneTons: r2(stoneTons) };
};
const construction = () => {
  const { pack } = getWorldContext();
  const rate = populationRate();
  let dwellings = 0;
  let needed = 0;
  let masons = 0;
  let carpenters = 0;
  let towns = 0;
  for (const op of getConstructionOperations()) {
    if (!op.active) continue;
    const burg = pack.burgs?.[op.burgId];
    if (!burg?.i || burg.removed) continue;
    towns++;
    dwellings += op.dwellingStock ?? 0;
    needed += Math.max(1, Math.ceil(((burg.population ?? 0) * rate) / 4.5));
    masons += op.masonWorkers;
    carpenters += op.carpenterWorkers;
  }
  return { towns, dwellings: r2(dwellings), neededApprox: needed, masonPoints: r2(masons), carpenterPoints: r2(carpenters) };
};

writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    townMasonryKgPerPerson: (getMarketSettings() as any).townMasonryKgPerPerson ?? null,
    goods: Object.fromEntries(
      scope.map(g => [
        g.name,
        { value: g.value, unit: g.unit, recipes: (g.recipes ?? []).map(named), byproducts: (g.byproducts ?? []).map(named) }
      ])
    ),
    towns: towns(),
    quarries: quarries(),
    construction: construction(),
    markets: markets()
  })}\n`
);
let lastIntake = intake();
for (let month = 1; month <= Number(length); month++) {
  channels = new Map();
  goodMoney = new Map();
  craft = new Map();
  flows = new Map();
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
      flows: Object.fromEntries([...flows].map(([k, v]) => [k, r4(v)])),
      craft: Object.fromEntries([...craft].map(([k, row]) => [k, Object.fromEntries(Object.entries(row).map(([f, v]) => [f, r2(v)]))])),
      goodMoney: Object.fromEntries([...goodMoney].map(([k, [a, u]]) => [k, [r2(a), r2(u)]])),
      channels: Object.fromEntries([...channels].map(([k, v]) => [k, r2(v)])),
      towns: towns(),
      quarries: quarries(),
      construction: construction(),
      markets: markets()
    })}\n`
  );
  console.error(`[bulk] month ${month}`);
}
process.exit(0);
