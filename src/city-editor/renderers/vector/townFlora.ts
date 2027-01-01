import { type TreeSpecies, treeLodProfile } from "@/buildings/landscape/trees";
import { treeSpeciesForClimate } from "@/city-editor/generators/landscapeTreeSpecies";
import { type TreeBiome, treeBiomeForClimate } from "@/city-editor/generators/landscapeVegetation";
import { vectorLandscapeClimate } from "@/city-editor/generators/vector/generation/forest";
import { growsRegionalFlora } from "@/city-editor/generators/vegetationRegions";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { LandscapeClimate } from "@/city-editor/types/contracts/landscape";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { townTreeShares } from "./townTreeShares";

/**
 * The trees people plant behind their houses and those that come up by themselves on open ground, in the town's biome
 * (docs/plan/ce-meshless-town-trees.md §3). The shares are hypotheses.
 */
export interface TownFlora {
  /** A tree of a house's garden; `roll`: 0..1. */
  garden(point: Point, roll: number): TreeSpecies | undefined;
  /** A fruit tree of a tended orchard, or the biome's own tree where none is grown; `roll`: 0..1. */
  orchard(point: Point, roll: number): TreeSpecies | undefined;
  /** The tree of a churchyard: a yew, a cypress by the Mediterranean, or what stands for them in the biome. */
  churchyard(point: Point): TreeSpecies | undefined;
  /** How many trees the gardens about a point have against the usual. */
  gardens(point: Point): number;
  /** A tree on ground nobody has built on. */
  open(point: Point): TreeSpecies | undefined;
}

/** Species and the upper end of each one's share; what is left is the biome's own tree. */
type Shares = readonly (readonly [TreeSpecies, number])[];
const ORCHARD: Shares = [
  ["domestic_apple", 0.3],
  ["european_pear", 0.5],
  ["european_plum", 0.68]
];
const MEDITERRANEAN: Shares = [
  ["olive", 0.35],
  ["common_fig", 0.65],
  ["lemon", 0.8]
];
/** The plum stands for the ume, whose model there is none of. No conifer but the pine: the others read as firs. */
const JAPANESE: Shares = [
  ["scots_pine", 0.16],
  ["oriental_evergreen", 0.3],
  ["european_plum", 0.5]
];
/** The climates apples, pears and plums are grown in. */
const ORCHARD_ZONES: ReadonlySet<TreeBiome> = new Set(["preferred", "temperate", "alder", "cedar", "conifer", "fir"]);
const ORCHARD_COLDEST_C = 3;
/** The biomes of the mountains, whose Japanese flora is that of the cool zone. */
const MOUNTAIN_ZONES: ReadonlySet<TreeBiome> = new Set(["cedar", "conifer", "fir"]);

/** The climate a town's trees and the woods round it are drawn from: a Japanese town has its country's own trees where
 * its biome is one they grow in and the city names no flora. */
export function townClimate(doc: VectorCityDocument): LandscapeClimate {
  const own = vectorLandscapeClimate(doc);
  return plotRegionOf(doc.urban?.settings.plotFabric) === "japan" && !own.vegetation
    ? { ...own, vegetation: MOUNTAIN_ZONES.has(treeBiomeForClimate(own)) ? "japanMountain" : "japanSatoyama" }
    : own;
}

/** None where the climate grows no trees. */
export function townFlora(doc: VectorCityDocument): TownFlora | undefined {
  const climate = { ...townClimate(doc), seed: doc.recipe.seed },
    zone = treeBiomeForClimate(climate);
  if (zone === "none") return undefined;
  const planted: Shares = climate.vegetation
    ? growsRegionalFlora(zone, climate.temperatureC)
      ? JAPANESE
      : []
    : zone === "olive"
      ? MEDITERRANEAN
      : ORCHARD_ZONES.has(zone) && (climate.temperatureC ?? 10) > ORCHARD_COLDEST_C
        ? ORCHARD
        : [];
  const garden = (point: Point, roll: number) =>
    planted.find(([, share]) => roll < share)?.[0] ??
    treeSpeciesForClimate("garden_parkland", climate, point, climate.vegetation ? "planting" : "woodland");
  return {
    gardens: townTreeShares(doc).garden,
    garden,
    orchard: (point, roll) => garden(point, roll * (planted.at(-1)?.[1] ?? 1)),
    churchyard: point =>
      treeSpeciesForClimate(zone === "olive" ? "mediterranean_cypress" : "sacred_yew", climate, point),
    open: point => treeSpeciesForClimate("garden_parkland", climate, point, "woodland")
  };
}

/** Height of a tree without proportions of its own, over its crown's radius. */
const HEIGHT_TO_RADIUS = 2.6;
const LEAST_HEIGHT_METERS = 2.5;

/** A tree of the town as tall as its species is at that width of crown. */
export function townTree(
  id: string,
  ownerId: string,
  point: Point,
  radiusMeters: number,
  species: TreeSpecies,
  turn: number
): VectorLandscapeTree {
  const profile = treeLodProfile(species),
    height = radiusMeters * (profile?.forestHeightToRadius ?? HEIGHT_TO_RADIUS);
  return {
    id,
    ownerId,
    point,
    radiusMeters,
    heightMeters: Math.max(LEAST_HEIGHT_METERS, Math.min(profile?.heightMeters ?? 12, height)),
    angleRadians: turn * Math.PI * 2,
    species
  };
}
