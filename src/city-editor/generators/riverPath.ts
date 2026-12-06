// S2 core — walk a river along the Voronoi cell-edge graph (design §4.1): it is
// literally a widened road. The descriptor gives a rough corridor (source → mouth
// + chord); walkGraph turns it into an organic cell-edge polyline whose exact
// route is scattered by the branching. The walk STARTS on land and RUNS TO THE
// SEA: with a coast it aims just past the shoreline and stops at the water's
// edge, ending exactly at the mouth. See docs/city-generator/design.md §4.2.

import FlatQueue from "flatqueue";
import type { Point } from "@/city-editor/types/geometry";
import type { EdgeGraph } from "./edgeGraph";
import { graphEdgeKey, MERGE_QUANTUM, nearestNode, smoothPath, vertexKey } from "./edgeGraph";
import { nearestOnPolyline, pointInPolygon, segmentsIntersect } from "./geom";
import { clampToWindow, walkGraph } from "./graphWalk";
import type { Rng } from "./prng";
import { trimWindowTails } from "./windowPath";

export interface RoutedRiver {
  /** Raw walk — a chain of actual cell-edge vertices (used for classification). */
  edgePoints: Point[];
  /** Mesh path extended to the frame/water for the emitted river feature.
   * Keep the original walk for urban classification and street planning. */
  resolvedEdgePoints: Point[];
  /** `edgePoints` smoothed — the river's drawn / setback centerline. */
  smoothPoints: Point[];
  /**
   * Same length as `edgePoints`: water-clamped `smoothPath` of the walk, before
   * endpoint snaps. Interior vertices are the positions the grid fold writes
   * back onto the matching cell-edge vertices.
   */
  foldedPoints: Point[];
  /** Full width per vertex, resampled from the corridor. */
  widths: number[];
  /** True when the river could not be walked onto the grid (offshore / degenerate). */
  fallback: boolean;
  /** Whether the site permits a road bridge across this physical channel. */
  bridgeAllowed: boolean;
  crossing?: import("@/utils/riverCrossing").RiverCrossingPlan;
}

// Two passes, not three: on the coarse ward-scale grid the walked `edgePoints`
// are already ~one cell apart, so heavier smoothing pulls the drawn centre-line
// too far off the grid (and out into the sea past `trimAtWater`).
const SMOOTH_ITERATIONS = 2;

