import { appPreferencesStore } from "./appPreferencesStore";
import { generationRequestStore } from "./generationRequestStore";
import { pickOptionValues } from "./optionDefaults";
import { APP_PREFERENCE_KEYS, GENERATION_REQUEST_KEYS } from "./settingsCatalog";
import type { SettingValues } from "./settingValues";

/**
 * Writes setting values into the stores that own them, without touching their locks
 * (docs/plan/options-three-sections.md K7): a worker's copy of the host's values, Node's `--settings`,
 * tests. A request value goes to the generation request, a preference to the app preferences. A map value
 * with no request has no store: the map holds it, and before a map exists its lock (`storedMapOptionValue`).
 */
export function writeSettingValues(values: Partial<SettingValues>): void {
  const request = pickOptionValues(values, GENERATION_REQUEST_KEYS);
  const preferences = pickOptionValues(values, APP_PREFERENCE_KEYS);
  if (Object.keys(request).length) generationRequestStore.setState(request);
  if (Object.keys(preferences).length) appPreferencesStore.setState(preferences);
}

/** The generation request and the app preferences as one plain object, request first. */
export function requestAndPreferenceValues(): Partial<SettingValues> {
  return {
    ...pickOptionValues(generationRequestStore.getState(), GENERATION_REQUEST_KEYS),
    ...pickOptionValues(appPreferencesStore.getState(), APP_PREFERENCE_KEYS)
  };
}
