import { readReference } from "@/extensions/characters/reference/model";
import type {
  ShipbuildingHullMaterialOutlook,
  ShipbuildingKeelViabilityRequest,
  ShipbuildingMaterialRequest,
  ShipbuildingMaterialRequestResult,
  ShipbuildingShipGoodStockRequest,
  ShipbuildingSurplusShipRequest,
  SimulationExtension,
  SimulationExtensionAPI
} from "@/extensions/hostTypes";
import {
  isShipbuildingMerchantHullReleaseRequest,
  isShipbuildingMerchantHullReservationRequest,
  isShipbuildingMerchantHullsRequest,
  isShipbuildingStateHullAvailabilityRequest,
  isShipbuildingStateHullReleaseRequest,
  isShipbuildingStateHullReservationRequest
} from "@/extensions/hostTypes";
import { measureGenerationStep } from "@/extensions/hostUtils";
import { simEvents } from "@/simulation/events";
import {
  SETTLEMENTS_REBUILT_EVENT,
  type SettlementIdMap,
  type SettlementsRebuiltDetail
} from "@/simulation/settlementRebuild";
import { registerHullDebugCommands } from "./debug/hullDebugCommands";
import { checkForeignInterference } from "./generators/foreignInterference";
import { computeStateFleetTargets, seedInitialFleets } from "./generators/initialFleet";
import { computePortCapacity, type PortCapacity } from "./generators/portCapacity";
import { berthHullsAfterEconomyReset, repointShipbuilding } from "./generators/settlementRebuild";
import { runVoyageTick } from "./generators/shipVoyages";
import { computeShipyardCandidates, type ShipyardCandidate } from "./generators/shipyardCandidates";
import {
  applyCaravanHullPositions,
  clearShipyardQueues,
  ensureStateFleetTargets,
  getHulls,
  getInitialStateOwnedDemand,
  getStateHullMaterialOutlook,
  getStateNavyHullsCount,
  getYardMaterialOutlook,
  isStateAtWar,
  orderMerchantHull,
  readdressMerchantHullOrders,
  releaseMerchantHullsFromCargo,
  releaseStateHullsFromOverseasEscort,
  repositionMerchantHull,
  reserveMerchantHullsForCargo,
  reserveStateHullsForOverseasEscort,
  runShipyardTick,
  sailMerchantHullInBallast
} from "./generators/shipyardQueue";
import {
  clearShipbuildingContext,
  getShipbuildingRuntimeState,
  getWorldContext,
  initShipbuildingContext
} from "./shipbuildingContext";

/**
 * Shipbuilding simulation entry (docs/plan/simulation-core-separation.md §7, S5): shipyard state,
 * the tick system, the request/response events Economy and Nobility use, and the map-ready task.
 * The layer, dialogs and overview refreshes stay in `index.ts`, driven by SHIPBUILDING_CHANGED_EVENT.
 */

export const SHIPBUILDING_EXTENSION_ID = "shipbuilding";

/** Shipyard or hull data changed; `detail.redrawShipyards` asks the view to redraw the layer. */
export const SHIPBUILDING_CHANGED_EVENT = "fmg:shipbuilding-changed";

let _candidates: ShipyardCandidate[] = [];
// Provisional per-burg port capacity (docs/plan/ships.md "港湾収容力（暫定案）"), fed to the
// Shipyards overview dialog.
let _portCapacity: Map<number, PortCapacity> = new Map();

export function getShipyardCandidates(): ShipyardCandidate[] {
  return _candidates;
}

export function getPortCapacity(): Map<number, PortCapacity> {
  return _portCapacity;
}

function notifyShipbuildingChanged(detail: { redrawShipyards?: boolean } = {}): void {
  simEvents.dispatchEvent(new CustomEvent(SHIPBUILDING_CHANGED_EVENT, { detail }));
}

function isFleetCapacityRequest(value: unknown): value is { stateId: number; capacity?: number; handled: boolean } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.stateId === "number" && typeof record.handled === "boolean";
}

function publishMerchantHullSnapshot(): void {
  simEvents.dispatchEvent(
    new CustomEvent("fmg:shipbuilding-merchant-hulls-snapshot", {
      detail: {
        hulls: getHulls()
          .filter(hull => hull.owner === "market")
          .map(hull => ({
            id: hull.id,
            shipClassId: hull.shipClassId,
            homeBurgId: hull.homeBurgId,
            ownerId: hull.ownerId,
            status: hull.status,
            currentBurgId: hull.currentBurgId ?? null,
            nextBurgId: hull.nextBurgId ?? null,
            caravanId: hull.caravanId ?? null,
            routeProgress: hull.routeProgress ?? 0,
            duty: hull.duty
          }))
      }
    })
  );
}

