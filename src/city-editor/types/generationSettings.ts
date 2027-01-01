import type { BurgSiteDescriptor } from "./contracts/burgSiteDescriptor";
import type { SiteConfig } from "./contracts/siteConfig";
import type { FarNodeMode } from "./contracts/streets";

/** The deliberate inputs the user picks. Neither the seed nor the map size is
 * here — the panel holds the seed, and the frame is the document's. */
export interface StreetSettings {
  farNode: FarNodeMode;
  manualBearings?: number[];
  /** When true (default), roads / walls / buildings may not sit in `waterPolygon`. */
  avoidSea: boolean;
  /** Phase G5: fold smoothed artery vertices back into the mesh. Default true. */
  foldSmoothing: boolean;
}

export type GenerationMethod = "mesh-first" | "skeleton-first";

/** Cell-elevation shape written at generation. `flat` keeps today's ground. */
export type ElevationPreset = "flat" | "slope" | "dome" | "basin" | "valley";

/** Broad natural stronghold terrain archetypes for CE meshless `fort` settlement generation. */
export const FORT_TERRAIN_ARCHETYPES = [
  "spur-fort",
  "summit-crag",
  "ridge-crest",
  "mountain-pass",
  "river-bend",
  "escarpment-edge",
  "coastal-headland",
  "lowland-moated",
  // Steep landforms of docs/plan/ce-meshless-fort-steep-stronghold-relief.md §7.2.
  "crag-and-tail",
  "cuesta-crest",
  "mesa",
  "pinnacle"
] as const;

export type FortTerrainArchetype = (typeof FORT_TERRAIN_ARCHETYPES)[number];

/** How high a fort's stronghold stands over its foot (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §5.1). */
export const FORT_RELIEF_CLASSES = ["hill", "upland", "mountain"] as const;
export type FortReliefClass = (typeof FORT_RELIEF_CLASSES)[number];
/** The relief class asked for: `auto` draws it from the landform, or an FMG city's own heights (§5.1). */
export type FortReliefSetting = "auto" | FortReliefClass;
export const FORT_RELIEF_SETTINGS = ["auto", ...FORT_RELIEF_CLASSES] as const;

export function isFortReliefSetting(value: unknown): value is FortReliefSetting {
  return typeof value === "string" && (FORT_RELIEF_SETTINGS as readonly string[]).includes(value);
}
export type FortTerrainSetting = "auto" | "off" | FortTerrainArchetype;
export const FORT_TERRAIN_SETTINGS = ["auto", "off", ...FORT_TERRAIN_ARCHETYPES] as const;

export function isFortTerrainSetting(value: unknown): value is FortTerrainSetting {
  return typeof value === "string" && (FORT_TERRAIN_SETTINGS as readonly string[]).includes(value);
}

/** Terrain archetypes for CE meshless Terrain mode (`docs/plan/ce-meshless-terrain-mode.md` §3). */
export const TERRAIN_ARCHETYPES = [
  "alluvial-plain",
  "rolling-hills",
  "river-confluence",
  "omega-meander",
  "deep-gorge",
  "lakeside",
  "escarpment-cliff",
  "isolated-crag",
  "mountain-range",
  "coastal-pass",
  "mountain-pass",
  "coastal-headland"
] as const;

export type TerrainArchetype = (typeof TERRAIN_ARCHETYPES)[number];
export type TerrainArchetypeSetting = "auto" | TerrainArchetype;
export const TERRAIN_ARCHETYPE_SETTINGS = ["auto", ...TERRAIN_ARCHETYPES] as const;

export function isTerrainArchetypeSetting(value: unknown): value is TerrainArchetypeSetting {
  return typeof value === "string" && (TERRAIN_ARCHETYPE_SETTINGS as readonly string[]).includes(value);
}

/** Relief class scale for CE meshless Terrain mode (`docs/plan/ce-meshless-terrain-mode.md` §4.1). */
export const TERRAIN_RELIEF_CLASSES = ["lowland", "hill", "upland", "mountain"] as const;
export type TerrainReliefClass = (typeof TERRAIN_RELIEF_CLASSES)[number];
export type TerrainReliefClassSetting = "auto" | TerrainReliefClass;
export const TERRAIN_RELIEF_CLASS_SETTINGS = ["auto", ...TERRAIN_RELIEF_CLASSES] as const;

