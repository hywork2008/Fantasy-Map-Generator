import type { WorldContext } from "@/context/worldContext";
import { lakePortCapacity } from "@/services/lakePorts";
import { NON_NAVIGABLE_LAKE_GROUPS } from "../features";
import { Rivers } from "../river-generator";

/**
 * A burg facing a lake too small for a lake port (no lake-crossing shuttle: unloading a wagon
 * onto a boat for a one-cell hop is never worth it) may still sit on a navigable river. It is
 * then a river port, judged like any river burg, as long as that river drains to the sea or
 * to a lake big enough for ports; a river ending in the small lake itself would only connect
 * burgs across that lake, which is exactly the shuttle the small-lake rule avoids.
 */
export function isRiverPortBesideSmallLake(world: WorldContext, cellId: number): boolean {
  const { cells, features } = world.pack;
  const lake = features[cells.f[cells.haven[cellId]]];
  if (lake?.type !== "lake") return false;
  const smallLake =
    lake.cells <= 1 || NON_NAVIGABLE_LAKE_GROUPS.has(lake.group) || getLakePortCapacity(world, lake) === 0;
  if (!smallLake || !Rivers.isNavigable(cellId)) return false;
  const drain = features[Rivers.resolveDrainFeature(cellId) ?? 0];
  return drain?.type === "ocean" || (drain?.type === "lake" && getLakePortCapacity(world, drain) > 0);
}

export function getLakePortCapacity(world: WorldContext, lake: { cells: number }): number {
  const { cells } = world.pack;
  return lakePortCapacity(lake, cells.i?.length ?? cells.f.length);
}

/**
 * Lake ports trade locally by default. They inherit a downstream sea feature
 * only when every land leg of the outlet chain is navigable, matching the
 * water route pathfinder's ability to sail that chain.
 */
export function resolveLakePortFeature(world: WorldContext, lakeFeatureId: number): number {
  const { cells, features, rivers } = world.pack;
  const riverById = new Map(rivers.map(river => [river.i, river]));
  const visitedLakes = new Set<number>();
  let lake = features[lakeFeatureId];

  while (lake?.type === "lake" && lake.outlet && !visitedLakes.has(lake.i)) {
    visitedLakes.add(lake.i);
    const outlet = riverById.get(lake.outlet);
    if (!outlet) return lakeFeatureId;

    for (const cellId of outlet.cells) {
      if (cellId < 0) return lakeFeatureId;
      const feature = features[cells.f[cellId]];
      if (feature?.type !== "lake" && feature?.type !== "ocean" && !Rivers.isNavigable(cellId)) {
        return lakeFeatureId;
      }
    }

    const lastCell = outlet.cells[outlet.cells.length - 1];
    if (lastCell === undefined || lastCell < 0) return lakeFeatureId;
    const receivingFeature = features[cells.f[lastCell]];
    if (!receivingFeature) return lakeFeatureId;
    if (receivingFeature.type === "ocean") return receivingFeature.i;
    if (receivingFeature.type !== "lake") return lakeFeatureId;
    if (!receivingFeature.outlet) return receivingFeature.i;
    lake = receivingFeature;
  }

  return lakeFeatureId;
}

export function countLakePorts(world: WorldContext, lakeFeatureId: number): number {
  const { burgs, cells } = world.pack;
  return burgs.filter(
    burg => burg.i && burg.port && cells.haven[burg.cell] && cells.f[cells.haven[burg.cell]] === lakeFeatureId
  ).length;
}
