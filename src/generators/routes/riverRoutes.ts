import type { WorldContext } from "@/context/worldContext";
import { RIVER_QUAY_LEG_MAX_METERS, riverLaneGeometry } from "@/services/harbourLanes";
import { riverQuay } from "@/services/harbourModel";
import { harbourModelEnabled } from "@/services/harbourSiting";
import { pow } from "@/simulation/deterministicMath";
import { mapSetting } from "@/simulation/mapOptions";
import type { Burg, Route } from "@/types/models";
import { allowsGeneratedSeaLanes } from "@/utils/frontierStartMode";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import { buildRiverNavigationGraph, findDownstreamRiverPath } from "../riverNavigationGraph";
import type { RouteWork } from "./routeWork";

/**
 * Creates charted river-trade lines between successive downstream river ports.
 * They share the existing sea-route presentation layer, but remain visual-only:
 * RiverNavigationGraph is the sole authority for directed river travel.
 */
export function generateRiverRoutes(work: RouteWork): Route[] {
  const { pack } = work.worldContext;
  // Land-origin frontier has no ships; river lines share the searoutes layer.
  if (!allowsGeneratedSeaLanes(work.worldContext.options)) return [];
  const riverGraph = buildRiverNavigationGraph(pack, { respectCrossings: false });
  const riverPorts = pack.burgs.filter(burg => opensRiverLane(work.worldContext, burg));
  const riverRoutes: Route[] = [];

  for (const source of riverPorts) {
    const lane = riverLaneFrom(work, source, riverPorts, riverGraph);
    if (lane) riverRoutes.push(lane);
  }

  return riverRoutes;
}

/** The charted lane from a river port down to the nearest port downstream, if any. */
export function riverLaneFrom(
  work: RouteWork,
  source: Burg,
  riverPorts: Burg[],
  riverGraph: ReturnType<typeof buildRiverNavigationGraph>
): Route | undefined {
  const { pack } = work.worldContext;
  const sourcePortFeature = source.port;
  if (!sourcePortFeature) return;
  if (!riverGraph.getOutgoing(source.cell).length) return;

  let nearest: { cells: number[]; distance: number; target: Burg } | undefined;
  for (const target of riverPorts) {
    if (target.i === source.i) continue;
    const path = findDownstreamRiverPath(riverGraph, source.cell, target.cell);
    if (!path) continue;

    if (
      !nearest ||
      path.distanceMapUnits < nearest.distance ||
      (path.distanceMapUnits === nearest.distance && target.cell < nearest.target.cell)
    ) {
      nearest = { cells: path.cellIds, distance: path.distanceMapUnits, target };
    }
  }
  if (!nearest) return;

  const anchors = nearest.cells.map(cellId => pack.cells.p[cellId] as [number, number]);
  // Leave and reach each town where the drawn river passes its bank site (its river quay on
  // harbour-model maps), not at the cell centre: a straight centre-to-town leg can cross land.
  const from = riverLaneEnd(work.worldContext, source),
    to = riverLaneEnd(work.worldContext, nearest.target);
  if (!from || !to) return;
  const points = alongRiverToBurg(
    work,
    alongRiverToBurg(work, work.rivers.addMeandering(nearest.cells, anchors), from).reverse(),
    to
  ).reverse();
  const [firstX, firstY] = points[0];
  if (from.x !== firstX || from.y !== firstY) points.unshift([from.x, from.y, source.cell]);
  const [lastX, lastY] = points.at(-1)!;
  if (to.x !== lastX || to.y !== lastY) points.push([to.x, to.y, nearest.target.cell]);
  // An estuary's river quay can stand on the physical river's short seaward stretch (H2): the
  // lane stops where the river meets the drawn coast instead of sailing out to it (H4).
  if (work.harbourLanes)
    for (const end of [points.length - 1, 0]) {
      const [x, y] = points[end];
      if (points.length > 2 && !work.harbourLanes.land.onLand(x, y)) points.splice(end, 1);
    }
  // H4b: nor does it run out past its quay to the mouth and back (a hairpin over the sea).
  if (work.harbourLanes) {
    const { land } = work.harbourLanes;
    while (points.length > 2 && !land.onLand(points[1][0], points[1][1])) points.splice(1, 1);
    while (points.length > 2 && !land.onLand(points.at(-2)![0], points.at(-2)![1])) points.splice(-2, 1);
  }
  // H4b: drawn on the river's own centreline curve, not re-curved at α 0.5.
  let lane = points;
  if (work.harbourLanes) {
    const metres = work.harbourLanes.metersPerMapUnit;
    const curve = riverLaneGeometry(points, work.rivers.centrelines, 20 / metres, RIVER_QUAY_LEG_MAX_METERS / metres);
    if (!curve) {
      work.harbourLanes.record.droppedRiverLanes++;
      return;
    }
    lane = curve;
  }
  return {
    i: -1,
    group: "searoutes",
    feature: sourcePortFeature,
    cells: nearest.cells,
    points: lane,
    vessel: "river",
    ...(work.harbourLanes ? { geometry: "waterMesh" as const } : {})
  };
}

