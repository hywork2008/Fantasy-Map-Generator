import { type WorldSettingKey, worldSettings } from "./worldSettings";

/**
 * The towns' employment (docs/plan/town-employment-and-poor.md). Saved with the world; the
 * Simulation settings tab edits them.
 */

/**
 * Workers in trade, carrying, day labour, service and the church for each craftsman at work. No
 * author states the ratio; the 1379-81 English urban poll taxes (Clark 2010, table 6) give about
 * 1 to 1.5 of them for each craftsman (town-employment-and-poor.md §4).
 */
export const CRAFT_SERVICE_RATIO_KEY = "fmg-craft-service-ratio";
export const DEFAULT_CRAFT_SERVICE_RATIO = 1.25;
export const CRAFT_SERVICE_RATIO_LIMITS = { min: 0, max: 3, step: 0.05 } as const;

/**
 * The years the economy's sources describe, apart from the map's Historical period, which sets
 * technology: the economic sources are mostly of about 1300 even on an Age of Exploration map.
 */
export const ECONOMY_SOURCE_ERA_KEY = "fmg-economy-source-era";
export const ECONOMY_SOURCE_ERAS = ["c1300", "c1400"] as const;
export type EconomySourceEra = (typeof ECONOMY_SOURCE_ERAS)[number];
export const DEFAULT_ECONOMY_SOURCE_ERA: EconomySourceEra = "c1300";

export interface EconomySourceTargets {
  /** Share of town households too poor to pay tax, low and high (town-employment-and-poor.md §4). */
  readonly poorHouseholdShare: readonly [number, number];
  /** Days a town day labourer found work in a year (Humphries and Weisdorf 2019). */
  readonly labourerWorkDaysPerYear: number;
  /** Servants among town people aged 14 and over (Goldberg 1990: 10-28%, median about 20%). */
  readonly servantShareOfAdults: number;
}

export const ECONOMY_SOURCE_TARGETS: Readonly<Record<EconomySourceEra, EconomySourceTargets>> = {
  /** Before the Black Death: Florence 1355, Paris 1297, England's poverty line 1290; about 4 days a week. */
  c1300: { poorHouseholdShare: [0.25, 0.45], labourerWorkDaysPerYear: 200, servantShareOfAdults: 0.2 },
  /** After it: Florence 1378, Ypres 1431, Brabant's towns, England 1381; 2-3 days a week (105-150 days). */
  c1400: { poorHouseholdShare: [0.1, 0.3], labourerWorkDaysPerYear: 130, servantShareOfAdults: 0.2 }
};

function readNumber(key: WorldSettingKey, fallback: number, limits: { min: number; max: number }): number {
  try {
    const stored = worldSettings.getItem(key);
    if (stored !== null) {
      const value = Number(stored);
      if (Number.isFinite(value)) return Math.max(limits.min, Math.min(limits.max, value));
    }
  } catch {
    // Blocked storage: the code default applies.
  }
  return fallback;
}

export function getCraftServiceRatio(): number {
  return readNumber(CRAFT_SERVICE_RATIO_KEY, DEFAULT_CRAFT_SERVICE_RATIO, CRAFT_SERVICE_RATIO_LIMITS);
}

export function setCraftServiceRatio(value: number): number {
  const ratio = Number.isFinite(value)
    ? Math.max(CRAFT_SERVICE_RATIO_LIMITS.min, Math.min(CRAFT_SERVICE_RATIO_LIMITS.max, value))
    : DEFAULT_CRAFT_SERVICE_RATIO;
  worldSettings.setItem(CRAFT_SERVICE_RATIO_KEY, String(ratio));
  return ratio;
}

export function isEconomySourceEra(value: unknown): value is EconomySourceEra {
  return typeof value === "string" && (ECONOMY_SOURCE_ERAS as readonly string[]).includes(value);
}

export function getEconomySourceEra(): EconomySourceEra {
  try {
    const stored = worldSettings.getItem(ECONOMY_SOURCE_ERA_KEY);
    if (isEconomySourceEra(stored)) return stored;
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_ECONOMY_SOURCE_ERA;
}

export function setEconomySourceEra(value: EconomySourceEra): EconomySourceEra {
  const era = isEconomySourceEra(value) ? value : DEFAULT_ECONOMY_SOURCE_ERA;
  worldSettings.setItem(ECONOMY_SOURCE_ERA_KEY, era);
  return era;
}

export function getEconomySourceTargets(): EconomySourceTargets {
  return ECONOMY_SOURCE_TARGETS[getEconomySourceEra()];
}
