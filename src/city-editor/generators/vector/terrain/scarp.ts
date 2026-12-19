// A castle's scarp (docs/plan/ce-meshless-fort-castle-scarp.md §7, 切岸): outside its curtain the ground is cut below
// a profile hung from the wall's footing, so no level ground lies round the wall. It only ever cuts.

import type { FortReliefClass } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorEarthwork, VectorEarthworkFace } from "@/city-editor/types/vector/relief";

export type VectorScarp = Extract<VectorEarthwork, { kind: "scarp" }>;

/** The scarp's profile and reach for each relief class (§7.2). `bermMeters` is the berm alone, past the wall. */
export interface CastleScarpSpec {
  bermMeters: number;
  faceDegrees: number;
  faceMeters: number;
  slopeDegrees: number;
  /** How far out a toe is looked for before the side counts as running on (§7.7). */
  searchMeters: number;
  face: VectorEarthworkFace;
}

export const CASTLE_SCARP_SPECS: Record<FortReliefClass, CastleScarpSpec> = {
  hill: { bermMeters: 2, faceDegrees: 40, faceMeters: 5, slopeDegrees: 30, searchMeters: 80, face: "earth" },
  upland: { bermMeters: 2.5, faceDegrees: 60, faceMeters: 10, slopeDegrees: 36, searchMeters: 120, face: "rock" },
  mountain: { bermMeters: 3, faceDegrees: 70, faceMeters: 14, slopeDegrees: 40, searchMeters: 150, face: "rock" }
};

/** Bounds the document check holds a scarp to (§7.3: about half to twice the specs). */
export const SCARP_LIMITS = {
  maxPoints: 400,
  /** Openings, each of 3 to `maxOpeningPoints` points. */
  maxOpenings: 32,
  maxOpeningPoints: 256,
  bermMeters: [0, 12],
  faceDegrees: [20, 89],
  faceMeters: [1, 40],
  slopeDegrees: [10, 60],
  toeMeters: [0, 300],
  dropLimitMeters: [0, 40]
} as const;

/** Round an opening the cut eases back to the ground over this distance (§7.6). */
export const SCARP_OPENING_EASE_METERS = 8;
/** Over its last metres before a toe the cut eases back to the ground, so a toe that is not exactly where the
 * profile meets the ground leaves no step. */
export const SCARP_TOE_EASE_METERS = 4;
/** The ground within this of the profile counts as the scarp's face when it is drawn (§8.1). */
const SCARP_FACE_TOLERANCE_METERS = 0.3;
/** Walls this much farther than the nearest also hang their profile over a point (re-entrant corners). */
const SCARP_ENVELOPE_METERS = 20;
const CELL_MIXED = 0,
  CELL_INSIDE = 1,
  CELL_BEYOND = 2;
/** Cell of the index of the ring's edges. */
const CELL_METERS = 16;
const DEG = Math.PI / 180;

interface Compiled {
  ring: Point[];
  n: number;
  /** Per cell: wholly inside the castle, wholly out of the scarp's reach, or to be decided point by point. */
  cellState: Map<number, number>;
  /** The lowest footing. */
  minLevel: number;
  /** The largest drop limit (§18): no profile falls further than this anywhere. */
  maxLimit: number;
  /** +1 for a counter-clockwise ring, −1 for a clockwise one: turns an edge's left normal outward. */
  orient: number;
  box: [number, number, number, number];
  /** The ring's box grown by the berm and the face: no face lies outside it (§8.1). */
  faceBox: [number, number, number, number];
  reach: number;
  cells: Map<number, number[]>;
  tanFace: number;
  tanSlope: number;
  faceRun: number;
  openingBoxes: [number, number, number, number][];
}

const COMPILED = new WeakMap<VectorScarp, Compiled>();
const cellKey = (i: number, j: number) => i * 65536 + j;

