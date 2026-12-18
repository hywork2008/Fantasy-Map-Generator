// Why caravans carry wool into a market whose wool sits at the price floor (docs/plan/labor-per-good.md §10.22).
// Each month: every wool trade-stage event (ordinary candidates, speculative opportunities, refusals, deals) with
// both markets' price and stock at that moment, every wool booking into the export warehouse with its sale price,
// every paid cargo's settlement on arrival, all goods (`settleArrival`: the sale against the house's locked capital),
// and every market's wool price, value ratio, stock, port flag, closed-market flag and herd factor. Before §10.23 the
// closed flag meant a market without a port (the run of 19f091bc8); from §10.23 a market no trade route joins to one.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { ExportStaging } from "../../../src/extensions/economy/generators/exportStaging";
import { MerchantTradeCapital } from "../../../src/extensions/economy/generators/merchantTradeCapital";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { getWoolExportPortIds } from "../../../src/extensions/economy/generators/woolExport";
import { getWoolOpenMarketIds } from "../../../src/extensions/economy/generators/woolHerdBalance";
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
const wool = getGoods().find(good => good.name === "Wool")!;
const r = (v: number | undefined) => (v === undefined ? undefined : Math.round(v * 1000) / 1000);
const side = (id: number) => {
  const row = getMarkets().find(m => m.i === id)?.goods[wool.i];
  return { p: r(row?.price), s: r(row?.stock) };
};
let events: unknown[] = [];
let bookings: unknown[] = [];
let arrivals = { count: 0, sale: 0, locked: 0, losses: 0, lossAmount: 0, delivered: 0 };
const settle = MerchantTradeCapital.settleArrival.bind(MerchantTradeCapital);
MerchantTradeCapital.settleArrival = (marketId, locked, buyerId, saleValue = 0, escrow = 0, countAsArrival = true) => {
  if (locked > 0 && buyerId !== undefined) {
    arrivals.count++;
    arrivals.sale += saleValue;
    arrivals.locked += locked;
    if (countAsArrival) arrivals.delivered++;
    if (saleValue < locked) {
      arrivals.losses++;
      arrivals.lossAmount += locked - saleValue;
    }
  }
  return settle(marketId, locked, buyerId, saleValue, escrow, countAsArrival);
};
setTradeStageObserver(event => {
  if (event.goodId !== wool.i) return;
  events.push({ ...event, ex: side(event.exporterId), im: side(event.importerId) });
});
const book = ExportStaging.bookFromRetail.bind(ExportStaging);
ExportStaging.bookFromRetail = input => {
  if (input.goodId === wool.i)
    bookings.push({
      from: input.marketId,
      to: input.destinationMarketId,
      units: r(input.units),
      goodsUnitCost: r(input.goodsUnitCost),
      freightUnitCost: r(input.freightUnitCost),
      saleUnitPrice: r(input.saleUnitPrice),
      toPrice: side(input.destinationMarketId).p
    });
  return book(input);
};
writeFileSync(output, `${JSON.stringify({ header: true, file: input, woolValue: wool.value, woolId: wool.i })}\n`);
for (let month = 1; month <= Number(length); month++) {
  events = [];
  bookings = [];
  arrivals = { count: 0, sale: 0, locked: 0, losses: 0, lossAmount: 0, delivered: 0 };
  await advanceWorld(host, { months: 1 });
  const ports = getWoolExportPortIds();
  const open = getWoolOpenMarketIds(ports);
  const markets = getMarkets().map(m => ({
    i: m.i,
    port: ports.has(m.i),
    closed: !open.has(m.i),
    herd: r(m.woolHerdFactor),
    p: r(m.goods[wool.i]?.price),
    ratio: r((m.goods[wool.i]?.price ?? 0) / wool.value),
    s: r(m.goods[wool.i]?.stock)
  }));
  appendFileSync(output, `${JSON.stringify({ month, markets, bookings, events, arrivals })}\n`);
  console.error(`[trade] month ${month}`);
}
process.exit(0);
