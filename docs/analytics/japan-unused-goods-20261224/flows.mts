// Goods flows on a Japanese map (docs/plan/unused-goods-japan.md): one JSON row a year with each good's units by
// direction and category, its stock and mean price, and the clothing need met. "unused" lists the goods the region
// disabled that still moved or stood in stock. Peace, no caravan raids, normal weather.
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getOrCreateFaunaStockTable } from "../../../src/extensions/economy/context/cellTables";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { isGoodDisabledInRegion } from "../../../src/extensions/economy/generators/regionGoods";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const goods = getGoods();
const nameOf = new Map(goods.map(good => [good.i, good.name]));
let flows: Record<string, Record<string, number>> = {};
setGoodFlowObserver(flow => {
  const row = (flows[nameOf.get(flow.goodId)!] ??= {});
  const key = `${flow.direction}:${flow.category}`;
  row[key] = (row[key] ?? 0) + flow.units;
});
const r = (value: number, digits = 2) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
writeFileSync(output, "");
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  if (month % 12) continue;
  const rows: Record<string, unknown> = {};
  const unused: string[] = [];
  for (const good of goods) {
    const stock = getMarkets().reduce((sum, market) => sum + (market.goods[good.i]?.stock ?? 0), 0);
    const prices = getMarkets().map(market => market.goods[good.i]?.price).filter(price => price > 0) as number[];
    const moved = flows[good.name];
    if (!moved && !(stock > 0)) continue;
    rows[good.name] = { stock: r(stock), price: r(prices.reduce((a, b) => a + b, 0) / prices.length, 4), ...Object.fromEntries(Object.entries(moved ?? {}).map(([k, v]) => [k, r(v)])) };
    if (isGoodDisabledInRegion(good.name)) unused.push(good.name);
  }
  const herds: Record<string, number> = {};
  for (const [key, c] of Object.entries(getOrCreateFaunaStockTable() ?? {}) as any) {
    const name = key.slice(key.indexOf(":") + 1);
    herds[name] = r((herds[name] ?? 0) + c.young + c.breeding + c.old, 0);
  }
  appendFileSync(output, `${JSON.stringify({ year: month / 12, unused, herds, goods: rows })}\n`);
  flows = {};
}
process.exit(0);
