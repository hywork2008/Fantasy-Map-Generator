import type RBush from "rbush";
import { nearestOnPolyline, pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { boxesMeet, boxOf } from "./boxes";
import { packedRing } from "./records";
import type { VectorPerimeterPlan } from "./types";

/** Largest share of a lot that may be trimmed away where it overlaps an adopted neighbour. */
const MAX_SLIVER_SHARE = 0.02;
/** The share of a lot, and the least area, a facility standing across it must leave for a house. */
export const FACILITY_CUT_KEEP = 0.5,
  FACILITY_CUT_MIN_M2 = 15,
  /** Area the rest of a cut lot may give up to become a rectangle. */
  FACILITY_CUT_SQUARING_LOSS = 0.15;
/**
 * The house a facility leaves of a lot it stands across: the rest becomes a house only as a rectangle, since an L or
 * a wedge beside the facility would be drawn as a squashed flat-roofed block (pre-acceptance U3). A four-sided rest
 * gives the rectangle inscribed in it, of at least half the lot and 15 m².
 */
export function restRectangle(rest: Point[], lotArea: number): Point[] | undefined {
  const quad = withoutStraightVertices(rest),
    square = quad.length === 4 ? squaredLot(quad, FACILITY_CUT_SQUARING_LOSS) : quad;
  if (square === quad || Math.abs(polygonArea(square)) < Math.max(FACILITY_CUT_MIN_M2, lotArea * FACILITY_CUT_KEEP))
    return undefined;
  return square;
}
/** The ring without vertices lying within 10 cm of the line through their neighbours. */
function withoutStraightVertices(ring: Point[]): Point[] {
  let out = ring.slice();
  for (let changed = true; changed && out.length > 3; ) {
    changed = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const a = out[(i + out.length - 1) % out.length],
        p = out[i],
        b = out[(i + 1) % out.length],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l < 0.1) {
        out = out.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return out;
}
/** An occupied outline 2 cm wider all round. */
function grownCutter(polygon: VectorPolygon): VectorPolygon {
  try {
    const grown = [offsetRing(polygon.outer, 0.02), offsetRing(polygon.outer, -0.02)].sort(
      (a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a))
    )[0];
    return { outer: grown, holes: [] };
  } catch {
    // An outline the offset cannot take (a near-degenerate corner) is used as it is.
    return polygon;
  }
}
/** Area a near-rectangular lot may give up to be squared (v17). */
const SQUARING_LOSS = 0.03;
/**
 * A four-sided lot within `SQUARING_LOSS` of a rectangle becomes the rectangle inscribed in it, square to its
 * longest side: block subdivision leaves lots a little skewed, and only a right-angled house takes the detailed
 * regional model (chimneys, quoins). The rectangle lies inside the lot, so no neighbour or street is touched.
 * Other lots are kept as drawn.
 */
export function squaredLot(polygon: Point[], maxLoss = SQUARING_LOSS): Point[] {
  if (polygon.length !== 4) return polygon;
  let longest = 0,
    axis: Point = [1, 0];
  for (let i = 0; i < 4; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % 4],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length > longest) {
      longest = length;
      axis = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    }
  }
  const normal: Point = [-axis[1], axis[0]],
    u = polygon.map(p => p[0] * axis[0] + p[1] * axis[1]),
    v = polygon.map(p => p[0] * normal[0] + p[1] * normal[1]),
    byU = [...u].sort((a, b) => a - b),
    byV = [...v].sort((a, b) => a - b),
    // The inner extremes: the second-lowest and second-highest coordinate on each axis.
    [u0, u1, v0, v1] = [byU[1], byU[2], byV[1], byV[2]];
  if (!(u1 - u0 > 1 && v1 - v0 > 1)) return polygon;
  const corners: Point[] = [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1]
  ].map(([a, b]) => [a * axis[0] + b * normal[0], a * axis[1] + b * normal[1]]);
  const area = Math.abs(polygonArea(polygon)),
    kept = (u1 - u0) * (v1 - v0);
  if (kept < area * (1 - maxLoss) || kept > area * (1 + 1e-9)) return polygon;
  if (!corners.every(c => pointInPolygon(c, polygon) || nearestOnPolyline(c, [...polygon, polygon[0]]).dist < 1e-6))
    return polygon;
  // Keep the lot's winding.
  return Math.sign(polygonArea(corners)) === Math.sign(polygonArea(polygon)) ? corners : corners.reverse();
}