export function walkRiver(
  graph: EdgeGraph,
  corridor: Point[],
  widths: number[],
  waterPolygon: Point[] | null,
  shoreline: Point[] | null,
  cellSizeMeters: number,
  halfExtentMeters: number,
  rng: Rng,
  bridgeAllowed = true,
  seaVertices?: ReadonlySet<string>,
  blockedEdges?: ReadonlySet<string>
): RoutedRiver {
  const dead: RoutedRiver = {
    edgePoints: [],
    resolvedEdgePoints: [],
    smoothPoints: [],
    foldedPoints: [],
    widths: [],
    fallback: true,
    bridgeAllowed
  };
  if (corridor.length < 2 || graph.points.length === 0) return dead;

  // Start from the first corridor point on land; bail if the whole river is offshore.
  let start = corridor[0];
  if (waterPolygon) {
    const dry = corridor.find(p => !pointInPolygon(p, waterPolygon));
    if (!dry) return dead;
    start = dry;
  }
  start = clampToWindow(start, halfExtentMeters);

  // Mouth = where the corridor actually meets the coast. The corridor's LAST
  // point overshoots the window and, for a meander / great-bend heading, can
  // land in a corner beyond the ends of the shoreline arc — aiming there sends
  // the walk skimming the whole coast and tying itself in knots. The corridor
  // vertex closest to the shoreline is the real landfall.
  let mouth = corridor[corridor.length - 1];
  if (waterPolygon && shoreline && shoreline.length >= 2) {
    let best = Number.POSITIVE_INFINITY;
    for (const c of corridor) {
      const d = nearestOnPolyline(c, shoreline).dist;
      if (d < best) {
        best = d;
        mouth = c;
      }
    }
  }

  // Goal: with a coast, aim just PAST the shoreline (in the water) so the walk
  // actually reaches it and `stop` fires at the edge; otherwise the rough mouth.
  let goal = clampToWindow(mouth, halfExtentMeters);
  if (waterPolygon && shoreline && shoreline.length >= 2) {
    goal = seawardOf(mouth, shoreline, waterPolygon, cellSizeMeters, halfExtentMeters);
  }
  // Shoreline vertices are on the polygon boundary, where pointInPolygon may
  // return false. Stop at the first contact instead of following the coast.
  const shoreNodes = new Set((shoreline ?? []).map(vertexKey));
  const reachesSea = (p: Point): boolean =>
    seaVertices
      ? seaVertices.has(vertexKey(p))
      : shoreNodes.has(vertexKey(p)) || (waterPolygon !== null && pointInPolygon(p, waterPolygon));
  const stop = waterPolygon ? (_id: number, p: Point) => reachesSea(p) : undefined;

  let nodes = walkGraph(graph, {
    start,
    goal,
    rng,
    cellSizeMeters,
    wander: 0.7,
    corridor,
    corridorPull: 1.5,
    corridorFalloff: 1.5,
    maxSteps: 300,
    stop,
    blockedEdges
  });
  if (nodes.length < 3) {
    nodes = walkGraph(graph, {
      start,
      goal,
      rng,
      cellSizeMeters,
      wander: 0.35,
      corridorPull: 1.2,
      maxSteps: 220,
      stop,
      blockedEdges
    });
  }
  if (nodes.length < 3) return dead;

  const walked = exciseLoops(
    nodes.map(id => [graph.points[id][0], graph.points[id][1]] as Point),
    cellSizeMeters
  );
  const inWindow = trimWindowTails(walked, halfExtentMeters);
  const edgePoints = waterPolygon ? trimAtWater(inWindow, reachesSea) : inWindow;
  if (edgePoints.length < 3) return dead;

  const rawSmooth = smoothPath(edgePoints, SMOOTH_ITERATIONS);
  // Smoothing must not push an INTERIOR vertex into the sea (the mouth may sit in it).
  const clamped = waterPolygon
    ? rawSmooth.map((p, i) => (i < rawSmooth.length - 1 && pointInPolygon(p, waterPolygon) ? edgePoints[i] : p))
    : rawSmooth;

  // Resolve the smoothed mouth at the coast (or frame for inland rivers).
  // Coastal sources are resolved separately along dry graph edges below;
  // snapping them to the nearest shoreline would create a sea-to-sea river.
  const finalized = finalizeEnds(clamped, halfExtentMeters, cellSizeMeters, waterPolygon, shoreline);
  if (!finalized) return dead;
  // Snapping the mouth onto the shore can strand the previous (smoothed,
  // unclamped) tip out in the water — drop any INTERIOR point left deep past the
  // coastline. The two ends are already resolved by finalizeEnds.
  const pruned =
    waterPolygon && shoreline && shoreline.length >= 2
      ? finalized.filter(
          (p, i) =>
            i === 0 ||
            i === finalized.length - 1 ||
            !pointInPolygon(p, waterPolygon) ||
            nearestOnPolyline(p, shoreline).dist <= cellSizeMeters * 1.2
        )
      : finalized;
  // A snapped end can, rarely, cross a nearby bend — clear it the same way.
  const smoothPoints = exciseLoops(pruned.length >= 3 ? pruned : finalized, cellSizeMeters);
  if (smoothPoints.length < 3) return dead;

  const resolvedEdges = extendRiverEnds(
    graph,
    edgePoints,
    halfExtentMeters,
    reachesSea,
    waterPolygon !== null,
    blockedEdges
  );
  if (resolvedEdges.length < 3) return dead;
  return {
    edgePoints,
    resolvedEdgePoints: resolvedEdges,
    smoothPoints,
    foldedPoints: clamped,
    widths: resampleWidths(smoothPoints, corridor, widths),
    fallback: false,
    bridgeAllowed
  };
}

