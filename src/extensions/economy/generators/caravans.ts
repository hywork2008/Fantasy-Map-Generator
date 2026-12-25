/**
 * Trade caravans: loading, departure, travel and arrival.
 *
 * This file is the public entry and keeps the order of the daily tick; the steps are in `caravans/`.
 */

import {
  getCaravans,
  getMarkets,
  getSimulationMonth,
  getWorldContext,
  setCaravans,
  setNextCaravanId
} from "@/extensions/economy/economyContext";
import { CaravanMovement } from "./caravanMovement";
import { decayCaravanArrivalVolume } from "./caravans/arrivalVolume";
import { ensureNextCaravanId } from "./caravans/caravanIds";
import { departLoadingCaravans } from "./caravans/departLoading";
import { publishCaravanHullPositions } from "./caravans/itinerary";
import { refreshLoadingPolicy } from "./caravans/loadingPolicy";
import { discardFreshPayload } from "./caravans/payload";
import { retryLotsAwaitingTransport } from "./caravans/retryWaitingLots";
import { buildDealBundles } from "./caravans/routeBundles";
import { spawnCaravansForBundle } from "./caravans/spawnBundle";
import type {
  StrategicDispatchCheck,
  StrategicDispatchFailure,
  StrategicDispatchInput,
  StrategicRiverShortfall
} from "./caravans/strategicDispatch";
import { checkStrategicDispatch, spawnStrategicProcurementWithReason } from "./caravans/strategicDispatch";
import type { TravelTick } from "./caravans/travelCaravan";
import { travelCaravan } from "./caravans/travelCaravan";
import { ExportStaging } from "./exportStaging";
import type { IncrementalBatchOptions } from "./incrementalBatching";
import { runBatchedYielding } from "./incrementalBatching";
import type { Caravan, Deal, TradeRouteSegment } from "./marketTypes";
import { MerchantTransportAssets } from "./merchantTransportAssets";
import { accruePortStorage, repositionIdleHulls } from "./portWarehouses";

export { type CargoSettlementEvent, setCargoSettlementObserver } from "./caravans/cargoSettlement";
export type {
  StrategicDispatchCheck,
  StrategicDispatchFailure,
  StrategicRiverShortfall
} from "./caravans/strategicDispatch";
export { bakeCaravanTravelLegs, type CaravanTravelLeg } from "./caravans/travelLegs";
export { type CaravanTravelTime, getCaravanTravelTime } from "./caravans/travelTime";

export interface CaravanTickResult {
  arrived: Caravan[];
  lost: Caravan[];
}

export class CaravansModule {
  /** Clears raw fresh cargo from saved/in-memory caravans immediately after a rule or map reload. */
  discardFreshCargo(): void {
    ExportStaging.expireFreshLots(1);
    const remaining: Caravan[] = [];
    for (const caravan of getCaravans()) {
      const changed = discardFreshPayload(caravan);
      if (!changed || caravan.payload.length) {
        remaining.push(caravan);
        continue;
      }
      if (caravan.state === "transit") MerchantTransportAssets.settleCaravan(caravan, "lost");
    }
    setCaravans(remaining);
  }

  /** Applies the current wait and dispatch policy to loading rows restored from a saved map. */
  refreshLoadingPolicies(): void {
    for (const caravan of getCaravans()) refreshLoadingPolicy(caravan);
  }

  /**
   * Whether a state-funded caravan could leave now, without touching the world: the same checks, in
   * the same order, as spawnStrategicProcurementWithReason() makes before it books transport. Trade
   * permission comes before transport, so a route that may not carry the good never asks for a barge.
   */
  checkStrategicDispatch(input: StrategicDispatchInput): StrategicDispatchCheck {
    return checkStrategicDispatch(input);
  }

