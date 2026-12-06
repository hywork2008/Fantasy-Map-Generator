import { describe, expect, it } from "vitest";
import { REQUESTED_MAP_OPTION_KEYS, STORED_MAP_OPTION_KEYS } from "@/simulation/mapOptions";
import { testSettings } from "@/test-support/settings";
import {
  APP_PREFERENCE_KEYS,
  EXPORTED_OPTION_KEYS,
  GENERATION_REQUEST_KEYS,
  OPTION_SETTINGS,
  RESTORED_OPTION_KEYS,
  type SettingSection,
  UNREQUESTED_MAP_OPTION_KEYS
} from "./settingsCatalog";

describe("settings catalog", () => {
  it("classifies every setting value exactly once", () => {
    const values = Object.entries(testSettings())
      .filter(([, value]) => typeof value !== "function")
      .map(([key]) => key)
      .sort();
    expect(Object.keys(OPTION_SETTINGS).sort()).toEqual(values);
  });

  it("keeps the sections of docs/plan/options-three-sections.md §3.1", () => {
    const counts: Record<SettingSection, number> = { map: 0, generation: 0, app: 0, presentation: 0 };
    for (const entry of Object.values(OPTION_SETTINGS)) counts[entry.section]++;
    expect(counts).toEqual({ map: 70, generation: 46, app: 25, presentation: 0 });
    // Since K4 the map holds every map value of the Options store and a load checks it, except the
    // ones held under other names (nested climate options) or in an extension's data (§8).
    const unchecked = Object.entries(OPTION_SETTINGS)
      .filter(([, entry]) => entry.section === "map" && !("check" in entry))
      .map(([key]) => key);
    expect(unchecked).toEqual([
      "climateVariabilityStart",
      "climateVariabilityMode",
      "climateVariabilityPeriodYears",
      "climateVariabilityDepthC",
      "climateVariabilityVolcanicPerCentury",
      "oceanCurrentClimateMode",
      "oceanCurrentClimateStrength",
      "allowedRaceKeys"
    ]);
  });

  it("marks the map values generation writes from the request as requested map values", () => {
    for (const key of REQUESTED_MAP_OPTION_KEYS) {
      expect(OPTION_SETTINGS[key]).toMatchObject({ section: "map", request: true });
    }
  });

  it("lists every map value with no request as such", () => {
    for (const key of STORED_MAP_OPTION_KEYS) {
      expect(OPTION_SETTINGS[key]).toMatchObject({ section: "map" });
      expect(OPTION_SETTINGS[key]).not.toHaveProperty("request");
    }
  });

  it("derives the start-up and generation-file lists", () => {
    expect(RESTORED_OPTION_KEYS).toHaveLength(67);
    expect(EXPORTED_OPTION_KEYS).toHaveLength(97);
    expect(EXPORTED_OPTION_KEYS.slice(0, 4)).toEqual(["mapWidth", "mapHeight", "seed", "points"]);
    expect(RESTORED_OPTION_KEYS).toContain("uiSize");
  });

  it("gives every setting value one owner (K5a, K7)", () => {
    const owned = [...GENERATION_REQUEST_KEYS, ...APP_PREFERENCE_KEYS, ...UNREQUESTED_MAP_OPTION_KEYS].sort();
    expect(owned).toEqual(Object.keys(OPTION_SETTINGS).sort());
    // The request is what the generation options file carries.
    expect([...GENERATION_REQUEST_KEYS].sort()).toEqual([...EXPORTED_OPTION_KEYS].sort());
    expect([...UNREQUESTED_MAP_OPTION_KEYS].sort()).toEqual([...STORED_MAP_OPTION_KEYS].sort());
  });
});
