import { automaticHousingProfile } from "@/buildings/appearance/automaticHousing";

export { automaticHousingProfile };

import type { ModelQuality } from "@/buildings/modelQuality";
import type { DistrictFabric } from "@/city-editor/generators/blockInfill.types";
import {
  assignBuildingAppearances,
  buildingAppearanceKey,
  withBuildingAppearance
} from "@/city-editor/generators/buildingAppearance";
import type { CityDocument } from "@/city-editor/types/document";

const previews = new WeakMap<CityDocument, { source: DistrictFabric; key: string; result: DistrictFabric }>();

/** Viewer-only automatic style: keep climate, saved controls and field snapshots intact. */
export function standaloneHousingAppearance(
  document: CityDocument,
  fabric: DistrictFabric,
  quality: ModelQuality,
  fmgLinked: boolean
): DistrictFabric {
  const appearanceDocument = standaloneHousingDocument(document, quality, fmgLinked);
  if (appearanceDocument === document) return fabric;
  const key = buildingAppearanceKey(appearanceDocument);
  const cached = previews.get(document);
  if (cached?.source === fabric && cached.key === key) return cached.result;
  const result = { ...fabric, buildings: assignBuildingAppearances(appearanceDocument, fabric.buildings) };
  previews.set(document, { source: fabric, key, result });
  return result;
}

export interface HousingViewOptions {
  modelQuality: ModelQuality;
  fmgLinked: boolean;
}

/** Resolve the same seeded automatic culture for both SVG and WebGL views. */
export function standaloneHousingDocument(
  document: CityDocument,
  quality: ModelQuality,
  fmgLinked: boolean
): CityDocument {
  if (quality !== "high" || document.buildingAppearanceProfile) return document;
  const seed = document.generationSeed || document.fabric?.seed || "massing";
  if (fmgLinked || document.fabric?.generation?.settings.descriptor) {
    const refreshed = withBuildingAppearance(document);
    const context = document.buildingAppearanceContext ?? refreshed.buildingAppearanceContext!;
    const profile = automaticHousingProfile(context, true, seed);
    if (!profile)
      return document.buildingAppearanceVersion === refreshed.buildingAppearanceVersion
        ? document
        : { ...refreshed, buildingAppearanceContext: context };
    return { ...refreshed, buildingAppearanceContext: context, buildingAppearanceProfile: profile };
  }
  return withBuildingAppearance(document, automaticHousingProfile(undefined, false, seed));
}
