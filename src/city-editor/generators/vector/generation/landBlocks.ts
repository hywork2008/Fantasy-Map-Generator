import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { distance, gateOpening } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";

/** Where a ring touches itself: a vertex on a non-adjacent edge (a pinch the validator rejects). */
export function contourFaults(ring: Point[]): Point[] {
  if (simpleContour(ring, true)) return [];
  const n = ring.length,
    faults: Point[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (j === i || (j + 1) % n === i) continue;
      if (pointSegmentDistance(ring[i], ring[j], ring[(j + 1) % n]) < 0.05) faults.push(ring[i]);
    }
  return faults.length ? faults : [polygonCentroid(ring)];
}
export function wallSurfaces(doc: VectorCityDocument): VectorPolygon[] {
  return Object.values(doc.paths)
    .filter(p => p.role === "wall")
    .flatMap(p =>
      regionBoolean(
        [pathSurface(p)],
        Object.values(doc.connections.gates)
          .filter(g => g.wallPathId === p.id)
          .map(g => ({ outer: gateOpening(doc, g), holes: [] })),
        "difference"
      )
    );
}
export function freeLand(doc: VectorCityDocument): VectorPolygon[] {
  const obstacles = [
    ...featureReservations(doc),
    ...allVectorWater(doc),
    ...wallSurfaces(doc),
    ...Object.values(doc.regions)
      .filter(r => r.kind === "reservation")
      .map(r => ({ outer: r.outer, holes: r.holes })),
    ...vectorOccupiedSites(doc, "reserved")
  ];
  return regionBoolean(doc.site!.domain, obstacles, "difference");
}
export function reachablePaths(doc: VectorCityDocument, center: Point): Set<string> {
  const nodes = Object.values(doc.connections.nodes);
  if (!nodes.length) return new Set();
  const root = [...nodes].sort((a, b) => distance(a.position, center) - distance(b.position, center))[0],
    reached = new Set([root.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of Object.values(doc.connections.edges))
      if (reached.has(edge.fromNodeId) || reached.has(edge.toNodeId)) {
        if (!reached.has(edge.fromNodeId) || !reached.has(edge.toNodeId)) changed = true;
        reached.add(edge.fromNodeId);
        reached.add(edge.toNodeId);
      }
  }
  return new Set(
    Object.values(doc.connections.edges)
      .filter(e => reached.has(e.fromNodeId) && reached.has(e.toNodeId))
      .map(e => e.pathId)
  );
}
function frontages(region: VectorPolygon, road: VectorPath): VectorBlock["frontage"] {
  const result: VectorBlock["frontage"] = [],
    surface = pathSurface(road);
  for (const ring of [region.outer, ...region.holes])
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        len = Math.hypot(dx, dy);
      if (len < 1e-7) continue;
      for (const boundary of [surface.outer, ...surface.holes])
        for (let j = 0; j < boundary.length; j++) {
          const p = boundary[j],
            q = boundary[(j + 1) % boundary.length];
          if (
            Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len > 1e-5 ||
            Math.abs(dx * (q[1] - a[1]) - dy * (q[0] - a[0])) / len > 1e-5
          )
            continue;
          const t = (r: Point) => ((r[0] - a[0]) * dx + (r[1] - a[1]) * dy) / (len * len),
            lo = Math.max(0, Math.min(t(p), t(q))),
            hi = Math.min(1, Math.max(t(p), t(q)));
          if ((hi - lo) * len > 1e-5)
            result.push({
              pathId: road.id,
              from: [a[0] + dx * lo, a[1] + dy * lo],
              to: [a[0] + dx * hi, a[1] + dy * hi],
              lengthMeters: (hi - lo) * len
            });
        }
    }
  return result;
}
/** Clipping can leave a zero-width spike (A, B, A) where a lane end touches a block edge. The spike encloses
 * no land, so removing it keeps the area while making the ring simple; rings that collapse are dropped. */
function withoutSpikes(ring: Point[]): Point[] {
  const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) <= 1e-9 && Math.abs(a[1] - b[1]) <= 1e-9;
  const result = ring.slice();
  let changed = true;
  while (changed && result.length >= 3) {
    changed = false;
    for (let i = 0; i < result.length && result.length >= 3; i++) {
      const previous = result[(i - 1 + result.length) % result.length],
        next = result[(i + 1) % result.length];
      if (same(result[i], next)) {
        result.splice(i, 1);
        changed = true;
        break;
      }
      if (same(previous, next)) {
        // Drop the spike tip and the duplicate that returns to its base.
        const j = (i + 1) % result.length;
        result.splice(Math.max(i, j), 1);
        result.splice(Math.min(i, j), 1);
        changed = true;
        break;
      }
    }
  }
  return result;
}
function despike(polygons: VectorPolygon[]): VectorPolygon[] {
  return polygons.flatMap(p => {
    const outer = withoutSpikes(p.outer);
    if (outer.length < 3 || regionArea({ outer, holes: [] }) <= 1e-9) return [];
    const holes = p.holes.map(withoutSpikes).filter(h => h.length >= 3 && regionArea({ outer: h, holes: [] }) > 1e-9);
    return [{ outer, holes }];
  });
}
/** The clipping library may return a hole that touches its outer ring at a vertex (a reservation box against a
 * road, say). A saved block needs every hole strictly inside, so such a hole is grown by 1 cm about its centre
 * and cut again: it becomes a notch in the outline. Seeds whose skeleton hit this failed to generate at all. */
