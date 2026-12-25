/** Shipments due to leave that find no free cart or hull. */

import { getGoods, getWorldContext } from "@/extensions/economy/economyContext";
import { isShipyardViabilityCheckEnabled } from "@/simulation/shipyardBuildSettings";
import { getStaleLotDays } from "../exportStaging";
import type { Caravan, TransportAllocation } from "../marketTypes";
import { isLongDistanceTradeEnabled, recordStaleLotCancelled } from "../merchantTradeCapital";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { getPortHullWaitMonthKey, recordPortHullWait } from "../portHullWaits";
import { waitingPortBurgId } from "../portWarehouses";
import { seaDepartureMarketId, stageSegments } from "../seaRoutePorts";
import { getSeaFreightShare, getTransportCost } from "../tradeOpportunityEstimator";
import { calculateRouteDurationDays, getRouteDistanceKm } from "../tradeRouteDuration";
import { getTownHullWaitObserver } from "../tradeStageObserver";
import { restoreLoadingCargoToOrigin, sellStaleCargoAtPort } from "./cargoGivenUp";
import { payloadUsedSlots } from "./payload";
import { routeNeedsSeaHulls } from "./transportChecks";

/**
 * Days more that sea cargo waits in port for a ship than cargo for the road. Durable goods lay in
 * the port warehouses for a season: the Hanse laid ships up from Martinmas to Candlemas and the
 * cargo waited the winter for the spring sailing, and cargo for the monsoon voyages waited months
 * for the wind (port-freight-queue-and-warehouses.md §4.4, §10.11). Perishable cargo spoils first
 * by its freshness clock.
 */
const PORT_SEASON_WAIT_DAYS = 90;

/**
 * A paid shipment that is due to sail but finds no carts or hull free keeps waiting, up to the
 * same limit as a warehouse lot, and sea cargo a season more; then it is called off. Cargo still at
 * its origin goes back there with its capital (docs/plan/long-distance-merchant-reach-capital.md
 * §5.3, §15); cargo waiting in port is sold there (§10.20).
 */
export function waitForTransport(caravan: Caravan): "waiting" | "cancelled" {
  if (!caravan.loading || caravan.sellerType !== "market" || !isLongDistanceTradeEnabled()) return "waiting";
  const segments = stageSegments(caravan);
  const durationDays = calculateRouteDurationDays(segments, getWorldContext().distanceScale);
  const seaWait = routeNeedsSeaHulls(segments) ? PORT_SEASON_WAIT_DAYS : 0;
  if (caravan.loading.waitedDays <= getStaleLotDays({ durationDays }) + seaWait) return "waiting";
  const portBurgId = waitingPortBurgId(caravan);
  if (portBurgId !== undefined) sellStaleCargoAtPort(caravan, portBurgId);
  else {
    recordStaleLotCancelled(caravan.payload.reduce((sum, item) => sum + (item.lockedCapital ?? 0), 0));
    restoreLoadingCargoToOrigin(caravan);
  }
  caravan.state = "lost";
  return "cancelled";
}

/**
 * Cargo between a town and its market books no trade, so matching never sees it wait for a hull:
 * it is counted here, once a month, with the freight its sea legs would charge
 * (shipbuilding-viability.md §8.5, §9.2).
 */
export function recordTownCargoHullWait(
  caravan: Caravan,
  reservationFailed: boolean,
  allocations: readonly TransportAllocation[]
): void {
  if (!caravan.loading || (caravan.sellerType !== "burg" && caravan.buyerType !== "burg")) return;
  const monthKey = getPortHullWaitMonthKey();
  if (caravan.loading.hullWaitMonthKey === monthKey) return;
  const first = caravan.loading.hullWaitMonthKey === undefined;
  caravan.loading.hullWaitMonthKey = monthKey;
  const routeKm = getRouteDistanceKm(caravan.routeSegments, getWorldContext().distanceScale);
  const seaShare = getSeaFreightShare(caravan.routeSegments);
  let seaFreight = 0;
  for (const item of caravan.payload) {
    const good = getGoods().find(candidate => candidate.i === item.goodId);
    if (good) seaFreight += getTransportCost(routeKm, good, caravan.routeSegments) * item.units * seaShare;
  }
  const portBurgId = waitingPortBurgId(caravan);
  recordPortHullWait("town", portBurgId, payloadUsedSlots(caravan), seaFreight, first);
  // With the viability check on, a town's waiting cargo asks for a hull too (shipbuilding-viability.md §9.7 3).
  const dispatcherMarketId =
    caravan.transportDispatcherMarketId ?? MerchantTransportAssets.getDispatcherMarketId(caravan);
  if (isShipyardViabilityCheckEnabled() && dispatcherMarketId !== null && portBurgId !== undefined)
    MerchantTransportAssets.recordTownSeaHullWait(dispatcherMarketId, payloadUsedSlots(caravan), portBurgId);
  const observe = getTownHullWaitObserver();
  if (observe) {
    // The same port market the reservation looked in (`reservationItinerary`).
    const portMarketId = seaDepartureMarketId(caravan.routeSegments) ?? undefined;
    observe({
      caravanId: caravan.i,
      portBurgId,
      portMarketId,
      usedSlots: payloadUsedSlots(caravan),
      reservationFailed,
      hasLandAllocation: allocations.some(allocation => allocation.mode === "land" && allocation.unitCount > 0),
      ...MerchantTransportAssets.describeFreeHulls(portBurgId, portMarketId)
    });
  }
}
