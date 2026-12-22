import { DEFAULT_WINDS, EARTH_AXIAL_TILT_DEG, EARTH_TEMPERATURE_PRESET } from "@/data/earthConfig";
import { normalizeOceanCurrentDynamics } from "@/generators/oceanCurrentDynamics";
import { normalizeBiomeRegionProfile } from "@/types/biomeRegion";
import { normalizeEconomyRegionProfile } from "@/types/economyRegion";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import type { WorldOptions } from "@/types/WorldState";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";
import { MIN_CURRENCY_EXCHANGE_RATE } from "@/utils/currency";
import { normalizeFrontierPolitySpacing, normalizeFrontierStartMode } from "@/utils/frontierStartMode";
import { normalizeInitialPolityRealmSize } from "@/utils/initialPolityScope";
import { normalizeInitialSettlementPattern } from "@/utils/initialSettlementPattern";
import type { SettingValues } from "./settingValues";
import { DEFAULT_UNIT_OPTIONS } from "./unitDefaults";

/**
 * Every user setting and the section it belongs to (docs/plan/options-three-sections.md §3, K1).
 *
 * - `map`: what is true about the map. Saved in the `.fmg`, replaced by every load, written by every
 *   generation. `request: true` marks a map value the Options panel also takes as a request for the next
 *   map (both exist, under the same name, in different sections). Since K4 the map holds every map value.
 * - `generation`: a request for the next map, read only by generation and deliberate regeneration.
 * - `app`: a preference of this browser. Changes no map.
 * - `presentation`: how the map looks, kept with `PresentationData` (§6 7.).
 *
 * The world settings (`simulation.worldSettings`, `WORLD_SETTING_KEYS`) are all map values. Since K3 they
 * include two settings extension stores of the browser held before (§6 3.): Economy's `applyCalibration`
 * (`fmg-economy-apply-calibration`) and Nobility's character bias (`fmg-nobility-character-bias`).
 *
 * `lockable` marks a setting with a lock control. `restoreOnStart` marks a stored value the page
 * restores into the options at start-up (`applyStoredOptions`); `exported` the values the generation
 * options file carries (`GENERATION_OPTION_KEYS`). This table is the one list those are derived from.
 *
 * `check` is how a loaded map's value is checked at the boundary (§3.3 3., §3.4): a value of the wrong
 * type, out of range or not a known choice is replaced by the default, an absent one is left absent.
 * Only the map values the `.fmg` holds today carry one; the default is the setting's initial value
 * (`initialOptionValues()`) unless the check names its own. `place: "world"` marks a value held on the world itself rather than in
 * `world.options`.
 */
export type SettingSection = "map" | "generation" | "app" | "presentation";

export type SettingCheck =
  | { readonly kind: "boolean"; readonly default?: boolean }
  | { readonly kind: "number"; readonly min?: number; readonly positive?: true; readonly default?: number }
  | { readonly kind: "string"; readonly default?: string }
  | { readonly kind: "choice"; readonly values: readonly string[]; readonly default?: string }
  | { readonly kind: "numbers"; readonly length: number; readonly default: readonly number[] }
  /** An existing normalizer that returns its own default for anything it does not accept. */
  | { readonly kind: "normalize"; readonly normalize: (value: unknown) => unknown };

export interface SettingEntry {
  readonly section: SettingSection;
  readonly request?: true;
  readonly lockable?: true;
  readonly restoreOnStart?: true;
  readonly exported?: true;
  readonly check?: SettingCheck;
  readonly place?: "world";
}

const BOOLEAN = { kind: "boolean" } as const satisfies SettingCheck;
const STRING = { kind: "string" } as const satisfies SettingCheck;
const NUMBER = { kind: "number" } as const satisfies SettingCheck;
const NON_NEGATIVE = { kind: "number", min: 0 } as const satisfies SettingCheck;
const POSITIVE = { kind: "number", positive: true } as const satisfies SettingCheck;
const choice = (...values: string[]): SettingCheck => ({ kind: "choice", values });
const normalized = (normalize: (value: unknown) => unknown): SettingCheck => ({ kind: "normalize", normalize });
const CURRENCY_RATE = { kind: "number", min: MIN_CURRENCY_EXCHANGE_RATE } as const satisfies SettingCheck;
/** A unit's default is the code's (`DEFAULT_UNIT_OPTIONS`). */
const unitName = (key: "distanceUnit" | "heightUnit" | "areaUnit" | "weightUnit"): SettingCheck => ({
  kind: "string",
  default: DEFAULT_UNIT_OPTIONS[key]
});
const TEMPERATURE_SCALES = ["°C", "°F", "K", "°R", "°De", "°N", "°Ré", "°Rø"] as const;

