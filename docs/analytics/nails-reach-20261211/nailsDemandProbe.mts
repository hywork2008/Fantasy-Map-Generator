// Why Nails short markets form no trade pair (docs/plan/iron-supply.md §25): each month, for every market, the
// Nails trade demand (`calculateMarketTradeDemand`, the base of the trade reserve), its stock, and its flows by
// direction and category (town and farm buying, shipyard draws, smiths' making, trade), read by wrapping that
// private method and the good-flow observer; with the good's trade lot (`getMarketTradeMinimumUnits`).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> [good name]
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { getMarketTradeMinimumUnits } from "../../../src/extensions/economy/generators/goodsTradeLots";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, goodName = "Nails"] = process.argv.slice(2);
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
setMarketSettings({ harvestVariability: 0 });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const good = getGoods().find(candidate => candidate.name === goodName)!;
let flows: Record<number, Record<string, number>> = {};
let tradeDemand: Record<number, number> = {};
const markets = Markets as any;
const calculate = markets.calculateMarketTradeDemand.bind(markets);
markets.calculateMarketTradeDemand = (target: { i: number }, marketId: number, ...rest: unknown[]) => {
  const demand = calculate(target, marketId, ...rest);
  if (target.i === good.i) tradeDemand[marketId] = demand;
  return demand;
};
setGoodFlowObserver(flow => {
  if (flow.goodId !== good.i) return;
  const record = (flows[flow.marketId ?? -1] ??= {});
  const key = `${flow.direction}|${flow.category}`;
  record[key] = (record[key] ?? 0) + flow.units;
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input, good: good.name, lot: getMarketTradeMinimumUnits(good) })}\n`);
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const rows: Record<number, unknown> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    rows[market.i] = {
      stock: round(market.goods[good.i]?.stock ?? 0),
      tradeDemand: round(tradeDemand[market.i] ?? -1, 3),
      flows: Object.fromEntries(Object.entries(flows[market.i] ?? {}).map(([k, v]) => [k, round(v)]))
    };
  }
  appendFileSync(output, `${JSON.stringify({ month, days, markets: rows })}\n`);
  console.error(`[nails] month ${month}`);
  flows = {};
  tradeDemand = {};
}
setGoodFlowObserver(null);
