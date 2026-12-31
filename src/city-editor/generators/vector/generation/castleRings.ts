/** Rings and lines the castle is laid out with. */

import { convexHull, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

export const square = (center: Point, side: number, angle: number): VectorPolygon => {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    outer: [
      [-side / 2, -side / 2],
      [side / 2, -side / 2],
      [side / 2, side / 2],
      [-side / 2, side / 2]
    ].map(([x, y]) => [center[0] + x * c - y * s, center[1] + x * s + y * c] as Point),
    holes: []
  };
};

/** Outward offset of `ring` by `radius` with rounded convex corners so the outer contour stays smooth and simple. */
export function roundedOffsetRing(ring: Point[], radius: number): Point[] {
  if (ring.length < 3) return [];
  const sign = polygonArea(ring) < 0 ? 1 : -1;
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length],
      p = ring[i],
      b = ring[(i + 1) % ring.length],
      u: Point = [p[0] - a[0], p[1] - a[1]],
      v: Point = [b[0] - p[0], b[1] - p[1]],
      ul = Math.hypot(u[0], u[1]),
      vl = Math.hypot(v[0], v[1]);
    if (ul < 1e-9 || vl < 1e-9) continue;
    const ux = u[0] / ul,
      uy = u[1] / ul,
      vx = v[0] / vl,
      vy = v[1] / vl,
      n: Point = [sign * uy, -sign * ux],
      m: Point = [sign * vy, -sign * vx],
      cross = n[0] * m[1] - n[1] * m[0],
      dot = Math.max(-1, Math.min(1, n[0] * m[0] + n[1] * m[1]));
    if (sign * cross > 1e-6) {
      const theta = Math.acos(dot),
        steps = Math.max(1, Math.ceil(theta / (Math.PI / 6))),
        arcRadius = radius / Math.cos(theta / (2 * steps)),
        start = Math.atan2(n[1], n[0]);
      for (let k = 0; k <= steps; k++) {
        const ang = start + (sign * theta * k) / steps;
        out.push([p[0] + Math.cos(ang) * arcRadius, p[1] + Math.sin(ang) * arcRadius]);
      }
    } else {
      const den = 1 + dot;
      out.push(
        den >= 1e-5
          ? [p[0] + ((n[0] + m[0]) * radius) / den, p[1] + ((n[1] + m[1]) * radius) / den]
          : [p[0] + n[0] * radius, p[1] + n[1] * radius]
      );
    }
  }
  return out.filter((pt, i, arr) => i === 0 || distance(pt, arr[i - 1]) > 1e-4);
}

export function densifyLine(line: Point[], step: number): Point[] {
  const out: Point[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      n = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

export const ringDistance = (p: Point, ring: readonly Point[]) =>
  Math.min(...ring.map((a, i) => pointSegmentDistance(p, a, ring[(i + 1) % ring.length])));

export const nearestPointOnSegment = (p: Point, a: Point, b: Point): Point => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l = dx * dx + dy * dy,
    t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return [a[0] + dx * t, a[1] + dy * t];
};

/** How far from `from` along `u` the ray leaves the ring; undefined if it does not. */
export function rayExit(ring: Point[], from: Point, u: Point): number | undefined {
  let best: number | undefined;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      e: Point = [b[0] - a[0], b[1] - a[1]],
      denom = u[0] * e[1] - u[1] * e[0];
    if (Math.abs(denom) < 1e-9) continue;
    const w: Point = [a[0] - from[0], a[1] - from[1]],
      t = (w[0] * e[1] - w[1] * e[0]) / denom,
      s = (w[0] * u[1] - w[1] * u[0]) / denom;
    if (t > 1e-6 && s >= 0 && s <= 1 && (best === undefined || t < best)) best = t;
  }
  return best;
}

export function disc(centre: Point, radius: number, n: number): Point[] {
  return Array.from({ length: n }, (_, i): Point => {
    const a = (i * Math.PI * 2) / n;
    return [centre[0] + Math.cos(a) * radius, centre[1] + Math.sin(a) * radius];
  });
}

/** The longest stretch of the ring, sampled every 2 m, outside the circle; undefined where the ring keeps out of it. */
export function ringOutside(ring: Point[], centre: Point, radius: number): Point[] | undefined {
  const dense = densifyLine([...ring, ring[0]], 2).slice(0, -1),
    out = dense.map(p => distance(p, centre) >= radius);
  if (out.every(Boolean) || !out.some(Boolean)) return undefined;
  // Start just after a point inside, so each stretch outside runs unbroken.
  const start = out.findIndex((o, i) => o && !out[(i + out.length - 1) % out.length]);
  let best: Point[] = [],
    run: Point[] = [];
  for (let k = 0; k < dense.length; k++) {
    const i = (start + k) % dense.length;
    if (out[i]) run.push(dense[i]);
    else {
      if (run.length > best.length) best = run;
      run = [];
    }
  }
  if (run.length > best.length) best = run;
  return best.length >= 2 ? best : undefined;
}

export function strip(a: Point, b: Point, width: number): Point[] {
  const d = distance(a, b) || 1,
    n: Point = [(-(b[1] - a[1]) / d) * (width / 2), ((b[0] - a[0]) / d) * (width / 2)];
  return [
    [a[0] + n[0], a[1] + n[1]],
    [b[0] + n[0], b[1] + n[1]],
    [b[0] - n[0], b[1] - n[1]],
    [a[0] - n[0], a[1] - n[1]]
  ];
}

/** The stretches of a line left when the points `cut` picks are taken out. */
export function splitRun(run: Point[], cut: (p: Point) => boolean): Point[][] {
  const runs: Point[][] = [];
  let current: Point[] = [];
  for (const p of run)
    if (cut(p)) {
      if (current.length >= 2) runs.push(current);
      current = [];
    } else current.push(p);
  if (current.length >= 2) runs.push(current);
  return runs;
}

/** The ground within a castle's outer wall, whose towers stand at its corners; all its ground when it has none. */
export function castleWithin({ pieces, boundary }: VectorFeature): VectorPolygon {
  const corners = pieces.flatMap(({ role, polygon }) =>
      role === "ground" ? polygon.outer : [polygonCentroid(polygon.outer)]
    ),
    outer = convexHull(corners);
  return outer.length >= 3 ? { outer, holes: [] } : boundary;
}