function resetShipbuildingState(): void {
  _candidates = [];
  _portCapacity = new Map();
  clearShipyardQueues();
}

function requestShipbuildingMaterials(
  request: Omit<ShipbuildingMaterialRequest, "result">
): ShipbuildingMaterialRequestResult {
  // A shipyard fells its own timber in the woodland beside it (shipyardCandidates.ts).
  const timberCellId = _candidates.find(candidate => candidate.burgId === request.burgId)?.loggingCellId;
  const detail: ShipbuildingMaterialRequest = { ...request, timberCellId };
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-materials-requested", { detail }));
  return detail.result ?? { status: "economyUnavailable" };
}

/**
 * Monthly outlook of the state hulls' materials (docs/plan/shipyard-hull-material-orders.md §3.1),
 * and of every yard's coming work on the hulls the State does not own
 * (docs/plan/merchant-yard-material-supply.md §4).
 * Sent only when a calendar month begins — never on a new map (its initial stock covers the start)
 * nor on load (saved orders must not be re-placed and re-paid on every load).
 */
function notifyHullMaterialOutlook(): void {
  const detail: ShipbuildingHullMaterialOutlook = {
    source: "shipbuilding",
    hulls: getStateHullMaterialOutlook(_candidates, getWorldContext().pack.burgs),
    yards: getYardMaterialOutlook(_candidates, getWorldContext().pack.burgs)
  };
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-hull-material-outlook", { detail }));
}

function requestShipGoodStock(marketId: number) {
  const detail: ShipbuildingShipGoodStockRequest = { marketId };
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-ship-good-stock-request", { detail }));
  return detail.result;
}

/** Economy weighs each merchant keel against its port's record; nothing comes back yet (shipbuilding-viability.md §9.2). */
function notifyKeelLaid(detail: ShipbuildingKeelViabilityRequest): void {
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-keel-viability", { detail }));
}

function notifySurplusShipCompleted(burgId: number, marketId: number, shipClassId: string): boolean {
  const detail: ShipbuildingSurplusShipRequest = { burgId, marketId, shipClassId };
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-surplus-ship-completed", { detail }));
  return detail.result === "fulfilled";
}

/** Recomputes shipyard candidates and port capacity from the current map. */
export function recomputeShipyards(): void {
  _candidates = computeShipyardCandidates();
  _portCapacity = computePortCapacity(_candidates);
}

/** Fleet targets for an older save, and for States founded since the targets were set (§5.1). */
function ensureLoadedFleetTargets(): void {
  const { burgs, states } = getWorldContext().pack;
  ensureStateFleetTargets(_candidates, burgs, states, stateIds => computeStateFleetTargets(_candidates, stateIds));
}

/** A new map's first fleets: port-owning States receive historically weighted starter hulls. */
function seedNewMapFleets(): void {
  // Each State's yards build up to the State share of its starting fleet (shipyard-build-speed.md §5.1).
  getShipbuildingRuntimeState().stateFleetTargets = computeStateFleetTargets(_candidates);
  seedInitialFleets(_candidates, _portCapacity);
  publishMerchantHullSnapshot();
  notifyShipbuildingChanged();
}

/** A new map's State-owned hulls ask Economy for their first stock. */
function requestNewMapStock(): void {
  const demands = getInitialStateOwnedDemand(_candidates, getWorldContext().pack.burgs);
  if (!demands.length) return;
  simEvents.dispatchEvent(
    new CustomEvent("fmg:shipbuilding-initial-stock-request", { detail: { source: "shipbuilding", demands } })
  );
}

