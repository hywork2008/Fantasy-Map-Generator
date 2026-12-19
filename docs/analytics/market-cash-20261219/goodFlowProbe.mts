// The markets' goods in and out, at each market's own price when they move (docs/plan/labor-per-good.md §10.27): every
// recorded good flow with a market (`setGoodFlowObserver`), summed monthly by direction and category, in units and in
// worth (units × the market's price of the good at that moment), and by good for the largest; with the markets'
// stock worth at each month's end. Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getApi } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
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
const byId = new Map<number, any>();
const marketOf = (id: number) => {
  if (!byId.has(id) || byId.get(id) !== getMarkets().find(m => m.i === id)) byId.set(id, getMarkets().find(m => m.i === id));
  return byId.get(id);
};
let byCategory = new Map<string, [number, number]>();
let byGood = new Map<string, number>();
setGoodFlowObserver(flow => {
  if (flow.marketId === undefined || flow.direction === "transfer") return;
  const price = marketOf(flow.marketId)?.goods[flow.goodId]?.price ?? 0;
  const worth = flow.units * Math.max(0, price);
  const key = `${flow.direction}|${flow.category}`;
  const row = byCategory.get(key) ?? [0, 0];
  row[0] += flow.units;
  row[1] += worth;
  byCategory.set(key, row);
  const goodKey = `${key}|${names.get(flow.goodId) ?? flow.goodId}`;
  byGood.set(goodKey, (byGood.get(goodKey) ?? 0) + worth);
});
const stockWorth = () => {
  const worth: Record<string, number> = {};
  for (const m of getMarkets())
    for (const [goodId, row] of Object.entries(m.goods)) {
      const value = Math.max(0, row.stock ?? 0) * Math.max(0, row.price ?? 0);
      if (value > 0) worth[names.get(Number(goodId)) ?? goodId] = (worth[names.get(Number(goodId)) ?? goodId] ?? 0) + value;
    }
  for (const key of Object.keys(worth)) worth[key] = Math.round(worth[key]);
  return worth;
};
writeFileSync(output, `${JSON.stringify({ header: true, file: input, stockWorth: stockWorth() })}\n`);
for (let month = 1; month <= Number(length); month++) {
  byCategory = new Map();
  byGood = new Map();
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  const categories = Object.fromEntries([...byCategory].map(([k, [u, w]]) => [k, [Math.round(u), Math.round(w)]]));
  const goods = Object.fromEntries([...byGood].filter(([, w]) => Math.abs(w) >= 50).map(([k, w]) => [k, Math.round(w)]));
  appendFileSync(
    output,
    `${JSON.stringify({ month, calendar: `${context?.currentYear}-${context?.currentMonth}`, stockWorth: stockWorth(), categories, goods })}\n`
  );
  console.error(`[flow] month ${month}`);
}
process.exit(0);
