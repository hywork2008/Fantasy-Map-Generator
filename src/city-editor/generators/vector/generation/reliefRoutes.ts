import { segmentsIntersect } from "@/city-editor/generators/geom";
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorGroundNow } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * Approach roads on natural relief (docs/plan/ce-meshless-natural-relief.md §6.3): a road climbing more steeply than a
 * cart can take is re-laid by a grade-costed search, so it winds up the slope, turning in hairpins where it must,
 * instead of running straight up and down the hill.
 */

/** Steepest grade a cart road takes (Lawton 2004; ce-terrain-grading-layer.md §3.4). */
export const CART_GRADE = 0.1;
/** A straight approach steeper than this somewhere along it is re-laid. */
const REROUTE_GRADE = CART_GRADE * 1.15;
const STEP_METERS = 6;
/** The widest margin a later step keeps off a road's sides (bastions' and reservations' clearances). */
const ROAD_SIDE_MARGIN_METERS = 3;
/** Heading changes a step may take: up to 90° either way. */
const TURNS = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
/** A bend's step may climb this many times the cart grade: the hairpin, levelled out by its retaining walls. */
const HAIRPIN_GRADE_FACTOR = 4;
/** What a hairpin's steep step costs, in lengths of road: enough that a road winds rather than climbs by hairpins. */
const HAIRPIN_PENALTY = 40;

const MOVES: Point[] = [
  [1, 0],
  [2, 1],
  [1, 1],
  [1, 2],
  [0, 1],
  [-1, 2],
  [-1, 1],
  [-2, 1],
  [-1, 0],
  [-2, -1],
  [-1, -1],
  [-1, -2],
  [0, -1],
  [1, -2],
  [1, -1],
  [2, -1]
];

/** Bins of the rivers' segments: a lattice step is tested only against the segments near it. */
const RIVER_BIN_METERS = 32;

/** The bins a segment's bounding box covers. */
function binsOf(a: Point, b: Point): string[] {
  const keys: string[] = [],
    x1 = Math.floor(Math.max(a[0], b[0]) / RIVER_BIN_METERS),
    y1 = Math.floor(Math.max(a[1], b[1]) / RIVER_BIN_METERS);
  for (let x = Math.floor(Math.min(a[0], b[0]) / RIVER_BIN_METERS); x <= x1; x++)
    for (let y = Math.floor(Math.min(a[1], b[1]) / RIVER_BIN_METERS); y <= y1; y++) keys.push(`${x},${y}`);
  return keys;
}

/** Whether a straight step crosses one of the given polylines; 32 m bins keep each test local. */
export function segmentCrossingIndex(lines: Point[][]): (a: Point, b: Point) => boolean {
  const bins = new Map<string, [Point, Point][]>();
  for (const line of lines)
    for (let k = 1; k < line.length; k++)
      for (const key of binsOf(line[k - 1], line[k])) {
        const list = bins.get(key) ?? [];
        list.push([line[k - 1], line[k]]);
        bins.set(key, list);
      }
  return (a, b) => binsOf(a, b).some(key => bins.get(key)?.some(([c, d]) => segmentsIntersect(a, b, c, d)));
}

/**
 * A standalone town's approach leaves its map anywhere along the frame's edge near where its site drew it: the road
 * takes the easy way down the hill, as up a valley, rather than the line the site happened to draw (P8h).
 */
const EDGE_SLIDE_METERS = 220;
/** What each metre the road's end moves along the edge costs, in metres of road: the drawn end is kept when it is as good. */
const EDGE_SLIDE_COST = 0.5;

