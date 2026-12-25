/** State-funded caravans: the check, and the caravan. */

import { getCaravans, getGoods, getWorldContext, setNextCaravanId } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { DEFAULT_DRAFT_ANIMAL_ID } from "../caravanMovement";
import { Markets } from "../markets-generator";
import type { Caravan, Deal, TradeRouteSegment } from "../marketTypes";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { recordSeaDeparture } from "../portWarehouses";
import { recordRouteTraffic } from "../publicWorks";
import { getRouteCargoSlotsPerUnit, getTransportAllocations } from "../tradeCargo";
import { recordCaravanCorridor } from "../tradeCorridorLedger";
import { getRouteMaxTemperatureC, isGoodTradePermitted } from "../tradeOpportunityEstimator";
import { calculateRouteDurationDays, getRouteDistanceKm } from "../tradeRouteDuration";
import { routeHasWater } from "../tradeSailSchedule";
import { getCargoDepartureObserver } from "../tradeStageObserver";
import { ensureNextCaravanId } from "./caravanIds";
import { UNIT_EPSILON } from "./epsilons";
import { reservationItinerary, resolveEndpointBurgId } from "./itinerary";
import { resolveMerchantOrganizationId } from "./merchantHouse";
import { canDepartWithTransportAssets } from "./transportChecks";
import { bakeDepartureLegs } from "./travelLegs";

/** Why a state-funded caravan did not leave (docs/plan/simulation-debug-commands.md §5.6). */
export type StrategicDispatchFailure = "noRoute" | "notDomestic" | "notPermitted" | "noTransport";
/** A strategic caravan that did not leave for want of a free barge: where, and how much cargo. */
export type StrategicRiverShortfall = { marketId: number; cargoSlots: number };

/** The shipment that checkStrategicDispatch() looks at. */
export interface StrategicDispatchInput {
  sourceMarketId: number;
  destinationMarketId: number;
  goodId: number;
  units: number;
  routeSegments: TradeRouteSegment[];
}

/** What checkStrategicDispatch() found for a caravan that can leave. */
type StrategicDispatchReady = {
  slotsPerUnit: number;
  cargoSlots: number;
  dispatcherMarketId: number;
  totalDistance: number;
};
export type StrategicDispatchCheck =
  | { ready: StrategicDispatchReady }
  | { reason: StrategicDispatchFailure; riverShortfall?: StrategicRiverShortfall };

/** `noTransport`; on a river route whose dispatching market has no free barge, also the cargo that waits for one. */
function strategicNoTransport(
  ready: StrategicDispatchReady,
  routeSegments: readonly TradeRouteSegment[]
): { reason: "noTransport"; riverShortfall?: StrategicRiverShortfall } {
  const { dispatcherMarketId, cargoSlots } = ready;
  const waitsForBarge =
    routeSegments.some(segment => segment.type === "river") &&
    !MerchantTransportAssets.getAvailability(dispatcherMarketId).some(
      asset => asset.assetId === "river-barge" && asset.available > 0
    );
  return waitsForBarge
    ? { reason: "noTransport", riverShortfall: { marketId: dispatcherMarketId, cargoSlots } }
    : { reason: "noTransport" };
}

/**
 * Whether a state-funded caravan could leave now, without touching the world: the same checks, in
 * the same order, as spawnStrategicProcurementWithReason() makes before it books transport. Trade
 * permission comes before transport, so a route that may not carry the good never asks for a barge.
 */
export function checkStrategicDispatch(input: StrategicDispatchInput): StrategicDispatchCheck {
  const { routeSegments } = input;
  const world = getWorldContext();
  const originBurgId = resolveEndpointBurgId("market", input.sourceMarketId);
  const destinationBurgId = resolveEndpointBurgId("market", input.destinationMarketId);
  const originBurg = originBurgId !== null ? world.pack.burgs[originBurgId] : undefined;
  const destinationBurg = destinationBurgId !== null ? world.pack.burgs[destinationBurgId] : undefined;
  if (!originBurg || !destinationBurg) return { reason: "noRoute" };
  if (!Markets.isDomesticTradePair(originBurg, destinationBurg)) return { reason: "notDomestic" };
  const totalDistance = getRouteDistanceKm(routeSegments, world.distanceScale);
  if (totalDistance <= 0) return { reason: "noRoute" };

  const good = getGoods().find(candidate => candidate.i === input.goodId);
  const durationDays = calculateRouteDurationDays(routeSegments, world.distanceScale);
  const routeMaxTemperatureC = getRouteMaxTemperatureC(routeSegments, world.pack.cells?.g, world.grid.cells?.temp);
  const refrigeratedTransport = isTechnologyStageAtLeast(
    getTechnologyStage("mechanicalRefrigeration", originBurg.state ?? 0),
    "adopted"
  );
  if (!good || !isGoodTradePermitted(good, durationDays, routeSegments, routeMaxTemperatureC, refrigeratedTransport))
    return { reason: "notPermitted" };
  const slotsPerUnit = getRouteCargoSlotsPerUnit(good, routeSegments);
  const cargoSlots = input.units * slotsPerUnit;
  const dispatcherMarketId = MerchantTransportAssets.getDispatcherMarketId({
    seller: input.sourceMarketId,
    sellerType: "market"
  });
  if (dispatcherMarketId === null) return { reason: "noTransport" };
  const maxCapacitySlots = MerchantTransportAssets.getLargestAvailableRouteCapacity(
    dispatcherMarketId,
    routeSegments,
    DEFAULT_DRAFT_ANIMAL_ID
  );
  const ready = { slotsPerUnit, cargoSlots, dispatcherMarketId, totalDistance };
  if (cargoSlots > maxCapacitySlots) return strategicNoTransport(ready, routeSegments);
  return { ready };
}