function register(api: SimulationExtensionAPI): () => void {
  initShipbuildingContext(api);
  const listeners: [string, (event: Event) => void][] = [];
  const on = (type: string, listener: (event: Event) => void) => {
    api.events.addEventListener(type, listener);
    listeners.push([type, listener]);
  };

  // Shipyard candidates are derived from the map and never saved. A loaded world must rebuild
  // them from its own ports; otherwise logging and the yards stay idle until the extension is
  // toggled (docs/plan/farm-labour-calibration.md §20). Only the derived lists are rebuilt:
  // the saved queues and fleets are the loaded world's own.
  on("fmg:world-loaded", () => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    recomputeShipyards();
    // An older save takes its fleet targets from the State hulls it holds when loaded (shipyard-build-speed.md §5.1).
    ensureLoadedFleetTargets();
    notifyShipbuildingChanged({ redrawShipyards: true });
  });

  on("fmg:shipbuilding-fleet-capacity-request", event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isFleetCapacityRequest(detail)) return;
    detail.capacity = getStateNavyHullsCount(detail.stateId);
    detail.handled = true;
  });

  on("fmg:shipbuilding-merchant-hulls-request", event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isShipbuildingMerchantHullsRequest(detail)) return;
    detail.handled = true;
    publishMerchantHullSnapshot();
  });

  on("fmg:shipbuilding-merchant-hull-reservation-request", event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isShipbuildingMerchantHullReservationRequest(detail)) return;
    detail.result = reserveMerchantHullsForCargo({
      hullIds: detail.hullIds,
      caravanId: detail.caravanId,
      originBurgId: detail.originBurgId,
      destinationBurgId: detail.destinationBurgId
    })
      ? "fulfilled"
      : "unavailable";
  });

  on("fmg:shipbuilding-merchant-hull-release-request", event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isShipbuildingMerchantHullReleaseRequest(detail)) return;
    if (detail.outcome === "lost") {
      // releaseMerchantHullsFromCargo handles maintenance; keep path for batch validation.
      detail.result = releaseMerchantHullsFromCargo({
        hullIds: detail.hullIds,
        outcome: "lost",
        destinationBurgId: detail.destinationBurgId
      })
        ? "fulfilled"
        : "unavailable";
      return;
    }
    detail.result = releaseMerchantHullsFromCargo({
      hullIds: detail.hullIds,
      outcome: "arrived",
      destinationBurgId: detail.destinationBurgId
    })
      ? "fulfilled"
      : "unavailable";
  });

  on("fmg:shipbuilding-state-hull-availability-request", event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isShipbuildingStateHullAvailabilityRequest(detail)) return;
    if (isStateAtWar(detail.stateId, getWorldContext().pack.states)) {
      detail.hullIds = [];
      return;
    }
    detail.hullIds = getHulls()
      .filter(
        hull =>
          hull.owner === "state" &&
          hull.ownerId === detail.stateId &&
          hull.status !== "maintenance" &&
          hull.duty !== "overseas" &&
          (hull.status === "docked" || hull.status === "voyage")
      )
      .map(hull => hull.id);
  });

  on("fmg:shipbuilding-state-hull-reservation-request", event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isShipbuildingStateHullReservationRequest(detail)) return;
    detail.result =
      !isStateAtWar(detail.stateId, getWorldContext().pack.states) &&
      reserveStateHullsForOverseasEscort({
        stateId: detail.stateId,
        expeditionId: detail.expeditionId,
        hullIds: detail.hullIds
      })
        ? "fulfilled"
        : "unavailable";
    notifyShipbuildingChanged();
  });

  on("fmg:shipbuilding-state-hull-release-request", event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isShipbuildingStateHullReleaseRequest(detail)) return;
    detail.result = releaseStateHullsFromOverseasEscort({
      expeditionId: detail.expeditionId,
      hullIds: detail.hullIds,
      outcome: detail.outcome
    })
      ? "fulfilled"
      : "unavailable";
    notifyShipbuildingChanged();
  });

  // Economy asks for a hull where sea trade waits for one (long-distance-merchant-reach-capital.md §17).
  on("fmg:economy-merchant-hull-order", (event: Event) => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<{ marketId?: unknown; homeBurgId?: unknown }>).detail;
    if (typeof detail?.marketId !== "number" || typeof detail.homeBurgId !== "number") return;
    orderMerchantHull(detail.marketId, detail.homeBurgId);
  });

  // The economy is made again from its start: the markets that asked for hulls are gone
  // (docs/plan/economy/regeneration-balance.md §14).
  on("fmg:economy-reinitializing", () => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    getShipbuildingRuntimeState().merchantHullOrders = undefined;
    // Its caravans, expeditions and ballast passages go with it (generators/settlementRebuild.ts).
    if (berthHullsAfterEconomyReset()) {
      publishMerchantHullSnapshot();
      notifyShipbuildingChanged();
    }
  });

  // Tools' rebuild of the towns or States (docs/plan/economy/regeneration-balance.md §16.5): the ships re-pointed to
  // the new towns and States in the records phase, or cleared there and made again as a new map makes them once the
  // economy has been made again (the assets phase).
  on(SETTLEMENTS_REBUILT_EVENT, event => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<SettlementsRebuiltDetail>).detail;
    if (!detail) return;
    const step =
      detail.ships === "repoint"
        ? detail.phase === "records" && "repoint"
        : detail.phase === "records"
          ? "clear"
          : detail.phase === "assets" && "seed";
    if (!step) return;
    api.dispatchExtensionCommand({
      extensionId: SHIPBUILDING_EXTENSION_ID,
      name: "settlements.rebuild",
      payload: { step, ids: detail.ids }
    });
  });

  on("fmg:economy-markets-readdressed", (event: Event) => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const moves = (event as CustomEvent<{ moves?: unknown }>).detail?.moves;
    if (!Array.isArray(moves)) return;
    readdressMerchantHullOrders(
      moves.filter(
        (move): move is [number, number] =>
          Array.isArray(move) && typeof move[0] === "number" && typeof move[1] === "number"
      )
    );
  });

  // Economy sends idle merchant hulls in ballast to ports where cargo waits for a ship and berths
  // them there when the passage is over (docs/plan/port-freight-queue-and-warehouses.md §4.5).
  on("fmg:economy-merchant-hull-ballast", (event: Event) => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<{ hullId?: unknown; burgId?: unknown }>).detail;
    if (typeof detail?.hullId !== "number" || typeof detail.burgId !== "number") return;
    sailMerchantHullInBallast(detail.hullId, detail.burgId);
  });

  on("fmg:economy-merchant-hull-reposition", (event: Event) => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<{ hullId?: unknown; burgId?: unknown }>).detail;
    if (typeof detail?.hullId !== "number" || typeof detail.burgId !== "number") return;
    repositionMerchantHull(detail.hullId, detail.burgId);
  });

  on("fmg:economy-caravan-hull-positions", (event: Event) => {
    if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<{ updates?: unknown }>).detail;
    if (!detail || !Array.isArray(detail.updates)) return;
    const updates = detail.updates.filter(
      (
        u
      ): u is {
        hullId: number;
        caravanId: number;
        originBurgId: number | null;
        destinationBurgId: number | null;
        progress: number;
        phase: "transit" | "loading";
      } =>
        Boolean(u) &&
        typeof u === "object" &&
        typeof (u as { hullId?: unknown }).hullId === "number" &&
        typeof (u as { caravanId?: unknown }).caravanId === "number" &&
        typeof (u as { progress?: unknown }).progress === "number" &&
        ((u as { phase?: unknown }).phase === "transit" || (u as { phase?: unknown }).phase === "loading")
    );
    if (updates.length) applyCaravanHullPositions(updates);
  });

  const unregisterSettlementsRebuildCommand = api.registerExtensionCommand({
    extensionId: SHIPBUILDING_EXTENSION_ID,
    name: "settlements.rebuild",
    execute: value => {
      const { step, ids } = (value ?? {}) as { step?: unknown; ids?: SettlementIdMap };
      if (step === "repoint") {
        if (!ids) throw new Error("shipbuilding.settlements.rebuild repoint needs the id map");
        repointShipbuilding(ids, getWorldContext().pack.burgs);
        recomputeShipyards();
        publishMerchantHullSnapshot();
      } else if (step === "clear") {
        resetShipbuildingState();
        publishMerchantHullSnapshot();
      } else if (step === "seed") {
        recomputeShipyards();
        seedNewMapFleets();
        requestNewMapStock();
      } else throw new Error('shipbuilding.settlements.rebuild needs { step: "repoint" | "clear" | "seed" }');
      notifyShipbuildingChanged({ redrawShipyards: true });
      return { changed: true };
    }
  });
  const unregisterHullDebugCommands = registerHullDebugCommands(
    SHIPBUILDING_EXTENSION_ID,
    command => api.registerExtensionCommand(command),
    getShipyardCandidates
  );
  const unregisterResetCommand = api.registerExtensionCommand({
    extensionId: SHIPBUILDING_EXTENSION_ID,
    name: "reset",
    execute: value => {
      if (value !== undefined) throw new Error("shipbuilding.reset does not accept a payload");
      resetShipbuildingState();
      return { changed: true };
    }
  });

  // Economy phase: lexical id places this after `economy.tick`. Material requests (and the
  // shipyard's own felling) run before Economy's production-settlement microtask.
  const unregisterTickSystem = api.registerSimulationSystem({
    id: "shipbuilding.tick",
    phase: "economy",
    reads: ["map.settlements", "map.politics", "extension.shipbuilding", "extension.economy"],
    writes: ["extension.shipbuilding", "extension.economy", "extension.nobility"],
    cadence: { every: 1 },
    profileLabel: "shipbuilding",
    run: (context, writer) => {
      if (!api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
      // The UI's daily Advance Time loop calls this with deltaYears=0, deltaDays=1 per tick —
      // fold all three granularities into a years-equivalent so logging/build progress doesn't
      // silently stall (matches Economy and Nobility systems).
      const { years: deltaYears, months: deltaMonths, days: deltaDays } = context.delta;
      const effectiveDeltaYears = deltaYears + deltaMonths / 12 + deltaDays / 365.2425;
      const { burgs, states } = getWorldContext().pack;
      // Every day from the ports and the forest of the day: kept from the load, a port founded since built nothing
      // until the map was saved and loaded again (docs/analytics/reload-shipyards-and-routes-20261227.md).
      recomputeShipyards();
      ensureLoadedFleetTargets();
      runShipyardTick(
        _candidates,
        burgs,
        states,
        effectiveDeltaYears,
        api.getEffectiveSkill,
        requestShipbuildingMaterials,
        requestShipGoodStock,
        notifySurplusShipCompleted,
        _portCapacity,
        notifyKeelLaid
      );
      // Once per calendar month, however many months a Fast-Forward step crossed.
      if ((context.calendarMonthsCrossed ?? 0) > 0) notifyHullMaterialOutlook();
      runVoyageTick(burgs, states, effectiveDeltaYears);
      checkForeignInterference(_candidates, burgs, effectiveDeltaYears);
      // Layer redraw goes through RenderCoordinator + registerDrawLayerHook after
      // extension.* topics commit (P2-12). Overview is a dialog refresh, not a map draw.
      notifyShipbuildingChanged();
      writer.markChanged("extension.shipbuilding", "extension.economy", "extension.nobility");
    }
  });

  const unsubscribe = api.subscribeExtensionState((state, prevState) => {
    const isEnabled = state.enabledExtensions[SHIPBUILDING_EXTENSION_ID];
    const wasEnabled = prevState.enabledExtensions[SHIPBUILDING_EXTENSION_ID];
    if (isEnabled && !wasEnabled) {
      publishMerchantHullSnapshot();
      api.requestMapReadyTask("shipbuilding.initialization");
    } else if (!isEnabled && wasEnabled) {
      api.dispatchExtensionCommand({ extensionId: SHIPBUILDING_EXTENSION_ID, name: "reset", payload: undefined });
      simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-merchant-hulls-unavailable"));
    }
  });

  if (api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) publishMerchantHullSnapshot();

  const unregisterMapReadyTask = api.registerMapReadyTask({
    id: "shipbuilding.initialization",
    label: "Preparing shipyards",
    dependsOn: ["economy.initialization"],
    run: context => {
      if (!context.isCurrent() || !api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
      if (readReference(api.simulationContext)?.tasks.includes("shipbuilding.initialization")) {
        // The reference worker made the fleets and queues, which came with its document; the yards and port
        // capacities are never saved, so its own copies stayed in the worker.
        recomputeShipyards();
        notifyShipbuildingChanged({ redrawShipyards: true });
        return;
      }
      measureGenerationStep("generateShipbuilding", () => {
        // A brand-new map reuses burg/state ids from 0, so queue/tech/completed-hull
        // state tied to the previous map's ids must not carry over.
        api.dispatchExtensionCommand({ extensionId: SHIPBUILDING_EXTENSION_ID, name: "reset", payload: undefined });
        recomputeShipyards();
        notifyShipbuildingChanged({ redrawShipyards: true });
      });

      if (!context.isCurrent() || !api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
      // Vessel assets is not empty at game start (docs/plan/shipbuilding-initial-fleet.md).
      measureGenerationStep("generateShipbuildingInitialFleet", seedNewMapFleets);

      if (!context.isCurrent() || !api.isExtensionEnabled(SHIPBUILDING_EXTENSION_ID)) return;
      measureGenerationStep("generateShipbuildingInitialStock", requestNewMapStock);
    }
  });

  return () => {
    unsubscribe();
    unregisterMapReadyTask();
    api.dispatchExtensionCommand({ extensionId: SHIPBUILDING_EXTENSION_ID, name: "reset", payload: undefined });
    unregisterResetCommand();
    unregisterHullDebugCommands();
    unregisterSettlementsRebuildCommand();
    unregisterTickSystem();
    simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-merchant-hulls-unavailable"));
    for (const [type, listener] of listeners) api.events.removeEventListener(type, listener);
    clearShipbuildingContext();
  };
}

export const shipbuildingSimulation: SimulationExtension = {
  id: SHIPBUILDING_EXTENSION_ID,
  requires: ["economy"],
  register
};
