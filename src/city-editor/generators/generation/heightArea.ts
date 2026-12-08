import { hasBuildingHeightLimits, maximumBuildingStoreys } from "@/city-editor/generators/buildingHeightLimits";
import {
  hasBuildingHeightVariation,
  heightPeriod,
  residentialHeightWeights,
  sampleResidentialStoreys
} from "@/city-editor/generators/buildingHeightPolicy";
import type { BuildingLot } from "@/city-editor/generators/buildingLots.types";
import { polygonArea } from "@/city-editor/generators/geom";
import { measureHousingCapacity } from "@/city-editor/generators/residentialCapacity";
import {
  dwellingCapacity,
  isResidentialBuilding,
  residentialCapacity
} from "@/city-editor/generators/residentialCapacityFormula";
import { innerWalledAreaShare, townExtentMeters } from "@/city-editor/generators/settlementExtent";
import { importedRoadsForSite } from "@/city-editor/generators/site/importedRoads";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";

/** Measure the sampled low-rise fabric, before any population-pressure increase in storeys. */
export function initialHeightCapacity(document: CityDocument, lots: readonly BuildingLot[]): number {
  let inside = 0,
    outside = 0;
  for (const lot of lots) {
    const face = document.mesh.faces[lot.faceId];
    const settlement = face?.properties.settlement;
    if (!isResidentialBuilding(lot) || (settlement !== "core" && settlement !== "outskirts")) continue;
    let capacity: number;
    if (face.properties.locked) capacity = residentialCapacity(lot);
    else if (lot.residentialCluster) {
      const storeys = hasBuildingHeightVariation(document)
        ? sampleResidentialStoreys(document, lot)
        : (lot.storeys ?? 1);
      capacity = Object.entries(lot.residentialCluster.templateCounts).reduce(
        (sum, [key, count]) =>
          sum + count * dwellingCapacity(Number(key.split(":")[1]), storeys, lot.residentialFloorShare),
        0
      );
    } else
      capacity = dwellingCapacity(
        Math.abs(polygonArea(lot.polygon)),
        hasBuildingHeightVariation(document) ? sampleResidentialStoreys(document, lot) : (lot.storeys ?? 1),
        lot.residentialFloorShare
      );
    if (settlement === "core") inside += capacity;
    else outside += capacity;
  }
  return inside + Math.min(outside, document.urbanGrowth?.outsideBudget ?? 0, document.urbanGrowth?.outsideCap ?? 0);
}

/** A cheap first reservation using the same 80 m² house and net residential
 * coverage as population planning. The detailed fabric still measures and
 * corrects this estimate. Explicit scales are recipe inputs, never re-estimated. */
export function initialHousingAreaScale(source: CityDocument, settings: GenerationSettings): number | undefined {
  const site = settings.descriptor;
  if (
    !site?.urbanMorphology ||
    settings.facilityLayout === "population" ||
    settings.population ||
    settings.housingAreaScale !== undefined ||
    !canExpandHousingArea(source, settings)
  )
    return undefined;
  const document = {
    ...source,
    buildingHeightPolicy: settings.buildingHeightPolicy,
    buildingHeightLimit: settings.buildingHeightLimit,
    urbanMorphology: site.urbanMorphology,
    civilization: site.civilization,
    historicalPeriod: settings.historicalPeriod ?? site.historicalPeriod
  };
  if (!hasBuildingHeightVariation(document)) return undefined;
  const lot: BuildingLot = { faceId: "", polygon: [], landmark: false };
  const capacity = residentialHeightWeights(heightPeriod(document), "ordinary").reduce(
    (sum, weight, index) => sum + weight * dwellingCapacity(80, maximumBuildingStoreys(document, lot, index + 1, true)),
    0
  );
  if (!capacity || !site.burg.dwellings) return undefined;
  const residentialArea = ((site.burg.dwellings / capacity) * 80) / 0.27;
  let area = residentialArea;
  const access = site.burg.waterAccess;
  const radius = Math.sqrt(residentialArea / Math.PI);
  const bankDistance = site.burg.riverPlacement?.bankDistanceMeters;
  const shoreDistance = site.waterbody?.shoreDistanceMeters;
  if (
    settings.townWallRings === "double" &&
    site.burg.walls &&
    site.burg.citadel &&
    site.burg.riverPlacement?.coastConstrained &&
    access?.river &&
    access.sea &&
    typeof bankDistance === "number" &&
    bankDistance >= 0 &&
    bankDistance <= radius &&
    typeof shoreDistance === "number" &&
    shoreDistance >= 0 &&
    shoreDistance <= radius &&
    (!settings.config.wall?.coast || settings.config.wall.coast === "auto" || settings.config.wall.coast === "open") &&
    importedRoadsForSite(site).filter(road => road.riverLanding).length >= 2
  ) {
    // Reserve one block around the inner curtain for its gates and approach
    // streets. Multiple river landings concentrate their approach streets on
    // the landward side, where a citadel also competes for residential land.
    // A single landing is already covered by the ordinary residential estimate;
    // any remaining shortfall is still measured from the generated fabric.
    const share = innerWalledAreaShare(settings.walledAreaShare, townExtentMeters(source.frame));
    area += 2 * Math.PI * radius * Math.sqrt(share) * source.frame.blockSizeMeters;
  }
  const scale = Math.min(
    maximumHousingAreaScale(source, settings),
    area / (Math.PI * site.frame.cityRadiusMeters ** 2)
  );
  return scale > 1.02 ? scale : undefined;
}

