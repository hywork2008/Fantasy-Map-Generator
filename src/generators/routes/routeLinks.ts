import type { WorldContext } from "@/context/worldContext";
import { harbourModelEnabled } from "@/services/harbourSiting";
import type { Route } from "@/types/models";
import { isRiverLane } from "@/utils/routeVessel";

export function buildLinks(world: WorldContext, routes: Route[]): Record<number, Record<number, number>> {
  const links: Record<number, Record<number, number>> = {};

  // Harbour-model maps derive port flags from harbours only (H10), never from lanes passing by.
  const flagsFromLanes = !harbourModelEnabled(world);
  for (const route of routes) {
    const { points, i: routeId, group, registeredConnectionId } = route;
    const river = isRiverLane(route);
    if (group === "searoutes" && flagsFromLanes) {
      const flag = river ? "riverPort" : "seaPort";
      for (const point of points) {
        const burg = world.pack.burgs?.[world.pack.cells.burg?.[point[2]]];
        if (burg?.i && !burg.removed && burg[flag] === undefined) burg[flag] = true;
      }
    }
    // Retained legacy locks are archive data, not certified physical links.
    if (world.options.landConnectionGeneration && group !== "searoutes" && registeredConnectionId === undefined)
      continue;
    // River routes are a charted visual aid. Their actual travel graph is
    // directional, so they must never enter this bidirectional link table.
    if (river) continue;
    const cells = points.map(p => p[2]);

    for (let i = 0; i < cells.length - 1; i++) {
      const cellId = cells[i];
      const nextCellId = cells[i + 1];

      if (cellId !== nextCellId) {
        if (!links[cellId]) links[cellId] = {};
        links[cellId][nextCellId] = routeId;

        if (!links[nextCellId]) links[nextCellId] = {};
        links[nextCellId][cellId] = routeId;
      }
    }
  }

  return links;
}
