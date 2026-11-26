import type { RoadRibbon } from "../../../utils/roadSurface";
import { pointInPolygon } from "../../generators/geom";
import { gradeRoads, type RoadStairs } from "../../generators/roadGrading";
import type { Point } from "../../types/primitives";
import { ROAD_WALL_MAX_METERS, roadEdgeFaces } from "./reliefRoads";
import type { ReliefPrism } from "./reliefYards";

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
  /** A junction's level, within `slack` metres of its disc. */
  junctionAt(point: Point, slack: number): number | null;
  /** The finished ground: cut under the roads, eased to a town street's edge beside it (§7.1). */
  finishGround(point: Point, ground: number): number;
  /** Raised footways, as level-topped stone prisms on the carriageway. */
  footways: ReliefPrism[];
  stairs: RoadStairs[];
  /** Stone faces where a road's edge parts from the ground (§5.2.7), by kind, as [x, y, z] plan-metre triples. */
  faces(
    groundAt: (point: Point) => number,
    covered: (point: Point) => boolean
  ): { kind: string; triangles: number[] }[];
}

export interface StreetHit {
  z: number;
  kind: "street" | "junction" | "footway" | "highway";
}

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
  /** The level of the junction's group (§5.2.1): touching junctions share one plane, no steeper than a street leans. */
  plane?: { x: number; y: number; z: number; gx: number; gy: number };
}

const planeAt = (j: Junction, p: Point) =>
  j.plane ? j.plane.z + j.plane.gx * (p[0] - j.plane.x) + j.plane.gy * (p[1] - j.plane.y) : j.z;

/** One plane through touching junctions' levels, its fall held to MAX_CROSS_FALL; a fixed level (a bridge) rules. */
function groupPlane(group: Junction[]): NonNullable<Junction["plane"]> {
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
  }
): VectorStreetSurface {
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
    const points = resample(ribbon.centerline);
    let start = 0;
    for (let i = 1; i <= points.length; i++) {
      if (i < points.length && inTown(points[i]) === inTown(points[start])) continue;
      const part = points.slice(start, Math.min(points.length, i + 1));
      if (part.length >= 2) {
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
  // Touching junctions are one level ground: a plane through them (§5.2.1).
  {
    const up = junctions.map((_, i) => i),
      root = (i: number): number => {
        if (up[i] !== i) up[i] = root(up[i]);
        return up[i];
      };
    const near = new Bins<number>();
    // Indexed over a reach that holds any touching neighbour's centre.
    const widest = Math.max(0, ...junctions.map(j => j.radius));
    junctions.forEach((j, i) => {
      const r = j.radius + widest + 0.5;
      near.add(i, j.center[0] - r, j.center[1] - r, j.center[0] + r, j.center[1] + r);
    });
    junctions.forEach((a, i) => {
      for (const k of near.at(a.center)) {
        const b = junctions[k];
        if (k !== i && Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]) < a.radius + b.radius + 0.5)
          up[root(i)] = root(k);
      }
    });
    const sets = new Map<number, Junction[]>();
    junctions.forEach((j, i) => {
      const list = sets.get(root(i));
      if (list) list.push(j);
      else sets.set(root(i), [j]);
    });
    for (const group of sets.values()) {
      const plane = groupPlane(group);
      for (const j of group) j.plane = plane;
    }
  }
  const discs = new Bins<Junction>();
  for (const j of junctions)
    discs.add(j, j.center[0] - j.radius, j.center[1] - j.radius, j.center[0] + j.radius, j.center[1] + j.radius);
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
      pins.push([from, planeAt(j, pointAt(from))], [to, planeAt(j, pointAt(to))]);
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

  // Highways keep a graded profile, level across, held to the ground where they leave the town.
  const grading = highways.length
    ? gradeRoads(
        highways,
        groundAt,
        () => null,
        p => boundarySet.has(`${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`)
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
    return best ? planeAt(best, p) : null;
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
    const junction = junctionAt(p, 0);
    if (junction !== null) return { z: junction, kind: "junction" };
    const hit = nearest(p, 0.05);
    if (hit) return runHeight(hit.run, hit.k, hit.t, hit.offset, footway);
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

  return {
    roadAt: p => surface(p, false)?.z ?? null,
    surfaceAt: p => surface(p, true),
    junctionAt,
    entranceLevel: p => {
      const hit = nearest(p, 8);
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
    finishGround: (p, ground) => {
      const hit = surface(p, true);
      if (hit) return Math.min(ground, hit.z - 0.1);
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
          edge = planeAt(j, p);
          distance = d;
        }
      }
      if (edge === null || Math.abs(edge - ground) >= EASE_MAX_METERS) return ground;
      const weight = Math.max(0, 1 - distance / EASE_RUN_METERS);
      return ground + (edge - 0.05 - ground) * weight;
    },
    footways,
    stairs,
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
          const mid = (run.s[k] + run.s[k + 1]) / 2;
          if (run.covered.some(([a, b]) => mid >= a && mid <= b)) continue;
          for (const side of [1, -1]) {
            const edge = (i: number): Point => [
                run.points[i][0] + run.normals[i][0] * run.half * side,
                run.points[i][1] + run.normals[i][1] * run.half * side
              ],
              p = edge(k),
              q = edge(k + 1),
              zp = runHeight(run, k, 0, run.half * side, true).z,
              zq = runHeight(run, k + 1, 0, run.half * side, true).z,
              op = outside(p, run.normals[k], side),
              oq = outside(q, run.normals[k + 1], side);
            if (!parted(op, zp) && !parted(oq, zq)) continue;
            const gp = ground(op),
              gq = ground(oq),
              footway = run.footway[k] === side;
            push(footway ? "footway" : gp > zp ? "cut" : "retaining", p, q, zp, zq, gp, gq);
          }
        }
      for (const j of junctions)
        for (let a = 0; a < 16; a++) {
          const at = (i: number): Point => [
              j.center[0] + Math.cos((i * Math.PI) / 8) * j.radius,
              j.center[1] + Math.sin((i * Math.PI) / 8) * j.radius
            ],
            p = at(a),
            q = at(a + 1),
            out = (x: Point): Point => [
              j.center[0] + ((x[0] - j.center[0]) * (j.radius + 0.3)) / j.radius,
              j.center[1] + ((x[1] - j.center[1]) * (j.radius + 0.3)) / j.radius
            ];
          const zp = planeAt(j, p),
            zq = planeAt(j, q);
          // An edge inside a neighbouring disc of the same plane is no edge.
          if (!parted(out(p), zp) && !parted(out(q), zq)) continue;
          push("junction", p, q, zp, zq, ground(out(p)), ground(out(q)));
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
