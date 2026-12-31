import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

export const copy = (p: readonly number[]): Point => [p[0], p[1]];

export const siteDisk = (center: Point, radius: number): VectorPolygon => ({
  outer: Array.from(
    { length: 128 },
    (_, i): Point => [
      center[0] + radius * Math.cos((i * Math.PI) / 64),
      center[1] + radius * Math.sin((i * Math.PI) / 64)
    ]
  ),
  holes: []
});

/**
 * A course without consecutive repeated points, with its widths. FMG descriptors saved before the clip fix in
 * `sitePolylineGeometry` can repeat a point that two clipped spans rounded to; a repeat is not a span.
 */
export function withoutRepeats(points: Point[], widths?: number[]): { points: Point[]; widths: number[] } {
  const kept: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const last = kept.length ? points[kept.at(-1)!] : undefined;
    if (!last || Math.hypot(points[i][0] - last[0], points[i][1] - last[1]) >= 1e-6) kept.push(i);
  }
  return { points: kept.map(i => points[i]), widths: widths ? kept.map(i => widths[i]) : [] };
}

/** A line moved sideways, to its left for a positive distance. */
export function offsetLine(points: Point[], distance: number): Point[] {
  const normals = points.slice(1).map((b, i): Point => {
    const a = points[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  });
  return points.map((p, i): Point => {
    const a = normals[Math.max(0, i - 1)],
      b = normals[Math.min(normals.length - 1, i)],
      n = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1,
      m: Point = [(a[0] + b[0]) / n, (a[1] + b[1]) / n],
      // A mitre: each edge keeps its distance across the bend.
      reach = distance / Math.max(0.25, m[0] * a[0] + m[1] * a[1]);
    return [p[0] + m[0] * reach, p[1] + m[1] * reach];
  });
}

export const importedPath = (id: string, role: VectorPath["role"], points: Point[], width: number): VectorPath => ({
  id,
  role,
  revision: 0,
  origin: "imported",
  editPolicy: "fixed",
  source: curveSource(withoutRepeats(points).points, "polyline", false),
  width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
});

/**
 * The course with each corner rounded on an arc of at least `minRadius` (a band's half width): a centreline bending
 * tighter than that folds the band's inner edge. A corner whose legs are too short for that arc takes the widest arc
 * they hold (half of a shared leg, nearly all of an end leg). Arcs are drawn in steps of at most 10 degrees.
 */
export function filletCourse(points: Point[], minRadius: number): Point[] {
  if (points.length < 3) return points.map(copy);
  const legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1])),
    out: Point[] = [copy(points[0])];
  for (let i = 1; i < points.length - 1; i++) {
    const v = points[i],
      d1: Point = [(v[0] - points[i - 1][0]) / legs[i - 1], (v[1] - points[i - 1][1]) / legs[i - 1]],
      d2: Point = [(points[i + 1][0] - v[0]) / legs[i], (points[i + 1][1] - v[1]) / legs[i]],
      turn = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
    if (turn < (2 * Math.PI) / 180) {
      out.push(copy(v));
      continue;
    }
    const room = Math.min(legs[i - 1] * (i === 1 ? 0.95 : 0.5), legs[i] * (i === points.length - 2 ? 0.95 : 0.5)),
      // Nearly reversing legs cannot hold any arc beside the vertex: tan(turn/2) grows without bound.
      tangentFactor = Math.tan(Math.min(turn, Math.PI * 0.995) / 2),
      reach = Math.min(minRadius * tangentFactor, room),
      radius = reach / tangentFactor,
      side = Math.sign(d1[0] * d2[1] - d1[1] * d2[0]) || 1,
      start: Point = [v[0] - d1[0] * reach, v[1] - d1[1] * reach],
      centre: Point = [start[0] - d1[1] * radius * side, start[1] + d1[0] * radius * side],
      from = Math.atan2(start[1] - centre[1], start[0] - centre[0]),
      steps = Math.max(2, Math.ceil(turn / ((10 * Math.PI) / 180)));
    for (let k = 0; k <= steps; k++) {
      const a = from + side * turn * (k / steps);
      out.push([centre[0] + Math.cos(a) * radius, centre[1] + Math.sin(a) * radius]);
    }
  }
  out.push(copy(points.at(-1)!));
  return withoutRepeats(out).points;
}

/**
 * The course without the stub at its far end: a last segment shorter than `length` is cut off, so the course ends where
 * it last turned (docs/analytics/ce-meshless-fmg-20261205.md B). The first point, the town's, is kept.
 */
export function withoutShortEnds(points: Point[], length: number): Point[] {
  const out = points.map(copy);
  while (out.length > 2 && Math.hypot(out.at(-1)![0] - out.at(-2)![0], out.at(-1)![1] - out.at(-2)![1]) < length)
    out.pop();
  return out;
}

/**
 * The course without its spikes: an inner vertex where it turns back by more than `maxTurnDegrees` is dropped (FMG
 * joins a road to the town point and back out along nearly the same line), until none is left.
 */
export function withoutSpikes(points: Point[], maxTurnDegrees = 120): Point[] {
  const out = points.map(copy),
    limit = Math.cos((maxTurnDegrees * Math.PI) / 180);
  for (let i = 1; i < out.length - 1; ) {
    const a = out[i - 1],
      v = out[i],
      b = out[i + 1],
      d1: Point = [v[0] - a[0], v[1] - a[1]],
      d2: Point = [b[0] - v[0], b[1] - v[1]],
      n = Math.hypot(...d1) * Math.hypot(...d2);
    if (n > 0 && (d1[0] * d2[0] + d1[1] * d2[1]) / n < limit) {
      out.splice(i, 1);
      i = Math.max(1, i - 1);
    } else i++;
  }
  return out;
}

export const surfaceHolds = (path: VectorPath) => {
  try {
    pathSurface(path);
    return true;
  } catch {
    return false;
  }
};

/** Where the segment from inside point `a` to `b` leaves the square window of half size `half`. */
function windowExit(a: Point, b: Point, half: number): Point {
  let t = 1;
  for (const axis of [0, 1])
    if (b[axis] !== a[axis]) {
      const edge = b[axis] > a[axis] ? half : -half,
        at = (edge - a[axis]) / (b[axis] - a[axis]);
      if (at >= 0 && at < t) t = at;
    }
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/**
 * A river course cut at the window. The synthesized course can step past the window and then end on its edge,
 * turning back on itself; a ribbon around that end folds. Leading and trailing points outside or on the edge give
 * way to the point where the course crosses the edge, with the width of the inside neighbour.
 */
export function trimToWindow(points: Point[], widths: number[], half: number) {
  const inside = (p: Point) => Math.abs(p[0]) < half - 1e-6 && Math.abs(p[1]) < half - 1e-6,
    first = points.findIndex(inside),
    last = points.findLastIndex(inside);
  if (first < 0 || (first === 0 && last === points.length - 1)) return { points, widthsMeters: widths };
  const kept = points.slice(first, last + 1),
    keptWidths = widths.slice(first, last + 1);
  if (first > 0) {
    kept.unshift(windowExit(points[first], points[first - 1], half));
    keptWidths.unshift(widths[first]);
  }
  if (last < points.length - 1) {
    kept.push(windowExit(points[last], points[last + 1], half));
    keptWidths.push(widths[last]);
  }
  return { points: kept, widthsMeters: keptWidths };
}
