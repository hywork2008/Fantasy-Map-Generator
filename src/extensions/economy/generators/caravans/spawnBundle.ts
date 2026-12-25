/** Load one bundle's cargo into caravans. */

import { getCaravans, getExportStagingLots, getGoods } from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { DEFAULT_DRAFT_ANIMAL_ID } from "../caravanMovement";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { buildCargoManifests } from "../tradeCargo";
import { TradeLogisticsSettings } from "../tradeLogisticsSettings";
import { getCaravanMaintenanceCost } from "../tradeOpportunityEstimator";
import { calculateRouteDurationDays } from "../tradeRouteDuration";
import { maxWaitDaysForRoute } from "../tradeSailSchedule";
import type { LotDispatchOutcome } from "../tradeStageObserver";
import { getLotDispatchObserver } from "../tradeStageObserver";
import { appendPayloadFromManifest } from "./appendPayload";
import type { BundlePlan } from "./bundleLoading";
import { openLoadingCaravan, recordMissingTransport, topUpLoadingCaravan } from "./bundleLoading";
import { planBundleRoute } from "./bundleRoute";
import { tryDepartLoadingCaravan } from "./departure";
import { UNIT_EPSILON } from "./epsilons";
import { waitsBehindAtLanding } from "./loadingOrder";
import { planPortTransfer } from "./loadingPolicy";
import type { RouteBundle } from "./routeBundles";
import { selectRouteCargo } from "./selectRouteCargo";

/**
 * Plans the bundle's route and cargo and fills caravans with it until the cargo, or the free
 * transport, runs out.
 */
function planBundleCaravans(
  bundle: RouteBundle,
  world: WorldContext,
  nextId: number
): { nextId: number; outcome: LotDispatchOutcome; eligibleLotIds?: Set<number> } {
  const route = planBundleRoute(bundle, world);
  if ("outcome" in route) return { nextId, outcome: route.outcome };
  const { startBurg, routeSegments, distance } = route;

  const durationDays = calculateRouteDurationDays(routeSegments, world.distanceScale);
  const maintenanceCost = getCaravanMaintenanceCost(durationDays);
  const logistics = TradeLogisticsSettings.getOptions();
  const maxLoadingWaitDays = maxWaitDaysForRoute(routeSegments, distance, {
    maxWaitDaysLand: logistics.maxWaitDaysLand,
    maxWaitDaysSea: logistics.maxWaitDaysSea,
    maxWaitDaysShortSea: logistics.maxWaitDaysShortSea,
    shortSeaDistanceKm: logistics.shortSeaDistanceKm
  });
  const refrigeratedTransport = isTechnologyStageAtLeast(
    getTechnologyStage("mechanicalRefrigeration", startBurg.state ?? 0),
    "adopted"
  );
  const transportedDeals = selectRouteCargo(
    bundle.deals,
    getGoods(),
    durationDays,
    maxLoadingWaitDays,
    maintenanceCost,
    routeSegments,
    refrigeratedTransport
  );
  const eligibleLotIds = new Set(
    transportedDeals.map(deal => deal.stagingLotId).filter((id): id is number => id !== undefined)
  );
  if (!transportedDeals.length) return { nextId, outcome: "shipmentRule", eligibleLotIds };
  const dispatcherMarketId = MerchantTransportAssets.getDispatcherMarketId(bundle);
  if (dispatcherMarketId === null) return { nextId, outcome: "noDispatcher", eligibleLotIds };

  const portTransfer = planPortTransfer(routeSegments, world.distanceScale);
  const startsAtPort = Boolean(portTransfer?.atPort);
  // Pack the ship first; the road beyond the sea can use several carts, as after an inland transfer.
  const packingSegments = startsAtPort
    ? routeSegments.filter(segment => segment.type === "sea" || segment.type === "water")
    : routeSegments;
  const plan: BundlePlan = {
    bundle,
    world,
    dispatcherMarketId,
    routeSegments,
    packingSegments,
    distance,
    transportedDeals,
    portTransfer,
    startsAtPort,
    maxLoadingWaitDays
  };

  // Commercial shipments accumulate in `loading` without reserving fleet assets. Assets are
  // reserved only at departure so a half-empty hold does not lock a cart or hull for weeks.
  let outcome: LotDispatchOutcome = "notPacked";
  while (true) {
    const maxCapacitySlots = MerchantTransportAssets.getLargestAvailableRouteCapacity(
      dispatcherMarketId,
      packingSegments,
      DEFAULT_DRAFT_ANIMAL_ID,
      { awaitVessel: true }
    );
    if (maxCapacitySlots === 0) {
      outcome = "noTransport";
      recordMissingTransport(plan);
      break;
    }

    const toppedUp = topUpLoadingCaravan(plan);
    if (toppedUp === "loaded") continue;
    if (toppedUp === "stuck") break;

    const [manifest] = buildCargoManifests(
      transportedDeals,
      getGoods(),
      packingSegments,
      DEFAULT_DRAFT_ANIMAL_ID,
      maxCapacitySlots,
      1
    );
    if (!manifest?.items.length) break;
    const caravan = openLoadingCaravan(plan, manifest, nextId++);
    const addedSlots = appendPayloadFromManifest(caravan, manifest);
    if (addedSlots <= UNIT_EPSILON || !caravan.payload.length) break;
    getCaravans().push(caravan);

    // Immediate depart when the first load already meets the fill target (common for large deals),
    // unless older cargo of the house waits at the landing for a barge: it goes first.
    if (!waitsBehindAtLanding(caravan)) tryDepartLoadingCaravan(caravan);
  }

  return { nextId, outcome, eligibleLotIds };
}

/**
 * Plans and spawns every `loading` caravan for one route bundle (pathfinding, cargo manifest,
 * fleet-capacity loop). Returns the next unused caravan id, threaded through the caller's
 * per-map counter across bundles — see spawnFromDeals()'s nextId comment.
 */
export function spawnCaravansForBundle(bundle: RouteBundle, world: WorldContext, nextId: number): number {
  const observe = bundle.sellerType === "market" && bundle.buyerType === "market" ? getLotDispatchObserver() : null;
  if (!observe) return planBundleCaravans(bundle, world, nextId).nextId;

  // R0 diagnostics (docs/plan/long-distance-merchant-reach-capital.md §5.3): what became of each lot.
  const unitsBefore = new Map<number, number>();
  for (const deal of bundle.deals) {
    if (deal.stagingLotId !== undefined) unitsBefore.set(deal.stagingLotId, deal.remainingUnits ?? deal.units);
  }
  const result = planBundleCaravans(bundle, world, nextId);
  const lots = new Map(getExportStagingLots().map(lot => [lot.id, lot]));
  for (const [lotId, before] of unitsBefore) {
    const lot = lots.get(lotId);
    const units = lot?.units ?? 0;
    const outcome: LotDispatchOutcome =
      units + UNIT_EPSILON < before
        ? "loaded"
        : result.eligibleLotIds && !result.eligibleLotIds.has(lotId)
          ? "shipmentRule"
          : result.outcome;
    observe({
      lotId,
      exporterId: bundle.seller,
      importerId: bundle.buyer,
      goodId: lot?.goodId ?? bundle.deals.find(deal => deal.stagingLotId === lotId)?.good ?? -1,
      outcome,
      units,
      lockedCapital: lot?.lockedCapital ?? 0,
      durationDays: lot?.durationDays
    });
  }
  return result.nextId;
}
