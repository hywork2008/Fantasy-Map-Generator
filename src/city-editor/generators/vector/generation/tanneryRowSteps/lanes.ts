import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { createRowLine, frontGroups, type YardFront, yardFronts } from "./laneFronts";
import { createLaneObstacles, tannersLanePath } from "./laneObstacles";
import { createLaneRoutes, type LaneRoute } from "./laneRoutes";

/** Sharpest turn a lane takes: cos of 120°. */
const LANE_MAX_TURN_COS = -0.5;
/** How far a lane runs on past the end yard: half a frontage. */
const LANE_LEAD_METERS = 9;

/** The largest count from 1 to `max` that passes, when passing only gets harder as the count grows; 1 is not tested. */
function longestPassing(max: number, passes: (count: number) => boolean): number {
  let lo = 1,
    hi = max;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (passes(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Whether a line doubles back on itself: a cart lane with a hairpin onto the row reads as a mistake. */
function hasHairpin(points: readonly Point[]): boolean {
  for (let i = 1; i + 1 < points.length; i++) {
    const a: Point = [points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]],
      b: Point = [points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]],
      la = Math.hypot(a[0], a[1]),
      lb = Math.hypot(b[0], b[1]);
    if (la > 1e-6 && lb > 1e-6 && (a[0] * b[0] + a[1] * b[1]) / (la * lb) < LANE_MAX_TURN_COS) return true;
  }
  return false;
}

/**
 * A lane along the fronts of each run of yards, run back to the nearest road (tanners' row plan T2). The lane keeps off
 * the water, the yards, the land set aside and the town wall; a run it cannot serve gives its bank back: its yards
 * leave the document and `placed`. Returns the lanes' path ids.
 */
export function layTannersLanes(
  doc: VectorCityDocument,
  placed: string[],
  ctx: {
    water: VectorPolygon[];
    setAside: VectorPolygon[];
    half: number;
    joinAnchors: (anchors: CurveAnchor[]) => void;
    /** Fronts closer than this along the row share one lane. */
    groupGapMeters: number;
  }
): string[] {
  const lanes: string[] = [],
    fronts = yardFronts(doc, placed),
    obstacles = createLaneObstacles(doc, placed, ctx),
    rowLine = createRowLine(obstacles),
    routesFrom = createLaneRoutes(obstacles);
  /** The lane for `order` (its first yard at the road end), run back to `route`'s point on the road. */
  const laneFor = (order: readonly YardFront[], route: LaneRoute) => {
    const row = rowLine(order),
      head = row[0],
      next = row[1] ?? fronts.find(f => f !== order[0])?.point ?? head,
      l = Math.hypot(head[0] - next[0], head[1] - next[1]) || 1,
      lead: Point = [
        head[0] + ((head[0] - next[0]) / l) * LANE_LEAD_METERS,
        head[1] + ((head[1] - next[1]) / l) * LANE_LEAD_METERS
      ],
      points: Point[] = [];
    // A way round obstacles was searched from the end yard itself.
    for (const q of [route.start, ...(route.via ?? []), order.length > 1 && !route.via ? lead : head, ...row]) {
      const prev = points.at(-1);
      if (!prev || Math.hypot(q[0] - prev[0], q[1] - prev[1]) > 0.5) points.push(q);
    }
    return points;
  };
  const lay = (points: Point[], route: LaneRoute, dryRun: boolean) => {
    if (points.length < 2 || hasHairpin(points)) return false;
    let id = `urban-tanners-lane:${lanes.length}`;
    while (doc.paths[id]) id += "x";
    const lane = tannersLanePath(id, points);
    if (obstacles.lineNearWall(points)) return false;
    try {
      if (obstacles.blocked(pathSurface(lane), route.road.id)) return false;
    } catch {
      return false;
    }
    if (dryRun) return true;
    doc.paths[id] = lane;
    ctx.joinAnchors([route.anchor, { pathId: id, segmentId: "segment:0", t: 0 }]);
    lanes.push(id);
    obstacles.addRoad(lane);
    return true;
  };
  /**
   * The most yards any lane from `order`'s end could serve: its run along their fronts alone, kept clear of all but
   * the roads, before any way to a road is added. A lane only grows from it, so no route serves more.
   */
  const reachAlong = (order: readonly YardFront[]) =>
    longestPassing(order.length, count => obstacles.laneClear(rowLine(order.slice(0, count)), true));
  /** The longest lane that keeps clear, from either end of the run. */
  const longestLane = (group: YardFront[]) => {
    let best: { order: YardFront[]; count: number; route: LaneRoute } | undefined;
    for (const order of [group, [...group].reverse()])
      for (const route of routesFrom(order[0].point, () => !best || best.count < reachAlong(order))) {
        if (best && best.count === group.length) break;
        const clear = (count: number) => lay(laneFor(order.slice(0, count), route), route, true);
        if (!clear(1)) continue;
        // Blocking only grows with the lane.
        const count = longestPassing(order.length, clear);
        if (!best || count > best.count) best = { order, count, route };
      }
    return best;
  };
  // A run of yards is served from either end by the longest lane that keeps clear (a burial ground or a creek before
  // some fronts cuts the run); the yards beyond it are served from their own end, or give their bank back.
  const queue = frontGroups(fronts, ctx.groupGapMeters);
  while (queue.length) {
    const group = queue.shift()!,
      best = longestLane(group);
    if (!best) {
      for (const f of group) {
        delete doc.placements[f.id];
        placed.splice(placed.indexOf(f.id), 1);
      }
      continue;
    }
    lay(laneFor(best.order.slice(0, best.count), best.route), best.route, false);
    const rest = best.order.slice(best.count);
    if (rest.length) queue.push(rest);
  }
  return lanes;
}