/** Points along the frame's edge within EDGE_SLIDE_METERS of `end`, when `end` lies on that edge. */
function edgeStarts(end: Point, half: number, step: number): { point: Point; cost: number }[] {
  const on = Math.abs(Math.abs(end[0]) - half) < 1 || Math.abs(Math.abs(end[1]) - half) < 1;
  if (!on) return [];
  // The edge as one loop, measured anticlockwise from the south-west corner.
  const side = 2 * half,
    loop = 4 * side,
    along = (p: Point) =>
      Math.abs(p[1] + half) < 1
        ? p[0] + half
        : Math.abs(p[0] - half) < 1
          ? side + p[1] + half
          : Math.abs(p[1] - half) < 1
            ? 2 * side + half - p[0]
            : 3 * side + half - p[1],
    pointAt = (t: number): Point => {
      const u = ((t % loop) + loop) % loop;
      if (u < side) return [-half + u, -half];
      if (u < 2 * side) return [half, -half + u - side];
      if (u < 3 * side) return [half - (u - 2 * side), half];
      return [-half, half - (u - 3 * side)];
    },
    t0 = along(end),
    out: { point: Point; cost: number }[] = [];
  for (let d = step; d <= EDGE_SLIDE_METERS; d += step)
    for (const t of [t0 - d, t0 + d]) out.push({ point: pointAt(t), cost: d * EDGE_SLIDE_COST });
  return out;
}

/** Steepest grade between 6 m stations along a line. */
function steepest(line: Point[], heightAt: (p: Point) => number): number {
  let worst = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]),
      steps = Math.max(1, Math.ceil(length / STEP_METERS));
    let previous = heightAt(a);
    for (let s = 1; s <= steps; s++) {
      const h = heightAt([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
      worst = Math.max(worst, Math.abs(h - previous) / (length / steps));
      previous = h;
    }
  }
  return worst;
}

class Heap {
  private items: { i: number; f: number }[] = [];
  push(i: number, f: number) {
    const a = this.items;
    a.push({ i, f });
    let k = a.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (a[p].f <= a[k].f) break;
      [a[p], a[k]] = [a[k], a[p]];
      k = p;
    }
  }
  pop(): number | undefined {
    const a = this.items;
    if (!a.length) return undefined;
    const top = a[0].i,
      last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1,
          r = l + 1;
        let m = k;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === k) break;
        [a[m], a[k]] = [a[k], a[m]];
        k = m;
      }
    }
    return top;
  }
}

export interface GradedRouteOptions {
  /** Local search bounding box [minX, minY, maxX, maxY] clamped to [-half, +half]. */
  bounds?: readonly [number, number, number, number];
  /** Maximum A* state expansions before aborting an unroutable search. */
  maxExpansions?: number;
}

/**
 * A cart road from `from` to `to` on a local lattice window: each step's cost is its length, more where it climbs near
 * the limit, and a step steeper than the limit is not taken. Undefined when no such way exists.
 */
