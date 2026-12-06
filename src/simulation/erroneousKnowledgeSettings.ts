import { worldSettings } from "./worldSettings";

/**
 * Erroneous knowledge (docs/plan/technology-tree-and-erroneous-knowledge.md §8.4). Saved with the
 * world; the Simulation settings tab edits both values.
 *
 * "on": humoral theory, therapeutic bloodletting, mercurial therapy and the knowledge that
 * superseded them join the technology graph; bloodletting harms the sick, the great pox appears
 * (State.contactMobility) and mercury poisons those it treats. New worlds start "on"
 * (NEW_WORLD_SETTING_DEFAULTS); a world saved before the key existed stays off, so it runs as before.
 */
export const ERRONEOUS_KNOWLEDGE_SETTING = "fmg-technology-erroneous-knowledge";

/** Share of practitioners giving a superseded practice up each year (0.05 ≈ gone in 20 years). */
export const ERRONEOUS_ABANDONMENT_RATE_SETTING = "fmg-technology-erroneous-abandonment-rate";

export const DEFAULT_ERRONEOUS_ABANDONMENT_RATE = 0.05;
export const ERRONEOUS_ABANDONMENT_RATE_LIMITS = { min: 0.01, max: 1, step: 0.01 } as const;

export function isErroneousKnowledgeEnabled(): boolean {
  try {
    return worldSettings.getItem(ERRONEOUS_KNOWLEDGE_SETTING) === "on";
  } catch {
    return false;
  }
}

export function setErroneousKnowledgeEnabled(enabled: boolean): boolean {
  worldSettings.setItem(ERRONEOUS_KNOWLEDGE_SETTING, enabled ? "on" : "off");
  return enabled;
}

function clampRate(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_ERRONEOUS_ABANDONMENT_RATE;
  return Math.max(ERRONEOUS_ABANDONMENT_RATE_LIMITS.min, Math.min(ERRONEOUS_ABANDONMENT_RATE_LIMITS.max, value));
}

export function getErroneousAbandonmentRate(): number {
  try {
    const stored = worldSettings.getItem(ERRONEOUS_ABANDONMENT_RATE_SETTING);
    if (stored !== null) return clampRate(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_ERRONEOUS_ABANDONMENT_RATE;
}

export function setErroneousAbandonmentRate(value: number): number {
  const rate = clampRate(value);
  worldSettings.setItem(ERRONEOUS_ABANDONMENT_RATE_SETTING, String(rate));
  return rate;
}
