/** How long, and for how full a hold, a loading caravan waits. */

import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Caravan, TradeRouteSegment } from "../marketTypes";
import { isLongDistanceTradeEnabled } from "../merchantTradeCapital";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { isAtPort, seaDeparturePortBurgId, stageSegments } from "../seaRoutePorts";
import { getManifestCapacitySlots, getTransportAllocations } from "../tradeCargo";
import { TradeLogisticsSettings } from "../tradeLogisticsSettings";
import { getRouteDistanceKm } from "../tradeRouteDuration";
import { maxWaitDaysForRoute, routeHasWater } from "../tradeSailSchedule";
import { ARRIVAL_DISTANCE_EPSILON_KM } from "./epsilons";
import { payloadUsedSlots } from "./payload";
import { routeNeedsSeaHulls } from "./transportChecks";

/** Route km of the shipment's current stage (§10.19); the whole route without a port transfer. */
export function stageDistanceKm(caravan: Caravan): number {
  const transfer = caravan.portTransfer;
  if (!transfer) return caravan.totalDistance;
  return transfer.atPort ? Math.max(0, caravan.totalDistance - transfer.atKm) : transfer.atKm;
}

/**
 * Where a route's inland stage sets its cargo down for the ship: a route that reaches its first sea
 * leg overland or down river is shipped in two stages (port-freight-queue-and-warehouses.md §4.1,
 * §10.19). A route that starts at sea is already at its zero-length port transfer (§10.32).
 */
export function planPortTransfer(
  routeSegments: readonly TradeRouteSegment[],
  distanceScale: number
): Caravan["portTransfer"] {
  const seaSegmentIndex = routeSegments.findIndex(segment => segment.type === "sea" || segment.type === "water");
  if (seaSegmentIndex < 0) return undefined;
  if (seaSegmentIndex === 0) {
    const portBurgId = seaDeparturePortBurgId(routeSegments);
    return portBurgId === undefined ? undefined : { seaSegmentIndex: 0, atKm: 0, portBurgId, atPort: true };
  }
  const atKm = getRouteDistanceKm(routeSegments.slice(0, seaSegmentIndex), distanceScale);
  const portBurgId = seaDeparturePortBurgId(routeSegments);
  if (!(atKm > ARRIVAL_DISTANCE_EPSILON_KM) || portBurgId === undefined) return undefined;
  return { seaSegmentIndex, atKm, portBurgId };
}

/**
 * The hold a consignment in the port warehouse gathers toward: the largest hull free at the port,
 * or afloat when none is (as cargo is packed for a ship that is coming, §10.11). Without a finite
 * fleet, the largest ship class.
 */
export function portHoldSlots(caravan: Caravan, segments: readonly TradeRouteSegment[]): number {
  const sea = segments.filter(segment => segment.type === "sea" || segment.type === "water");
  const dispatcherMarketId =
    caravan.transportDispatcherMarketId ?? MerchantTransportAssets.getDispatcherMarketId(caravan);
  if (MerchantTransportAssets.isWaterAssetModeActive() && dispatcherMarketId !== null) {
    const largest = MerchantTransportAssets.getLargestAvailableRouteCapacity(
      dispatcherMarketId,
      sea,
      caravan.draftAnimalId,
      { awaitVessel: true }
    );
    if (Number.isFinite(largest) && largest > 0) return largest;
  }
  return getManifestCapacitySlots(getTransportAllocations(sea, Number.POSITIVE_INFINITY, caravan.draftAnimalId));
}

/** Bring persisted loading rows in line with the current route-aware commercial policy. */
export function refreshLoadingPolicy(caravan: Caravan): void {
  if (caravan.state !== "loading" || !caravan.loading) return;
  const logistics = TradeLogisticsSettings.getOptions();
  // Older saves did not mark a shipment that starts in port as a warehouse consignment.
  if (!caravan.portTransfer && routeNeedsSeaHulls(caravan.routeSegments.slice(0, 1))) {
    caravan.portTransfer = planPortTransfer(caravan.routeSegments, getWorldContext().distanceScale);
    if (isAtPort(caravan))
      caravan.loading.plannedCapacitySlots = Math.max(
        payloadUsedSlots(caravan),
        portHoldSlots(caravan, caravan.routeSegments)
      );
  }
  const segments = stageSegments(caravan);
  caravan.loading.maxWaitDays = maxWaitDaysForRoute(segments, stageDistanceKm(caravan), {
    maxWaitDaysLand: logistics.maxWaitDaysLand,
    maxWaitDaysSea: logistics.maxWaitDaysSea,
    maxWaitDaysShortSea: logistics.maxWaitDaysShortSea,
    shortSeaDistanceKm: logistics.shortSeaDistanceKm
  });
  // Cargo bound for the port warehouse goes however little it fills a cart: it is not called
  // off as thin and sent back (§10.19). Cargo already in port follows its sea loading policy.
  if (caravan.portTransfer && !isAtPort(caravan)) caravan.loading.minSailUtilization = 0;
  // Paid cargo by road goes once its wait is over, however little of a cart it fills: carriers
  // took mixed loads, and the house had bought the goods for that buyer (§10.24).
  if (
    !routeHasWater(segments) &&
    caravan.sellerType === "market" &&
    caravan.buyerType === "market" &&
    isLongDistanceTradeEnabled()
  )
    caravan.loading.minSailUtilization = 0;

  // Carts have no sailing calendar. Clear stale fields from saves made before this distinction.
  if (!routeHasWater(segments)) {
    caravan.loading.sailScheduleDays = undefined;
    caravan.loading.nextSailDay = undefined;
  }
}