export function gradedRoute(
  from: Point,
  to: Point,
  heightAt: (p: Point) => number,
  blocked: (p: Point) => boolean,
  crosses: (a: Point, b: Point) => boolean,
  half: number,
  limit = CART_GRADE,
  CELL_METERS = 8,
  /** Other places the road may start from instead of `from`, each at a cost in metres of road. */
  starts: readonly { point: Point; cost: number }[] = [],
  options?: GradedRouteOptions
): Point[] | undefined {
  let rawMinX = Math.min(from[0], to[0]);
  let rawMinY = Math.min(from[1], to[1]);
  let rawMaxX = Math.max(from[0], to[0]);
  let rawMaxY = Math.max(from[1], to[1]);
  for (const s of starts) {
    if (s.point[0] < rawMinX) rawMinX = s.point[0];
    if (s.point[1] < rawMinY) rawMinY = s.point[1];
    if (s.point[0] > rawMaxX) rawMaxX = s.point[0];
    if (s.point[1] > rawMaxY) rawMaxY = s.point[1];
  }
  if (options?.bounds) {
    rawMinX = Math.min(rawMinX, options.bounds[0]);
    rawMinY = Math.min(rawMinY, options.bounds[1]);
    rawMaxX = Math.max(rawMaxX, options.bounds[2]);
    rawMaxY = Math.max(rawMaxY, options.bounds[3]);
  } else {
    const pad = Math.max(250, Math.hypot(to[0] - from[0], to[1] - from[1]) * 1.15);
    rawMinX -= pad;
    rawMinY -= pad;
    rawMaxX += pad;
    rawMaxY += pad;
  }

  const fullN = Math.floor((2 * half) / CELL_METERS) + 1;
  const ix0 = Math.max(0, Math.min(fullN - 2, Math.floor((rawMinX + half) / CELL_METERS)));
  const iy0 = Math.max(0, Math.min(fullN - 2, Math.floor((rawMinY + half) / CELL_METERS)));
  const ix1 = Math.max(ix0 + 1, Math.min(fullN - 1, Math.ceil((rawMaxX + half) / CELL_METERS)));
  const iy1 = Math.max(iy0 + 1, Math.min(fullN - 1, Math.ceil((rawMaxY + half) / CELL_METERS)));

  const nx = ix1 - ix0 + 1,
    ny = iy1 - iy0 + 1,
    originX = -half + ix0 * CELL_METERS,
    originY = -half + iy0 * CELL_METERS,
    index = (x: number, y: number) => y * nx + x,
    pointOf = (x: number, y: number): Point => [originX + x * CELL_METERS, originY + y * CELL_METERS],
    cellOf = (p: Point): [number, number] => [
      Math.min(nx - 1, Math.max(0, Math.round((p[0] - originX) / CELL_METERS))),
      Math.min(ny - 1, Math.max(0, Math.round((p[1] - originY) / CELL_METERS)))
    ];

  const cellCount = nx * ny,
    heights = new Float32Array(cellCount).fill(Number.NaN),
    // 0 = unknown, 1 = open, 2 = blocked
    walls = new Uint8Array(cellCount);
  const heightOf = (cell: number, x: number, y: number): number => {
    let h = heights[cell];
    if (Number.isNaN(h)) {
      h = heightAt(pointOf(x, y));
      heights[cell] = h;
    }
    return h;
  };
  const isBlocked = (cell: number, x: number, y: number): boolean => {
    let w = walls[cell];
    if (w === 0) {
      w = blocked(pointOf(x, y)) ? 2 : 1;
      walls[cell] = w;
    }
    return w === 2;
  };

  const [tx, ty] = cellOf(to),
    goal = index(tx, ty),
    [fx, fy] = cellOf(from),
    fromCell = index(fx, fy),
    origins = new Map<number, { point: Point; cost: number }>();
  walls[fromCell] = 1;
  for (const start of [{ point: from, cost: 0 }, ...starts]) {
    const [x, y] = cellOf(start.point),
      cell = index(x, y);
    if (cell !== fromCell && isBlocked(cell, x, y)) continue;
    if ((origins.get(cell)?.cost ?? Number.POSITIVE_INFINITY) > start.cost) origins.set(cell, start);
  }
  walls[goal] = 1;

  // A state is a cell and the heading it was entered by; each step turns at most 90°, so a hairpin is two right-angle
  // bends a lattice step apart, with room between its legs for the road's width.
  const H = MOVES.length,
    cost = new Float32Array(cellCount * H).fill(Number.POSITIVE_INFINITY),
    previous = new Int32Array(cellCount * H).fill(-1),
    done = new Uint8Array(cellCount * H),
    heap = new Heap(),
    guess = (x: number, y: number) => Math.hypot(x - tx, y - ty) * CELL_METERS,
    maxExpansions = options?.maxExpansions ?? cellCount * H;
  for (const [cell, start] of origins)
    for (let h = 0; h < H; h++) {
      const state = cell * H + h;
      cost[state] = start.cost;
      heap.push(state, start.cost + guess(cell % nx, Math.floor(cell / nx)));
    }
  let reached = -1,
    expansions = 0;
  for (let current = heap.pop(); current !== undefined; current = heap.pop()) {
    if (done[current]) continue;
    done[current] = 1;
    if (++expansions > maxExpansions) break;
    const cell = Math.floor(current / H),
      heading = current % H;
    if (cell === goal) {
      reached = current;
      break;
    }
    const cx = cell % nx,
      cy = Math.floor(cell / nx),
      ch = heightOf(cell, cx, cy);
    for (const turn of TURNS) {
      const h = (heading + turn + H) % H,
        [dx, dy] = MOVES[h],
        x = cx + dx,
        y = cy + dy;
      if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
      const next = index(x, y),
        state = next * H + h;
      if (done[state] || isBlocked(next, x, y)) continue;
      const length = Math.hypot(dx, dy) * CELL_METERS,
        grade = Math.abs(heightOf(next, x, y) - ch) / length;
      // A sharp bend's own step may cross the fall line (the hairpin's turn, built up on its outer side); any other step
      // keeps to the cart's grade.
      if (grade > (Math.abs(turn) >= 3 ? limit * HAIRPIN_GRADE_FACTOR : limit)) continue;
      if (crosses(pointOf(cx, cy), pointOf(x, y))) continue;
      const c =
        cost[current] +
        length *
          (1 +
            (2 * Math.min(grade, limit) ** 2) / limit ** 2 +
            0.15 * Math.abs(turn) +
            (grade > limit ? HAIRPIN_PENALTY : 0));
      if (c < cost[state]) {
        cost[state] = c;
        previous[state] = current;
        heap.push(state, c + guess(x, y));
      }
    }
  }
  if (reached < 0) return undefined;
  const cells: Point[] = [];
  for (let k = reached; k !== -1; k = previous[k]) {
    const cell = Math.floor(k / H);
    cells.push(pointOf(cell % nx, Math.floor(cell / nx)));
  }
  cells.reverse();
  let first = reached;
  while (previous[first] !== -1) first = previous[first];
  cells[0] = origins.get(Math.floor(first / H))!.point;
  cells[cells.length - 1] = to;
  return cells;
}

