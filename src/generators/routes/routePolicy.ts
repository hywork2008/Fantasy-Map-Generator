import type { WorldContext } from "@/context/worldContext";
import type { InternationalRoutePolicy, State } from "@/types/models";
import type { RelationKey } from "@/utils/diplomacyRelations";

const PEACEFUL_ROUTE_RELATIONS: ReadonlySet<RelationKey> = new Set([
  "Ally",
  "Friendly",
  "Neutral",
  "Vassal",
  "Suzerain"
]);

/**
 * Sea access is intentionally separate from land infrastructure. Standard
 * maps retain their historical international sea lanes; frontier settlement
 * patterns retain same-State access only.
 */
function getInternationalRoutePolicy(world: WorldContext): InternationalRoutePolicy {
  const policy = world.options.internationalRoutePolicy;
  if (
    policy === "none" ||
    policy === "peacefulNeighbors" ||
    policy === "allAdjacentStates" ||
    policy === "settlementDefault"
  ) {
    return policy;
  }
  return "settlementDefault";
}

export function allowsInternationalSeaRoutes(world: WorldContext): boolean {
  return (
    getInternationalRoutePolicy(world) === "settlementDefault" && world.options.initialSettlementPattern === "standard"
  );
}

/**
 * Standard maps model a small number of pre-existing cross-border paths as
 * trade / pilgrimage trails. They are not State-built capital roads.
 */
export function allowsInternationalTrails(world: WorldContext): boolean {
  return (
    getInternationalRoutePolicy(world) === "settlementDefault" && world.options.initialSettlementPattern === "standard"
  );
}

/** Returns each mutually neighboring State pair exactly once, without applying diplomacy policy. */
function getAdjacentStatePairs(world: WorldContext): [State, State][] {
  const states = world.pack.states ?? [];
  const pairs: [State, State][] = [];
  for (const state of states) {
    if (!state.i || state.removed || !state.neighbors?.length) continue;
    for (const neighborId of state.neighbors) {
      const neighbor = states[neighborId];
      if (!neighbor?.i || neighbor.removed || state.i >= neighbor.i) continue;
      if (!neighbor.neighbors?.includes(state.i)) continue;
      pairs.push([state, neighbor]);
    }
  }
  return pairs;
}

/** Returns adjacent State pairs whose bilateral relation permits a route. */
export function getPeacefulNeighborStatePairs(world: WorldContext): [State, State][] {
  if (getInternationalRoutePolicy(world) !== "peacefulNeighbors") return [];
  return getAdjacentStatePairs(world).filter(([firstState, secondState]) =>
    hasPeacefulRouteRelation(firstState, secondState)
  );
}

/** Returns all adjacent State pairs for low-grade cross-border routes, including hostile neighbors. */
export function getAllAdjacentStatePairs(world: WorldContext): [State, State][] {
  return getInternationalRoutePolicy(world) === "allAdjacentStates" ? getAdjacentStatePairs(world) : [];
}

function hasPeacefulRouteRelation(from: State, to: State): boolean {
  const forward = from.diplomacy?.[to.i];
  const backward = to.diplomacy?.[from.i];
  return (
    typeof forward === "string" &&
    typeof backward === "string" &&
    PEACEFUL_ROUTE_RELATIONS.has(forward as RelationKey) &&
    PEACEFUL_ROUTE_RELATIONS.has(backward as RelationKey)
  );
}
