import { createStore } from "zustand/vanilla";
import { initialOptionValues, keepStoredOptionValue, pickOptionValues } from "./optionDefaults";
import { APP_PREFERENCE_KEYS, type AppPreferenceKey } from "./settingsCatalog";
import type { SettingValues } from "./settingValues";

/**
 * This browser's preferences (docs/plan/options-three-sections.md §3.1, K5a): how the app looks and
 * behaves. They change no map, and neither a load nor a generation changes them.
 */
export type AppPreferences = Pick<SettingValues, AppPreferenceKey>;

export interface AppPreferencesState extends AppPreferences {
  /** Changes one preference, keeping its stored value current. */
  setPreference: <K extends AppPreferenceKey>(key: K, value: AppPreferences[K]) => void;
  /** Changes several preferences, keeping their stored values current. */
  setPreferences: (updates: Partial<AppPreferences>) => void;
}

export const appPreferencesStore = createStore<AppPreferencesState>(set => ({
  ...(pickOptionValues(initialOptionValues(), APP_PREFERENCE_KEYS) as AppPreferences),
  setPreference: (key, value) => {
    keepStoredOptionValue(key, value);
    set({ [key]: value } as Partial<AppPreferences>);
  },
  setPreferences: updates => {
    for (const [key, value] of Object.entries(updates)) keepStoredOptionValue(key, value);
    set(updates);
  }
}));
