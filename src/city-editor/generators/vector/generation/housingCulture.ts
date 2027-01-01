import { automaticHousingProfile } from "@/buildings/appearance/automaticHousing";
import { buildingAppearanceProfile, normalizeBuildingAppearanceContext } from "@/buildings/appearance/resolver";
import {
  BUILDING_APPEARANCE_CLIMATES,
  BUILDING_APPEARANCE_PROFILES,
  BUILDING_WALL_FINISHES,
  type BuildingAppearanceClimate,
  type BuildingAppearanceProfile,
  type BuildingWallFinish,
  hasDetailedHouses
} from "@/buildings/appearance/types";
import type { OpusWorkhomeCulture } from "@/buildings/medieval/opusWorkhomeProfiles";
import type { FacilityCulture } from "@/city-editor/generators/populationFacilityRequests";
import { type PlotFabric, plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteBiome, BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { STANDARD_BIOME_DEFINITIONS } from "@/data/biomeCatalog";
import type { FaithFamily } from "@/data/civilizationTraditions";
import type { HistoricalPeriod } from "@/types/historicalPeriod";

/** The housing culture a meshless city was given, kept with its requested settings; absent means automatic. */
export function vectorHousingCulture(doc: Pick<VectorCityDocument, "context">): BuildingAppearanceProfile | undefined {
  return chosenHousingCulture(doc.context.requestedSettings);
}

/** The housing culture requested settings choose, if any (meshless keeps it beside the mesh editor's settings). */
export function chosenHousingCulture(settings: object | undefined): BuildingAppearanceProfile | undefined {
  const value = (settings as { buildingAppearanceProfile?: unknown } | undefined)?.buildingAppearanceProfile;
  return (BUILDING_APPEARANCE_PROFILES as readonly unknown[]).includes(value)
    ? (value as BuildingAppearanceProfile)
    : undefined;
}

/** The culture the houses take where none was chosen: Japanese on a Japanese plot pattern, whatever the site's; else
 * undefined, and the site and seed decide. */
export const plotHousingCulture = (settings: object | undefined): BuildingAppearanceProfile | undefined =>
  plotRegionOf((settings as { plotFabric?: PlotFabric } | undefined)?.plotFabric) === "japan" ? "japanese" : undefined;

/** The housing climate the requested settings choose (P9j-3), if any. */
export function chosenHousingClimate(settings: object | undefined): BuildingAppearanceClimate | undefined {
  const value = (settings as { buildingAppearanceClimate?: unknown } | undefined)?.buildingAppearanceClimate;
  return (BUILDING_APPEARANCE_CLIMATES as readonly unknown[]).includes(value)
    ? (value as BuildingAppearanceClimate)
    : undefined;
}

/** The houses' wall finish the requested settings choose (P9j-3), if any. */
export function chosenWallFinish(settings: object | undefined): BuildingWallFinish | undefined {
  const value = (settings as { buildingWallFinish?: unknown } | undefined)?.buildingWallFinish;
  return (BUILDING_WALL_FINISHES as readonly unknown[]).includes(value) ? (value as BuildingWallFinish) : undefined;
}

/** The faith a town's religious houses are founded by: a Japanese plot pattern's own, whatever culture the site has
 * (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1), else the FMG burg's. */
export const vectorTownFaith = (
  descriptor: BurgSiteDescriptor | undefined,
  plotFabric: PlotFabric | undefined
): FaithFamily | undefined =>
  plotRegionOf(plotFabric) === "japan" ? "shintoBuddhist" : descriptor?.civilization?.faith;

/** The standard biomes a standalone town may be given, as the mesh editor's biome control offers them. */
export const VECTOR_BIOMES = STANDARD_BIOME_DEFINITIONS.map((definition, id) => ({ ...definition, id })).filter(
  definition => definition.key !== "marine"
);

/**
 * The town's biome: the FMG burg's (its own, else its climate's key), else for a standalone town the one chosen in
 * the city settings (P9j-3), as the mesh editor reads a city's `biome`.
 */
export function vectorSiteBiome(
  descriptor: BurgSiteDescriptor | undefined,
  settings: object | undefined
): BurgSiteBiome | { key: string } | undefined {
  if (descriptor?.biome) return descriptor.biome;
  if (descriptor?.climate?.biomeKey) return { key: descriptor.climate.biomeKey };
  const key = (settings as { biomeKey?: unknown } | undefined)?.biomeKey,
    definition = VECTOR_BIOMES.find(d => d.key === key);
  return definition
    ? {
        id: definition.id,
        key: definition.key,
        name: definition.label,
        color: definition.color,
        tags: [...definition.tags]
      }
    : undefined;
}

/** The houses' appearance context, as the mesh editor builds it (`contextOf`): the site's period, tradition,
 * temperature and biome, with the chosen housing climate over the biome's (P9j-3). */
export function vectorAppearanceContext(
  period: HistoricalPeriod | undefined,
  descriptor: BurgSiteDescriptor | undefined,
  settings: object | undefined
) {
  const context = normalizeBuildingAppearanceContext({
      period,
      tradition: descriptor?.civilization?.tradition,
      temperatureC: descriptor?.climate?.temperatureC,
      biome: vectorSiteBiome(descriptor, settings) as BurgSiteBiome | undefined
    }),
    override = chosenHousingClimate(settings);
  return override
    ? {
        ...context,
        forest: override === "forest" || override === "wet-forest",
        wetland: override === "wetland" || override === "wet-forest",
        arid: override === "arid"
      }
    : context;
}

/** The town's appearance profile: the chosen housing culture, else the automatic one its site and seed give (the
 * profile its walls, towers and workhomes are drawn in). */
export function vectorTownProfile(
  doc: Pick<VectorCityDocument, "context" | "site" | "recipe">
): BuildingAppearanceProfile {
  return townProfileFor(
    doc.context.historicalPeriod,
    vectorHousingCulture(doc),
    doc.site?.descriptor,
    doc.recipe.seed,
    doc.context.requestedSettings
  );
}

/** {@link vectorTownProfile} before the document exists: from its period, chosen culture, descriptor and seed. */
export function townProfileFor(
  period: HistoricalPeriod | undefined,
  chosen: BuildingAppearanceProfile | undefined,
  descriptor: BurgSiteDescriptor | undefined,
  seed: string,
  /** The requested settings, for the chosen housing climate and a standalone town's biome (P9j-3). */
  settings?: object
): BuildingAppearanceProfile {
  const context = vectorAppearanceContext(period, descriptor, settings);
  return buildingAppearanceProfile({
    profile: chosen ?? plotHousingCulture(settings) ?? automaticHousingProfile(context, !!descriptor, seed),
    context,
    rural: false
  });
}

/** The culture a town's shop-houses and guild halls are drawn in: its housing profile, English where it has none. */
export function vectorTownCulture(profile: BuildingAppearanceProfile): OpusWorkhomeCulture {
  return hasDetailedHouses(profile) ? profile : "atlantic";
}

const JAPANESE_FACILITIES: Partial<Record<PlotFabric, FacilityCulture>> = {
  "jp-road-town": "japanese-road",
  "jp-castle-town": "japanese-castle",
  "jp-capital-town": "japanese-capital",
  "jp-temple-town": "japanese-temple-town",
  "jp-enclosed-town": "japanese-shallow"
};

/** Whose facilities the town has: a Japanese plot pattern's own, else those of its housing profile. */
export const vectorFacilityCulture = (
  profile: BuildingAppearanceProfile,
  settings: object | undefined
): FacilityCulture => {
  if (plotHousingCulture(settings) !== "japanese") return vectorTownCulture(profile);
  const { plotFabric } = settings as { plotFabric?: PlotFabric };
  return (plotFabric && JAPANESE_FACILITIES[plotFabric]) ?? "japanese";
};
