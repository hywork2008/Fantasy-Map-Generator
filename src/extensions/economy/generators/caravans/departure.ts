/** A loading caravan sets off, waits or is called off. */

import { getSimulationDay, getWorldContext } from "@/extensions/economy/economyContext";
import { payDepartureFreight } from "../carrierFreight";
import { tryCoLoadFoodOntoCaravan } from "../foodCoLoad";
import { utilizationOf } from "../marketFlowBudget";
import type { Caravan, TradeRouteSegment } from "../marketTypes";
import { isLongDistanceTradeEnabled } from "../merchantTradeCapital";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { recordSeaDeparture, waitingPortBurgId } from "../portWarehouses";
import { recordRouteTraffic } from "../publicWorks";
import { isAtPort, stageSegments } from "../seaRoutePorts";
import { getManifestCapacitySlots, getTransportAllocations } from "../tradeCargo";
import { recordCaravanCorridor } from "../tradeCorridorLedger";
import { TradeLogisticsSettings } from "../tradeLogisticsSettings";
import {
  decideSailDeparture,
  isLocalLandRoute,
  nextScheduledSailDay,
  routeHasWater,
  sailDecisionFromReason
} from "../tradeSailSchedule";
import { getCargoDepartureObserver } from "../tradeStageObserver";
import { payPortStorage, restoreLoadingCargoToOrigin } from "./cargoGivenUp";
import { UNIT_EPSILON } from "./epsilons";
import { reservationItinerary } from "./itinerary";
import { refreshLoadingPolicy, stageDistanceKm } from "./loadingPolicy";
import { resolveMerchantOrganizationId } from "./merchantHouse";
import { discardFreshPayload, payloadUsedSlots } from "./payload";
import { canDepartWithTransportAssets, reservationHasShipHulls, routeNeedsSeaHulls } from "./transportChecks";
import { recordTownCargoHullWait, waitForTransport } from "./waitForTransport";

/**
 * Days beyond its loading wait that a thin hold of paid cargo in port waits for more freight to the
 * same port before it sails as it is. A master took on freight for weeks before he sailed, and the
 * merchant's goods lay on the quay meanwhile rather than going back to the shop (§10.25).
 */
const PORT_THIN_HOLD_DAYS = 30;

/** Paid cargo in its port of departure, which waits for a fuller hold instead of being called off. */
function holdsThinInPort(caravan: Caravan): boolean {
  return (
    caravan.sellerType === "market" &&
    caravan.buyerType === "market" &&
    isLongDistanceTradeEnabled() &&
    waitingPortBurgId(caravan) !== undefined
  );
}

/** The sailing decision for the hold as it is now; null when the caravan is due to leave. */
function decideDeparture(
  caravan: Caravan,
  loading: NonNullable<Caravan["loading"]>,
  segments: readonly TradeRouteSegment[],
  usedSlots: number
): "waiting" | "cancelled" | null {
  const planned = loading.plannedCapacitySlots;
  const util = utilizationOf(usedSlots, planned);
  const dayOfMonth = getSimulationDay();
  const logistics = TradeLogisticsSettings.getOptions();
  const waterRoute = routeHasWater(segments);
  const sailDays = waterRoute ? (loading.sailScheduleDays?.length ? loading.sailScheduleDays : logistics.sailDays) : [];
  if (waterRoute) {
    loading.nextSailDay = nextScheduledSailDay(dayOfMonth, sailDays);
    loading.sailScheduleDays = [...sailDays];
  }

  const reason = decideSailDeparture({
    utilization: util,
    targetUtilization: loading.targetUtilization,
    minSailUtilization: loading.minSailUtilization,
    waitedDays: loading.waitedDays,
    maxWaitDays: loading.maxWaitDays,
    dayOfMonth,
    sailDays,
    immediateDispatch: isLocalLandRoute(segments, stageDistanceKm(caravan)),
    unitEpsilon: UNIT_EPSILON
  });
  const decision = sailDecisionFromReason(reason);
  caravan.departReason = reason === "waiting" ? "waiting" : reason;

  if (decision === "waiting") return "waiting";
  if (decision === "cancelled") {
    if (!holdsThinInPort(caravan)) {
      restoreLoadingCargoToOrigin(caravan);
      caravan.state = "lost";
      return "cancelled";
    }
    if (loading.waitedDays < loading.maxWaitDays + PORT_THIN_HOLD_DAYS) {
      caravan.departReason = "waiting";
      return "waiting";
    }
    caravan.departReason = "depart-overdue";
  }
  return null;
}

