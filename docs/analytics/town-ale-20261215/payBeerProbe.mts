// Why the towns drink a fixed share of their ale under `householdGoodsPayment` pay (docs/plan/town-purse-intra-month.md
// P5 item 2). Around the settlement step that sells the households their food and drink (`settleFoodProcessingHouseholds`,
// seen through `setSettlementStepObserver`), per market: before it, the Beer in stock, the towns' household wealth and
// what they may spend (`getUrbanHouseholdSpendable`); after it, the same, the Beer drunk and left unmet in the step, and
// the Beer demand and price.
// Rows: { month, markets: [[i, townPeople, beerDemand, price, stockBefore, stockAfter, drunk, unmet, wealthBefore,
// spendableBefore, wealthAfter, spendableAfter, peopleOfTownsSpentOut, peopleOfTownsWithNothingBefore]] }. The last two
// count the people of the towns whose spendable is under 0.01 after the step, and before it.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS, world settings from
// PROBE_WORLD_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getUrbanHouseholdSpendable } from "../../../src/extensions/economy/generators/householdWealth";
import { setSettlementStepObserver } from "../../../src/extensions/economy/generators/settlementSteps";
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

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const beer = (getGoods() as any[]).find(good => good.name === "Beer").i;

type Snapshot = Map<number, number[]>;
/** Per market: [townPeople, stock, householdConsumption, unmetDemand, wealth, spendable]. */
function snapshot(): Snapshot {
  const out: Snapshot = new Map();
  for (const market of getMarkets().filter(Boolean) as any[]) {
    const ledger = market.foodProcessingLedger?.Beer;
    out.set(market.i, [0, market.goods[beer]?.stock ?? 0, ledger?.householdConsumption ?? 0, ledger?.unmetDemand ?? 0, 0, 0]);
  }
  for (const burg of getWorldContext().pack.burgs as any[]) {
    if (!burg?.i || burg.removed) continue;
    const row = out.get(burg.market);
    if (!row) continue;
    row[0] += burg.population || 0;
    row[4] += getHouseholdWealth(burg.i);
    row[5] += getUrbanHouseholdSpendable(burg);
  }
  return out;
}

let previous: Snapshot = new Map();
let spendableBefore = new Map<number, number>();
let rows: number[][] = [];
setSettlementStepObserver(path => {
  if (!path.includes("FoodProcessingHouseholds")) {
    previous = snapshot();
    spendableBefore = new Map();
    for (const burg of getWorldContext().pack.burgs as any[])
      if (burg?.i && !burg.removed) spendableBefore.set(burg.i, getUrbanHouseholdSpendable(burg));
    return;
  }
  const after = snapshot();
  const townsOut = new Map<number, number[]>();
  for (const burg of getWorldContext().pack.burgs as any[]) {
    if (!burg?.i || burg.removed) continue;
    const row = townsOut.get(burg.market) ?? [0, 0, 0];
    const spendable = getUrbanHouseholdSpendable(burg);
    row[0] += burg.population || 0;
    if (spendable < 0.01) row[1] += burg.population || 0;
    if ((spendableBefore.get(burg.i) ?? 0) < 0.01) row[2] += burg.population || 0;
    townsOut.set(burg.market, row);
  }
  for (const market of getMarkets().filter(Boolean) as any[]) {
    const b = previous.get(market.i);
    const a = after.get(market.i);
    if (!a || !b) continue;
    const ledger = market.foodProcessingLedger?.Beer;
    rows.push(
      [
        market.i,
        a[0],
        (ledger?.baselineHouseholdDemand ?? 0) + (ledger?.waterSafetyDemand ?? 0),
        market.goods[beer]?.price ?? 0,
        b[1],
        a[1],
        a[2] - b[2],
        a[3] - b[3],
        b[4],
        b[5],
        a[4],
        a[5],
        townsOut.get(market.i)?.[1] ?? 0,
        townsOut.get(market.i)?.[2] ?? 0
      ].map(value => round(value, 3))
    );
  }
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input, world: process.env.PROBE_WORLD_SETTINGS })}\n`);
for (let month = 1; month <= months; month++) {
  rows = [];
  await advanceWorld(host, { months: 1 });
  appendFileSync(output, `${JSON.stringify({ month, markets: rows })}\n`);
  console.error(`[pay-beer] month ${month}`);
}
setSettlementStepObserver(null);
process.exit(0);
