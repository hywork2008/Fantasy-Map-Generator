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
