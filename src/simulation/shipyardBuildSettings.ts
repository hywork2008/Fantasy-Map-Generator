import { worldSettings } from "./worldSettings";

/**
 * Construction work one shipyard does in a year, in build points (docs/plan/shipyard-build-speed.md §4, §7).
 * At 30 a sloop (10 points) takes four months, a caravel (25) ten months and a galleon (60) two
 * years: contract sloops of the Royal Navy took 4-7 months from keel to launch, the Bremen cog
 * about a year, the Mary Rose about 18 months and the Spanish galleons about two years. Saved with
 * the world; the Simulation settings tab edits it.
 */
export const SHIPYARD_BUILD_POINTS_KEY = "fmg-shipyard-build-points-per-year";

export const DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR = 30;

export const SHIPYARD_BUILD_POINTS_LIMITS = { min: 5, max: 60, step: 1 } as const;

function clampPoints(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR;
  return Math.max(SHIPYARD_BUILD_POINTS_LIMITS.min, Math.min(SHIPYARD_BUILD_POINTS_LIMITS.max, value));
}

export function getShipyardBuildPointsPerYear(): number {
  try {
    const stored = worldSettings.getItem(SHIPYARD_BUILD_POINTS_KEY);
    if (stored !== null) return clampPoints(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR;
}

export function setShipyardBuildPointsPerYear(value: number): number {
  const points = clampPoints(value);
  worldSettings.setItem(SHIPYARD_BUILD_POINTS_KEY, String(points));
  return points;
}

/**
 * "on": a merchant keel (a market's order, a yard's own hull, a surplus ship) is laid only when one
 * more hull's freight at its home port, the mean over the last 12 months times the payback years,
 * covers its materials; town cargo waiting for a hull orders one too (docs/plan/shipbuilding-viability.md
 * §9.7, Phase V4). "off": keels are laid without weighing their earnings, as before.
 */
export const SHIPYARD_VIABILITY_CHECK_KEY = "fmg-shipyard-viability-check";

export const DEFAULT_SHIPYARD_VIABILITY_CHECK = true;

export function isShipyardViabilityCheckEnabled(): boolean {
  try {
    const stored = worldSettings.getItem(SHIPYARD_VIABILITY_CHECK_KEY);
    if (stored === "on") return true;
    if (stored === "off") return false;
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_SHIPYARD_VIABILITY_CHECK;
}

export function setShipyardViabilityCheckEnabled(enabled: boolean): boolean {
  worldSettings.setItem(SHIPYARD_VIABILITY_CHECK_KEY, enabled ? "on" : "off");
  return enabled;
}

/**
 * Years a new merchant hull has to earn its materials back in, counted from launch
 * (docs/plan/shipbuilding-viability.md §7.3). Hulls are not lost for good and do not age, so this is
 * not their life.
 */
export const SHIPYARD_PAYBACK_YEARS_KEY = "fmg-shipyard-payback-years";

export const DEFAULT_SHIPYARD_PAYBACK_YEARS = 5;

export const SHIPYARD_PAYBACK_YEARS_LIMITS = { min: 1, max: 30, step: 1 } as const;

function clampYears(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SHIPYARD_PAYBACK_YEARS;
  return Math.max(SHIPYARD_PAYBACK_YEARS_LIMITS.min, Math.min(SHIPYARD_PAYBACK_YEARS_LIMITS.max, value));
}

export function getShipyardPaybackYears(): number {
  try {
    const stored = worldSettings.getItem(SHIPYARD_PAYBACK_YEARS_KEY);
    if (stored !== null) return clampYears(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_SHIPYARD_PAYBACK_YEARS;
}

export function setShipyardPaybackYears(value: number): number {
  const years = clampYears(value);
  worldSettings.setItem(SHIPYARD_PAYBACK_YEARS_KEY, String(years));
  return years;
}
