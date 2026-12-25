/** The steps that load one bundle's cargo into caravans. */

import { getCaravans, getGoods, getSimulationDay } from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import { DEFAULT_DRAFT_ANIMAL_ID } from "../caravanMovement";
import type { Caravan, Deal, TradeRouteSegment } from "../marketTypes";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { isAtPort } from "../seaRoutePorts";
import type { CargoManifest } from "../tradeCargo";
import {
  buildCargoManifests,
  getGoodCargoSlotsPerUnit,
  getManifestCapacitySlots,
  MINIMUM_CARGO_SLOTS
} from "../tradeCargo";
import { TradeLogisticsSettings } from "../tradeLogisticsSettings";
import { nextScheduledSailDay } from "../tradeSailSchedule";
import { appendPayloadFromManifest } from "./appendPayload";
import { tryDepartLoadingCaravan } from "./departure";
import { UNIT_EPSILON } from "./epsilons";
import { portHoldSlots, refreshLoadingPolicy } from "./loadingPolicy";
import { resolveMerchantOrganizationId } from "./merchantHouse";
import { payloadUsedSlots } from "./payload";
import type { RouteBundle } from "./routeBundles";
import { markAwaitingTransport, sameRouteBundle } from "./routeBundles";
import { bakeDepartureLegs } from "./travelLegs";

/** What every caravan of one bundle shares. */
export interface BundlePlan {
  readonly bundle: RouteBundle;
  readonly world: WorldContext;
  readonly dispatcherMarketId: number;
  readonly routeSegments: TradeRouteSegment[];
  /** The legs that size the hold: the sea legs when the cargo starts in port. */
  readonly packingSegments: TradeRouteSegment[];
  readonly distance: number;
  readonly transportedDeals: Deal[];
  readonly portTransfer: Caravan["portTransfer"];
  readonly startsAtPort: boolean;
  readonly maxLoadingWaitDays: number;
}

/** No cart, barge or hull is free: the lots wait for one, and a river cargo asks for a barge. */
export function recordMissingTransport(plan: BundlePlan): void {
  const { dispatcherMarketId, routeSegments, transportedDeals } = plan;
  markAwaitingTransport(transportedDeals);
  // A river leg with no barge free: ask for one to be built for this cargo (§10).
  if (
    routeSegments.some(segment => segment.type === "river") &&
    !MerchantTransportAssets.getAvailability(dispatcherMarketId).some(
      asset => asset.assetId === "river-barge" && asset.available > 0
    )
  ) {
    const goodById = new Map(getGoods().map(good => [good.i, good]));
    const slots = transportedDeals.reduce((sum, deal) => {
      const good = goodById.get(deal.good);
      return sum + (good ? (deal.remainingUnits ?? deal.units) * getGoodCargoSlotsPerUnit(good) : 0);
    }, 0);
    MerchantTransportAssets.recordRiverBargeShortfall(dispatcherMarketId, slots);
  }
}

/** Tops up a caravan already loading for the same buyer; "none" when there is no room worth filling. */
export function topUpLoadingCaravan(plan: BundlePlan): "loaded" | "stuck" | "none" {
  const { bundle, packingSegments, startsAtPort, transportedDeals } = plan;
  // Prefer topping up an existing loading caravan on the same O/D before opening a new one.
  const existingLoading = getCaravans().find(
    caravan => caravan.state === "loading" && isAtPort(caravan) === startsAtPort && sameRouteBundle(caravan, bundle)
  );
  if (existingLoading?.loading) {
    const freeSlots = existingLoading.loading.plannedCapacitySlots - payloadUsedSlots(existingLoading);
    // A sub-berth remainder is not worth a top-up; it leaves the hold to depart as loaded.
    if (freeSlots >= MINIMUM_CARGO_SLOTS) {
      const [topUp] = buildCargoManifests(
        transportedDeals,
        getGoods(),
        packingSegments,
        DEFAULT_DRAFT_ANIMAL_ID,
        freeSlots,
        1
      );
      if (topUp?.items.length) {
        const addedSlots = appendPayloadFromManifest(existingLoading, topUp);
        // A rejected/stale manifest must not re-enter this branch with exactly the same
        // deals. Without this progress guard, generation can spin forever on one O/D pair.
        if (addedSlots <= UNIT_EPSILON) return "stuck";
        if (existingLoading.transportAllocations) {
          for (const allocation of existingLoading.transportAllocations) {
            allocation.usedSlots = payloadUsedSlots(existingLoading);
          }
        }
        tryDepartLoadingCaravan(existingLoading);
        return "loaded";
      }
    }
  }
  return "none";
}

/** A new caravan at its loading berth, still empty, with the manifest's vehicles pencilled in. */
export function openLoadingCaravan(plan: BundlePlan, manifest: CargoManifest, id: number): Caravan {
  const { bundle, world, dispatcherMarketId, routeSegments, distance, portTransfer, startsAtPort, maxLoadingWaitDays } =
    plan;
  // The manifest has already selected the smallest suitable vehicle. Using the fleet's
  // largest capacity here made a small cart load wait for a wagon-sized hold.
  const plannedCapacitySlots = getManifestCapacitySlots(manifest.allocations);

  const travelLegs = bakeDepartureLegs(routeSegments, world);

  const logistics = TradeLogisticsSettings.getOptions();
  const dayOfMonth = getSimulationDay();
  const caravan: Caravan = {
    i: id,
    seller: bundle.seller,
    sellerType: bundle.sellerType,
    buyer: bundle.buyer,
    buyerType: bundle.buyerType,
    payload: [],
    units: 0,
    value: 0,
    merchantOrganizationId: resolveMerchantOrganizationId(dispatcherMarketId),
    draftAnimalId: DEFAULT_DRAFT_ANIMAL_ID,
    // Planned abstract allocations for UI; real assets attach at depart.
    transportAllocations: manifest.allocations.map(allocation => ({
      ...allocation,
      usedSlots: manifest.usedSlots
    })),
    transportDispatcherMarketId: dispatcherMarketId,
    routeSegments,
    totalDistance: distance,
    currentDistance: 0,
    travelLegs,
    state: "loading",
    departReason: "waiting",
    portTransfer: portTransfer ? { ...portTransfer } : undefined,
    loading: {
      waitedDays: 0,
      maxWaitDays: maxLoadingWaitDays,
      targetUtilization: logistics.targetUtilization,
      minSailUtilization: logistics.minSailUtilization,
      plannedCapacitySlots,
      sailScheduleDays: [...logistics.sailDays],
      nextSailDay: nextScheduledSailDay(dayOfMonth, logistics.sailDays)
    }
  };
  if (startsAtPort && caravan.loading) caravan.loading.plannedCapacitySlots = portHoldSlots(caravan, routeSegments);
  refreshLoadingPolicy(caravan);
  return caravan;
}
