import { isStateInActiveConflict } from "@/extensions/hostCore";
import {
  type Burg,
  SHIPBUILDING_MATERIAL_IDS,
  SHIPYARD_MATERIAL_DRAW_WORK_POINTS,
  type ShipbuildingHullOutlook,
  type ShipbuildingKeelViabilityRequest,
  type ShipbuildingMaterialId,
  type ShipbuildingMaterialRequest,
  type ShipbuildingMaterialRequestResult,
  type ShipbuildingMaterials,
  type ShipbuildingStrategicProcurementDemand,
  type ShipbuildingYardMaterialOutlook,
  type ShipGoodStock,
  type State
} from "@/extensions/hostTypes";
import { getHistoricalPeriodIfReady, getShipbuildingRuntimeState } from "@/extensions/shipbuilding/shipbuildingContext";
import { getMaxShipClassTierForState } from "@/generators/technologyProgress";
import { simEvents } from "@/simulation/events";
import {
  isShipyardMaterialReachCheckEnabled,
  isShipyardViabilityCheckEnabled
} from "@/simulation/shipyardBuildSettings";
import type { PortCapacity } from "./portCapacity";
import {
  getAnnualShipbuildingMaterialDemand,
  getHighestUnlockedShipClass,
  getMaterialsForWork,
  getShipClass,
  getShipSizeTier,
  getShipwrightPersonMonthsForWork,
  getShipyardBuildPointsPerYear,
  SHIP_CLASSES,
  type ShipClass
} from "./shipClasses";
import type { ShipyardCandidate } from "./shipyardCandidates";
import type {
  MerchantHullOrder,
  MerchantHullOrderBuild,
  ShipHull,
  ShipHullDuty,
  ShipHullStatus,
  ShipyardOwner,
  ShipyardQueueEntry,
  SurplusShipyardQueueEntry
} from "./shipyardQueueTypes";

export type {
  ShipHull,
  ShipHullDuty,
  ShipHullStatus,
  ShipyardOwner,
  ShipyardQueueEntry,
  SurplusShipyardQueueEntry
} from "./shipyardQueueTypes";

type ShipHullOwner = Exclude<ShipyardOwner, "shipyard">;

/** Signature of ExtensionAPI.getEffectiveSkill — injected rather than imported so this
 * module stays a plain, host-independent unit under test (see AGENTS.md §7.3). */
export type GetEffectiveSkillFn = (characterId: number, skill: string) => number;

const TECH_POINTS_PER_YEAR_PER_SHIPYARD = 1;
/**
 * A yard draws its materials in 2.5-point chunks: about a month at the default 30 points a year,
 * the period of the monthly hull material orders (docs/plan/shipyard-build-speed.md §5.3). A
 * chunk is the class's bill of materials in proportion (a sloop's quarter: Wood 3, Nails 2.75,
 * Ropes 0.425, Sails 0.25, Tar 0.25; docs/plan/ship-value.md §6.2).
 * Fixed in points: the build-speed setting changes how often a yard draws, not how much.
 */
const MATERIAL_REQUEST_WORK_POINTS = SHIPYARD_MATERIAL_DRAW_WORK_POINTS;
const EPSILON = 0.000001;

export type RequestShipbuildingMaterialsFn = (
  request: Omit<ShipbuildingMaterialRequest, "result">
) => ShipbuildingMaterialRequestResult;

export type RequestShipGoodStockFn = (marketId: number) => ShipGoodStock | undefined;
export type NotifySurplusShipCompletedFn = (burgId: number, marketId: number, shipClassId: string) => boolean;

const allowMaterialsForUnitTests: RequestShipbuildingMaterialsFn = () => ({ status: "fulfilled" });
/**
 * Asked before each merchant keel (docs/plan/shipbuilding-viability.md §9.2, §9.7) and again, for its
 * materials only, while a keel that passed waits for its first materials (shipyard-nails-supply.md
 * §3 option D). Economy may fill `request.result`; it is followed while `fmg-shipyard-viability-check` or
 * `fmg-shipyard-material-reach-check` is on.
 */
export type NotifyKeelLaidFn = (request: ShipbuildingKeelViabilityRequest) => void;

/**
 * The class to lay a keel down in at `portBurgId`, or null not to lay it. `reachOnly`: a keel that
 * passed, asked again only whether its materials reach the yard.
 */
type KeelCheck = (portBurgId: number, shipClass: ShipClass, reachOnly?: boolean) => ShipClass | null;
const keepClass: KeelCheck = (_portBurgId, shipClass) => shipClass;

/**
 * A keel refused before its first materials: no approval is kept and it no longer counts as waiting
 * for materials. Its banked points stay with the caller.
 */
function giveUpKeel(entry: ShipyardQueueEntry | SurplusShipyardQueueEntry): void {
  entry.approvedKeelClassId = undefined;
  if (entry.blockedReason === "insufficientMaterials") {
    entry.blockedReason = undefined;
    entry.missingMaterials = undefined;
  }
}

const noShipGoodStock: RequestShipGoodStockFn = () => undefined;
const noKeelNotice: NotifyKeelLaidFn = () => {};
const doNotAddSurplusShip: NotifySurplusShipCompletedFn = () => false;

/**
 * True if the state is in a conflict that is actually progressing — the same wartime test as
 * Economy's (docs/plan/war-status-review.md §5.1). An `Enemy` relation alone is not war.
 */
export function isStateAtWar(stateId: number, states: readonly State[]): boolean {
  const state = states[stateId];
  return Boolean(state && !state.removed) && isStateInActiveConflict(stateId);
}

export function getHulls(): readonly ShipHull[] {
  return Object.values(getShipbuildingRuntimeState().hulls);
}

export function getHullsAtBurg(burgId: number): ShipHull[] {
  return Object.values(getShipbuildingRuntimeState().hulls).filter(h => h.homeBurgId === burgId);
}

/** Naval personnel that completed, non-maintenance state hulls can sustain. */
export function getStateNavalCrewCapacity(stateId: number): number {
  return getHulls().reduce((total, hull) => {
    if (hull.owner !== "state" || hull.ownerId !== stateId || hull.status === "maintenance") return total;
    return total + (getShipClass(hull.shipClassId)?.navalCrewCapacity ?? 0);
  }, 0);
}

/** Number of completed, serviceable state-navy hulls belonging to a state. */
export function getStateNavyHullsCount(stateId: number): number {
  return getHulls().filter(hull => hull.owner === "state" && hull.ownerId === stateId && hull.status !== "maintenance")
    .length;
}

export function setHullStatus(hullId: number, status: ShipHullStatus): void {
  const hull = getShipbuildingRuntimeState().hulls[hullId];
  if (!hull) return;
  hull.status = status;
  if (hull.owner === "market") dispatchMerchantHullChanged(hull);
}

function applyDuty(hull: ShipHull, duty: ShipHullDuty | undefined): void {
  hull.duty = duty;
}

/** Berth a merchant (or idle navy) hull at a port without starting a patrol. */
export function berthHullAtPort(hullId: number, burgId: number): void {
  const hull = getShipbuildingRuntimeState().hulls[hullId];
  if (!hull) return;
  hull.status = "docked";
  hull.currentBurgId = burgId;
  hull.nextBurgId = null;
  hull.caravanId = null;
  hull.routeProgress = 0;
  applyDuty(hull, "idle");
  hull.maintenanceDays = undefined;
  if (hull.owner === "market") dispatchMerchantHullChanged(hull);
}

