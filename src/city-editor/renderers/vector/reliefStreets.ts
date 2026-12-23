import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { gradeRoads, type RoadStairs } from "@/city-editor/generators/roadGrading";
import type { Point } from "@/city-editor/types/primitives";
import type { RoadRibbon } from "@/utils/roadSurface";
import { ROAD_WALL_MAX_METERS, roadEdgeFaces } from "./reliefRoads";
import type { ReliefPrism } from "./reliefYards";
import { planSquareSteps, type SquareNotch } from "./squareSteps";

/**
 * Streets on natural relief (docs/plan/ce-meshless-natural-relief.md §5.2). A town street is the ground smoothed:
 * one level per junction, a profile along each street that follows the smoothed ground between its junctions, and a
 * fall across it up to MAX_CROSS_FALL. Where the ground across a street falls further, the uphill side is cut into
 * (to a metre) or carries a raised footway (§5.2.2). Highways and castle approaches outside the town keep a graded
 * profile, level across, sunk into the ground (§5.2.6).
 */
export interface VectorStreetSurface {
  /** The carriageway (what the road meshes ride on): street, junction or highway; null off every road. */
  roadAt(point: Point): number | null;
  /** The drawn surface with its kind, a raised footway included. */
  surfaceAt(point: Point): StreetHit | null;
  /** The street's edge before a door at `point` (the footway where there is one); null with no street near. */
  entranceLevel(point: Point): number | null;
  /** A square's level ground (§5.3): its plane, or null outside every square (and `slack` metres beyond its edge). */
  squareAt(point: Point, slack?: number): number | null;
  /** A junction's level, within `slack` metres of its disc. */
  junctionAt(point: Point, slack: number): number | null;
  /** The finished ground: cut under the roads, eased to a town street's edge beside it (§7.1). */
  finishGround(point: Point, ground: number): number;
  /** Raised footways, as level-topped stone prisms on the carriageway. */
  footways: ReliefPrism[];
  stairs: RoadStairs[];
  /** Flights of steps between each square and the streets below or above its edge (§5.3). */
  squareSteps: ReliefPrism[];
  /** Where a flight is let into a square's edge: the square's own surface is not drawn there. */
  squareNotches: Point[][];
  /** Stone faces where a road's edge parts from the ground (§5.2.7), by kind, as [x, y, z] plan-metre triples. */
  faces(
    groundAt: (point: Point) => number,
    covered: (point: Point) => boolean
  ): { kind: string; triangles: number[] }[];
}

export interface StreetHit {
  z: number;
  kind: "street" | "junction" | "footway" | "highway" | "square";
}

/** How far a junction's level reaches past its disc into a neighbouring one (§5.2.1). */
const JUNCTION_BLEND_METERS = 2;
/** Steepest fall across a town street (§5.2.2). */
export const MAX_CROSS_FALL = 0.08;
/** Up to this much ground left above a street's uphill edge, the street is cut into the slope; past it, a footway. */
const CUT_MAX_METERS = 1;
/** Below this difference a street's edge meets the ground without a face; the ground is eased to it. */
const EASE_MAX_METERS = 0.5;
const EASE_RUN_METERS = 1.5;
const SAMPLE_METERS = 4;
const PROFILE_SMOOTH_METERS = 10;
const TILT_SMOOTH_METERS = 8;
const PIN_TAPER_METERS = 20;
const TILT_TAPER_METERS = 6;
const FOOTWAY_MIN_RUN_METERS = 8;
const LANE_STAIR_GRADE = 0.15;
/** Beyond this distance from every building, a road is a highway in the open country. */
const TOWN_REACH_METERS = 40;
const BIN = 16;
const FOOTWAY_COLOR = "#c2b59c";

interface Run {
  ribbon: RoadRibbon;
  points: Point[];
  s: number[];
  normals: Point[];
  half: number;
  profile: number[];
  tilt: number[];
  /** Per sample: 0, or the side (+1 left, −1 right) carrying a raised footway. */
  footway: number[];
  footwayTop: number[];
  footwayWidth: number;
  /** Along-run intervals covered by junction discs. */
  covered: [number, number][];
}

interface Junction {
  center: Point;
  radius: number;
  z: number;
  fixed: boolean;
}

