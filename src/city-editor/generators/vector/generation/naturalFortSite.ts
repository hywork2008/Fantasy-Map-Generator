/**
 * Where a castle goes on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §3, §5): the ground is read as
 * it lies and never shaped for the castle. A site is ground a castle's walls hold together (its slopes fall away
 * outside, the land inside keeps its own fall) that a cart reaches from the map's edge; its curtain follows the
 * break of slope round it and its gate stands where the way comes up.
 */
import { pointInPolygon, polygonArea, segmentsIntersect } from "@/city-editor/generators/geom";
import { Heap } from "@/city-editor/generators/vector/geometry/heap";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { createHeightmapGrid } from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { extractThresholdPolygons } from "@/city-editor/generators/vector/terrain/heightmapHydrology";
import type { Point } from "@/city-editor/types/primitives";
import { roundCorners } from "./reliefRoutes";

/** The land is read this finely; the way over it is searched on every second point. */
const LAND_STEP_METERS = 5;
/** The castle's middle stands this near the frame's (§11, decision 5). */
const SEARCH_RADIUS_METERS = 250;
const CANDIDATE_STEP_METERS = 20;
/** Sites whose curtain and way are worked out, best first, at least this far apart. */
const FINALISTS = 8;
const FINALIST_APART_METERS = 45;
/** What a site at the search's edge loses against one in the frame's middle. */
const OFF_CENTRE_COST = 0.08;
/** The precinct keeps this far inside the frame. */
const FRAME_MARGIN_METERS = 60;
/** Ground steeper than this costs a castle dear to take in: its walls stop at the break of slope. */
const WALLABLE_SLOPE = 0.36;
/** Shares of the wanted ground tried in turn: a narrow crest holds a smaller castle well (§5.1). */
const AREA_SHARES = [1, 0.7, 0.5];
/** A site this good is taken as it is. */
const SUITABLE_SCORE = 0.6;
const SUITABLE_RANK = 0.55;
/** The steepest way a cart takes to a castle (§6.1), a little under it as the search's lattice is coarse. */
export const FORT_WAY_GRADE = 0.15;
const WAY_SEARCH_GRADE = 0.14;
/** The way keeps this far off water. */
const WAY_WATER_METERS = 8;
/** The way's straight run out of the gate, the longest first: a ditch, its bridge and a barbican want room. */
const GATE_RUNS_METERS = [36, 30, 24, 18];
/** A side of the curtain a gatehouse stands on. */
const GATE_SIDE_METERS = 15;
const SHORTEST_SIDE_METERS = 11;
/** The neighbourhood a site's height is ranked in, and how a side counts as guarded (§5.1). */
const RANK_RADIUS_METERS = 400;
const GUARD_REACH_METERS = 60;
const GUARD_DROP_METERS = 8;
/** The ground ten metres outside the wall falls away, or looks down on it, by this much. */
const FOOT_FALL_METERS = 3;
const FOOT_RISE_METERS = 0.5;
/** Most the ground falls within one castle's walls (§5.1). */
const INNER_RELIEF_MOST_METERS = 45;
/** A castle takes in no more cliff than this share of its ground: nothing can be built or walked on it. */
const INNER_CLIFF_SLOPE = 0.7;
const INNER_CLIFF_SHARE = 0.05;

export interface NaturalFortSite {
  /** The curtain, counter-clockwise. */
  ring: Point[];
  /** The gate, in the middle of a side of the curtain. */
  gate: Point;
  /** The way from the gate to the frame's edge. */
  way: Point[];
  /** The grade the way was searched under; over `FORT_WAY_GRADE` where the land has no easier one. */
  wayGrade: number;
  /** How well the site suits a castle, 0 to 1. */
  score: number;
  measures: { rank: number; guardedShare: number; innerReliefMeters: number };
}

export interface NaturalFortSiteInput {
  heightAt: (p: Point) => number;
  wetAt: (p: Point) => boolean;
  extentMeters: number;
  /** The ground wanted inside the curtain. */
  areaM2: number;
  /** The precinct reaches this far outside the curtain (its berm, moat or bastions). */
  precinctMeters: number;
  /** Most corners of the curtain; a bastioned trace takes few. */
  maxCorners?: number;
  /** Flat country gives no height to hold. */
  lowland?: boolean;
}