/**
 * An idle merchant hull leaves port empty for another port where cargo waits. Economy counts the
 * passage and berths her there on arrival (`repositionMerchantHull`). Only a docked market hull sails.
 */
export function sailMerchantHullInBallast(hullId: number, burgId: number): boolean {
  const hull = getShipbuildingRuntimeState().hulls[hullId];
  if (hull?.owner !== "market" || hull.status !== "docked") return false;
  hull.status = "voyage";
  hull.currentBurgId = null;
  hull.nextBurgId = burgId;
  hull.caravanId = null;
  hull.routeProgress = 0;
  applyDuty(hull, "ballast");
  dispatchMerchantHullChanged(hull);
  return true;
}

/**
 * Berth a merchant hull at the port her ballast passage was bound for. Ownership and home port
 * stay. A hull out on cargo, in repair, or not a market's is left where it is.
 */
export function repositionMerchantHull(hullId: number, burgId: number): boolean {
  const hull = getShipbuildingRuntimeState().hulls[hullId];
  if (hull?.owner !== "market" || (hull.status !== "docked" && hull.status !== "voyage")) return false;
  berthHullAtPort(hullId, burgId);
  return true;
}

/**
 * Bind merchant hulls to a cargo caravan (Economy reservation). Sets status cargo and
 * itinerary for the sail leg. Phase 1 reserves only at departure, so duty is "cargo".
 */
export function reserveMerchantHullsForCargo(args: {
  hullIds: readonly number[];
  caravanId?: number;
  originBurgId?: number | null;
  destinationBurgId?: number | null;
}): boolean {
  const runtime = getShipbuildingRuntimeState();
  const hulls = args.hullIds.map(id => runtime.hulls[id]);
  if (hulls.some(hull => hull?.owner !== "market" || (hull.status !== "docked" && hull.status !== "voyage"))) {
    return false;
  }

  for (const hull of hulls) {
    if (!hull) continue;
    hull.status = "cargo";
    hull.caravanId = args.caravanId ?? null;
    hull.currentBurgId = null; // at sea for Phase 1 (reserve-at-depart)
    hull.nextBurgId = args.destinationBurgId ?? null;
    hull.routeProgress = 0;
    applyDuty(hull, "cargo");
    dispatchMerchantHullChanged(hull);
  }
  return true;
}

/** Release merchant hulls from cargo after arrival or loss. */
export function releaseMerchantHullsFromCargo(args: {
  hullIds: readonly number[];
  outcome: "arrived" | "lost";
  destinationBurgId?: number | null;
}): boolean {
  const runtime = getShipbuildingRuntimeState();
  const hulls = args.hullIds.map(id => runtime.hulls[id]);
  if (hulls.some(hull => hull?.owner !== "market" || hull.status !== "cargo")) {
    return false;
  }

  for (const hull of hulls) {
    if (!hull) continue;
    if (args.outcome === "lost") {
      hull.maintenanceDays = 30;
      hull.status = "maintenance";
      hull.caravanId = null;
      hull.nextBurgId = null;
      hull.routeProgress = 0;
      // Keep last known port if any; otherwise home.
      if (hull.currentBurgId == null) {
        hull.currentBurgId = args.destinationBurgId ?? hull.homeBurgId;
      }
      applyDuty(hull, undefined);
      dispatchMerchantHullChanged(hull);
      continue;
    }

    const berthId = args.destinationBurgId ?? hull.nextBurgId ?? hull.homeBurgId;
    berthHullAtPort(hull.id, berthId);
  }
  return true;
}

/** State-navy hulls on overseas escort duty cannot patrol, earn voyage income, or be double-booked. */
export function reserveStateHullsForOverseasEscort(args: {
  stateId: number;
  expeditionId: number;
  hullIds: readonly number[];
}): boolean {
  const runtime = getShipbuildingRuntimeState();
  const hulls = args.hullIds.map(id => runtime.hulls[id]);
  if (
    !args.hullIds.length ||
    hulls.some(
      hull =>
        hull?.owner !== "state" ||
        hull.ownerId !== args.stateId ||
        hull.status === "maintenance" ||
        hull.duty === "overseas" ||
        (hull.status !== "docked" && hull.status !== "voyage")
    )
  ) {
    return false;
  }

  for (const hull of hulls) {
    if (!hull) continue;
    hull.status = "voyage";
    hull.currentBurgId = null;
    hull.nextBurgId = null;
    hull.caravanId = null;
    hull.routeProgress = 0;
    hull.overseasExpeditionId = args.expeditionId;
    applyDuty(hull, "overseas");
  }
  return true;
}

/** Return escorts to patrol, or send them through the existing 30-day maintenance recovery on loss. */
export function releaseStateHullsFromOverseasEscort(args: {
  expeditionId: number;
  hullIds: readonly number[];
  outcome: "arrived" | "lost";
}): boolean {
  const runtime = getShipbuildingRuntimeState();
  const hulls = args.hullIds.map(id => runtime.hulls[id]);
  if (
    hulls.some(
      hull => hull?.owner !== "state" || hull.duty !== "overseas" || hull.overseasExpeditionId !== args.expeditionId
    )
  ) {
    return false;
  }

  for (const hull of hulls) {
    if (!hull) continue;
    hull.overseasExpeditionId = null;
    hull.caravanId = null;
    hull.nextBurgId = null;
    hull.routeProgress = 0;
    if (args.outcome === "lost") {
      hull.status = "maintenance";
      hull.maintenanceDays = 30;
      hull.currentBurgId = hull.homeBurgId;
      applyDuty(hull, undefined);
      continue;
    }
    hull.status = "voyage";
    hull.currentBurgId = null;
    hull.maintenanceDays = undefined;
    applyDuty(hull, "patrol");
  }
  return true;
}

/** Project Economy caravan progress onto bound merchant hulls. */
export function applyCaravanHullPositions(
  updates: readonly {
    hullId: number;
    caravanId: number;
    originBurgId: number | null;
    destinationBurgId: number | null;
    progress: number;
    phase: "transit" | "loading";
  }[]
): void {
  const runtime = getShipbuildingRuntimeState();
  let changed: ShipHull | null = null;
  for (const update of updates) {
    const hull = runtime.hulls[update.hullId];
    if (hull?.owner !== "market") continue;
    if (hull.status !== "cargo" && hull.status !== "docked") continue;

    hull.caravanId = update.caravanId;
    hull.nextBurgId = update.destinationBurgId;
    hull.routeProgress = Math.max(0, Math.min(1, update.progress));
    if (update.phase === "transit") {
      hull.status = "cargo";
      hull.currentBurgId = null;
      applyDuty(hull, "cargo");
    } else {
      hull.currentBurgId = update.originBurgId;
      applyDuty(hull, "loading");
      if (hull.status !== "cargo") hull.status = "cargo";
    }
    changed = hull;
  }
  // One notice for the batch: each notice makes Economy reconcile every merchant hull.
  if (changed) dispatchMerchantHullChanged(changed);
}

export function setMerchantHullMaintenance(hullId: number, maintenanceDays: number): void {
  const hull = getShipbuildingRuntimeState().hulls[hullId];
  if (hull?.owner !== "market") return;
  hull.maintenanceDays = Math.max(0, maintenanceDays);
  if (hull.maintenanceDays > 0) {
    hull.status = "maintenance";
    applyDuty(hull, undefined);
    if (hull.owner === "market") dispatchMerchantHullChanged(hull);
    return;
  }
  // Recovery: return to idle berth at last/home port (no abstract voyage income).
  berthHullAtPort(hullId, hull.currentBurgId ?? hull.homeBurgId);
}

