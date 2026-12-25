import { PER_PERSON_NEEDS, type PerPersonNeed, type PerPersonNeedId } from "@/data/perPersonNeeds";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { pow } from "./deterministicMath";
import { getEconomyRegionProfile } from "./economyRegion";
import { ECONOMY_REGION_DATA, type EconomyRegionData } from "./economyRegionData";
import { MARKET_SETTING_DEFINITIONS, type ModeSetting, type NumberSetting } from "./marketSettingDefinitions";
import { worldSettings } from "./worldSettings";

export * from "./marketSettingModes";

/**
 * Market founding and dissolution (docs/plan/market-founding-viability.md §3.1–3.2). Saved with the
 * world; the economy reads it, the Simulation settings tab edits it.
 */
export const MARKET_SETTINGS_KEY = "fmg-market-settings";

/** Calendar months of the English quarter days: Lady Day (25 Mar), Midsummer, Michaelmas, Christmas. */
export const QUARTER_DAY_MONTHS: readonly number[] = [3, 6, 9, 12];

type Definitions = typeof MARKET_SETTING_DEFINITIONS;

/** The value of each setting in MARKET_SETTING_DEFINITIONS, where each is described. */
export type MarketSettings = {
  -readonly [Key in keyof Definitions]: Definitions[Key] extends ModeSetting<infer Mode> ? Mode : number;
};

type NumericMarketSetting = {
  [Key in keyof Definitions]: Definitions[Key] extends NumberSetting ? Key : never;
}[keyof Definitions];

const SETTING_KEYS = Object.keys(MARKET_SETTING_DEFINITIONS) as (keyof MarketSettings)[];

const definitionOf = (key: keyof MarketSettings): NumberSetting | ModeSetting<string> =>
  MARKET_SETTING_DEFINITIONS[key];

/** The settings object whose every value is `valueFor(key)`, in the order of the definitions. */
const buildSettings = (valueFor: (key: keyof MarketSettings) => unknown): MarketSettings =>
  Object.fromEntries(SETTING_KEYS.map(key => [key, valueFor(key)])) as MarketSettings;

export const DEFAULT_MARKET_SETTINGS: Readonly<MarketSettings> = buildSettings(key => definitionOf(key).default);

/** The market settings whose defaults are a region's own needs, by the `setting` names of PER_PERSON_NEEDS. */
function getNeedSettings(needs: EconomyRegionData["needs"]): Partial<MarketSettings> {
  const settings: Record<string, number> = {};
  for (const [id, { amount, lifetimeYears }] of Object.entries(needs)) {
    const { setting, lifetimeSetting }: PerPersonNeed = PER_PERSON_NEEDS[id as PerPersonNeedId];
    if (setting && setting in DEFAULT_MARKET_SETTINGS) settings[setting] = amount;
    if (lifetimeSetting && lifetimeYears !== undefined) settings[lifetimeSetting] = lifetimeYears;
  }
  return settings;
}

const regionDefaults = new Map<EconomyRegionProfile, Readonly<MarketSettings>>();

/**
 * The settings a map starts from and falls back to: DEFAULT_MARKET_SETTINGS with the economy region's own
 * values over them (docs/plan/economy-region-profile.md §3.3). Read this, not the constant, for a live map.
 */
export function getDefaultMarketSettings(
  region: EconomyRegionProfile = getEconomyRegionProfile()
): Readonly<MarketSettings> {
  let defaults = regionDefaults.get(region);
  if (!defaults) {
    const { marketSettings, needs } = ECONOMY_REGION_DATA[region];
    defaults = Object.freeze({ ...DEFAULT_MARKET_SETTINGS, ...getNeedSettings(needs), ...marketSettings });
    regionDefaults.set(region, defaults);
  }
  return defaults;
}

/** The range and step of each numeric setting. */
export const MARKET_SETTING_LIMITS = Object.fromEntries(
  SETTING_KEYS.flatMap(key => {
    const definition = definitionOf(key);
    return "limits" in definition ? [[key, definition.limits]] : [];
  })
) as Readonly<Record<NumericMarketSetting, NumberSetting["limits"]>>;

/** `value` as the setting may hold it: a number within its limits or one of its modes, else the region's default. */
function normalizeSetting(key: keyof MarketSettings, value: unknown): string | number {
  const definition = definitionOf(key);
  if ("limits" in definition) {
    const { min, max, step } = definition.limits;
    if (typeof value !== "number" || !Number.isFinite(value)) return getDefaultMarketSettings()[key];
    const clamped = Math.max(min, Math.min(max, value));
    return step === 1 ? Math.round(clamped) : clamped;
  }
  if (typeof value === "string") {
    if (definition.renamed && Object.hasOwn(definition.renamed, value)) return definition.renamed[value];
    if (definition.modes.includes(value)) return value;
  }
  return getDefaultMarketSettings()[key];
}

/** The stored text and the economy region the cached settings were read from, and the settings. */
let cachedSource: string | null | undefined;
let cachedRegion: EconomyRegionProfile | undefined;
let cachedSettings: Readonly<MarketSettings> | undefined;

/**
 * The world's market settings. Read again only when the stored text or the map's economy region changes: the read (JSON and
 * about 150 clamps) ran millions of times a month from the production loops and took about 70% of
 * a simulated month on map 2103 (docs/analytics/normal-weather-20261128.md §9). The result is frozen
 * because every caller shares it.
 */
export function getMarketSettings(): MarketSettings {
  let stored: string | null = null;
  try {
    stored = worldSettings.getItem(MARKET_SETTINGS_KEY);
  } catch {
    // Blocked storage: the code defaults apply.
  }
  const region = getEconomyRegionProfile();
  if (cachedSettings && stored === cachedSource && region === cachedRegion) return cachedSettings;
  cachedSettings = Object.freeze(readMarketSettings(stored));
  cachedSource = stored;
  cachedRegion = region;
  return cachedSettings;
}

function readMarketSettings(stored: string | null): MarketSettings {
  let parsed: Partial<MarketSettings> & { townFlourShare?: number } = {};
  try {
    if (stored) parsed = JSON.parse(stored) as typeof parsed;
  } catch {
    // A damaged value: the code defaults apply.
  }
  // Stored settings from before grain-milling-methods.md P2 kept the town's bread as `townFlourShare`.
  const townBreadDietShare = parsed.townBreadDietShare ?? parsed.townFlourShare;
  return buildSettings(key => normalizeSetting(key, key === "townBreadDietShare" ? townBreadDietShare : parsed[key]));
}

export function setMarketSettings(patch: Partial<MarketSettings>): MarketSettings {
  const next = { ...getMarketSettings(), ...patch };
  const settings = buildSettings(key => normalizeSetting(key, next[key]));
  worldSettings.setItem(MARKET_SETTINGS_KEY, JSON.stringify(settings));
  return settings;
}

/** Distance between market centres at map generation: it scales with map size over the burg count. */
export function getMarketGenerationSpacing(graphWidth: number, graphHeight: number, burgSlots: number): number {
  return ((graphWidth + graphHeight) * 2) / pow(Math.max(1, burgSlots), 0.6);
}

/** Whether a market repays the farms' grain credit in this calendar month. */
export function isGrainRepaymentMonth(calendarMonth: number): boolean {
  return getMarketSettings().grainRepayment === "monthly" || QUARTER_DAY_MONTHS.includes(calendarMonth);
}