interface Land {
  half: number;
  step: number;
  n: number;
  z: Float64Array;
  slope: Float64Array;
  /** Distance to the nearest water, metres. */
  shore: Float64Array;
}

const DIAGONAL = Math.SQRT2;

function readLand(input: NaturalFortSiteInput): Land {
  const half = input.extentMeters / 2,
    // Every second point is the way's lattice, which has a point on each edge of the frame.
    n = 4 * Math.round(input.extentMeters / LAND_STEP_METERS / 4) + 1,
    step = input.extentMeters / (n - 1),
    z = new Float64Array(n * n),
    slope = new Float64Array(n * n),
    shore = new Float64Array(n * n).fill(1e9);
  for (let r = 0; r < n; r++)
    for (let q = 0; q < n; q++) {
      const p: Point = [-half + q * step, -half + r * step];
      z[r * n + q] = input.heightAt(p);
      if (input.wetAt(p)) shore[r * n + q] = 0;
    }
  // Two passes of a chamfer give the distance to water closely enough.
  const relax = (i: number, j: number, d: number) => {
    if (shore[j] + d < shore[i]) shore[i] = shore[j] + d;
  };
  for (let r = 0; r < n; r++)
    for (let q = 0; q < n; q++) {
      const i = r * n + q;
      if (q) relax(i, i - 1, step);
      if (r) relax(i, i - n, step);
      if (r && q) relax(i, i - n - 1, step * DIAGONAL);
      if (r && q < n - 1) relax(i, i - n + 1, step * DIAGONAL);
    }
  for (let r = n - 1; r >= 0; r--)
    for (let q = n - 1; q >= 0; q--) {
      const i = r * n + q;
      if (q < n - 1) relax(i, i + 1, step);
      if (r < n - 1) relax(i, i + n, step);
      if (r < n - 1 && q < n - 1) relax(i, i + n + 1, step * DIAGONAL);
      if (r < n - 1 && q) relax(i, i + n - 1, step * DIAGONAL);
    }
  for (let r = 1; r < n - 1; r++)
    for (let q = 1; q < n - 1; q++) {
      const i = r * n + q;
      slope[i] = Math.hypot(z[i + 1] - z[i - 1], z[i + n] - z[i - n]) / (2 * step);
    }
  return { half, step, n, z, slope, shore };
}

const pointOf = (land: Land, i: number): Point => [
  -land.half + (i % land.n) * land.step,
  -land.half + Math.floor(i / land.n) * land.step
];
const cellAt = (land: Land, p: Point): number => {
  const c = (v: number) => Math.max(0, Math.min(land.n - 1, Math.round((v + land.half) / land.step)));
  return c(p[1]) * land.n + c(p[0]);
};

/** The way lattice's sixteen moves, in cells of the land. */
const MOVES: Point[] = [];
for (let dq = -2; dq <= 2; dq++) for (let dr = -2; dr <= 2; dr++) if (dq % 2 || dr % 2) MOVES.push([2 * dq, 2 * dr]);

interface Flood {
  cost: Float64Array;
  /** The next cell toward the edge. */
  next: Int32Array;
}

/** The easiest way from the frame's edge to every point a cart reaches at `grade`, `blocked` ground left out. */
function floodFromEdge(land: Land, grade: number, blocked?: Uint8Array): Flood {
  const { n, z, shore, step } = land,
    cost = new Float64Array(n * n).fill(Infinity),
    next = new Int32Array(n * n).fill(-1),
    done = new Uint8Array(n * n),
    queue = new Heap(),
    open = (i: number) => shore[i] >= WAY_WATER_METERS && !blocked?.[i];
  for (let k = 0; k < n; k += 2)
    for (const i of [k, (n - 1) * n + k, k * n, k * n + n - 1])
      if (open(i) && cost[i] !== 0) {
        cost[i] = 0;
        queue.push(i, 0);
      }
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    if (done[i]) continue;
    done[i] = 1;
    const q = i % n,
      r = (i - q) / n;
    for (const [dq, dr] of MOVES) {
      const q1 = q + dq,
        r1 = r + dr;
      if (q1 < 0 || r1 < 0 || q1 >= n || r1 >= n) continue;
      const j = r1 * n + q1;
      if (done[j] || !open(j)) continue;
      const run = Math.hypot(dq, dr) * step,
        climb = Math.abs(z[j] - z[i]) / run;
      if (climb > grade) continue;
      const c = cost[i] + run * (1 + 1.5 * (climb / grade) ** 2);
      if (c >= cost[j]) continue;
      // The step's own middle: no gully, bank or stream between its ends.
      const mid = (r + dr / 2) * n + q + dq / 2;
      if (!open(mid) || Math.abs(z[mid] - (z[i] + z[j]) / 2) > (grade * run) / 4 + 0.4) continue;
      cost[j] = c;
      next[j] = i;
      queue.push(j, c);
    }
  }
  return { cost, next };
}