function dispatchMerchantHullChanged(hull: ShipHull): void {
  simEvents.dispatchEvent(
    new CustomEvent("fmg:shipbuilding-merchant-hull-changed", {
      detail: {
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
      }
    })
  );
}

/**
 * A shipyard is state-run (a naval arsenal) only at a burg significant enough to
 * warrant one — its state's capital or a fortified (citadel) port. Every other
 * shipyard candidate defaults to a commercial/merchant queue funded by local trade.
 */
export function determineOwner(burg: Burg): ShipHullOwner {
  return burg.state && (burg.capital || burg.citadel) ? "state" : "market";
}

/** A hull is laid down once it has drawn materials or banked points toward its first draw. */
function isLaid(entry: { progress: number; pendingWorkPoints: number } | undefined): boolean {
  return Boolean(entry && entry.progress + entry.pendingWorkPoints > EPSILON);
}

/** The number of State hulls the State's yards build up to; undefined builds without a limit. */
export function getStateFleetTarget(stateId: number): number | undefined {
  return getShipbuildingRuntimeState().stateFleetTargets?.[stateId];
}

/**
 * The State hulls a State holds or has on the slip (docs/plan/shipyard-build-speed.md §5.1):
 * completed hulls, those in repair too, and the hulls laid down at its own yards.
 */
export function countStateFleet(stateId: number, burgs: readonly Burg[]): number {
  const runtimeState = getShipbuildingRuntimeState();
  let count = 0;
  for (const hull of Object.values(runtimeState.hulls)) if (hull.owner === "state" && hull.ownerId === stateId) count++;
  for (const [burgId, entry] of Object.entries(runtimeState.queues)) {
    const burg = burgs[Number(burgId)];
    if (entry.owner === "state" && burg && !burg.removed && burg.state === stateId && isLaid(entry)) count++;
  }
  return count;
}

/** How many more State hulls the State may lay down; unlimited without a target. */
function getStateFleetShortfall(stateId: number, burgs: readonly Burg[]): number {
  const target = getStateFleetTarget(stateId);
  return target === undefined ? Number.POSITIVE_INFINITY : target - countStateFleet(stateId, burgs);
}

/**
 * Gives every State with a State yard a fleet target (docs/plan/shipyard-build-speed.md §5.1). An
 * older save without targets takes the State hulls each State holds now, in repair too; a State
 * with no target yet (founded after the map was made) gets one from `plan`, the generation rule.
 */
export function ensureStateFleetTargets(
  candidates: readonly ShipyardCandidate[],
  burgs: readonly Burg[],
  states: readonly State[],
  plan: (stateIds: readonly number[]) => Record<number, number>
): void {
  const runtimeState = getShipbuildingRuntimeState();
  if (!runtimeState.stateFleetTargets) {
    const targets: Record<number, number> = {};
    for (const state of states) if (state?.i && !state.removed) targets[state.i] = 0;
    for (const hull of Object.values(runtimeState.hulls)) {
      if (hull.owner === "state") targets[hull.ownerId] = (targets[hull.ownerId] ?? 0) + 1;
    }
    runtimeState.stateFleetTargets = targets;
  }
  const targets = runtimeState.stateFleetTargets;
  const missing = new Set<number>();
  for (const { burgId } of candidates) {
    const burg = burgs[burgId];
    if (!burg || burg.removed || !burg.state || determineOwner(burg) !== "state") continue;
    if (targets[burg.state] === undefined) missing.add(burg.state);
  }
  if (missing.size) Object.assign(targets, plan([...missing]));
}

export function getStateTechPoints(stateId: number): number {
  return getShipbuildingRuntimeState().stateTechPoints[stateId] ?? 0;
}

/**
 * Aggregated state-owned shipyard material demand for new-map initial stock warm-up
 * (docs/plan/shipbuilding-industrial-policy.md §4.6). Unlike the monthly hull material outlook
 * (getStateHullMaterialOutlook()), this runs once at generation time before any queue
 * exists, so ownership/ship-class come straight from burgs/tech points (both queue-independent)
 * and multiple state-owned shipyards sharing a market are summed into one entry per (state, market).
 * Only the hulls a State still has to build up to its fleet target are stocked for, shared between
 * its yards; a State that has its fleet gets none (docs/plan/shipyard-build-speed.md §5.4).
 */
export function getInitialStateOwnedDemand(
  candidates: readonly ShipyardCandidate[],
  burgs: readonly Burg[]
): ShipbuildingStrategicProcurementDemand[] {
  const yardsByState = new Map<number, Burg[]>();
  for (const { burgId } of candidates) {
    const burg = burgs[burgId];
    if (!burg || burg.removed || !burg.state || !burg.market || determineOwner(burg) !== "state") continue;
    const yards = yardsByState.get(burg.state) ?? [];
    yards.push(burg);
    yardsByState.set(burg.state, yards);
  }

  const demandByKey = new Map<string, ShipbuildingStrategicProcurementDemand>();
  for (const [stateId, yards] of yardsByState) {
    const unlockedClass = getHighestUnlockedShipClass(
      getStateTechPoints(stateId),
      getMaxShipClassTierForState(stateId)
    );
    const shipClass = antiquityGalley() || unlockedClass;
    const annualMaterials = getAnnualShipbuildingMaterialDemand(shipClass);
    const hullMaterials = getMaterialsForWork(shipClass, shipClass.buildPointsRequired);
    const toBuild = getStateFleetShortfall(stateId, burgs);
    const hullsByYard = Number.isFinite(toBuild) ? shareOut(Math.max(0, toBuild), yards.length) : undefined;
    yards.forEach((burg, index) => {
      const hulls = hullsByYard?.[index];
      if (hulls === 0) return;
      const key = `${stateId}:${burg.market}`;
      const existing = demandByKey.get(key);
      const maxMaterials =
        hulls === undefined ? undefined : scaleMaterials(hullMaterials, hulls, existing?.maxMaterials);
      demandByKey.set(key, {
        source: "shipbuilding",
        stateId,
        destinationMarketId: burg.market!,
        annualMaterials: existing ? mergeAnnualMaterials(existing.annualMaterials, annualMaterials) : annualMaterials,
        ...(maxMaterials ? { maxMaterials } : {})
      });
    });
  }

  return Array.from(demandByKey.values());
}

function scaleMaterials(
  materials: ShipbuildingMaterials,
  factor: number,
  add: ShipbuildingMaterials | undefined
): ShipbuildingMaterials {
  const scaled = {} as Record<ShipbuildingMaterialId, number>;
  for (const material of SHIPBUILDING_MATERIAL_IDS)
    scaled[material] = materials[material] * factor + (add?.[material] ?? 0);
  return scaled;
}

function mergeAnnualMaterials(a: ShipbuildingMaterials, b: ShipbuildingMaterials): ShipbuildingMaterials {
  const merged = {} as Record<ShipbuildingMaterialId, number>;
  for (const material of SHIPBUILDING_MATERIAL_IDS) merged[material] = (a[material] ?? 0) + (b[material] ?? 0);
  return merged;
}

function getRulerId(state: State | undefined): number | undefined {
  const rulerId = (state as unknown as Record<string, unknown> | undefined)?.rulerId;
  return typeof rulerId === "number" ? rulerId : undefined;
}

