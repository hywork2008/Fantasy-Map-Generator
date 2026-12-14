// The towns' treasuries within the month, town by town (docs/plan/town-purse-intra-month.md §3). At each town's
// production end (`setBurgProductionEndObserver`): its people, the craft credit it drew, its treasury when production
// began and after, its craft workforce and the points used, the calibrated target it left (all goods, and Tools), its
// craft credit ledger (owed, smoothed monthly spend) and its comfortable treasury level; and the goods it made this
// month by value (`getBurgProductionRecords`, units × the market's price). Each month also every market's cash and the
// cash it could lend (`getMarketLendableCash`).
// Rows: towns: [burgId, marketId, people, creditDrawn, treasuryAtStart, treasuryAfter, workforce, used, leftAll,
// leftTools, owed, monthlySpend, comfortable, treasuryAtMonthEnd, consignedOwedAtMonthEnd, consignedOwedAtProduction];
// made: burgId → [[good, value], ...] (top 5). consignedOwed: the worth of the town's consigned goods its market has sold
// and not yet paid for (the market's `craft` claim on that town, payables.ts).
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getBurgProductionRecords, getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getBurgMarketLedger } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getMarketLendableCash } from "../../../src/extensions/economy/generators/craftCredit";
import { craftClaims } from "../../../src/extensions/economy/generators/payables";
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
const goods = getGoods() as any[];
const nameOf = new Map(goods.map(good => [good.i, good.name as string]));
const tools = goods.find(good => good.name === "Tools");

/** What the town's market owes it for consigned goods sold. */
function consignedOwed(burgId: number, marketId: number): number {
  const market = (getMarkets() as any[]).find(candidate => candidate?.i === marketId);
  const byGood = craftClaims(market?.marketTreasury)?.[burgId] as Record<string, [number, number]> | undefined;
  let total = 0;
  for (const [, worth] of Object.values(byGood ?? {})) total += Math.max(0, worth);
  return total;
}

let towns: number[][] = [];
let owedAtProduction = new Map<number, number>();
setBurgProductionEndObserver(event => {
  owedAtProduction.set(event.burgId, consignedOwed(event.burgId, event.marketId));
  const burg = (getWorldContext().pack.burgs ?? [])[event.burgId] as any;
  let leftAll = 0;
  for (const left of event.remainingCalibratedLots.values()) leftAll += Math.max(0, left);
  const credit = getBurgMarketLedger(event.burgId)?.craftCredit;
  towns.push(
    [
      event.burgId,
      event.marketId,
      burg?.population ?? 0,
      event.creditDrawn,
      event.treasuryAtStart,
      event.treasury,
      event.workforce,
      event.used,
      leftAll,
      event.remainingCalibratedLots.get(tools.i) ?? 0,
      credit?.owed ?? 0,
      credit?.monthlySpend ?? 0,
      burg ? getComfortableTreasuryLevel(burg) : 0
    ].map(value => round(value, 3))
  );
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= months; month++) {
  towns = [];
  owedAtProduction = new Map();
  await advanceWorld(host, { months: 1 });
  const burgs = (getWorldContext().pack.burgs ?? []) as any[];
  const markets = getMarkets().filter(Boolean) as any[];
  const priceOf = new Map<number, Map<number, number>>(
    markets.map(market => [
      market.i,
      new Map(Object.entries(market.goods).map(([id, row]: [string, any]) => [Number(id), row?.price ?? 0]))
    ])
  );
  const made: Record<number, [string, number][]> = {};
  for (const row of towns) {
    const burg = burgs[row[0]];
    row.push(round(burg?.treasury ?? 0, 2));
    row.push(round(consignedOwed(row[0], row[1]), 2), round(owedAtProduction.get(row[0]) ?? 0, 2));
    if (!burg) continue;
    const prices = priceOf.get(burg.market) ?? new Map();
    const byGood = new Map<string, number>();
    for (const record of getBurgProductionRecords(burg) as any[]) {
      const name = nameOf.get(record.goodId) ?? String(record.goodId);
      byGood.set(name, (byGood.get(name) ?? 0) + (record.units ?? 0) * (prices.get(record.goodId) ?? 0));
    }
    made[row[0]] = [...byGood]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, value]) => [name, round(value, 1)]);
  }
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      towns,
      made,
      markets: markets.map(market => [
        market.i,
        round(market.marketTreasury?.balance ?? 0),
        round(getMarketLendableCash(market))
      ])
    })}\n`
  );
  console.error(`[town-purse-by-town] month ${month}`);
}
setBurgProductionEndObserver(null);
process.exit(0);