/**
 * Moves the start of a meandered river lane along the drawn river polyline to
 * the point nearest `burg`: trims the lane when the town lies ahead of the
 * cell centre, extends it along the river otherwise. The search covers the
 * town's own river stretch, reaching the polyline end at a mouth.
 */
function alongRiverToBurg(
  work: RouteWork,
  points: [number, number, number][],
  burg: { x: number; y: number }
): [number, number, number][] {
  const cellId = points[0]?.[2];
  const { pack } = work.worldContext;
  // A confluence cell belongs to several rivers; follow the one the town stands on.
  const riverId = cellId === undefined ? 0 : pack.cells.r[cellId];
  const river = pack.rivers.find(r => r.i === riverId);
  const polygon = work.rivers.polygons.get(riverId);
  if (!river || !polygon) return points;
  const indexOf = (cell: number | undefined) => {
    if (cell === undefined || cell < 0) return -1;
    const [cx, cy] = pack.cells.p[cell];
    return polygon.findIndex(p => p[0] === cx && p[1] === cy);
  };
  const idx0 = indexOf(cellId);
  if (idx0 < 0) return points;
  const seq = river.cells.indexOf(cellId);
  const previous = indexOf(river.cells[seq - 1]);
  const next = indexOf(river.cells[seq + 1]);
  // A mouth cell's next river cell is the sea: its stretch runs to the polyline end.
  const lo = Math.min(previous < 0 ? (seq === 0 ? 0 : idx0) : previous, idx0);
  const hi = Math.max(next < 0 ? polygon.length - 1 : next, idx0);

  // Nearest point on the drawn polyline, as fractional polyline index `at`.
  let at = idx0;
  let nearest: [number, number] = [polygon[idx0][0], polygon[idx0][1]];
  let nearestDistance = Math.hypot(nearest[0] - burg.x, nearest[1] - burg.y);
  for (let k = lo; k < hi; k++) {
    const [ax, ay] = polygon[k];
    const [bx, by] = polygon[k + 1];
    const length = pow(bx - ax, 2) + pow(by - ay, 2);
    const t = length ? Math.max(0, Math.min(1, ((burg.x - ax) * (bx - ax) + (burg.y - ay) * (by - ay)) / length)) : 0;
    const q: [number, number] = [ax + (bx - ax) * t, ay + (by - ay) * t];
    const d = Math.hypot(q[0] - burg.x, q[1] - burg.y);
    if (d < nearestDistance) {
      at = k + t;
      nearest = q;
      nearestDistance = d;
    }
  }
  if (at === idx0) return points;

  const sameAs = (point: readonly number[] | undefined, k: number) =>
    !!point && !!polygon[k] && point[0] === polygon[k][0] && point[1] === polygon[k][1];
  const direction = sameAs(points[1], idx0 - 1) ? -1 : 1;
  const start: [number, number, number] = [nearest[0], nearest[1], cellId];
  if ((at - idx0) * direction > 0) {
    // The town lies ahead along the lane: drop the vertices it passes.
    let skip = 0;
    while (
      skip < points.length - 1 &&
      sameAs(points[skip], idx0 + skip * direction) &&
      (idx0 + skip * direction - at) * direction <= 0
    )
      skip++;
    return [start, ...points.slice(skip)];
  }
  // The town lies behind the lane start: extend along the river towards it.
  const extension: [number, number, number][] = [start];
  for (let k = direction > 0 ? Math.ceil(at) : Math.floor(at); k !== idx0; k += direction)
    extension.push([polygon[k][0], polygon[k][1], cellId]);
  return [...extension, ...points];
}

/** A town that may open river lanes: a river port with, on harbour-model maps, a river quay (H4, H10). */
export function opensRiverLane(world: WorldContext, burg: Burg | undefined): boolean {
  const { pack } = world;
  if (!burg?.i || burg.removed || !burg.port || burg.riverPort === false || !pack.cells.r[burg.cell]) return false;
  if (!harbourModelEnabled(world)) return true;
  return Boolean(burg.waterAccess?.port.river && riverLaneEnd(world, burg));
}

/** Where a river lane ends at a town: its river quay on harbour-model maps, else the town. */
function riverLaneEnd(world: WorldContext, burg: Burg): { x: number; y: number } | null {
  if (!harbourModelEnabled(world)) return { x: burg.x, y: burg.y };
  const metres = mapUnitMeters(world.distanceScale, mapSetting("distanceUnit", world));
  const bank = riverQuay(burg, metres);
  return bank ? { x: bank.quay[0], y: bank.quay[1] } : null;
}