/**
 * A state's naval architecture research pace is boosted by its ruler's Engineering
 * skill (Nobility extension, if enabled) — read via the generic skill-modifier
 * registry, never by importing Nobility directly. Defaults to 1x (no bonus, no
 * penalty) when there's no ruler or Nobility isn't providing skill data.
 */
function getEngineeringMultiplier(
  stateId: number,
  states: readonly State[],
  getEffectiveSkill: GetEffectiveSkillFn
): number {
  const rulerId = getRulerId(states[stateId]);
  if (!rulerId) return 1;
  return 1 + getEffectiveSkill(rulerId, "engineering.shipbuilding") / 100;
}

function completedHullKey(owner: ShipHullOwner, ownerId: number, shipClassId: string): string {
  return `${owner}:${ownerId}:${shipClassId}`;
}

/** Completed hulls for a state's navy (owner: "state") or a single port's merchant fleet (owner: "market"). */
export function getCompletedHulls(owner: ShipHullOwner, ownerId: number, shipClassId: string): number {
  return getShipbuildingRuntimeState().completedHulls[completedHullKey(owner, ownerId, shipClassId)] ?? 0;
}

export function getQueueEntry(burgId: number): ShipyardQueueEntry | undefined {
  return getShipbuildingRuntimeState().queues[burgId];
}

/**
 * Register one completed hull into the runtime registry. Used by the build queue on
 * completion and by map-generation initial fleet seeding (docs/plan/shipbuilding-initial-fleet.md).
 */
export function registerCompletedHull(args: {
  burg: Burg;
  owner: ShipHullOwner;
  shipClassId: string;
  states: readonly State[];
  /** When false, skip `fmg:shipbuilding-ship-completed` (default true). */
  emitCompletedEvent?: boolean;
  /** Port the hull is delivered to and owned from, when not the yard that built it (an order). */
  homeBurgId?: number;
}): ShipHull {
  const { burg, owner, shipClassId, states, emitCompletedEvent = true } = args;
  const ownerId = owner === "state" ? burg.state! : burg.i!;
  const key = completedHullKey(owner, ownerId, shipClassId);
  const runtimeState = getShipbuildingRuntimeState();
  runtimeState.completedHulls[key] = (runtimeState.completedHulls[key] ?? 0) + 1;

  // Merchant hulls berth idle at their home port and wait for cargo (finite fleet P1).
  // State navy: wartime docked/mobilized; peacetime patrol voyage for training/intel.
  const isMerchant = owner === "market";
  const staysDocked = isMerchant || (owner === "state" && isStateAtWar(ownerId, states));
  const homeBurgId = args.homeBurgId ?? burg.i!;
  const hull: ShipHull = {
    id: runtimeState.nextHullId++,
    shipClassId,
    owner,
    ownerId,
    homeBurgId,
    status: staysDocked ? "docked" : "voyage",
    currentBurgId: staysDocked ? homeBurgId : null,
    nextBurgId: null,
    caravanId: null,
    routeProgress: 0,
    duty: isMerchant ? "idle" : staysDocked ? "idle" : "patrol"
  };
  runtimeState.hulls[hull.id] = hull;

  if (hull.owner === "market") dispatchMerchantHullChanged(hull);

  if (emitCompletedEvent) {
    simEvents.dispatchEvent(
      new CustomEvent("fmg:shipbuilding-ship-completed", {
        detail: { hullId: hull.id, burgId: burg.i, stateId: burg.state ?? null, owner, shipClassId }
      })
    );
  }

  return hull;
}

function completeHull(burg: Burg, owner: ShipHullOwner, shipClassId: string, states: readonly State[]): void {
  registerCompletedHull({ burg, owner, shipClassId, states });
}

/**
 * A market whose sea trade waits for a hull orders one (long-distance-merchant-reach-capital.md
 * §17). One stays on order at a time: the yards build a hull in years, and the order is renewed
 * while the trade still waits.
 */
export function orderMerchantHull(marketId: number, homeBurgId: number): void {
  const runtimeState = getShipbuildingRuntimeState();
  runtimeState.merchantHullOrders ??= {};
  const orders = runtimeState.merchantHullOrders;
  const order = orders[marketId];
  if (order) order.homeBurgId = homeBurgId;
  else orders[marketId] = { homeBurgId, remaining: 1 };
}

/**
 * Economy merged markets (a dissolution, or its markets' regeneration): the hulls a vanished market ordered are the
 * absorbing market's to wait for. Two orders of one market become one; a hull already on the slip stays on it.
 */
export function readdressMerchantHullOrders(moves: readonly (readonly [number, number])[]): void {
  const orders = getShipbuildingRuntimeState().merchantHullOrders;
  if (!orders) return;
  const moving: [number, MerchantHullOrder][] = [];
  for (const [from, to] of moves) {
    const order = orders[from];
    if (from === to || !order) continue;
    delete orders[from];
    moving.push([to, order]);
  }
  for (const [to, order] of moving) {
    const held = orders[to];
    if (!held) {
      orders[to] = order;
      continue;
    }
    held.remaining += order.remaining;
    held.build ??= order.build;
  }
}

/**
 * The yards that may take a market's hull order (docs/plan/shipyard-build-speed.md §5.1): every
 * merchant yard, and the State yards with no hull of their own on the slip whose State has its
 * fleet. A State yard still short of its fleet is left out.
 */
interface OrderYards {
  yards: readonly Burg[];
  /** Live yards, to tell an order whose yard is gone. */
  liveYardIds: ReadonlySet<number>;
}

function getOrderYards(candidates: readonly ShipyardCandidate[], burgs: readonly Burg[]): OrderYards {
  const queues = getShipbuildingRuntimeState().queues;
  const shortfallByState = new Map<number, number>();
  const yards: Burg[] = [];
  const liveYardIds = new Set<number>();
  for (const { burgId } of candidates) {
    const burg = burgs[burgId];
    if (!burg?.i || burg.removed) continue;
    liveYardIds.add(burg.i);
    if (determineOwner(burg) === "state") {
      const stateId = burg.state!;
      if (!shortfallByState.has(stateId)) shortfallByState.set(stateId, getStateFleetShortfall(stateId, burgs));
      if (isLaid(queues[burg.i]) || shortfallByState.get(stateId)! > 0) continue;
    }
    yards.push(burg);
  }
  return { yards, liveYardIds };
}

/**
 * The order `yard` works on: the one it laid down, else the open order, lowest market id first,
 * whose home port has `yard` as its nearest order yard. An order laid down elsewhere stays with
 * that yard; one whose yard is gone passes to the nearest (docs/plan/shipyard-build-speed.md §5.1).
 */
function findMerchantHullOrder(
  yard: Burg,
  orderYards: OrderYards,
  burgs: readonly Burg[]
): MerchantHullOrder | undefined {
  const orders = getShipbuildingRuntimeState().merchantHullOrders;
  if (!orders) return undefined;
  const keys = Object.keys(orders)
    .map(Number)
    .sort((a, b) => a - b);
  const open: MerchantHullOrder[] = [];
  for (const key of keys) {
    const order = orders[key];
    const home = burgs[order.homeBurgId];
    if (!home || home.removed) {
      delete orders[key];
      continue;
    }
    const build = order.build;
    if (build?.yardBurgId !== undefined && !orderYards.liveYardIds.has(build.yardBurgId)) build.yardBurgId = undefined;
    if (build?.yardBurgId === yard.i) return order;
    if (build?.yardBurgId === undefined) open.push(order);
  }
  if (!orderYards.yards.includes(yard)) return undefined;
  for (const order of open) {
    const home = burgs[order.homeBurgId];
    const distance = (burg: Burg) => Math.hypot(burg.x - home.x, burg.y - home.y);
    const nearest = orderYards.yards.reduce<Burg | undefined>(
      (best, burg) => (!best || distance(burg) < distance(best) ? burg : best),
      undefined
    );
    if (nearest?.i === yard.i) return order;
  }
  return undefined;
}