/**
 * Creates a state-funded procurement caravan from an already-priced Deal. Unlike generic deal
 * spawning, this path receives the route selected by procurement and says why no caravan left,
 * so a policy order is not silently left as an unshipped Deal. A caravan held back for want of a
 * barge names the market that should build one (docs/plan/simulation-debug-commands.md §16).
 */
export function spawnStrategicProcurementWithReason(
  deal: Deal,
  routeSegments: TradeRouteSegment[]
): { caravan: Caravan } | { reason: StrategicDispatchFailure; riverShortfall?: StrategicRiverShortfall } {
  if (deal.sellerType !== "market" || deal.buyerType !== "market" || deal.strategicProcurementOrderId === undefined) {
    return { reason: "noRoute" };
  }

  // Transport is checked before the travel legs are baked: a caravan that cannot leave costs no route walk.
  const check = checkStrategicDispatch({
    sourceMarketId: deal.seller,
    destinationMarketId: deal.buyer,
    goodId: deal.good,
    units: deal.units,
    routeSegments
  });
  if (!("ready" in check)) return check;
  const { slotsPerUnit, cargoSlots, dispatcherMarketId, totalDistance } = check.ready;

  const world = getWorldContext();
  const travelLegs = bakeDepartureLegs(routeSegments, world);
  // A drove walks: no cart to book.
  const transportAllocations =
    cargoSlots > UNIT_EPSILON || routeHasWater(routeSegments)
      ? getTransportAllocations(routeSegments, cargoSlots, DEFAULT_DRAFT_ANIMAL_ID, true)
      : [];
  for (const allocation of transportAllocations) allocation.usedSlots = cargoSlots;

  const caravanId = ensureNextCaravanId();
  const itinerary = reservationItinerary(deal, routeSegments);
  const reservation = MerchantTransportAssets.reserve(dispatcherMarketId, caravanId, transportAllocations, itinerary);
  if (!canDepartWithTransportAssets(transportAllocations, reservation, routeSegments))
    return strategicNoTransport(check.ready, routeSegments);

  const caravan: Caravan = {
    i: caravanId,
    seller: deal.seller,
    sellerType: deal.sellerType,
    buyer: deal.buyer,
    buyerType: deal.buyerType,
    payload: [
      {
        goodId: deal.good,
        dealId: deal.i,
        units: deal.units,
        value: deal.price * deal.units,
        cargoSlotsPerUnit: slotsPerUnit,
        strategicProcurementOrderId: deal.strategicProcurementOrderId
      }
    ],
    units: rn(deal.units, 2),
    value: rn(deal.price * deal.units, 2),
    merchantOrganizationId: resolveMerchantOrganizationId(dispatcherMarketId),
    draftAnimalId: DEFAULT_DRAFT_ANIMAL_ID,
    transportAllocations: reservation?.reservation.allocations ?? transportAllocations,
    transportReservationId: reservation?.reservation.id,
    transportDispatcherMarketId: reservation?.dispatcherMarketId,
    routeSegments,
    totalDistance,
    currentDistance: 0,
    travelLegs,
    state: "transit"
  };

  getCaravans().push(caravan);
  recordRouteTraffic(routeSegments);
  recordCaravanCorridor(caravan);
  recordSeaDeparture(caravan, reservation?.dispatcherMarketId ?? dispatcherMarketId);
  getCargoDepartureObserver()?.(caravan);
  if (reservation) MerchantTransportAssets.depart(reservation.reservation.id);
  setNextCaravanId(caravan.i + 1);
  deal.remainingUnits = 0;
  deal.spawned = true;
  return { caravan };
}
