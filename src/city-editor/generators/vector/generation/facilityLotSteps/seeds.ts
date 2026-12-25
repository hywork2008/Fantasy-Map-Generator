import RBush from "rbush";
import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { facilityUseOf } from "@/city-editor/generators/facilityUses";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { type Box, boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { FacilityLot, FacilityLots } from "./lots";

/** Seeds tried per facility before it is reported as finding no room. */
const SEEDS_PER_REQUEST = 300;

/** The smiths and chandlers beyond the wall stand among the houses along the roads, not in a row of their own
 * (docs/plan/ce-outskirts-workshop-sizes.md §8.14): no two of them this close. */
export const ROADSIDE_APART_METERS = 40;

/** Orders the lots a facility may start from, by its use and by the facilities already standing. */
export function createSeedOrder(
  { lots, used, cellAllows, waterOf }: FacilityLots,
  center: Point,
  /** Street blocks a facility stands in, kept by the caller. */
  facilityCells: ReadonlySet<string>,
  /** Land that takes what the core has no room for. */
  spill: ((p: Point) => boolean) | undefined
) {
  const facilitySites = new RBush<Box & { polygon: VectorPolygon }>();
  // Smiths and chandlers among the houses along the roads, apart (§8.14).
  const roadside: Point[] = [];
  // Workshops close up into rows: a lot beside a facility comes first, then a lot of a street block holding one
  // (pre-acceptance U3; scattered one by one, each stood alone among empty lots).
  const besideFacility = (l: FacilityLot) =>
    facilitySites
      .search({ minX: l.box.minX - 1, minY: l.box.minY - 1, maxX: l.box.maxX + 1, maxY: l.box.maxY + 1 })
      .some(o => o.polygon.outer.some(p => nearestOnPolyline(p, [...l.polygon, l.polygon[0]]).dist < 1))
      ? 0
      : facilityCells.has(l.cellId)
        ? 1
        : 2;
  const besideRoadsideWorks = (l: FacilityLot) =>
    roadside.some(q => Math.hypot(q[0] - l.centroid[0], q[1] - l.centroid[1]) < ROADSIDE_APART_METERS) ? 1 : 0;
  const fromCenter = (l: FacilityLot) => Math.hypot(l.centroid[0] - center[0], l.centroid[1] - center[1]);
  return {
    /** Commerce takes the lots nearest the centre, a riverside works those nearest the water, the others the CE
     * occupancy draw. `failed` holds the lots that already took no site of this model. */
    seedsFor(request: BVFacilityRequest, spilt: boolean, failed: ReadonlySet<number>): FacilityLot[] {
      const bank = request.riverbankMaxDistanceMeters,
        wantsWater = bank !== undefined,
        outskirts = request.zone === "outskirts",
        commerce = facilityUseOf(request) === "commerce";
      return (
        lots
          .filter(
            l =>
              !used.has(l.i) &&
              !failed.has(l.i) &&
              (spilt ? !l.core && !!spill?.(l.centroid) : l.core !== outskirts) &&
              cellAllows(l.cellId, 1, l.core || spilt)
          )
          .filter(l => !wantsWater || waterOf(l.i) <= bank + 30)
          // Beyond the wall the lots clear of the other smiths and chandlers come first, then the rest.
          .map(l => ({
            l,
            near: outskirts ? besideRoadsideWorks(l) : wantsWater || commerce ? 0 : besideFacility(l)
          }))
          .sort(
            ({ l: a, near: na }, { l: b, near: nb }) =>
              na - nb ||
              (wantsWater ? waterOf(a.i) - waterOf(b.i) : commerce ? fromCenter(a) - fromCenter(b) : a.draw - b.draw)
          )
          .map(({ l }) => l)
          .slice(0, SEEDS_PER_REQUEST)
      );
    },
    record(request: BVFacilityRequest, placement: VectorPlacement, site: VectorPolygon): void {
      facilitySites.insert({ ...boxOf(site.outer), polygon: site });
      if (request.zone === "outskirts") roadside.push(placement.position);
    }
  };
}