/** The order hull `burgId` has laid down, if any. */
function getOrderBuildAt(burgId: number): MerchantHullOrderBuild | undefined {
  const orders = getShipbuildingRuntimeState().merchantHullOrders;
  if (!orders) return undefined;
  return Object.values(orders).find(order => order.build?.yardBurgId === burgId)?.build;
}

/**
 * A yard works on an order before its own hull: the smallest merchant class, delivered to the
 * ordering market's port (long-distance-merchant-reach-capital.md §17). Returns the work points
 * left for the yard's own queue.
 */
function advanceMerchantHullOrder(
  yard: Burg,
  orderYards: OrderYards,
  burgs: readonly Burg[],
  earnedWorkPoints: number,
  requestMaterials: RequestShipbuildingMaterialsFn,
  states: readonly State[],
  checkKeel: KeelCheck = keepClass,
  rememberKeel = false
): number {
  const order = findMerchantHullOrder(yard, orderYards, burgs);
  const sloop = getShipClass("sloop");
  if (!order || !sloop) return earnedWorkPoints;
  order.build ??= { shipClassId: sloop.id, owner: "market", progress: 0, pendingWorkPoints: 0 };
  order.build.yardBurgId = yard.i;
  const build = order.build;
  const withdraw = () => {
    const orders = getShipbuildingRuntimeState().merchantHullOrders;
    if (orders) for (const key of Object.keys(orders)) if (orders[Number(key)] === order) delete orders[Number(key)];
  };
  return advanceQueueWithMaterials(
    build,
    yard,
    getShipClass(build.shipClassId) ?? sloop,
    earnedWorkPoints,
    // The ordering port's households own the hull and pay for its materials (carrier-freight-payment.md §8.3).
    request => requestMaterials({ ...request, payerBurgId: order.homeBurgId }),
    () => {
      registerCompletedHull({
        burg: yard,
        owner: "market",
        shipClassId: build.shipClassId,
        states,
        homeBurgId: order.homeBurgId
      });
      order.remaining -= 1;
      order.build = undefined;
      if (order.remaining <= 0) withdraw();
      return false;
    },
    (shipClass, reachOnly) => {
      const chosen = checkKeel(order.homeBurgId, shipClass, reachOnly);
      // A hull that would not pay back is not ordered after all (shipbuilding-viability.md §3.1): the
      // market asks again if its cargo still waits.
      if (!chosen) withdraw();
      return chosen;
    },
    rememberKeel
  );
}

/**
 * Every state-owned hull on the slip with what it still has to draw
 * (docs/plan/shipyard-hull-material-orders.md §3.1). Read from the queues each time; nothing is kept.
 * A yard whose queue has not started yet (the first tick creates it) is left out, and so is one
 * with no hull laid down whose State has its fleet (docs/plan/shipyard-build-speed.md §5.4). The
 * hulls the State may still lay down are shared out between its yards as `nextHullsAllowed`.
 */
export function getStateHullMaterialOutlook(
  candidates: readonly ShipyardCandidate[],
  burgs: readonly Burg[]
): ShipbuildingHullOutlook[] {
  const hulls: ShipbuildingHullOutlook[] = [];
  // Hulls each State may still lay down, less those the unlaid yards below will lay first.
  const newHullsLeft = new Map<number, number>();
  for (const { burgId } of candidates) {
    const burg = burgs[burgId];
    const entry = getShipbuildingRuntimeState().queues[burgId];
    if (!burg || burg.removed || !burg.state || !burg.market || entry?.owner !== "state") continue;
    const shipClass = getShipClass(entry.shipClassId);
    if (!shipClass) continue;
    if (!newHullsLeft.has(burg.state)) newHullsLeft.set(burg.state, getStateFleetShortfall(burg.state, burgs));
    if (!isLaid(entry)) {
      const left = newHullsLeft.get(burg.state)!;
      if (left <= 0) continue;
      newHullsLeft.set(burg.state, left - 1);
    }
    const remainingWorkPoints = Math.max(0, shipClass.buildPointsRequired - entry.progress);
    hulls.push({
      burgId,
      stateId: burg.state,
      destinationMarketId: burg.market,
      shipClassId: shipClass.id,
      remainingWorkPoints,
      hullWorkPoints: shipClass.buildPointsRequired,
      remainingMaterials: getMaterialsForWork(shipClass, remainingWorkPoints),
      hullMaterials: getMaterialsForWork(shipClass, shipClass.buildPointsRequired),
      workPointsPerYear: getShipyardBuildPointsPerYear()
    });
  }
  for (const [stateId, left] of newHullsLeft) {
    if (!Number.isFinite(left)) continue;
    const stateHulls = hulls.filter(hull => hull.stateId === stateId);
    const share = shareOut(Math.max(0, left), stateHulls.length);
    stateHulls.forEach((hull, index) => {
      (hull as { nextHullsAllowed?: number }).nextHullsAllowed = share[index];
    });
  }
  return hulls;
}

/** `count` whole hulls shared between `slots`, the first slots taking the remainder. */
function shareOut(count: number, slots: number): number[] {
  const base = slots > 0 ? Math.floor(count / slots) : 0;
  return Array.from({ length: slots }, (_, index) => base + (index < count - base * slots ? 1 : 0));
}

/**
 * Whether a hull will be built: it has drawn materials, or its keel was approved or tried and waits for them. Points
 * banked before the keel is weighed do not settle it: refused, they are banked again the next month.
 */
function isKeelSettled(entry: ShipyardQueueEntry | SurplusShipyardQueueEntry): boolean {
  return entry.progress > EPSILON || Boolean(entry.approvedKeelClassId) || entry.blockedReason !== undefined;
}

/** A yard's outlook covers three months of its work (merchant-yard-material-supply.md §4.1). */
const YARD_OUTLOOK_YEARS = 0.25;

/**
 * Every yard's next three months of work on hulls the State does not own, with their materials
 * (docs/plan/merchant-yard-material-supply.md §4). The window is shared by the yard's work in the
 * order it does it: a market's order, its own queue, its surplus queue. A hull counts once laid
 * down (progress or banked points), so a yard whose first draw failed still asks for it. Free
 * cities' yards are included; yards with no such hull on the slip are left out.
 */
