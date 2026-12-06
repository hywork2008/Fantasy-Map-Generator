/**
 * Forest tar kilns, T2 (docs/plan/forest-tar-kilns.md §4): the Tar, Ropes and kiln flows of a map, month by month.
 * Per month: every recorded flow of Tar, Ropes, Wood, Charcoal and Resin by direction and category, and per market
 * the Tar stock, price and kiln ledger (capacity, barrels burned, running draw, wood felled).
 *
 *   FMG_SETTINGS='{"forestTarKilns":"off"}' npx tsx docs/analytics/forest-tar-kilns-20261206/flows.mts <map.fmg> <out.json> [months=12]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 12);
if (!input || !output) throw new Error("Usage: flows.mts <map.fmg> <out.json> [months=12]");
const GOODS = ["Tar", "Ropes", "Wood", "Charcoal", "Resin"];
const round = (value: number, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
if (process.env.FMG_SETTINGS) setMarketSettings(JSON.parse(process.env.FMG_SETTINGS));
const names = new Map(getGoods().map(good => [good.i, good.name]));
const tarId = getGoods().find(good => good.name === "Tar")?.i ?? -1;

let flows: Record<string, number> = {};
setGoodFlowObserver(flow => {
  const name = names.get(flow.goodId);
  if (!name || !GOODS.includes(name) || !(flow.units > 0)) return;
  const key = `${name}:${flow.direction}:${flow.category}`;
  flows[key] = round((flows[key] ?? 0) + flow.units);
});

const rows: unknown[] = [];
for (let month = 1; month <= months; month++) {
  flows = {};
  await advanceWorld(host, { months: 1 });
  const markets = getMarkets()
    .filter(market => market?.i)
    .map(market => {
      const kilns = market.forestTarKilns;
      return {
        market: market.i,
        tarStock: round(market.goods[tarId]?.stock ?? 0),
        tarPrice: round(market.goods[tarId]?.price ?? 0),
        kilnCapacity: round(kilns?.capacityLots ?? 0),
        kilnLots: round(kilns?.lots ?? 0),
        kilnDraw: round(kilns?.monthlyDraw ?? 0),
        kilnWood: round(kilns?.woodFelled ?? 0)
      };
    });
  rows.push({ month, flows, markets });
  console.error(`[tar-flows] month ${month}/${months}`);
}
setGoodFlowObserver(null);
writeFileSync(output, JSON.stringify({ input, settings: process.env.FMG_SETTINGS ?? "{}", months: rows }, null, 1));
host.dispose();
