/**
 * The land round a fort read on a lattice, and the ways a cart takes over it (docs/plan/ce-meshless-natural-fort-
 * terrain.md §3, §6): a highway keeps to an easy grade, and the castle's own approach climbs from it to the gate,
 * never down again. Nothing here changes the ground.
 */
import { Heap } from "@/city-editor/generators/vector/geometry/heap";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { roundCorners } from "./reliefRoutes";

/** The land is read this finely; the ways over it are searched on every second point. */
const LAND_STEP_METERS = 5;
/** Steepest grades (§6.1), and what they are searched under: the finished road's cut and fill take up the rest. */
export const FORT_WAY_GRADE = 0.15;
export const FORT_ROAD_GRADE = 0.1;
export const WAY_SEARCH_GRADE = 0.14;
const ROAD_SEARCH_GRADE = 0.09;
/** An approach may dip this much, as a grade, on its way up: the roadbed is laid over it. */
const WAY_DIP_GRADE = 0.02;
/** Roads keep this far off water. */
export const WAY_WATER_METERS = 8;
/** What a turn costs, in metres of road, by its angle in quarter turns; a sharper one than a right angle is none. */
const TURN_COST_METERS = 14;

export interface FortLand {
  half: number;
  step: number;
  n: number;
  z: Float64Array;
  slope: Float64Array;
  /** Distance to the nearest water, metres. */
  shore: Float64Array;
}

/** A place a road may cross a river on a bridge, square to it: from bank to bank. */
export interface FortCrossing {
  riverId: string;
  at: Point;
  halfWaterMeters: number;
  from: Point;
  to: Point;
}

const DIAGONAL = Math.SQRT2;

/**
 * `pointInPolygon` for the points of one row, asked from left to right: the ring's crossings of the row are found
 * once, not at every point. Undefined where the ring does not cross the row.
 */
function rowInside(ring: readonly Point[], y: number): ((x: number) => boolean) | undefined {
  const crossings: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    if (yi > y !== yj > y) crossings.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
  }
  if (!crossings.length) return undefined;
  crossings.sort((a, b) => a - b);
  let passed = 0;
  return x => {
    while (passed < crossings.length && crossings[passed] <= x) passed++;
    return (crossings.length - passed) % 2 === 1;
  };
}

