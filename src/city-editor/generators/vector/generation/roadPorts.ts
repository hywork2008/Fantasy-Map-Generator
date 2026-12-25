import { evaluateAnchor, pathSegmentIds } from "@/city-editor/generators/vector/geometry/curves";
import { distance, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

export function roadEndpoints(path: VectorPath): CurveAnchor[] {
  const ids = pathSegmentIds(path);
  return [
    { pathId: path.id, segmentId: ids[0], t: 0 },
    { pathId: path.id, segmentId: ids.at(-1)!, t: 1 }
  ];
}
/** The roads joined end to end (an end within a metre of the other road) to `reached`, these included. */
export function joinedRoads(reached: VectorPath[], roads: VectorPath[]): Set<string> {
  const joined = new Set(reached.map(r => r.id)),
    lines = new Map(roads.map(r => [r.id, samplePath(r).map(s => s.point)]));
  const meets = (p: Point, line: Point[]) => line.slice(1).some((b, i) => pointSegmentDistance(p, line[i], b) <= 1);
  for (let grown = true; grown; ) {
    grown = false;
    for (const road of roads) {
      if (joined.has(road.id)) continue;
      const line = lines.get(road.id)!,
        ends = [line[0], line.at(-1)!];
      if (
        [...joined].some(
          id =>
            ends.some(p => meets(p, lines.get(id)!)) ||
            lines
              .get(id)!
              .filter((_, k, l) => k === 0 || k === l.length - 1)
              .some(p => meets(p, line))
        )
      ) {
        joined.add(road.id);
        grown = true;
      }
    }
  }
  return joined;
}
/** Farthest a road's port is moved back along it to clear the edge of the free land. */
const PORT_PULLBACK_METERS = 40;
/**
 * The end `end` of `road`, or where the street search can start from it: a street keeps `clearance` from the edge of
 * the free land, so an end closer to it (an approach run down to the bank beside a bridge) is moved back along the
 * road to its first sample that keeps it, within PORT_PULLBACK_METERS; the stub beyond stays the road's own.
 */
export function portClearOfEdges(
  road: VectorPath,
  end: CurveAnchor,
  free: VectorPolygon[],
  clearance: number
): CurveAnchor {
  const edgeGap = (p: Point) => {
    let gap = Infinity;
    for (const polygon of free)
      for (const ring of [polygon.outer, ...polygon.holes])
        for (let i = 0; i < ring.length; i++)
          gap = Math.min(gap, pointSegmentDistance(p, ring[i], ring[(i + 1) % ring.length]));
    return gap;
  };
  const at = evaluateAnchor(road, end);
  if (edgeGap(at) >= clearance) return end;
  const samples = samplePath(road),
    fromStart = distance(samples[0].point, at) <= distance(samples.at(-1)!.point, at),
    along = fromStart ? samples : [...samples].reverse();
  // Every metre along the road's samples (a straight approach has only its two ends).
  for (let k = 1, walked = 0; k < along.length && walked <= PORT_PULLBACK_METERS; k++) {
    const a = along[k - 1].point,
      b = along[k].point,
      l = distance(a, b);
    for (let d = 1; d <= l && walked + d <= PORT_PULLBACK_METERS; d++) {
      const q: Point = [a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l];
      if (!containsRegion(free, q) || edgeGap(q) < clearance) continue;
      const anchor = nearestRoadAnchor(road, q, samples),
        p = evaluateAnchor(road, anchor);
      if (containsRegion(free, p) && edgeGap(p) >= clearance) return anchor;
    }
    walked += l;
  }
  return end;
}