/** The cells a castle of `count` cells takes round `seed`: the nearest ground, steep slopes and water kept out. */
function growWard(land: Land, seed: number, count: number, keepShore: number, scratch: Scratch): number[] | undefined {
  const { n, step, slope, shore } = land,
    margin = Math.ceil(FRAME_MARGIN_METERS / step),
    { cost, stamp } = scratch,
    mark = ++scratch.mark,
    queue = new Heap(),
    out: number[] = [],
    allowed = (i: number) => {
      const q = i % n,
        r = (i - q) / n;
      return q >= margin && r >= margin && q < n - margin && r < n - margin && shore[i] >= keepShore;
    };
  if (!allowed(seed)) return undefined;
  cost[seed] = 0;
  stamp[seed] = mark;
  queue.push(seed, 0);
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    if (stamp[i] === -mark) continue;
    stamp[i] = -mark;
    out.push(i);
    if (out.length >= count) return out;
    for (const d of [1, -1, n, -n, n + 1, n - 1, -n + 1, -n - 1]) {
      const j = i + d;
      if (stamp[j] === -mark || !allowed(j)) continue;
      const run = d === 1 || d === -1 || d === n || d === -n ? step : step * DIAGONAL,
        c = cost[i] + run * (1 + (slope[j] / WALLABLE_SLOPE) ** 4);
      if (stamp[j] === mark && c >= cost[j]) continue;
      cost[j] = c;
      stamp[j] = mark;
      queue.push(j, c);
    }
  }
  return undefined;
}

interface Scratch {
  cost: Float64Array;
  /** `mark` where a cell is queued this time, `-mark` where it is taken. */
  stamp: Int32Array;
  mark: number;
}

const ramp = (v: number, from: number, to: number) => Math.max(0, Math.min(1, (v - from) / (to - from)));

/** How a ward's ground suits a castle (§5.1), its shape as `inside` tells it. */
function rateWard(land: Land, cells: readonly number[], inside: (p: Point) => boolean, lowland: boolean) {
  const { z, n, half } = land,
    heights = cells.map(i => z[i]).sort((a, b) => a - b),
    middle = heights[heights.length >> 1],
    innerReliefMeters = heights[Math.floor(heights.length * 0.95)] - heights[Math.floor(heights.length * 0.05)],
    points = cells.map(i => pointOf(land, i)),
    centre: Point = [
      points.reduce((s, p) => s + p[0], 0) / points.length,
      points.reduce((s, p) => s + p[1], 0) / points.length
    ];
  let guarded = 0,
    falls = 0,
    higher = 0;
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2,
      u: Point = [Math.cos(a), Math.sin(a)];
    let wall = 0;
    for (let d = 0; d < 400; d += land.step)
      if (inside([centre[0] + u[0] * d, centre[1] + u[1] * d])) wall = d;
      else if (d > wall + 30) break;
    const heightOut = (d: number) => z[cellAt(land, [centre[0] + u[0] * (wall + d), centre[1] + u[1] * (wall + d)])],
      foot = heightOut(-2) - heightOut(10);
    if (middle - heightOut(GUARD_REACH_METERS) >= GUARD_DROP_METERS) guarded++;
    if (foot >= FOOT_FALL_METERS) falls++;
    if (foot <= -FOOT_RISE_METERS) higher++;
  }
  let below = 0,
    count = 0;
  for (let r = 0; r < n; r += 5)
    for (let q = 0; q < n; q += 5) {
      const x = -half + q * land.step - centre[0],
        y = -half + r * land.step - centre[1];
      if (Math.abs(x) > RANK_RADIUS_METERS || Math.abs(y) > RANK_RADIUS_METERS) continue;
      count++;
      if (z[r * n + q] < middle) below++;
    }
  const rank = below / count,
    guardedShare = guarded / 36,
    farthest = Math.max(...points.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1]))),
    // A disc is 1; a castle strung out along a ridge three times its width about 0.35.
    compact = (cells.length * land.step ** 2) / (Math.PI * farthest ** 2),
    score = lowland
      ? 0.4 * ramp(rank, 0.2, 0.7) + 0.3 * ramp(compact, 0.25, 0.6) + 0.3 * (1 - ramp(innerReliefMeters, 3, 10))
      : 0.2 * ramp(guardedShare, 0.2, 0.75) +
        0.15 * ramp(rank, 0.4, 0.8) +
        0.2 * ramp(innerReliefMeters, 6, 18) * (1 - ramp(innerReliefMeters, 27, INNER_RELIEF_MOST_METERS)) +
        0.1 * ramp(compact, 0.25, 0.55) +
        0.25 * ramp(falls / 36, 0.25, 0.75) +
        0.1 * (1 - ramp(higher / 36, 0.02, 0.15));
  return { score, centre, measures: { rank, guardedShare, innerReliefMeters } };
}

