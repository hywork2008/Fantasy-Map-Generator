import { isStoredMapOptionKey, mapSetting, STORED_MAP_OPTION_KEYS } from "@/simulation/mapOptions";
import { writeStoredOption } from "@/state/optionLocks";
import type { SettingValues } from "@/state/settingValues";
import { requestAndPreferenceValues, writeSettingValues } from "@/state/settingWrites";

/**
 * Sets settings for a test as the flat Options store let tests do before
 * docs/plan/options-three-sections.md K7: request values and preferences go to their stores; a map value with no request is locked, so
 * `mapSetting` reads it wherever the test world does not carry the value.
 */
export function setTestSettings(values: Partial<SettingValues>): void {
  writeSettingValues(values);
  for (const [key, value] of Object.entries(values))
    if (isStoredMapOptionKey(key)) writeStoredOption(key, typeof value === "string" ? value : JSON.stringify(value));
}

/**
 * Every setting's current value, flat, as `setTestSettings` writes them: the request (for a requested map
 * value too), the preferences, and the current map's values with no request.
 */
export function testSettings(): Readonly<SettingValues> {
  const values = requestAndPreferenceValues() as Record<string, unknown>;
  for (const key of STORED_MAP_OPTION_KEYS) values[key] = mapSetting(key);
  return values as unknown as Readonly<SettingValues>;
}
