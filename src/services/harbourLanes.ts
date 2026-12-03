/**
 * Water lanes from quay to quay, stage H4 (docs/plan/fmg-harbour-model.md §6, G6).
 *
 * On maps generated with `options.harbourModel`:
 *
 * - a sea lane ends at its port's sea quay (the harbour read model's quay on the drawn shore), not
 *   at a point derived from the cell edge. A port opens sea lanes only when the leg from its quay to
 *   its haven water cell runs over drawn water (H4); otherwise the harbour stays, without lanes;
 * - where the drawn lane (centripetal Catmull-Rom, the SVG/WebGL curve) would cut drawn land, the
 *   offending reach is pinned to its straight chord by two collinear control points.
 *
 * The cell path search (costs, era limits) is unchanged; only the ends and the drawn curve change.
 */
import type { WorldContext } from "../context/worldContext";
import type { Burg } from "../types/models";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { DrawnLand } from "./drawnLand";
import { deriveHarbours } from "./harbourModel";

type Point = [number, number];
type World = Readonly<WorldContext>;
type LanePoint = [number, number, number];

/** Sampling step of the quay leg and the drawn lane. */
const LANE_SAMPLE_METERS = 25;
/** The quay stands on the drawn shore: the first metres of its leg may graze the coastline. */
const QUAY_SLACK_METERS = 30;
/** Fraction of a reach left curved at each end when it is pinned to its chord. */
const PIN_FRACTION = 0.15;
const PIN_PASSES = 3;

/** Why a sea port opens no lanes (counted in `HarbourLanes.rejected`). */
export type SeaLaneRejection = "no-sea-quay" | "no-haven" | "quay-leg-over-land";

export interface HarbourLanes {
  /** Sea quay of every port that may open sea lanes, by burg id. */
  quays: Map<number, Point>;
  /** The same quays by the port's cell: a lane's cell path names cells, and `cells.burg` holds one
   * town per cell even where two towns claim it. */
  cellQuays: Map<number, Point>;
  rejected: Partial<Record<SeaLaneRejection, number>>;
  land: DrawnLand;
  metersPerMapUnit: number;
  world: World;
}

/** True when the segment a→b stays off drawn land, ignoring `slack` map units at each listed end. */
function segmentOverWater(
  land: DrawnLand,
  a: Point,
  b: Point,
  step: number,
  slackFrom: readonly Point[],
  slack: number
): boolean {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(length / step));
  for (let k = 0; k <= n; k++) {
    const x = a[0] + ((b[0] - a[0]) * k) / n,
      y = a[1] + ((b[1] - a[1]) * k) / n;
    if (slackFrom.some(p => Math.hypot(x - p[0], y - p[1]) <= slack)) continue;
    if (land.onLand(x, y)) return false;
  }
  return true;
}

/**
 * The sea quays lanes may end at. Ports whose harbour has no valid sea quay, or whose quay leg to
 * the haven cell crosses drawn land, are left out (they keep their harbour, without sea lanes).
 */
export function prepareHarbourLanes(world: World, unit: string): HarbourLanes {
  const { pack } = world;
  const metres = mapUnitMeters(world.distanceScale, unit);
  const shapes = new Map();
  const land = new DrawnLand(world, metres, shapes);
  const quays = new Map<number, Point>();
  const cellQuays = new Map<number, Point>();
  const rejected: HarbourLanes["rejected"] = {};
  const reject = (reason: SeaLaneRejection) => {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
  };
  const step = LANE_SAMPLE_METERS / metres;
  for (const harbour of deriveHarbours(world, unit, { shapes })) {
    if (harbour.kind !== "sea" && harbour.kind !== "estuary") continue;
    const front = harbour.frontages.find(f => f.kind === "sea");
    if (front?.status !== "valid" || !front.quay) {
      reject("no-sea-quay");
      continue;
    }
    const haven = pack.cells.haven?.[harbour.cell];
    if (!haven) {
      reject("no-haven");
      continue;
    }
    const target = pack.cells.p[haven] as Point;
    if (!segmentOverWater(land, front.quay, target, step, [front.quay], QUAY_SLACK_METERS / metres)) {
      reject("quay-leg-over-land");
      continue;
    }
    quays.set(harbour.burg, front.quay);
    if (!cellQuays.has(harbour.cell)) cellQuays.set(harbour.cell, front.quay);
  }
  return { quays, cellQuays, rejected, land, metersPerMapUnit: metres, world };
}

