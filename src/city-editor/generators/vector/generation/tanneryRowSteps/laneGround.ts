import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import { regionProbe } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type LaneObstacle, type LaneObstacles, TANNERS_LANE_METERS } from "./laneObstacles";

/** Clearance the lane search keeps from the yards it runs along (the lane's centre is 1.7 m off their fronts). */
const YARD_CLEARANCE = 1.6;
/** Clearance it keeps from everything else. */
const CLEARANCE = TANNERS_LANE_METERS / 2 + 1.5;
/** Room it keeps beyond a wall's own keepout. */
const WALL_MARGIN = 1.5;

export type LaneGround = ReturnType<typeof createLaneGround>;

/** The ground as the search for a lane's way round obstacles tests it, point by point. */
export function createLaneGround({ half, nearWall, search, wallKeepouts }: LaneObstacles) {
  // The grid search tests thousands of points against the same obstacles; each obstacle's outline is indexed once.
  const probes = new Map<VectorPolygon, ReturnType<typeof regionProbe>>();
  const probeOf = (polygon: VectorPolygon) => {
    let probe = probes.get(polygon);
    if (!probe) {
      probe = regionProbe(polygon);
      probes.set(polygon, probe);
    }
    return probe;
  };
  const clearanceOf = (o: LaneObstacle) => (o.yard ? YARD_CLEARANCE : CLEARANCE);
  /** Whether `p` or a point its clearance away along either axis lies in an obstacle. Far from every edge, all five
   * lie as `p` does. */
  const reaches = (o: LaneObstacle, p: Point) => {
    const probe = probeOf(o.polygon),
      c = clearanceOf(o);
    if (probe.contains(p)) return true;
    if (!probe.near(p, c)) return false;
    return (
      probe.contains([p[0] + c, p[1]]) ||
      probe.contains([p[0] - c, p[1]]) ||
      probe.contains([p[0], p[1] + c]) ||
      probe.contains([p[0], p[1] - c])
    );
  };
  const frameOut = (p: Point) => Math.abs(p[0]) > half - CLEARANCE || Math.abs(p[1]) > half - CLEARANCE;
  // Samples of the way between cells, cached on a half-metre lattice for every search of the pass: neighbouring moves
  // and the searches from neighbouring yards share most of them, and only roads, which they ignore, are added meanwhile.
  const blockedAt = new Map<number, boolean>();
  const pointBlocked = (p: Point) => {
    const k = Math.round(p[0] * 2) * 100003 + Math.round(p[1] * 2);
    let v = blockedAt.get(k);
    if (v === undefined) {
      v = frameOut(p) || nearWall(p, WALL_MARGIN) || search(boxOf([p], CLEARANCE)).some(o => !o.road && reaches(o, p));
      blockedAt.set(k, v);
    }
    return v;
  };
  // The search tries every move from a cell in turn, so whether the last start lay in an obstacle is kept.
  let start: Point | undefined,
    startInside = false;
  const inObstacle = (p: Point) => {
    if (!start || p[0] !== start[0] || p[1] !== start[1]) {
      start = p;
      startInside = search(boxOf([p])).some(o => !o.road && probeOf(o.polygon).contains(p));
    }
    return startInside;
  };
  /** Most moves keep well off every obstacle: with no obstacle's edge within its clearance of the move's box and its
   * start outside, no sample between can lie in it or near its edge, and none is tested. */
  const surelyClear = (a: Point, b: Point) => {
    if (frameOut(a) || frameOut(b)) return false;
    const x0 = Math.min(a[0], b[0]),
      y0 = Math.min(a[1], b[1]),
      x1 = Math.max(a[0], b[0]),
      y1 = Math.max(a[1], b[1]);
    const nearAnyWallBox = wallKeepouts.some(
      w =>
        x1 >= w.box.minX - WALL_MARGIN &&
        x0 <= w.box.maxX + WALL_MARGIN &&
        y1 >= w.box.minY - WALL_MARGIN &&
        y0 <= w.box.maxY + WALL_MARGIN
    );
    return (
      !nearAnyWallBox &&
      search({ minX: x0 - CLEARANCE, minY: y0 - CLEARANCE, maxX: x1 + CLEARANCE, maxY: y1 + CLEARANCE }).every(o => {
        if (o.road) return true;
        const c = clearanceOf(o);
        return !probeOf(o.polygon).nearBox(x0 - c, y0 - c, x1 + c, y1 + c);
      }) &&
      !inObstacle(a)
    );
  };
  return {
    stateAt(p: Point): "free" | "blocked" | "road" {
      if (frameOut(p) || nearWall(p, WALL_MARGIN)) return "blocked";
      let onRoad = false;
      for (const o of search(boxOf([p], CLEARANCE)))
        if (o.road) onRoad ||= probeOf(o.polygon).contains(p);
        else if (reaches(o, p)) return "blocked";
      return onRoad ? "road" : "free";
    },
    /** Whether the way from a to b is free. A thin obstacle (a wall, a narrow creek) can lie between two cells, so it is
     * sampled every metre. */
    wayClear(a: Point, b: Point): boolean {
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      if (n === 1 || surelyClear(a, b)) return true;
      for (let t = 1; t < n; t++)
        if (pointBlocked([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n])) return false;
      return true;
    }
  };
}
