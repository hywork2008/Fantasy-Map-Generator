// Why towns buy only part of their Tools (docs/plan/iron-distribution.md §5「J-1.10 の次に決めること」1): every town's
// month of Tools from the order to the purchase (`setTownToolsPurchaseObserver`: the town's and the farms' sets asked,
// the stock they share, the town's sets after sharing, its treasury and price, the sets bought), every recorded Tools
// and Iron Ingot flow by market, direction and category (`setGoodFlowObserver`), and each market's Tools and Iron Ingot
// stock and price at the month's end.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setTownToolsPurchaseObserver } from "../../../src/extensions/economy/generators/townToolStock";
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

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const watched = new Map(
  getGoods()
    .filter((good: any) => good.name === "Tools" || good.name === "Iron Ingot")
    .map((good: any) => [good.i, good.name as string])
);

let purchases: Record<number, number[]> = {};
setTownToolsPurchaseObserver(event => {
  // [asked, farmAsked, stock, afterStock, treasury, price, bought]
  purchases[event.marketId] = [
    event.asked,
    event.farmAsked,
    event.stock,
    event.afterStock,
    event.treasury,
    event.price,
    event.bought
  ].map(value => round(value, 4));
});
let flows: Record<string, number> = {};
setGoodFlowObserver((flow: any) => {
  const name = watched.get(flow.goodId);
  if (!name || !(flow.units > 0)) return;
  const key = `${flow.marketId ?? 0}|${name}|${flow.direction}|${flow.category}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= months; month++) {
  purchases = {};
  flows = {};
  await advanceWorld(host, { months: 1 });
  const stock: Record<number, Record<string, [number, number]>> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    for (const [goodId, name] of watched) {
      const row = market.goods[goodId];
      if (row) (stock[market.i] ??= {})[name] = [round(row.stock ?? 0), round(row.price ?? 0)];
    }
  }
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      purchases,
      flows: Object.fromEntries(Object.entries(flows).map(([key, value]) => [key, round(value, 4)])),
      stock
    })}\n`
  );
  console.error(`[town-tools-cause] month ${month}`);
}
setTownToolsPurchaseObserver(null);
setGoodFlowObserver(null);
process.exit(0);