export function readFortLand(
  heightAt: (p: Point) => number,
  wetAt: (p: Point) => boolean,
  extentMeters: number,
  /** Exact water polygons (`allVectorWater`) so narrow channels and surveyed water never slip between 5 m lattice samples. */
  waterPolygons?: readonly VectorPolygon[]
): FortLand {
  const half = extentMeters / 2,
    // Every second point is the ways' lattice, which has a point on each edge of the frame.
    n = 4 * Math.round(extentMeters / LAND_STEP_METERS / 4) + 1,
    step = extentMeters / (n - 1),
    z = new Float64Array(n * n),
    slope = new Float64Array(n * n),
    shore = new Float64Array(n * n).fill(1e9);
  for (let r = 0; r < n; r++)
    for (let q = 0; q < n; q++) {
      const p: Point = [-half + q * step, -half + r * step];
      z[r * n + q] = heightAt(p);
      if (wetAt(p)) shore[r * n + q] = 0;
    }
  if (waterPolygons?.length) {
    const clamp = (v: number) => Math.max(0, Math.min(n - 1, v));
    for (const poly of waterPolygons) {
      if (poly.outer.length < 3) continue;
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const [x, y] of poly.outer) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      if (maxX < -half || minX > half || maxY < -half || minY > half) continue;
      const q0 = clamp(Math.floor((minX + half) / step)),
        q1 = clamp(Math.ceil((maxX + half) / step)),
        r0 = clamp(Math.floor((minY + half) / step)),
        r1 = clamp(Math.ceil((maxY + half) / step));
      for (let r = r0; r <= r1; r++) {
        const y = -half + r * step,
          inOuter = rowInside(poly.outer, y);
        if (!inOuter) continue;
        const inHoles = poly.holes.flatMap(hole => rowInside(hole, y) ?? []);
        for (let q = q0; q <= q1; q++) {
          const x = -half + q * step;
          // Every row test is asked at each point: they walk along the row.
          let wet = inOuter(x);
          for (const inHole of inHoles) if (inHole(x)) wet = false;
          if (wet) shore[r * n + q] = 0;
        }
      }
      for (const ring of [poly.outer, ...poly.holes]) {
        for (let k = 0; k < ring.length; k++) {
          const a = ring[k],
            b = ring[(k + 1) % ring.length],
            eMinX = Math.min(a[0], b[0]) - step,
            eMaxX = Math.max(a[0], b[0]) + step,
            eMinY = Math.min(a[1], b[1]) - step,
            eMaxY = Math.max(a[1], b[1]) + step;
          if (eMaxX < -half || eMinX > half || eMaxY < -half || eMinY > half) continue;
          const eq0 = clamp(Math.floor((eMinX + half) / step)),
            eq1 = clamp(Math.ceil((eMaxX + half) / step)),
            er0 = clamp(Math.floor((eMinY + half) / step)),
            er1 = clamp(Math.ceil((eMaxY + half) / step));
          for (let r = er0; r <= er1; r++)
            for (let q = eq0; q <= eq1; q++) {
              const i = r * n + q;
              if (shore[i] === 0) continue;
              const d = pointSegmentDistance([-half + q * step, -half + r * step], a, b);
              if (d < shore[i]) shore[i] = d;
            }
        }
      }
    }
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

export const pointOf = (land: FortLand, i: number): Point => [
  -land.half + (i % land.n) * land.step,
  -land.half + Math.floor(i / land.n) * land.step
];
export const cellAt = (land: FortLand, p: Point): number => {
  const c = (v: number) => Math.max(0, Math.min(land.n - 1, Math.round((v + land.half) / land.step)));
  return c(p[1]) * land.n + c(p[0]);
};
/** The nearest point of the ways' lattice. */
const wayCellAt = (land: FortLand, p: Point): number => {
  const c = (v: number) => 2 * Math.max(0, Math.min((land.n - 1) / 2, Math.round((v + land.half) / land.step / 2)));
  return c(p[1]) * land.n + c(p[0]);
};

/** The ways' sixteen moves, in cells of the land. */
const MOVES: Point[] = [];
for (let dq = -2; dq <= 2; dq++) for (let dr = -2; dr <= 2; dr++) if (dq % 2 || dr % 2) MOVES.push([2 * dq, 2 * dr]);

export interface WayFlood {
  /** Per state: a highway's at a cell, then the approach's at the same cells. */
  cost: Float64Array;
  /** The state before, toward the sources. */
  next: Int32Array;
  cells: number;
}

export interface WayFloodOptions {
  /** Where the ways start, each at a cost in metres of road; the frame's whole edge unless given. */
  sources?: readonly { cell: number; cost: number }[];
  blocked?: Uint8Array;
  crossings?: readonly FortCrossing[];
  /** The approach is searched too, from any point of a highway up; its steepest grade. */
  approachGrade?: number;
  roadGrade?: number;
}

/** Every dry, open edge point of the frame, as sources. */
export function edgeCells(land: FortLand): number[] {
  const { n } = land,
    out = new Set<number>();
  for (let k = 0; k < n; k += 2) for (const i of [k, (n - 1) * n + k, k * n, k * n + n - 1]) out.add(i);
  return [...out];
}

/** The easiest ways from the sources to every point of the land a cart reaches. */
export function floodWays(land: FortLand, options: WayFloodOptions = {}): WayFlood {
  const { n, z, shore, step } = land,
    cells = n * n,
    { blocked, approachGrade, roadGrade = ROAD_SEARCH_GRADE } = options,
    cost = new Float64Array(2 * cells).fill(Infinity),
    next = new Int32Array(2 * cells).fill(-1),
    done = new Uint8Array(2 * cells),
    queue = new Heap(),
    open = (i: number) => shore[i] >= WAY_WATER_METERS && !blocked?.[i],
    bridges = new Map<number, { to: number; cost: number }[]>();
  for (const c of options.crossings ?? []) {
    const a = wayCellAt(land, c.from),
      b = wayCellAt(land, c.to),
      price = BRIDGE_COST_METERS + 2 * Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1]);
    if (a === b || !open(a) || !open(b)) continue;
    for (const [i, j] of [
      [a, b],
      [b, a]
    ])
      bridges.set(i, [...(bridges.get(i) ?? []), { to: j, cost: price }]);
  }
  for (const { cell, cost: c } of options.sources ?? edgeCells(land).map(cell => ({ cell, cost: 0 })))
    if ((options.sources || open(cell)) && c < cost[cell]) {
      cost[cell] = c;
      queue.push(cell, c);
    }
  for (let s = queue.pop(); s !== undefined; s = queue.pop()) {
    if (done[s]) continue;
    done[s] = 1;
    const approach = s >= cells,
      i = approach ? s - cells : s,
      q = i % n,
      r = (i - q) / n;
    if (!approach && approachGrade !== undefined && cost[s] < cost[s + cells]) {
      cost[s + cells] = cost[s];
      next[s + cells] = s;
      queue.push(s + cells, cost[s]);
    }
    // The move that led here, past a change from highway to approach at one point.
    let from = next[s];
    if (from >= 0 && from % cells === i) from = next[from];
    const back = from >= 0 ? from % cells : -1,
      hq = back >= 0 ? q - (back % n) : 0,
      hr = back >= 0 ? r - Math.floor(back / n) : 0,
      heading = Math.hypot(hq, hr);
    for (const [dq, dr] of MOVES) {
      const q1 = q + dq,
        r1 = r + dr;
      if (q1 < 0 || r1 < 0 || q1 >= n || r1 >= n) continue;
      const j = r1 * n + q1,
        t = approach ? j + cells : j;
      if (done[t] || !open(j)) continue;
      const length = Math.hypot(dq, dr),
        cosine = heading ? (dq * hq + dr * hr) / (length * heading) : 1;
      if (cosine < -0.01) continue;
      const run = length * step,
        rise = (z[j] - z[i]) / run,
        limit = approach ? approachGrade! : roadGrade;
      if (Math.abs(rise) > limit || (approach && rise < -WAY_DIP_GRADE)) continue;
      const c =
        cost[s] +
        run * (1 + 1.5 * (rise / limit) ** 2 + (approach && rise < 0 ? 3 : 0)) +
        (1 - cosine) * TURN_COST_METERS;
      if (c >= cost[t]) continue;
      // The step's own middle: no gully, bank or stream between its ends.
      const mid = (r + dr / 2) * n + q + dq / 2;
      if (!open(mid) || Math.abs(z[mid] - (z[i] + z[j]) / 2) > (limit * run) / 4 + 0.4) continue;
      cost[t] = c;
      next[t] = s;
      queue.push(t, c);
    }
    if (approach) continue;
    for (const bridge of bridges.get(i) ?? []) {
      const c = cost[s] + bridge.cost;
      if (done[bridge.to] || c >= cost[bridge.to]) continue;
      cost[bridge.to] = c;
      next[bridge.to] = s;
      queue.push(bridge.to, c);
    }
  }
  return { cost, next, cells };
}