/** The settings with a field in the Options panel (`SettingValues`). Ordered as the generation options file writes them. */
export const OPTION_SETTINGS = {
  mapWidth: { section: "generation", exported: true },
  mapHeight: { section: "generation", exported: true },
  seed: { section: "generation", restoreOnStart: true, exported: true },
  points: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  mapScope: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  mapScopeCells: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  isletLandCells: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  mapName: { section: "map", request: true, lockable: true, restoreOnStart: true, exported: true, check: STRING },
  year: { section: "map", request: true, lockable: true, restoreOnStart: true, exported: true, check: NUMBER },
  era: { section: "map", request: true, lockable: true, restoreOnStart: true, exported: true, check: STRING },
  historicalPeriod: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: choice(...HISTORICAL_PERIODS)
  },
  romanceDiversityUpbringing: { section: "map", request: true, lockable: true, exported: true, check: BOOLEAN },
  romanceDiversityCommitment: { section: "map", request: true, lockable: true, exported: true, check: BOOLEAN },
  romanceDiversitySkills: { section: "map", request: true, lockable: true, exported: true, check: BOOLEAN },
  romanceDiversityUniqueOffset: { section: "map", request: true, lockable: true, exported: true, check: BOOLEAN },
  forceIndustrialCultures: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: BOOLEAN
  },
  template: { section: "generation", lockable: true, exported: true },
  templateRandomization: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  resolveDepressionsSteps: { section: "generation", exported: true },
  lakeElevationLimit: { section: "generation", exported: true },
  volcanismChance: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  volcanoActiveChance: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  volcanicSoilStrength: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: NON_NEGATIVE
  },
  climateVariabilityStart: { section: "map", request: true, lockable: true, exported: true },
  climateVariabilityMode: { section: "map", request: true, lockable: true, exported: true },
  climateVariabilityPeriodYears: { section: "map", request: true, lockable: true, exported: true },
  climateVariabilityDepthC: { section: "map", request: true, lockable: true, exported: true },
  climateVariabilityVolcanicPerCentury: { section: "map", request: true, lockable: true, exported: true },
  oceanCurrentClimateMode: { section: "map", request: true, lockable: true, restoreOnStart: true, exported: true },
  oceanCurrentClimateStrength: { section: "map", request: true, lockable: true, restoreOnStart: true, exported: true },
  oceanCurrentDynamics: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: normalized(normalizeOceanCurrentDynamics)
  },
  mapSize: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  latitude: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  longitude: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  prec: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: NON_NEGATIVE
  },
  biomeRegionProfile: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: normalized(normalizeBiomeRegionProfile)
  },
  enclosureCalculationMode: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: choice("oceanCurrents", "oceanCurrentsAmbient", "radius")
  },
  cultures: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  culturesSet: { section: "map", request: true, lockable: true, restoreOnStart: true, exported: true, check: STRING },
  racePersonNameSpheres: { section: "generation", exported: true },
  allowedRaceKeys: { section: "map", request: true, lockable: true, exported: true },
  religionsNumber: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  emblemShape: { section: "map", request: true, lockable: true, restoreOnStart: true, exported: true, check: STRING },
  statesNumber: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  provincesRatio: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  sizeVariety: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  growthRate: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  manors: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  stateLabelsMode: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: choice("auto", "short", "full")
  },
  initialPopulationSaturation: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  siteBonusFullHabitability: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  initialSettlementPattern: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: normalized(normalizeInitialSettlementPattern)
  },
  oikoumeneLandShare: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  initialPolityRealmSize: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: normalized(normalizeInitialPolityRealmSize)
  },
  frontierStartMode: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: normalized(normalizeFrontierStartMode)
  },
  frontierPolitySpacing: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: normalized(normalizeFrontierPolitySpacing)
  },
  portCoastPlacement: {
    section: "map",
    request: true,
    lockable: true,
    exported: true,
    check: choice("pinned", "drawn")
  },
  harbourQuayScope: {
    section: "map",
    request: true,
    lockable: true,
    exported: true,
    check: choice("cellAndAdjacentWater", "homeCell")
  },
  neutralRate: { section: "generation", exported: true },
  statesGrowthRate: { section: "generation", exported: true },
  diplomacyHistoryAttempts: { section: "generation", lockable: true, restoreOnStart: true, exported: true },
  conflictAutonomy: { section: "map", request: true, exported: true, check: normalized(normalizeConflictAutonomy) },
  warFrequency: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: NON_NEGATIVE
  },
  maxWarDisparityRatio: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: POSITIVE
  },
  maxWarDisparityRatioEnabled: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: BOOLEAN
  },
  economyRegionProfile: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: normalized(normalizeEconomyRegionProfile)
  },
  economyStartMode: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: choice("provisioned", "balanced", "subsistence")
  },
  moneyScaleBase: { section: "map", request: true, restoreOnStart: true, exported: true, check: POSITIVE },
  startMoneyScale: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: NON_NEGATIVE
  },
  ironDepositsPerState: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: NON_NEGATIVE
  },
  mineralDepositMode: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: choice("historical", "random")
  },
  ruralEcosystemDetail: {
    section: "map",
    request: true,
    lockable: true,
    exported: true,
    check: choice("detailed", "simplified")
  },
  winterLivestockSlaughter: {
    section: "map",
    request: true,
    lockable: true,
    exported: true,
    check: choice("off", "experimental-temperate")
  },
  gunpowderEraEnabled: { section: "map", request: true, restoreOnStart: true, exported: true, check: BOOLEAN },
  initialFirearmsUnstocked: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: BOOLEAN
  },
  populationRate: { section: "map", request: true, exported: true, check: POSITIVE, place: "world" },
  distanceScale: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: POSITIVE,
    place: "world"
  },
  urbanization: { section: "map", request: true, exported: true, check: NON_NEGATIVE, place: "world" },
  urbanDensity: { section: "map", request: true, exported: true, check: NON_NEGATIVE, place: "world" },
  dangerEnabled: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: BOOLEAN
  },
  threatCalculation: {
    section: "map",
    request: true,
    restoreOnStart: true,
    exported: true,
    check: choice("additive", "max", "nonlinear")
  },
  dangerRarity5Min: { section: "generation", exported: true },
  dangerRarity5Max: { section: "generation", exported: true },
  dangerRarity5Power: { section: "generation", exported: true },
  dangerRarity5Type: { section: "generation", exported: true },
  dangerRarity4Min: { section: "generation", exported: true },
  dangerRarity4Max: { section: "generation", exported: true },
  dangerRarity4Power: { section: "generation", exported: true },
  dangerRarity4Type: { section: "generation", exported: true },
  dangerRarity3Min: { section: "generation", exported: true },
  dangerRarity3Max: { section: "generation", exported: true },
  dangerRarity3Power: { section: "generation", exported: true },
  dangerRarity3Type: { section: "generation", exported: true },
  dangerRarity1Min: { section: "generation", exported: true },
  dangerRarity1Max: { section: "generation", exported: true },
  dangerRarity1Power: { section: "generation", exported: true },
  dangerRarity1Type: { section: "generation", exported: true },
  fireSpiritsEnabled: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: BOOLEAN
  },
  gremlinsEnabled: {
    section: "map",
    request: true,
    lockable: true,
    restoreOnStart: true,
    exported: true,
    check: BOOLEAN
  },
  oceanCurrentRenderMode: { section: "app" },
  militaryHierarchy: { section: "map", lockable: true, check: choice("simple", "dynamic") },
  demographicBirthRate: { section: "map", lockable: true, restoreOnStart: true, check: NON_NEGATIVE },
  demographicChildMortalityRate: { section: "map", lockable: true, restoreOnStart: true, check: NON_NEGATIVE },
  goldToSilverRate: { section: "map", lockable: true, restoreOnStart: true, check: CURRENCY_RATE },
  silverToCopperRate: { section: "map", lockable: true, restoreOnStart: true, check: CURRENCY_RATE },
  simDemographics: { section: "map", lockable: true, check: BOOLEAN },
  simDayRollback: { section: "app" },
  simManpower: { section: "map", lockable: true, check: BOOLEAN },
  simMilitaryRecovery: { section: "map", lockable: true, check: BOOLEAN },
  ruralUrbanMigration: { section: "map", lockable: true, check: choice("independent", "megacity") },
  femaleLevyEnabled: { section: "map", lockable: true, check: BOOLEAN },
  recruitQualityEnabled: { section: "map", lockable: true, check: BOOLEAN },
  settlementRebuildPeople: { section: "app", lockable: true },
  settlementRebuildShips: { section: "app", lockable: true },
  technologyDevelopmentSpeed: { section: "map", lockable: true, restoreOnStart: true, check: POSITIVE },
  technologyRequirementEase: { section: "map", lockable: true, restoreOnStart: true, check: POSITIVE },
  /** Moved out of the map in K5c (§2.3 10.); stored in the browser whenever it changes. */
  pinNotes: { section: "app", restoreOnStart: true },
  uiSize: { section: "app", restoreOnStart: true },
  tooltipSize: { section: "app", restoreOnStart: true },
  themeColor: { section: "app", restoreOnStart: true },
  radarChartColor: { section: "app", restoreOnStart: true },
  transparency: { section: "app", restoreOnStart: true },
  autosaveInterval: { section: "app" },
  onloadBehavior: { section: "app" },
  azgaarAssistant: { section: "app" },
  showZoomLevel: { section: "app" },
  cityPreviewWallScale: { section: "app", restoreOnStart: true },
  speakerVoice: { section: "app" },
  temperatureScale: {
    section: "map",
    lockable: true,
    check: { kind: "choice", values: TEMPERATURE_SCALES, default: DEFAULT_UNIT_OPTIONS.temperatureScale }
  },
  distanceUnit: { section: "map", lockable: true, check: unitName("distanceUnit") },
  heightUnit: { section: "map", lockable: true, check: unitName("heightUnit") },
  areaUnit: { section: "map", lockable: true, check: unitName("areaUnit") },
  weightUnit: { section: "map", lockable: true, check: unitName("weightUnit") },
  heightExponent: {
    section: "map",
    lockable: true,
    check: { kind: "number", positive: true, default: DEFAULT_UNIT_OPTIONS.heightExponent }
  },
  zoomExtentMin: { section: "app" },
  zoomExtentMax: { section: "app" },
  shapeRendering: { section: "app" },
  rescaleLabels: { section: "app" },
  hideLabels: { section: "app" },
  populationRenderingMode: { section: "app" },
  populationColorScale: { section: "app" },
  heightmapRenderingMode: { section: "app" },
  dangerRenderingMode: { section: "app" },
  combatDeathsRenderingMode: { section: "app" }
} as const satisfies Record<keyof SettingValues, SettingEntry>;