/** A lot as adopted, and as packed for the record. */
export interface LotFit {
  ring: number[];
  polygon: Point[];
}
export type OccupiedIndex = RBush<{ minX: number; minY: number; maxX: number; maxY: number; polygon: VectorPolygon }>;
/** Lot fits of cached plan houses, by the occupied sites near the lot when it was fitted. */
const lotFits = new WeakMap<object, { key: string; fit?: LotFit }>();
/** The lot as adopted: whole, trimmed of slivers shared with occupied land, or undefined when it does not fit.
 * Pure in the lot and the sites near it, so a lot whose surroundings are unchanged reuses its last fit. */
export function fittedLot(
  house: VectorPerimeterPlan["houses"][number],
  origin: Point,
  occupied: OccupiedIndex,
  /** Facility outlines: a lot they cut keeps the rest of itself (pre-acceptance U3). */
  cutters: ReadonlySet<VectorPolygon> = new Set()
): LotFit | undefined {
  const first = packedRing(house.polygon, origin);
  if (!first) return undefined;
  const whole = unpackPoints(first, origin),
    near = occupied.search(boxOf(whole)).map(o => o.polygon),
    key = `${origin}|${JSON.stringify(near)}|${near.map(n => (cutters.has(n) ? 1 : 0)).join("")}`,
    known = lotFits.get(house);
  if (known?.key === key) return known.fit;
  const fit = fitLot(first, whole, origin, near, cutters);
  lotFits.set(house, { key, fit });
  return fit;
}
function fitLot(
  first: number[],
  whole: Point[],
  origin: Point,
  near: VectorPolygon[],
  cutters: ReadonlySet<VectorPolygon>
): LotFit | undefined {
  const site = { outer: whole, holes: [] },
    overlapping = near.filter(o => regionsOverlap([site], [o], 1e-5));
  if (!overlapping.length) return { ring: first, polygon: whole };
  // A lot a facility stands across keeps the rest of itself as a house lot, so the house closes up against the
  // facility's wall: at least half the lot and 15 m², in one piece.
  if (overlapping.some(o => cutters.has(o))) {
    const before = regionArea(site),
      // The facility's outline is widened by 2 cm, so the rest, rounded to the centimetre, still keeps off it.
      rest = regionBoolean(
        [site],
        overlapping.map(o => (cutters.has(o) ? grownCutter(o) : o)),
        "difference"
      ).filter(r => regionArea(r) > 0.05);
    if (rest.length !== 1 || rest[0].holes.length || !simpleContour(rest[0].outer, true)) return undefined;
    const area = regionArea(rest[0]);
    if (area < Math.max(FACILITY_CUT_MIN_M2, before * FACILITY_CUT_KEEP)) return undefined;
    const square = restRectangle(rest[0].outer, before);
    if (!square) return undefined;
    const ring = packedRing(square, origin);
    if (!ring) return undefined;
    const polygon = unpackPoints(ring, origin),
      kept = { outer: polygon, holes: [] };
    // Rounded to the centimetre, the rest must still keep off every site near it.
    if (near.some(o => regionsOverlap([kept], [o], 1e-5))) return undefined;
    return { ring, polygon };
  }
  // CE lots overlap their neighbours by slivers. Trimming the sliver keeps the row closed; a lot that loses
  // more than a sliver stays unbuilt, so no house ever shares land with another.
  const before = regionArea(site),
    trimmed = regionBoolean([site], overlapping, "difference");
  const kept = trimmed.length === 1 && !trimmed[0].holes.length ? packedRing(trimmed[0].outer, origin) : undefined;
  if (!kept) return undefined;
  const next = unpackPoints(kept, origin),
    trimmedSite = { outer: next, holes: [] };
  if (regionArea(trimmedSite) < before * (1 - MAX_SLIVER_SHARE)) return undefined;
  // The trimmed lot lies inside the whole one, so every site that can touch it is among `near`.
  const box = boxOf(next);
  if (near.some(o => boxesMeet(boxOf(o.outer), box) && regionsOverlap([trimmedSite], [o], 1e-5))) {
    // Rounded to the centimetre, the trimmed lot can still lap a neighbour by a sliver: trim it once more against
    // the neighbours widened by 2 cm (pre-acceptance U3: one lot in seven stayed empty for this alone).
    const again = regionBoolean([site], overlapping.map(grownCutter), "difference"),
      ring = again.length === 1 && !again[0].holes.length ? packedRing(again[0].outer, origin) : undefined;
    if (!ring) return undefined;
    const polygon = unpackPoints(ring, origin),
      retried = { outer: polygon, holes: [] };
    if (regionArea(retried) < before * (1 - MAX_SLIVER_SHARE)) return undefined;
    if (near.some(o => regionsOverlap([retried], [o], 1e-5))) return undefined;
    return { ring, polygon };
  }
  return { ring: kept, polygon: next };
}