/** One plane through touching junctions' levels, its fall held to MAX_CROSS_FALL; a fixed level (a bridge) rules. */
function groupPlane(group: Junction[]): { x: number; y: number; z: number; gx: number; gy: number } {
  const fixed = group.find(j => j.fixed);
  if (fixed) return { x: fixed.center[0], y: fixed.center[1], z: fixed.z, gx: 0, gy: 0 };
  const x = group.reduce((sum, j) => sum + j.center[0], 0) / group.length,
    y = group.reduce((sum, j) => sum + j.center[1], 0) / group.length,
    z = group.reduce((sum, j) => sum + j.z, 0) / group.length;
  let sxx = 0,
    sxy = 0,
    syy = 0,
    sxz = 0,
    syz = 0;
  for (const j of group) {
    const dx = j.center[0] - x,
      dy = j.center[1] - y,
      dz = j.z - z;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
    sxz += dx * dz;
    syz += dy * dz;
  }
  const det = sxx * syy - sxy * sxy;
  let gx = 0,
    gy = 0;
  if (det > 1e-3 * Math.max(1, (sxx + syy) ** 2)) {
    gx = (syy * sxz - sxy * syz) / det;
    gy = (sxx * syz - sxy * sxz) / det;
  } else if (sxx + syy > 1e-6) {
    // Collinear centres: the fall along their line only.
    const angle = Math.atan2(2 * sxy, sxx - syy) / 2,
      ux = Math.cos(angle),
      uy = Math.sin(angle),
      spread = sxx * ux * ux + 2 * sxy * ux * uy + syy * uy * uy,
      slope = spread > 1e-6 ? (sxz * ux + syz * uy) / spread : 0;
    gx = slope * ux;
    gy = slope * uy;
  }
  const fall = Math.hypot(gx, gy);
  if (fall > MAX_CROSS_FALL) {
    gx *= MAX_CROSS_FALL / fall;
    gy *= MAX_CROSS_FALL / fall;
  }
  return { x, y, z, gx, gy };
}

const binKey = (x: number, y: number) => `${x},${y}`;

class Bins<T> {
  private readonly map = new Map<string, T[]>();
  add(item: T, minX: number, minY: number, maxX: number, maxY: number) {
    for (let x = Math.floor(minX / BIN); x <= Math.floor(maxX / BIN); x++)
      for (let y = Math.floor(minY / BIN); y <= Math.floor(maxY / BIN); y++) {
        const key = binKey(x, y),
          list = this.map.get(key);
        if (list) list.push(item);
        else this.map.set(key, [item]);
      }
  }
  at(p: Point): readonly T[] {
    return this.map.get(binKey(Math.floor(p[0] / BIN), Math.floor(p[1] / BIN))) ?? [];
  }
}

function resample(line: readonly (readonly [number, number])[]): Point[] {
  const out: Point[] = [[line[0][0], line[0][1]]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_METERS));
    for (let k = 1; k <= steps; k++) out.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
  }
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-6);
}

/** Moving average over ±`reach` metres of arc length. */
function smoothAlong(values: number[], s: number[], reach: number): number[] {
  return values.map((_, i) => {
    let sum = 0,
      weight = 0;
    for (let j = i; j >= 0 && s[i] - s[j] <= reach; j--) {
      sum += values[j];
      weight++;
    }
    for (let j = i + 1; j < values.length && s[j] - s[i] <= reach; j++) {
      sum += values[j];
      weight++;
    }
    return sum / weight;
  });
}

function project(p: Point, a: Point, b: Point): { t: number; dist: number; offset: number } {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    lengthSq = dx * dx + dy * dy || 1,
    t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq)),
    // Signed distance, positive on the left of a→b.
    offset = (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / Math.sqrt(lengthSq);
  return { t, dist: Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t), offset };
}

function segmentCross(a: Point, b: Point, c: Point, d: Point): Point | null {
  const r: Point = [b[0] - a[0], b[1] - a[1]],
    q: Point = [d[0] - c[0], d[1] - c[1]],
    den = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den,
    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
}

