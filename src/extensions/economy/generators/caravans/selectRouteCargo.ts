/** Which deals of a route ride along. */

import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Good } from "../goods-generator";
import type { Deal, TradeRouteSegment } from "../marketTypes";
import {
  getRouteMaxTemperatureC,
  isGoodTradePermittedForShipment,
  MIN_TRADE_PROFIT
} from "../tradeOpportunityEstimator";

/**
 * Decides which of a route's bundled deals become one caravan's cargo. `maintenanceCost` is a
 * one-time cost for the whole trip, not per deal: as long as the bundle's combined cargo can
 * cover it once, every eligible deal on that route rides along together — a high-value deal can
 * fund the trip while low-value deals that could never justify a dedicated caravan alone travel
 * as "filler" cargo. A bundle is always homogeneous in seller/buyer type (see the `bundles` map
 * key in buildDealBundles()), so it never mixes market↔market deals with burg↔market deals.
 */
export function selectRouteCargo(
  deals: Deal[],
  goods: Good[],
  durationDays: number,
  maxLoadingWaitDays: number,
  maintenanceCost: number,
  routeSegments: readonly TradeRouteSegment[],
  refrigeratedTransport?: boolean
): Deal[] {
  const world = getWorldContext();
  const routeMaxTemperatureC = getRouteMaxTemperatureC(routeSegments, world.pack.cells?.g, world.grid.cells?.temp);
  // Good ids start at 1: look goods up by id, not by position in the catalogue.
  const goodById = new Map(goods.map(good => [good.i, good]));
  const eligible = deals.filter(deal => {
    const good = goodById.get(deal.good);
    return Boolean(
      good &&
        isGoodTradePermittedForShipment(
          good,
          durationDays,
          maxLoadingWaitDays,
          routeSegments,
          routeMaxTemperatureC,
          refrigeratedTransport
        )
    );
  });
  if (!eligible.length) return [];

  // Market-to-market deals have already passed the full route-level profit check in
  // Markets.runGlobalTrade (including this same shared-maintenanceCost bundling), so trust them.
  if (eligible[0].sellerType === "market" && eligible[0].buyerType === "market") return eligible;

  // Burg↔market deals represent local market aggregation and retain no margin of their own, so
  // use the bundle's combined cargo value as a conservative upper bound: the trip only happens
  // if that combined value can cover the route's fixed cost once.
  const combinedValue = eligible.reduce((sum, deal) => sum + deal.price * deal.units, 0);
  return combinedValue - maintenanceCost >= MIN_TRADE_PROFIT ? eligible : [];
}