export function getYardMaterialOutlook(
  candidates: readonly ShipyardCandidate[],
  burgs: readonly Burg[]
): ShipbuildingYardMaterialOutlook[] {
  const runtimeState = getShipbuildingRuntimeState();
  const window = getShipyardBuildPointsPerYear() * YARD_OUTLOOK_YEARS;
  const yards: ShipbuildingYardMaterialOutlook[] = [];
  for (const candidate of candidates) {
    const burg = burgs[candidate.burgId];
    if (!burg || burg.removed || !burg.i || !burg.market) continue;
    const queue = runtimeState.queues[candidate.burgId];
    const entries = [
      getOrderBuildAt(burg.i),
      queue?.owner === "state" ? undefined : queue,
      runtimeState.surplusQueues[candidate.burgId]
    ];
    let left = window;
    let settledWorkPoints = 0;
    const materials: Record<ShipbuildingMaterialId, number> = { Wood: 0, Nails: 0, Sails: 0, Ropes: 0, Tar: 0 };
    const settledMaterials: Record<ShipbuildingMaterialId, number> = { ...materials };
    for (const entry of entries) {
      if (!entry || left <= EPSILON || entry.progress + entry.pendingWorkPoints <= EPSILON) continue;
      const shipClass = getShipClass(entry.shipClassId);
      if (!shipClass) continue;
      const points = Math.min(left, Math.max(0, shipClass.buildPointsRequired - entry.progress));
      const drawn = getMaterialsForWork(shipClass, points);
      const settled = isKeelSettled(entry);
      if (settled) settledWorkPoints += points;
      for (const material of SHIPBUILDING_MATERIAL_IDS) {
        materials[material] += drawn[material];
        if (settled) settledMaterials[material] += drawn[material];
      }
      left -= points;
    }
    const workPoints = window - left;
    if (workPoints <= EPSILON) continue;
    yards.push({
      burgId: burg.i,
      stateId: burg.state ?? 0,
      marketId: burg.market,
      workPoints,
      materials,
      settledWorkPoints,
      settledMaterials,
      timberCellId: candidate.loggingCellId,
      workPointsPerYear: getShipyardBuildPointsPerYear()
    });
  }
  return yards;
}

/**
 * Called on every advanceTime() tick (via Shipbuilding's shipbuilding.tick system). Advances
 * each shipyard candidate's build queue and each state's naval tech points. Ship class
 * tiers are gated by the burg's own state's tech points (0 for stateless/free-city burgs);
 * both state- and market-owned queues draw from the same state tech pool — merchant
 * shipwrights aren't presumed to lag behind the crown's own arsenals here.
 */
export function runShipyardTick(
  candidates: readonly ShipyardCandidate[],
  burgs: readonly Burg[],
  states: readonly State[],
  deltaYears: number,
  getEffectiveSkill: GetEffectiveSkillFn,
  requestMaterials: RequestShipbuildingMaterialsFn = allowMaterialsForUnitTests,
  requestShipGoodStock: RequestShipGoodStockFn = noShipGoodStock,
  notifySurplusShipCompleted: NotifySurplusShipCompletedFn = doNotAddSurplusShip,
  portCapacityByBurg: ReadonlyMap<number, PortCapacity> = new Map(),
  notifyKeelLaid: NotifyKeelLaidFn = noKeelNotice
): void {
  if (candidates.length === 0 || deltaYears <= 0) return;

  const shipyardCountByState = new Map<number, number>();
  for (const { burgId } of candidates) {
    const stateId = burgs[burgId]?.state;
    if (stateId) shipyardCountByState.set(stateId, (shipyardCountByState.get(stateId) ?? 0) + 1);
  }
  for (const [stateId, shipyardCount] of shipyardCountByState) {
    const engineeringMultiplier = getEngineeringMultiplier(stateId, states, getEffectiveSkill);
    const gained = TECH_POINTS_PER_YEAR_PER_SHIPYARD * shipyardCount * deltaYears * engineeringMultiplier;
    getShipbuildingRuntimeState().stateTechPoints[stateId] = getStateTechPoints(stateId) + gained;
  }

  const buildPointsPerYear = getShipyardBuildPointsPerYear();
  const checkKeels = isShipyardViabilityCheckEnabled() || isShipyardMaterialReachCheckEnabled();
  const orderYards = getOrderYards(candidates, burgs);
  for (const { burgId } of candidates) {
    const burg = burgs[burgId];
    if (!burg || burg.removed) continue;

    const owner = determineOwner(burg);
    const techPoints = burg.state ? getStateTechPoints(burg.state) : 0;
    const maxTechTier = burg.state ? getMaxShipClassTierForState(burg.state) : 0;
    const unlockedClass = getHighestUnlockedShipClass(techPoints, maxTechTier);
    const portCapacity = portCapacityByBurg.get(burgId);
    // Antiquity crown yards build the oared navy; merchants keep sailing hulls, no larger than
    // their port can berth (docs/plan/shipyard-build-speed.md §5.2).
    const targetClass =
      owner === "state" ? antiquityGalley() || unlockedClass : fitClassToPort(unlockedClass, portCapacity);

    const runtimeState = getShipbuildingRuntimeState();
    let entry = runtimeState.queues[burgId];
    if (!entry) {
      entry = { shipClassId: targetClass?.id ?? unlockedClass.id, owner, progress: 0, pendingWorkPoints: 0 };
      runtimeState.queues[burgId] = entry;
    } else {
      entry.owner = owner;
    }
    if (targetClass && !isLaid(entry)) entry.shipClassId = targetClass.id;

    const classDef = getShipClass(entry.shipClassId) ?? unlockedClass;
    // An order the yard laid down is finished first, even by a State yard whose fleet has since
    // fallen short (§5.1).
    const keelCheck =
      (source: ShipbuildingKeelViabilityRequest["source"]): KeelCheck =>
      (portBurgId, shipClass, reachOnly) => {
        const request = buildKeelViabilityRequest(
          source,
          burg,
          portBurgId,
          shipClass,
          techPoints,
          maxTechTier,
          portCapacityByBurg
        );
        if (reachOnly) request.reachOnly = true;
        notifyKeelLaid(request);
        if (!checkKeels || !request.result) return shipClass;
        if (!request.result.viable) return null;
        return getShipClass(request.result.shipClassId ?? shipClass.id) ?? shipClass;
      };
    let workPoints = advanceMerchantHullOrder(
      burg,
      orderYards,
      burgs,
      buildPointsPerYear * deltaYears,
      requestMaterials,
      states,
      keelCheck("order"),
      checkKeels
    );
    // A State yard lays a hull down while its State is short of its fleet; a merchant yard while its
    // port has a berth for it, counting its ships at sea (§5.1, §5.2). A hull laid down is finished.
    const mayLayDown = (): boolean =>
      owner === "state"
        ? getStateFleetShortfall(burg.state!, burgs) > 0
        : Boolean(targetClass) &&
          (!portCapacity ||
            hasFreePortBerth(burgId, classDef, requestShipGoodStock(burg.market ?? 0) ?? NO_SHIPS, portCapacity));
    if (workPoints > EPSILON && (isLaid(entry) || mayLayDown())) {
      const ownKeel = owner === "market" ? keelCheck("own") : undefined;
      workPoints = advanceQueueWithMaterials(
        entry,
        burg,
        classDef,
        workPoints,
        // A merchant yard's own hull is owned by its town's households, who pay for the materials
        // (carrier-freight-payment.md §8.3); a State hull, by its State's treasury (unpaid-payments.md §3.4).
        owner === "market"
          ? request => requestMaterials({ ...request, payerBurgId: burgId })
          : request => requestMaterials({ ...request, payerStateId: burg.state }),
        () => {
          completeHull(burg, entry.owner, entry.shipClassId, states);
          return mayLayDown();
        },
        ownKeel && ((shipClass, reachOnly) => ownKeel(burgId, shipClass, reachOnly)),
        checkKeels
      );
    }
    // A merchant yard's spare work, and a State yard's once its State has its fleet, build surplus
    // ships (§5.1). Work with nowhere to go is not kept.
    if (workPoints > EPSILON && (owner === "market" || !isLaid(entry))) {
      advanceSurplusQueue(
        burg,
        techPoints,
        maxTechTier,
        workPoints,
        requestMaterials,
        requestShipGoodStock,
        notifySurplusShipCompleted,
        portCapacity,
        keelCheck("surplus"),
        checkKeels
      );
    }
    // The class is fixed when the keel is laid: a hull that has drawn materials keeps its class to
    // the end, so its whole bill of materials is known from the start. Points banked in
    // `pendingWorkPoints` draw nothing yet and buy the same materials per point in every class.
    if (targetClass && entry.progress <= EPSILON) entry.shipClassId = targetClass.id;
  }
}