/** The point a sea lane ends at for `burg`: its sea quay, when it may open lanes. */
export function seaLaneQuay(lanes: HarbourLanes, burg: Readonly<Burg> | undefined): Point | undefined {
  return burg?.i ? lanes.quays.get(burg.i) : undefined;
}

/** Cubic Bézier control points of the centripetal Catmull-Rom reach points[i]→points[i+1]
 * (end points repeated), as `sampleCatmullRomPolyline` and d3's curveCatmullRom.alpha(0.5). */
function reachControls(points: readonly LanePoint[], i: number): [Point, Point, Point, Point] {
  const at = (k: number) => points[Math.max(0, Math.min(points.length - 1, k))];
  const p0 = at(i - 1),
    p1 = at(i),
    p2 = at(i + 1),
    p3 = at(i + 2);
  const d = (a: LanePoint, b: LanePoint) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]));
  const d01 = d(p0, p1),
    d12 = d(p1, p2),
    d23 = d(p2, p3);
  let c1: Point = [p1[0], p1[1]],
    c2: Point = [p2[0], p2[1]];
  if (d12 > 1e-4) {
    c1 =
      d01 > 1e-4
        ? [p1[0] + ((p2[0] - p0[0]) * d12) / (3 * (d01 + d12)), p1[1] + ((p2[1] - p0[1]) * d12) / (3 * (d01 + d12))]
        : [p1[0] + (p2[0] - p1[0]) / 3, p1[1] + (p2[1] - p1[1]) / 3];
    c2 =
      d23 > 1e-4
        ? [p2[0] - ((p3[0] - p1[0]) * d12) / (3 * (d12 + d23)), p2[1] - ((p3[1] - p1[1]) * d12) / (3 * (d12 + d23))]
        : [p2[0] - (p2[0] - p1[0]) / 3, p2[1] - (p2[1] - p1[1]) / 3];
  }
  return [[p1[0], p1[1]], c1, c2, [p2[0], p2[1]]];
}

function bezier([a, b, c, d]: [Point, Point, Point, Point], t: number): Point {
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]
  ];
}

function reachOverWater(
  lanes: HarbourLanes,
  points: readonly LanePoint[],
  i: number,
  quays: readonly Point[],
  step: number
): boolean {
  const controls = reachControls(points, i);
  const chord = Math.hypot(controls[3][0] - controls[0][0], controls[3][1] - controls[0][1]);
  const n = Math.max(2, Math.ceil((chord * 1.5) / step));
  const slack = QUAY_SLACK_METERS / lanes.metersPerMapUnit;
  for (let k = 0; k <= n; k++) {
    const [x, y] = bezier(controls, k / n);
    if (quays.some(q => Math.hypot(x - q[0], y - q[1]) <= slack)) continue;
    if (lanes.land.onLand(x, y)) return false;
  }
  return true;
}

export interface PinnedLane {
  points: LanePoint[];
  /** Quay legs shortened past a haven point the lane would fold back at. */
  shortcuts: number;
  /** Haven points pulled toward their neighbours' chord to ease a fold-back. */
  pulls: number;
  /** Reaches (or covered cell centres) routed through shared cell edges because they cross land. */
  detours: number;
  /** Reaches pinned to their chord. */
  pinned: number;
  /** Reaches whose drawn curve still crosses land after all of the above. */
  overLand: number;
}

const FOLD_BACK_DEGREES = 90;
/** Fractions of the way from a folding haven point to its neighbours' midpoint, tried in order. */
const PULL_STEPS = [0.9, 0.75, 0.6, 0.45, 0.3, 0.15];
/** Where a lane may cross a shared cell edge, midpoint first. */
const EDGE_FRACTIONS = [0.5, 0.35, 0.65, 0.2, 0.8];

function turnDegrees(a: readonly number[], b: readonly number[], c: readonly number[]): number {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    vx = c[0] - b[0],
    vy = c[1] - b[1];
  const lu = Math.hypot(ux, uy),
    lv = Math.hypot(vx, vy);
  if (!lu || !lv) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * 180) / Math.PI;
}

