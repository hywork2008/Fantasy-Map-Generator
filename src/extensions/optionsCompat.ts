import { createStore } from "zustand/vanilla";
import { worldRuntime } from "@/runtime/worldRuntime";
import { mapSetting, REQUESTED_MAP_OPTION_KEYS, STORED_MAP_OPTION_KEYS } from "@/simulation/mapOptions";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { SettingValues } from "@/state/settingValues";
import { requestAndPreferenceValues } from "@/state/settingWrites";

/**
 * The flat settings view the extension API published before the settings were split
 * (docs/plan/options-three-sections.md §6 8., K7), kept read-only for dynamic extensions: the generation
 * request, the app preferences, and every map value (requested or not) as the current map holds it, so an
 * extension sees the values the simulation runs with, as it did before they moved to the map. Built-in extensions read
 * `generationRequestStore`, `appPreferencesStore` and `mapSetting` instead. Writes are ignored: a value
 * has one writer, its section's.
 */
export type LegacyOptionsView = Readonly<SettingValues>;

/** The flat view as it stands now. */
export function settingsSnapshot(): LegacyOptionsView {
  const values = requestAndPreferenceValues() as Record<string, unknown>;
  for (const key of [...REQUESTED_MAP_OPTION_KEYS, ...STORED_MAP_OPTION_KEYS]) values[key] = mapSetting(key);
  return values as unknown as LegacyOptionsView;
}

export const optionsStore = createStore<LegacyOptionsView>(() => settingsSnapshot());

{
  const setView = optionsStore.setState;
  const refresh = () => setView(settingsSnapshot(), true);
  generationRequestStore.subscribe(refresh);
  appPreferencesStore.subscribe(refresh);
  worldRuntime.subscribe(refresh);
  let warned = false;
  optionsStore.setState = (() => {
    if (warned) return;
    warned = true;
    console.warn("optionsStore is read-only: write generationRequestStore, appPreferencesStore or the map instead");
  }) as typeof optionsStore.setState;
}
