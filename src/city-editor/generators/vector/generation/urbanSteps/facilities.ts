import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { facilityUseOf } from "@/city-editor/generators/facilityUses";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { placeFacilitiesOnLots } from "@/city-editor/generators/vector/generation/facilityLots";
import { placeFacilitiesOnPlots } from "@/city-editor/generators/vector/generation/facilityPlots";
import { refitRetainedFacilities } from "@/city-editor/generators/vector/generation/facilityRefit";
import { isMiningWorks } from "@/city-editor/generators/vector/generation/miningWorks";
import type { VectorPerimeterPlan } from "@/city-editor/generators/vector/generation/perimeterPlan/types";
import {
  type createUrbanPacker,
  FACILITY_SEARCH_LIMITS,
  type UrbanPlaceResult,
  type UrbanSearchLimits
} from "@/city-editor/generators/vector/generation/urbanPacking";
import type { VectorWard } from "@/city-editor/generators/vector/generation/wards";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { ReservedWorks } from "./reservedWorks";
import type { VectorUrbanRun } from "./run";
import type { UrbanTown } from "./town";

export type UrbanPacker = ReturnType<typeof createUrbanPacker>;

/** The most placements a packed town holds. */
export const MAX_PACKED_PLACEMENTS = 1500;

export const facilitySearchLimits = (run: VectorUrbanRun | undefined): UrbanSearchLimits => ({
  totalAttempts: run?.facilityAttempts ?? FACILITY_SEARCH_LIMITS.totalAttempts,
  requestAttempts: run?.requestAttempts ?? FACILITY_SEARCH_LIMITS.requestAttempts
});

/** Facilities first, each on a frontage of its use, then the retries a capped search left over. Gives the attempts
 * spent. */
export function packFacilities(town: UrbanTown, packer: UrbanPacker): number {
  const { doc, run, ownedPlacements, unplacedFacilities } = town,
    { requests } = town.programme,
    limits = facilitySearchLimits(run),
    started = performance.now();
  let attempts = 0;
  const missReason = (request: BVFacilityRequest): "river" | "district" | "space" =>
    request.riverbankMaxDistanceMeters !== undefined && !allVectorWater(doc).length
      ? "river"
      : request.zone === "outskirts"
        ? "district"
        : "space";
  const own = (request: BVFacilityRequest, placement: NonNullable<UrbanPlaceResult["placement"]>) => {
    placement.building!.pool = facilityUseOf(request);
    ownedPlacements.push(placement.id);
  };
  for (const [requestIndex, request] of requests.entries()) {
    run?.progress?.("facilities", requestIndex, requests.length);
    if (ownedPlacements.includes(`urban:${request.id}`)) continue;
    const room = limits.totalAttempts - attempts;
    if (ownedPlacements.length >= MAX_PACKED_PLACEMENTS || room <= 0) {
      unplacedFacilities.push({ id: request.id, reason: "unsearched" });
      continue;
    }
    const result = packer.place(request, "facility", Math.min(limits.requestAttempts, room));
    attempts += result.attempts;
    if (result.placement) own(request, result.placement);
    else unplacedFacilities.push({ id: request.id, reason: result.incomplete ? "budget" : missReason(request) });
  }
  const retryIds = unplacedFacilities.filter(item => item.reason === "budget").map(item => item.id);
  // A short shared reserve revisits capped requests. It does not let one request spend the rest of the budget.
  const retryCeiling = Math.min(limits.totalAttempts, attempts + 4000);
  let stalls = 0;
  while (retryIds.length && attempts < retryCeiling && ownedPlacements.length < MAX_PACKED_PLACEMENTS) {
    if (stalls >= retryIds.length) break;
    const id = retryIds[0];
    const request = requests.find(item => item.id === id);
    if (!request) break;
    const result = packer.place(request, "facility", Math.min(40, retryCeiling - attempts));
    attempts += result.attempts;
    if (result.placement) {
      own(request, result.placement);
      const index = unplacedFacilities.findIndex(item => item.id === id);
      if (index >= 0) unplacedFacilities.splice(index, 1);
      retryIds.shift();
      stalls = 0;
    } else if (!result.incomplete) {
      const row = unplacedFacilities.find(item => item.id === id);
      if (row) row.reason = missReason(request);
      retryIds.shift();
      stalls = 0;
    } else if (result.attempts === 0) {
      retryIds.shift();
      stalls++;
    } else {
      retryIds.push(retryIds.shift()!);
      stalls = 0;
    }
  }
  if (run?.profile) run.profile.facilityMs = performance.now() - started;
  return attempts;
}

/**
 * Population facilities are larger than houses: each takes a run of whole CE lots of one street block, and the
 * houses then fill every other lot, so facilities close up to their neighbours lot line to lot line. Gives the street
 * blocks a facility stands in.
 */
export function placeFabricFacilities(
  town: UrbanTown,
  works: ReservedWorks,
  plan: VectorPerimeterPlan,
  wards: ReadonlyMap<string, VectorWard>
): Set<string> {
  const { doc, settings, continuation, run, ground, villageFabric, ownedPlacements, unplacedFacilities } = town,
    { tanneryRow, ropewalks, edgeWorks, miningWorks } = works,
    started = performance.now();
  // Facilities kept from before an edit follow the new plan's lines, or are placed again.
  for (const id of refitRetainedFacilities(doc, plan, continuation?.retainedPlacements ?? [])) {
    const at = ownedPlacements.indexOf(id);
    if (at >= 0) ownedPlacements.splice(at, 1);
  }
  // Burgage plots take facilities on whole plots (docs/plan/ce-burgage-plot-fabric.md B3); compact lots as before.
  const requests = town.programme.requests.filter(
      r =>
        !ownedPlacements.includes(`urban:${r.id}`) &&
        !tanneryRow.unplaced.some(u => u.id === r.id) &&
        !ropewalks.unplaced.some(u => u.id === r.id) &&
        !edgeWorks.offMap.some(u => u.id === r.id) &&
        !isMiningWorks(r)
    ),
    // A park ward stays a lawn (P7c); its lots never take a facility.
    barred = (id: string) => !villageFabric && wards.get(id)?.ward === "park",
    spill = ground.planCore ? ground.inside : ground.walls.length ? () => true : undefined,
    lots = plan.plotFabric
      ? placeFacilitiesOnPlots(
          doc,
          plan,
          requests,
          ground.core,
          tanneryRow.placed,
          barred,
          ...(spill ? [{ spill }] : [])
        )
      : placeFacilitiesOnLots(doc, plan, requests, ground.core, tanneryRow.placed, barred, {
          ...(isCompactV2Fabric(settings.plotFabric) || isSubdividedFabric(settings.plotFabric)
            ? { compactV2: true }
            : {}),
          ...(spill ? { spill } : {})
        });
  unplacedFacilities.push(...tanneryRow.unplaced, ...ropewalks.unplaced, ...edgeWorks.offMap, ...miningWorks.offMap);
  ownedPlacements.push(...lots.placed);
  unplacedFacilities.push(...lots.unplaced);
  // Facilities kept from before an edit keep the street block they stand in recorded too.
  for (const id of continuation?.retainedPlacements ?? []) {
    const p = doc.placements[id];
    if (!p?.building?.entrances.some(e => e.fabricLine !== undefined)) continue;
    for (const d of plan.districts)
      for (const c of d.cells) if (pointInPolygon(polygonCentroid(p.site.outer), c.ring)) lots.cells.add(c.id);
  }
  if (run?.profile) run.profile.facilityMs = performance.now() - started;
  return lots.cells;
}
