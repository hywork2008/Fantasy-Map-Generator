// How the importer's price moves while paid cargo is on the road, and who bears it (docs/plan/labor-per-good.md
// §10.26). Records every paid booking into the export warehouse (all goods) with the destination's price that day, and
// every paid cargo item settled on arrival or lost (`setCargoSettlementObserver`) with the destination's price on
// arrival and the price paid; each month, every market's cash, the house's working capital and what it has locked.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getApi } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setCargoSettlementObserver } from "../../../src/extensions/economy/generators/caravans";
import { ExportStaging } from "../../../src/extensions/economy/generators/exportStaging";
import { getWarPriceModifier } from "../../../src/extensions/economy/generators/marketPricing";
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
const r = (v: number | undefined) => (v === undefined ? undefined : Math.round(v * 1000) / 1000);
const day = () => Math.floor((getApi().simulationContext as any)?.tickCount ?? 0);
const quoted = (marketId: number, goodId: number) => {
  const market = getMarkets().find(m => m.i === marketId);
  const price = market?.goods[goodId]?.price;
  return price ? price * getWarPriceModifier(market!.centerBurgId, goodId) : undefined;
};
let bookings: unknown[] = [];
let settlements: unknown[] = [];
const book = ExportStaging.bookFromRetail.bind(ExportStaging);
ExportStaging.bookFromRetail = input => {
  const lot = book(input);
  if (lot && input.dealId !== undefined)
    bookings.push({
      day: day(),
      dealId: input.dealId,
      goodId: input.goodId,
      from: input.marketId,
      to: input.destinationMarketId,
      units: r(input.units),
      goodsUnitCost: r(input.goodsUnitCost),
      freightUnitCost: r(input.freightUnitCost),
      unitCost: r(input.unitCost),
      saleUnitPrice: r(input.saleUnitPrice),
      ordered: Boolean(input.orderedByImporter),
      durationDays: r(input.durationDays),
      destPrice: r(quoted(input.destinationMarketId, input.goodId))
    });
  return lot;
};
setCargoSettlementObserver(event => {
  settlements.push({
    day: day(),
    ...event,
    units: r(event.units),
    lockedCapital: r(event.lockedCapital),
    saleUnitPrice: r(event.saleUnitPrice),
    arrivalUnitPrice: r(event.arrivalUnitPrice),
    paidUnitPrice: r(event.paidUnitPrice)
  });
});
const goods = getGoods().map(good => ({ i: good.i, name: good.name, value: good.value }));
writeFileSync(output, `${JSON.stringify({ header: true, file: input, goods })}\n`);
for (let month = 1; month <= Number(length); month++) {
  bookings = [];
  settlements = [];
  await advanceWorld(host, { months: 1 });
  const markets = getMarkets().map(m => ({
    i: m.i,
    cash: r(m.marketTreasury?.balance),
    capital: r(m.marketTreasury?.tradeWorkingCapital),
    locked: r(m.marketTreasury?.tradeCapitalLocked),
    escrow: r(m.marketTreasury?.tradeEscrow)
  }));
  appendFileSync(output, `${JSON.stringify({ month, day: day(), markets, bookings, settlements })}\n`);
  console.error(`[transit] month ${month}`);
}
process.exit(0);