function boxOf(points: readonly Point[]): [number, number, number, number] {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

function compile(e: VectorScarp): Compiled {
  let c = COMPILED.get(e);
  if (c) return c;
  const ring = e.ring,
    n = ring.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i],
      b = ring[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const cells = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const [x0, y0, x1, y1] = boxOf([ring[i], ring[(i + 1) % n]]);
    for (let gi = Math.floor(x0 / CELL_METERS); gi <= Math.floor(x1 / CELL_METERS); gi++)
      for (let gj = Math.floor(y0 / CELL_METERS); gj <= Math.floor(y1 / CELL_METERS); gj++) {
        const key = cellKey(gi, gj),
          list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
  }
  const reach = Math.max(0, ...e.toeMeters),
    [x0, y0, x1, y1] = boxOf(ring),
    tanFace = Math.tan(e.faceDegrees * DEG);
  c = {
    ring,
    n,
    minLevel: Math.min(...e.levelsMeters),
    maxLimit: e.dropLimitMeters?.length
      ? Math.max(...e.dropLimitMeters.map(v => (v === null ? Infinity : v)))
      : Infinity,
    cellState: new Map(),
    orient: area >= 0 ? 1 : -1,
    box: [x0 - reach, y0 - reach, x1 + reach, y1 + reach],
    faceBox: (() => {
      const grow = e.bermMeters + e.faceMeters / tanFace + 1;
      return [x0 - grow, y0 - grow, x1 + grow, y1 + grow] as [number, number, number, number];
    })(),
    reach,
    cells,
    tanFace,
    tanSlope: Math.tan(e.slopeDegrees * DEG),
    faceRun: e.faceMeters / tanFace,
    openingBoxes: (e.openings ?? []).map(o => {
      const [a, b, cc, d] = boxOf(o);
      return [
        a - SCARP_OPENING_EASE_METERS,
        b - SCARP_OPENING_EASE_METERS,
        cc + SCARP_OPENING_EASE_METERS,
        d + SCARP_OPENING_EASE_METERS
      ];
    })
  };
  COMPILED.set(e, c);
  return c;
}

/** How far the profile has fallen below the footing `d` metres out from the curtain's line (§7.1 `S(d)`). */
export function scarpDrop(
  e: Pick<VectorScarp, "bermMeters" | "faceDegrees" | "faceMeters" | "slopeDegrees">,
  d: number
) {
  if (d <= e.bermMeters) return 0;
  const tanFace = Math.tan(e.faceDegrees * DEG),
    faceRun = e.faceMeters / tanFace;
  if (d <= e.bermMeters + faceRun) return (d - e.bermMeters) * tanFace;
  return e.faceMeters + (d - e.bermMeters - faceRun) * Math.tan(e.slopeDegrees * DEG);
}

/** The nearest point of the ring to `p`: its distance, whether `p` lies outside, and its level and toe there. */
function nearest(
  e: VectorScarp,
  c: Compiled,
  p: Point
): { d: number; outside: boolean; level: number; toe: number; limit: number } | undefined {
  const ring = e.ring,
    gi = Math.floor(p[0] / CELL_METERS),
    gj = Math.floor(p[1] / CELL_METERS),
    maxK = Math.ceil(c.reach / CELL_METERS) + 1;
  let best = Infinity,
    bestI = -1,
    bestT = 0;
  const seen = new Set<number>();
  for (let k = 0; k <= maxK; k++) {
    for (let di = -k; di <= k; di++)
      for (let dj = -k; dj <= k; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== k) continue;
        const list = c.cells.get(cellKey(gi + di, gj + dj));
        if (!list) continue;
        for (const i of list) {
          if (seen.has(i)) continue;
          seen.add(i);
          const a = ring[i],
            b = ring[(i + 1) % c.n],
            dx = b[0] - a[0],
            dy = b[1] - a[1],
            len2 = dx * dx + dy * dy,
            t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0,
            ex = p[0] - a[0] - dx * t,
            ey = p[1] - a[1] - dy * t,
            d2 = ex * ex + ey * ey;
          if (d2 < best) {
            best = d2;
            bestI = i;
            bestT = t;
          }
        }
      }
    // Every edge nearer than the cells already searched has been seen.
    if (bestI >= 0 && Math.sqrt(best) <= k * CELL_METERS) break;
  }
  if (bestI < 0) return undefined;
  const i = bestI,
    j = (i + 1) % c.n,
    a = ring[i],
    b = ring[j],
    // The outward normal of an edge; at a corner, the sum of both edges' (the corner's pseudo-normal).
    outward = (s: Point, t: Point): Point => [c.orient * (t[1] - s[1]), -c.orient * (t[0] - s[0])];
  let normal = outward(a, b);
  if (bestT <= 1e-9) {
    const prev = outward(ring[(i - 1 + c.n) % c.n], a),
      la = Math.hypot(...normal) || 1,
      lp = Math.hypot(...prev) || 1;
    normal = [normal[0] / la + prev[0] / lp, normal[1] / la + prev[1] / lp];
  } else if (bestT >= 1 - 1e-9) {
    const next = outward(b, ring[(j + 1) % c.n]),
      la = Math.hypot(...normal) || 1,
      ln = Math.hypot(...next) || 1;
    normal = [normal[0] / la + next[0] / ln, normal[1] / la + next[1] / ln];
  }
  const q: Point = [a[0] + (b[0] - a[0]) * bestT, a[1] + (b[1] - a[1]) * bestT],
    outside = (p[0] - q[0]) * normal[0] + (p[1] - q[1]) * normal[1] > 0;
  return {
    d: Math.sqrt(best),
    outside,
    level: e.levelsMeters[i] + (e.levelsMeters[j] - e.levelsMeters[i]) * bestT,
    toe: e.toeMeters[i] + (e.toeMeters[j] - e.toeMeters[i]) * bestT,
    limit: dropLimit(e, i, j, bestT)
  };
}