/** Points along the Voronoi edge two cells share (midpoint first), or none when not neighbours. */
function sharedEdgePoints(world: World, a: number, b: number): Point[] {
  const { cells, vertices } = world.pack;
  const shared = (cells.v[a] ?? []).filter(v => vertices.c[v]?.includes(b));
  if (shared.length !== 2) return [];
  const [p, q] = shared.map(v => vertices.p[v]);
  if (!p || !q) return [];
  return EDGE_FRACTIONS.map(t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] as Point);
}

/**
 * The shortest one- or two-point detour from a to b over water, through points on the edge their
 * cells share (tried first) or vertices of either cell off the drawn land. Null when none exists.
 */
function waterDetour(
  lanes: HarbourLanes,
  a: LanePoint,
  b: LanePoint,
  chordOverWater: (p: readonly number[], q: readonly number[]) => boolean
): Point[] | null {
  const shared = sharedEdgePoints(lanes.world, a[2], b[2]);
  const mid = shared.find(m => chordOverWater(a, m) && chordOverWater(m, b));
  if (mid) return [mid];
  const { cells, vertices } = lanes.world.pack;
  const candidates = [
    ...shared,
    ...[...new Set([...(cells.v[a[2]] ?? []), ...(cells.v[b[2]] ?? [])])].map(v => vertices.p[v] as Point)
  ].filter(p => p && !lanes.land.onLand(p[0], p[1]));
  const length = (path: readonly (readonly number[])[]) =>
    path.slice(1).reduce((sum, p, k) => sum + Math.hypot(p[0] - path[k][0], p[1] - path[k][1]), 0);
  let best: Point[] | null = null,
    bestLength = Infinity;
  const fromA = candidates.filter(c => chordOverWater(a, c));
  const toB = new Set(candidates.filter(c => chordOverWater(c, b)));
  for (const c of fromA)
    if (toB.has(c) && length([a, c, b]) < bestLength) [best, bestLength] = [[c], length([a, c, b])];
  if (best) return best;
  for (const c1 of fromA)
    for (const c2 of toB) {
      if (c1 === c2) continue;
      const total = length([a, c1, c2, b]);
      if (total < bestLength && chordOverWater(c1, c2)) [best, bestLength] = [[c1, c2], total];
    }
  return best;
}

/**
 * Keep a sea lane, as drawn, off the drawn land (§6.1, H4):
 *
 * 1. a quay leg that would fold back (turn by more than 90°) at the haven point goes straight to the
 *    next point when that leg is over water and the haven point is no junction of another lane;
 *    Otherwise that point is pulled toward the chord of its neighbours as far as the legs allow;
 * 2. a water-cell centre under the drawn land is replaced by points on the edges the cell shares
 *    with its neighbours on the lane;
 * 3. a reach whose straight chord between two water-cell centres crosses land (a fractal headland
 *    reaching into the cell) is routed through a point on the edge the two cells share, or failing
 *    that through one or two water-side vertices of the two cells (waterDetour);
 * 4. every reach whose curve still touches land gets two collinear control points at PIN_FRACTION
 *    from its ends, which makes the curve follow its chord. Repeated, because a pin changes the
 *    tangents of the neighbouring reaches.
 *
 * `junctions` are cells other lanes meet this one at: their points are never dropped.
 */
