import type { Point } from "@/city-editor/types/primitives";

/** Rings of a concentric plan stay at least this far apart where one bends out round the civic centre: a row of
 * plots between them. */
const RING_GAP_METERS = 20;
/** Step of the walk out along each ray, and of the ring samples. */
const STEP_METERS = 2;
/** Steepest the carried line leaves its ring, outward metres per metre along it. */
const RING_SLOPE = 0.6;
/** Farthest a ring is carried out beyond its own line. */
const MAX_PUSH_METERS = 200;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function densified(ring: Point[]): Point[] {
  const closed = distance(ring[0], ring.at(-1)!) < 1e-6 ? ring.slice(0, -1) : ring,
    out: Point[] = [];
  for (let i = 0; i < closed.length; i++) {
    const a = closed[i],
      b = closed[(i + 1) % closed.length],
      n = Math.max(1, Math.ceil(distance(a, b) / STEP_METERS));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * The rings and spokes of the mesh editor's concentric plans (`planCirculadeLayout`, `planPolygonalCirculadeLayout`)
 * carried round the civic centre (P9h-3). The mesh editor's plan sizes its inner ring for its own small plaza and
 * church; the meshless civic centre (plaza, church and churchyard, sized by the population) is larger, and a ring that
 * runs into it would break there. A ring point that `blocked` refuses is carried out along its ray from the hub past
 * the farthest refused point, so the ring wraps the precinct as a circulade's inner ring wraps its church. Each ring
 * stays `RING_GAP_METERS` outside the one within it, and each spoke is moved to the carried rings on its own rays.
 */
export function ringsClearOf(
  hub: Point,
  rings: Point[][],
  spokes: Point[][],
  blocked: (p: Point) => boolean
): { rings: Point[][]; spokes: Point[][] } {
  const angle = (p: Point) => Math.atan2(p[1] - hub[1], p[0] - hub[0]),
    along = (theta: number, r: number): Point => [hub[0] + Math.cos(theta) * r, hub[1] + Math.sin(theta) * r];
  const carried: Point[][] = [];
  for (const ring of rings) {
    const within = carried.at(-1),
      radiusWithin = within
        ? (theta: number) => {
            let best = within[0],
              gap = Infinity;
            for (const q of within) {
              const d = Math.abs(Math.atan2(Math.sin(angle(q) - theta), Math.cos(angle(q) - theta)));
              if (d < gap) {
                gap = d;
                best = q;
              }
            }
            return distance(best, hub);
          }
        : () => 0;
    const points = densified(ring),
      thetas = points.map(angle),
      owns = points.map(p => distance(p, hub));
    const wanted = points.map((_, i) => {
      const theta = thetas[i],
        own = owns[i],
        r = Math.max(own, radiusWithin(theta) + (within ? RING_GAP_METERS : 0));
      // Past the farthest refused point on the ray, so a ray through a gap between two precincts is not caught in it.
      let last = -1;
      for (let t = r; t <= own + MAX_PUSH_METERS; t += STEP_METERS / 2) if (blocked(along(theta, t))) last = t;
      return last >= r ? last + STEP_METERS / 2 : r;
    });
    // A ray that grazes a precinct's corner would leave a spike: the carried line leaves and rejoins the ring no
    // steeper than `RING_SLOPE`, so it has no fold a street's width cannot take.
    carried.push(
      points.map((p, i) => {
        let r = wanted[i];
        for (let j = 0; j < points.length; j++) {
          const turn = Math.abs(Math.atan2(Math.sin(thetas[j] - thetas[i]), Math.cos(thetas[j] - thetas[i])));
          r = Math.max(r, wanted[j] - RING_SLOPE * owns[i] * turn);
        }
        return r === owns[i] ? p : along(thetas[i], r);
      })
    );
  }
  const onRing = (ring: Point[], theta: number) =>
    ring.reduce((best, q) =>
      Math.abs(Math.atan2(Math.sin(angle(q) - theta), Math.cos(angle(q) - theta))) <
      Math.abs(Math.atan2(Math.sin(angle(best) - theta), Math.cos(angle(best) - theta)))
        ? q
        : best
    );
  return {
    rings: carried.map(r => [...r, r[0]]),
    spokes: spokes.map(spoke =>
      spoke.map((p, i) => (i < carried.length && distance(p, hub) > 1e-6 ? onRing(carried[i], angle(p)) : p))
    )
  };
}