export type OptionSettingKey = keyof typeof OPTION_SETTINGS;

/** Settings the map holds that have no field in the Options panel. */
export const WORLD_OPTION_SETTINGS = {
  winds: { section: "map", check: { kind: "numbers", length: 6, default: DEFAULT_WINDS } },
  temperatureEquator: {
    section: "map",
    lockable: true,
    check: { kind: "number", default: EARTH_TEMPERATURE_PRESET.equator }
  },
  temperatureNorthPole: {
    section: "map",
    lockable: true,
    check: { kind: "number", default: EARTH_TEMPERATURE_PRESET.northPole }
  },
  temperatureSouthPole: {
    section: "map",
    lockable: true,
    check: { kind: "number", default: EARTH_TEMPERATURE_PRESET.southPole }
  },
  axialTilt: { section: "map", lockable: true, check: { kind: "number", default: EARTH_AXIAL_TILT_DEG } },
  military: { section: "map" },
  /** Stored in the browser under `burg-groups`. */
  burgs: { section: "map" }
} as const satisfies Partial<Record<keyof WorldOptions, SettingEntry>>;

/**
 * Presentation values (§6 7., K5c): kept with the map's styles in `PresentationData`, not in the Options
 * store. A loaded map saved without one takes the host's current value (E).
 */