export function vectorStreetSurface(
  ribbons: readonly RoadRibbon[],
  groundAt: (point: Point) => number,
  options: {
    /** Building footprints' centres: roads within TOWN_REACH_METERS of one are town streets. */
    townPoints: readonly Point[];
    bridgeHeads?: readonly { point: Point; level: number; widthMeters: number }[];
    /** Town gates' floors (§5.4): the road through a gate meets its level floor. */
    gates?: readonly { point: Point; level: number; widthMeters: number }[];
    /** Market places and other squares: each one plane, no steeper than MAX_CROSS_FALL (§5.3). */
    squares?: readonly Point[][];
    /** What stands on the squares and streets (stalls, buildings, plinths): no flight of steps is put there. */
    squareObstacles?: readonly Point[][];
    /** The level of a road that holds its own height, null elsewhere (natural fort terrain §6.3): it is graded no more. */
    heldLevel?: (point: Point) => number | null;
  }
): VectorStreetSurface {
  const held = options.heldLevel ?? (() => null);
  const town = new Bins<Point>();
  for (const p of options.townPoints)
    town.add(p, p[0] - TOWN_REACH_METERS, p[1] - TOWN_REACH_METERS, p[0] + TOWN_REACH_METERS, p[1] + TOWN_REACH_METERS);
  const inTown = (p: Point) => town.at(p).some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) <= TOWN_REACH_METERS);

  // Split every ribbon into town runs and highway runs where it leaves the town.
  const runs: Run[] = [],
    highways: RoadRibbon[] = [],
    boundaries: Point[] = [];
  for (const ribbon of ribbons) {
    if (ribbon.centerline.length < 2) continue;
    const points = resample(ribbon.centerline),
      stretch = (p: Point) => (held(p) !== null ? "held" : inTown(p) ? "town" : "highway");
    let start = 0;
    for (let i = 1; i <= points.length; i++) {
      if (i < points.length && stretch(points[i]) === stretch(points[start])) continue;
      const part = points.slice(start, Math.min(points.length, i + 1));
      if (part.length >= 2 && stretch(points[start]) !== "held") {
        if (inTown(points[start])) runs.push(newRun(ribbon, part));
        else highways.push({ ...ribbon, centerline: part });
        if (i < points.length) boundaries.push(points[i]);
      }
      start = i;
    }
  }

  // Junctions: a run's end inside another run, two ends together, two runs crossing, and the bridges' heads.
  const candidates: Junction[] = [];
  const segments = new Bins<{ run: Run; k: number }>();
  for (const run of runs)
    for (let k = 0; k < run.points.length - 1; k++) {
      const a = run.points[k],
        b = run.points[k + 1],
        r = run.half + 1;
      segments.add(
        { run, k },
        Math.min(a[0], b[0]) - r,
        Math.min(a[1], b[1]) - r,
        Math.max(a[0], b[0]) + r,
        Math.max(a[1], b[1]) + r
      );
    }
  for (const run of runs)
    for (const end of [run.points[0], run.points[run.points.length - 1]]) {
      let best: { center: Point; radius: number; dist: number } | null = null;
      for (const { run: host, k } of segments.at(end)) {
        if (host === run) continue;
        const a = host.points[k],
          b = host.points[k + 1],
          hit = project(end, a, b);
        if (hit.dist > host.half + 1 || (best && hit.dist >= best.dist)) continue;
        best = {
          center: [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t],
          radius: Math.max(host.half, run.half) + 0.5,
          dist: hit.dist
        };
      }
      if (best) candidates.push({ center: best.center, radius: best.radius, z: 0, fixed: false });
    }
  const ends = new Bins<{ run: Run; point: Point }>();
  for (const run of runs)
    for (const point of [run.points[0], run.points[run.points.length - 1]])
      ends.add({ run, point }, point[0] - 2, point[1] - 2, point[0] + 2, point[1] + 2);
  for (const run of runs)
    for (const point of [run.points[0], run.points[run.points.length - 1]])
      for (const other of ends.at(point))
        if (other.run !== run && Math.hypot(other.point[0] - point[0], other.point[1] - point[1]) <= 1.5)
          candidates.push({
            center: [(point[0] + other.point[0]) / 2, (point[1] + other.point[1]) / 2],
            radius: Math.max(run.half, other.run.half) + 0.5,
            z: 0,
            fixed: false
          });
  const order = new Map(runs.map((run, i) => [run, i]));
  for (const run of runs)
    for (let k = 0; k < run.points.length - 1; k++)
      for (const { run: other, k: j } of segments.at(run.points[k])) {
        if (other === run || order.get(other)! < order.get(run)!) continue;
        const cross = segmentCross(run.points[k], run.points[k + 1], other.points[j], other.points[j + 1]);
        if (cross) candidates.push({ center: cross, radius: Math.max(run.half, other.half) + 0.5, z: 0, fixed: false });
      }
  for (const head of options.bridgeHeads ?? [])
    candidates.push({ center: head.point, radius: head.widthMeters / 2 + 0.5, z: head.level, fixed: true });
  // A street ending on a road that holds its height meets it there.
  for (const run of runs)
    for (const point of [run.points[0], run.points[run.points.length - 1]]) {
      const level = held(point);
      if (level !== null) candidates.push({ center: point, radius: run.half + 0.5, z: level, fixed: true });
    }
  for (const gate of options.gates ?? [])
    candidates.push({ center: gate.point, radius: gate.widthMeters / 2 + 0.5, z: gate.level, fixed: true });

  // Overlapping candidates are one junction.
  const parent = candidates.map((_, i) => i),
    find = (i: number): number => {
      if (parent[i] !== i) parent[i] = find(parent[i]);
      return parent[i];
    };
  for (let i = 0; i < candidates.length; i++)
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i],
        b = candidates[j];
      if (Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]) < (a.radius + b.radius) * 0.7)
        parent[find(i)] = find(j);
    }
  const groups = new Map<number, Junction[]>();
  candidates.forEach((c, i) => {
    const list = groups.get(find(i));
    if (list) list.push(c);
    else groups.set(find(i), [c]);
  });
  const junctions: Junction[] = [...groups.values()].map(group => {
    const fixed = group.find(c => c.fixed),
      center: Point = fixed
        ? fixed.center
        : [
            group.reduce((sum, c) => sum + c.center[0], 0) / group.length,
            group.reduce((sum, c) => sum + c.center[1], 0) / group.length
          ],
      radius = Math.max(
        ...group.map(c => c.radius + Math.hypot(c.center[0] - center[0], c.center[1] - center[1]) * 0.5)
      );
    if (fixed) return { center, radius, z: fixed.z, fixed: true };
    let sum = groundAt(center);
    for (let a = 0; a < 8; a++) {
      const angle = (a * Math.PI) / 4;
      sum += groundAt([center[0] + Math.cos(angle) * radius * 0.7, center[1] + Math.sin(angle) * radius * 0.7]);
    }
    return { center, radius, z: sum / 9, fixed: false };
  });
  // Each square is one plane fitted to its ground, its fall held to MAX_CROSS_FALL; the rest is cut into the uphill
  // side and carried on a retaining wall downhill (§5.3).
  const squares = (options.squares ?? [])
    .filter(ring => ring.length >= 3)
    .map(ring => {
      const xs = ring.map(p => p[0]),
        ys = ring.map(p => p[1]),
        samples: [number, number, number][] = [];
      for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 4)
        for (let y = Math.min(...ys) + 1; y < Math.max(...ys); y += 4)
          if (pointInPolygon([x, y], ring)) samples.push([x, y, groundAt([x, y])]);
      if (!samples.length) samples.push(...ring.map(p => [p[0], p[1], groundAt(p)] as [number, number, number]));
      const group: Junction[] = samples.map(([x, y, z]) => ({ center: [x, y], radius: 0, z, fixed: false })),
        plane = groupPlane(group);
      // The least-squares plane, its fall clamped, through the samples' mean.
      const level = (p: Point) => plane.z + plane.gx * (p[0] - plane.x) + plane.gy * (p[1] - plane.y);
      return {
        ring,
        level,
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const
      };
    });
  /** Flights let into the squares' edges, settled once the streets are (§5.3). */
  let notches: SquareNotch[] = [];
  const notchAt = (p: Point) => notches.find(n => n.inside(p));
  const squareAt = (p: Point, slack = 0) => {
    for (const [index, square] of squares.entries())
      if (
        !notches.some(n => n.square === index && n.inside(p)) &&
        p[0] >= square.box[0] - slack &&
        p[0] <= square.box[2] + slack &&
        p[1] >= square.box[1] - slack &&
        p[1] <= square.box[3] + slack &&
        (pointInPolygon(p, square.ring) ||
          (slack > 0 && nearestOnPolyline(p, [...square.ring, square.ring[0]]).dist <= slack))
      )
        return square.level(p);
    return null;
  };

  const discs = new Bins<Junction>();
  for (const j of junctions) {
    // Indexed past the disc, over its blend and the slack callers ask for.
    const r = j.radius + 3;
    discs.add(j, j.center[0] - r, j.center[1] - r, j.center[0] + r, j.center[1] + r);
  }
  /**
   * The junctions' ground (§5.2.1): within one disc, its level; where discs overlap, a blend weighted by how deep the
   * point lies in each, so touching junctions meet without a step and no level is carried far beyond its own disc. A
   * bridge's head keeps its deck's level. Outside every disc, `fallback`'s level.
   */
  const junctionLevel = (p: Point, fallback: Junction) => {
    let sum = 0,
      weight = 0;
    for (const j of discs.at(p)) {
      const d = Math.hypot(p[0] - j.center[0], p[1] - j.center[1]);
      // Each level reaches a little past its disc, so discs that touch or nearly touch blend across their seam.
      const reach = j.radius + JUNCTION_BLEND_METERS;
      if (d >= reach) continue;
      const w = (1 - d / reach) ** 2 * (j.fixed ? 100 : 1);
      sum += w * j.z;
      weight += w;
    }
    return weight > 1e-9 ? sum / weight : fallback.z;
  };
  const boundarySet = new Set(boundaries.map(p => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`));

  for (const run of runs) solveRun(run);

  function newRun(ribbon: RoadRibbon, points: Point[]): Run {
    const s = [0];
    for (let i = 1; i < points.length; i++)
      s.push(s[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const normals = points.map((_, i) => {
      const a = points[Math.max(0, i - 1)],
        b = points[Math.min(points.length - 1, i + 1)],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length] as Point;
    });
    const half = ribbon.widthMeters / 2;
    return {
      ribbon,
      points,
      s,
      normals,
      half,
      profile: [],
      tilt: [],
      footway: [],
      footwayTop: [],
      footwayWidth: Math.max(1.5, Math.min(2, half * 0.5)),
      covered: []
    };
  }

  function solveRun(run: Run) {
    const { points, s, normals, half } = run,
      n = points.length,
      length = s[n - 1];
    const left = points.map((p, i) => groundAt([p[0] + normals[i][0] * half, p[1] + normals[i][1] * half])),
      right = points.map((p, i) => groundAt([p[0] - normals[i][0] * half, p[1] - normals[i][1] * half])),
      centre = points.map(p => groundAt(p)),
      raw = points.map((_, i) => (left[i] - right[i]) / (2 * half));
    // Past the fall a street can take, its downhill edge stays on the ground and the uphill side is cut (§5.2.2).
    const base = smoothAlong(
        raw.map((r, i) =>
          Math.abs(r) <= MAX_CROSS_FALL
            ? (centre[i] + (left[i] + right[i]) / 2) / 2
            : (r > 0 ? right[i] : left[i]) + MAX_CROSS_FALL * half
        ),
        s,
        PROFILE_SMOOTH_METERS
      ),
      tilt = smoothAlong(raw, s, TILT_SMOOTH_METERS).map(t => Math.max(-MAX_CROSS_FALL, Math.min(MAX_CROSS_FALL, t)));
    // Pins: each junction's level across its disc, and the ground where the street leaves the town.
    const pointAt = (at: number): Point => {
      let k = 0;
      while (k < n - 2 && s[k + 1] < at) k++;
      const t = s[k + 1] > s[k] ? Math.max(0, Math.min(1, (at - s[k]) / (s[k + 1] - s[k]))) : 0;
      return [
        points[k][0] + (points[k + 1][0] - points[k][0]) * t,
        points[k][1] + (points[k + 1][1] - points[k][1]) * t
      ];
    };
    const pins: [number, number][] = [],
      near = new Set<Junction>();
    for (const p of points) for (const j of discs.at(p)) near.add(j);
    for (const j of near) {
      let nearest = -1,
        dist = Infinity;
      for (let i = 0; i < n - 1; i++) {
        const hit = project(j.center, points[i], points[i + 1]);
        if (hit.dist < dist) {
          dist = hit.dist;
          nearest = i + hit.t;
        }
      }
      if (dist > j.radius) continue;
      const k = Math.floor(nearest),
        at = k >= n - 1 ? s[n - 1] : s[k] + (s[k + 1] - s[k]) * (nearest - k),
        reach = Math.sqrt(Math.max(0, j.radius * j.radius - dist * dist)),
        from = Math.max(0, at - reach),
        to = Math.min(length, at + reach);
      run.covered.push([from, to]);
      pins.push([from, junctionLevel(pointAt(from), j)], [to, junctionLevel(pointAt(to), j)]);
    }
    // A street across or into a square meets its plane where it enters and leaves it.
    for (let i = 0; i < n; ) {
      if (squareAt(points[i]) === null) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < n && squareAt(points[j + 1]) !== null) j++;
      run.covered.push([s[i], s[j]]);
      pins.push([s[i], squareAt(points[i])!], [s[j], squareAt(points[j])!]);
      i = j + 1;
    }
    for (const end of [0, n - 1])
      if (boundarySet.has(`${Math.round(points[end][0] * 100)},${Math.round(points[end][1] * 100)}`))
        pins.push([s[end], centre[end]]);
    pins.sort((a, b) => a[0] - b[0]);
    const baseAt = (at: number) => {
      let k = 0;
      while (k < n - 2 && s[k + 1] < at) k++;
      const t = s[k + 1] > s[k] ? Math.max(0, Math.min(1, (at - s[k]) / (s[k + 1] - s[k]))) : 0;
      return base[k] + (base[k + 1] - base[k]) * t;
    };
    const offsets = pins.map(([at, z]) => [at, z - baseAt(at)] as const);
    const offsetAt = (at: number) => {
      if (!offsets.length) return 0;
      if (at <= offsets[0][0]) return offsets[0][1] * Math.max(0, 1 - (offsets[0][0] - at) / PIN_TAPER_METERS);
      const last = offsets[offsets.length - 1];
      if (at >= last[0]) return last[1] * Math.max(0, 1 - (at - last[0]) / PIN_TAPER_METERS);
      let k = 0;
      while (offsets[k + 1][0] < at) k++;
      const [a, da] = offsets[k],
        [b, db] = offsets[k + 1];
      return b > a ? da + ((db - da) * (at - a)) / (b - a) : (da + db) / 2;
    };
    const fromCovered = (at: number) =>
      run.covered.reduce((d, [a, b]) => Math.min(d, at < a ? a - at : at > b ? at - b : 0), Infinity);
    run.profile = s.map((at, i) => base[i] + offsetAt(at));
    // A junction's disc is level: the fall across a street fades out before it.
    run.tilt = tilt.map((t, i) => t * Math.min(1, fromCovered(s[i]) / TILT_TAPER_METERS));
    // Raised footways where the uphill side would be cut deeper than a metre (§5.2.2).
    const side = run.tilt.map((t, i) => (Math.abs(raw[i]) > 1e-6 ? Math.sign(raw[i]) : Math.sign(t) || 1)),
      excess = points.map((_, i) => {
        const up = side[i] > 0 ? left[i] : right[i];
        return up - (run.profile[i] + run.tilt[i] * side[i] * half);
      }),
      uphill = points.map((_, i) => (side[i] > 0 ? left[i] : right[i])),
      flagged = points.map((_, i) => half >= 2.5 && excess[i] > CUT_MAX_METERS && fromCovered(s[i]) > 3);
    run.footway = points.map(() => 0);
    for (let i = 0; i < n; ) {
      if (!flagged[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < n && flagged[j + 1] && side[j + 1] === side[i]) j++;
      if (s[j] - s[i] >= FOOTWAY_MIN_RUN_METERS) for (let k = i; k <= j; k++) run.footway[k] = side[i];
      i = j + 1;
    }
    const top = smoothAlong(uphill, s, 6);
    run.footwayTop = points.map((_, i) => {
      if (!run.footway[i]) return 0;
      const inner = run.profile[i] + run.tilt[i] * run.footway[i] * (half - run.footwayWidth);
      return Math.max(inner + 0.3, Math.min(inner + ROAD_WALL_MAX_METERS, top[i]));
    });
  }

  const gateLevel = (p: Point) => {
    for (const gate of options.gates ?? [])
      if (Math.hypot(p[0] - gate.point[0], p[1] - gate.point[1]) <= gate.widthMeters / 2 + 0.5) return gate.level;
    return null;
  };
  // Highways keep a graded profile, level across, held to the ground where they leave the town.
  const grading = highways.length
    ? gradeRoads(
        highways,
        // A highway through a gate is held to the gate's floor there (§5.4).
        p => gateLevel(p) ?? groundAt(p),
        () => null,
        p => gateLevel(p) !== null || boundarySet.has(`${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`)
      )
    : undefined;
  const highwayAt = (p: Point) => {
    const road = grading?.roadAt(p);
    if (road === null || road === undefined) return null;
    const ground = groundAt(p);
    return Math.min(ground + ROAD_WALL_MAX_METERS, Math.max(ground - ROAD_WALL_MAX_METERS, road));
  };

  const junctionAt = (p: Point, slack: number) => {
    let best: Junction | null = null,
      dist = Infinity;
    for (const j of discs.at(p)) {
      const d = Math.hypot(p[0] - j.center[0], p[1] - j.center[1]);
      if (d <= j.radius + slack && d - j.radius < dist) {
        best = j;
        dist = d - j.radius;
      }
    }
    return best ? junctionLevel(p, best) : null;
  };

  /** The nearest town run segment within `reach` of its edge, with where along and across it `p` lies. */
  const nearest = (p: Point, reach: number) => {
    let best: { run: Run; k: number; t: number; offset: number; score: number } | null = null;
    for (const { run, k } of segments.at(p)) {
      const hit = project(p, run.points[k], run.points[k + 1]),
        score = hit.dist - run.half;
      if (score > reach || (best && score >= best.score)) continue;
      best = { run, k, t: hit.t, offset: hit.offset, score };
    }
    return best;
  };
  const lerp = (values: number[], k: number, t: number) =>
    values[k] + (values[Math.min(values.length - 1, k + 1)] - values[k]) * t;
  /** Height across a town run at a signed offset; `footway` takes the raised footway where the offset reaches it. */
  const runHeight = (run: Run, k: number, t: number, offset: number, footway: boolean): StreetHit => {
    const side = t < 0.5 ? run.footway[k] : run.footway[Math.min(run.points.length - 1, k + 1)];
    if (footway && side && offset * side >= run.half - run.footwayWidth - 1e-6)
      return { z: lerp(run.footwayTop, k, t), kind: "footway" };
    return { z: lerp(run.profile, k, t) + lerp(run.tilt, k, t) * offset, kind: "street" };
  };

  const surface = (p: Point, footway: boolean): StreetHit | null => {
    const level = held(p);
    if (level !== null) return { z: level, kind: "highway" };
    const notch = notchAt(p);
    if (notch) return { z: notch.level(p), kind: "square" };
    const square = squareAt(p);
    if (square !== null) return { z: square, kind: "square" };
    const hit = nearest(p, 0.05);
    if (hit) {
      // A junction's disc sets the level where streets meet; it is no ground of its own past their edges.
      const junction = junctionAt(p, 0);
      if (junction !== null) return { z: junction, kind: "junction" };
      return runHeight(hit.run, hit.k, hit.t, hit.offset, footway);
    }
    const highway = highwayAt(p);
    return highway === null ? null : { z: highway, kind: "highway" };
  };

  // Stairs where a lane climbs faster than it can walk as a slope (§5.2.4).
  const stairs: RoadStairs[] = [];
  for (const run of runs) {
    if (run.ribbon.gradeClass !== "lane") continue;
    let from = -1;
    for (let i = 0; i < run.points.length; i++) {
      const steep =
        i < run.points.length - 1 &&
        Math.abs(run.profile[i + 1] - run.profile[i]) / Math.max(1e-6, run.s[i + 1] - run.s[i]) > LANE_STAIR_GRADE;
      if (steep && from < 0) from = i;
      if (!steep && from >= 0) {
        if (run.s[i] - run.s[from] >= 4)
          stairs.push({
            centerline: run.points.slice(from, i + 1),
            elevations: run.profile.slice(from, i + 1),
            widthMeters: run.ribbon.widthMeters
          });
        from = -1;
      }
    }
  }
  if (grading) stairs.push(...grading.stairs);

  const footways: ReliefPrism[] = [];
  runs.forEach((run, r) => {
    for (let i = 0; i < run.points.length; ) {
      const side = run.footway[i];
      if (!side) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < run.points.length && run.footway[j + 1] === side) j++;
      const inner: Point[] = [],
        outer: Point[] = [],
        tops: number[] = [],
        bottoms: number[] = [];
      for (let k = i; k <= j; k++) {
        const p = run.points[k],
          nrm = run.normals[k],
          a = (run.half - run.footwayWidth) * side,
          b = run.half * side;
        inner.push([p[0] + nrm[0] * a, p[1] + nrm[1] * a]);
        outer.push([p[0] + nrm[0] * b, p[1] + nrm[1] * b]);
        tops.push(run.footwayTop[k]);
        bottoms.push(run.profile[k] + run.tilt[k] * a - 0.3);
      }
      footways.push({
        id: `footway:${r}:${i}`,
        ring: [...inner, ...outer.reverse()],
        bottom: [...bottoms, ...[...bottoms].reverse()],
        top: [...tops, ...[...tops].reverse()],
        sideColor: "#a39a8a",
        capColor: FOOTWAY_COLOR
      });
      i = j + 1;
    }
  });

  const onRoad = (p: Point) => surface(p, false) !== null;
  const steps = planSquareSteps(
    squares,
    p => {
      const hit = surface(p, true);
      return hit && hit.kind !== "square" ? hit.z : null;
    },
    ringCover(options.squareObstacles ?? [])
  );
  notches = steps.notches;

  const noStreets =
    !options.heldLevel && runs.length === 0 && junctions.length === 0 && highways.length === 0 && squares.length === 0;

  return {
    roadAt: noStreets ? () => null : p => surface(p, false)?.z ?? null,
    surfaceAt: noStreets ? () => null : p => surface(p, true),
    junctionAt,
    squareAt: (p, slack) => squareAt(p, slack),
    entranceLevel: p => {
      const hit = nearest(p, 4);
      if (!hit) return surface(p, true)?.z ?? null;
      const offset = Math.max(-hit.run.half, Math.min(hit.run.half, hit.offset)),
        a = hit.run.points[hit.k],
        b = hit.run.points[hit.k + 1],
        along: Point = [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t],
        nrm = hit.run.normals[hit.k],
        edge: Point = [along[0] + nrm[0] * offset, along[1] + nrm[1] * offset],
        junction = junctionAt(edge, 0);
      return junction ?? runHeight(hit.run, hit.k, hit.t, offset, true).z;
    },
    finishGround: noStreets
      ? (_p, ground) => ground
      : (p, ground) => {
          const hit = surface(p, true);
          if (hit) return Math.min(ground, hit.z - 0.25);
          // Beside a town street or junction, the ground is eased to its edge where the two nearly meet (§7.1).
          const near = nearest(p, EASE_RUN_METERS);
          let edge: number | null = null,
            distance = Infinity;
          if (near) {
            const offset = Math.max(-near.run.half, Math.min(near.run.half, near.offset));
            edge = runHeight(near.run, near.k, near.t, offset, true).z;
            distance = near.score;
          }
          for (const j of discs.at(p)) {
            const d = Math.hypot(p[0] - j.center[0], p[1] - j.center[1]) - j.radius;
            if (d >= 0 && d < Math.min(distance, EASE_RUN_METERS)) {
              edge = junctionLevel(p, j);
              distance = d;
            }
          }
          if (edge === null || Math.abs(edge - ground) >= EASE_MAX_METERS) return ground;
          const weight = Math.max(0, 1 - distance / EASE_RUN_METERS);
          return ground + (edge - 0.05 - ground) * weight;
        },
    footways,
    stairs,
    squareSteps: steps.prisms,
    squareNotches: notches.map(n => n.ring),
    faces: (ground, covered) => {
      const out = new Map<string, number[]>(),
        push = (kind: string, p: Point, q: Point, zp: number, zq: number, gp: number, gq: number) => {
          const list = out.get(kind) ?? [];
          out.set(kind, list);
          // A fill side goes a little below the ground, so its foot never shows a gap.
          const fp = gp < zp ? gp - 0.3 : gp,
            fq = gq < zq ? gq - 0.3 : gq;
          list.push(p[0], zp, p[1], q[0], zq, q[1], q[0], fq, q[1], p[0], zp, p[1], q[0], fq, q[1], p[0], fp, p[1]);
        };
      const outside = (p: Point, nrm: Point, sign: number): Point => [
        p[0] + nrm[0] * sign * 0.3,
        p[1] + nrm[1] * sign * 0.3
      ];
      const parted = (p: Point, z: number) => !onRoad(p) && !covered(p) && Math.abs(ground(p) - z) >= EASE_MAX_METERS;
      for (const run of runs)
        for (let k = 0; k < run.points.length - 1; k++) {
          for (const side of [1, -1]) {
            const edge = (i: number): Point => [
                run.points[i][0] + run.normals[i][0] * run.half * side,
                run.points[i][1] + run.normals[i][1] * run.half * side
              ],
              p = edge(k),
              q = edge(k + 1),
              // Within a junction the edge stands at the junction's level.
              zp = surface(p, true)?.z ?? runHeight(run, k, 0, run.half * side, true).z,
              zq = surface(q, true)?.z ?? runHeight(run, k + 1, 0, run.half * side, true).z,
              op = outside(p, run.normals[k], side),
              oq = outside(q, run.normals[k + 1], side);
            if (!parted(op, zp) && !parted(oq, zq)) continue;
            const gp = ground(op),
              gq = ground(oq),
              footway = run.footway[k] === side;
            push(footway ? "footway" : gp > zp ? "cut" : "retaining", p, q, zp, zq, gp, gq);
          }
        }
      for (const square of squares) {
        const ring = square.ring,
          orientation =
            Math.sign(
              ring.reduce(
                (n, a, i) => n + a[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * a[1],
                0
              )
            ) || 1;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            b = ring[(i + 1) % ring.length],
            length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length < 1e-6) continue;
          // Outward: right of the edge on a counter-clockwise ring.
          const nx = ((b[1] - a[1]) / length) * orientation,
            ny = (-(b[0] - a[0]) / length) * orientation,
            steps = Math.max(1, Math.ceil(length / 4));
          for (let k = 0; k < steps; k++) {
            const p: Point = [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps],
              q: Point = [a[0] + ((b[0] - a[0]) * (k + 1)) / steps, a[1] + ((b[1] - a[1]) * (k + 1)) / steps],
              op: Point = [p[0] + nx * 0.3, p[1] + ny * 0.3],
              oq: Point = [q[0] + nx * 0.3, q[1] + ny * 0.3],
              zp = square.level(p),
              zq = square.level(q),
              // A street or junction beside the square meets it at a wall too: the square keeps its own plane.
              beside = (o: Point) => (squareAt(o) !== null ? null : (surface(o, true)?.z ?? ground(o))),
              bp = beside(op),
              bq = beside(oq);
            if (bp === null || bq === null || covered(op) || covered(oq)) continue;
            // A flight's mouth is open to the street.
            const inner: Point = [(p[0] + q[0]) / 2 - nx * 0.3, (p[1] + q[1]) / 2 - ny * 0.3];
            if (notches.some(n => n.inside(inner))) continue;
            if (Math.abs(bp - zp) < EASE_MAX_METERS && Math.abs(bq - zq) < EASE_MAX_METERS) continue;
            push("square", p, q, zp, zq, bp, bq);
          }
        }
      }
      // A notch's sides: the square's edge down to its steps.
      for (const notch of notches) {
        const square = squares[notch.square];
        for (const [mouth, head] of notch.sides) {
          const length = Math.hypot(head[0] - mouth[0], head[1] - mouth[1]),
            count = Math.max(1, Math.ceil(length / 0.3)),
            centre = notch.ring.reduce<Point>((c, v) => [c[0] + v[0] / 4, c[1] + v[1] / 4], [0, 0]),
            at = (k: number): Point => [
              mouth[0] + ((head[0] - mouth[0]) * k) / count,
              mouth[1] + ((head[1] - mouth[1]) * k) / count
            ],
            inward = (x: Point): Point => [x[0] + (centre[0] - x[0]) * 0.02, x[1] + (centre[1] - x[1]) * 0.02];
          for (let k = 0; k < count; k++) {
            const p = at(k),
              q = at(k + 1),
              step = notch.level(inward([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]));
            push("square", p, q, square.level(p), square.level(q), step, step);
          }
        }
      }
      const result = [...out].map(([kind, triangles]) => ({ kind, triangles }));
      if (highways.length)
        result.push({
          kind: "highway",
          triangles: roadEdgeFaces(
            highways,
            p => highwayAt(p) ?? ground(p),
            ground,
            p => onRoad(p) || covered(p)
          )
        });
      return result;
    }
  };
}

/** Whether `p` lies inside any of `rings`, with a coarse index for the many plinths and yard terraces of a town. */
export function ringCover(rings: readonly Point[][]): (p: Point) => boolean {
  const bins = new Bins<Point[]>();
  for (const ring of rings) {
    const xs = ring.map(p => p[0]),
      ys = ring.map(p => p[1]);
    bins.add(ring, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  }
  return p => bins.at(p).some(ring => pointInPolygon(p, ring));
}