const NO_SHIPS: ShipGoodStock = { Sloop: 0, Caravel: 0, Galleon: 0 };

/**
 * What Economy needs to weigh a merchant keel (docs/plan/shipbuilding-viability.md §9.2): every
 * merchant class the yard's State has unlocked that the home port can berth, the built one always
 * among them, and the cargo slots of the other hulls on the slip or ordered for that port.
 */
function buildKeelViabilityRequest(
  source: ShipbuildingKeelViabilityRequest["source"],
  yard: Burg,
  portBurgId: number,
  shipClass: ShipClass,
  techPoints: number,
  maxTechTier: number,
  portCapacityByBurg: ReadonlyMap<number, PortCapacity>
): ShipbuildingKeelViabilityRequest {
  const unlockedTier = getHighestUnlockedShipClass(techPoints, maxTechTier).tier;
  const capacity = portCapacityByBurg.get(portBurgId);
  // A surplus ship is built in the class the market's stock calls for, so only that one is weighed.
  const classes = SHIP_CLASSES.filter(
    candidate =>
      candidate.id === shipClass.id ||
      (source !== "surplus" &&
        candidate.role !== "warship" &&
        candidate.tier <= unlockedTier &&
        (!capacity || capacity[getShipSizeTier(candidate)] > 0))
  ).map(candidate => ({
    id: candidate.id,
    cargoSlots: candidate.cargoCapacitySlots,
    materials: getMaterialsForWork(candidate, candidate.buildPointsRequired),
    shipwrightPersonMonths: candidate.shipwrightPersonMonths,
    drawMaterials: getMaterialsForWork(candidate, Math.min(MATERIAL_REQUEST_WORK_POINTS, candidate.buildPointsRequired))
  }));
  return {
    source,
    yardBurgId: yard.i!,
    marketId: yard.market ?? 0,
    portBurgId,
    shipClassId: shipClass.id,
    classes,
    pendingSlots: getPendingHullSlots(portBurgId) - (source === "order" ? shipClass.cargoCapacitySlots : 0)
  };
}

/** Cargo slots of merchant hulls on a slip at `portBurgId`'s yard or ordered with it as their home port. */
function getPendingHullSlots(portBurgId: number): number {
  const runtimeState = getShipbuildingRuntimeState();
  let slots = 0;
  const own = runtimeState.queues[portBurgId];
  if (own?.owner === "market" && isLaid(own)) slots += getShipClass(own.shipClassId)?.cargoCapacitySlots ?? 0;
  const sloopSlots = getShipClass("sloop")?.cargoCapacitySlots ?? 0;
  for (const order of Object.values(runtimeState.merchantHullOrders ?? {}))
    if (order.homeBurgId === portBurgId) slots += order.remaining * sloopSlots;
  return Math.max(0, slots);
}

/**
 * The largest sailing class up to `shipClass` that the port can berth: a shallow port
 * (`large: 0`) builds caravels in the galleon age (docs/plan/shipyard-build-speed.md §5.2).
 * Undefined when the port berths none; `shipClass` itself without a port capacity (unit tests).
 */
function fitClassToPort(shipClass: ShipClass, capacity: PortCapacity | undefined): ShipClass | undefined {
  if (!capacity) return shipClass;
  let fit: ShipClass | undefined;
  for (const candidate of SHIP_CLASSES) {
    if (candidate.role === "warship" || candidate.tier > shipClass.tier) continue;
    if (capacity[getShipSizeTier(candidate)] > 0 && (!fit || candidate.tier > fit.tier)) fit = candidate;
  }
  return fit;
}

/** The galley class when the map is set in antiquity (classical-antiquity-historical-period.md §6.6). */
function antiquityGalley(): ShipClass | undefined {
  const period = getHistoricalPeriodIfReady();
  return period === "classicalAntiquity" || period === "lateAntiquity" ? getShipClass("galley") : undefined;
}

/**
 * Spends `earnedWorkPoints` on `entry`'s hulls. `onComplete` registers each finished hull and says
 * whether to start another; when it says no, the points left over are returned for other work.
 */
function advanceQueueWithMaterials(
  entry: ShipyardQueueEntry,
  burg: Burg,
  shipClass: ShipClass,
  earnedWorkPoints: number,
  requestMaterials: RequestShipbuildingMaterialsFn,
  onComplete: () => boolean,
  checkKeel?: (shipClass: ShipClass, reachOnly?: boolean) => ShipClass | null,
  rememberKeel = false
): number {
  let availableWorkPoints = entry.pendingWorkPoints + earnedWorkPoints;
  entry.pendingWorkPoints = 0;

  while (availableWorkPoints > EPSILON) {
    const remainingWorkPoints = Math.max(0, shipClass.buildPointsRequired - entry.progress);
    const requestedWorkPoints = Math.min(availableWorkPoints, remainingWorkPoints, MATERIAL_REQUEST_WORK_POINTS);
    const completesHull = requestedWorkPoints + EPSILON >= remainingWorkPoints;

    // Daily progress accumulates until material quantities are representable by Economy's
    // two-decimal market stock. A final partial chunk still settles the hull exactly.
    if (!completesHull && requestedWorkPoints + EPSILON < MATERIAL_REQUEST_WORK_POINTS) {
      entry.pendingWorkPoints = requestedWorkPoints;
      return 0;
    }

    // Before a new hull draws its first materials, it is weighed and its class chosen (§9.7). Every
    // class needs more than one draw of work, so the draw is the same in the chosen class. A keel
    // that passed keeps its class while it waits for materials, without being weighed again (§10.4);
    // only whether its materials still reach the yard is asked (shipyard-nails-supply.md §3 option D).
    if (checkKeel && entry.progress <= EPSILON) {
      const approved = entry.approvedKeelClassId ? getShipClass(entry.approvedKeelClassId) : undefined;
      const chosen = !approved
        ? checkKeel(shipClass)
        : entry.blockedReason === "insufficientMaterials"
          ? checkKeel(approved, true)
          : approved;
      if (!chosen) {
        giveUpKeel(entry);
        return availableWorkPoints;
      }
      shipClass = chosen;
      entry.shipClassId = chosen.id;
      if (rememberKeel) entry.approvedKeelClassId = chosen.id;
    }

    const result = requestMaterials({
      burgId: burg.i!,
      marketId: burg.market ?? 0,
      shipClassId: shipClass.id,
      owner: entry.owner,
      workPoints: requestedWorkPoints,
      materials: getMaterialsForWork(shipClass, requestedWorkPoints),
      shipwrightPersonMonths: getShipwrightPersonMonthsForWork(shipClass, requestedWorkPoints)
    });

    if (result.status !== "fulfilled") {
      entry.blockedReason = result.status;
      entry.missingMaterials = result.status === "insufficientMaterials" ? result.missing : undefined;
      // Preserve the work points this attempt was for — they represent capacity the shipyard has
      // already earned (the yard's build-points-per-year accrual), not capacity contingent on the
      // material check succeeding. Discarding them here (as this used to do) meant a single
      // materials shortfall reset the accumulator to 0, forcing MATERIAL_REQUEST_WORK_POINTS worth
      // of days (about a month at the default rate) to reaccumulate from scratch before the next
      // attempt, even once material became available on every other day. Carrying it forward
      // means next tick retries immediately.
      entry.pendingWorkPoints = requestedWorkPoints;
      return Math.max(0, availableWorkPoints - requestedWorkPoints);
    }

    entry.blockedReason = undefined;
    entry.missingMaterials = undefined;
    entry.approvedKeelClassId = undefined;
    entry.progress += requestedWorkPoints;
    availableWorkPoints -= requestedWorkPoints;

    if (entry.progress + EPSILON < shipClass.buildPointsRequired) continue;

    entry.progress = 0;
    if (!onComplete()) return Math.max(0, availableWorkPoints);
  }
  return 0;
}

