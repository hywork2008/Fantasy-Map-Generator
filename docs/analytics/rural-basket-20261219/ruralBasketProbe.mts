// What the farm families buy in town and what they could not (docs/plan/labor-per-good.md §10.31). Each month, by
// market: the countryside's people and purse, what came into and left the purse (`setRuralHouseholdWealthFlowObserver`),
// the grain price, and for every household good the farm families paid for (`foodProcessing.householdBuy` events of
// `setMarketGoodMoneyObserver`, which only they pay under `householdGoodsPayment` countryside): units, money, and their
// demand left after the producing cells' own eating, read at the take as in freeTakeSplitProbe.mts. Over the map, the
// farm purse postings by channel (`addMoneyLedger`, kind ruralHousehold).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getApi, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getMarketPeople, getMonthlyHouseholdDemand } from "../../../src/extensions/economy/generators/foodProcessingLedger";
import {
  getRuralHouseholdWealth,
  setRuralHouseholdWealthFlowObserver
} from "../../../src/extensions/economy/generators/householdWealth";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { getMarketRuralPopulation } from "../../../src/extensions/economy/generators/marketPopulation";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const names = new Map(getGoods().map(good => [good.i, good.name]));
const grain = getGoods().find(good => good.tags.includes("stapleFood"));
const TOWN_ONLY = new Set(["Beer", "Mead", "Grapes", "White Soap", "Soft Soap"]);
const townPeople = (marketId: number) => {
  const world = getWorldContext();
  return world.pack.burgs.reduce((t, burg) => {
    if (!burg.i || burg.removed || burg.market !== marketId) return t;
    return t + (burg.population ?? 0) * Math.max(1, world.populationRate || 1) * (world.urbanization ?? 1);
  }, 0);
};
type GoodRow = { units: number; paid: number; demand: number; localUse: number; priceSum: number; takes: number };
let perMarket = new Map<number, { inflow: number; outflow: number; goods: Map<string, GoodRow> }>();
let channels = new Map<string, number>();
const marketRow = (id: number) => {
  if (!perMarket.has(id)) perMarket.set(id, { inflow: 0, outflow: 0, goods: new Map() });
  return perMarket.get(id)!;
};
setRuralHouseholdWealthFlowObserver((marketId, amount) => {
  const row = marketRow(marketId);
  if (amount >= 0) row.inflow += amount;
  else row.outflow -= amount;
});
addMoneyLedger({
  post(kind, channel, delta) {
    if (kind !== "ruralHousehold") return;
    channels.set(channel, (channels.get(channel) ?? 0) + delta);
  }
});
setMarketGoodMoneyObserver(event => {
  if (event.channel !== "foodProcessing.householdBuy" || event.goodId === undefined) return;
  const market = getMarkets().find(m => m.i === event.marketId);
  const name = names.get(event.goodId);
  if (!market || !name) return;
  const goods = marketRow(market.i).goods;
  const row = goods.get(name) ?? { units: 0, paid: 0, demand: 0, localUse: 0, priceSum: 0, takes: 0 };
  row.units += event.units;
  row.paid += event.amount;
  row.priceSum += market.goods[event.goodId]?.price ?? 0;
  row.takes += 1;
  // The countryside's demand on the market this month, once per good (the first take of the month).
  if (row.takes === 1 && !TOWN_ONLY.has(name)) {
    let demand = 0;
    try {
      demand = getMonthlyHouseholdDemand(market, name);
    } catch {
      demand = 0;
    }
    const ledger = (market.foodProcessingLedger as Record<string, any> | undefined)?.[name];
    const localUse = Math.max(0, ledger?.localHouseholdConsumptionThisCycle ?? 0);
    const people = Math.max(1e-9, getMarketPeople(market));
    row.demand += Math.max(0, demand - (demand * townPeople(market.i)) / people - localUse);
    row.localUse += localUse;
  }
  goods.set(name, row);
});
const r = (v: number) => Math.round(v * 1000) / 1000;
writeFileSync(output, `${JSON.stringify({ header: true, file: input, grain: grain?.name })}\n`);
for (let month = 1; month <= Number(length); month++) {
  perMarket = new Map();
  channels = new Map();
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  const world = getWorldContext();
  const markets = getMarkets().map(m => {
    const row = perMarket.get(m.i);
    return {
      i: m.i,
      ruralPeople: Math.round(getMarketRuralPopulation(world, m.i)),
      townPeople: Math.round(townPeople(m.i)),
      purse: Math.round(getRuralHouseholdWealth(m)),
      grainPrice: grain ? r(m.goods[grain.i]?.price ?? 0) : 0,
      inflow: Math.round(row?.inflow ?? 0),
      outflow: Math.round(row?.outflow ?? 0),
      goods: Object.fromEntries(
        [...(row?.goods ?? new Map())].map(([name, g]) => [
          name,
          { units: r(g.units), paid: r(g.paid), demand: r(g.demand), localUse: r(g.localUse), price: r(g.priceSum / Math.max(1, g.takes)) }
        ])
      )
    };
  });
  appendFileSync(
    output,
    `${JSON.stringify({ month, calendar: `${context?.currentYear}-${context?.currentMonth}`, channels: Object.fromEntries([...channels].map(([k, v]) => [k, Math.round(v)])), markets })}\n`
  );
  console.error(`[rural] month ${month}`);
}
process.exit(0);
