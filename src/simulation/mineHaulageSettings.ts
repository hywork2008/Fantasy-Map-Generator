import { worldSettings } from "./worldSettings";

/**
 * "on": a mine digs its full staffed share whatever its roads and rivers, and pays the carting of its
 * output to its town out of the pithead price, judging its prices net of that carting; the carters are
 * the town's households (docs/plan/iron-supply.md §21, option I2). "off": the site's accessibility cuts
 * its output instead, as before.
 */
export const MINE_HAULAGE_FREIGHT_KEY = "fmg-mine-haulage-freight";

export const DEFAULT_MINE_HAULAGE_FREIGHT = true;

export function isMineHaulageFreightEnabled(): boolean {
  try {
    const stored = worldSettings.getItem(MINE_HAULAGE_FREIGHT_KEY);
    if (stored === "on") return true;
    if (stored === "off") return false;
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_MINE_HAULAGE_FREIGHT;
}

export function setMineHaulageFreightEnabled(enabled: boolean): boolean {
  worldSettings.setItem(MINE_HAULAGE_FREIGHT_KEY, enabled ? "on" : "off");
  return enabled;
}