/** The curtain round a ward's cells: its outline eased into straight sides a wall is built in. */
function traceCurtain(land: Land, cells: readonly number[], maxCorners: number): Point[] | undefined {
  const { n, step } = land;
  let q0 = n,
    q1 = 0,
    r0 = n,
    r1 = 0;
  for (const i of cells) {
    const q = i % n,
      r = (i - q) / n;
    q0 = Math.min(q0, q);
    q1 = Math.max(q1, q);
    r0 = Math.min(r0, r);
    r1 = Math.max(r1, r);
  }
  const pad = 4,
    size = Math.max(q1 - q0, r1 - r0, Math.ceil(100 / step)) + 2 * pad + 1,
    origin = pointOf(land, (r0 - pad) * n + q0 - pad),
    span = (size - 1) * step,
    grid = createHeightmapGrid([origin[0] + span / 2, origin[1] + span / 2], span, size);
  let mask = new Float32Array(size * size);
  for (const i of cells) mask[(Math.floor(i / n) - r0 + pad) * size + (i % n) - q0 + pad] = 1;
  for (let pass = 0; pass < 2; pass++) {
    const eased = new Float32Array(size * size);
    for (let r = 1; r < size - 1; r++)
      for (let q = 1; q < size - 1; q++) {
        let sum = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dq = -1; dq <= 1; dq++) sum += mask[(r + dr) * size + q + dq];
        eased[r * size + q] = sum / 9;
      }
    mask = eased;
  }
  const outline = extractThresholdPolygons(grid, mask, 0.5, 400, 160, 1)
    .map(p => p.outer)
    .sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)))[0];
  return outline && straightSides(outline, maxCorners);
}

/** An outline's corners thinned, the least telling first, until its sides are long, few and turn no sharp corner. */
function straightSides(outline: readonly Point[], maxCorners: number): Point[] | undefined {
  const ring = outline.filter((p, i) => {
      const q = outline[(i + outline.length - 1) % outline.length];
      return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.5;
    }),
    at = (i: number) => ring[(i + ring.length) % ring.length],
    side = (i: number) => Math.hypot(at(i + 1)[0] - at(i)[0], at(i + 1)[1] - at(i)[1]),
    // `polygonArea` is negative for a counter-clockwise ring here; the curtain's orientation is settled at the end.
    sign = Math.sign(polygonArea(ring)),
    cross = (i: number) => {
      const a = at(i - 1),
        b = at(i),
        c = at(i + 1);
      return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    };
  while (ring.length > 4) {
    let worst = -1,
      least = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const c = cross(i),
        reflex = c * sign > 0,
        a = side(i - 1),
        b = side(i),
        turn = Math.asin(Math.min(1, Math.abs(c) / (a * b || 1))),
        doubled =
          (at(i)[0] - at(i - 1)[0]) * (at(i + 1)[0] - at(i)[0]) +
            (at(i)[1] - at(i - 1)[1]) * (at(i + 1)[1] - at(i)[1]) <
          0,
        short = Math.min(a, b) < SHORTEST_SIDE_METERS,
        must = ring.length > maxCorners || short || doubled || turn < 0.14 || (reflex && Math.abs(c) < 0.42 * a * b);
      if (!must) continue;
      const weight = Math.abs(c) * (reflex ? 0.6 : 1);
      if (weight < least) {
        least = weight;
        worst = i;
      }
    }
    if (worst < 0) break;
    ring.splice(worst, 1);
  }
  if (ring.length < 4 || !simpleContour(ring, true)) return undefined;
  let area = 0;
  for (let i = 0; i < ring.length; i++) area += at(i)[0] * at(i + 1)[1] - at(i + 1)[0] * at(i)[1];
  return area > 0 ? ring : ring.reverse();
}