export const PRESENTATION_SETTINGS = {
  stylePreset: { section: "presentation" }
} as const satisfies Record<string, SettingEntry>;

/**
 * Reads a setting stored as text (a lock, a browser value, Node's `--settings`) as the type of its
 * default: `"true"`/`"false"`, a finite number, the text itself, or JSON for objects. `undefined` when
 * the text cannot be read as that type.
 */
export function parseSettingText(text: string, defaultValue: unknown): unknown {
  if (typeof defaultValue === "string") return text;
  if (typeof defaultValue === "boolean" || defaultValue === undefined) {
    return text === "true" || text === "false" ? text === "true" : undefined;
  }
  if (typeof defaultValue === "number") {
    const number = text.trim() === "" ? Number.NaN : Number(text);
    return Number.isFinite(number) ? number : undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function keysWhere(predicate: (entry: SettingEntry) => boolean): OptionSettingKey[] {
  return (Object.entries(OPTION_SETTINGS) as [OptionSettingKey, SettingEntry][])
    .filter(([, entry]) => predicate(entry))
    .map(([key]) => key);
}

export type RestoredOptionKey = {
  [K in OptionSettingKey]: (typeof OPTION_SETTINGS)[K] extends { readonly restoreOnStart: true } ? K : never;
}[OptionSettingKey];

/** Options the start-up restores from their stored values. */
export const RESTORED_OPTION_KEYS = keysWhere(entry => entry.restoreOnStart === true) as readonly RestoredOptionKey[];

export type ExportedOptionKey = {
  [K in OptionSettingKey]: (typeof OPTION_SETTINGS)[K] extends { readonly exported: true } ? K : never;
}[OptionSettingKey];

/** Options the generation options file carries, in file order. */
export const EXPORTED_OPTION_KEYS = keysWhere(entry => entry.exported === true) as readonly ExportedOptionKey[];

export function optionSetting(key: OptionSettingKey): SettingEntry {
  return OPTION_SETTINGS[key];
}

/**
 * The settings split by where their value lives (docs/plan/options-three-sections.md K5a, K7): the
 * generation request (`generation`, and the request copy of a requested map value), the app preferences
 * (`app`), and the map values with no request, which only the map holds (`mapSetting()`; before a map
 * exists, the lock's value or the default).
 */
export type GenerationRequestKey = {
  [K in OptionSettingKey]: (typeof OPTION_SETTINGS)[K] extends
    | { readonly section: "generation" }
    | { readonly request: true }
    ? K
    : never;
}[OptionSettingKey];

export type AppPreferenceKey = {
  [K in OptionSettingKey]: (typeof OPTION_SETTINGS)[K] extends { readonly section: "app" } ? K : never;
}[OptionSettingKey];

export type UnrequestedMapOptionKey = Exclude<OptionSettingKey, GenerationRequestKey | AppPreferenceKey>;

export const GENERATION_REQUEST_KEYS = keysWhere(
  entry => entry.section === "generation" || entry.request === true
) as readonly GenerationRequestKey[];

export const APP_PREFERENCE_KEYS = keysWhere(entry => entry.section === "app") as readonly AppPreferenceKey[];

const generationRequestKeys: ReadonlySet<string> = new Set(GENERATION_REQUEST_KEYS);
const appPreferenceKeys: ReadonlySet<string> = new Set(APP_PREFERENCE_KEYS);

/** Whether a setting has a value in the generation request. */
export function isGenerationRequestKey(key: string): key is GenerationRequestKey {
  return generationRequestKeys.has(key);
}

/** Whether a setting is an app preference. */
export function isAppPreferenceKey(key: string): key is AppPreferenceKey {
  return appPreferenceKeys.has(key);
}

export const UNREQUESTED_MAP_OPTION_KEYS = keysWhere(
  entry => entry.section !== "app" && entry.section !== "generation" && entry.request !== true
) as readonly UnrequestedMapOptionKey[];
