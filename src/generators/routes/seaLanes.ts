import type { WorldContext } from "@/context/worldContext";
import { type HarbourLanes, prepareHarbourLanes, seaLaneGeometry, seaLaneQuay } from "@/services/harbourLanes";
import { harbourModelEnabled } from "@/services/harbourSiting";
import { mapSetting } from "@/simulation/mapOptions";
import type { Burg, Route } from "@/types/models";
import { allowsGeneratedSeaLanes } from "@/utils/frontierStartMode";
import { isTrueOceanPortBurg } from "@/utils/oceanPort";
import type { Point } from "../voronoi";
import { getPoints } from "./routePoints";
import type { RouteWork } from "./routeWork";

/** Sea quays for harbour-model maps (H4), or null where lanes keep their cell-edge anchors. */
export function prepareRouteHarbourLanes(world: WorldContext): HarbourLanes | null {
  if (!harbourModelEnabled(world) || !allowsGeneratedSeaLanes(world.options)) return null;
  return prepareHarbourLanes(world, mapSetting("distanceUnit", world));
}

/** A port that may open sea lanes: a true ocean port and, on harbour-model maps, one with a sea quay. */
export function opensSeaLane(work: RouteWork, burg: Burg | undefined): boolean {
  if (!isTrueOceanPortBurg(burg, work.worldContext.pack)) return false;
  return !work.harbourLanes || Boolean(seaLaneQuay(work.harbourLanes, burg));
}

/** Water cells sea lanes end at: where a lane joins another one. */
export function seaLaneJunctions(world: WorldContext, routes: readonly Pick<Route, "cells" | "points">[]): Set<number> {
  const { cells } = world.pack;
  const junctions = new Set<number>();
  for (const route of routes) {
    const path = route.cells ?? route.points.map(p => p[2]);
    for (const cell of [path[0], path.at(-1)]) if (cell !== undefined && cells.h[cell] < 20) junctions.add(cell);
  }
  return junctions;
}

/**
 * Sea-lane points: on harbour-model maps the lane on the drawn water, quay to quay (H4b), or null
 * when no clear water line follows the cell path (the lane is not generated); else cell anchors.
 */
export function seaLanePoints(
  work: RouteWork,
  cells: number[],
  pointsArray: Point[],
  junctions: ReadonlySet<number> = new Set()
): [number, number, number][] | null {
  if (!work.harbourLanes) return getPoints(work.worldContext, "searoutes", cells, pointsArray);
  const points = seaLaneGeometry(work.harbourLanes, cells, junctions);
  if (!points) work.harbourLanes.record.droppedLanes++;
  return points;
}

/** Keeps the record of the last harbour-model lane generation for diagnostics. */
export function recordHarbourLanes(work: RouteWork): void {
  if (work.harbourLanes) work.worldContext.pack.harbourLanes = work.harbourLanes.record;
}