export function isTerrainReliefClassSetting(value: unknown): value is TerrainReliefClassSetting {
  return typeof value === "string" && (TERRAIN_RELIEF_CLASS_SETTINGS as readonly string[]).includes(value);
}

/** Water composition preset for CE meshless Terrain mode (`docs/plan/ce-meshless-terrain-mode.md` §5.1). */
export const TERRAIN_WATER_PRESETS = ["auto", "none", "river", "two-rivers", "lake", "coast"] as const;
export type TerrainWaterPreset = (typeof TERRAIN_WATER_PRESETS)[number];

export function isTerrainWaterPreset(value: unknown): value is TerrainWaterPreset {
  return typeof value === "string" && (TERRAIN_WATER_PRESETS as readonly string[]).includes(value);
}

/** Generation choices for CE meshless `mode === "terrain"`. */
export interface TerrainGenerationSettings {
  archetype?: TerrainArchetypeSetting;
  reliefClass?: TerrainReliefClassSetting;
  reliefScale?: number;
  waterPreset?: TerrainWaterPreset;
  meanderStrength?: number;
  riverWidthScale?: number;
  erosionStrength?: number;
  rotationDegrees?: number;
}

/** Skeleton-first wall shape families (§4.3). `bastioned` needs the age of exploration or later. */
export type WallShape = "organic" | "round" | "oval" | "square" | "polygon" | "bastioned";

export type WallShapeChoice = "auto" | WallShape;

/** FMG's nine default burg groups (`getDefaultGroups`), as CE meshless generates them
 * (docs/plan/ce-meshless-burg-group-generation.md §4.1), and the mining town FMG founds at a large mine
 * (docs/plan/ce-meshless-mining-town.md). */
export type ResolvedSettlementGroup =
  | "capital"
  | "city"
  | "town"
  | "fort"
  | "monastery"
  | "caravanserai"
  | "trading_post"
  | "mining_town"
  | "village"
  | "hamlet";
/** A settlement group as chosen: `auto` resolves it from the FMG burg or the standalone settings. */
export type SettlementGroup = "auto" | ResolvedSettlementGroup;

export interface GenerationSettings {
  /** Opt-in population-based facilities; absent retains the existing buildings. */
  facilityLayout?: "population";
  /** How street blocks are cut into plots (docs/plan/ce-burgage-plot-fabric.md). Absent is `compact`, the
   * existing house-sized blocks. */
  plotFabric?: import("./contracts/burgage").PlotFabric;
  forestSettings?: import("./contracts/forest").ForestSettings;
  /** CE meshless: the woodland density chosen while the forest mode is left to the generator. Read only without
   * `forestSettings`, which always names a mode. */
  forestDensity?: import("./contracts/forest").ForestSettings["density"];
  /** CE meshless: woods and farmland beyond the town; it goes before `forestSettings`
   * (docs/plan/ce-meshless-woods-and-fields.md). */
  landCover?: import("./contracts/landCover").LandCoverSettings;
  /** CE meshless: the trees of gardens and vacant ground, only drawn. */
  townTrees?: import("./contracts/landCover").TownTreeSettings;
  buildingHeightLimit?: import("./contracts/buildingHeightLimits").BuildingHeightLimit;