/** The most the profile falls at a point along the edge from ring point `i` to `j` (§18): the nearer end's. */
function dropLimit(e: VectorScarp, i: number, j: number, t: number): number {
  const v = e.dropLimitMeters?.[t < 0.5 ? i : j];
  return v === null || v === undefined ? Infinity : v;
}

function inRing(ring: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function distanceToRing(ring: readonly Point[], p: Point): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len2 = dx * dx + dy * dy,
      t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  }
  return best;
}

/** The ground at `point` with the scarp: `ground` where it lies under the profile, the profile where it stood above. */
export function scarpHeight(e: VectorScarp, ground: number, point: Point): number {
  if (e.ring.length < 3) return ground;
  const c = compile(e);
  if (point[0] < c.box[0] || point[1] < c.box[1] || point[0] > c.box[2] || point[1] > c.box[3]) return ground;
  // Whole cells inside the castle or out of reach take no cut: decided once per cell from its centre.
  const key = cellKey(Math.floor(point[0] / CELL_METERS), Math.floor(point[1] / CELL_METERS));
  let state = c.cellState.get(key);
  if (state === undefined) {
    const centre: Point = [
        (Math.floor(point[0] / CELL_METERS) + 0.5) * CELL_METERS,
        (Math.floor(point[1] / CELL_METERS) + 0.5) * CELL_METERS
      ],
      at = nearest(e, c, centre),
      halfDiagonal = CELL_METERS * Math.SQRT1_2;
    state = !at
      ? inRing(e.ring, centre)
        ? CELL_INSIDE
        : CELL_BEYOND
      : at.d > halfDiagonal && !at.outside
        ? CELL_INSIDE
        : at.d > c.reach + halfDiagonal
          ? CELL_BEYOND
          : CELL_MIXED;
    c.cellState.set(key, state);
  }
  if (state !== CELL_MIXED) return ground;
  const near = nearest(e, c, point);
  if (!near?.outside || near.d >= c.reach) return ground;
  // The ground lies under every nearby stretch of wall's profile, not the nearest one's alone: in a re-entrant
  // corner between a low tier's wall and a high one's, the low wall's profile cuts the shelf by the high one.
  let cut = 0;
  const hang = (level: number, toe: number, d: number, limit: number) => {
    if (d >= toe) return;
    let cap = level - Math.min(limit, scarpDrop(e, d));
    if (e.floorMeters !== undefined) cap = Math.max(cap, e.floorMeters);
    // Eased back to the ground before the toe.
    if (cap < ground) cut = Math.max(cut, (ground - cap) * Math.min(1, (toe - d) / SCARP_TOE_EASE_METERS));
  };
  hang(near.level, near.toe, near.d, near.limit);
  // Other walls the point stands square in front of (not past their ends: the nearest wall has the corners). None
  // can cut ground already under the lowest footing's profile that far out.
  const radius = Math.min(c.reach, near.d + SCARP_ENVELOPE_METERS);
  if (
    ground <= Math.max(c.minLevel - Math.min(c.maxLimit, scarpDrop(e, radius)), e.floorMeters ?? -Infinity) &&
    cut <= 0
  )
    return ground;
  forEdgesNear(c, point, radius, (i, j, t, d) => {
    if (t <= 0 || t >= 1) return;
    const a = c.ring[i],
      b = c.ring[j];
    if (c.orient * ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0])) > 0) return;
    hang(
      e.levelsMeters[i] + (e.levelsMeters[j] - e.levelsMeters[i]) * t,
      e.toeMeters[i] + (e.toeMeters[j] - e.toeMeters[i]) * t,
      d,
      dropLimit(e, i, j, t)
    );
  });
  if (cut <= 0) return ground;
  // Round the openings the cut eases back to the ground.
  let keep = 1;
  const openings = e.openings ?? [];
  for (let k = 0; k < openings.length && keep > 0; k++) {
    const b = c.openingBoxes[k];
    if (point[0] < b[0] || point[1] < b[1] || point[0] > b[2] || point[1] > b[3]) continue;
    if (inRing(openings[k], point)) return ground;
    keep = Math.min(keep, distanceToRing(openings[k], point) / SCARP_OPENING_EASE_METERS);
  }
  return ground - cut * Math.max(0, keep);
}

