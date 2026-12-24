/**
 * Map-generation initial fleet seeding for port-owning states.
 * See docs/plan/shipbuilding-initial-fleet.md.
 */

import type { Burg, PackedGraph, State } from "@/extensions/hostTypes";
import { getShipbuildingRuntimeState, getWorldContext } from "@/extensions/shipbuilding/shipbuildingContext";
import { followsTechnologyPath, getMaxShipClassTierForState } from "@/generators/technologyProgress";
import { isFrontierSeaborneLanding, shouldSeedInitialFleets } from "@/utils/frontierStartMode";
import { isTrueOceanPortBurg } from "@/utils/oceanPort";
import {
  FLAGSHIP_OUTLIER_P,
  type HistoricalPeriod,
  MAX_FLEET_PER_STATE,
  type MaritimeRole,
  SHIP_CLASS_TECH_POINTS,
  type ShipClassId,
  STARTER_GUIDELINES
} from "./initialFleetTables";
import type { PortCapacity } from "./portCapacity";
import { getShipClass, getShipSizeTier, type ShipSizeTier } from "./shipClasses";
import type { ShipyardCandidate } from "./shipyardCandidates";
import { registerCompletedHull } from "./shipyardQueue";

export interface OceanPortBurg {
  burgId: number;
  stateId: number;
  population: number;
  capital: boolean;
  citadel: boolean;
  isShipyard: boolean;
  navalCulture: boolean;
}

export interface ClassCounts {
  sloop: number;
  caravel: number;
  galleon: number;
  /** State-owned oared warships; antiquity only (galleysForStateHulls). */
  galley?: number;
}

export interface StateFleetPlan extends ClassCounts {
  total: number;
  stateHulls: number;
  marketHulls: number;
  maxTechPointsRequired: number;
  role: MaritimeRole;
}

export interface HullSeedAssignment {
  owner: "state" | "market";
  shipClassId: ShipClassId;
  homeBurgId: number;
}