function openTouchingHoles(polygons: VectorPolygon[]): VectorPolygon[] {
  // Opening one hole can leave another touching the new outline (a crossing restored a few ulps off a grid line):
  // opened again, a few times at most.
  for (let round = 0; round < 3 && polygons.some(touchingHoles); round++) polygons = openTouchingHolesOnce(polygons);
  return polygons;
}
const touchingHoles = (polygon: VectorPolygon) =>
  polygon.holes.some(h => h.some(p => !pointInPolygon(p, polygon.outer)));
function openTouchingHolesOnce(polygons: VectorPolygon[]): VectorPolygon[] {
  return polygons.flatMap(polygon => {
    const touching = polygon.holes.filter(h => h.some(p => !pointInPolygon(p, polygon.outer)));
    if (!touching.length) return [polygon];
    const grown = touching.map(hole => {
      const c = polygonCentroid(hole);
      return {
        outer: hole.map(p => {
          const d = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1;
          return [p[0] + ((p[0] - c[0]) / d) * 0.01, p[1] + ((p[1] - c[1]) / d) * 0.01] as Point;
        }),
        holes: []
      };
    });
    return regionBoolean(
      [{ outer: polygon.outer, holes: polygon.holes.filter(h => !touching.includes(h)) }],
      grown,
      "difference"
    );
  });
}
/** Bands 2 cm wide along every edge of a ring. */
const edgeBands = (ring: readonly Point[]): VectorPolygon[] =>
  ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy) || 1,
      nx = (-dy / l) * 0.01,
      ny = (dx / l) * 0.01,
      ex = (dx / l) * 0.01,
      ey = (dy / l) * 0.01;
    return {
      outer: [
        [a[0] - ex + nx, a[1] - ey + ny],
        [b[0] + ex + nx, b[1] + ey + ny],
        [b[0] + ex - nx, b[1] + ey - ny],
        [a[0] - ex - nx, a[1] - ey - ny]
      ] as Point[],
      holes: []
    };
  });
/** A road whose side lies exactly on a block edge can leave the clipped land as one ring whose edges overlap
 * (two blocks joined along a shared line), which is not a simple outline. Such a ring is shaved by 1 cm along
 * every edge, which separates the pieces; simple outlines are kept untouched. A hole can come out the same way (a
 * turned civic centre's lane along its precincts, a rounding apart): it is grown by 1 cm, which closes the seam. */
function splitOverlappingOutlines(polygons: VectorPolygon[]): VectorPolygon[] {
  return polygons
    .flatMap(polygon => {
      const seamed = polygon.holes.filter(h => !simpleContour(h, true));
      if (!seamed.length) return [polygon];
      return regionBoolean(
        [{ outer: polygon.outer, holes: polygon.holes.filter(h => !seamed.includes(h)) }],
        seamed.flatMap(h => [{ outer: h, holes: [] }, ...edgeBands(h)]),
        "difference"
      );
    })
    .flatMap(polygon =>
      simpleContour(polygon.outer, true) ? [polygon] : regionBoolean([polygon], edgeBands(polygon.outer), "difference")
    );
}
export function deriveVectorBlocks(doc: VectorCityDocument, extra: VectorPolygon[] = []): VectorBlock[] {
  const roads = Object.values(doc.paths).filter(p => p.role === "road"),
    land = splitOverlappingOutlines(
      openTouchingHoles(despike(regionBoolean(freeLand(doc), [...roads.map(pathSurface), ...extra], "difference")))
      // A thread the clip leaves where three street ends meet folds onto itself and encloses nothing.
    ).filter(p => regionArea(p) >= 1e-3 || simpleContour(p.outer, true)),
    reachable = reachablePaths(doc, doc.site!.center);
  return land.map((polygon, i) => {
    const frontage = roads.flatMap(p => frontages(polygon, p));
    return {
      id: `block:${i}`,
      outer: polygon.outer,
      holes: polygon.holes,
      areaMeters2: regionArea(polygon),
      frontage,
      reachable: frontage.some(f => reachable.has(f.pathId))
    };
  });
}