/** Resolve the mesh path emitted as the editor's river feature.
 * A walk can arrive within one cell of its goal without reaching the frame.
 * Continue along existing edges to the closest reachable frame/water contact;
 * never re-enter the river, since that would form a loop. */
function extendRiverEnds(
  graph: EdgeGraph,
  points: Point[],
  half: number,
  reachesSea: (point: Point) => boolean,
  hasSea: boolean,
  blockedEdges?: ReadonlySet<string>
): Point[] {
  if (points.length < 3) return points;
  let nodes = points.map(p => nearestNode(graph, p));
  const atFrame = (id: number): boolean => {
    const p = graph.points[id];
    return Math.max(Math.abs(p[0]), Math.abs(p[1])) >= half - MERGE_QUANTUM;
  };
  const atSea = (id: number): boolean => reachesSea(graph.points[id]);
  const extend = (path: number[], resolved: (id: number) => boolean, upstream = false): number[] => {
    const tip = path[path.length - 1];
    if (resolved(tip)) return path;
    const blocked = new Set(path.slice(0, -1));
    const distance = new Float64Array(graph.points.length).fill(Infinity);
    const previous = new Int32Array(graph.points.length).fill(-1);
    const closed = new Uint8Array(graph.points.length);
    const queue = new FlatQueue<number>();
    distance[tip] = 0;
    queue.push(tip, 0);
    while (queue.length) {
      const id = queue.pop()!;
      if (closed[id]) continue;
      closed[id] = 1;
      if (resolved(id)) {
        const extension = [id];
        for (let n = id; n !== tip; ) {
          n = previous[n];
          extension.push(n);
        }
        return [...path, ...extension.reverse().slice(1)];
      }
      for (const { to, w } of graph.adjacency[id]) {
        if (blocked.has(to) || (upstream && atSea(to))) continue;
        if (blockedEdges?.has(graphEdgeKey(graph.points[id], graph.points[to]))) continue;
        const cost = distance[id] + w;
        if (cost >= distance[to]) continue;
        distance[to] = cost;
        previous[to] = id;
        queue.push(to, cost);
      }
    }
    return path;
  };
  // Only the mouth may touch sea cells. A nearby shore is not a source.
  nodes = extend(nodes.slice().reverse(), id => atFrame(id) && !atSea(id), true).reverse();
  nodes = extend(nodes, id => (hasSea ? atSea(id) : atFrame(id)));
  if (
    !atFrame(nodes[0]) ||
    atSea(nodes[0]) ||
    !(hasSea ? atSea(nodes[nodes.length - 1]) : atFrame(nodes[nodes.length - 1]))
  )
    return [];
  return nodes.map(id => [...graph.points[id]] as Point);
}

/**
 * Interior walk vertices → their smoothed positions, keyed like `vertexKey`.
 * Endpoints stay put (`smoothPath` already pins them). A vertex claimed by two
 * rivers (a confluence) takes the average. Displacements larger than ~one cell
 * are dropped so a later endpoint snap cannot yank a grid vertex off-map.
 */
export function riverVertexShifts(
  rivers: { edgePoints: Point[]; foldedPoints: Point[] }[],
  cellSizeMeters: number
): Map<string, Point> {
  const cap = cellSizeMeters * 0.9;
  const shifts = new Map<string, Point>();
  const hits = new Map<string, number>();
  for (const r of rivers) {
    const n = Math.min(r.edgePoints.length, r.foldedPoints.length);
    if (n < 3) continue;
    for (let i = 1; i < n - 1; i++) {
      const from = r.edgePoints[i];
      const to = r.foldedPoints[i];
      const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (d < MERGE_QUANTUM || d > cap) continue;
      const k = vertexKey(from);
      const prev = shifts.get(k);
      const count = hits.get(k) ?? 0;
      if (prev && count > 0) {
        const nextCount = count + 1;
        shifts.set(k, [(prev[0] * count + to[0]) / nextCount, (prev[1] * count + to[1]) / nextCount]);
        hits.set(k, nextCount);
      } else {
        shifts.set(k, [to[0], to[1]]);
        hits.set(k, 1);
      }
    }
  }
  return shifts;
}

