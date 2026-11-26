import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import { segmentsIntersect } from "../../geom";
import { rebuildRoadGraph } from "../editing/network";
import { curveSource } from "../editing/paths";
import { containsRegion } from "../geometry/regions";
import { samplePath, simplifyFreehand } from "../geometry/sampling";
import { pathSurface } from "../geometry/surfaces";
import { allVectorWater } from "../geometry/water";
import { reliefHeightFunction } from "../relief";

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

/**
 * A cart road from `from` to `to` on the lattice: each step's cost is its length, more where it climbs near the
 * limit, and a step steeper than the limit is not taken. Undefined when no such way exists.
 */
export function gradedRoute(
  from: Point,
  to: Point,
  heightAt: (p: Point) => number,
  blocked: (p: Point) => boolean,
  crosses: (a: Point, b: Point) => boolean,
  half: number,
  limit = CART_GRADE,
  CELL_METERS = 8
): Point[] | undefined {
  const n = Math.floor((2 * half) / CELL_METERS) + 1,
    origin = -half,
    index = (x: number, y: number) => y * n + x,
    pointOf = (x: number, y: number): Point => [origin + x * CELL_METERS, origin + y * CELL_METERS],
    cellOf = (p: Point): [number, number] => [
      Math.min(n - 1, Math.max(0, Math.round((p[0] - origin) / CELL_METERS))),
      Math.min(n - 1, Math.max(0, Math.round((p[1] - origin) / CELL_METERS)))
    ];
  const heights = new Float32Array(n * n),
    walls = new Uint8Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const p = pointOf(x, y);
      heights[index(x, y)] = heightAt(p);
      walls[index(x, y)] = blocked(p) ? 1 : 0;
    }
  const [sx, sy] = cellOf(from),
    [tx, ty] = cellOf(to),
    goal = index(tx, ty);
  walls[index(sx, sy)] = 0;
  walls[goal] = 0;
  // A state is a cell and the heading it was entered by; each step turns at most 90°, so a hairpin is two right-angle
  // bends a lattice step apart, with room between its legs for the road's width.
  const H = MOVES.length,
    cost = new Float32Array(n * n * H).fill(Number.POSITIVE_INFINITY),
    previous = new Int32Array(n * n * H).fill(-1),
    done = new Uint8Array(n * n * H),
    heap = new Heap(),
    guess = (x: number, y: number) => Math.hypot(x - tx, y - ty) * CELL_METERS;
  for (let h = 0; h < H; h++) {
    const state = index(sx, sy) * H + h;
    cost[state] = 0;
    heap.push(state, guess(sx, sy));
  }
  let reached = -1;
  for (let current = heap.pop(); current !== undefined; current = heap.pop()) {
    if (done[current]) continue;
    done[current] = 1;
    const cell = Math.floor(current / H),
      heading = current % H;
    if (cell === goal) {
      reached = current;
      break;
    }
    const cx = cell % n,
      cy = Math.floor(cell / n);
    for (const turn of TURNS) {
      const h = (heading + turn + H) % H,
        [dx, dy] = MOVES[h],
        x = cx + dx,
        y = cy + dy;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const next = index(x, y),
        state = next * H + h;
      if (done[state] || walls[next]) continue;
      const length = Math.hypot(dx, dy) * CELL_METERS,
        grade = Math.abs(heights[next] - heights[cell]) / length;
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
    cells.push(pointOf(cell % n, Math.floor(cell / n)));
  }
  cells.reverse();
  cells[0] = from;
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
export function rerouteApproachesOnRelief(
  doc: VectorCityDocument,
  /** Near the town the approach keeps its straight line: its roadside is where the town grows (gate ribbons). */
  keepMeters: number
): string[] {
  const relief = doc.environment?.relief,
    site = doc.site;
  if (!relief || !site) return [];
  const heightAt = reliefHeightFunction(relief),
    water = allVectorWater(doc),
    rivers = Object.values(doc.paths)
      .filter(p => p.role === "river")
      .map(p => samplePath(p).map(s => s.point)),
    crosses = (a: Point, b: Point) =>
      rivers.some(line => line.slice(1).some((q, k) => segmentsIntersect(a, b, line[k], q))),
    half = doc.frame.extentMeters / 2,
    relaid: string[] = [];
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
      const route = gradedRoute(from, to, heightAt, p => containsRegion(water, p), crosses, half, CART_GRADE, cell);
      if (!route || route.length < 2) continue;
      path.source = curveSource(
        roundCorners([...simplifyFreehand(route, cell * 0.6).slice(0, -1), ...kept], cell),
        "polyline",
        false
      );
      try {
        pathSurface(path);
        path.revision++;
        relaid.push(path.id);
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
