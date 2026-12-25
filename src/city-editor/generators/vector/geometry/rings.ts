import { distance } from "@/city-editor/generators/vector/geometry/network";
import type { Point } from "@/city-editor/types/primitives";

/** Points along `ring`, at most `step` apart; a closed ring repeats its first point last and is returned open. */
export function densify(ring: Point[], step: number, closed = true): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i],
      b = ring[i + 1],
      n = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 0; k < n; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (!out.length || distance(out.at(-1)!, p) > 1e-3) out.push(p);
    }
  }
  if (!closed) {
    if (distance(out.at(-1)!, ring.at(-1)!) > 1e-3) out.push(ring.at(-1)!);
    return out;
  }
  // The closing point repeats the first; the ring is returned open.
  while (out.length > 1 && distance(out[0], out.at(-1)!) <= 1e-3) out.pop();
  return out;
}
export const ringDistance = (p: Point, ring: Point[]) =>
  Math.min(...ring.map((a, i) => distanceToSegment(p, a, ring[(i + 1) % ring.length])));
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
