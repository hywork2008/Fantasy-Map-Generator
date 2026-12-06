import { worldContext } from "@/context/worldContext";
import { generationRequestStore } from "@/state/generationRequestStore";
import { initialOptionValues } from "@/state/optionDefaults";
import { readStoredOption } from "@/state/optionLocks";
import { parseSettingText } from "@/state/settingsCatalog";
import type { SettingValues } from "@/state/settingValues";
import type { WorldOptions } from "@/types/WorldState";

/**
 * Map values the generation request carries under the same name (docs/plan/options-sections.md O1,
 * options-three-sections.md K3, K4). The world copy is the one that counts after generation; the request
 * copy is only the default for the next map.
 */
export const REQUESTED_MAP_OPTION_KEYS = [
  "culturesSet",
  "fireSpiritsEnabled",
  "gremlinsEnabled",
  "maxWarDisparityRatio",
  "maxWarDisparityRatioEnabled",
  "romanceDiversityUpbringing",
  "romanceDiversityCommitment",
  "romanceDiversitySkills",
  "romanceDiversityUniqueOffset",
  "warFrequency",
  "threatCalculation",
  "dangerEnabled",
  "enclosureCalculationMode",
  "emblemShape",
  "prec"
] as const satisfies readonly (keyof WorldOptions & keyof SettingValues)[];

export type RequestedMapOptionKey = (typeof REQUESTED_MAP_OPTION_KEYS)[number];

/**
 * Map values with no request (options-three-sections.md §3.1, K3, K4): a new map takes the lock's value, or
 * the default when there is none, never the previous map's. The fields that change them edit the map.
 */
export const STORED_MAP_OPTION_KEYS = [
  "heightExponent",
  "distanceUnit",
  "simDemographics",
  "simManpower",
  "simMilitaryRecovery",
  "demographicBirthRate",
  "demographicChildMortalityRate",
  "ruralUrbanMigration",
  "femaleLevyEnabled",
  "recruitQualityEnabled",
  "militaryHierarchy",
  "technologyDevelopmentSpeed",
  "technologyRequirementEase",
  "heightUnit",
  "areaUnit",
  "weightUnit",
  "temperatureScale",
  "goldToSilverRate",
  "silverToCopperRate"
] as const satisfies readonly (keyof WorldOptions & keyof SettingValues)[];

export type StoredMapOptionKey = (typeof STORED_MAP_OPTION_KEYS)[number];

const storedMapOptionKeys: ReadonlySet<string> = new Set(STORED_MAP_OPTION_KEYS);

/** Whether a setting is a map value with no request. */
export function isStoredMapOptionKey(key: string): key is StoredMapOptionKey {
  return storedMapOptionKeys.has(key);
}

export type MapSettingKey = RequestedMapOptionKey | StoredMapOptionKey;

type RequestedMapOptions = Pick<SettingValues, RequestedMapOptionKey>;

/** Writes the requested values into a world being generated. */
export function writeRequestedMapOptions(
  options: Partial<Pick<WorldOptions, RequestedMapOptionKey>>,
  request: RequestedMapOptions = generationRequestStore.getState()
): void {
  for (const key of REQUESTED_MAP_OPTION_KEYS) (options as Record<string, unknown>)[key] = request[key];
}

let codeDefaults: SettingValues | null = null;

/** The code default of a map value with no request. */
function storedMapOptionDefault<K extends StoredMapOptionKey>(key: K): SettingValues[K] {
  codeDefaults ??= initialOptionValues();
  return codeDefaults[key];
}

/**
 * The value a new map takes for a map value with no request: the lock's (in Node, `--settings`), or the
 * default when there is none or it cannot be read.
 */
export function storedMapOptionValue<K extends StoredMapOptionKey>(key: K): SettingValues[K] {
  const fallback = storedMapOptionDefault(key);
  const text = readStoredOption(key);
  if (text === null) return fallback;
  const value = parseSettingText(text, fallback);
  return (value === undefined || typeof value !== typeof fallback ? fallback : value) as SettingValues[K];
}

/** Writes the map values with no request into a world being generated. */
export function writeStoredMapOptions(options: Partial<Pick<WorldOptions, StoredMapOptionKey>>): void {
  for (const key of STORED_MAP_OPTION_KEYS) (options as Record<string, unknown>)[key] = storedMapOptionValue(key);
}

/**
 * Gives a map saved before these values were written the host's values once, so it runs as it did when
 * the simulation read the browser directly (docs/plan/options-sections.md §7 2., options-three-sections.md
 * §3.3 2.): the request for requested values, the lock or the default for the others. In Node these are
 * the code defaults or `--settings`. Returns the keys it filled.
 */
export function materializeMapOptions(
  options: Partial<Pick<WorldOptions, MapSettingKey>>,
  request: RequestedMapOptions = generationRequestStore.getState()
): MapSettingKey[] {
  const filled: MapSettingKey[] = [];
  for (const key of REQUESTED_MAP_OPTION_KEYS) {
    if (options[key] !== undefined) continue;
    (options as Record<string, unknown>)[key] = request[key];
    filled.push(key);
  }
  for (const key of STORED_MAP_OPTION_KEYS) {
    if (options[key] !== undefined) continue;
    (options as Record<string, unknown>)[key] = storedMapOptionValue(key);
    filled.push(key);
  }
  return filled;
}

/**
 * Reads a map value for anything that runs after generation (docs/plan/options-sections.md O2,
 * options-three-sections.md §3.1). While no world carries the value (before the first generation writes
 * it, or a test world without it), the value the next map would take stands in: the request for a
 * requested value, the lock's or the default for the others (K7). Generation and loading always write the
 * map copy.
 */
export function mapSetting<K extends MapSettingKey>(
  key: K,
  world: { readonly options?: Partial<Pick<WorldOptions, MapSettingKey>> } = worldContext
): SettingValues[K] {
  const value = world.options?.[key];
  if (value !== undefined && value !== null) return value as SettingValues[K];
  return (
    isStoredMapOptionKey(key)
      ? storedMapOptionValue(key)
      : generationRequestStore.getState()[key as RequestedMapOptionKey]
  ) as SettingValues[K];
}

/**
 * The current map's name (docs/plan/options-sections.md §7 1.). Generation, the Options field and
 * loading write it to the map; the request stands in only before a map exists or for an archive
 * saved without one.
 */
export function mapName(world: { readonly options?: { mapName?: string } } = worldContext): string {
  return world.options?.mapName || generationRequestStore.getState().mapName || "";
}
