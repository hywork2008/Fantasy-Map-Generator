import { bvFacilityAsset } from "@/city-editor/generators/bvFacilityAsset";
import { isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { reattachFabricEntrances } from "@/city-editor/generators/vector/editing/fabricHouses";
import { inMarketFunnel, vectorCommercePlan } from "@/city-editor/generators/vector/generation/commerce";
import {
  type VectorGrowthPlan,
  vectorGrowthPlan,
  vectorGrowthRegionOf
} from "@/city-editor/generators/vector/generation/growthPlan";
import { placeVectorPerimeterHouses } from "@/city-editor/generators/vector/generation/perimeterPlan/houses";
import {
  vectorApproachBands,
  vectorSuburbanLots,
  vectorWallOutskirts
} from "@/city-editor/generators/vector/generation/suburbs";
import { trimTownDeadEnds } from "@/city-editor/generators/vector/generation/townDeadEnds";
import { HOUSING_SEARCH_LIMITS, type UrbanSearchLimits } from "@/city-editor/generators/vector/generation/urbanPacking";
import { streetBlockOf, wardHeightKind } from "@/city-editor/generators/vector/generation/wards";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { TownDistricts } from "./districts";
import { MAX_PACKED_PLACEMENTS, type UrbanPacker } from "./facilities";
import { type ReservedWorks, tanneryYards } from "./reservedWorks";
import type { VectorUrbanProfile, VectorUrbanRun } from "./run";
import type { TownStreetPlan } from "./streetPlan";
import type { UrbanTown } from "./town";

/** How far the search for houses came. */
export interface HousingResult {
  attempts: number;
  stop: VectorUrbanProfile["housingStop"];
}

export const housingSearchLimits = (run: VectorUrbanRun | undefined): UrbanSearchLimits => ({
  totalAttempts: run?.housingAttempts ?? HOUSING_SEARCH_LIMITS.totalAttempts,
  requestAttempts: run?.housingAttempts ?? HOUSING_SEARCH_LIMITS.requestAttempts
});

/** An FMG burg's growth plan, with the dwellings left to each region: spent as its houses are built. */
export interface TownGrowth {
  plan: VectorGrowthPlan;
  budget: Record<string, number>;
}

/** An FMG burg with an urban-morphology profile builds its outside budget along its growth regions (P9e-2). */
export function townGrowth(doc: VectorCityDocument): TownGrowth | undefined {
  const plan = vectorGrowthPlan(doc);
  return plan && { plan, budget: Object.fromEntries(plan.regions.map(r => [r.id, r.budget])) };
}

function growthRegions(doc: VectorCityDocument, growth: TownGrowth | undefined) {
  if (!growth) return undefined;
  const { plan, budget } = growth,
    wallLines = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(p => samplePath(p).map(q => q.point)),
    wallDistance = (p: Point) => Math.min(...wallLines.map(w => nearestOnPolyline(p, w).dist));
  return {
    region: (polygon: Point[], spare?: boolean) =>
      vectorGrowthRegionOf(plan, polygon, wallDistance, !spare, id => (budget[id] ?? 0) > 0)?.id,
    budget,
    reach: (polygon: Point[]) => wallDistance(polygonCentroid(polygon))
  };
}

/** Whether a street block's houses stand whatever the demand. */
function alwaysBuilt(
  { doc, source, settings }: UrbanTown,
  { districts, wards }: TownDistricts
): (id: string) => boolean {
  const ribbon = !source.site.descriptor?.urbanMorphology && vectorApproachBands(doc).bands.length > 0,
    // A town whose wall holds a share of it (P9h-3) builds its residential outskirts and its roadside beyond them to
    // the demand, as the mesh editor's outskirts cells: they are its own land, not a ribbon raised whatever the demand.
    outsideBlocks = vectorWallOutskirts(doc)
      ? new Set<string>()
      : new Set(districts.filter(d => !d.inside).map(d => streetBlockOf(d.id))),
    compactV2 = isCompactV2Fabric(settings.plotFabric) || isSubdividedFabric(settings.plotFabric);
  // The shanty, and (on legacy fabrics) the roadside ribbon beyond the wall, stand whatever the demand (P6h, P7a).
  // On compact-v2, outside ribbon houses are built only when the walled interior overflows, avoiding surplus suburbs
  // while empty land sits inside the wall.
  return id => wards.get(id)?.ward === "shanty" || (!compactV2 && ribbon && outsideBlocks.has(id));
}

/** Whether a lot may hold its house. */
function lotKeeper(
  town: UrbanTown,
  works: ReservedWorks,
  { wards, districtOfCell }: TownDistricts,
  outskirts: TownStreetPlan["outskirts"],
  grows: boolean
): (id: string, polygon: Point[], residential: boolean, spare?: boolean) => boolean {
  const { doc, villageFabric } = town,
    { inside } = town.ground,
    suburbanLots = vectorSuburbanLots(doc, (id: string) => wards.get(id)?.ward === "shanty", tanneryYards(town, works)),
    commercePlan = vectorCommercePlan(doc);
  return (id, polygon, residential, spare) =>
    // A park ward holds no house while the rest of the town houses the demand; its block becomes the park's
    // lawn (P7c). A town short of room builds on it in the second pass instead.
    // A village's tofts are all homes; its green is its open space (ce-meshless-roadside-burgage-village.md V5).
    (residential || villageFabric || wards.get(id)?.ward !== "park") &&
    // The market ground inside the main gate of a town with approach commerce stays open (P9f).
    !inMarketFunnel(commercePlan, polygon) &&
    (outskirts && !grows
      ? // Its edge thins out by its own rules; the stench of the tanners' yards keeps houses off as elsewhere.
        suburbanLots(id, polygon, true, spare) &&
        (residential || outskirts.keeps(districtOfCell.get(id) ?? "", polygon, inside(polygonCentroid(polygon))))
      : suburbanLots(id, polygon, residential, spare) &&
        (residential ||
          !outskirts ||
          !inside(polygonCentroid(polygon)) ||
          outskirts.keeps(districtOfCell.get(id) ?? "", polygon, true)));
}

/** Houses on the lots of the street blocks, `remaining` dwellings and whatever stands beyond the demand. */
export function buildFabricHouses(
  town: UrbanTown,
  works: ReservedWorks,
  { perimeter, outskirts }: TownStreetPlan,
  areas: TownDistricts,
  facilityCells: ReadonlySet<string>,
  growth: TownGrowth | undefined,
  remaining: number
): HousingResult {
  if (remaining <= 0) return { attempts: 0, stop: "demand-met" };
  const { doc, source, settings, continuation } = town,
    { wards } = areas;
  const placed = placeVectorPerimeterHouses(doc, perimeter, {
    required: remaining,
    inside: town.ground.inside,
    keepDraw: continuation?.fabricDraw,
    cleared: continuation?.fabricCleared ?? source.kept?.cleared,
    detachedLines: town.detachedLines,
    lotOccupancy: settings.lotOccupancy ?? 1,
    heightKind: id => wardHeightKind(wards.get(id)?.ward),
    alwaysBuilt: alwaysBuilt(town, areas),
    keepsLot: lotKeeper(town, works, areas, outskirts, !!growth),
    facilityCells,
    growth: growthRegions(doc, growth),
    outskirts: outskirts && { ...outskirts, keepsCell: id => wards.get(id)?.ward === "park" }
  });
  reattachFabricEntrances(doc);
  if (outskirts) trimTownDeadEnds(doc, outskirts);
  return {
    attempts: perimeter.houses.length,
    stop: remaining - placed.dwellings > 0 ? "frontage" : "demand-met"
  };
}

/** Houses packed one by one along the lanes' frontages until `remaining` dwellings stand. */
export function packHouses(
  town: UrbanTown,
  packer: UrbanPacker,
  districts: TownDistricts["districts"],
  remaining: number
): HousingResult {
  if (remaining <= 0) return { attempts: 0, stop: "demand-met" };
  const { settings, run, ownedPlacements } = town,
    { required } = town.programme,
    { totalAttempts } = housingSearchLimits(run),
    asset = bvFacilityAsset(settings.houseModelId, [
      { id: "main", position: [0, 0, 4], normalXZ: [0, 1], clearWidth: 1.1 }
    ]);
  let attempts = 0;
  for (let n = 0; remaining > 0; n++) {
    if (n % 16 === 0) run?.progress?.("housing", required - remaining, required);
    if (ownedPlacements.length >= MAX_PACKED_PLACEMENTS) return { attempts, stop: "placement-cap" };
    const room = totalAttempts - attempts;
    if (room <= 0) return { attempts, stop: "budget" };
    const { placement, incomplete, attempts: spent } = packer.place({ id: `housing:${n}`, asset }, "housing", room);
    attempts += spent;
    if (!placement) return { attempts, stop: incomplete ? "budget" : "frontage" };
    const building = placement.building!;
    building.districtId =
      districts.find(d => containsRegion([d.polygon], placement.position))?.id ?? building.districtId;
    ownedPlacements.push(placement.id);
    remaining -= building.dwellings;
  }
  return { attempts, stop: "demand-met" };
}
