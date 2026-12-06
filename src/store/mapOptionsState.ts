import { useSyncExternalStore } from "react";
import { type WorldContext, worldContext } from "@/context/worldContext";
import { type MapOptionsPatch, patchMapOptions, worldRuntime } from "@/runtime/worldRuntime";
import { type MapSettingKey, mapSetting } from "@/simulation/mapOptions";
import type { SettingValues } from "@/state/settingValues";

/**
 * Fields that show and edit the current map's values (docs/plan/options-sections.md O3), as opposed
 * to the next generation's request in `useGenerationRequest`.
 */

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Loading, generating and every other options commit replace or change the values.
  const stopRuntime = worldRuntime.subscribe(commit => {
    if (commit.changes.fullReplace || commit.changes.changes.some(change => change.topic === "map.identity"))
      listener();
  });
  return () => {
    listeners.delete(listener);
    stopRuntime();
  };
}

/**
 * Reads a map value for a React field. `select` must return a primitive (or a stable reference),
 * because the field re-renders whenever it returns a different value.
 */
export function useMapValue<T>(select: (world: Readonly<WorldContext>) => T): T {
  return useSyncExternalStore(subscribe, () => select(worldContext));
}

/** A map value for a React field (options-three-sections.md §3.1): `mapSetting` that re-renders. */
export function useMapSetting<K extends MapSettingKey>(key: K): SettingValues[K] {
  return useMapValue(world => mapSetting(key, world));
}

/**
 * Writes map values from a field. While a generation is staged the runtime applies the patch in place
 * without a commit (the generation's own commit follows), so the fields are told here as well.
 */
export function editMapOptions(patch: MapOptionsPatch): void {
  patchMapOptions(patch);
  notify();
}

/** The short era label the legend shows, kept with the era it abbreviates. */
export function eraShortOf(era: string): string {
  return era
    .split(" ")
    .map(word => word[0]?.toUpperCase() ?? "")
    .join("");
}
