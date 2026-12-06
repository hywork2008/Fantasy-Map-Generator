import type { Point } from "@/city-editor/types/primitives";
import type { RoadRibbon } from "@/utils/roadSurface";

/** Tallest retaining wall or cutting face beside a highway (§5.2.6). */
export const ROAD_WALL_MAX_METERS = 2.5;

const SKIRT_GAP_METERS = 0.15;

/**
 * Faces from each road edge to the ground where they part (§5.2): down to the ground on the fill side (a retaining
 * wall), up to it on the cut side (the cutting's face). Triangles as flat [x, y, z] plan-metre triples with absolute
 * heights in `y`.
 */
export function roadEdgeFaces(
  ribbons: readonly RoadRibbon[],
  roadAt: (point: Point) => number,
  groundAt: (point: Point) => number,
  /** Edges whose outside lies here are not drawn: another road, a plinth or a yard terrace meets them. */
  skip: (point: Point) => boolean = () => false
): number[] {
  const out: number[] = [];
  const push = (p: Point, y: number) => out.push(p[0], y, p[1]);
  for (const ribbon of ribbons) {
    const line = ribbon.centerline,
      half = ribbon.widthMeters / 2;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i],
        b = line[i + 1],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = Math.hypot(dx, dy) || 1,
        steps = Math.max(1, Math.ceil(length / 4));
      for (const side of [1, -1]) {
        const nx = (-dy / length) * half * side,
          ny = (dx / length) * half * side;
        for (let s = 0; s < steps; s++) {
          const p: Point = [a[0] + (dx * s) / steps + nx, a[1] + (dy * s) / steps + ny],
            q: Point = [a[0] + (dx * (s + 1)) / steps + nx, a[1] + (dy * (s + 1)) / steps + ny],
            // The road's own height at its edge: the centre line's, as the road is level across.
            rp = roadAt([p[0] - nx, p[1] - ny]),
            rq = roadAt([q[0] - nx, q[1] - ny]),
            gp = groundAt(p),
            gq = groundAt(q);
          if (Math.max(Math.abs(rp - gp), Math.abs(rq - gq)) <= SKIRT_GAP_METERS) continue;
          const out = (x: Point): Point => [x[0] + nx * (0.3 / half), x[1] + ny * (0.3 / half)];
          if (skip(out(p)) && skip(out(q))) continue;
          // A fill side goes a little below the ground, so its foot never shows a gap.
          const fp = gp < rp ? gp - 0.3 : gp,
            fq = gq < rq ? gq - 0.3 : gq;
          push(p, rp);
          push(q, rq);
          push(q, fq);
          push(p, rp);
          push(q, fq);
          push(p, fp);
        }
      }
    }
  }
  return out;
}