export function keepLaneOffLand(
  lanes: HarbourLanes,
  input: readonly LanePoint[],
  junctions: ReadonlySet<number> = new Set()
): PinnedLane {
  let points = input.map(p => [...p] as LanePoint);
  const quays = [...lanes.quays.values()].filter(q =>
    points.some(p => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9)
  );
  const isQuay = (p: readonly number[]) =>
    quays.some(q => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9);
  const step = LANE_SAMPLE_METERS / lanes.metersPerMapUnit;
  const slack = QUAY_SLACK_METERS / lanes.metersPerMapUnit;
  const chordOverWater = (a: readonly number[], b: readonly number[]) =>
    segmentOverWater(lanes.land, [a[0], a[1]], [b[0], b[1]], step, quays, slack);

  // 1. Quay legs that fold back at the haven point.
  let shortcuts = 0,
    pulls = 0;
  for (const reversed of [false, true]) {
    if (reversed) points.reverse();
    while (
      points.length >= 3 &&
      isQuay(points[0]) &&
      !junctions.has(points[1][2]) &&
      !isQuay(points[1]) &&
      turnDegrees(points[0], points[1], points[2]) > FOLD_BACK_DEGREES &&
      chordOverWater(points[0], points[2])
    ) {
      points.splice(1, 1);
      shortcuts++;
    }
    // Still folding back (the next leg crosses land, e.g. two neighbour ports sharing one haven):
    // pull the haven point toward the chord of its neighbours, as far as the legs stay over water.
    if (
      points.length >= 3 &&
      isQuay(points[0]) &&
      !junctions.has(points[1][2]) &&
      !isQuay(points[1]) &&
      turnDegrees(points[0], points[1], points[2]) > FOLD_BACK_DEGREES
    ) {
      const [a, p, c] = points;
      const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      for (const t of PULL_STEPS) {
        const q: LanePoint = [p[0] + (mid[0] - p[0]) * t, p[1] + (mid[1] - p[1]) * t, p[2]];
        if (lanes.land.onLand(q[0], q[1]) || !chordOverWater(a, q) || !chordOverWater(q, c)) continue;
        points[1] = q;
        pulls++;
        break;
      }
    }
    if (reversed) points.reverse();
  }

  // 2. Water-cell centres under the drawn land (a fractal coast covering the cell's site): pass
  // through the edges the cell shares with its neighbours on the lane instead.
  let detours = 0;
  for (let i = points.length - 2; i >= 1; i--) {
    const [prev, cur, next] = [points[i - 1], points[i], points[i + 1]];
    if (isQuay(cur) || junctions.has(cur[2]) || !lanes.land.onLand(cur[0], cur[1])) continue;
    const into = sharedEdgePoints(lanes.world, prev[2], cur[2]).filter(m => chordOverWater(prev, m)),
      out = sharedEdgePoints(lanes.world, cur[2], next[2]).filter(m => chordOverWater(m, next));
    const pair = into.flatMap(m1 => out.map(m2 => [m1, m2])).find(([m1, m2]) => chordOverWater(m1, m2));
    if (!pair) continue;
    points.splice(i, 1, ...pair.map(m => [m[0], m[1], cur[2]] as LanePoint));
    detours++;
  }

  // 3. Chords across land: through the shared cell edge.
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i],
      b = points[i + 1];
    if (a[2] === b[2] || chordOverWater(a, b)) continue;
    const via = waterDetour(lanes, a, b, chordOverWater);
    if (!via) continue;
    points.splice(i + 1, 0, ...via.map(p => [p[0], p[1], a[2]] as LanePoint));
    detours++;
  }

  // 4. Curves across land: pin the reach to its chord.
  const pinnedReaches = new Set<string>();
  let pinned = 0;
  for (let pass = 0; pass < PIN_PASSES; pass++) {
    const bad: number[] = [];
    for (let i = 0; i < points.length - 1; i++) if (!reachOverWater(lanes, points, i, quays, step)) bad.push(i);
    if (!bad.length) break;
    let changed = false;
    for (const i of bad.reverse()) {
      const a = points[i],
        b = points[i + 1];
      const key = `${a[0]},${a[1]}>${b[0]},${b[1]}`;
      // A reach already pinned (or a pin's own short end) cannot be straightened further.
      if (pinnedReaches.has(key)) continue;
      const lerp = (t: number, cell: number): LanePoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, cell];
      const q1 = lerp(PIN_FRACTION, a[2]),
        q2 = lerp(1 - PIN_FRACTION, b[2]);
      for (const [p, q] of [
        [a, q1],
        [q1, q2],
        [q2, b]
      ])
        pinnedReaches.add(`${p[0]},${p[1]}>${q[0]},${q[1]}`);
      points = [...points.slice(0, i + 1), q1, q2, ...points.slice(i + 1)];
      pinned++;
      changed = true;
    }
    if (!changed) break;
  }
  let overLand = 0;
  for (let i = 0; i < points.length - 1; i++) if (!reachOverWater(lanes, points, i, quays, step)) overLand++;
  return { points, shortcuts, pulls, detours, pinned, overLand };
}
