import { worldSettings } from "./worldSettings";

/**
 * Share of a famine's food shortfall a ruler of the reference form and period (a high-medieval
 * monarchy at 1, before its form, period and ruler factors) means to make good in relief
 * (docs/plan/famine-relief-and-discontent.md §4.2, §5). Saved with the world; the Simulation
 * settings tab edits it.
 */
export const FAMINE_RELIEF_BASE_COVER_KEY = "fmg-famine-relief-base-cover";

export const DEFAULT_FAMINE_RELIEF_BASE_COVER = 0.2;

export const FAMINE_RELIEF_BASE_COVER_LIMITS = { min: 0, max: 0.5, step: 0.01 } as const;

function clampCover(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_FAMINE_RELIEF_BASE_COVER;
  return Math.max(FAMINE_RELIEF_BASE_COVER_LIMITS.min, Math.min(FAMINE_RELIEF_BASE_COVER_LIMITS.max, value));
}

export function getFamineReliefBaseCover(): number {
  try {
    const stored = worldSettings.getItem(FAMINE_RELIEF_BASE_COVER_KEY);
    if (stored !== null) return clampCover(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_FAMINE_RELIEF_BASE_COVER;
}

export function setFamineReliefBaseCover(value: number): number {
  const cover = clampCover(value);
  worldSettings.setItem(FAMINE_RELIEF_BASE_COVER_KEY, String(cover));
  return cover;
}
