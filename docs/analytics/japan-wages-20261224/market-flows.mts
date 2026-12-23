// Each market's cash by channel, and the money its named goods moved, a year (docs/plan/wages-rice-price-japan.md §5).
// Conditions as probe.mts. Usage: FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.json> <months>
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const nameOf = new Map(getGoods().map(good => [good.i, good.name]));
type Table = Record<number, Record<string, number>>;
let cash: Table = {}, byGood: Table = {};
const last = new Map<number, number>();
const add = (table: Table, market: number, key: string, amount: number) => {
  const row = (table[market] ??= {});
  row[key] = (row[key] ?? 0) + amount;
};
/** The ledger names no market: whichever balance moved since the last post is the one written. */
const settle = (channel: string) => {
  for (const market of getMarkets()) {
    const now = market.marketTreasury?.balance ?? 0;
    const delta = now - (last.get(market.i) ?? 0);
    if (delta) add(cash, market.i, channel, delta);
    last.set(market.i, now);
  }
};
settle("start");
cash = {};
addMoneyLedger({ post: (kind: string, channel: string) => kind === "market" && settle(channel) } as any);
setMarketGoodMoneyObserver(event => add(byGood, event.marketId, `${event.channel}:${nameOf.get(event.goodId!) ?? "?"}`, event.amount));
const years = [];
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  if (month % 12) continue;
  years.push({ year: month / 12, balance: Object.fromEntries(last), cash, byGood });
  cash = {}; byGood = {};
}
writeFileSync(output, JSON.stringify(years));
process.exit(0);
