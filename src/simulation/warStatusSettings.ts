import { worldSettings } from "./worldSettings";

/**
 * Months a committed war goal (tension 100) may wait for its troops with neither a siege nor a
 * battle before the ruler gives it up (docs/plan/war-status-review.md §5.2, §7). A goal that never
 * comes to blows otherwise keeps both States at war for years. Saved with the world; the
 * Simulation settings tab edits it.
 */
export const WAR_GOAL_PATIENCE_KEY = "fmg-war-goal-patience";

export const DEFAULT_WAR_GOAL_PATIENCE = 12;

export const WAR_GOAL_PATIENCE_LIMITS = { min: 1, max: 60, step: 1 } as const;

function clampPatience(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_WAR_GOAL_PATIENCE;
  return Math.round(Math.max(WAR_GOAL_PATIENCE_LIMITS.min, Math.min(WAR_GOAL_PATIENCE_LIMITS.max, value)));
}

export function getWarGoalPatience(): number {
  try {
    const stored = worldSettings.getItem(WAR_GOAL_PATIENCE_KEY);
    if (stored !== null) return clampPatience(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_WAR_GOAL_PATIENCE;
}

export function setWarGoalPatience(value: number): number {
  const months = clampPatience(value);
  worldSettings.setItem(WAR_GOAL_PATIENCE_KEY, String(months));
  return months;
}

/**
 * Cap on a rear town's war intensity, as a share of the front-line cap, for a State at war
 * (docs/plan/war-status-review.md §5.3, §7). Front-line towns (an enemy army near) reach the full
 * cap; 1 gives every town of the State the full cap as before. Saved with the world; the
 * Simulation settings tab edits it.
 */
export const WAR_REAR_BURDEN_KEY = "fmg-war-rear-burden";

export const DEFAULT_WAR_REAR_BURDEN = 0.3;

export const WAR_REAR_BURDEN_LIMITS = { min: 0, max: 1, step: 0.05 } as const;

function clampBurden(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_WAR_REAR_BURDEN;
  return Math.max(WAR_REAR_BURDEN_LIMITS.min, Math.min(WAR_REAR_BURDEN_LIMITS.max, value));
}

export function getWarRearBurden(): number {
  try {
    const stored = worldSettings.getItem(WAR_REAR_BURDEN_KEY);
    if (stored !== null) return clampBurden(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_WAR_REAR_BURDEN;
}

export function setWarRearBurden(value: number): number {
  const burden = clampBurden(value);
  worldSettings.setItem(WAR_REAR_BURDEN_KEY, String(burden));
  return burden;
}
