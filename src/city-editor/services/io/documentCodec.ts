import { validBuildingAppearanceFields } from "@/buildings/appearance/resolver";
import { isMarketPalette } from "@/buildings/medieval/marketAppearance";
import { validBastionedTown } from "@/city-editor/generators/bastionedTown/codec";
import { buildBlockFabric } from "@/city-editor/generators/blockInfill";
import { sameBuildingHeightLimit, validBuildingHeightLimit } from "@/city-editor/generators/buildingHeightLimits";
import {
  sameBuildingHeightPolicy,
  validBuildingHeightPolicy,
  validHousingAreaSettings
} from "@/city-editor/generators/buildingHeightPolicy";
import { BLOCK_SIZE_METERS } from "@/city-editor/generators/document";
import { upgradeFabricPlan, validFabricPlan } from "@/city-editor/generators/fabricDistricts";
import { validFacilityCounts } from "@/city-editor/generators/facilitySettings";
import {
  restoreFixedCrossingApproaches,
  validSavedFixedApproaches
} from "@/city-editor/generators/fixedApproachAdoption";
import { hasForestState, validForestDocument } from "@/city-editor/generators/forestSettings";
import { validateLandmarks } from "@/city-editor/generators/landmarks";
import { validMarkets } from "@/city-editor/generators/marketValidation";
import { validate } from "@/city-editor/generators/mesh";
import { populationHousingFacts } from "@/city-editor/generators/populationHousing";
import { validPopulationDocument } from "@/city-editor/generators/populationValidation";
import { validRuralFieldSettings } from "@/city-editor/generators/ruralFieldProfile";
import { validRuralFieldSnapshot } from "@/city-editor/generators/ruralFieldSnapshot";
import { validRegionalFrameRoads, validSceneRegions } from "@/city-editor/generators/sceneRegions";
import { validShipDisplayState } from "@/city-editor/generators/shipDisplayState";
import { repairRiverBeds } from "@/city-editor/generators/terrainField/corridor";
import { validUrbanGrowth } from "@/city-editor/generators/urbanGrowth";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/renderers/castlePatterns";
import type { FixedApproachProvider } from "@/city-editor/types/contracts/fixedApproachAdoption";
import type { CityDocument } from "@/city-editor/types/document";
import { isBurialCultureProfile } from "@/data/burialCultures";
import { isCivilizationContext } from "@/data/civilizationTraditions";
import { FIXED_SITE_CROSSING_BUDGETS, validFixedBurgCrossings } from "@/services/fixedBurgCrossingContract";
import { requiredSiteExtent } from "@/utils/requiredSiteBounds";
import { validUrbanMorphology } from "@/utils/urbanMorphology";

/** Optional current contract enables saved approaches only after exact replay. */
export function parseDocument(text: string, fixedApproachProvider?: FixedApproachProvider): CityDocument | null {
  try {
    const value = JSON.parse(text) as unknown;
    if (!isDocument(value)) return null;
    repairRiverBeds(value);
    if (value.markets) {
      const elements = new Map(value.elements.map(element => [element.id, element]));
      value.markets = value.markets
        .filter(market =>
          !market.anchorElementId
            ? !["plaza", "river-port", "sea-port", "hall-front"].includes(market.setting)
            : elements.get(market.anchorElementId)?.kind ===
              (market.setting === "plaza" ? "plaza" : market.setting === "hall-front" ? "object" : "harbor")
        )
        .map(market => ({
          ...market,
          stallElementIds: market.stallElementIds.filter(id => elements.get(id)?.kind === "object")
        }));
    }
    if (value.burialProfile !== undefined && !isBurialCultureProfile(value.burialProfile)) return null;
    if (value.civilization !== undefined && !isCivilizationContext(value.civilization)) delete value.civilization;
    if (value.cemeteries?.some(c => c.burialProfile !== undefined && !isBurialCultureProfile(c.burialProfile)))
      return null;
    if (value.fabric !== undefined && !validFabricPlan(value.fabric)) return null;
    if (value.fabric && value.fabric.version < 4) value.fabric = upgradeFabricPlan(value);
    const recipe = value.fabric?.generation;
    if (recipe && (!isDocument(recipe.input) || "fabric" in recipe.input || validate(recipe.input).length)) return null;
    // Version-1 files saved before the scale-bar addition lack this descriptive
    // field; their geometry was already based on the same 50 m default.
    if (!Number.isFinite(value.frame.blockSizeMeters)) value.frame.blockSizeMeters = BLOCK_SIZE_METERS;
    // Gate anchors were introduced after the first editable-map format. Old
    // documents simply have no gates until the user adds one on a wall vertex.
    if (!Array.isArray(value.gates)) value.gates = [];
    for (const face of Object.values(value.mesh.faces)) {
      if (!validBuildingHeightLimit(face.properties.buildingHeightLimit)) return null;
      const quality = face.properties.farming;
      if (
        quality !== undefined &&
        (!quality ||
          typeof quality !== "object" ||
          Array.isArray(quality) ||
          [quality.soilQuality, quality.wetness].some(n => n !== undefined && (!Number.isFinite(n) || n < 0 || n > 1)))
      )
        return null;
      if (
        face.properties.ward !== null &&
        ![
          "market",
          "castle",
          "merchant",
          "craftsmen",
          "patriciate",
          "harbor",
          "park",
          "farm",
          "cemetery",
          "empty"
        ].includes(face.properties.ward)
      )
        return null;
      if (face.properties.water !== "land") face.properties.depth ??= 3;
    }
    if (validate(value).length || validateLandmarks(value).length) return null;
    if (fixedApproachProvider && value.fixedCrossingApproaches !== undefined) {
      const checked = restoreFixedCrossingApproaches(value, fixedApproachProvider);
      if ("document" in checked) return checked.document;
    }
    return value;
  } catch {
    return null;
  }
}

