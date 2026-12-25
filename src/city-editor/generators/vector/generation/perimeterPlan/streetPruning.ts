import { nearestOnPolyline } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/document";
import type { VectorFabricDistrict } from "@/city-editor/types/vector/fabric";
import { boxesMeet, boxOf } from "./boxes";
import type { CellPlan, FabricLine } from "./types";

type Mouth = VectorFabricDistrict["mouths"][number];

/** How far a lane end may sit from another lane's side and still meet it (metres). */
const T_JUNCTION_TOLERANCE_M = 1.5;

/** A point in whole centimetres, as a key. */
const pointKey = (p: Point) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;

/** Whether a stretch of the line runs along the closed ring. */
function runsAlong(line: Point[], ring: Point[]): boolean {
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1],
      b = line[k],
      len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const p1: Point = [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
      p2: Point = [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75];
    if (
      nearestOnPolyline(p1, ring).dist <= 0.6 &&
      nearestOnPolyline(p2, ring).dist <= 0.6 &&
      (len >= 1.2 || (nearestOnPolyline(a, ring).dist <= 0.6 && nearestOnPolyline(b, ring).dist <= 0.6))
    )
      return true;
  }
  return false;
}

/** The required streets, then those a street block's lanes end on or its outline runs along. */
function servedStreets(
  streets: readonly FabricLine[],
  cells: readonly CellPlan[],
  required: ReadonlySet<number>
): Set<number> {
  const served = new Set<number>(required);
  for (const cell of cells) {
    for (const a of cell.attachments) served.add(a.street);
    const closed = [...cell.ring, cell.ring[0]],
      ringBox = boxOf(cell.ring, 1);
    streets.forEach(({ points }, i) => {
      if (!served.has(i) && boxesMeet(boxOf(points), ringBox) && runsAlong(points, closed)) served.add(i);
    });
  }
  return served;
}

interface StreetGraph {
  /** By the key of a street end: the ends its streets lead to. */
  links: Map<string, { to: string; edge: number; len: number }[]>;
  /** The keys of each street's two ends. */
  ends: [string, string][];
}

function streetGraph(streets: readonly FabricLine[]): StreetGraph {
  const links: StreetGraph["links"] = new Map(),
    ends: StreetGraph["ends"] = [],
    lengths: number[] = [];
  const link = (from: string, to: string, edge: number) => {
    const list = links.get(from) ?? [];
    list.push({ to, edge, len: lengths[edge] });
    links.set(from, list);
  };
  streets.forEach(({ points }, i) => {
    const u = pointKey(points[0]),
      v = pointKey(points.at(-1)!);
    ends.push([u, v]);
    let len = 0;
    for (let k = 1; k < points.length; k++)
      len += Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]);
    lengths.push(len);
    link(u, v, i);
    link(v, u, i);
  });
  // Lanes often end on another lane's side (a T-junction) rather than on its end, so link such an
  // end to both ends of the lane it meets; otherwise the graph splits and mouths become unreachable.
  for (let i = 0; i < streets.length; i++)
    for (const end of [0, 1] as const) {
      const p = end === 0 ? streets[i].points[0] : streets[i].points.at(-1)!,
        u = ends[i][end];
      for (let j = 0; j < streets.length; j++) {
        if (j === i || ends[j].includes(u)) continue;
        if (nearestOnPolyline(p, streets[j].points).dist > T_JUNCTION_TOLERANCE_M) continue;
        for (const v of ends[j]) {
          link(u, v, j);
          link(v, u, j);
        }
      }
    }
  return { links, ends };
}

/** Dijkstra on the full street graph from `sources` to the nearest vertex in `targets`; adds the streets of the way to
 * `keep`, and gives whether there is one. */