  /**
   * Creates a state-funded procurement caravan from an already-priced Deal. Unlike generic deal
   * spawning, this path receives the route selected by procurement and says why no caravan left,
   * so a policy order is not silently left as an unshipped Deal. A caravan held back for want of a
   * barge names the market that should build one (docs/plan/simulation-debug-commands.md §16).
   */
  spawnStrategicProcurementWithReason(
    deal: Deal,
    routeSegments: TradeRouteSegment[]
  ): { caravan: Caravan } | { reason: StrategicDispatchFailure; riverShortfall?: StrategicRiverShortfall } {
    return spawnStrategicProcurementWithReason(deal, routeSegments);
  }

  /**
   * Loads commercial cargo into `loading` caravans.
   * Market↔market cargo is taken from the export warehouse (staging lots), which survives
   * production-cycle deal wipes. Burg↔market deals still come from the deals array.
   */
  spawnFromDeals(deals: Deal[]) {
    const world = getWorldContext();
    // tick() below filters arrived/lost caravans out of the caravans slice, so deriving
    // nextId from Math.max over that live array would eventually reuse a completed caravan's
    // id. The SVG renderer's d3 join is keyed on caravan.i, and a reused id makes it treat an
    // unrelated new caravan as a continuation of the old one, animating a huge jump between
    // their positions. A counter stored independently of the filtered array keeps ids unique
    // for the map's lifetime.
    let nextId = ensureNextCaravanId();

    if (!world.pack.burgs) return;

    for (const bundle of buildDealBundles(deals)) {
      nextId = spawnCaravansForBundle(bundle, world, nextId);
    }

    setNextCaravanId(nextId);
  }

  /**
   * Same bundling + per-bundle spawn as spawnFromDeals() (identical output — both call
   * buildDealBundles()/spawnCaravansForBundle()), but yields to the browser between bundles so
   * a newly generated map's initial caravan spawn doesn't block the main thread for its whole
   * cost in one block. Used only by the "Preparing economy" Map Ready task (economy/index.tsx)
   * — every other caller keeps using the synchronous spawnFromDeals(). Returns false if
   * cancelled before completion.
   */
  async spawnFromDealsIncrementally(deals: Deal[], options: IncrementalBatchOptions = {}): Promise<boolean> {
    const world = getWorldContext();
    let nextId = ensureNextCaravanId();

    if (!world.pack.burgs) return true;

    const bundles = buildDealBundles(deals);
    const completed = await runBatchedYielding(
      bundles,
      bundle => {
        nextId = spawnCaravansForBundle(bundle, world, nextId);
      },
      options
    );

    setNextCaravanId(nextId);
    return completed;
  }

  tick(deltaDays: number): CaravanTickResult {
    const world = getWorldContext();
    const markets = getMarkets();
    decayCaravanArrivalVolume(markets, deltaDays);
    MerchantTransportAssets.recoverMaintenance(deltaDays);
    repositionIdleHulls();
    accruePortStorage(deltaDays);
    ExportStaging.expireFreshLots(deltaDays);
    ExportStaging.cancelStaleLots(deltaDays);
    retryLotsAwaitingTransport(world);

    const caravans = getCaravans();
    if (!caravans.length) return { arrived: [], lost: [] };

    const movement = CaravanMovement.getOptions();
    const month = getSimulationMonth();
    const arrived: Caravan[] = [];
    const lost: Caravan[] = [];
    departLoadingCaravans(caravans, deltaDays, lost);

    const tick: TravelTick = { deltaDays, world, markets, month, movement };
    for (const caravan of caravans) {
      if (caravan.state !== "transit") continue;
      const outcome = travelCaravan(caravan, tick);
      if (outcome === "lost") lost.push(caravan);
      else if (outcome === "arrived") arrived.push(caravan);
    }

    // Keep loading + transit; drop terminal arrived/lost (including cancelled thin loads).
    setCaravans(caravans.filter(c => c.state === "loading" || c.state === "transit"));
    // Project remaining transit/loading progress onto bound Shipbuilding hulls.
    publishCaravanHullPositions(getCaravans());
    return { arrived, lost };
  }
}

export const Caravans = new CaravansModule();
