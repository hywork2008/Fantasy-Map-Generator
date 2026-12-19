// Who takes the household goods from the market's stock without paying: towns or the countryside
// (docs/plan/labor-per-good.md §10.29). At every take (`household.freeTake` and the consigned units the towns paid for,
// `household.freeGoodsTown`), reads the good's monthly household demand of the market, the units the producing cells'
// own households already ate (`localHouseholdConsumptionThisCycle`), and the towns' and the market's people. The
// take is split between towns and countryside by their demand on the market: the towns' share of the people (all of it
// for ale, mead and town soap), and the countryside's share less what the producing cells ate. Sums monthly by good,
// in units and at the market's price. Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getApi, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketPeople, getMonthlyHouseholdDemand } from "../../../src/extensions/economy/generators/foodProcessingLedger";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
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
const TOWN_ONLY = new Set(["Beer", "Mead", "Grapes", "White Soap", "Soft Soap"]);
const townPeople = (marketId: number) => {
  const world = getWorldContext();
  return world.pack.burgs.reduce((t, burg) => {
    if (!burg.i || burg.removed || burg.market !== marketId) return t;
    return t + (burg.population ?? 0) * Math.max(1, world.populationRate || 1) * (world.urbanization ?? 1);
  }, 0);
};
type Row = { taken: number; worth: number; townWorth: number; ruralWorth: number; localUse: number; localWorth: number; demand: number };
let byGood = new Map<string, Row>();
setMarketGoodMoneyObserver(event => {
  if (event.channel !== "household.freeTake" && event.channel !== "household.freeGoodsTown") return;
  if (event.goodId === undefined || !(event.units > 0)) return;
  const market = getMarkets().find(m => m.i === event.marketId);
  const name = names.get(event.goodId);
  if (!market || !name) return;
  const price = Math.max(0, market.goods[event.goodId]?.price ?? 0);
  const ledger = (market.foodProcessingLedger as Record<string, any> | undefined)?.[name];
  const localUse = Math.max(0, ledger?.localHouseholdConsumptionThisCycle ?? 0);
  const people = Math.max(1e-9, getMarketPeople(market));
  const towns = townPeople(market.i);
  let townShare = 1;
  let demand = 0;
  if (!TOWN_ONLY.has(name)) {
    demand = getMonthlyHouseholdDemand(market, name);
    const townDemand = (demand * towns) / people;
    const ruralLeft = Math.max(0, demand - townDemand - localUse);
    townShare = townDemand + ruralLeft > 0 ? townDemand / (townDemand + ruralLeft) : 1;
  }
  const row = byGood.get(name) ?? { taken: 0, worth: 0, townWorth: 0, ruralWorth: 0, localUse: 0, localWorth: 0, demand: 0 };
  const worth = event.units * price;
  row.taken += event.units;
  row.worth += worth;
  row.townWorth += worth * townShare;
  row.ruralWorth += worth * (1 - townShare);
  // The producing cells' own eating, counted once per good and month at the first take.
  if (event.channel === "household.freeTake" && !(row as any)[`seen${market.i}`]) {
    (row as any)[`seen${market.i}`] = true;
    row.localUse += localUse;
    row.localWorth += localUse * price;
    row.demand += demand;
  }
  byGood.set(name, row);
});
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(length); month++) {
  byGood = new Map();
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  const goods = Object.fromEntries(
    [...byGood].map(([name, r]) => [
      name,
      {
        taken: Math.round(r.taken * 100) / 100,
        worth: Math.round(r.worth),
        townWorth: Math.round(r.townWorth),
        ruralWorth: Math.round(r.ruralWorth),
        localUse: Math.round(r.localUse * 100) / 100,
        localWorth: Math.round(r.localWorth),
        demand: Math.round(r.demand * 100) / 100
      }
    ])
  );
  appendFileSync(output, `${JSON.stringify({ month, calendar: `${context?.currentYear}-${context?.currentMonth}`, goods })}\n`);
  console.error(`[split] month ${month}`);
}
process.exit(0);
