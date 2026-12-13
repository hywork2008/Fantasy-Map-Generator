/**
 * What an importing market already has on the way, and how many more days of demand it must hold for the cargo it
 * orders now (docs/plan/iron-distribution.md §5 J-1.6 step 3, options R1 and R2). The trade asked each month for the
 * reserve less the stock, not counting the cargo still on the road: with routes of 20 to 100 days it ordered again
 * before the last cargo came, the cargo came together and the price fell. And it held one month's demand, so nothing
 * was laid in before the sea closed for the winter.
 */

import { getCaravans, getExportStagingLots } from "@/extensions/economy/context/trade";
import type { TradeRouteSegment } from "./marketTypes";
import { daysToSeaDeparture, seaDeparturePortBurgId } from "./seaRoutePorts";
import { daysUntilSeaBookableFrom } from "./seaSeason";

/** The trade runs once a month: the days the reserve covers before the next order. */
export const TRADE_CYCLE_DAYS = 30;

/**
 * Units on the way to each market, by market and good id: the export warehouse lots booked for it, and the cargo of
 * the market-to-market caravans loading or on the road to it (with what waits in port for a hull). Not the staple food
 * riding free room (settled apart), nor a town's cargo for its market, which is in that market's stock already.
 */
export function getInboundTradeUnits(): Map<number, Map<number, number>> {
  const inbound = new Map<number, Map<number, number>>();
  const add = (marketId: number, goodId: number, units: number) => {
    if (!(units > 0)) return;
    const byGood = inbound.get(marketId) ?? new Map<number, number>();
    byGood.set(goodId, (byGood.get(goodId) ?? 0) + units);
    inbound.set(marketId, byGood);
  };
  for (const lot of getExportStagingLots()) add(lot.destinationMarketId, lot.goodId, lot.units);
  for (const caravan of getCaravans()) {
    if (caravan.state !== "loading" && caravan.state !== "transit") continue;
    if (caravan.buyerType !== "market" || caravan.sellerType !== "market") continue;
    for (const item of caravan.payload) if (!item.isFoodCoLoad) add(caravan.buyer, item.goodId, item.units);
  }
  return inbound;
}

/**
 * Days of demand an importer holds beyond the cycle's reserve for cargo ordered now on a route: the journey, the wait
 * to load, and, where the sea leg's port is shut when the next cycle's cargo would sail, the days until it may be
 * booked again past the cycle. 0 for a route of no days in the open season.
 */
export function getPipelineExtraDays(
  route: { durationDays: number; segments: readonly TradeRouteSegment[] | undefined },
  loadingWaitDays: number
): number {
  const nextBooking = daysUntilSeaBookableFrom(
    seaDeparturePortBurgId(route.segments),
    TRADE_CYCLE_DAYS,
    daysToSeaDeparture(route.segments)
  );
  return Math.max(0, route.durationDays + Math.max(0, loadingWaitDays) + nextBooking - TRADE_CYCLE_DAYS);
}
