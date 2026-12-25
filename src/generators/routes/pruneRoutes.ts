import type { PrunedRoute, Route } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import { RIVER_CARGO_VESSEL, SEA_SAILING_VESSEL } from "@/utils/riverCrossing";
import { isRiverLane, isSeaLane } from "@/utils/routeVessel";
import { measureGenerationStep } from "../generationProfiler";
import { buildRiverNavigationGraph } from "../riverNavigationGraph";
import type { RouteWork } from "./routeWork";

/**
 * Takes the routes that cannot be travelled out of `pack.routes`: a river too wide to cross, a sea lane
 * or a river lane its ships cannot pass. Locked routes stay. Returns the removed ones with the reason.
 */
export function pruneImpassableRoutes(work: RouteWork, pack: PackedGraph): PrunedRoute[] {
  const { finalRiverGraph, finalSeaShipRiverGraph } = measureGenerationStep("river-navigation-graphs", () => ({
    finalRiverGraph: buildRiverNavigationGraph(pack, { vessel: RIVER_CARGO_VESSEL }),
    finalSeaShipRiverGraph: buildRiverNavigationGraph(pack, { vessel: SEA_SAILING_VESSEL })
  }));
  const preservesSeaShipPassage = (route: Route): boolean => {
    if (!isSeaLane(route)) return true;
    const cells = route.cells ?? route.points.map(p => p[2]);
    return cells.slice(1).every((next, index) => {
      const current = cells[index];
      // A coastal port's sea haven is separate from its local river frontage.
      if (
        !pack.cells.r[current] ||
        pack.cells.r[current] !== pack.cells.r[next] ||
        !work.rivers.adjacency.has(`${current}-${next}`)
      )
        return true;
      return (
        finalSeaShipRiverGraph.getOutgoing(current).some(edge => edge.toCellId === next) ||
        finalSeaShipRiverGraph.getOutgoing(next).some(edge => edge.toCellId === current)
      );
    });
  };
  const getPruneReason = (route: Route): PrunedRoute["reason"] | undefined => {
    if (route.lock) return;
    if ((route.riverCrossings ?? []).some(c => c.plan.kind === "none")) return "impassableRiverCrossing";
    if (!preservesSeaShipPassage(route)) return "seaShipPassage";
    if (
      isRiverLane(route) &&
      !(route.cells ?? [])
        .slice(1)
        .every((cell, index) => finalRiverGraph.getOutgoing(route.cells![index]).some(edge => edge.toCellId === cell))
    )
      return "riverNavigation";
  };
  const prunedRoutes: PrunedRoute[] = [];
  pack.routes = measureGenerationStep("prune-impassable-routes", () =>
    pack.routes.filter(route => {
      const reason = getPruneReason(route);
      if (reason) prunedRoutes.push({ route, reason });
      return !reason;
    })
  );
  return prunedRoutes;
}
