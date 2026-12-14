// Why the towns' treasuries run dry (docs/plan/iron-distribution.md §5「J-1.11 の次に決めること（2）」1). Each month:
// every change of a town treasury summed by channel over the map (`setMoneyLedger`, account kind "burg"); the towns'
// treasuries (sum, and the towns at or below 0.01 after the month); at each town's production end
// (`setBurgProductionEndObserver`), the towns with an empty treasury and calibrated target left unmade, with the target
// left of every good summed by good name; the craft credit (`BurgMarketLedger.craftCredit`: owed, smoothed monthly
// spend) summed over the towns, and the cash the markets could lend (`getMarketLendableCash`).
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { setMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getBurgMarketLedger } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getMarketLendableCash } from "../../../src/extensions/economy/generators/craftCredit";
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
const nameOf = new Map((getGoods() as any[]).map(good => [good.i, good.name as string]));

let channels: Record<string, number[]> = {};
setMoneyLedger({
  post(kind, channel, delta) {
    if (kind !== "burg" || !delta) return;
    // [in, out]
    const row = (channels[channel] ??= [0, 0]);
    if (delta > 0) row[0] += delta;
    else row[1] -= delta;
  }
});
let end = { towns: 0, emptyAfter: 0, emptyLeaving: 0, workforce: 0, used: 0, unusedEmptyLeaving: 0 };
let leftByGood: Record<string, number> = {};
setBurgProductionEndObserver(event => {
  end.towns += 1;
  end.workforce += event.workforce;
  end.used += event.used;
  const empty = !(event.treasury > 0.01);
  if (empty) end.emptyAfter += 1;
  let leaves = false;
  for (const [goodId, left] of event.remainingCalibratedLots) {
    if (!(left > 0.01)) continue;
    leaves = true;
    if (empty) leftByGood[nameOf.get(goodId) ?? String(goodId)] = (leftByGood[nameOf.get(goodId) ?? String(goodId)] ?? 0) + left;
  }
  if (leaves && empty) {
    end.emptyLeaving += 1;
    end.unusedEmptyLeaving += Math.max(0, event.workforce - event.used);
  }
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= months; month++) {
  channels = {};
  end = { towns: 0, emptyAfter: 0, emptyLeaving: 0, workforce: 0, used: 0, unusedEmptyLeaving: 0 };
  leftByGood = {};
  await advanceWorld(host, { months: 1 });
  let treasury = 0;
  let emptyTowns = 0;
  let towns = 0;
  let owed = 0;
  let monthlySpend = 0;
  for (const burg of (getWorldContext().pack.burgs ?? []) as any[]) {
    if (!burg?.i || burg.removed) continue;
    towns += 1;
    treasury += burg.treasury ?? 0;
    if (!((burg.treasury ?? 0) > 0.01)) emptyTowns += 1;
    const credit = getBurgMarketLedger(burg.i)?.craftCredit;
    owed += credit?.owed ?? 0;
    monthlySpend += credit?.monthlySpend ?? 0;
  }
  let lendable = 0;
  let marketCash = 0;
  for (const market of getMarkets() as any[]) {
    if (!market) continue;
    lendable += getMarketLendableCash(market);
    marketCash += market.marketTreasury?.balance ?? 0;
  }
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      towns,
      treasury: round(treasury),
      emptyTowns,
      credit: { owed: round(owed), monthlySpend: round(monthlySpend) },
      markets: { cash: round(marketCash), lendable: round(lendable) },
      end: Object.fromEntries(Object.entries(end).map(([k, v]) => [k, round(v, 3)])),
      leftByGood: Object.fromEntries(Object.entries(leftByGood).map(([k, v]) => [k, round(v, 2)])),
      channels: Object.fromEntries(Object.entries(channels).map(([k, [i, o]]) => [k, [round(i), round(o)]]))
    })}\n`
  );
  console.error(`[town-purse] month ${month}`);
}
setMoneyLedger(null);
setBurgProductionEndObserver(null);
process.exit(0);
