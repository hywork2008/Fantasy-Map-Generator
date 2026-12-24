import { worldSettings } from "./worldSettings";

/**
 * Knowledge that comes from abroad while the simulation runs (docs/plan/technology-path-japan.md §4.4), on maps whose
 * region has its own course of technology. Saved with the world; the Simulation settings tab edits both values.
 */
export const TECHNOLOGY_ARRIVALS_SETTING = "fmg-technology-arrivals";
/** Years new knowledge takes from a State to its neighbour. */
export const TECHNOLOGY_ARRIVAL_YEARS_SETTING = "fmg-technology-arrival-years-per-border";

/** Guns came to Tanegashima in 1543 and were made at Kunitomo, some four provinces on, by 1553-55. */
export const DEFAULT_TECHNOLOGY_ARRIVAL_YEARS = 3;
export const TECHNOLOGY_ARRIVAL_YEARS_LIMITS = { min: 0, max: 20, step: 1 } as const;

/** On unless switched off: a map without the key has it too. */
export function areTechnologyArrivalsEnabled(): boolean {
  try {
    return worldSettings.getItem(TECHNOLOGY_ARRIVALS_SETTING) !== "off";
  } catch {
    return true;
  }
}

export function setTechnologyArrivalsEnabled(enabled: boolean): boolean {
  worldSettings.setItem(TECHNOLOGY_ARRIVALS_SETTING, enabled ? "on" : "off");
  return enabled;
}

function clampYears(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_TECHNOLOGY_ARRIVAL_YEARS;
  const { min, max } = TECHNOLOGY_ARRIVAL_YEARS_LIMITS;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function getTechnologyArrivalYears(): number {
  try {
    const stored = worldSettings.getItem(TECHNOLOGY_ARRIVAL_YEARS_SETTING);
    if (stored !== null) return clampYears(Number(stored));
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_TECHNOLOGY_ARRIVAL_YEARS;
}

export function setTechnologyArrivalYears(value: number): number {
  const years = clampYears(value);
  worldSettings.setItem(TECHNOLOGY_ARRIVAL_YEARS_SETTING, String(years));
  return years;
}