function isDocument(value: unknown): value is CityDocument {
  if (!value || typeof value !== "object") return false;
  const doc = value as Partial<CityDocument>;
  return (
    doc.format === "fmg-city-editor" &&
    validForestDocument(doc) &&
    validMarkets(doc.markets) &&
    validBuildingAppearanceFields(doc) &&
    (doc.castleStyle === undefined ||
      doc.castleStyle === "auto" ||
      Object.hasOwn(CASTLE_STYLE_PROFILES, doc.castleStyle)) &&
    validBuildingHeightPolicy(doc.buildingHeightPolicy) &&
    validBuildingHeightLimit(doc.buildingHeightLimit) &&
    (!doc.fabric?.generation ||
      sameBuildingHeightLimit(doc.buildingHeightLimit, doc.fabric.generation.settings?.buildingHeightLimit)) &&
    (!doc.mesh?.faces ||
      Object.values(doc.mesh.faces).every(face => validBuildingHeightLimit(face?.properties?.buildingHeightLimit))) &&
    validHousingAreaSettings(doc) &&
    (!doc.fabric?.generation ||
      sameBuildingHeightPolicy(doc.buildingHeightPolicy, doc.fabric.generation.settings?.buildingHeightPolicy)) &&
    validFacilityCounts(doc.facilityCounts) &&
    (doc.ruralFieldVersion === undefined || doc.ruralFieldVersion === 1 || doc.ruralFieldVersion === 2) &&
    validRuralFieldSettings(doc.ruralFieldSettings) &&
    validRuralFieldSnapshot(doc.ruralFieldSnapshot) &&
    (doc.vacantLotTrees === undefined ||
      (doc.vacantLotTrees !== null &&
        typeof doc.vacantLotTrees === "object" &&
        typeof doc.vacantLotTrees.seed === "string" &&
        typeof doc.vacantLotTrees.visible === "boolean")) &&
    validPopulationDocument(doc) &&
    (doc.townWallGeneration === undefined ||
      (doc.townWallGeneration !== null &&
        typeof doc.townWallGeneration === "object" &&
        ["outer-first", "inner-first"].includes(doc.townWallGeneration.requestedOrder) &&
        ["outer-first", "inner-first", "single"].includes(doc.townWallGeneration.actualOrder) &&
        (doc.townWallGeneration.fallbackReason === undefined ||
          typeof doc.townWallGeneration.fallbackReason === "string"))) &&
    (doc.urbanMorphology === undefined || validUrbanMorphology(doc.urbanMorphology)) &&
    (doc.urbanGrowth === undefined || (doc.urbanMorphology !== undefined && validUrbanGrowth(doc.urbanGrowth))) &&
    (doc.fixedCrossingApproaches === undefined ||
      (!!doc.importedFixedCrossings && validSavedFixedApproaches(doc.fixedCrossingApproaches))) &&
    (doc.version === 1 ||
      doc.version === 2 ||
      doc.version === 3 ||
      doc.version === 4 ||
      doc.version === 5 ||
      doc.version === 6) &&
    (doc.bastionedTown === undefined ||
      ((doc.version === 5 || doc.version === 6) && validBastionedTown(doc as CityDocument))) &&
    (doc.sceneRegions === undefined ||
      ((doc.version === 4 || doc.version === 5 || doc.version === 6) &&
        validSceneRegions(doc.sceneRegions) &&
        validRegionalFrameRoads(doc.frameRoads))) &&
    (doc.landmarks === undefined || Array.isArray(doc.landmarks)) &&
    (doc.landmarkAssets === undefined || Array.isArray(doc.landmarkAssets)) &&
    (doc.showElevationTint === undefined || typeof doc.showElevationTint === "boolean") &&
    (doc.farmlandAreaHectares === undefined ||
      (Number.isFinite(doc.farmlandAreaHectares) && doc.farmlandAreaHectares >= 0)) &&
    (doc.biome === undefined ||
      (typeof doc.biome === "object" && doc.biome !== null && typeof (doc.biome as { id: unknown }).id === "number")) &&
    (doc.gridKind === undefined || ["hex", "voronoi", "evolution"].includes(doc.gridKind)) &&
    (doc.buildingPattern === undefined || ["legacy", "medieval"].includes(doc.buildingPattern)) &&
    (doc.coastalOceanFaceIds === undefined ||
      (Array.isArray(doc.coastalOceanFaceIds) && doc.coastalOceanFaceIds.every(id => typeof id === "string"))) &&
    (doc.regionalWaterAreas === undefined ||
      (Array.isArray(doc.regionalWaterAreas) &&
        doc.regionalWaterAreas.every(
          ring =>
            Array.isArray(ring) &&
            ring.length >= 3 &&
            ring.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
        ))) &&
    (doc.regionalSurface === undefined || validRegionalSurface(doc.regionalSurface)) &&
    (doc.waterAreas === undefined ||
      (Array.isArray(doc.waterAreas) &&
        doc.waterAreas.every(
          area =>
            area?.kind === "river" &&
            Array.isArray(area.polygon) &&
            area.polygon.length >= 3 &&
            area.polygon.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
        ))) &&
    (doc.riverFlows === undefined ||
      (Array.isArray(doc.riverFlows) &&
        doc.riverFlows.every(
          flow =>
            typeof flow?.riverId === "number" &&
            Number.isFinite(flow.widthMeters) &&
            Array.isArray(flow.points) &&
            flow.points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
        ))) &&
    (doc.importedRoadCount === undefined || (Number.isInteger(doc.importedRoadCount) && doc.importedRoadCount >= 0)) &&
    (doc.importedFixedCrossings === undefined ||
      (validFixedBurgCrossings(doc.importedFixedCrossings, FIXED_SITE_CROSSING_BUDGETS) &&
        !!doc.frame &&
        Number.isFinite(doc.frame.extentMeters) &&
        doc.frame.extentMeters > 0 &&
        requiredSiteExtent(doc.importedFixedCrossings.requiredBounds) <= doc.frame.extentMeters &&
        (doc.importedFixedCrossings.schemaVersion !== 3 ||
          (doc.importedFixedCrossings.coverageBounds!.minX <= -doc.frame.extentMeters / 2 &&
            doc.importedFixedCrossings.coverageBounds!.minY <= -doc.frame.extentMeters / 2 &&
            doc.importedFixedCrossings.coverageBounds!.maxX >= doc.frame.extentMeters / 2 &&
            doc.importedFixedCrossings.coverageBounds!.maxY >= doc.frame.extentMeters / 2)))) &&
    !!doc.frame &&
    typeof doc.frame.extentMeters === "number" &&
    !!doc.mesh &&
    !!doc.mesh.vertices &&
    !!doc.mesh.edges &&
    !!doc.mesh.faces &&
    Array.isArray(doc.featureGroups) &&
    Array.isArray(doc.elements) &&
    doc.elements.every(
      element =>
        element &&
        typeof element === "object" &&
        (element.shipState === undefined || validShipDisplayState(element.shipState)) &&
        (element.objectQuality === undefined || ["low", "high", "ultra"].includes(element.objectQuality)) &&
        (element.objectPalette === undefined || isMarketPalette(element.objectPalette)) &&
        (element.objectMarketActivity === undefined || ["market-day", "closed"].includes(element.objectMarketActivity))
    )
  );
}

