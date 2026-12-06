import { createStore } from "zustand/vanilla";
import { locked } from "@/state/optionLocks";
import { initialOptionValues, keepStoredOptionValue, pickOptionValues } from "./optionDefaults";
import {
  EXPORTED_OPTION_KEYS,
  type ExportedOptionKey,
  GENERATION_REQUEST_KEYS,
  type GenerationRequestKey
} from "./settingsCatalog";
import type { SettingValues } from "./settingValues";

/**
 * The request for the next map (docs/plan/options-three-sections.md §3.1, K5a): the generation values
 * and the request copy of every requested map value. Read only by generation and deliberate
 * regeneration; a loaded map never changes it. Its locked values are kept in the browser.
 */
export type GenerationRequest = Pick<SettingValues, GenerationRequestKey>;

export interface GenerationRequestState extends GenerationRequest {
  /** Changes one value of the request, keeping its lock's value current. */
  setRequest: <K extends GenerationRequestKey>(key: K, value: GenerationRequest[K]) => void;
  /** Changes several values of the request, keeping their locks' values current. */
  setRequests: (updates: Partial<GenerationRequest>) => void;
}

export const generationRequestStore = createStore<GenerationRequestState>(set => ({
  ...(pickOptionValues(initialOptionValues(), GENERATION_REQUEST_KEYS) as GenerationRequest),
  setRequest: (key, value) => {
    keepStoredOptionValue(key, value);
    set({ [key]: value } as Partial<GenerationRequest>);
  },
  setRequests: updates => {
    for (const [key, value] of Object.entries(updates)) keepStoredOptionValue(key, value);
    set(updates);
  }
}));

/**
 * Values the generators would otherwise decide, as the settings model fixes them for one generation
 * (docs/plan/options-three-sections.md §3.2, K5b): a locked value is the request's, an unlocked one is
 * `null`, which lets the generator decide it. Generators never read a lock; whether a value is fixed
 * changes how many random numbers they draw, so this is read when the step runs, as the lock was.
 * `redrawLocked` (the `?options=default` URL) leaves the map extent to the generator even when locked.
 */
export interface FixedGenerationValues {
  readonly mapSize: number | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly distanceScale: number | null;
  readonly mapName: string | null;
  /** A precreated heightmap (earth region, image) gets a volcano only when the chance was set. */
  readonly precreatedVolcanism: boolean;
}

export function fixedGenerationValues(redrawLocked: boolean): FixedGenerationValues {
  const request = generationRequestStore.getState();
  const extent = <K extends "mapSize" | "latitude" | "longitude" | "distanceScale">(key: K) =>
    !redrawLocked && locked(key) ? request[key] : null;
  return {
    mapSize: extent("mapSize"),
    latitude: extent("latitude"),
    longitude: extent("longitude"),
    distanceScale: extent("distanceScale"),
    mapName: locked("mapName") ? request.mapName : null,
    precreatedVolcanism: locked("volcanismChance")
  };
}

/**
 * Options that shape a newly generated map, as the generation options file carries them. UI chrome,
 * zoom, units display and render-mode preferences are excluded so a shared file can recreate the same
 * world without dragging along a user's theme. Derived from the settings catalog (`exported`).
 */
export const GENERATION_OPTION_KEYS = EXPORTED_OPTION_KEYS;

export type GenerationOptions = {
  [K in ExportedOptionKey]: SettingValues[K];
};

/** Snapshot of the generation options, suitable for JSON export. */
export function getGenerationOptions(
  state: GenerationOptions = generationRequestStore.getState() as GenerationOptions
): GenerationOptions {
  return Object.fromEntries(GENERATION_OPTION_KEYS.map(key => [key, state[key]])) as GenerationOptions;
}

/** Default maximum war power disparity multiplier (always 8). */
export function getDefaultMaxWarDisparityRatio(_culturesSet?: string | null): number {
  return 8;
}

/**
 * Whether maximum war power disparity check is enabled by default.
 * Disabled (false) for High Fantasy and Dark Fantasy; enabled (true) otherwise.
 */
export function getDefaultMaxWarDisparityRatioEnabled(culturesSet?: string | null): boolean {
  return culturesSet !== "highFantasy" && culturesSet !== "darkFantasy";
}
