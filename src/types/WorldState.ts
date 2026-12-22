import type { OceanCurrentClimateOptions } from "@/generators/oceanCurrentClimateCorrection";
import type { OceanCurrentDynamics } from "@/generators/oceanCurrentDynamics";
import type { PackedGraph } from "@/types/PackedGraph";
import type { ClimateVariabilityOptions } from "@/utils/climateVariability";
import type { BiomeCode, BiomeDefinition, BiomeKey, BiomeTag } from "./biome";
import type { BiomeRegionProfile } from "./biomeRegion";
import type { EconomyRegionProfile } from "./economyRegion";
import type { Grid } from "./Grid";
import type {
  BurgGroup,
  InternationalRoutePolicy,
  LandRouteGenerationMode,
  MilitaryUnit,
  NameBase,
  SeaRouteGenerationMode
} from "./models";

export interface WorldNote {
  id: string;
  name: string;
  legend: string;
}

/**
 * Controls whether Advance Time may autonomously initiate or advance interstate conflict. "peace" is the
 * calibration mode: no conflict starts or advances, and no state counts as at war (Enemy relations stay
 * saved but drive no war footing or wartime economy).
 */
export type ConflictAutonomy = "autonomous" | "playerDirected" | "peace";

/**
 * Controls how much habitable land is populated at map generation. The Phase 0
 * default deliberately preserves the pre-frontier world distribution.
 */
/**
 * `marches` — between frontier and scattered: moderate oikoumene islands separated by
 * wilderness/danger so states touch external threats more than long mutual borders.
 */
export type InitialSettlementPattern = "frontier" | "marches" | "scattered" | "standard" | "dense";

/**
 * Frontier-only opening story. Other settlement patterns ignore this field.
 * Missing values migrate to `landOrigin`.
 */
export type FrontierStartMode = "landOrigin" | "seaborne";

/**
 * Frontier-only capital spacing. Other settlement patterns ignore this field.
 * Missing values migrate to `dispersed`.
 */
export type FrontierPolitySpacing = "clustered" | "dispersed";

/**
 * @deprecated Use `initialPolityRealmSize`. Kept so archives and localStorage
 * can migrate `capital` → 1 and `hinterland` → 30.
 */
export type InitialPolityScope = "hinterland" | "capital";

/** Economic starting conditions for a newly generated map. */
export type EconomyStartMode = "provisioned" | "balanced" | "subsistence";

/**
 * Runtime biome table. Semantic identity is `keys` / `definitionsByKey`;
 * parallel arrays are derived views for dense indexing (code = array index).
 * Do not treat bare numeric codes as stable ids outside a catalog snapshot.
 */
export interface BiomesData {
  /** Catalog schema version for snapshots */
  version?: number;
  /** BiomeKey per code index — source of semantic identity */
  keys: BiomeKey[];
  /** Tags per code index */
  tags: BiomeTag[][];
  definitionsByKey?: Readonly<Record<string, BiomeDefinition>>;
  codesByKey?: Readonly<Record<string, BiomeCode>>;
  i: number[];
  name: string[];
  color: string[];
  biomesMatrix: Uint8Array[];
  habitability: number[];
  iconsDensity: number[];
  icons: string[][];
  cost: number[];
  /** Runtime statistics populated by the Biomes Editor */
  cells?: number[];
  area?: number[];
  rural?: number[];
  urban?: number[];
}

/** Map pixel (0..graphWidth, 0..graphHeight) ↔ equirectangular lon/lat bbox. */
export interface EarthRegionGeoref {
  id: string;
  west: number;
  east: number;
  south: number;
  north: number;
  graphWidth: number;
  graphHeight: number;
}