/** A bridge is worth this long a way round. */
const BRIDGE_COST_METERS = 250;

/** The cells from a state back to its source, and where along them the approach hands over to the highway. */
export function traceWay(flood: WayFlood, state: number): { cells: number[]; foot: number } {
  const cells: number[] = [];
  let foot = 0;
  for (let s = state; s >= 0; s = flood.next[s]) {
    const cell = s % flood.cells;
    if (cells.at(-1) !== cell) cells.push(cell);
    if (s >= flood.cells) foot = cells.length - 1;
  }
  return { cells, foot };
}

/** Whether the straight line from `a` to `b` is dry, open and nowhere steeper than `grade` over any ten metres. */
export function easyLine(
  land: FortLand,
  heightAt: (p: Point) => number,
  a: Point,
  b: Point,
  grade: number,
  /** `down`: the line leads down from a castle, and may climb no more than an approach's dip. */
  options: { blocked?: Uint8Array; down?: boolean } = {}
): boolean {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]),
    k = Math.max(1, Math.ceil(length / 5)),
    heights: number[] = [];
  for (let j = 0; j <= k; j++) {
    const p: Point = [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k],
      cell = cellAt(land, p);
    if (land.shore[cell] < WAY_WATER_METERS - land.step || options.blocked?.[cell]) return false;
    heights.push(heightAt(p));
  }
  const span = Math.min(2, k),
    run = (span * length) / k;
  for (let j = span; j <= k; j++) {
    const climb = heights[j] - heights[j - span];
    if (Math.abs(climb) > grade * run || (options.down && climb > (WAY_DIP_GRADE + 0.02) * run)) return false;
  }
  return true;
}

/** A lattice way drawn straight where the ground lets it, its corners rounded where they still keep the grade. */
export function easeWay(
  land: FortLand,
  heightAt: (p: Point) => number,
  line: readonly Point[],
  grade: number,
  options: { blocked?: Uint8Array; down?: boolean } = {}
): Point[] {
  const out: Point[] = [line[0]];
  for (let i = 0; i < line.length - 1; ) {
    let j = Math.min(line.length - 1, i + 10);
    while (j > i + 1 && !easyLine(land, heightAt, line[i], line[j], grade, options)) j--;
    out.push(line[j]);
    i = j;
  }
  // Each corner as wide a bend as its ground allows, taking at most half of the legs either side.
  const round: Point[] = [out[0]];
  for (let i = 1; i < out.length - 1; i++) {
    const half = (p: Point): Point => [(p[0] + out[i][0]) / 2, (p[1] + out[i][1]) / 2],
      legs = [half(out[i - 1]), out[i], half(out[i + 1])];
    let bend = roundCorners(legs, BEND_RADII_METERS.at(-1)!);
    for (const radius of BEND_RADII_METERS) {
      const arc = roundCorners(legs, radius);
      if (!arc.slice(1).every((p, k) => easyLine(land, heightAt, arc[k], p, grade * 1.1, options))) continue;
      bend = arc;
      break;
    }
    round.push(...bend.slice(1, -1));
  }
  round.push(out.at(-1)!);
  return round.filter((p, i) => i === 0 || Math.hypot(p[0] - round[i - 1][0], p[1] - round[i - 1][1]) > 0.5);
}
const BEND_RADII_METERS = [90, 60, 40, 25, 15, 9, 6];