/** How far a corner is moved at a time while a curtain is fitted, and how often all are tried. */
const FIT_STEPS_METERS = [12, 6];
const FIT_PASSES = 3;
/** A fitted curtain keeps about its ground, and turns no corner sharper than this. */
const FIT_AREA = [0.75, 1.15] as const;
const FIT_SHARPEST_COSINE = Math.cos((95 * Math.PI) / 180);
const FIT_NOTCH_SINE = 0.15;

/**
 * The curtain's corners moved, a few metres at a time, to where the ground falls away best outside its sides (§5.2,
 * 1): a tracing eased into straight sides leaves the break of slope here and there, and cuts below higher ground.
 */
function fitToBrow(land: Land, heightAt: (p: Point) => number, ring: Point[], keepShore: number): Point[] {
  let fitted = ring;
  const area = Math.abs(polygonArea(ring)),
    limit = land.half - FRAME_MARGIN_METERS,
    /** What the ground outside one side is worth, per metre: 1 where it falls away well, less where it rises. */
    side = (a: Point, b: Point): number => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]),
        out: Point = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length],
        k = Math.max(2, Math.round(length / 6));
      let worth = 0;
      for (let j = 0; j < k; j++) {
        const t = (j + 0.5) / k,
          p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
          drop = heightAt([p[0] - out[0] * 2, p[1] - out[1] * 2]) - heightAt([p[0] + out[0] * 10, p[1] + out[1] * 10]);
        if (land.shore[cellAt(land, p)] < keepShore) return -1e6;
        worth +=
          Math.min(1, drop / (FOOT_FALL_METERS * 1.2)) - (drop < 0 ? 1.5 : 0) + (drop >= FOOT_FALL_METERS ? 0.5 : 0);
      }
      return (worth / k) * length;
    },
    allowed = (next: Point[], i: number) => {
      const n = next.length,
        at = (k: number) => next[(k + n) % n];
      if (Math.max(Math.abs(at(i)[0]), Math.abs(at(i)[1])) > limit) return false;
      for (let k = i - 1; k <= i + 1; k++) {
        const u: Point = [at(k - 1)[0] - at(k)[0], at(k - 1)[1] - at(k)[1]],
          v: Point = [at(k + 1)[0] - at(k)[0], at(k + 1)[1] - at(k)[1]],
          lu = Math.hypot(...u),
          lv = Math.hypot(...v);
        if (Math.min(lu, lv) < SHORTEST_SIDE_METERS) return false;
        if ((u[0] * v[0] + u[1] * v[1]) / (lu * lv) > FIT_SHARPEST_COSINE) return false;
        // No deep notch: the walls face outward.
        if ((v[0] * u[1] - v[1] * u[0]) / (lu * lv) < -FIT_NOTCH_SINE) return false;
      }
      const now = Math.abs(polygonArea(next));
      return now >= area * FIT_AREA[0] && now <= area * FIT_AREA[1] && simpleContour(next, true);
    };
  for (let pass = 0; pass < FIT_PASSES; pass++)
    for (const step of FIT_STEPS_METERS)
      for (let i = 0; i < fitted.length; i++) {
        const n = fitted.length,
          before = fitted[(i + n - 1) % n],
          after = fitted[(i + 1) % n];
        let best = side(before, fitted[i]) + side(fitted[i], after) + 0.5,
          to: Point[] | undefined;
        for (let d = 0; d < 8; d++) {
          const p: Point = [
              fitted[i][0] + Math.cos((d * Math.PI) / 4) * step,
              fitted[i][1] + Math.sin((d * Math.PI) / 4) * step
            ],
            worth = side(before, p) + side(p, after);
          if (worth <= best) continue;
          const next = fitted.map((q, k) => (k === i ? p : q));
          if (!allowed(next, i)) continue;
          best = worth;
          to = next;
        }
        if (to) fitted = to;
      }
  return fitted;
}

