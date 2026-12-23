/**
 * The ground of real castles, generated forts and terrain mode read alike
 * (docs/plan/ce-meshless-natural-fort-terrain.md §9, N0): the form of the land around a castle, the place the castle
 * takes in it, and the grade of a road over it. Every measure takes a height function, so a reference's lattice and a
 * generated document are measured by the same code. `naturalFortTerrainAudit.cli.test.ts` runs them.
 */
import { pointInPolygon } from "@/city-editor/generators/geom";
import { Heap } from "@/city-editor/generators/vector/geometry/heap";
import type { Point } from "@/city-editor/types/primitives";
import { densify } from "./fortCurtainMetrics";

type HeightAt = (point: Point) => number;

/** The ground is read on a lattice this fine, out to this far from the castle where the frame allows it. */
export const GROUND_STEP_METERS = 10;
export const GROUND_RADIUS_METERS = 400;
/** Heights are averaged over rings this wide to tell a cone from country. */
const RING_METERS = 25;
/** A side is guarded where the ground this far out from the wall lies this far below the castle. */
const GUARD_REACH_METERS = 60;
const GUARD_DROP_METERS = 8;
const GUARD_BEARINGS = 72;
/** The grade caps a way over the bare ground is searched under. */
export const WAY_GRADES = [0.1, 0.15, 0.2, 0.3] as const;
/** Roads are read this finely, and shorter leftover steps are not (they carry the sampling's noise). */
export const ROAD_STEP_METERS = 10;
const ROAD_SHORTEST_STEP_METERS = 2;

const at = (sorted: ArrayLike<number>, q: number) => sorted[Math.floor(sorted.length * q)];
/** The spread of a sorted list between its 5th and 95th percentiles. */
const spread = (sorted: ArrayLike<number>) => at(sorted, 0.95) - at(sorted, 0.05);

/** The middle value, the mean of the two middle ones for an even count; a missing value (no way) counts as infinite. */
export function median(values: readonly (number | null)[]): number | null {
  if (!values.length) return null;
  const sorted = values.map(v => v ?? Infinity).sort((a, b) => a - b),
    half = sorted.length >> 1,
    middle = sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
  return Number.isFinite(middle) ? middle : null;
}

export interface GroundForm {
  /** Highest less lowest ground. */
  reliefMeters: number;
  /** The outer half's spread of heights over the whole's: small where flat country surrounds one hill. */
  ringShare: number;
  /** Shares of the ground flatter than 3° and steeper than 35°. */
  flatShare: number;
  steepShare: number;
  /** Root mean square height difference between points 20, 80 and 320 m apart. */
  lag20: number;
  lag80: number;
  lag320: number;
  /** Share of the heights' variance the distance from the centre alone explains: 1 for a cone or a pedestal. */
  radial: number;
}

