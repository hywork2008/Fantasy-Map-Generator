import { type WorldSettingKey, worldSettings } from "./worldSettings";

/**
 * Woodland share of a market's land from which its towns drink the full town ale
 * (docs/plan/low-habitability-site-bonus.md §4). Below it, town ale falls linearly to the
 * country level: treeless pastoral lands drank whey and buttermilk ("bland", "blanda") and kept
 * ale for feasts. 0 turns the reduction off. Saved with the world; the Simulation settings tab
 * edits it.
 */
export const TREELESS_TOWN_ALE_KEY = "fmg-treeless-town-ale-woodland";

/** Iceland, Orkney, Shetland and the Hebrides lay near 0%; ale-drinking Scotland near 4% woodland. */
export const DEFAULT_TREELESS_TOWN_ALE_WOODLAND = 0.05;

export const TREELESS_TOWN_ALE_WOODLAND_LIMITS = { min: 0, max: 0.3, step: 0.01 } as const;

function clampShare(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_TREELESS_TOWN_ALE_WOODLAND;
  return Math.max(TREELESS_TOWN_ALE_WOODLAND_LIMITS.min, Math.min(TREELESS_TOWN_ALE_WOODLAND_LIMITS.max, value));
}

export function getTreelessTownAleWoodland(): number {
  try {
    const stored = worldSettings.getItem(TREELESS_TOWN_ALE_KEY);
    if (stored !== null) return clampShare(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_TREELESS_TOWN_ALE_WOODLAND;
}

export function setTreelessTownAleWoodland(value: number): number {
  const share = clampShare(value);
  worldSettings.setItem(TREELESS_TOWN_ALE_KEY, String(share));
  return share;
}

/**
 * Town ale by household (docs/plan/town-purse-intra-month.md P5). The taxed households of the
 * towns drink the full town ale (`getAleTargets().urbanLitersPerAdultYear`); the rest, the poor majority
 * the lay subsidies left untaxed (Rigby, Briggs), drink `poorLiters`, about the country level, as ale
 * was a rare luxury for the poor before the Black Death (A. Lynn Martin). A share of 1 gives every
 * townsman the full town ale. Saved with the world; the Simulation settings tab edits them.
 */
export const TOWN_ALE_TAXED_SHARE_KEY = "fmg-town-ale-taxed-share";
export const TOWN_ALE_POOR_LITERS_KEY = "fmg-town-ale-poor-liters";

/** Hull's 1332 subsidy taxed about half its households; most of Warwick's went untaxed. */
export const DEFAULT_TOWN_ALE_TAXED_SHARE = 0.4;
/** England's 1300 malt makes about 70 L an adult a year across town and country (Cornell 2022). */
export const DEFAULT_TOWN_ALE_POOR_LITERS = 60;

export const TOWN_ALE_TAXED_SHARE_LIMITS = { min: 0, max: 1, step: 0.05 } as const;
export const TOWN_ALE_POOR_LITERS_LIMITS = { min: 0, max: 300, step: 5 } as const;

function readNumber(key: WorldSettingKey, fallback: number, limits: { min: number; max: number }): number {
  const clamp = (value: number) =>
    Number.isFinite(value) ? Math.max(limits.min, Math.min(limits.max, value)) : fallback;
  try {
    const stored = worldSettings.getItem(key);
    if (stored !== null) return clamp(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return fallback;
}

function writeNumber(
  key: WorldSettingKey,
  value: number,
  fallback: number,
  limits: { min: number; max: number }
): number {
  const clamped = Number.isFinite(value) ? Math.max(limits.min, Math.min(limits.max, value)) : fallback;
  worldSettings.setItem(key, String(clamped));
  return clamped;
}

export function getTownAleTaxedShare(): number {
  return readNumber(TOWN_ALE_TAXED_SHARE_KEY, DEFAULT_TOWN_ALE_TAXED_SHARE, TOWN_ALE_TAXED_SHARE_LIMITS);
}

export function setTownAleTaxedShare(value: number): number {
  return writeNumber(TOWN_ALE_TAXED_SHARE_KEY, value, DEFAULT_TOWN_ALE_TAXED_SHARE, TOWN_ALE_TAXED_SHARE_LIMITS);
}

export function getTownAlePoorLiters(): number {
  return readNumber(TOWN_ALE_POOR_LITERS_KEY, DEFAULT_TOWN_ALE_POOR_LITERS, TOWN_ALE_POOR_LITERS_LIMITS);
}

export function setTownAlePoorLiters(value: number): number {
  return writeNumber(TOWN_ALE_POOR_LITERS_KEY, value, DEFAULT_TOWN_ALE_POOR_LITERS, TOWN_ALE_POOR_LITERS_LIMITS);
}

/** A town adult's ale a year, the taxed households' and the poor's together; the poor never drink more than the full ale. */
export function getBlendedTownAleLiters(fullLiters: number): number {
  const share = getTownAleTaxedShare();
  return share * fullLiters + (1 - share) * Math.min(fullLiters, getTownAlePoorLiters());
}
