import { pointInPolygon } from "@/city-editor/generators/geom";
import {
  createVectorGate,
  joinVectorGenerationAnchors,
  withInPlaceEdits
} from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor, pathIsClosed, pathSegmentIds } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import { distance, unit, widthAt } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { distanceToSegment, ringDistance } from "@/city-editor/generators/vector/geometry/rings";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { withDeferredValidation } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { roadEndpoints } from "./roadPorts";

/** Sine of the shallowest angle a road may cross a generated wall shape at (20 degrees). */
const WALL_CROSSING_SINE = Math.sin((20 * Math.PI) / 180);
/** Sine of the shallowest angle a river may cross a generated wall shape at (45 degrees), keeping water gates narrow. */
export const RIVER_WALL_CROSSING_SINE = Math.sin((45 * Math.PI) / 180);

/** Minimum crossing sine between `wall` and any path in `rivers`, or `Infinity` when none cross. */
export function minRiverCrossingSine(wall: VectorPath, rivers: readonly VectorPath[]): number {
  let minSine = Infinity;
  for (const river of rivers) {
    for (const hit of pathIntersections(wall, river)) {
      const a = unit(evaluateAnchor(wall, hit.a, true)),
        b = unit(evaluateAnchor(river, hit.b, true)),
        sine = Math.abs(a[0] * b[1] - a[1] * b[0]);
      if (sine < minSine) minSine = sine;
    }
  }
  return minSine;
}
/**
 * A wall shape can pass inside the end of an approach road that a site-sized ellipse always enclosed: a square's
 * sides run 0.71 of the way out. Such a road is continued straight toward the centre until just inside the wall,
 * so it reaches the town through a gate as the mesh editor's approach roads do (P4a). A continuation that would
 * cross water or miss the wall is not drawn.
 */
export function extendApproachesThroughWall(
  doc: VectorCityDocument,
  wallId: string,
  center: Point,
  settings: VectorGenerationSettings,
  extended: Set<string>
) {
  const wall = doc.paths[wallId],
    ring = samplePath(wall).map(s => s.point),
    water = allVectorWater(doc),
    blocked = [
      ...water,
      ...featureReservations(doc),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ],
    inset = wall.width.leftMeters + wall.width.rightMeters + settings.clearanceMeters + settings.roadWidthMeters;
  let number = 0;
  for (const road of Object.values(doc.paths).filter(
    p => p.role === "road" && !pathIsClosed(p) && !extended.has(p.id)
  )) {
    const inner = roadEndpoints(road).sort(
        (a, b) => distance(evaluateAnchor(road, a), center) - distance(evaluateAnchor(road, b), center)
      )[0],
      from = evaluateAnchor(road, inner);
    // A road that already reaches the centre (an FMG road) needs no continuation.
    if (distance(from, center) < 1) continue;
    const dir = unit([center[0] - from[0], center[1] - from[1]]),
      inside = pointInPolygon(from, ring),
      // An end inside the wall but within the gate's reach stops in the gate itself; it is carried on too.
      clear = ring.every((p, i) => distanceToSegment(from, p, ring[(i + 1) % ring.length]) >= inset);
    if (inside && clear) continue;
    let hit: Point | undefined = inside ? from : undefined,
      best = Infinity;
    for (let i = 0; i < ring.length && !inside; i++) {
      const t = segmentHit(from, center, ring[i], ring[(i + 1) % ring.length]);
      if (t !== undefined && t < best) {
        best = t;
        hit = [from[0] + (center[0] - from[0]) * t, from[1] + (center[1] - from[1]) * t];
      }
    }
    if (!hit) continue;
    const to: Point = [hit[0] + dir[0] * inset, hit[1] + dir[1] * inset];
    if (distance(from, center) <= distance(to, from)) continue;
    let id = `auto-approach:${number++}`;
    while (Object.hasOwn(doc.paths, id)) id = `auto-approach:${number++}`;
    const path: VectorPath = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([from, to], "polyline", false),
      width: { leftMeters: road.width.leftMeters, rightMeters: road.width.rightMeters, stations: [] }
    };
    if (regionsOverlap([pathSurface(path)], blocked, 1e-5)) continue;
    doc.paths[id] = path;
    joinVectorGenerationAnchors(doc, [inner, { pathId: id, segmentId: pathSegmentIds(path)[0], t: 0 }]);
    extended.add(road.id);
  }
}
/**
 * Whether every road and river crosses `wall` at 20 degrees or more and away from its corners, so each gate
 * opening lies on one straight run (P4a). With `blocked`, gates must also keep apart from one another and off
 * those sites (P4b: an old-town wall cut into laid streets).
 */
