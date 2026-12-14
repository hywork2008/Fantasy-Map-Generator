// What cutting the town ale does to the economy (docs/plan/town-purse-intra-month.md P5). Each month, summed over the
// map:
// - money: every change of every account (`setMoneyLedger`) by "<kind>|<channel>" as [in, out];
// - flows: every recorded goods flow (`setGoodFlowObserver`) by "<direction>|<category>|<good>" in units;
// - craft: the towns' workshops by good (`setCraftMoneyObserver` "make"): [units, materials, wages, reuse];
// - towns: from each town's production end (`setBurgProductionEndObserver`): [towns, workforce, used, emptyLeaving,
//   leftAll, treasuryAfter], and at month end the towns' treasuries and people;
// - grain: the markets' food ledgers summed: bought (foodProduced), imported, overflow, unsold harvest, spoiled,
//   brewing grain demand, granary stock, rural need and supplied, urban need and supplied;
// - beer: the Beer ledgers' cumulative householdConsumption and unmetDemand, and the mean month-end demand;
// - prices: for the goods in PRICED, the mean market price weighted by the market's town people;
// - people: towns' and country people.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS, world settings from
// PROBE_WORLD_SETTINGS (both JSON).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { setCraftMoneyObserver } from "../../../src/extensions/economy/generators/craftMoneyObserver";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getMarketRuralPopulation } from "../../../src/extensions/economy/generators/marketPopulation";
import { setBurgProductionEndObserver } from "../../../src/extensions/economy/generators/production-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on",
  ...JSON.parse(process.env.PROBE_WORLD_SETTINGS || "{}")
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const EMPTY = 0.01;
const LEFT = 0.001;
const PRICED = ["Beer", "Barrels", "Barley", "Wheat", "Rye", "Oats", "Bread", "Flour", "Malt"];
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const nameOf = new Map((getGoods() as any[]).map(good => [good.i, good.name as string]));

let money: Record<string, number[]> = {};
setMoneyLedger({
  post(kind, channel, delta) {
    if (!delta) return;
    const row = (money[`${kind}|${channel}`] ??= [0, 0]);
    if (delta > 0) row[0] += delta;
    else row[1] -= delta;
  }
});

let flows: Record<string, number> = {};
setGoodFlowObserver(flow => {
  if (!flow.units) return;
  const key = `${flow.direction}|${flow.category}|${nameOf.get(flow.goodId) ?? flow.goodId}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
});

let craft: Record<string, number[]> = {};
setCraftMoneyObserver(event => {
  if (event.kind !== "make") return;
  const row = (craft[nameOf.get(event.goodId) ?? String(event.goodId)] ??= [0, 0, 0, 0]);
  row[0] += event.units;
  row[1] += event.materialCost;
  row[2] += event.wages;
  row[3] += event.reuse;
});

let towns = [0, 0, 0, 0, 0, 0];
setBurgProductionEndObserver(event => {
  let leftAll = 0;
  for (const left of event.remainingCalibratedLots.values()) leftAll += Math.max(0, left);
  towns[0] += 1;
  towns[1] += event.workforce;
  towns[2] += event.used;
  towns[3] += !(event.treasury > EMPTY) && leftAll > LEFT ? 1 : 0;
  towns[4] += leftAll;
  towns[5] += event.treasury;
});

function granaryStock(ledger: any): number {
  let total = 0;
  for (const bucket of Object.values(ledger?.stapleCropInventories ?? {}) as any[])
    total += (bucket.age0 ?? 0) + (bucket.age1 ?? 0) + (bucket.age2 ?? 0) + (bucket.age3 ?? 0);
  return total;
}

const roundAll = (record: Record<string, number | number[]>) =>
  Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, Array.isArray(value) ? value.map(v => round(v)) : round(value)])
  );

writeFileSync(output, `${JSON.stringify({ header: true, file: input, world: process.env.PROBE_WORLD_SETTINGS })}\n`);
for (let month = 1; month <= months; month++) {
  money = {};
  flows = {};
  craft = {};
  towns = [0, 0, 0, 0, 0, 0];
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const burgs = (world.pack.burgs ?? []) as any[];
  const markets = getMarkets().filter(Boolean) as any[];
  const townPeopleByMarket = new Map<number, number>();
  let townPeople = 0;
  let townTreasury = 0;
  for (const burg of burgs) {
    if (!burg?.i || burg.removed) continue;
    townPeople += burg.population || 0;
    townTreasury += burg.treasury ?? 0;
    townPeopleByMarket.set(burg.market, (townPeopleByMarket.get(burg.market) ?? 0) + (burg.population || 0));
  }
  const grain: Record<string, number> = {};
  const add = (key: string, value: unknown) => {
    grain[key] = (grain[key] ?? 0) + (typeof value === "number" && Number.isFinite(value) ? value : 0);
  };
  let ruralPeople = 0;
  let drunk = 0;
  let unmet = 0;
  let beerDemand = 0;
  const priceSum: Record<string, number> = {};
  let priceWeight = 0;
  const goodIdOf = new Map([...nameOf].map(([id, name]) => [name, id]));
  for (const market of markets) {
    ruralPeople += getMarketRuralPopulation(world, market.i);
    const ledger = market.foodLedger;
    const consumption = ledger?.monthlyConsumption ?? {};
    add("bought", ledger?.foodProduced);
    add("imported", ledger?.satisfiedImport);
    add("overflow", ledger?.storageOverflow);
    add("unsoldHarvest", ledger?.unsoldHarvest);
    add("spoiled", ledger?.storageSpoiled);
    add("brewingGrainDemand", ledger?.brewingGrainDemand);
    add("granary", granaryStock(ledger));
    add("ruralNeed", consumption.ruralNeed);
    add("ruralSupplied", consumption.ruralSupplied);
    add("urbanNeed", consumption.urbanNeed);
    add("urbanSupplied", consumption.urbanSupplied);
    const beer = market.foodProcessingLedger?.Beer;
    drunk += beer?.householdConsumption ?? 0;
    unmet += beer?.unmetDemand ?? 0;
    beerDemand += (beer?.baselineHouseholdDemand ?? 0) + (beer?.waterSafetyDemand ?? 0);
    const weight = townPeopleByMarket.get(market.i) ?? 0;
    if (weight > 0) {
      priceWeight += weight;
      for (const name of PRICED) {
        const price = market.goods?.[goodIdOf.get(name) ?? -1]?.price;
        if (price > 0) priceSum[name] = (priceSum[name] ?? 0) + price * weight;
      }
    }
  }
  const prices = Object.fromEntries(Object.entries(priceSum).map(([name, sum]) => [name, round(sum / priceWeight, 3)]));
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      people: [round(townPeople, 3), round(ruralPeople)],
      towns: [...towns.map(value => round(value)), round(townTreasury)],
      beer: [round(drunk), round(unmet), round(beerDemand)],
      grain: roundAll(grain),
      prices,
      craft: roundAll(craft),
      money: roundAll(money),
      flows: roundAll(flows)
    })}\n`
  );
  console.error(`[ale-cut] month ${month}`);
}
setMoneyLedger(null);
setGoodFlowObserver(null);
setCraftMoneyObserver(null);
setBurgProductionEndObserver(null);
process.exit(0);