/** Reserves the carts, barge or hull for this stage; null when the shipment has to wait for them. */
function bookTransport(caravan: Caravan, segments: readonly TradeRouteSegment[], usedSlots: number, atPort: boolean) {
  // A consignment gathered in port can need several of the road vehicles actually available.
  const dispatcherMarketId =
    caravan.transportDispatcherMarketId ?? MerchantTransportAssets.getDispatcherMarketId(caravan);
  if (dispatcherMarketId === null) return null;
  let allocations = getTransportAllocations(segments, Math.max(usedSlots, UNIT_EPSILON), caravan.draftAnimalId, atPort);
  for (const allocation of allocations) allocation.usedSlots = usedSlots;
  if (atPort && allocations.some(allocation => allocation.mode === "land")) {
    const convoy = MerchantTransportAssets.getAvailableLandConvoy(dispatcherMarketId, usedSlots, caravan.draftAnimalId);
    if (!convoy) return null;
    allocations = [...convoy, ...allocations.filter(allocation => allocation.mode !== "land")];
  }
  const capacitySlots = getManifestCapacitySlots(allocations);
  if (capacitySlots <= 0 || usedSlots > capacitySlots + UNIT_EPSILON) return null;

  const reservation = MerchantTransportAssets.reserve(
    dispatcherMarketId,
    caravan.i,
    allocations,
    reservationItinerary(caravan, caravan.routeSegments)
  );
  if (!canDepartWithTransportAssets(allocations, reservation, segments)) {
    if (routeNeedsSeaHulls(segments) && !reservationHasShipHulls(reservation))
      recordTownCargoHullWait(caravan, reservation === null, allocations);
    return null;
  }
  return { dispatcherMarketId, allocations, reservation };
}

export function tryDepartLoadingCaravan(caravan: Caravan): "departed" | "waiting" | "cancelled" {
  if (caravan.state !== "loading" || !caravan.loading) return "waiting";

  // Defensive cleanup before co-load/departure also prevents one-tick display of raw fresh cargo
  // restored from a save or passed through an obsolete caller.
  if (discardFreshPayload(caravan) && !caravan.payload.length) {
    caravan.state = "lost";
    return "cancelled";
  }

  refreshLoadingPolicy(caravan);
  const segments = stageSegments(caravan);
  const atPort = isAtPort(caravan);

  // Co-load staple food into free space first so it counts toward sail utilization
  // (historical ballast / bulk grain riding with higher-value general cargo). The exporter's food
  // is at home, not in the port warehouse.
  const atOrigin = !atPort || caravan.portTransfer?.atKm === 0;
  if (!routeHasWater(segments) && payloadUsedSlots(caravan) <= UNIT_EPSILON) return departDrove(caravan, segments);
  if (atOrigin) tryCoLoadFoodOntoCaravan(caravan, { distanceScale: getWorldContext().distanceScale });

  const usedSlots = payloadUsedSlots(caravan);
  const decision = decideDeparture(caravan, caravan.loading, segments, usedSlots);
  if (decision) return decision;

  const booking = bookTransport(caravan, segments, usedSlots, atPort);
  if (!booking) return waitForTransport(caravan);
  const { dispatcherMarketId, allocations, reservation } = booking;

  caravan.transportAllocations = reservation?.reservation.allocations ?? allocations;
  caravan.transportReservationId = reservation?.reservation.id;
  caravan.transportDispatcherMarketId = reservation?.dispatcherMarketId ?? dispatcherMarketId;
  caravan.merchantOrganizationId ??= resolveMerchantOrganizationId(dispatcherMarketId);
  payPortStorage(caravan, waitingPortBurgId(caravan));
  caravan.state = "transit";
  // A departing shipment is what wears a road in; recorded at departure rather than arrival so a
  // corridor whose caravans keep getting robbed still counts as used traffic (L8 stage 2). A
  // transferred shipment wears each stage as it travels it, and leaves its origin once.
  recordRouteTraffic(segments);
  if (atOrigin) recordCaravanCorridor(caravan);
  if (routeNeedsSeaHulls(segments)) recordSeaDeparture(caravan, caravan.transportDispatcherMarketId);
  caravan.loading = undefined;
  payDepartureFreight(caravan);
  getCargoDepartureObserver()?.(caravan);
  if (reservation) MerchantTransportAssets.depart(reservation.reservation.id);
  return "departed";
}

/**
 * Livestock that never leaves the road walks in a drove and needs no cart, so it sets off as soon
 * as it is gathered (docs/plan/goods-physical-units.md §5.4.5, §12.4).
 */
function departDrove(caravan: Caravan, segments: readonly TradeRouteSegment[]): "departed" {
  caravan.transportAllocations = [];
  caravan.merchantOrganizationId ??= resolveMerchantOrganizationId(
    MerchantTransportAssets.getDispatcherMarketId(caravan)
  );
  caravan.state = "transit";
  caravan.departReason = "depart-local";
  payDepartureFreight(caravan);
  getCargoDepartureObserver()?.(caravan);
  recordRouteTraffic(segments);
  recordCaravanCorridor(caravan);
  caravan.loading = undefined;
  return "departed";
}
