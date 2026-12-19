// Why the middling towns pay more than they earn (docs/plan/town-purse-intra-month.md P3). Per town, month and good:
// the units made and what making them paid (materials, wages, washing the empties), the units sold to the market for
// cash and what they brought after the toll and the guild's share, the units consigned, and what the market paid for
// consigned goods sold (`setCraftMoneyObserver`). At each town's production end (`setBurgProductionEndObserver`): its
// treasury when production began and after, and the calibrated target it left. At month end: its treasury, its
// comfortable level, its consigned goods still unsold ([units, worth] by good) and the market's price and cost basis
// of the goods it made.
// Rows: towns: [burgId, marketId, people, treasuryAtStart, treasuryAfter, leftAll, treasuryAtMonthEnd, comfortable];
// goods: burgId → goodId → [made, materialCost, wages, reuse, soldUnits, saleRevenue, guildShare, consigned,
// paidUnits, paidRevenue, unsoldUnits, unsoldWorth, price, costBasis].
// Each month also: over all markets, the Beer households drank and the Beer demand left unmet (the Beer ledger's
// cumulative householdConsumption and unmetDemand), and the towns' people (sum of burg.population).
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { setCraftMoneyObserver } from "../../../src/extensions/economy/generators/craftMoneyObserver";
import { getComfortableTreasuryLevel } from "../../../src/extensions/economy/generators/guildTreasury";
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
  "fmg-shipyard-material-reach-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const COLUMNS = 14;

let goods = new Map<number, Map<number, number[]>>();
const row = (burgId: number, goodId: number): number[] => {
  let byGood = goods.get(burgId);
  if (!byGood) goods.set(burgId, (byGood = new Map()));
  let values = byGood.get(goodId);
  if (!values) byGood.set(goodId, (values = Array(COLUMNS).fill(0)));
  return values;
};
setCraftMoneyObserver(event => {
  const values = row(event.burgId, event.goodId);
  switch (event.kind) {
    case "make":
      values[0] += event.units;
      values[1] += event.materialCost;
      values[2] += event.wages;
      values[3] += event.reuse;
      break;
    case "sale":
      values[4] += event.units;
      values[5] += event.revenue - event.guildShare;
      values[6] += event.guildShare;
      break;
    case "consigned":
      values[7] += event.units;
      break;
    case "consignmentPay":
      values[8] += event.units;
      values[9] += event.revenue;
      break;
  }
});

let towns: number[][] = [];
setBurgProductionEndObserver(event => {
  const burg = (getWorldContext().pack.burgs ?? [])[event.burgId] as any;
  let leftAll = 0;
  for (const left of event.remainingCalibratedLots.values()) leftAll += Math.max(0, left);
  towns.push([event.burgId, event.marketId, burg?.population ?? 0, event.treasuryAtStart, event.treasury, leftAll]);
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input, goods: (getGoods() as any[]).map(g => [g.i, g.name]) })}\n`);
for (let month = 1; month <= months; month++) {
  towns = [];
  goods = new Map();
  await advanceWorld(host, { months: 1 });
  const burgs = (getWorldContext().pack.burgs ?? []) as any[];
  const markets = new Map((getMarkets().filter(Boolean) as any[]).map(market => [market.i, market]));
  for (const town of towns) {
    const burg = burgs[town[0]];
    town.push(burg?.treasury ?? 0, burg ? getComfortableTreasuryLevel(burg) : 0);
    const market = markets.get(town[1]);
    for (const [goodId, byBurg] of Object.entries(market?.marketTreasury?.craftConsigned ?? {}) as [
      string,
      Record<string, [number, number]>
    ][]) {
      const held = byBurg[town[0]];
      if (!held) continue;
      const values = row(town[0], Number(goodId));
      values[10] = held[0];
      values[11] = held[1];
    }
    for (const [goodId, values] of goods.get(town[0]) ?? []) {
      values[12] = market?.goods[goodId]?.price ?? 0;
      values[13] = market?.goods[goodId]?.costBasis ?? 0;
    }
  }
  const out: Record<number, Record<number, number[]>> = {};
  for (const [burgId, byGood] of goods) {
    out[burgId] = {};
    for (const [goodId, values] of byGood) {
      if (values.every(value => Math.abs(value) < 1e-9)) continue;
      out[burgId][goodId] = values.map(value => round(value, 3));
    }
  }
  let drunk = 0;
  let unmet = 0;
  for (const market of markets.values()) {
    const ledger = market.foodProcessingLedger?.Beer;
    drunk += ledger?.householdConsumption ?? 0;
    unmet += ledger?.unmetDemand ?? 0;
  }
  const people = burgs.reduce((total, burg) => total + (burg?.i && !burg.removed ? burg.population || 0 : 0), 0);
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      beer: [round(drunk), round(unmet)],
      people: round(people, 3),
      towns: towns.map(town => town.map(value => round(value, 3))),
      goods: out
    })}\n`
  );
  console.error(`[craft-money] month ${month}`);
}
setCraftMoneyObserver(null);
setBurgProductionEndObserver(null);
process.exit(0);