export interface RoadProfileInput {
  /** The road's points, every few metres, and how far along each lies. */
  stations: readonly { point: Point; at: number }[];
  /** The ground under each. */
  ground: readonly number[];
  /** The steepest the road leaves each station for the next. */
  grade: (i: number) => number;
  /** The road never climbs from its start: a castle's approach, gate first. */
  down?: boolean;
  /** Levels the road is held to, by station. */
  held?: ReadonlyMap<number, number>;
  cutMeters: (i: number) => number;
  fillMeters: (i: number) => number;
}

/**
 * The road's height at each station (§6.2, 2): within the cut and fill of the ground, no steeper than its grade, and
 * down all the way where asked; as near the ground and as even as that allows. Undefined where no such road is.
 */
export function solveRoadProfile(input: RoadProfileInput): number[] | undefined {
  const { stations, ground, held } = input,
    n = stations.length,
    low = ground.map((g, i) => held?.get(i) ?? g - input.cutMeters(i)),
    high = ground.map((g, i) => held?.get(i) ?? g + input.fillMeters(i)),
    // What the road may fall, and rise, from station i to the next.
    fall = stations.map((s, i) => (i < n - 1 ? input.grade(i) * (stations[i + 1].at - s.at) : 0)),
    rise = fall.map(v => (input.down ? 0 : v));
  // From the start each height some road there can have, then only those the rest of the road can follow.
  for (let i = 1; i < n; i++) {
    low[i] = Math.max(low[i], low[i - 1] - fall[i - 1]);
    high[i] = Math.min(high[i], high[i - 1] + rise[i - 1]);
    if (low[i] > high[i] + 1e-9) return undefined;
  }
  for (let i = n - 2; i >= 0; i--) {
    low[i] = Math.max(low[i], low[i + 1] - rise[i]);
    high[i] = Math.min(high[i], high[i + 1] + fall[i]);
    if (low[i] > high[i] + 1e-9) return undefined;
  }
  const z: number[] = [];
  for (let i = 0; i < n; i++) {
    const lo = i ? Math.max(low[i], z[i - 1] - fall[i - 1]) : low[i],
      hi = i ? Math.min(high[i], z[i - 1] + rise[i - 1]) : high[i];
    z.push(Math.max(lo, Math.min(hi, ground[i])));
  }
  for (let pass = 0; pass < 60; pass++)
    for (let i = 0; i < n; i++) {
      if (held?.has(i)) continue;
      const a = i ? z[i - 1] : z[i],
        b = i < n - 1 ? z[i + 1] : z[i],
        lo = Math.max(low[i], i ? a - fall[i - 1] : -Infinity, i < n - 1 ? b - rise[i] : -Infinity),
        hi = Math.min(high[i], i ? a + rise[i - 1] : Infinity, i < n - 1 ? b + fall[i] : Infinity);
      if (lo <= hi) z[i] = Math.max(lo, Math.min(hi, (a + b + 0.3 * ground[i]) / 2.3));
    }
  return z;
}

/** A highway over the lattice points `cells`, eased between the bridges it crosses rivers by, which stay straight. */
export function highwayLine(
  land: FortLand,
  heightAt: (p: Point) => number,
  start: Point,
  cells: readonly number[],
  options: { crossings?: readonly FortCrossing[]; blocked?: Uint8Array; grade?: number } = {}
): { line: Point[]; crossings: FortCrossing[] } {
  const line: Point[] = [],
    used: FortCrossing[] = [],
    ease = (points: Point[]) =>
      points.length < 2
        ? points
        : easeWay(land, heightAt, points, options.grade ?? ROAD_SEARCH_GRADE, { blocked: options.blocked });
  let stretch: Point[] = [start];
  cells.forEach((cell, i) => {
    const before = cells[i - 1],
      crossing =
        i > 0
          ? options.crossings?.find(c => {
              const a = wayCellAt(land, c.from),
                b = wayCellAt(land, c.to);
              return (a === before && b === cell) || (b === before && a === cell);
            })
          : undefined,
      p = pointOf(land, cell);
    if (!crossing) {
      if (Math.hypot(p[0] - stretch.at(-1)![0], p[1] - stretch.at(-1)![1]) > land.step / 2) stretch.push(p);
      return;
    }
    const onward = wayCellAt(land, crossing.from) === before,
      [near, far] = onward ? [crossing.from, crossing.to] : [crossing.to, crossing.from];
    if (stretch.length > 1) stretch.pop();
    line.push(...ease([...stretch, near]));
    used.push(crossing);
    stretch = [far];
  });
  line.push(...ease(stretch));
  return { line, crossings: used };
}