function validRegionalSurface(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const surface = value as { features?: unknown; unknown?: unknown };
  const ring = (r: unknown) =>
    Array.isArray(r) &&
    r.length >= 3 &&
    r.length <= 20000 &&
    r.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
  return (
    Array.isArray(surface.features) &&
    surface.features.length <= 1000 &&
    surface.features.every(
      f => f && (f.kind === "land" || f.kind === "water") && ring((f as { ring: unknown }).ring)
    ) &&
    Array.isArray(surface.unknown) &&
    surface.unknown.length <= 4 &&
    surface.unknown.every(ring)
  );
}

/** Native editable-map encoding. Match the existing schema selection and spacing. */
export function serializeDocument(document: CityDocument): string {
  if (document.populationPlan && document.appearance === "town") {
    const { populationReport, residentialClusters, housing } = populationHousingFacts(
      document,
      buildBlockFabric(document)
    );
    document = { ...document, populationReport, residentialClusters, housingCapacity: housing };
  }
  return JSON.stringify(
    {
      ...document,
      version: hasForestState(document)
        ? 6
        : document.bastionedTown
          ? 5
          : document.sceneRegions
            ? 4
            : document.landmarks?.length || document.landmarkAssets?.length
              ? 3
              : 2
    },
    null,
    2
  );
}