const ringDistance = (p: Point, ring: readonly Point[]) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++)
    best = Math.min(best, pointSegmentDistance(p, ring[i], ring[(i + 1) % ring.length]));
  return best;
};

/** Whether the straight line from `a` to `b` is dry, open and nowhere steeper than `grade` over any ten metres. */
function easyLine(land: Land, heightAt: (p: Point) => number, a: Point, b: Point, grade: number, blocked?: Uint8Array) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]),
    k = Math.max(1, Math.ceil(length / 5)),
    heights: number[] = [];
  for (let j = 0; j <= k; j++) {
    const p: Point = [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k],
      cell = cellAt(land, p);
    if (land.shore[cell] < WAY_WATER_METERS - land.step || blocked?.[cell]) return false;
    heights.push(heightAt(p));
  }
  const span = Math.min(2, k);
  for (let j = span; j <= k; j++)
    if (Math.abs(heights[j] - heights[j - span]) > (grade * span * length) / k) return false;
  return true;
}

/** A lattice way drawn straight where the ground lets it, its corners rounded where they still keep the grade. */
function easeWay(
  land: Land,
  heightAt: (p: Point) => number,
  line: readonly Point[],
  grade: number,
  blocked: Uint8Array
): Point[] {
  const out: Point[] = [line[0]];
  for (let i = 0; i < line.length - 1; ) {
    let j = Math.min(line.length - 1, i + 10);
    while (j > i + 1 && !easyLine(land, heightAt, line[i], line[j], grade, blocked)) j--;
    out.push(line[j]);
    i = j;
  }
  for (const radius of [30, 18, 10]) {
    const round = roundCorners(out, radius);
    if (round.slice(1).every((p, i) => easyLine(land, heightAt, round[i], p, grade * 1.05, blocked))) return round;
  }
  return out;
}

/** The gate and the way to it (§3, step 3; §5.2, 4): on the side the way comes up to, straight out of the curtain. */
function findGate(
  land: Land,
  input: NaturalFortSiteInput,
  ring: Point[],
  grade: number
): { ring: Point[]; gate: Point; way: Point[] } | undefined {
  const { n, step } = land,
    blocked = new Uint8Array(n * n),
    keep = input.precinctMeters + 3,
    xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    from = cellAt(land, [Math.min(...xs) - keep, Math.min(...ys) - keep]),
    to = cellAt(land, [Math.max(...xs) + keep, Math.max(...ys) + keep]);
  for (let r = Math.floor(from / n); r <= Math.floor(to / n); r++)
    for (let q = from % n; q <= to % n; q++) {
      const p = pointOf(land, r * n + q);
      if (pointInPolygon(p, ring) || ringDistance(p, ring) < keep) blocked[r * n + q] = 1;
    }
  const flood = floodFromEdge(land, grade, blocked);
  let best: { cost: number; gate: Point; foot: Point; cell: number } | undefined;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < GATE_SIDE_METERS) continue;
    const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
      out: Point = [u[1], -u[0]],
      // Along a long side the gate stands where the ground lets it, clear of the corner towers.
      shifts = length > 44 ? [0, -length / 4, length / 4] : [0];
    for (const shift of shifts) {
      const gate: Point = [(a[0] + b[0]) / 2 + u[0] * shift, (a[1] + b[1]) / 2 + u[1] * shift],
        level = input.heightAt(gate),
        across = Math.abs(
          input.heightAt([gate[0] + u[0] * 5, gate[1] + u[1] * 5]) -
            input.heightAt([gate[0] - u[0] * 5, gate[1] - u[1] * 5])
        );
      for (const run of GATE_RUNS_METERS) {
        const foot: Point = [gate[0] + out[0] * run, gate[1] + out[1] * run];
        if (Math.max(Math.abs(foot[0]), Math.abs(foot[1])) > land.half - 20) continue;
        // The run crosses the castle's own ground alone, not another arm of it.
        if (
          ring.some((p, k) => {
            const q = ring[(k + 1) % ring.length];
            return k !== i && segmentsIntersect(gate, foot, p, q);
          }) ||
          ringDistance(foot, ring) < Math.min(run - 1, keep + 1) ||
          !easyLine(land, input.heightAt, gate, foot, grade)
        )
          continue;
        let near: { cell: number; cost: number } | undefined;
        const at = cellAt(land, foot),
          q0 = at % n,
          r0 = Math.floor(at / n);
        for (let r = r0 - 4; r <= r0 + 4; r++)
          for (let q = q0 - 4; q <= q0 + 4; q++) {
            if (r < 0 || q < 0 || r >= n || q >= n) continue;
            const cell = r * n + q,
              p = pointOf(land, cell),
              gap = Math.hypot(p[0] - foot[0], p[1] - foot[1]);
            // Onward from the run, not back along the wall.
            if (gap < step || (p[0] - foot[0]) * out[0] + (p[1] - foot[1]) * out[1] < -0.2 * gap) continue;
            const cost = flood.cost[cell] + gap;
            if ((near && cost >= near.cost) || !Number.isFinite(cost)) continue;
            if (!easyLine(land, input.heightAt, foot, p, grade)) continue;
            near = { cell, cost };
          }
        if (!near) continue;
        const rise = input.heightAt(foot) - level,
          cost = near.cost + 25 * across + (GATE_RUNS_METERS[0] - run) * 6 + 40 * Math.max(0, rise) + (shift ? 60 : 0);
        if (!best || cost < best.cost) best = { cost, gate, foot, cell: near.cell };
        break;
      }
    }
  }
  if (!best) return undefined;
  const line: Point[] = [best.foot];
  for (let i = best.cell; i >= 0; i = flood.next[i]) line.push(pointOf(land, i));
  return { ring, gate: best.gate, way: [best.gate, ...easeWay(land, input.heightAt, line, grade, blocked)] };
}

