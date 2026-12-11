// Why Iron Ingot piles up in the iron markets (docs/plan/iron-supply.md §22): each month, for every market, the
// Iron Ingot stock, price over value and price demand (`rawGoodDemand`), and its flows by direction and category;
// and every trade gate an Iron Ingot pair reached, by exporter, importer, stage and reason, with the deals' units
// and the pairs' distance and days; and each market's trade demand (`calculateMarketTradeDemand`, the base of the
// trade reserve), read by wrapping that private method.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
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
setMarketSettings({ harvestVariability: 0 });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const ingot = getGoods().find(good => good.name === "Iron Ingot")!;
let flows: Record<number, Record<string, number>> = {};
let trade: Record<string, { n: number; units: number; km: number; days: number; detail?: Record<string, number> }> = {};

let tradeDemand: Record<number, number> = {};
const markets = Markets as any;
const calculate = markets.calculateMarketTradeDemand.bind(markets);
markets.calculateMarketTradeDemand = (good: { i: number }, marketId: number, ...rest: unknown[]) => {
  const demand = calculate(good, marketId, ...rest);
  if (good.i === ingot.i) tradeDemand[marketId] = demand;
  return demand;
};

setGoodFlowObserver(flow => {
  if (flow.goodId !== ingot.i) return;
  const record = (flows[flow.marketId ?? -1] ??= {});
  const related = flow.relatedGoodId !== undefined ? `>${getGoods().find(g => g.i === flow.relatedGoodId)?.name}` : "";
  const key = `${flow.direction}|${flow.category}${related}`;
  record[key] = (record[key] ?? 0) + flow.units;
});
setTradeStageObserver(event => {
  if (event.goodId !== ingot.i) return;
  const key = `${event.exporterId}>${event.importerId}:${event.stage}${event.reason ? `:${event.reason}` : ""}${
    event.transportLimit ? `:${event.transportLimit}` : ""
  }`;
  const row = (trade[key] ??= { n: 0, units: 0, km: 0, days: 0 });
  row.n++;
  row.units += event.units ?? 0;
  row.km = event.distanceKm ?? row.km;
  row.days = event.durationDays ?? row.days;
  const cost = event.unitCosts;
  if (cost) row.detail = Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, round(v, 3)]));
  const budget = event.flowBudgetUnits;
  if (budget) row.detail = Object.fromEntries(Object.entries(budget).map(([k, v]) => [k, round(v ?? -1, 2)]));
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input, ingot: ingot.i, value: ingot.value })}\n`);
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const markets: Record<number, unknown> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const row = market.goods[ingot.i];
    markets[market.i] = {
      stock: round(row?.stock ?? 0),
      priceOverValue: round((row?.price ?? 0) / ingot.value, 3),
      demand: round(market.rawGoodDemand?.[ingot.i] ?? 0),
      tradeDemand: round(tradeDemand[market.i] ?? -1),
      flows: Object.fromEntries(Object.entries(flows[market.i] ?? {}).map(([k, v]) => [k, round(v)]))
    };
  }
  const tradeOut = Object.fromEntries(
    Object.entries(trade).map(([k, v]) => [k, { ...v, units: round(v.units), km: round(v.km, 0), days: round(v.days, 1) }])
  );
  appendFileSync(output, `${JSON.stringify({ month, days, markets, trade: tradeOut })}\n`);
  console.error(`[ingot] month ${month}`);
  flows = {};
  trade = {};
  tradeDemand = {};
}
setGoodFlowObserver(null);
setTradeStageObserver(null);