/**
 * Converts capacity left unused by a merchant queue into a separate, generic market-stock
 * stream. It never creates ShipHull records, so voyage and owner lifecycle logic remains
 * confined to the existing state/market queues.
 */
function advanceSurplusQueue(
  burg: Burg,
  techPoints: number,
  maxTechTier: number,
  availableWorkPoints: number,
  requestMaterials: RequestShipbuildingMaterialsFn,
  requestShipGoodStock: RequestShipGoodStockFn,
  notifySurplusShipCompleted: NotifySurplusShipCompletedFn,
  portCapacity: PortCapacity | undefined,
  checkKeel: KeelCheck = keepClass,
  rememberKeel = false
): void {
  if (!burg.market || !burg.i || !portCapacity) return;

  const stock = requestShipGoodStock(burg.market);
  if (!stock) return;
  const mutableStock = { ...stock };

  // A hull already under construction (materials already spent on it) keeps its class
  // until it completes, even if the heuristic below would now pick a different one —
  // re-selecting mid-build would silently discard the sunk progress/materials.
  const runtimeState = getShipbuildingRuntimeState();
  const inProgress = runtimeState.surplusQueues[burg.i];
  const hasSunkProgress = Boolean(inProgress) && inProgress!.progress + inProgress!.pendingWorkPoints > EPSILON;
  const shipClass = hasSunkProgress
    ? getShipClass(inProgress!.shipClassId)
    : selectSurplusShipClass(techPoints, maxTechTier, mutableStock);
  if (!shipClass || !hasFreePortBerth(burg.i, shipClass, mutableStock, portCapacity)) return;

  let entry = inProgress;
  if (!entry || entry.shipClassId !== shipClass.id) {
    entry = { shipClassId: shipClass.id, owner: "shipyard", progress: 0, pendingWorkPoints: 0 };
    runtimeState.surplusQueues[burg.i] = entry;
  }

  let workPoints = entry.pendingWorkPoints + availableWorkPoints;
  entry.pendingWorkPoints = 0;
  // A finished ship the market could not yet pay for waits at the yard (unpaid-payments.md §3.5).
  const sell = (): boolean => {
    if (!notifySurplusShipCompleted(burg.i!, burg.market!, shipClass.id)) {
      entry.blockedReason = "insufficientFunds";
      return false;
    }
    entry.blockedReason = undefined;
    mutableStock[shipClass.name as keyof ShipGoodStock]++;
    entry.progress = 0;
    return true;
  };
  if (entry.progress + EPSILON >= shipClass.buildPointsRequired && !sell()) return;
  while (workPoints > EPSILON) {
    if (!hasFreePortBerth(burg.i, shipClass, mutableStock, portCapacity)) return;
    const remaining = Math.max(0, shipClass.buildPointsRequired - entry.progress);
    const requested = Math.min(workPoints, remaining, MATERIAL_REQUEST_WORK_POINTS);
    const completesShip = requested + EPSILON >= remaining;
    if (!completesShip && requested + EPSILON < MATERIAL_REQUEST_WORK_POINTS) {
      entry.pendingWorkPoints = requested;
      return;
    }

    // A surplus ship keeps the class the market's stock calls for; it is only weighed (§9.7), once
    // while it waits for its first materials (§10.4).
    if (entry.progress <= EPSILON && entry.approvedKeelClassId !== shipClass.id) {
      if (!checkKeel(burg.i, shipClass)) {
        giveUpKeel(entry);
        return;
      }
      if (rememberKeel) entry.approvedKeelClassId = shipClass.id;
    } else if (
      entry.progress <= EPSILON &&
      entry.blockedReason === "insufficientMaterials" &&
      !checkKeel(burg.i, shipClass, true)
    ) {
      // A surplus ship that waited for materials the market does not get is given up (§3 option D).
      giveUpKeel(entry);
      return;
    }

    // The yard town's households build her on their own account and sell her to the market
    // (unpaid-payments.md §3.5).
    const result = requestMaterials({
      burgId: burg.i,
      marketId: burg.market,
      shipClassId: shipClass.id,
      owner: "shipyard",
      workPoints: requested,
      materials: getMaterialsForWork(shipClass, requested),
      shipwrightPersonMonths: getShipwrightPersonMonthsForWork(shipClass, requested),
      payerBurgId: burg.i
    });
    if (result.status !== "fulfilled") {
      entry.blockedReason = result.status;
      entry.missingMaterials = result.status === "insufficientMaterials" ? result.missing : undefined;
      entry.pendingWorkPoints = requested;
      return;
    }

    entry.blockedReason = undefined;
    entry.missingMaterials = undefined;
    entry.approvedKeelClassId = undefined;
    entry.progress += requested;
    workPoints -= requested;
    if (entry.progress + EPSILON < shipClass.buildPointsRequired) continue;

    if (!sell()) return;
  }
}

function selectSurplusShipClass(techPoints: number, maxTechTier: number, stock: ShipGoodStock): ShipClass | undefined {
  const sloop = getShipClass("sloop");
  const caravel = getShipClass("caravel");
  if (!sloop || !caravel) return undefined;
  if (
    maxTechTier >= caravel.tier &&
    techPoints >= caravel.techPointsRequired &&
    stock.Sloop > 0 &&
    stock.Caravel === 0
  ) {
    return caravel;
  }
  return sloop;
}

/**
 * Whether the port has a berth of `shipClass`'s size for one more ship. Every hull whose home port
 * it is takes one, at sea too, as she comes back to it, and so does every ship good the market
 * stores there (docs/plan/shipyard-build-speed.md §5.2).
 */
function hasFreePortBerth(burgId: number, shipClass: ShipClass, stock: ShipGoodStock, capacity: PortCapacity): boolean {
  const tier = getShipSizeTier(shipClass);
  const homedHulls = getHullsAtBurg(burgId).filter(hull => {
    const hullClass = getShipClass(hull.shipClassId);
    return hullClass && getShipSizeTier(hullClass) === tier;
  }).length;
  const storedShips = tier === "small" ? stock.Sloop : tier === "medium" ? stock.Caravel : stock.Galleon;
  return homedHulls + storedShips < capacity[tier];
}

export function clearShipyardQueues(): void {
  const runtimeState = getShipbuildingRuntimeState();
  runtimeState.queues = {};
  runtimeState.surplusQueues = {};
  runtimeState.stateTechPoints = {};
  runtimeState.completedHulls = {};
  runtimeState.hulls = {};
  runtimeState.nextHullId = 1;
  runtimeState.merchantHullOrders = undefined;
  runtimeState.stateFleetTargets = undefined;
}