function connectTo(
  { links }: StreetGraph,
  keep: Set<number>,
  sources: ReadonlySet<string>,
  targets: ReadonlySet<string>
): boolean {
  const dist = new Map<string, number>(),
    prev = new Map<string, { from: string; edge: number }>();
  const queue: { node: string; d: number }[] = [];
  for (const s of sources) {
    dist.set(s, 0);
    queue.push({ node: s, d: 0 });
  }
  while (queue.length) {
    let best = 0;
    for (let k = 1; k < queue.length; k++) if (queue[k].d < queue[best].d) best = k;
    const { node, d } = queue.splice(best, 1)[0];
    if (d > (dist.get(node) ?? Infinity)) continue;
    if (targets.has(node)) {
      let cur = node;
      while (prev.has(cur)) {
        const p = prev.get(cur)!;
        keep.add(p.edge);
        cur = p.from;
      }
      return true;
    }
    for (const nb of links.get(node) ?? []) {
      const nd = d + (keep.has(nb.edge) ? 0 : nb.len);
      if (nd < (dist.get(nb.to) ?? Infinity)) {
        dist.set(nb.to, nd);
        prev.set(nb.to, { from: node, edge: nb.edge });
        queue.push({ node: nb.to, d: nd });
      }
    }
  }
  return false;
}

/** The groups of street ends the streets of `keep` join. */
function joinedEnds({ links, ends }: StreetGraph, keep: ReadonlySet<number>): Set<string>[] {
  const seen = new Set<string>(),
    components: Set<string>[] = [];
  for (const edge of keep) {
    const start = ends[edge][0];
    if (seen.has(start)) continue;
    const comp = new Set<string>([start]),
      stack = [start];
    while (stack.length) {
      const cur = stack.pop()!;
      seen.add(cur);
      for (const nb of links.get(cur) ?? []) {
        if (!keep.has(nb.edge) || comp.has(nb.to)) continue;
        comp.add(nb.to);
        stack.push(nb.to);
      }
    }
    components.push(comp);
  }
  return components;
}

/** Adds to `keep` the streets that lead its own to a main road, or to one another where none reaches a road. */
function connectStreets(streets: readonly FabricLine[], mouths: readonly Mouth[], keep: Set<number>): void {
  const graph = streetGraph(streets),
    components = joinedEnds(graph, keep),
    mouthEnds = new Set(mouths.flatMap(m => (graph.ends[m.street] ? [graph.ends[m.street][m.end]] : [])));
  if (mouthEnds.size) {
    for (const comp of components)
      if (![...comp].some(end => mouthEnds.has(end))) connectTo(graph, keep, comp, mouthEnds);
    return;
  }
  const anchored = new Set<string>(components[0]);
  for (const comp of components.slice(1))
    if (connectTo(graph, keep, comp, anchored)) for (const end of comp) anchored.add(end);
}

/** The mouths on the kept streets. A connecting path may reach a mouth's node along a different street than the one the
 * mouth names; such a mouth moves onto a kept street ending at the same node instead of being dropped. */
function movedMouths(
  streets: readonly FabricLine[],
  mouths: readonly Mouth[],
  kept: readonly FabricLine[],
  oldToNew: ReadonlyMap<number, number>
): Mouth[] {
  const seen = new Set<string>();
  return mouths.flatMap(m => {
    let street = oldToNew.get(m.street),
      end = m.end;
    if (street === undefined) {
      const old = streets[m.street]?.points;
      if (!old) return [];
      const node = pointKey(m.end === 0 ? old[0] : old.at(-1)!);
      const hit = kept.findIndex(s => pointKey(s.points[0]) === node || pointKey(s.points.at(-1)!) === node);
      if (hit < 0) return [];
      street = hit;
      end = pointKey(kept[hit].points[0]) === node ? 0 : 1;
    }
    const key = `${street}:${end}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...m, street, end }];
  });
}

/** Drop district streets that serve no meaningful street block, building entrance, detached line, or road-graph
 * connection. Returns the kept streets, remapped mouths, and old-to-new street index map. */
export function pruneUnusedDistrictStreets(
  streets: FabricLine[],
  mouths: Mouth[],
  meaningfulCells: readonly CellPlan[],
  requiredIndices: ReadonlySet<number>
): { streets: FabricLine[]; mouths: Mouth[]; oldToNew: Map<number, number> } {
  if (!streets.length) return { streets, mouths, oldToNew: new Map() };
  const keep = servedStreets(streets, meaningfulCells, requiredIndices);
  if (keep.size > 0 && keep.size < streets.length) connectStreets(streets, mouths, keep);
  const indices = [...keep].sort((a, b) => a - b),
    kept = indices.map(i => streets[i]),
    oldToNew = new Map(indices.map((old, i) => [old, i]));
  return { streets: kept, mouths: movedMouths(streets, mouths, kept, oldToNew), oldToNew };
}
