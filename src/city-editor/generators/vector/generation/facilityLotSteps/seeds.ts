import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { facilityUseOf } from "@/city-editor/generators/facilityUses";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { FacilityLot, FacilityLots } from "./lots";

/** Seeds tried per facility before it is reported as finding no room. */
const SEEDS_PER_REQUEST = 300;

/** The smiths and chandlers beyond the wall stand among the houses along the roads, not in a row of their own
 * (docs/plan/ce-outskirts-workshop-sizes.md §8.14): no two of them this close. */
export const ROADSIDE_APART_METERS = 40;

/** A lot this close to a facility stands beside it. */
const BESIDE_METERS = 1;

/** How near a lot lies to a facility that stands: beside it, in its street block, or neither. */
const BESIDE = 0,
  SAME_BLOCK = 1,
  APART = 2;

/** Orders the lots a facility may start from, by its use and by the facilities already standing. */
export function createSeedOrder(
  { lots, used, within, cellAllows, waterOf }: FacilityLots,
  center: Point,
  /** Land that takes what the core has no room for. */
  spill: ((p: Point) => boolean) | undefined
) {
  // Smiths and chandlers among the houses along the roads, apart (§8.14).
  const roadside: Point[] = [];
  // Workshops close up into rows: a lot beside a facility comes first, then a lot of a street block holding one
  // (pre-acceptance U3; scattered one by one, each stood alone among empty lots).
  const nearness = new Uint8Array(lots.length).fill(APART);
  const besideRoadsideWorks = (l: FacilityLot) =>
    roadside.some(q => Math.hypot(q[0] - l.centroid[0], q[1] - l.centroid[1]) < ROADSIDE_APART_METERS) ? 1 : 0;
  const fromCenter = lots.map(l => Math.hypot(l.centroid[0] - center[0], l.centroid[1] - center[1])),
    byCenter = [...lots].sort((a, b) => fromCenter[a.i] - fromCenter[b.i]),
    byDraw = [...lots].sort((a, b) => a.draw - b.draw);
  return {
    /** Commerce takes the lots nearest the centre, a riverside works those nearest the water, the others the CE
     * occupancy draw. `failed` holds the lots that already took no site of this model. The lots are found as they are
     * asked for: a facility mostly takes one of the first few. */
    *seedsFor(request: BVFacilityRequest, spilt: boolean, failed: ReadonlySet<number>): Generator<FacilityLot, void> {
      const bank = request.riverbankMaxDistanceMeters,
        outskirts = request.zone === "outskirts",
        commerce = facilityUseOf(request) === "commerce";
      const free = (l: FacilityLot) =>
        !used.has(l.i) &&
        !failed.has(l.i) &&
        (spilt ? !l.core && !!spill?.(l.centroid) : l.core !== outskirts) &&
        cellAllows(l.cellId, 1, l.core || spilt);
      // Beyond the wall the lots clear of the other smiths and chandlers come first, then the rest.
      if (bank !== undefined) {
        yield* lots
          .filter(l => free(l) && waterOf(l.i) <= bank + 30)
          .map(l => ({ l, near: outskirts ? besideRoadsideWorks(l) : 0 }))
          .sort(({ l: a, near: na }, { l: b, near: nb }) => na - nb || waterOf(a.i) - waterOf(b.i))
          .map(({ l }) => l)
          .slice(0, SEEDS_PER_REQUEST);
        return;
      }
      // Already in their order, the lots only part by what stands near them.
      let left = SEEDS_PER_REQUEST;
      for (const rank of outskirts ? [0, 1] : commerce ? [0] : [BESIDE, SAME_BLOCK, APART])
        for (const l of commerce ? byCenter : byDraw) {
          if (!commerce && (outskirts ? besideRoadsideWorks(l) : nearness[l.i]) !== rank) continue;
          if (!free(l)) continue;
          yield l;
          if (!--left) return;
        }
    },
    record(request: BVFacilityRequest, placement: VectorPlacement, site: VectorPolygon, cellId: string): void {
      for (const l of lots) if (l.cellId === cellId && nearness[l.i] === APART) nearness[l.i] = SAME_BLOCK;
      for (const l of within(boxOf(site.outer, BESIDE_METERS * 1.01)))
        if (
          nearness[l.i] !== BESIDE &&
          site.outer.some(p => nearestOnPolyline(p, [...l.polygon, l.polygon[0]]).dist < BESIDE_METERS)
        )
          nearness[l.i] = BESIDE;
      if (request.zone === "outskirts") roadside.push(placement.position);
    }
  };
}
