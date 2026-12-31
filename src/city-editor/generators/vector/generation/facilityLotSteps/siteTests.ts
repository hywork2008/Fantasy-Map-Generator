import { pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { facilityLand } from "@/city-editor/generators/vector/generation/facilityLand";
import { type FacilityLines, segmentMeets } from "@/city-editor/generators/vector/generation/facilityLines";
import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import type { VectorPerimeterPlan } from "@/city-editor/generators/vector/generation/perimeterPlan/types";
import {
  regionContains,
  regionsExceed,
  regionsOverlap,
  ringSurelyApart,
  ringSurelyInside
} from "@/city-editor/generators/vector/geometry/regions";
import { surfacesOverlap } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** Sample step when testing that a facility's site lies wholly on the lots it takes. */
const SAMPLE_METERS = 1;

export type SiteTests = ReturnType<typeof createSiteTests>;

/** Where a facility's site may lie: within its street block, clear of its lanes, of land taken and of the lines. */
export function createSiteTests(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  { lines, crossIndex, surfaceOf }: FacilityLines
) {
  const cells = new Map(plan.districts.flatMap(d => d.cells.map(c => [c.id, c] as const)));
  const { occupied, protectedLand } = facilityLand(doc);
  // Each street block's outline, indexed once: the sites are sampled against it point by point.
  const ringTests = new Map<string, (p: Point) => boolean>();
  const ringTest = (cellId: string, ring: Point[]) => {
    let test = ringTests.get(cellId);
    if (!test) {
      test = regionContains({ outer: ring, holes: [] });
      ringTests.set(cellId, test);
    }
    return test;
  };
  /** Whether every sample of a convex outline falls inside the street block's own. */
  const samplesInside = (hull: Point[], cellId: string, ring: Point[]) => {
    const inRing = ringTest(cellId, ring),
      box = boxOf(hull);
    for (let x = box.minX + SAMPLE_METERS / 2; x < box.maxX; x += SAMPLE_METERS)
      for (let y = box.minY + SAMPLE_METERS / 2; y < box.maxY; y += SAMPLE_METERS)
        if (pointInPolygon([x, y], hull) && !inRing([x, y])) return false;
    return true;
  };
  /** A facility never stands across a lane of its street block. */
  const crossesOwnLane = (hull: Point[], cellId: string) => {
    const box = boxOf(hull);
    return (cells.get(cellId)?.lanes ?? []).some(lane =>
      lane.points.slice(1).some((b, k) => {
        const a = lane.points[k],
          reach = lane.widthMeters / 2;
        // No sample of a lane piece away from the site's bounds can fall inside it.
        if (
          Math.min(a[0], b[0]) - reach > box.maxX ||
          Math.max(a[0], b[0]) + reach < box.minX ||
          Math.min(a[1], b[1]) - reach > box.maxY ||
          Math.max(a[1], b[1]) + reach < box.minY
        )
          return false;
        return !apartFromConvex(a, b, reach, hull) && segmentMeets(a, b, lane.widthMeters, hull);
      })
    );
  };
  return {
    occupied,
    protectedLand,
    /** Whether an outline lies wholly in its street block and off the block's lanes. */
    fitsBlock(hull: Point[], cellId: string): boolean {
      const ring = cells.get(cellId)!.ring,
        // Every sample of an outline surely inside the block is too.
        surely = ringSurelyInside(hull, ring);
      if (!surely && !samplesInside(hull, cellId, ring)) return false;
      if (crossesOwnLane(hull, cellId)) return false;
      // The samples can miss a corner of the outline across the block's edge, which the whole lots used to hide.
      return surely || !regionsExceed([{ outer: hull, holes: [] }], [{ outer: ring, holes: [] }], 0.01);
    },
    onTakenLand: (site: VectorPolygon) =>
      occupied
        .search(boxOf(site.outer))
        .some(o => !apart(site.outer, o.polygon) && regionsOverlap([site], [o.polygon], 1e-5)),
    onProtectedLand: (site: VectorPolygon) =>
      protectedLand.search(boxOf(site.outer, 1e-6)).some(o => surfacesOverlap(site, o.polygon)),
    /** Whether a street or lane of the plan runs into a parcel (the CE lots keep off them; a site wider than its seed
     * lot can still reach a bend), tested on the line surfaces the fabric records keep. */
    crossesLine: (site: VectorPolygon) =>
      crossIndex.search(boxOf(site.outer, 4)).some(item => {
        if (!lines[item.k].fabric) return false;
        const surface = surfaceOf(item.k);
        return !!surface && !apart(site.outer, surface) && regionsOverlap([site], [surface], 1e-6);
      })
  };
}

/** Whether two outlines surely share no land. A building set against a lot line touches what stands beyond it: one side
 * of a convex outline then parts the two, which `ringSurelyApart` leaves open. */
function apart(ring: Point[], polygon: VectorPolygon): boolean {
  return (isConvex(ring) && beyondOneSide(ring, polygon.outer)) || ringSurelyApart(ring, polygon);
}

function isConvex(ring: Point[]): boolean {
  const way = Math.sign(polygonArea(ring));
  return ring.every((p, i) => {
    const q = ring[(i + 1) % ring.length],
      r = ring[(i + 2) % ring.length];
    return way * ((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])) <= 0;
  });
}

/** Whether all of `points` lies beyond the line of one side of a convex ring, to within a nanometre. */
function beyondOneSide(ring: Point[], points: Point[]): boolean {
  // Positive on the outer side.
  const way = Math.sign(polygonArea(ring));
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length],
      dx = q[0] - p[0],
      dy = q[1] - p[1],
      slack = 1e-9 * Math.hypot(dx, dy);
    if (slack && points.every(v => way * (dx * (v[1] - p[1]) - dy * (v[0] - p[0])) >= -slack)) return true;
  }
  return false;
}

/** Whether everything within `reach` of the segment ab surely lies outside a convex ring: beyond one of its edges. */
function apartFromConvex(a: Point, b: Point, reach: number, ring: Point[]): boolean {
  const way = Math.sign(polygonArea(ring));
  if (!way) return false;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length],
      dx = q[0] - p[0],
      dy = q[1] - p[1],
      least = (reach + 1e-6) * Math.hypot(dx, dy);
    // Signed distances times the edge's length, positive on the ring's outer side.
    if (
      least > 0 &&
      way * (dx * (a[1] - p[1]) - dy * (a[0] - p[0])) > least &&
      way * (dx * (b[1] - p[1]) - dy * (b[0] - p[0])) > least
    )
      return true;
  }
  return false;
}