/**
 * Round every corner with an arc of up to `radius`, smaller where the legs are short, so a hairpin becomes a bend
 * the road's ribbon can follow (a cart's turn needs about 12 m; the lattice's hairpins give less).
 */
export function roundCorners(points: Point[], radius: number): Point[] {
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1],
      la = Math.hypot(b[0] - a[0], b[1] - a[1]),
      lc = Math.hypot(c[0] - b[0], c[1] - b[1]),
      u: Point = [(b[0] - a[0]) / la, (b[1] - a[1]) / la],
      v: Point = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc],
      turn = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    if (turn < 0.05) {
      out.push(b);
      continue;
    }
    const tan = Math.tan(turn / 2),
      r = Math.min(radius, Math.min(la, lc) / 2 / tan),
      d = r * tan,
      start: Point = [b[0] - u[0] * d, b[1] - u[1] * d],
      left = u[0] * v[1] - u[1] * v[0] > 0 ? 1 : -1,
      centre: Point = [start[0] - u[1] * r * left, start[1] + u[0] * r * left],
      from = Math.atan2(start[1] - centre[1], start[0] - centre[0]),
      steps = Math.max(2, Math.ceil(turn / (Math.PI / 12)));
    for (let k = 0; k <= steps; k++) {
      const angle = from + left * turn * (k / steps);
      out.push([centre[0] + Math.cos(angle) * r, centre[1] + Math.sin(angle) * r]);
    }
  }
  out.push(points[points.length - 1]);
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.05);
}

/**
 * Re-lay a standalone town's approach roads that climb too steeply for carts (§6.3). The road keeps its two ends; a
 * road crossing a river keeps its straight line, so its bridge stays where the site put it. Returns the ids re-laid.
 */
/** Re-laid approaches keep this far apart within APPROACH_APART_REACH of the kept stretch's length from the centre. */
const APPROACH_APART_METERS = 30;
const APPROACH_APART_REACH = 1.3;