  /** Automatic housing-area calibration; never changes in-block lot dimensions. */
  housingAreaScale?: number;
  housingAreaPasses?: number;
  buildingHeightPolicy?: import("./contracts/buildingHeightPolicy").BuildingHeightPolicy;
  /** Standalone military site; defaults to a motte-and-bailey on a hex mesh. */
  mode?: "city" | "fort" | "terrain";
  /** The settlement group CE meshless generates (plan §4.1); absent is `auto`. An explicit group wins over the FMG
   * burg's own, which is never changed. */
  settlementGroup?: SettlementGroup;
  population?: import("./contracts/population").PopulationGenerationSettings;
  /** Unset preserves the existing flood fill and outer residential belt. */
  urbanCoreMode?: "legacy" | "compact";
  moats?: { town?: boolean; castle?: boolean };
  /** Single generated river: pass through town, or skirt the planned wall by roughly 1–3 cells. */
  riverPlacement?: "through" | "outside" | "outsideNear";
  historicalPeriod?: import("./primitives").HistoricalPeriod;
  burialProfile?: import("@/data/burialCultures").BurialCultureProfile;
  buildingPattern?: import("./primitives").BuildingPattern;
  castle?: Partial<import("./castle").CastleSettings>;
  /** Level the site's relief into flat terraces this many metres apart. Absent leaves the ground as generated. */
  terraces?: { stepMeters: number };
  /**
   * Height-field ground for micro, tiny, and small frames.
   * The recipe is saved on the document; this is only the generation choice.
   */
  terrainField?: { template: import("./terrain").TerrainTemplateId; sampleMeters?: number };
  /**
   * Cell elevations written when the map is generated.
   * Unset and `flat` keep the current plane, or the linked FMG heightfield.
   */
  elevationPreset?: ElevationPreset;
  /**
   * Multiplier on the preset height span. Unset is 1.
   * Values above 1 scale the clamped 12–80 m base, so the span can exceed 80 m.
   */
  elevationRelief?: number;
  /** Slope downhill / valley axis, clockwise degrees from +X. Unset uses rivers, coast, or seed. */
  elevationRotation?: number;
  /** Broad stronghold terrain archetype for CE meshless `fort` settlements (`"auto"` by default on fort). */
  fortTerrain?: FortTerrainSetting;
  /** How high the country a fort stands in is (docs/plan/ce-meshless-natural-fort-terrain.md §8); absent is `auto`.
   * An FMG burg's fort keeps the map's own heights. */
  fortRelief?: FortReliefSetting;
  /** Heightmap-first terrain choices for CE meshless `mode === "terrain"` (docs/plan/ce-meshless-terrain-mode.md). */
  terrainGeneration?: TerrainGenerationSettings;
  /**
   * How many metres the 3D river surface sits below the land it touches.
   * Unset is 1, the flat-map gap. A value as large as the land puts the river at 0 m.
   */
  riverDropMeters?: number;
  /** Castle siting also checks C4 on street edges. Set by the attempt loop
   * after a castle town failed with unconnected gates. */
  castleStreetLinks?: boolean;
  castleOutward?: boolean;
  /** The accepted retry of an earlier roll with this seed and input. Generation starts
   * at that attempt instead of re-running the rejected ones; it is ignored when the seed
   * or the input changed. Never stored in the result's recipe. */
  generationRetry?: GenerationRetry;
  /** Only used when replaying a pre-castle-city recipe. */
  legacyCastles?: boolean;
  config: SiteConfig;
  /** Urban morphology layout (Bram circulade or Organic). Unset = config.layout or "auto". */
  layout?: import("./contracts/siteConfig").CityLayout;
  /** Approximate fraction of built-up area enclosed by the main wall (0.05–1).
   * Unset: tiny/small 100%, medium 45%, large 20%. Ignored when walls are disabled.
   * Standalone grid evolution pulls a tiny curtain in by one cell, and a small curtain
   * in by one or two cells, so houses can sit outside that line. Bram keeps the
   * settlement edge so its spoke roads can reach the gates. FMG imports without
   * bridgeable rivers retain the supplied town radius without the random inset. */
  walledAreaShare?: number;
  /** Curtain tower spacing of town walls, in metres (20–100). Absent is 50 m. Towers a river or a gate displaces
   * move so that no gap exceeds 1.4 times the spacing (`curtainTowerStations`). */
  wallTowerSpacingMeters?: number;
  /** Meshless: the facility counts set in the city settings, read on the next generation as the mesh editor reads a
   * document's `facilityCounts`. Unset kinds keep the automatic count. */
  facilityCounts?: Partial<Record<import("./facilities").FacilityKind, number>>;
  /** Meshless: the housing climate and wall finish set in the city settings, as the mesh editor keeps them on the
   * document (`buildingAppearanceClimate`, `buildingWallFinish`); absent is the site's own. Applied at once. */
  buildingAppearanceClimate?: import("@/buildings/appearance/types").BuildingAppearanceClimate;
  buildingWallFinish?: import("@/buildings/appearance/types").BuildingWallFinish;
  /** Meshless: a standalone town's biome (a standard biome's key), as the mesh editor's biome control sets the
   * document's `biome`; an FMG city keeps its own. Read on the next generation. */
  biomeKey?: string;
  /** Meshless: the regional flora of the woods, parks and churchyards; absent is the biome's own trees. Applied at
   * once (docs/plan/ce-japanese-seasonal-trees.md). */
  vegetation?: import("@/data/vegetationRegions").VegetationRegion;
  /** "double" adds an old-town wall inside the outer wall (`walledAreaShare` then sizes
   * the old town and the outer wall encloses the whole built-up area). Circulade and
   * Bram layouts stay single. Default "single". */
  townWallRings?: "single" | "double";
  /** Double walls: preserve the historical outer-first algorithm, or build the old town first. */
  townWallBuildOrder?: "outer-first" | "inner-first";
  /**
   * What sizes the approach ribbons of an urban-morphology town: the neighbouring towns'
   * population (default) or the measured approach traffic, where the descriptor carries it
   * (docs/plan/approach-traffic-observatory.md O4).
   */
  approachGrowthSource?: "neighbors" | "traffic";
  /**
   * The plots an FMG village above 1,000 people inside a wall opens the meshless editor with
   * (`vectorHandoffSettings`). `burgage` (default): burgage plots with yards, on a map wide enough for the roadside
   * beyond its gates to house the people its wall does not. `burgage-dense`: dense burgage plots, which house more
   * inside the wall on the descriptor's own map (docs/analytics/ce-meshless-fmg-20261204.md).
   */
  walledVillagePlots?: "burgage" | "burgage-dense";
  /**
   * Meshless: the bank and moat round a Japanese town, its sogamae (docs/plan/ce-meshless-japanese-plot-patterns.md §5.8).
   * Absent or `auto`: a temple town and an enclosed town have one, another town where FMG gives its burg a wall.
   */
  sogamae?: "auto" | "none" | "ring";
  /**
   * Place the market street, merchant quarters and gate wards from each gate's
   * measured cargo (docs/plan/approach-commerce-quarters.md §6.1). Unset and
   * "off" keep the layout from before that switch. Saved on the generation recipe
   * so reopening a town does not re-roll it.
   */
  approachCommerce?: "off" | "on";
  /** Lab-only factorial comparison. UI never sets "legacy" on inner-first towns. */
  townWallDefensePolicy?: "legacy" | "closed";
  /** Double walls only: "razed" turns the old-town wall into a ring road (§4.3). Default "standing". */
  innerWallState?: "standing" | "razed";
  /**
   * Debug/tuning override for the ③ urban-core stage: cap its flood-fill to the
   * first N cells in ascending-cost fill order (TownGeneratorTS-style "first
   * nPatches") instead of the default accumulated polygon-area budget. Unset =
   * actual area up to π R². See docs/city-generator/towngen-comparison.md §2.1.
   */
  urbanNPatches?: number;
  /** Phase G2 street-extension / sea-avoidance knobs. Unset = `defaultStreetSettings()`. */
  streets?: Partial<StreetSettings>;
  /** Real FMG (or shared) site. When set, geography and programme come from this
   * instead of `synthSite(config, seed)`. The document frame should match
   * `descriptor.frame` so corridors sit on the mesh. */
  descriptor?: BurgSiteDescriptor;
  /** Unset = "mesh-first" (the existing pipeline). See docs/city-editor/plan/skeleton-first-generation.md. */
  generationMethod?: GenerationMethod;
  /** skeleton-first only. Unset = "auto". */
  wallShape?: WallShapeChoice;
  /** skeleton-first `polygon` wall: number of sides. Unset = chosen from the seed (5–8). */
  wallSides?: number;
  /**
   * Bastioned fortress town. Unset keeps the ordinary town curtain, including a
   * skeleton `wallShape: "bastioned"` outline. Independent of castle style.
   */
  townFortification?: BastionedTownSettings;
}

/** Town-wide bastioned defense. Not a citadel style and not a second town wall ring. */
export interface BastionedTownSettings {
  /** Omitted keeps old recipes; newly selected fortress towns use artillery-v1. */
  dimensionPolicy?: "legacy" | "artillery-v1";
  kind: "bastioned";
  outworks: "none" | "ravelins";
  ditch: "dry" | "wet";
  streetPlan: "radial" | "organic";
}

/** What the attempt loop had changed when it accepted attempt `attempt` (0 = first). */
export interface GenerationRetry {
  /** The accepted attempt's seed, `<seed>:junction-retry:<attempt>`. */
  seed: string;
  attempt: number;
  /** `generationInputKey` of the document and requested settings it was rolled from. */
  inputKey: string;
  castleStreetLinks?: boolean;
  castleOutward?: boolean;
  /** Set when the attempt fell back from double to single walls; the reason it records. */
  singleWallFallback?: string;
}
