import { afterEach, expect, it, vi } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { getGrainRation } from "@/generators/grainRation";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { applyEconomyPreset, detectEconomyPreset, getEconomyPresetIds } from "./economyPresets";
import { materializeLoadedSettings } from "./loadedSettings";
import { DEFAULT_MARKET_SETTINGS, getMarketSettings, MARKET_SETTINGS_KEY, setMarketSettings } from "./marketSettings";
import { resetWorldSettingsFromHost } from "./worldSettings";

/** Values Japan would change, whatever its real table says (docs/plan/economy-region-profile.md §4 G2). */
vi.mock("./economyRegionData", () => ({
  ECONOMY_REGION_DATA: {
    europe1300: { marketSettings: {}, needs: {} },
    japanSengoku: { marketSettings: { harvestTithe: "off", townGrainDietShare: 0.8 }, needs: {} }
  }
}));

/** A new map of the region, as generation starts it. */
function newMap(economyRegionProfile: EconomyRegionProfile) {
  worldContext.options = { economyRegionProfile } as typeof worldContext.options;
  resetWorldSettingsFromHost();
}

afterEach(() => {
  delete simulationContext.worldSettings;
  worldContext.options = {} as typeof worldContext.options;
  localStorage.clear();
});

it("switches the defaults with the map's region, both ways", () => {
  newMap("europe1300");
  const european = getMarketSettings();
  const ration = getGrainRation();
  expect(european).toEqual(DEFAULT_MARKET_SETTINGS);

  newMap("japanSengoku");
  expect(getMarketSettings()).toEqual({ ...DEFAULT_MARKET_SETTINGS, harvestTithe: "off", townGrainDietShare: 0.8 });
  expect(getGrainRation().townNeedKg).toBeGreaterThan(ration.townNeedKg);

  newMap("europe1300");
  expect(getMarketSettings()).toEqual(european);
  expect(getGrainRation()).toEqual(ration);
});

it("starts a new map from what was set on maps of its own region only", () => {
  newMap("japanSengoku");
  setMarketSettings({ ruralWorkDaysPerYear: 345 });
  newMap("europe1300");
  expect(getMarketSettings()).toEqual(DEFAULT_MARKET_SETTINGS);
  setMarketSettings({ ruralWorkDaysPerYear: 355 });
  newMap("japanSengoku");
  expect(getMarketSettings()).toMatchObject({ ruralWorkDaysPerYear: 345, harvestTithe: "off" });
  newMap("europe1300");
  expect(getMarketSettings()).toMatchObject({ ruralWorkDaysPerYear: 355, harvestTithe: "on" });
});

it("offers and recognizes the presets of the map's region", () => {
  newMap("japanSengoku");
  expect(getEconomyPresetIds()).toEqual(["japan_sengoku"]);
  expect(detectEconomyPreset(getMarketSettings())).toBe("japan_sengoku");
  setMarketSettings({ ruralWorkDaysPerYear: 345 });
  expect(detectEconomyPreset(getMarketSettings())).toBe("custom");
  expect(applyEconomyPreset("japan_sengoku")).toMatchObject({ ruralWorkDaysPerYear: 365, harvestTithe: "off" });
  newMap("europe1300");
  expect(getEconomyPresetIds()).toEqual(["standard", "england_1300", "england_1600", "closed_market"]);
});

it("fills a loaded map without settings from its own region, not the open map's", () => {
  localStorage.setItem(MARKET_SETTINGS_KEY, "european");
  localStorage.setItem(`${MARKET_SETTINGS_KEY}@japanSengoku`, "japanese");
  worldContext.options = { economyRegionProfile: "europe1300" } as typeof worldContext.options;
  const document = {
    world: { options: { economyRegionProfile: "japanSengoku" } as typeof worldContext.options },
    simulation: {} as { worldSettings?: Record<string, string> }
  };
  materializeLoadedSettings(document);
  expect(document.simulation.worldSettings?.[MARKET_SETTINGS_KEY]).toBe("japanese");
});
