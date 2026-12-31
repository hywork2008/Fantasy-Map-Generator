import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { RoadsideArm } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** Main roads: the approaches and the roads the skeleton laid to the centre, not the civic centre's lanes. */
export const MAIN_ROAD_MIN_WIDTH_METERS = 4;
/** Road ends this close are one junction. */
export const ROAD_JUNCTION_METERS = 0.5;

/**
 * The roads out of the centre: from the junction nearest the site's centre along the shortest run of main roads to
 * each road end that leads nowhere else (an approach at the map's edge).
 */
export function villageArms(doc: VectorCityDocument): RoadsideArm[] {
  const centre = doc.site?.center ?? [0, 0];
  const roads = Object.values(doc.paths)
    .filter(p => p.role === "road" && p.width.leftMeters + p.width.rightMeters >= MAIN_ROAD_MIN_WIDTH_METERS)
    .map(p => ({ id: p.id, points: samplePath(p).map(s => s.point) }))
    .filter(r => r.points.length >= 2);
  const key = (p: Point) => `${Math.round(p[0] / ROAD_JUNCTION_METERS)},${Math.round(p[1] / ROAD_JUNCTION_METERS)}`;
  const edges = new Map<string, { road: (typeof roads)[number]; reversed: boolean; to: string; length: number }[]>();
  for (const road of roads) {
    const a = key(road.points[0]),
      b = key(road.points.at(-1)!),
      length = road.points
        .slice(1)
        .reduce((n, p, i) => n + Math.hypot(p[0] - road.points[i][0], p[1] - road.points[i][1]), 0);
    if (a === b) continue;
    edges.set(a, [...(edges.get(a) ?? []), { road, reversed: false, to: b, length }]);
    edges.set(b, [...(edges.get(b) ?? []), { road, reversed: true, to: a, length }]);
  }
  const nodes = [...edges.keys()];
  if (!nodes.length) return [];
  const position = (k: string): Point => {
    const [x, y] = k.split(",").map(Number);
    return [x * ROAD_JUNCTION_METERS, y * ROAD_JUNCTION_METERS];
  };
  const start = nodes.reduce((best, k) =>
    Math.hypot(...(position(k).map((v, i) => v - centre[i]) as [number, number])) <
    Math.hypot(...(position(best).map((v, i) => v - centre[i]) as [number, number]))
      ? k
      : best
  );
  // Dijkstra over the junctions; the graph is a few dozen roads.
  const distance = new Map([[start, 0]]),
    via = new Map<string, { from: string; road: (typeof roads)[number]; reversed: boolean }>(),
    done = new Set<string>();
  for (;;) {
    let current: string | undefined;
    for (const [k, d] of distance)
      if (!done.has(k) && (current === undefined || d < distance.get(current)!)) current = k;
    if (current === undefined) break;
    done.add(current);
    for (const e of edges.get(current) ?? []) {
      const d = distance.get(current)! + e.length;
      if (d < (distance.get(e.to) ?? Infinity)) {
        distance.set(e.to, d);
        via.set(e.to, { from: current, road: e.road, reversed: e.reversed });
      }
    }
  }
  const arms: RoadsideArm[] = [];
  for (const leaf of nodes.filter(k => k !== start && edges.get(k)!.length === 1 && distance.has(k)).sort()) {
    const runs: Point[][] = [];
    for (let at = leaf; at !== start; ) {
      const step = via.get(at)!;
      // Each road as it runs from the centre's side to the leaf's; the runs are collected leaf first.
      runs.push(step.reversed ? [...step.road.points].reverse() : step.road.points);
      at = step.from;
    }
    const points: Point[] = [];
    for (const run of runs.reverse())
      for (const p of run) {
        const last = points.at(-1);
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) points.push(p);
      }
    if (points.length >= 2) arms.push({ id: `arm:${via.get(leaf)!.road.id}`, points });
  }
  return arms;
}