/** Bearings a pointed curtain is cut square toward, the width of the front that gives, and how many are followed up. */
const FRONT_BEARINGS = 24;
const FRONT_METERS = 18;
const FRONTS_TRIED = 3;

/** The curtain cut square across its narrow ends, where the ground runs on easily before it: a front for a gate. */
function gateFronts(land: Land, heightAt: (p: Point) => number, ring: Point[], grade: number): Point[][] {
  const fronts: { ring: Point[]; level: number }[] = [];
  for (let k = 0; k < FRONT_BEARINGS; k++) {
    const a = (k / FRONT_BEARINGS) * Math.PI * 2,
      u: Point = [Math.cos(a), Math.sin(a)],
      along = (p: Point) => p[0] * u[0] + p[1] * u[1],
      far = Math.max(...ring.map(along));
    for (let back = 2; back <= 30; back += 2) {
      const cut = far - back,
        clipped: Point[] = [],
        ends: Point[] = [];
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length],
          sp = along(p) - cut,
          sq = along(q) - cut;
        if (sp <= 0) clipped.push(p);
        if (sp < 0 !== sq < 0) {
          const t = sp / (sp - sq),
            end: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
          clipped.push(end);
          ends.push(end);
        }
      });
      if (ends.length !== 2) break;
      const width = Math.hypot(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1]);
      if (width < FRONT_METERS) continue;
      const gate: Point = [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2],
        run = GATE_RUNS_METERS.at(-1)!;
      if (
        width > 2 * FRONT_METERS ||
        !easyLine(land, heightAt, gate, [gate[0] + u[0] * run, gate[1] + u[1] * run], grade)
      )
        break;
      // No corner is left crowding the front's.
      const front = clipped.filter(
        p => ends.includes(p) || ends.every(e => Math.hypot(p[0] - e[0], p[1] - e[1]) >= SHORTEST_SIDE_METERS / 2)
      );
      if (front.length >= 4 && simpleContour(front, true))
        fronts.push({ ring: front, level: Math.abs(heightAt(ends[0]) - heightAt(ends[1])) });
      break;
    }
  }
  return fronts
    .sort((a, b) => a.level - b.level)
    .slice(0, FRONTS_TRIED)
    .map(f => f.ring);
}

/** The land's cells inside a ring. */
function cellsWithin(land: Land, ring: Point[]): number[] {
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    from = cellAt(land, [Math.min(...xs), Math.min(...ys)]),
    to = cellAt(land, [Math.max(...xs), Math.max(...ys)]),
    out: number[] = [];
  for (let r = Math.floor(from / land.n); r <= Math.floor(to / land.n); r++)
    for (let q = from % land.n; q <= to % land.n; q++)
      if (pointInPolygon(pointOf(land, r * land.n + q), ring)) out.push(r * land.n + q);
  return out;
}

