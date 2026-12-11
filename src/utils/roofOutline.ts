import type { Point } from "@/city-editor/types/primitives";

/** Edges shorter than this are a jog of the 1 cm outline grid, not a wall (docs/plan/house-kit.md §5.1). */
export const OUTLINE_JOG_METERS = 0.25;
/** A corner that turns less than this is a kink in a straight wall. */
export const OUTLINE_KINK_DEGREES = 10;
/** Outlines with more corners than this are curved on purpose (towers, apses) and are kept as drawn. */
const MAX_CLEANED_CORNERS = 8;
/** The cleaned outline may not gain or lose more than this share of the area. */
const MAX_AREA_CHANGE = 0.03;

function signedArea(ring: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function turnDegrees(a: Point, b: Point, c: Point): number {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    vx = c[0] - b[0],
    vy = c[1] - b[1];
  return (Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180) / Math.PI;
}

function convex(ring: readonly Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < ring.length; i++) {
    const turn = turnDegrees(ring[i], ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]);
    if (Math.abs(turn) < 1e-4) continue;
    if (sign && Math.sign(turn) !== sign) return false;
    sign = Math.sign(turn);
  }
  return true;
}

/**
 * The outline a house's walls and roof are built on: the lot outline without the centimetre jogs and slight kinks
 * that rounding to the 1 cm grid leaves. Such a jog makes a four-cornered house concave, and a concave house gets a
 * flat roof, so a thatched or tiled terrace house would otherwise stand under a flat thatch. Shortest jogs merge
 * first (both ends meet at their midpoint), then the straightest kinks go, so the result does not depend on where
 * the ring starts. Real corners stay where they are; outlines that would change by more than 3% of their area, or
 * that have many corners on purpose, are returned as drawn. The orientation of the input is kept.
 */
export function roofOutline(polygon: readonly Point[]): Point[] {
  const drawn = polygon.map(p => [p[0], p[1]] as Point);
  if (drawn.length < 4 || drawn.length > MAX_CLEANED_CORNERS) return drawn;
  const original = signedArea(drawn);
  if (!(Math.abs(original) > 1e-9)) return drawn;
  let ring = drawn.map(p => [p[0], p[1]] as Point);
  for (let guard = 0; guard < 32 && ring.length > 3; guard++) {
    let shortest = -1,
      length = OUTLINE_JOG_METERS;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < length) {
        length = d;
        shortest = i;
      }
    }
    if (shortest >= 0) {
      const j = (shortest + 1) % ring.length,
        a = ring[shortest],
        b = ring[j],
        mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      ring = ring.filter((_, k) => k !== shortest && k !== j);
      ring.splice(Math.min(shortest, ring.length), 0, mid);
      continue;
    }
    let straightest = -1,
      turn = OUTLINE_KINK_DEGREES;
    for (let i = 0; i < ring.length; i++) {
      const t = Math.abs(turnDegrees(ring[(i + ring.length - 1) % ring.length], ring[i], ring[(i + 1) % ring.length]));
      if (t < turn) {
        turn = t;
        straightest = i;
      }
    }
    if (straightest < 0) break;
    ring.splice(straightest, 1);
  }
  if (ring.length < 3) return drawn;
  const area = signedArea(ring);
  if (Math.sign(area) !== Math.sign(original) || Math.abs(area - original) > MAX_AREA_CHANGE * Math.abs(original))
    return drawn;
  return ring;
}

/** True when the lot is convex once its grid jogs are cleaned off (see `roofOutline`). */
export function isRoofOutlineConvex(polygon: readonly Point[]): boolean {
  return convex(roofOutline(polygon));
}