/**
 * What the scarp's face shows at `point` when the ground there (`height`, the finished terrain) is the face itself
 * (castle scarp §8.1, K4): between the berm and the face's foot, cut down to the profile. `undefined` off the face, on
 * the gentle side (§18), where the ground already lay under the profile, and in its openings.
 */
export function scarpFaceAt(e: VectorScarp, point: Point, height: number): VectorEarthworkFace | undefined {
  if (e.ring.length < 3) return undefined;
  const c = compile(e),
    b = c.faceBox;
  if (point[0] < b[0] || point[1] < b[1] || point[0] > b[2] || point[1] > b[3]) return undefined;
  const near = nearest(e, c, point);
  if (!near?.outside || near.limit <= 0 || near.d >= near.toe) return undefined;
  const faceEnd = e.bermMeters + Math.min(c.faceRun, near.limit / c.tanFace);
  if (near.d < e.bermMeters || near.d > faceEnd + 0.5) return undefined;
  const cap = near.level - Math.min(near.limit, scarpDrop(e, near.d));
  if (Math.abs(height - cap) > SCARP_FACE_TOLERANCE_METERS) return undefined;
  if ((e.openings ?? []).some(o => inRing(o, point))) return undefined;
  return e.face ?? "rock";
}

/**
 * The scarp's brow (castle scarp §8.2, K4): at each point of its ring where a face falls at least
 * `minDropMeters`, the point at the berm's outer edge and the outward direction, with the face's fall there.
 */
export function scarpBrows(
  e: VectorScarp,
  height: (p: Point) => number,
  minDropMeters: number
): { point: Point; outward: Point; drop: number }[] {
  const out: { point: Point; outward: Point; drop: number }[] = [];
  if (e.ring.length < 3) return out;
  const c = compile(e);
  for (let i = 0; i < c.n; i++) {
    const limit = e.dropLimitMeters?.[i];
    if (limit === 0) continue;
    const a = c.ring[(i - 1 + c.n) % c.n],
      b = c.ring[(i + 1) % c.n],
      len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      n: Point = [(c.orient * (b[1] - a[1])) / len, (-c.orient * (b[0] - a[0])) / len],
      q = c.ring[i],
      top: Point = [q[0] + n[0] * e.bermMeters, q[1] + n[1] * e.bermMeters];
    if (e.toeMeters[i] <= e.bermMeters + 1) continue;
    if ((e.openings ?? []).some(o => inRing(o, top))) continue;
    const run = Math.min(c.faceRun, (limit ?? Infinity) / c.tanFace) + 1,
      drop = height([top[0] - n[0], top[1] - n[1]]) - height([top[0] + n[0] * run, top[1] + n[1] * run]);
    if (drop >= minDropMeters) out.push({ point: top, outward: n, drop });
  }
  return out;
}

/** Each edge of the ring within `radius` of `p`: its index, its end's, the nearest point's share along it and distance. */
function forEdgesNear(
  c: Compiled,
  p: Point,
  radius: number,
  visit: (i: number, j: number, t: number, d: number) => void
): void {
  const k = Math.ceil(radius / CELL_METERS),
    gi = Math.floor(p[0] / CELL_METERS),
    gj = Math.floor(p[1] / CELL_METERS),
    seen = new Set<number>();
  for (let di = -k; di <= k; di++)
    for (let dj = -k; dj <= k; dj++) {
      const list = c.cells.get(cellKey(gi + di, gj + dj));
      if (!list) continue;
      for (const i of list) {
        if (seen.has(i)) continue;
        seen.add(i);
        const j = (i + 1) % c.n,
          a = c.ring[i],
          b = c.ring[j],
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          len2 = dx * dx + dy * dy,
          t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0,
          d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
        if (d <= radius) visit(i, j, t, d);
      }
    }
}