/** The form of the land within `radius` of `center`. */
export function groundForm(heightAt: HeightAt, center: Point, radius: number): GroundForm {
  const step = GROUND_STEP_METERS,
    n = Math.floor((2 * radius) / step) + 1,
    z = new Float64Array(n * n);
  for (let r = 0; r < n; r++)
    for (let q = 0; q < n; q++) z[r * n + q] = heightAt([center[0] - radius + q * step, center[1] - radius + r * step]);

  let flat = 0,
    steep = 0;
  for (let r = 1; r < n - 1; r++)
    for (let q = 1; q < n - 1; q++) {
      const i = r * n + q,
        degrees = (Math.atan(Math.hypot(z[i + 1] - z[i - 1], z[i + n] - z[i - n]) / (2 * step)) * 180) / Math.PI;
      if (degrees < 3) flat++;
      if (degrees > 35) steep++;
    }

  const lag = (meters: number) => {
    const k = meters / step;
    let sum = 0,
      count = 0;
    for (let r = 0; r < n; r++)
      for (let q = 0; q < n; q++) {
        const i = r * n + q;
        if (q + k < n) {
          sum += (z[i + k] - z[i]) ** 2;
          count++;
        }
        if (r + k < n) {
          sum += (z[i + k * n] - z[i]) ** 2;
          count++;
        }
      }
    return Math.sqrt(sum / count);
  };

  const all: number[] = [],
    outer: number[] = [],
    rings: { sum: number; count: number }[] = [];
  for (let r = 0; r < n; r++)
    for (let q = 0; q < n; q++) {
      const d = Math.hypot(q * step - radius, r * step - radius);
      if (d > radius) continue;
      const height = z[r * n + q];
      all.push(height);
      if (d >= radius / 2) outer.push(height);
      const k = Math.floor(d / RING_METERS);
      rings[k] ??= { sum: 0, count: 0 };
      rings[k].sum += height;
      rings[k].count++;
    }
  const mean = all.reduce((sum, v) => sum + v, 0) / all.length,
    variance = all.reduce((sum, v) => sum + (v - mean) ** 2, 0),
    explained = rings.reduce((sum, ring) => sum + ring.count * (ring.sum / ring.count - mean) ** 2, 0),
    slopes = (n - 2) ** 2;
  all.sort((a, b) => a - b);
  outer.sort((a, b) => a - b);
  return {
    reliefMeters: all.at(-1)! - all[0],
    ringShare: spread(outer) / (spread(all) || 1),
    flatShare: flat / slopes,
    steepShare: steep / slopes,
    lag20: lag(20),
    lag80: lag(80),
    lag320: lag(320),
    radial: variance > 0 ? explained / variance : 0
  };
}

export interface CastleSite {
  /** Share of the ground around that lies below the castle's middle height. */
  rank: number;
  /** The castle's middle height above the low ground around (its 5th percentile). */
  aboveMeters: number;
  /** Share of the bearings that fall away outside the wall. */
  guardedShare: number;
  /** The ground's spread of heights inside the wall. */
  innerReliefMeters: number;
  /** By grade cap: the shortest way's length over the straight distance, or null where no way keeps under it. */
  detours: (number | null)[];
}

/** The curtain's corners' mean: the point the site is measured about. */
export const ringCenter = (ring: readonly Point[]): Point => [
  ring.reduce((sum, p) => sum + p[0], 0) / ring.length,
  ring.reduce((sum, p) => sum + p[1], 0) / ring.length
];

/**
 * The place a castle takes in its land, `radius` metres around its curtain `ring`. Null where the curtain reaches the
 * edge of what is measured (there is no land around it to read) or encloses no lattice point.
 */
export function castleSite(heightAt: HeightAt, ring: Point[], radius: number): CastleSite | null {
  const step = GROUND_STEP_METERS,
    center = ringCenter(ring),
    reach = Math.max(...ring.map(p => Math.hypot(p[0] - center[0], p[1] - center[1]))),
    n = 2 * Math.floor(radius / step) + 1,
    z = new Float64Array(n * n),
    inside = new Uint8Array(n * n),
    ward: number[] = [];
  if (reach >= radius - 2 * step) return null;
  for (let i = 0; i < z.length; i++) {
    const p: Point = [center[0] - radius + (i % n) * step, center[1] - radius + Math.floor(i / n) * step];
    z[i] = heightAt(p);
    if (!pointInPolygon(p, ring)) continue;
    inside[i] = 1;
    ward.push(z[i]);
  }
  if (!ward.length) return null;
  ward.sort((a, b) => a - b);
  const sorted = Float64Array.from(z).sort(),
    middle = at(ward, 0.5);

  let guarded = 0;
  for (let k = 0; k < GUARD_BEARINGS; k++) {
    const angle = (k / GUARD_BEARINGS) * 2 * Math.PI,
      out = (d: number): Point => [center[0] + Math.cos(angle) * d, center[1] + Math.sin(angle) * d];
    let wall = 0;
    while (wall < reach + 5 && (wall < 5 || pointInPolygon(out(wall), ring))) wall += 2;
    if (middle - heightAt(out(wall + GUARD_REACH_METERS)) >= GUARD_DROP_METERS) guarded++;
  }
  return {
    rank: sorted.filter(v => v < middle).length / sorted.length,
    aboveMeters: middle - at(sorted, 0.05),
    guardedShare: guarded / GUARD_BEARINGS,
    innerReliefMeters: spread(ward),
    detours: WAY_GRADES.map(grade => {
      const length = shortestWay(z, n, inside, grade);
      return length === null ? null : length / (radius - reach);
    })
  };
}

