// Why a closed market's wool piles up (docs/plan/labor-per-good.md §10.22). Each month and market: the wool dealers'
// room at the month's start (`woolDealerRoom`), the farms' wool offered and bought (`keepHomeWool` then
// `buyRuralGood`), the market's wool stock, priced demand and price over value, and the families' home textile work
// (labour used and capacity, wool need and shortfall). The first line names the closed markets.
// Rows: { month, markets: [{ m, dr: dealer room, off: offered, buy: bought, st, d, p, lu, lc, wn, ws }] }.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketPriceLevel } from "../../../src/extensions/economy/generators/currencySufficiency";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { isClosedWoolMarket } from "../../../src/extensions/economy/generators/woolHerdBalance";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });
const round = (v: number | undefined, d = 3) => (v != null && Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : 0);
const wool = getGoods().find(good => good.name === "Wool")!;
const markets = Markets as any;
let rooms = new Map<number, number>();
let flows = new Map<number, { off: number; buy: number }>();
const collect = markets.collectRuralProductionWithin.bind(markets);
markets.collectRuralProductionWithin = () => {
  const out = collect();
  return out;
};
const buy = markets.buyRuralGood.bind(markets);
markets.buyRuralGood = (market: any, good: any, row: any, offered: number) => {
  if (good.i === wool.i && rooms.size === 0) rooms = new Map(markets.woolDealerRoom);
  const bought = buy(market, good, row, offered);
  if (good.i === wool.i) {
    const f = flows.get(market.i) ?? { off: 0, buy: 0 };
    f.off += offered;
    f.buy += bought;
    flows.set(market.i, f);
  }
  return bought;
};
writeFileSync(output, `${JSON.stringify({ header: true, file: input, closed: getMarkets().filter(m => isClosedWoolMarket(m)).map(m => m.i) })}\n`);
for (let month = 1; month <= Number(length); month++) {
  rooms = new Map();
  flows = new Map();
  await advanceWorld(host, { months: 1 });
  const rows = getMarkets().map(m => {
    const home = m.ruralTextileProduction;
    const f = flows.get(m.i);
    return {
      m: m.i,
      dr: round(rooms.get(m.i)),
      off: round(f?.off),
      buy: round(f?.buy),
      st: round(m.goods[wool.i]?.stock),
      d: round(m.rawGoodDemand?.[wool.i]),
      p: round((m.goods[wool.i]?.price ?? 0) / (wool.value * getMarketPriceLevel(m))),
      lu: round(home?.laborUsed, 1),
      lc: round(home?.laborCapacity, 1),
      wn: round(home?.woolNeedLots),
      ws: round(home?.woolShortLots)
    };
  });
  appendFileSync(output, `${JSON.stringify({ month, markets: rows })}\n`);
  console.error(`[closedWool] month ${month}`);
}
process.exit(0);
