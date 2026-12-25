import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { repairMissingEmblemCharges } from "@/generators/emblem/repairCharges";
import { presentationData } from "@/runtime/presentationData";
import {
  decodeWorldArchive,
  type RawArchive,
  type ValidatedWorld,
  worldMigrationPipeline
} from "@/runtime/worldArchive";
import { initialOptionValues } from "@/state/optionDefaults";
import {
  OPTION_SETTINGS,
  type OptionSettingKey,
  type SettingCheck,
  type SettingEntry,
  WORLD_OPTION_SETTINGS
} from "@/state/settingsCatalog";
import { WARN } from "@/utils/debug";
import { getEconomyRegionProfile } from "./economyRegion";
import { materializeMapOptions } from "./mapOptions";
import { materializeWorldSettings } from "./worldSettings";

/**
 * The settings half of loading a map (docs/plan/options-three-sections.md §3.3, K2). A load runs, in
 * order: decode and the archive's version sections (host-independent shape changes), the settings
 * intake (E), the settings check, then the document's shape check and `world.replace`. The browser
 * (`io/load.ts`) and the headless host (`host.ts`) both go through `decodeLoadedWorldArchive`, so the
 * same `.fmg` reaches `world.replace` with the same settings wherever the host's values agree.
 */

interface LoadedSettingsDocument {
  readonly world: Pick<WorldContext, "options">;
  readonly simulation: Pick<SimulationContext, "worldSettings">;
  readonly presentation?: { stylePreset?: unknown };
}

/**
 * E: gives a map the settings it was saved without, from the host's current values, once
 * (§6 4.). World settings are taken whole when the map has none (§2.3 9.), and the requested map values
 * key by key. In Node the host's values are the code defaults or `--settings`. A loaded map's own values
 * are never replaced here; locks, requests and preferences are not touched.
 */
export function materializeLoadedSettings(document: LoadedSettingsDocument): void {
  materializeWorldSettings(document.simulation, getEconomyRegionProfile(document.world));
  if (isRecord(document.world.options)) materializeMapOptions(document.world.options);
  // The style preset (§6 7., K5c): the host's is the current map's, which the Style tab keeps.
  if (document.presentation && document.presentation.stylePreset === undefined)
    document.presentation.stylePreset = presentationData.stylePreset;
}

export interface SettingRepair {
  readonly key: string;
  readonly value: unknown;
  readonly replacement: unknown;
}

/**
 * The boundary check (§3.4): replaces a map value of the wrong type, out of range or not a known choice
 * with the default, and keeps the map. Only values the catalog lists are checked: an absent value stays
 * absent (filling is E's job), and keys the catalog does not know (generator records such as
 * `loadRepairs`) are left alone. Returns what it replaced.
 */
export function checkLoadedSettings(document: {
  readonly world: object;
  readonly simulation: Pick<SimulationContext, "worldSettings">;
}): SettingRepair[] {
  const repairs: SettingRepair[] = [];
  const presentation = (document as { presentation?: { stylePreset?: unknown } }).presentation;
  if (presentation && presentation.stylePreset !== undefined && typeof presentation.stylePreset !== "string") {
    repairs.push({ key: "presentation.stylePreset", value: presentation.stylePreset, replacement: "default" });
    presentation.stylePreset = "default";
  }
  const world = document.world as Record<string, unknown>;
  const options = isRecord(world.options) ? world.options : undefined;
  const initial = initialOptionValues() as unknown as Record<string, unknown>;
  const check = (holder: Record<string, unknown> | undefined, key: string, entry: SettingEntry, path: string) => {
    if (!holder || !entry.check || holder[key] === undefined) return;
    const value = holder[key];
    const result = checkSettingValue(entry.check, value, () => initial[key]);
    if (result === KEEP) return;
    holder[key] = result;
    repairs.push({ key: path, value, replacement: result });
  };
  for (const [key, entry] of Object.entries(OPTION_SETTINGS) as [OptionSettingKey, SettingEntry][]) {
    if (entry.place === "world") check(world, key, entry, key);
    else check(options, key, entry, `options.${key}`);
  }
  for (const [key, entry] of Object.entries(WORLD_OPTION_SETTINGS) as [string, SettingEntry][])
    check(options, key, entry, `options.${key}`);

  const simulation = document.simulation as { worldSettings?: unknown };
  if (simulation.worldSettings !== undefined) {
    if (!isRecord(simulation.worldSettings)) {
      repairs.push({ key: "worldSettings", value: simulation.worldSettings, replacement: {} });
      simulation.worldSettings = {};
    } else {
      // A world setting is a stored string; anything else means the code default, which is the absent key.
      for (const [key, value] of Object.entries(simulation.worldSettings)) {
        if (typeof value === "string") continue;
        delete simulation.worldSettings[key];
        repairs.push({ key: `worldSettings.${key}`, value, replacement: undefined });
      }
    }
  }
  return repairs;
}

/**
 * Decodes a `.fmg` and brings its settings in (§3.3 1.–4.): the archive's version sections, E, the
 * settings check, the emblem repair, then the document's shape check. The result is ready for `world.replace`.
 */
export async function decodeLoadedWorldArchive(archive: RawArchive): Promise<ValidatedWorld> {
  const migrated = await decodeWorldArchive(archive);
  prepareLoadedSettings(migrated.document);
  repairMissingEmblemCharges(migrated.document.world.pack);
  return worldMigrationPipeline.validate(migrated);
}

/** E and the settings check, for a document staged by any load path (`.fmg` or `.map`). */
export function prepareLoadedSettings(document: LoadedSettingsDocument): void {
  materializeLoadedSettings(document);
  const repairs = checkLoadedSettings(document);
  if (repairs.length) WARN && console.warn("[Settings] Replaced invalid map settings with defaults", repairs);
}

const KEEP: unique symbol = Symbol("keep");

/** `KEEP` when the value passes, otherwise its replacement. */
function checkSettingValue(check: SettingCheck, value: unknown, fallback: () => unknown): unknown {
  const defaultValue = () =>
    structuredClone("default" in check && check.default !== undefined ? check.default : fallback());
  switch (check.kind) {
    case "boolean":
      return typeof value === "boolean" ? KEEP : defaultValue();
    case "string":
      return typeof value === "string" ? KEEP : defaultValue();
    case "choice":
      return typeof value === "string" && check.values.includes(value) ? KEEP : defaultValue();
    case "numbers":
      return Array.isArray(value) &&
        value.length === check.length &&
        value.every(item => typeof item === "number" && Number.isFinite(item))
        ? KEEP
        : defaultValue();
    case "number": {
      // A number saved as text (an old positional `.map`) keeps its value.
      const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
      const valid =
        typeof number === "number" &&
        Number.isFinite(number) &&
        (check.min === undefined || number >= check.min) &&
        (!check.positive || number > 0);
      if (!valid) return defaultValue();
      return number === value ? KEEP : number;
    }
    case "normalize": {
      const normalized = check.normalize(value);
      return Object.is(normalized, value) ? KEEP : normalized;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