function canExpandHousingArea(source: CityDocument, settings: GenerationSettings): boolean {
  return !(
    (settings.housingAreaPasses ?? 0) >= 3 ||
    settings.population?.frameMode === "manual" ||
    source.landmarks?.length ||
    Object.values(source.mesh.faces).some(face => face.properties.locked) ||
    Object.values(source.mesh.vertices).some(vertex => vertex.locked) ||
    Object.values(source.mesh.edges).some(edge => edge.locked) ||
    source.featureGroups.some(group => group.locked) ||
    source.elements.some(element => element.locked)
  );
}

function maximumHousingAreaScale(source: CityDocument, settings: GenerationSettings): number {
  return settings.descriptor
    ? Math.min(64, (townExtentMeters(source.frame) / 2.6 / settings.descriptor.frame.cityRadiusMeters) ** 2)
    : 64;
}

/** Automatic generation expands the core first. Locked geometry and imported terrain bound expansion. */
export function nextHousingAreaScale(
  source: CityDocument,
  result: CityDocument,
  settings: GenerationSettings,
  /** The finished town's lots, or a function that builds them only when the town can still grow. */
  lots: readonly BuildingLot[] | (() => readonly BuildingLot[])
): number | undefined {
  if (
    (settings.facilityLayout !== "population" &&
      !hasBuildingHeightVariation(result) &&
      !hasBuildingHeightLimits(result)) ||
    !canExpandHousingArea(source, settings)
  )
    return undefined;
  const required =
    result.populationPlan?.requiredDwellings ??
    result.urbanGrowth?.requiredDwellings ??
    settings.descriptor?.burg.dwellings;
  if (
    !required ||
    result.buildingHeightLimit?.maxStoreys === 0 ||
    (result.buildingHeightLimit?.maxHeightMeters ?? Infinity) < 3
  )
    return undefined;
  // Facilities replace ordinary lots. Count their dwellings and the finished housing fit,
  // rather than expanding for the low-rise estimate when the existing town already fits.
  const facilities = settings.facilityLayout === "population";
  const built = typeof lots === "function" ? lots() : lots;
  const capacity = facilities
    ? required - measureHousingCapacity(result, [...built], required).unplacedDwellings
    : initialHeightCapacity(result, built);
  if (capacity >= required) return undefined;
  const current = settings.housingAreaScale ?? 1;
  let maximum = maximumHousingAreaScale(source, settings);
  if (
    !settings.descriptor &&
    result.populationPlan &&
    Object.values(source.mesh.faces).some(face => face.properties.buildingHeightLimit !== undefined)
  )
    maximum = Math.min(
      maximum,
      (townExtentMeters(source.frame) / 2.6 / (result.populationPlan.cityRadiusMeters / Math.sqrt(current))) ** 2
    );
  let target = current * Math.min(4, (required / Math.max(1, capacity)) * (facilities ? 1 : 1.08));
  if (facilities) {
    const area = result.populationPlan?.targetAreaM2 ?? Math.PI * result.frame.cityRadiusMeters ** 2;
    // A one-dwelling deficit still needs at least one more core-sized cell.
    target = Math.max(target, current * (1 + result.frame.blockSizeMeters ** 2 / Math.max(1, area)));
  }
  const next = Math.min(maximum, target);
  return next > current * (facilities ? 1 + 1e-6 : 1.02) ? next : undefined;
}
