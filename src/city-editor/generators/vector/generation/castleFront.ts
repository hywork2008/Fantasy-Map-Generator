/** The side of the precinct a castle faces with, and its gate side. */

import { polygonArea } from "@/city-editor/generators/geom";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorReliefCastleLandformPart } from "@/city-editor/types/vector/relief";

/** Minimum curtain side length for an open town-side curtain so a gate and barbican clear the town-wall junctions. */
const MIN_OPEN_GATE_SIDE_METERS = 24;

/**
 * Start a fort's level ground before its gate at the gate's curtain, not the precinct's edge (§6, H5): the precinct's
 * margin before the gate would otherwise fall away from the summit under the gate's barbican. Its far end stays where
 * it was laid. Before the road is laid, so it is routed on that ground.
 */
export function settleCastleFront(part: VectorReliefCastleLandformPart, curtainInsetMeters: number) {
  const side = part.front?.origin;
  if (!part.front || !side) return;
  part.front = {
    ...part.front,
    lengthMeters: part.front.lengthMeters + curtainInsetMeters,
    origin: [
      side[0] - Math.cos(part.approachRadians) * curtainInsetMeters,
      side[1] - Math.sin(part.approachRadians) * curtainInsetMeters
    ]
  };
}

/**
 * The side of a closed precinct `facingSide` opens a gate on towards `towards`, with its outward normal: a fort's
 * landform runs its level ground out square from it (fort approach consistency §6).
 */
export function precinctSideFacing(precinct: Point[], towards: Point): { mid: Point; normal: Point } {
  const mid = facingSide(precinct, towards),
    centre: Point = [
      precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
      precinct.reduce((n, p) => n + p[1], 0) / precinct.length
    ],
    i = precinct.findIndex(
      (a, k) =>
        distance(mid, [
          (a[0] + precinct[(k + 1) % precinct.length][0]) / 2,
          (a[1] + precinct[(k + 1) % precinct.length][1]) / 2
        ]) < 1e-9
    ),
    a = precinct[i],
    b = precinct[(i + 1) % precinct.length],
    length = distance(a, b) || 1;
  let normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  if (normal[0] * (mid[0] - centre[0]) + normal[1] * (mid[1] - centre[1]) < 0) normal = [-normal[0], -normal[1]];
  return { mid, normal };
}

export function precinctSideToward(precinct: Point[], radians: number): Point {
  const centre: Point = [
    precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
    precinct.reduce((n, p) => n + p[1], 0) / precinct.length
  ];
  // Outward by the ring's winding, not by the centre: a side set back in a bay of the ring still faces out of it.
  const outward = polygonArea(precinct) < 0 ? 1 : -1;
  let best: { mid: Point; score: number } | undefined;
  for (let i = 0; i < precinct.length; i++) {
    const a = precinct[i],
      b = precinct[(i + 1) % precinct.length],
      length = distance(a, b);
    if (length < 1e-6) continue;
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      normal: Point = [((b[1] - a[1]) / length) * outward, (-(b[0] - a[0]) / length) * outward],
      out = distance(mid, centre) || 1;
    // Square to the bearing, and on its side of the precinct.
    const score =
      normal[0] * Math.cos(radians) +
      normal[1] * Math.sin(radians) +
      0.5 * (((mid[0] - centre[0]) * Math.cos(radians) + (mid[1] - centre[1]) * Math.sin(radians)) / out) +
      length * 1e-6;
    if (!best || score > best.score) best = { mid, score };
  }
  return best?.mid ?? centre;
}

/** The middle of the side of `precinct` (or an open curtain line) that faces `towards`: a gate there opens square to its side. */
export function facingSide(precinct: Point[], towards: Point, open = false): Point {
  const centre: Point = [
      precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
      precinct.reduce((n, p) => n + p[1], 0) / precinct.length
    ],
    count = open ? Math.max(0, precinct.length - 1) : precinct.length,
    sides = Array.from({ length: count }, (_, i) => {
      const a = precinct[i],
        b = precinct[(i + 1) % precinct.length];
      return {
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point,
        length: distance(a, b)
      };
    }),
    pool =
      open && sides.some(s => s.length >= MIN_OPEN_GATE_SIDE_METERS)
        ? sides.filter(s => s.length >= MIN_OPEN_GATE_SIDE_METERS)
        : sides;
  return pool.sort(
    (p, q) =>
      (q.mid[0] - centre[0]) * (towards[0] - centre[0]) +
      (q.mid[1] - centre[1]) * (towards[1] - centre[1]) -
      ((p.mid[0] - centre[0]) * (towards[0] - centre[0]) + (p.mid[1] - centre[1]) * (towards[1] - centre[1]))
  )[0].mid;
}
