/** Whether a route needs a ship and whether the booked transport may leave. */

import type { Caravan, TradeRouteSegment, TransportAllocation } from "../marketTypes";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { seaDeparturePortBurgId, stageSegments } from "../seaRoutePorts";
import { isSeaClosed } from "../seaSeason";
import { UNIT_EPSILON } from "./epsilons";

/**
 * P0 finite sea fleet (docs/plan/vessel-itinerary-and-finite-trade-fleet.md):
 * when Shipbuilding publishes merchant hulls, open-water segments may not sail on
 * abstract capacity — a reservation must bind at least one shipHullId.
 * Land/river durable assets already refuse departure without a reservation.
 */
export function reservationHasShipHulls(reservation: ReturnType<typeof MerchantTransportAssets.reserve>): boolean {
  if (!reservation) return false;
  return reservation.reservation.allocations.some(
    allocation => allocation.mode === "water" && (allocation.shipHullIds?.length ?? 0) > 0
  );
}

export function routeNeedsSeaHulls(routeSegments: readonly TradeRouteSegment[]): boolean {
  return routeSegments.some(segment => segment.type === "water" || segment.type === "sea");
}

/** Whether the port this stage's sea leg sails from is closed for the season (§10.27). */
export function isLaidUp(caravan: Caravan): boolean {
  const segments = stageSegments(caravan);
  return routeNeedsSeaHulls(segments) && isSeaClosed(seaDeparturePortBurgId(segments));
}

/** Whether a planned allocation + optional reservation may leave the loading berth. */
export function canDepartWithTransportAssets(
  allocations: readonly TransportAllocation[],
  reservation: ReturnType<typeof MerchantTransportAssets.reserve>,
  routeSegments: readonly TradeRouteSegment[]
): boolean {
  const hasLandTransport = allocations.some(allocation => allocation.mode === "land" && allocation.unitCount > 0);
  const hasRiverTransport = allocations.some(allocation => allocation.mode === "river" && allocation.unitCount > 0);
  if (hasLandTransport && !reservation) return false;
  if (hasRiverTransport && !reservation) return false;

  const needsSeaHulls =
    routeNeedsSeaHulls(routeSegments) ||
    allocations.some(allocation => allocation.mode === "water" && allocation.usedSlots > UNIT_EPSILON);
  if (needsSeaHulls && MerchantTransportAssets.isWaterAssetModeActive()) {
    return reservationHasShipHulls(reservation);
  }
  return true;
}