export interface WorldOptions {
  winds: [number, number, number, number, number, number];
  temperatureEquator: number;
  temperatureNorthPole: number;
  temperatureSouthPole: number;
  /**
   * Axial tilt (obliquity) in degrees, driving the seasonal temperature swing
   * (`src/utils/seasonUtils.ts`). Defaults to `EARTH_AXIAL_TILT_DEG` (23.5°).
   */
  axialTilt: number;
  /**
   * Long-period cold episodes (Little Ice Age) and volcanic cold summers
   * (`src/utils/climateVariability.ts`). Absent in older saves, which means "off".
   */
  climateVariability?: ClimateVariabilityOptions;
  /**
   * Warm/cold ocean current temperature correction for Earth-region maps
   * (docs/plan/ocean-current-temperature-correction.md). Absent in older saves, which means "off".
   */
  oceanCurrentClimate?: OceanCurrentClimateOptions;
  /**
   * Ocean current solve (docs/plan/ocean-current-gyre-climate.md §4). Currents are recomputed on
   * load, so the mode must travel with the map. Absent in older saves, which means "wind-drag".
   */
  oceanCurrentDynamics?: OceanCurrentDynamics;
  stateLabelsMode: "auto" | "short" | "full";
  /** Copy of the Options → Map name, stored for `.fmg` archives. */
  mapName?: string;
  burgs: { groups: BurgGroup[] };
  /** Set by military generator on first use; undefined before first map generation */
  military?: MilitaryUnit[];
  /**
   * Generation starting calendar year (Options → Generation).
   * Live in-session date is `simulationContext.currentYear` only — not mirrored here.
   */
  year?: number;
  /**
   * Legacy calendar month seed for map load / initSimulationClock only.
   * Live month is `simulationContext.currentMonth`.
   */
  month?: number;
  /**
   * Legacy calendar day seed for map load / initSimulationClock only.
   * Live day is `simulationContext.currentDay`.
   */
  day?: number;
  /** In-world era name; set during map generation (also seeded into SimulationContext) */
  era?: string;
  /** Abbreviated era name; derived from era */
  eraShort?: string;
  /**
   * Whether gunpowder-era military units and goods are available. Undefined preserves legacy
   * maps' enabled behavior. Defaults `true` for new maps (docs/plan/guns-era.md 2026-08-14
   * addendum).
   */
  gunpowderEraEnabled?: boolean;
  /** Optional historical-war strength cap; missing values use generation defaults. */
  maxWarDisparityRatio?: number;
  maxWarDisparityRatioEnabled?: boolean;
  /**
   * Generation option: begin Muskets and Artillery without pre-existing serviceable equipment.
   * Undefined preserves the legacy, fully equipped starting-force behavior.
   */
  initialFirearmsUnstocked?: boolean;
  /**
   * Historical-technology backdrop selected in Generation Settings. Undefined preserves legacy
   * maps as "highMedieval". See optionsState.ts's `historicalPeriod` doc comment for the 6
   * Era-3-8-aligned values added after "ageOfExploration".
   */
  /**
   * Debug/override generation option (optionsState.ts's `forceIndustrialCultures` doc comment) —
   * every culture on the map is assigned CultureType "Industrial" regardless of terrain/era/
   * probability. Undefined preserves normal probabilistic culture-type assignment.
   */
  forceIndustrialCultures?: boolean;
  /** Optional local engineering override; era defaults fill absent capabilities. */
  riverBridgeTechnology?: Partial<import("@/utils/riverCrossing.types").RiverBridgeTechnology>;
  historicalPeriod?: import("./historicalPeriod").HistoricalPeriod;
  /**
   * Persisted generation distribution policy. Archives created before frontier
   * expansion normalize this to "standard" during archive migration.
   */
  initialSettlementPattern: InitialSettlementPattern;
  /**
   * Foundation-map starting realm size in cells (1–30). `1` is capital only.
   * Missing values and the former `hinterland` scope migrate to 30.
   * Ignored for `standard`.
   */
  initialPolityRealmSize?: number;
  /** @deprecated Migrated to `initialPolityRealmSize`. */
  initialPolityScope?: InitialPolityScope;
  /**
   * Frontier opening story. `landOrigin` = humanity arose here (no ships, no
   * searoutes). `seaborne` = landed from off-map with ships. Ignored unless
   * `initialSettlementPattern` is `frontier`. See docs/simulation/frontier-start-modes.md.
   */
  frontierStartMode?: FrontierStartMode;
  /**
   * How far apart Frontier capitals start. `dispersed` (default) gives each
   * state its own distant homeland; `clustered` keeps the former close start.
   * Ignored unless `initialSettlementPattern` is `frontier`.
   */
  frontierPolitySpacing?: FrontierPolitySpacing;
  /**
   * Harbour placement against the drawn coast (Options → Generation). Absent
   * on maps generated before it existed: those keep the legacy 95% slide and
   * unpinned coast rendering, so saved maps do not change.
   */
  portCoastPlacement?: PortCoastPlacement;
  /**
   * Where a harbour's quay may lie (docs/plan/fmg-harbour-model.md H2). `cellAndAdjacentWater`
   * (default; also assumed when absent): on the drawn shore inside the town's cell or a water cell
   * next to it, since the drawn coast often bulges past the cell edge. `homeCell`: inside the
   * town's cell only.
   */
  harbourQuayScope?: HarbourQuayScope;
  /**
   * Rivers end at the drawn coast (docs/plan/fmg-harbour-model.md G2, stage H2): the physical
   * river polygon, its road crossings and City Editor's banks stop where the drawn centreline
   * leaves the land for the sea. Set on every new map; absent on maps generated before it,
   * which keep their river geometry unchanged.
   */
  riverMouthAtCoast?: boolean;
  /**
   * Harbour model siting (docs/plan/fmg-harbour-model.md G3–G5, stage H3): waterfront towns are
   * sited once for a reserved radius inside their own cell, a port that has no quay in reach is
   * dropped, and nothing moves the towns after generation. Set on every new map; absent on maps
   * generated before it, which keep the legacy placement and load repair.
   */
  harbourModel?: boolean;
  /**
   * Georeference of an Earth-region template (Japan, Britain, ...), stored at generation so a
   * loaded map can turn map pixels back into longitude/latitude for local real-DEM terrain.
   * Absent for procedural templates and for maps generated before it existed.
   * See docs/plan/japan-local-war-terrain.md.
   */
  earthRegion?: EarthRegionGeoref;
  /**
   * Biome regional profile: adjusts auto-assignment rates and continuous masks
   * (great forests, heath mosaics, mediterranean scrub, etc.). Default global.
   */
  biomeRegionProfile?: BiomeRegionProfile;
  /**
   * How aggressively the fertile `volcanicSoil` biome ring overrides the ordinary climate
   * biome around a tagged volcano's flanks (Options → Generation "Volcanic soil strength",
   * 0-100). Undefined preserves legacy maps' behavior (defaults to 50 — see biomeAssignment.ts's
   * volcanicSoilThreshold).
   */
  volcanicSoilStrength?: number;
  /**
   * Fauna population stock model detail level (docs/plan/biome-goods-producer-ecosystem.md §11).
   * "detailed" (default) runs the fauna cohort/carrying-capacity model (Phase 2+); "simplified"
   * skips it and keeps Game/liveAnimal output on the cheaper Phase 1 uncapped-rate formula.
   * Undefined preserves legacy maps as "detailed".
   */
  ruralEcosystemDetail?: "detailed" | "simplified";
  /** Opt-in authored household slaughter/preservation model; missing retains legacy production. */
  winterLivestockSlaughter?: "off" | "experimental-temperate";
  /**
   * Region and years the economy is calibrated to, set at generation (docs/plan/economy-region-profile.md).
   * Missing = "europe1300"; read it with getEconomyRegionProfile (simulation/economyRegion.ts).
   */
  economyRegionProfile?: EconomyRegionProfile;
  /** Missing values identify legacy maps and retain the former provisioned setup. */
  economyStartMode?: EconomyStartMode;
  /**
   * Money scale base written at generation (docs/plan/money-scale-calibration.md). Fixed money
   * constants are multiplied by base × populationRate / 1000. Missing on legacy maps = scale 1.
   */
  moneyScaleBase?: number;
  /** Multiple of the start money applied at generation (docs/plan/start-money-scale.md). Missing = 1. */
  startMoneyScale?: number;
  /**
   * Minimum iron-bearing deposits per active state, selected in Generation Settings.
   * Undefined preserves the standard 0.40-deposits-per-state generation baseline.
   */
  ironDepositsPerState?: number;
  /**
   * How the map's mineral deposits were sized when generated (docs/plan/mineral-earth-composition.md §15). Read at
   * generation only; undefined on older maps.
   */
  mineralDepositMode?: "historical" | "random";
  /**
   * Sea-route topology selected for this map. Persisted so loading a saved map
   * does not replace a user-selected legacy network with the augmented one.
   */
  seaRouteGenerationMode?: SeaRouteGenerationMode;
  /**
   * Cross-State route policy. Missing values retain the settlement-pattern default for archive compatibility.
   */
  internationalRoutePolicy?: InternationalRoutePolicy;
  /**
   * Land-route path cost model for roads/trails. Persisted like seaRouteGenerationMode
   * so regenerate/load can restore the algorithm that produced the network.
   * Undefined on older saves / missing field: defaults to "elevationAware".
   */
  landRouteGenerationMode?: LandRouteGenerationMode;
  /** Explicit phase-1–5 physical-road contract; no implicit trial profile. */
  landConnectionGeneration?: import("./landConnectionGeneration").WorldLandConnectionGenerationSettings;
  /** Data only: restored against current terrain, rivers, costs and units. */
  registeredLandConnections?: string;
  registeredLandConnectionUnit?: string;
  /** Load-time repair versions this world already has (simulation/loadRepairs.ts). */
  loadRepairs?: Record<string, number>;
  /**
   * Strength of elevation/slope aversion when landRouteGenerationMode is elevationAware.
   * 0 = ignore height (short ridge shortcuts allowed); 1 = plan defaults; >1 = stricter valleys.
   * Undefined → 1 on generate.
   */
  landRouteElevationAversion?: number;
  /**
   * Map-level interstate-conflict policy. Undefined is interpreted as "autonomous" for old maps.
   * This lives with the saved world rather than in UI preferences so reloading a map preserves its simulation rules.
   */
  conflictAutonomy?: ConflictAutonomy;
  /**
   * Whether character romance profiles take upbringing (origin.raisedIn) into account.
   */
  romanceDiversityUpbringing?: boolean;
  /**
   * Whether character romance profiles take life commitment (backstory.commitment) into account.
   */
  romanceDiversityCommitment?: boolean;
  /**
   * Whether character romance profiles take skill proficiencies into account.
   */
  romanceDiversitySkills?: boolean;
  /**
   * Whether character romance profiles apply a unique deterministic offset based on character ID.
   */
  romanceDiversityUniqueOffset?: boolean;
  /** Cultures set name (e.g. "world", "highFantasy", "darkFantasy"). */
  culturesSet?: string;
  /** Whether fire spirits are enabled on fantasy maps. */
  fireSpiritsEnabled?: boolean;
  /** Whether gremlins are enabled on fantasy maps. */
  gremlinsEnabled?: boolean;
  /**
   * Map values the time progression reads that only the browser held before
   * docs/plan/options-three-sections.md K3. Generation writes them; an older map takes the host's
   * values once when it loads (simulation/mapOptions.ts). Same meanings as in `SettingValues`.
   */
  warFrequency?: number;
  threatCalculation?: "additive" | "max" | "nonlinear";
  dangerEnabled?: boolean;
  heightExponent?: number;
  distanceUnit?: string;
  simDemographics?: boolean;
  simManpower?: boolean;
  simMilitaryRecovery?: boolean;
  demographicBirthRate?: number;
  demographicChildMortalityRate?: number;
  ruralUrbanMigration?: "independent" | "megacity";
  femaleLevyEnabled?: boolean;
  recruitQualityEnabled?: boolean;
  militaryHierarchy?: "simple" | "dynamic";
  technologyDevelopmentSpeed?: number;
  technologyRequirementEase?: number;
  /**
   * The rest of the map values only the browser held, since docs/plan/options-three-sections.md K4:
   * the display units, the coin exchange rates, and the requested enclosure mode, emblem shape and
   * precipitation. Same meanings as in `SettingValues`.
   */
  heightUnit?: string;
  areaUnit?: string;
  weightUnit?: string;
  temperatureScale?: string;
  goldToSilverRate?: number;
  silverToCopperRate?: number;
  enclosureCalculationMode?: "oceanCurrents" | "oceanCurrentsAmbient" | "radius";
  emblemShape?: string;
  prec?: number;
}

/** Top-level world state. All generators and renderers operate on this object. */
export interface WorldState {
  pack: PackedGraph;
  grid: Grid;
  seed: string;
  options: WorldOptions;
  nameBases: NameBase[];
  biomesData: BiomesData;
  notes: WorldNote[];
}

/** See `WorldState.options.portCoastPlacement`. */
export type PortCoastPlacement = "pinned" | "drawn";

/** See `WorldState.options.harbourQuayScope`. */
export type HarbourQuayScope = "cellAndAdjacentWater" | "homeCell";