/** Rewrite a polyline through any vertices that `riverVertexShifts` moved. */
export function applyVertexShifts(points: Point[], shifts: Map<string, Point>): Point[] {
  if (shifts.size === 0) return points;
  return points.map(p => {
    const s = shifts.get(vertexKey(p));
    return s ? ([s[0], s[1]] as Point) : p;
  });
}

/**
 * Snap the smoothed mouth to the frame or shoreline within reach. Inland
 * sources also snap to the frame; coastal sources keep their dry walk tip
 * until extendRiverEnds resolves the mesh path without touching sea cells.
 */
function finalizeEnds(
  points: Point[],
  half: number,
  cell: number,
  waterPolygon: Point[] | null,
  shoreline: Point[] | null
): Point[] | null {
  if (points.length < 3) return null;
  // "Already there" is a fraction of a cell — the river's own stroke width. The
  // walk routinely stops ~1 cell shy of its goal; a 1-cell gap to the map edge
  // reads clearly as "the river doesn't reach the edge", so it must be snapped.
  const RESOLVED = cell * 0.4;
  // A perpendicular bridge to a map EDGE is a visible straight run that ignores
  // the cell grid, so keep it short. Snapping a near-shore end ONTO the coastline
  // just moves the mouth onto the water's edge — no straight run — so that can
  // reach further.
  const REACH_EDGE = cell * 5;
  const REACH_SEA = cell * 9;

  const edgeGap = (p: Point): number => Math.min(half - Math.abs(p[0]), half - Math.abs(p[1]));
  const seaGap = (p: Point): number =>
    waterPolygon == null
      ? Number.POSITIVE_INFINITY
      : shoreline && shoreline.length >= 2
        ? nearestOnPolyline(p, shoreline).dist
        : Number.POSITIVE_INFINITY;
  const inSea = (p: Point): boolean => waterPolygon != null && pointInPolygon(p, waterPolygon);
  const dryPath = (a: Point, b: Point): boolean => {
    if (waterPolygon == null) return true;
    for (let s = 0; s <= 4; s++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * s) / 4, a[1] + ((b[1] - a[1]) * s) / 4];
      if (pointInPolygon(p, waterPolygon)) return false;
    }
    return true;
  };

  /** null = drop river; the point = new tip to prepend/append; undefined = keep as-is. */
  const resolve = (tip: Point, upstream = false): Point | null | undefined => {
    // The graph extension resolves the source along dry cell edges. Never
    // snap the smoothed source to the coast when the frame is nearby.
    if (upstream && waterPolygon !== null) return undefined;
    if (inSea(tip)) {
      // A proper mouth sits just past the coastline; a tip left deep in the water
      // (coarse grid, cape headland) is pulled back onto the shore.
      if (shoreline && shoreline.length >= 2) {
        const hit = nearestOnPolyline(tip, shoreline);
        return hit.dist > cell * 1.5 ? hit.point : undefined;
      }
      return undefined;
    }
    if (edgeGap(tip) < RESOLVED) return undefined;
    const eg = edgeGap(tip);
    const sg = seaGap(tip);
    // already at the coast — snap exactly onto the shoreline so it reads as a mouth
    if (sg < RESOLVED && shoreline && shoreline.length >= 2) return nearestOnPolyline(tip, shoreline).point;
    // nearest map edge, perpendicular (never a long oblique bridge). A landlocked
    // river MUST span the map, so it always takes this branch regardless of gap.
    if (waterPolygon == null || (eg <= REACH_EDGE && eg <= sg)) {
      const gx = half - Math.abs(tip[0]);
      const gy = half - Math.abs(tip[1]);
      const edge: Point =
        gx < gy ? [Math.sign(tip[0]) * half || half, tip[1]] : [tip[0], Math.sign(tip[1]) * half || half];
      if (dryPath(tip, edge)) return edge;
    }
    // else snap onto the shoreline if close-ish — terminates the river at the coast
    if (sg <= REACH_SEA && shoreline && shoreline.length >= 2) return nearestOnPolyline(tip, shoreline).point;
    return null;
  };

  const out = points.map(p => [p[0], p[1]] as Point);
  const head = resolve(out[0], true);
  if (head === null) return null;
  if (head) out.unshift(head);
  const tail = resolve(out[out.length - 1]);
  if (tail === null) return null;
  if (tail) out.push(tail);
  return out;
}

