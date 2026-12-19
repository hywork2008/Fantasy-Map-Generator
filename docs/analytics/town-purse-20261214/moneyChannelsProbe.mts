// Where the markets' cash goes (docs/plan/town-purse-intra-month.md §4 item 2). Each month: every change of every
// account (`setMoneyLedger`: market, burg, state, guild) summed by kind and channel over the map, as [in, out]; and per
// market its cash, its claims by kind (`sumClaims`) and the cash it could lend (`getMarketLendableCash`).
// Rows: { month, channels: { "<kind>|<channel>": [in, out] }, markets: [[i, balance, lendable, { claimKind: owed }]] }.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { setMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getMarketLendableCash } from "../../../src/extensions/economy/generators/craftCredit";
import { sumClaims } from "../../../src/extensions/economy/generators/payables";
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
const CLAIM_KINDS = ["ruralGrain", "ruralHay", "ruralGoods", "salt", "craft"] as const;

let channels: Record<string, number[]> = {};
setMoneyLedger({
  post(kind, channel, delta) {
    if (!delta) return;
    const row = (channels[`${kind}|${channel}`] ??= [0, 0]);
    if (delta > 0) row[0] += delta;
    else row[1] -= delta;
  }
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= months; month++) {
  channels = {};
  await advanceWorld(host, { months: 1 });
  const markets = (getMarkets().filter(Boolean) as any[]).map(market => {
    const treasury = market.marketTreasury;
    const claims: Record<string, number> = {};
    for (const kind of CLAIM_KINDS) {
      const owed = treasury ? sumClaims(treasury, [kind as any]) : 0;
      if (owed) claims[kind] = round(owed);
    }
    return [market.i, round(treasury?.balance ?? 0), round(getMarketLendableCash(market)), claims];
  });
  const rounded = Object.fromEntries(
    Object.entries(channels).map(([key, [into, out]]) => [key, [round(into), round(out)]])
  );
  appendFileSync(output, `${JSON.stringify({ month, channels: rounded, markets })}\n`);
  console.error(`[money-channels] month ${month}`);
}
setMoneyLedger(null);
process.exit(0);