export function wallCrossingsFit(
  wall: VectorPath,
  crossers: VectorPath[],
  settings: VectorGenerationSettings,
  blocked?: VectorPolygon[],
  /** Let the wall itself cross the blocked sites; only its gates must keep off them. */
  crossSites = false
): boolean {
  const ring = samplePath(wall)
      .map(s => s.point)
      .filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-6),
    thickness = wall.width.leftMeters + wall.width.rightMeters,
    corners = (distance(ring[0], ring.at(-1)!) <= 1e-6 ? ring.slice(0, -1) : ring).filter((p, i, all) => {
      const a = all[(i + all.length - 1) % all.length],
        b = all[(i + 1) % all.length],
        u = unit([p[0] - a[0], p[1] - a[1]]),
        v = unit([b[0] - p[0], b[1] - p[1]]);
      return u[0] * v[0] + u[1] * v[1] < Math.cos((15 * Math.PI) / 180);
    }),
    gates: { at: Point; opening: number }[] = [];
  if (blocked && !crossSites && regionsOverlap([pathSurface(wall)], blocked, 1e-5)) return false;
  for (const other of crossers)
    for (const hit of pathIntersections(wall, other)) {
      const a = unit(evaluateAnchor(wall, hit.a, true)),
        b = unit(evaluateAnchor(other, hit.b, true)),
        sine = Math.abs(a[0] * b[1] - a[1] * b[0]),
        minSine = other.role === "river" ? RIVER_WALL_CROSSING_SINE : WALL_CROSSING_SINE;
      if (sine < minSine) return false;
      const width = widthAt(other, hit.b),
        at = evaluateAnchor(wall, hit.a),
        opening = (width.left + width.right) / sine + 2 * settings.clearanceMeters + 0.1;
      if (corners.some(c => distance(c, at) < opening * 0.75 + thickness)) return false;
      // Two openings in one stretch of wall (a meander grazing it, in and out) would overlap.
      if (gates.some(g => distance(g.at, at) < (g.opening + opening) / 2 + thickness)) return false;
      if (blocked) {
        const reach = opening / 2 + thickness;
        if (blocked.some(r => containsRegion([r], at) || ringDistance(at, r.outer) < reach)) return false;
      }
      gates.push({ at, opening });
    }
  return true;
}
/** Gates wherever a road or river crosses the wall. */
export function gateWall(doc: VectorCityDocument, id: string, settings: VectorGenerationSettings): VectorCityDocument {
  // Each gate is an edit of its own; the wall with all its gates is validated once.
  // The working copy is the attempt's own (`skeleton` discards it on failure), so the gates are added in place.
  return withDeferredValidation(() => withInPlaceEdits(() => gateEachCrossing(doc, id, settings)));
}
function gateEachCrossing(doc: VectorCityDocument, id: string, settings: VectorGenerationSettings): VectorCityDocument {
  for (const path of Object.values(doc.paths).filter(p => p.id !== id && (p.role === "road" || p.role === "river")))
    for (const hit of pathIntersections(doc.paths[id], path)) {
      const tangent = unit(evaluateAnchor(doc.paths[id], hit.a, true)),
        axis = unit(evaluateAnchor(path, hit.b, true)),
        width = widthAt(path, hit.b),
        angle = Math.abs(tangent[0] * axis[1] - tangent[1] * axis[0]);
      if (angle < 0.1) throw new Error("gate-access");
      const opening = (width.left + width.right) / angle + 2 * settings.clearanceMeters + 0.1;
      const prior = Object.values(doc.connections.gates).find(
        g =>
          g.wallPathId === id &&
          distance(evaluateAnchor(doc.paths[id], g.anchor), evaluateAnchor(doc.paths[id], hit.a)) < 1e-5
      );
      if (prior) {
        prior.widthMeters = Math.max(prior.widthMeters, opening);
        joinVectorGenerationAnchors(doc, [prior.anchor, hit.b]);
      } else doc = createVectorGate(doc, hit.a, hit.b, opening, path.role === "road" ? "passage" : "water");
    }
  return doc;
}
/** Parameter along `a`→`b` where it crosses segment `c`→`d`, if it does. */
function segmentHit(a: Point, b: Point, c: Point, d: Point): number | undefined {
  const r: Point = [b[0] - a[0], b[1] - a[1]],
    q: Point = [d[0] - c[0], d[1] - c[1]],
    den = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(den) < 1e-12) return undefined;
  const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den,
    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
}