export function rerouteApproachesOnRelief(
  doc: VectorCityDocument,
  /** Near the town the approach keeps its straight line: its roadside is where the town grows (gate ribbons). */
  keepMeters: number
): string[] {
  const relief = doc.environment?.relief,
    site = doc.site;
  if (!relief || !site) return [];
  // The finished ground: a river's valley, cut deep through a high dome, is the low way out of the town (P8h).
  const heightAt = vectorGroundNow(doc),
    water = allVectorWater(doc),
    rivers = Object.values(doc.paths)
      .filter(p => p.role === "river")
      .map(p => samplePath(p).map(s => s.point)),
    crosses = segmentCrossingIndex(rivers),
    half = doc.frame.extentMeters / 2,
    relaid: string[] = [],
    /** The re-laid ways so far, near the town: another approach keeps apart from them (P8i-2). */
    laidNear: Point[][] = [],
    center = site.center,
    nearTown = (p: Point) => Math.hypot(p[0] - center[0], p[1] - center[1]) <= keepMeters * APPROACH_APART_REACH;
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "road" || path.origin !== "imported") continue;
    const line = samplePath(path).map(s => s.point);
    if (line.length < 2 || steepest(line, heightAt) <= REROUTE_GRADE) continue;
    if (line.slice(1).some((b, k) => crosses(line[k], b))) continue;
    // The straight stretch the town grows along is kept; the way beyond it is re-laid.
    const total = line.slice(1).reduce((n, b, k) => n + Math.hypot(b[0] - line[k][0], b[1] - line[k][1]), 0),
      keep = Math.min(keepMeters, total * 0.6);
    let walked = 0,
      cut = line.length - 1;
    for (let k = line.length - 1; k > 0 && walked < keep; k--) {
      walked += Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
      cut = k - 1;
    }
    const over = walked - keep,
      a = line[cut],
      b = line[cut + 1],
      span = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      join: Point = [a[0] + ((b[0] - a[0]) * over) / span, a[1] + ((b[1] - a[1]) * over) / span],
      kept = [join, ...line.slice(cut + 1)],
      from = line[0],
      to = join,
      before = path.source;
    if (steepest(line.slice(0, cut + 1).concat([join]), heightAt) <= REROUTE_GRADE) continue;
    // A lattice fine enough to find the way, then coarser ones whose hairpins leave room for the road's width.
    for (const cell of [8, 12, 16]) {
      const starts = edgeStarts(from, half, cell);
      const pts = [from, to, ...starts.map(s => s.point)];
      const pad = Math.max(180, Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.45);
      const bounds: [number, number, number, number] = [
        Math.max(-half, Math.min(...pts.map(p => p[0])) - pad),
        Math.max(-half, Math.min(...pts.map(p => p[1])) - pad),
        Math.min(half, Math.max(...pts.map(p => p[0])) + pad),
        Math.min(half, Math.max(...pts.map(p => p[1])) + pad)
      ];
      const localWater = water.filter(w => {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        for (const p of w.outer) {
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[1] > maxY) maxY = p[1];
        }
        return maxX >= bounds[0] && minX <= bounds[2] && maxY >= bounds[1] && minY <= bounds[3];
      });
      const route = gradedRoute(
        from,
        to,
        heightAt,
        p => containsRegion(localWater, p),
        crosses,
        half,
        CART_GRADE,
        cell,
        starts,
        { bounds, maxExpansions: 30_000 }
      );
      if (!route || route.length < 2) continue;
      // Approaches that wind into one another near the town would enter it through one gap in its wall: the way
      // stays straight instead (steep, but its own).
      if (
        route.some(
          p =>
            nearTown(p) &&
            laidNear.some(line => line.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < APPROACH_APART_METERS))
        )
      )
        continue;
      path.source = curveSource(
        roundCorners([...simplifyFreehand(route, cell * 0.6).slice(0, -1), ...kept], cell),
        "polyline",
        false
      );
      try {
        pathSurface(path);
        // Wider too: reservations keep a margin off a road's sides, and a bend tighter than that would fold it.
        pathSurface({
          ...path,
          width: {
            ...path.width,
            leftMeters: path.width.leftMeters + ROAD_SIDE_MARGIN_METERS,
            rightMeters: path.width.rightMeters + ROAD_SIDE_MARGIN_METERS
          }
        });
        path.revision++;
        relaid.push(path.id);
        laidNear.push(route.filter(nearTown));
        break;
      } catch {
        path.source = before;
      }
    }
  }
  if (!relaid.length) return relaid;
  const ids = new Set(relaid);
  site.fixedPaths = site.fixedPaths.map(p => (ids.has(p.id) ? structuredClone(doc.paths[p.id]) : p));
  // The graph keeps its nodes; those on a re-laid road's old segments are laid again on its new ones.
  const { nodes, edges } = doc.connections;
  for (const [id, node] of Object.entries(nodes)) {
    node.anchors = node.anchors.filter(a => !ids.has(a.pathId));
    if (!node.anchors.length) delete nodes[id];
  }
  for (const [id, edge] of Object.entries(edges)) if (ids.has(edge.pathId)) delete edges[id];
  rebuildRoadGraph(doc);
  return relaid;
}
