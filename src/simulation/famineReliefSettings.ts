import { worldSettings } from "./worldSettings";

/**
 * Share of a famine's food shortfall a ruler of the reference form and period (form size 1, high
 * medieval, average compassion) means to make good in relief (docs/plan/famine-relief-and-discontent.md
 * §4.2, §5). It also scales the towns' relief grievance (`e_ref`, §4.6), so moving it changes how
 * much is given and expected, not how angry a given shortfall of relief makes the towns.
 * 0.03 after the P2 measurement (decision 15): historical relief made good a small share of a
 * famine's want. Saved with the world; the Simulation settings tab edits it.
 */
export const FAMINE_RELIEF_BASE_COVER_KEY = "fmg-famine-relief-base-cover";

export const DEFAULT_FAMINE_RELIEF_BASE_COVER = 0.03;

export const FAMINE_RELIEF_BASE_COVER_LIMITS = { min: 0, max: 0.2, step: 0.005 } as const;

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

/**
 * Whether people leaving a town or its countryside may settle in another State's towns
 * (docs/plan/famine-relief-and-discontent.md §4.7, §5). Off keeps every move inside the origin
 * State, as a world of closed borders. Saved with the world; the Simulation settings tab edits it.
 */
export const CROSS_BORDER_MIGRATION_KEY = "fmg-cross-border-migration";

export const DEFAULT_CROSS_BORDER_MIGRATION = true;

export function isCrossBorderMigrationEnabled(): boolean {
  try {
    const stored = worldSettings.getItem(CROSS_BORDER_MIGRATION_KEY);
    if (stored === "on") return true;
    if (stored === "off") return false;
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_CROSS_BORDER_MIGRATION;
}

export function setCrossBorderMigrationEnabled(enabled: boolean): boolean {
  worldSettings.setItem(CROSS_BORDER_MIGRATION_KEY, enabled ? "on" : "off");
  return enabled;
}

/**
 * Whether a town whose discontent stays high petitions its ruler and then rises in revolt,
 * withholding its taxes (docs/plan/famine-relief-and-discontent.md §4.8, §5). On by default since
 * the P5 measurement (decision 18): only famine relief short of what is expected and long wars on
 * the front raise them. Off, towns keep no unrest stage. Saved with the world; the Simulation
 * settings tab edits it.
 */
export const BURG_UPRISINGS_KEY = "fmg-burg-uprisings";

export const DEFAULT_BURG_UPRISINGS = true;

export function isBurgUprisingsEnabled(): boolean {
  try {
    const stored = worldSettings.getItem(BURG_UPRISINGS_KEY);
    if (stored === "on") return true;
    if (stored === "off") return false;
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_BURG_UPRISINGS;
}

export function setBurgUprisingsEnabled(enabled: boolean): boolean {
  worldSettings.setItem(BURG_UPRISINGS_KEY, enabled ? "on" : "off");
  return enabled;
}

/**
 * Whether a town in uprising for 12 months leaves its State, going autonomous or defecting to a
 * hostile neighbour with food to spare (docs/plan/burg-defection.md §4, §5). Works only while
 * `fmg-burg-uprisings` is on. Off by default, a setting the player chooses: it redraws borders and
 * starts wars, and famine uprisings rarely ended in secession (famine-relief-and-discontent.md
 * decision 23).
 * Saved with the world; the Simulation settings tab edits it.
 */
export const BURG_DEFECTION_KEY = "fmg-burg-defection";

export const DEFAULT_BURG_DEFECTION = false;

export function isBurgDefectionEnabled(): boolean {
  try {
    const stored = worldSettings.getItem(BURG_DEFECTION_KEY);
    if (stored === "on") return true;
    if (stored === "off") return false;
  } catch {
    // Blocked storage: the code default applies.
  }
  return DEFAULT_BURG_DEFECTION;
}

export function setBurgDefectionEnabled(enabled: boolean): boolean {
  worldSettings.setItem(BURG_DEFECTION_KEY, enabled ? "on" : "off");
  return enabled;
}