/** Steps to the lattice's sixteen nearest distinct bearings (10 to 22 m long). */
const MOVES: Point[] = [];
for (let dq = -2; dq <= 2; dq++) for (let dr = -2; dr <= 2; dr++) if (dq % 2 || dr % 2) MOVES.push([dq, dr]);

/** Length of the shortest way from the wall's foot to the lattice's edge, no step of it steeper than `grade`. */
function shortestWay(z: Float64Array, n: number, inside: Uint8Array, grade: number): number | null {
  const length = new Float64Array(z.length).fill(Infinity),
    done = new Uint8Array(z.length),
    queue = new Heap();
  for (let i = 0; i < z.length; i++)
    if (inside[i])
      for (const j of [i + 1, i - 1, i + n, i - n])
        if (!inside[j] && length[j] !== 0) {
          length[j] = 0;
          queue.push(j, 0);
        }
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    if (done[i]) continue;
    done[i] = 1;
    const q = i % n,
      r = Math.floor(i / n);
    if (q < 2 || r < 2 || q > n - 3 || r > n - 3) return length[i];
    for (const [dq, dr] of MOVES) {
      const j = i + dr * n + dq,
        run = Math.hypot(dq, dr) * GROUND_STEP_METERS;
      if (inside[j] || Math.abs(z[j] - z[i]) / run > grade || length[i] + run >= length[j]) continue;
      length[j] = length[i] + run;
      queue.push(j, length[j]);
    }
  }
  return null;
}

export interface RoadGrades {
  lengthMeters: number;
  over10Meters: number;
  over15Meters: number;
  maxGrade: number;
}

/** The grade of the ground along a road, read every 10 m. */
export function roadGrades(heightAt: HeightAt, line: readonly Point[]): RoadGrades {
  const out: RoadGrades = { lengthMeters: 0, over10Meters: 0, over15Meters: 0, maxGrade: 0 },
    points: Point[] = line.length ? [line[0]] : [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / ROAD_STEP_METERS));
    for (let k = 1; k <= steps; k++)
      points.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
  }
  for (let i = 1; i < points.length; i++) {
    const run = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (run < ROAD_SHORTEST_STEP_METERS) continue;
    const grade = Math.abs(heightAt(points[i]) - heightAt(points[i - 1])) / run;
    out.lengthMeters += run;
    if (grade > 0.1) out.over10Meters += run;
    if (grade > 0.15) out.over15Meters += run;
    out.maxGrade = Math.max(out.maxGrade, grade);
  }
  return out;
}

/**
 * How far a river's bed climbs above the lowest bed upstream of it, at most. A river traced on the heightmap runs
 * downstream along its path (`downstream`); any other runs whichever way its bed was cut, so the better way counts.
 */
export function riverClimb(heightAt: HeightAt, line: readonly Point[], downstream: boolean): number {
  const beds = densify(line, ROAD_STEP_METERS, false).map(sample => heightAt(sample.point)),
    climb = (levels: readonly number[]) => {
      let lowest = Infinity,
        most = 0;
      for (const bed of levels) {
        most = Math.max(most, bed - lowest);
        lowest = Math.min(lowest, bed);
      }
      return most;
    };
  return downstream ? climb(beds) : Math.min(climb(beds), climb([...beds].reverse()));
}
