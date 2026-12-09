/**
 * The world settings and map options an audit run sets on a loaded world, checked and recorded in
 * one place (docs/plan/war-status-review.md §12).
 *
 * - `--setting key=value` sets a world setting (src/simulation/worldSettings.ts). An unknown key
 *   stops the run, so a typo cannot silently leave the setting at the map's value.
 * - `--option key=value` sets a map option. `conflictAutonomy` takes autonomous, playerDirected or
 *   peace; any other key must already be in the loaded map's options, and the value is read as that
 *   option's type (number, true/false, text).
 * - FMG_CONFLICT_AUTONOMY overrides `conflictAutonomy` (docs/plan/calibration-peace-mode.md) through
 *   the same check.
 * `applyWorldRunOptions` returns what it applied, defaults included, for the run's header line.
 */
import type { SimulationHost } from "../../src/simulation/host";
import { WORLD_SETTING_KEYS } from "../../src/simulation/worldSettings";
import { normalizeConflictAutonomy } from "../../src/utils/conflictAutonomy";

export interface WorldRunOptions {
  settings: Record<string, string>;
  mapOptions: Record<string, string>;
}

export interface AppliedWorldRunOptions {
  /** The world settings this run set (its defaults and `--setting`), not the map's other ones. */
  settings: Record<string, string>;
  /** The map options this run set, as typed values, and the conflict policy in effect. */
  mapOptions: Record<string, unknown>;
}

const CONFLICT_AUTONOMY_VALUES = ["autonomous", "playerDirected", "peace"] as const;

function pair(text: string | undefined, flag: string): [string, string] {
  const at = text?.indexOf("=") ?? -1;
  if (!text || at <= 0 || at === text.length - 1) throw new Error(`${flag} needs key=value, got ${String(text)}`);
  return [text.slice(0, at), text.slice(at + 1)];
}

/** A world setting key, or an error naming the known ones. */
export function checkedWorldSetting(key: string): string {
  if (!(WORLD_SETTING_KEYS as readonly string[]).includes(key))
    throw new Error(`Unknown world setting ${key}; known: ${WORLD_SETTING_KEYS.join(", ")}`);
  return key;
}

/** A map option's value, typed and checked against the loaded options. */
export function checkedMapOption(options: Record<string, unknown>, key: string, value: string): unknown {
  if (key === "conflictAutonomy") {
    if (normalizeConflictAutonomy(value) !== value || !(CONFLICT_AUTONOMY_VALUES as readonly string[]).includes(value))
      throw new Error(`conflictAutonomy must be one of ${CONFLICT_AUTONOMY_VALUES.join(", ")}, got ${value}`);
    return value;
  }
  if (!Object.hasOwn(options, key)) throw new Error(`Unknown map option ${key} (not in the loaded map's options)`);
  const current = options[key];
  if (typeof current === "number") {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error(`Map option ${key} is a number, got ${value}`);
    return number;
  }
  if (typeof current === "boolean") {
    if (value !== "true" && value !== "false") throw new Error(`Map option ${key} is true or false, got ${value}`);
    return value === "true";
  }
  if (typeof current === "string") return value;
  throw new Error(`Map option ${key} holds ${Array.isArray(current) ? "a list" : typeof current}; not settable here`);
}

/** Takes every `--setting key=value` and `--option key=value` out of `argv` (which it shortens). */
export function takeWorldRunOptions(argv: string[]): WorldRunOptions {
  const run: WorldRunOptions = { settings: {}, mapOptions: {} };
  for (let at = argv.indexOf("--setting"); at >= 0; at = argv.indexOf("--setting")) {
    const [key, value] = pair(argv.splice(at, 2)[1], "--setting");
    run.settings[checkedWorldSetting(key)] = value;
  }
  for (let at = argv.indexOf("--option"); at >= 0; at = argv.indexOf("--option")) {
    const [key, value] = pair(argv.splice(at, 2)[1], "--option");
    run.mapOptions[key] = value;
  }
  return run;
}

/**
 * Sets `defaults` and then the run's settings on the loaded world, then its map options and the
 * FMG_CONFLICT_AUTONOMY override. Call after the world is loaded.
 */
export function applyWorldRunOptions(
  host: SimulationHost,
  run: WorldRunOptions,
  defaults: Record<string, string> = {}
): AppliedWorldRunOptions {
  const settings = { ...defaults, ...run.settings };
  for (const key of Object.keys(settings)) checkedWorldSetting(key);
  const simulation = host.simulation as { worldSettings?: Record<string, string> };
  simulation.worldSettings = { ...(simulation.worldSettings ?? {}), ...settings };

  const options = host.world.options as unknown as Record<string, unknown>;
  const requested = { ...run.mapOptions };
  const fromEnv = process.env.FMG_CONFLICT_AUTONOMY;
  if (fromEnv) {
    requested.conflictAutonomy = fromEnv;
    console.error(`[conflict-autonomy] ${fromEnv} (FMG_CONFLICT_AUTONOMY)`);
  }
  const mapOptions: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(requested)) mapOptions[key] = checkedMapOption(options, key, value);
  Object.assign(options, mapOptions);
  mapOptions.conflictAutonomy = normalizeConflictAutonomy(options.conflictAutonomy);
  return { settings, mapOptions };
}