/** Whether a site is one a castle would be built on, not merely the best its land has (§3, §5.1). */
export const suitsFort = (site: NaturalFortSite, lowland = false) =>
  site.score >= SUITABLE_SCORE && (lowland || site.measures.rank >= SUITABLE_RANK);

/**
 * The best site for a castle on the ground as it lies, or undefined where the land has none a way reaches under
 * `grade`. `rough` takes a way of any grade: for land that has no other (§3).
 */
export function findNaturalFortSite(input: NaturalFortSiteInput, rough = false): NaturalFortSite | undefined {
  const land = readLand(input),
    keepShore = input.precinctMeters + 8,
    scratch: Scratch = {
      cost: new Float64Array(land.n * land.n),
      stamp: new Int32Array(land.n * land.n),
      mark: 0
    },
    grades = rough ? [0.2, 0.3, 0.6] : [WAY_SEARCH_GRADE],
    reachRadius = Math.min(SEARCH_RADIUS_METERS, land.half * 0.45),
    wardable = (innerRelief: number, cells: readonly number[]) =>
      innerRelief <= INNER_RELIEF_MOST_METERS &&
      cells.filter(i => land.slope[i] > INNER_CLIFF_SLOPE).length <= INNER_CLIFF_SHARE * cells.length,
    /** The best site for a castle of `areaM2` a way of `grade` reaches, that way flooded from the frame's edge. */
    search = (areaM2: number, grade: number, flood: Flood): NaturalFortSite | undefined => {
      const count = Math.round(areaM2 / land.step ** 2),
        wards: { cells: number[]; score: number; centre: Point }[] = [];
      for (let x = -reachRadius; x <= reachRadius; x += CANDIDATE_STEP_METERS)
        for (let y = -reachRadius; y <= reachRadius; y += CANDIDATE_STEP_METERS) {
          if (Math.hypot(x, y) > reachRadius) continue;
          const cells = growWard(land, cellAt(land, [x, y]), count, keepShore, scratch);
          if (!cells?.some(i => Number.isFinite(flood.cost[i]))) continue;
          const taken = new Set(cells),
            rated = rateWard(land, cells, p => taken.has(cellAt(land, p)), !!input.lowland),
            off = Math.hypot(...rated.centre) / reachRadius;
          if (off > 1 || !wardable(rated.measures.innerReliefMeters, cells)) continue;
          wards.push({ cells, ...rated, score: rated.score - OFF_CENTRE_COST * off });
        }
      wards.sort((a, b) => b.score - a.score);
      const tried: Point[] = [];
      let best: NaturalFortSite | undefined;
      for (const ward of wards) {
        if (tried.length >= FINALISTS) break;
        if (tried.some(p => Math.hypot(p[0] - ward.centre[0], p[1] - ward.centre[1]) < FINALIST_APART_METERS)) continue;
        // Later ones cannot catch up with a site already found.
        if (best && ward.score < best.score - 0.05) break;
        tried.push(ward.centre);
        const traced = traceCurtain(land, ward.cells, input.maxCorners ?? 14);
        if (!traced) continue;
        const fitted = fitToBrow(land, input.heightAt, traced, keepShore),
          // A curtain that comes to a point on the ridge the way comes along has no side for a gate there: it gets one.
          door =
            findGate(land, input, fitted, grade) ??
            gateFronts(land, input.heightAt, fitted, grade)
              .map(front => findGate(land, input, front, grade))
              .find(d => d !== undefined);
        if (!door) continue;
        const { ring } = door;
        const within = cellsWithin(land, ring),
          rated = rateWard(land, within, p => pointInPolygon(p, ring), !!input.lowland),
          score =
            rated.score -
            (wardable(rated.measures.innerReliefMeters, within) ? 0 : 0.5) -
            (OFF_CENTRE_COST * Math.hypot(...rated.centre)) / reachRadius;
        if (!best || score > best.score)
          best = { ...door, wayGrade: rough ? grade : FORT_WAY_GRADE, score, measures: rated.measures };
      }
      return best;
    };
  for (const grade of grades) {
    const flood = floodFromEdge(land, grade);
    let best: NaturalFortSite | undefined;
    for (const share of AREA_SHARES) {
      const site = search(input.areaM2 * share, grade, flood);
      if (site && suitsFort(site, input.lowland)) return site;
      if (site && (!best || site.score > best.score)) best = site;
    }
    if (best) return best;
  }
  return undefined;
}