/**
 * A river never crosses itself, and at this scale it never curls back on itself
 * either. The biased walk can still do both — spiral a cell cluster where the
 * corridor kinks, or make a wide excursion that `wander` swings out and `align`
 * yanks back. Cut out any span that (a) self-crosses, or (b) is a long detour
 * returning within ~1.5 cells of where it began (a near-loop / hairpin). Join
 * the ends directly — they are close, so the bridge is short and smoothing
 * rounds it.
 */
function exciseLoops(points: Point[], cell: number): Point[] {
  const near = cell * 1.5;
  let out = points;
  for (let guard = 0; guard < 20; guard++) {
    let cut = false;
    for (let i = 0; i < out.length - 3 && !cut; i++) {
      for (let j = i + 2; j < out.length - 1; j++) {
        let hit = !(i === 0 && j === out.length - 2) && segmentsIntersect(out[i], out[i + 1], out[j], out[j + 1]);
        if (!hit && j >= i + 5 && Math.hypot(out[i][0] - out[j][0], out[i][1] - out[j][1]) < near) {
          let arc = 0;
          for (let k = i; k < j; k++) arc += Math.hypot(out[k + 1][0] - out[k][0], out[k + 1][1] - out[k][1]);
          hit = arc > near * 3.5; // travelled far but ended up back near the start
        }
        if (hit) {
          out = [...out.slice(0, i + 1), ...out.slice(j + 1)];
          cut = true;
          break;
        }
      }
    }
    if (!cut) break;
  }
  return out;
}

/** Keep vertices up to and including the first that reaches the water (the mouth). */
function trimAtWater(points: Point[], reachesSea: (point: Point) => boolean): Point[] {
  const firstWet = points.findIndex(reachesSea);
  if (firstWet === -1) return points;
  return points.slice(0, firstWet + 1);
}

/** A point a few cells into the water, off the shoreline near `mouth`. */
function seawardOf(mouth: Point, shoreline: Point[], waterPolygon: Point[], cell: number, half: number): Point {
  const hit = nearestOnPolyline(mouth, shoreline);
  const a = shoreline[hit.segIndex];
  const b = shoreline[Math.min(hit.segIndex + 1, shoreline.length - 1)];
  const tlen = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let nx = -(b[1] - a[1]) / tlen;
  let ny = (b[0] - a[0]) / tlen;
  const probe: Point = [hit.point[0] + nx * cell * 3, hit.point[1] + ny * cell * 3];
  if (!pointInPolygon(probe, waterPolygon)) {
    nx = -nx;
    ny = -ny;
  }
  return clampToWindow([hit.point[0] + nx * cell * 4, hit.point[1] + ny * cell * 4], half);
}

function resampleWidths(routed: Point[], corridor: Point[], widths: number[]): number[] {
  return routed.map(p => {
    const hit = nearestOnPolyline(p, corridor);
    const w0 = widths[Math.min(hit.segIndex, widths.length - 1)] ?? 0;
    const w1 = widths[Math.min(hit.segIndex + 1, widths.length - 1)] ?? w0;
    return w0 + (w1 - w0) * hit.t;
  });
}
