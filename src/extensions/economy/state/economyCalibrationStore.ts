import { worldSettings } from "@/simulation/worldSettings";

/**
 * Economy calibration flag (docs/plan/craft-demand-calibration.md §4.2).
 * Default on as of PR 4 (unit-consistent craft/guild/academy labor is now the standard path;
 * "off" restores pre-PR-3 behavior for comparison/debugging). PR 1 diagnostics ignore this flag.
 *
 * A world setting since docs/plan/options-three-sections.md K3 (§6 3.): it changes simulation results,
 * so it is saved with the map. The browser's value is the default for a new map.
 */
export const APPLY_CALIBRATION_SETTING = "fmg-economy-apply-calibration";

export interface EconomyCalibrationState {
  readonly applyCalibration: boolean;
}

export function getEconomyCalibrationState(): EconomyCalibrationState {
  return { applyCalibration: worldSettings.getItem(APPLY_CALIBRATION_SETTING) !== "off" };
}

/** Sets the live map's value and the browser's default for new maps. */
export function setEconomyCalibrationState(state: EconomyCalibrationState): void {
  worldSettings.setItem(APPLY_CALIBRATION_SETTING, state.applyCalibration ? "on" : "off");
}