/** Deterministic unit hash in [0, 1) from integer seeds (map-stable, no Math.random). */
export function unitHash(...parts: number[]): number {
  let h = 2166136261;
  for (const part of parts) {
    h ^= part | 0;
    h = Math.imul(h, 16777619);
  }
  // final avalanche
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function isOceanPortBurg(burg: Burg | undefined, pack: PackedGraph): boolean {
  return isTrueOceanPortBurg(burg, pack);
}

export function collectOceanPortsByState(
  pack: PackedGraph,
  shipyardBurgIds: ReadonlySet<number>
): Map<number, OceanPortBurg[]> {
  const byState = new Map<number, OceanPortBurg[]>();
  const cultures = pack.cultures ?? [];

  for (const burg of pack.burgs ?? []) {
    if (!isOceanPortBurg(burg, pack)) continue;
    const stateId = burg.state ?? 0;
    if (stateId <= 0) continue;

    const culture = burg.culture !== undefined ? cultures[burg.culture] : undefined;
    const port: OceanPortBurg = {
      burgId: burg.i!,
      stateId,
      population: burg.population ?? 0,
      capital: Boolean(burg.capital),
      citadel: Boolean(burg.citadel),
      isShipyard: shipyardBurgIds.has(burg.i!),
      navalCulture: culture?.type === "Naval"
    };
    const list = byState.get(stateId) ?? [];
    list.push(port);
    byState.set(stateId, list);
  }

  for (const list of byState.values()) {
    list.sort((a, b) => b.population - a.population || a.burgId - b.burgId);
  }
  return byState;
}

export function pickOceanicEmpireStateIds(
  portsByState: ReadonlyMap<number, readonly OceanPortBurg[]>,
  period: HistoricalPeriod,
  maxEmpires = 2
): Set<number> {
  if (period !== "lateMedieval" && period !== "ageOfExploration") return new Set();

  const candidates: { stateId: number; portCount: number; shipyardCount: number }[] = [];
  for (const [stateId, ports] of portsByState) {
    const portCount = ports.length;
    const shipyardCount = ports.filter(p => p.isShipyard).length;
    if (portCount >= 6 && shipyardCount >= 3) {
      candidates.push({ stateId, portCount, shipyardCount });
    }
  }

  candidates.sort((a, b) => b.portCount - a.portCount || b.shipyardCount - a.shipyardCount || a.stateId - b.stateId);
  return new Set(candidates.slice(0, maxEmpires).map(c => c.stateId));
}

export function classifyMaritimeRole(input: {
  ports: readonly OceanPortBurg[];
  period: HistoricalPeriod;
  forceOceanic: boolean;
}): MaritimeRole {
  const { ports, period, forceOceanic } = input;
  if (forceOceanic && (period === "lateMedieval" || period === "ageOfExploration")) {
    return "oceanic_empire";
  }

  const portCount = ports.length;
  if (portCount <= 0) return "minor_coastal";

  const shipyardPortCount = ports.filter(p => p.isShipyard).length;
  const capitalIsPort = ports.some(p => p.capital);
  const navalShare = ports.filter(p => p.navalCulture).length / portCount;

  if (portCount >= 4 || (portCount >= 2 && shipyardPortCount >= 2) || (navalShare >= 0.5 && portCount >= 2)) {
    return "major_maritime";
  }
  if (portCount >= 2 || capitalIsPort) return "regional_maritime";
  return "minor_coastal";
}

/** Largest-remainder integer allocation of `total` across positive weights. */
export function allocateByWeights(total: number, weights: readonly number[]): number[] {
  if (total <= 0 || weights.length === 0) return weights.map(() => 0);
  const weightSum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (weightSum <= 0) {
    const out = weights.map(() => 0);
    out[0] = total;
    return out;
  }

  const exact = weights.map(w => (total * Math.max(0, w)) / weightSum);
  const floors = exact.map(v => Math.floor(v));
  const remaining = total - floors.reduce((s, v) => s + v, 0);
  const order = exact.map((v, i) => ({ i, frac: v - floors[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  const out = [...floors];
  for (let k = 0; k < remaining; k++) out[order[k % order.length].i]++;
  return out;
}

function scaleClassCounts(base: ClassCounts, total: number): ClassCounts {
  const baseTotal = base.sloop + base.caravel + base.galleon;
  if (total <= 0) return { sloop: 0, caravel: 0, galleon: 0 };
  if (baseTotal <= 0) return { sloop: total, caravel: 0, galleon: 0 };
  const [sloop, caravel, galleon] = allocateByWeights(total, [base.sloop, base.caravel, base.galleon]);
  return { sloop, caravel, galleon };
}

function applyFlagshipOutlier(
  counts: ClassCounts,
  period: HistoricalPeriod,
  role: MaritimeRole,
  stateId: number
): ClassCounts {
  if (counts.galleon > 0) return counts;
  if (period !== "lateMedieval" && period !== "ageOfExploration") return counts;
  if (role !== "minor_coastal" && role !== "regional_maritime") return counts;

  const p = FLAGSHIP_OUTLIER_P[role];
  if (unitHash(stateId, 0xf1a9, period.length) >= p) return counts;

  const next = { ...counts, galleon: 1 };
  if (next.sloop > 0) next.sloop--;
  else if (next.caravel > 0) next.caravel--;
  // If we somehow had zero small/medium, keep total +1 (rare); clamp later not needed for guidelines.
  return next;
}

/** Crossing transports returned home; each colony keeps one boat, sometimes two. */
export const SEABORNE_LANDING_REMNANT_MIN = 1;
export const SEABORNE_LANDING_REMNANT_MAX = 2;

/**
 * Starter hulls for a Frontier seaborne landing. The immigrant fleet is
 * off-map again; only a remnant stays with the beach-head.
 */
export function planSeaborneLandingRemnant(period: HistoricalPeriod, stateId: number): StateFleetPlan {
  const keepSecond = unitHash(stateId, 0x51a1, period.length) < 0.45;
  const total = keepSecond ? SEABORNE_LANDING_REMNANT_MAX : SEABORNE_LANDING_REMNANT_MIN;
  const useCaravel = period === "lateMedieval" || period === "ageOfExploration";
  const counts: ClassCounts = {
    sloop: useCaravel ? Math.max(0, total - 1) : total,
    caravel: useCaravel ? Math.min(1, total) : 0,
    galleon: 0
  };
  return {
    ...counts,
    total,
    stateHulls: total,
    marketHulls: 0,
    maxTechPointsRequired: counts.caravel > 0 ? SHIP_CLASS_TECH_POINTS.caravel : SHIP_CLASS_TECH_POINTS.sloop,
    role: "minor_coastal"
  };
}

export function planStateFleet(
  period: HistoricalPeriod,
  role: MaritimeRole,
  portCount: number,
  stateId: number
): StateFleetPlan {
  // early/high oceanic is disabled in the tables — fold to major.
  const effectiveRole: MaritimeRole =
    role === "oceanic_empire" && period !== "lateMedieval" && period !== "ageOfExploration" ? "major_maritime" : role;

  const guide = STARTER_GUIDELINES[period][effectiveRole];
  let total = guide.totalShipsBase + guide.shipsPerExtraPort * Math.max(0, portCount - guide.typicalPorts);
  total = Math.max(0, Math.min(MAX_FLEET_PER_STATE, total));

  let counts = scaleClassCounts(
    { sloop: guide.sloopCount, caravel: guide.caravelCount, galleon: guide.galleonCount },
    total
  );

  if (period === "earlyMedieval") {
    // Force no large hulls in the earliest period.
    const moved = counts.galleon;
    counts = { sloop: counts.sloop + moved, caravel: counts.caravel, galleon: 0 };
  }

  counts = applyFlagshipOutlier(counts, period, effectiveRole, stateId);
  total = counts.sloop + counts.caravel + counts.galleon;

  const stateHulls = Math.min(total, Math.round(total * guide.stateOwnedShare));
  const marketHulls = total - stateHulls;

  let maxTech = 0;
  if (counts.sloop > 0) maxTech = Math.max(maxTech, SHIP_CLASS_TECH_POINTS.sloop);
  if (counts.caravel > 0) maxTech = Math.max(maxTech, SHIP_CLASS_TECH_POINTS.caravel);
  if (counts.galleon > 0) maxTech = Math.max(maxTech, SHIP_CLASS_TECH_POINTS.galleon);

  return {
    ...counts,
    total,
    stateHulls,
    marketHulls,
    maxTechPointsRequired: maxTech,
    role: effectiveRole
  };
}

/**
 * Split class counts into state vs market preference lists.
 * State prefers large → medium → small; market prefers small → medium → large.
 */
export function splitHullsByOwner(plan: StateFleetPlan): { owner: "state" | "market"; shipClassId: ShipClassId }[] {
  const remaining: Required<ClassCounts> = {
    sloop: plan.sloop,
    caravel: plan.caravel,
    galleon: plan.galleon,
    galley: plan.galley ?? 0
  };
  const out: { owner: "state" | "market"; shipClassId: ShipClassId }[] = [];

  const take = (owner: "state" | "market", order: ShipClassId[], count: number) => {
    let left = count;
    for (const cls of order) {
      while (left > 0 && remaining[cls] > 0) {
        remaining[cls]--;
        left--;
        out.push({ owner, shipClassId: cls });
      }
    }
    // If preference order ran dry, take any remaining class.
    if (left > 0) {
      // Galleys never fall to merchants.
      for (const cls of (owner === "state"
        ? ["sloop", "caravel", "galleon", "galley"]
        : ["sloop", "caravel", "galleon"]) as ShipClassId[]) {
        while (left > 0 && remaining[cls] > 0) {
          remaining[cls]--;
          left--;
          out.push({ owner, shipClassId: cls });
        }
      }
    }
  };

  take("state", ["galley", "galleon", "caravel", "sloop"], plan.stateHulls);
  take("market", ["sloop", "caravel", "galleon"], plan.marketHulls);
  return out;
}

function sortStateHomePorts(ports: readonly OceanPortBurg[]): OceanPortBurg[] {
  return [...ports].sort((a, b) => {
    const score = (p: OceanPortBurg) =>
      (p.capital ? 8 : 0) + (p.citadel ? 4 : 0) + (p.isShipyard ? 2 : 0) + Math.min(1, p.population);
    return score(b) - score(a) || b.population - a.population || a.burgId - b.burgId;
  });
}

function sortMarketHomePorts(ports: readonly OceanPortBurg[]): OceanPortBurg[] {
  // Prefer ordinary commercial ports over arsenal (capital/citadel) berths.
  return [...ports].sort((a, b) => {
    const arsenal = (p: OceanPortBurg) => (p.capital || p.citadel ? 1 : 0);
    return arsenal(a) - arsenal(b) || b.population - a.population || a.burgId - b.burgId;
  });
}

/** Share of a port's berths of each size the starting fleet may fill (docs/plan/shipyard-build-speed.md §9.3). */
const SEED_BERTH_SHARE = 0.8;

/**
 * Whether the port still has a seed slot for a hull of `tier`: up to SEED_BERTH_SHARE of its berths of
 * that size, so its yard keeps room to lay down. A port without a capacity (not a shipyard candidate)
 * takes a soft total from its population.
 */
function hasSeedRoom(
  port: OceanPortBurg,
  tier: ShipSizeTier,
  load: PortLoad,
  capacity: ReadonlyMap<number, PortCapacity> | undefined
): boolean {
  const cap = capacity?.get(port.burgId);
  if (!cap) return load.total < Math.max(8, 4 + Math.floor(port.population));
  return load[tier] < Math.floor(cap[tier] * SEED_BERTH_SHARE);
}

type PortLoad = Record<ShipSizeTier | "total", number>;

export function assignHullsToPorts(
  plan: StateFleetPlan,
  ports: readonly OceanPortBurg[],
  portCapacity?: ReadonlyMap<number, PortCapacity>
): HullSeedAssignment[] {
  if (ports.length === 0 || plan.total === 0) return [];

  const hulls = splitHullsByOwner(plan);
  const statePorts = sortStateHomePorts(ports);
  const marketPorts = sortMarketHomePorts(ports);
  const load = new Map<number, PortLoad>();
  for (const p of ports) load.set(p.burgId, { small: 0, medium: 0, large: 0, total: 0 });
  const loadOf = (p: OceanPortBurg) => load.get(p.burgId) as PortLoad;

  const pickPort = (ordered: OceanPortBurg[], tier: ShipSizeTier): OceanPortBurg => {
    for (const p of ordered) {
      if (hasSeedRoom(p, tier, loadOf(p), portCapacity)) return p;
    }
    // No port has a berth of this size left: pick the least loaded.
    return ordered.reduce((best, p) => (loadOf(p).total < loadOf(best).total ? p : best));
  };

  const assignments: HullSeedAssignment[] = [];
  let marketIdx = 0;

  for (const hull of hulls) {
    // State navy: always prefer capital/citadel/shipyard order (fill preferred ports
    // up to soft cap before spilling). Merchant hulls round-robin commercial ports.
    let ordered: OceanPortBurg[];
    if (hull.owner === "state") {
      ordered = statePorts;
    } else {
      ordered = [
        ...marketPorts.slice(marketIdx % marketPorts.length),
        ...marketPorts.slice(0, marketIdx % marketPorts.length)
      ];
      marketIdx++;
    }

    const hullClass = getShipClass(hull.shipClassId);
    const tier = hullClass ? getShipSizeTier(hullClass) : "small";
    const home = pickPort(ordered, tier);
    const homeLoad = loadOf(home);
    homeLoad[tier]++;
    homeLoad.total++;
    assignments.push({ owner: hull.owner, shipClassId: hull.shipClassId, homeBurgId: home.burgId });
  }

  return assignments;
}

function ensureTechFloor(stateId: number, minTechPoints: number): void {
  if (minTechPoints <= 0) return;
  const runtime = getShipbuildingRuntimeState();
  runtime.stateTechPoints[stateId] = Math.max(runtime.stateTechPoints[stateId] ?? 0, minTechPoints);
}

/**
 * Antiquity navies were oared galleys while merchants sailed round ships, so the state-owned share
 * of an antiquity fleet becomes galleys, taken from the largest sailing hulls first; merchant hulls
 * keep the earlyMedieval table (docs/plan/classical-antiquity-historical-period.md §6.6).
 */
export function galleysForStateHulls(plan: StateFleetPlan): StateFleetPlan {
  let galley = plan.stateHulls;
  const next = { ...plan };
  for (const cls of ["galleon", "caravel", "sloop"] as const) {
    const moved = Math.min(galley, next[cls]);
    next[cls] -= moved;
    galley -= moved;
  }
  next.galley = plan.stateHulls - galley;
  return next;
}

/** The ship class tier of a galleon (getMaxShipClassTierForState). */
const GALLEON_TIER = 2;

/**
 * The fleet tables are Europe's by period. On a map whose region has its own course of technology, a State that cannot
 * build galleons starts with caravels in their place (docs/plan/technology-path-japan.md §4.3).
 */
export function withoutGalleons(plan: StateFleetPlan): StateFleetPlan {
  if (!plan.galleon) return plan;
  return {
    ...plan,
    caravel: plan.caravel + plan.galleon,
    galleon: 0,
    maxTechPointsRequired: SHIP_CLASS_TECH_POINTS.caravel
  };
}

function isAntiquityPeriod(raw: unknown): boolean {
  return raw === "classicalAntiquity" || raw === "lateAntiquity";
}

function resolveHistoricalPeriod(raw: unknown): HistoricalPeriod {
  // Antiquity sails the earlyMedieval table for merchants; its navy is galleys (galleysForStateHulls).
  if (isAntiquityPeriod(raw)) return "earlyMedieval";
  if (raw === "earlyMedieval" || raw === "highMedieval" || raw === "lateMedieval" || raw === "ageOfExploration") {
    return raw;
  }
  return "ageOfExploration";
}

/**
 * The number of State hulls each State's yards build up to (docs/plan/shipyard-build-speed.md
 * §5.1): the State share of the starting fleet by the generation rule (`planStateFleet()`, the
 * State's ocean ports and maritime role). Worked out the same on maps that seed no starting fleet
 * or land a frontier remnant, so their States build up to it. `stateIds` limits it to those States
 * (a State founded later); every listed or live State gets an entry, 0 without an ocean port.
 */
export function computeStateFleetTargets(
  candidates: readonly ShipyardCandidate[],
  stateIds?: readonly number[]
): Record<number, number> {
  const { pack, options } = getWorldContext();
  const period = resolveHistoricalPeriod(options?.historicalPeriod);
  const portsByState = collectOceanPortsByState(pack, new Set(candidates.map(c => c.burgId)));
  const oceanicIds = pickOceanicEmpireStateIds(portsByState, period);
  const states = pack.states ?? [];
  const ids =
    stateIds ?? states.flatMap(state => (state?.i && !(state as { removed?: boolean }).removed ? [state.i] : []));
  const targets: Record<number, number> = {};
  for (const stateId of ids) {
    const ports = portsByState.get(stateId);
    targets[stateId] = ports?.length
      ? planStateFleet(
          period,
          classifyMaritimeRole({ ports, period, forceOceanic: oceanicIds.has(stateId) }),
          ports.length,
          stateId
        ).stateHulls
      : 0;
  }
  return targets;
}

/**
 * Seed completed hulls for every port-owning state on a freshly generated map.
 * Must run after shipbuilding reset and candidate recompute.
 */
export function seedInitialFleets(
  candidates: readonly ShipyardCandidate[],
  portCapacity: ReadonlyMap<number, PortCapacity> = new Map()
): number {
  const { pack, options } = getWorldContext();
  if (!shouldSeedInitialFleets(options)) return 0;
  const period = resolveHistoricalPeriod(options?.historicalPeriod);
  const shipyardBurgIds = new Set(candidates.map(c => c.burgId));
  const portsByState = collectOceanPortsByState(pack, shipyardBurgIds);
  const oceanicIds = pickOceanicEmpireStateIds(portsByState, period);
  const states = pack.states ?? [];
  let seeded = 0;

  for (const [stateId, ports] of portsByState) {
    if (stateId <= 0 || ports.length === 0) continue;
    // Skip missing/removed states.
    const state = states[stateId] as State | undefined;
    if (!state || (state as { removed?: boolean }).removed) continue;

    const basePlan = isFrontierSeaborneLanding(options)
      ? planSeaborneLandingRemnant(period, stateId)
      : planStateFleet(
          period,
          classifyMaritimeRole({
            ports,
            period,
            forceOceanic: oceanicIds.has(stateId)
          }),
          ports.length,
          stateId
        );
    const sailingPlan =
      followsTechnologyPath() && getMaxShipClassTierForState(stateId) < GALLEON_TIER
        ? withoutGalleons(basePlan)
        : basePlan;
    const plan = isAntiquityPeriod(options?.historicalPeriod) ? galleysForStateHulls(sailingPlan) : sailingPlan;
    if (plan.total === 0) continue;

    ensureTechFloor(stateId, plan.maxTechPointsRequired);
    const assignments = assignHullsToPorts(plan, ports, portCapacity);

    for (const a of assignments) {
      const burg = pack.burgs[a.homeBurgId];
      if (!burg || burg.removed) continue;
      registerCompletedHull({
        burg,
        owner: a.owner,
        shipClassId: a.shipClassId,
        states,
        emitCompletedEvent: true
      });
      seeded++;
    }
  }

  return seeded;
}
