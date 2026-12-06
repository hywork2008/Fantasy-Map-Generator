import { afterEach, describe, expect, it } from "vitest";
import { createMemorySettings, installSimulationSettings, simulationSettings } from "@/simulation/ports";
import {
  APP_STORAGE_KEY,
  appStoreStorage,
  LOCKS_STORAGE_KEY,
  locked,
  readStoredOption,
  removeStoredOption,
  writeStoredOption
} from "./optionLocks";

afterEach(() => {
  installSimulationSettings(null);
  localStorage.clear();
});

const uiPreferences = JSON.stringify({ state: { simulationTimelineOnLoad: "continue" }, version: 0 });

describe("settings storage (docs/plan/options-three-sections.md K6)", () => {
  it("adopts settings stored under their own names once, keeping every lock and preference", () => {
    const legacy: Record<string, string> = {
      culturesSet: "european",
      dangerEnabled: "false",
      "burg-groups": "[]",
      settlementRebuildPeople: "repoint",
      uiSize: "1.2",
      "fmg-ui-preferences": uiPreferences,
      "fmg-fast-advance": JSON.stringify({ state: { enabled: true }, version: 0 }),
      "fmg-long-distance-trade": "off",
      version: "1.0"
    };
    for (const [key, value] of Object.entries(legacy)) localStorage.setItem(key, value);

    expect(readStoredOption("culturesSet")).toBe("european");
    expect(readStoredOption("dangerEnabled")).toBe("false");
    expect(readStoredOption("burg-groups")).toBe("[]");
    expect(readStoredOption("uiSize")).toBe("1.2");
    expect(locked("settlementRebuildPeople")).toBe(true);
    expect(locked("template")).toBe(false);
    expect(appStoreStorage("uiPreferences").getItem("fmg-ui-preferences")).toBe(uiPreferences);

    expect(JSON.parse(localStorage.getItem(LOCKS_STORAGE_KEY)!)).toEqual({
      culturesSet: "european",
      dangerEnabled: "false",
      "burg-groups": "[]"
    });
    const app = JSON.parse(localStorage.getItem(APP_STORAGE_KEY)!);
    expect(app.preferences).toEqual({ settlementRebuildPeople: "repoint", uiSize: "1.2" });
    expect(app.stores.fastAdvance).toEqual({ state: { enabled: true }, version: 0 });
    for (const key of ["culturesSet", "uiSize", "burg-groups", "fmg-ui-preferences", "fmg-fast-advance"])
      expect(localStorage.getItem(key)).toBeNull();
    // World settings' host values and app flags keep their own keys.
    expect(localStorage.getItem("fmg-long-distance-trade")).toBe("off");
    expect(localStorage.getItem("version")).toBe("1.0");

    // Adopted once: a name written afterwards is not a setting any more.
    localStorage.setItem("template", "atoll");
    expect(locked("template")).toBe(false);
  });

  it("files locks and preferences by the settings catalog", () => {
    writeStoredOption("mapName", "Isle");
    writeStoredOption("themeColor", "red");
    expect(JSON.parse(localStorage.getItem(LOCKS_STORAGE_KEY)!)).toEqual({ mapName: "Isle" });
    expect(JSON.parse(localStorage.getItem(APP_STORAGE_KEY)!).preferences).toEqual({ themeColor: "red" });
    removeStoredOption("mapName");
    removeStoredOption("themeColor");
    expect(readStoredOption("mapName")).toBeNull();
    expect(readStoredOption("themeColor")).toBeNull();
  });

  it("adopts a memory source (Node's --settings, a worker) the same way", () => {
    installSimulationSettings(createMemorySettings({ allowedRaceKeys: '["elf"]', pinNotes: "true" }));
    expect(readStoredOption("allowedRaceKeys")).toBe('["elf"]');
    expect(readStoredOption("pinNotes")).toBe("true");
    expect(simulationSettings.getItem("allowedRaceKeys")).toBeNull();
    expect(localStorage.getItem(LOCKS_STORAGE_KEY)).toBeNull();
  });
});
