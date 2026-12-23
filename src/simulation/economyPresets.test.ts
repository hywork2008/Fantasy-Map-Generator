import { afterEach, describe, expect, it } from "vitest";
import { applyEconomyPreset, detectEconomyPreset, ECONOMY_PRESETS } from "./economyPresets";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "./marketSettings";

describe("economyPresets", () => {
  afterEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
  });

  it("recognizes DEFAULT_MARKET_SETTINGS as the standard preset", () => {
    expect(DEFAULT_MARKET_SETTINGS.woolExport).toBe("barterAndCoin");
    expect(detectEconomyPreset(DEFAULT_MARKET_SETTINGS)).toBe("standard");
  });

  it("applies the England c.1300 preset with export flocks and barterAndCoin export enabled", () => {
    const applied = applyEconomyPreset("england_1300");
    expect(applied.sheepPerRuralPerson).toBe(2.8);
    expect(applied.sheepTargetRange).toBe("province");
    expect(applied.woolExport).toBe("barterAndCoin");
    expect(applied.byproductExport).toBe("staple");
    expect(applied.livestockEraScaling).toBe("hybrid");
    expect(applied.livestockEraFloor).toBe("byPeriod");
    expect(applied.sheepLiveWeightKg).toBe(20);
    expect(applied.horsePastureFeedShare).toBe(0.6);
    expect(detectEconomyPreset(applied)).toBe("england_1300");
  });

  it("applies the England c.1600 preset by raising the floor without overwriting Tier 0 baseline weights", () => {
    const applied = applyEconomyPreset("england_1600");
    expect(applied.livestockEraScaling).toBe("hybrid");
    expect(applied.livestockEraFloor).toBe("earlyModern");
    expect(applied.sheepPerRuralPerson).toBe(2.5);
    expect(applied.sheepLiveWeightKg).toBe(20);
    expect(applied.cattleLiveWeightKg).toBe(177);
    expect(detectEconomyPreset(applied)).toBe("england_1600");
  });

  it("switches cleanly to closed_market and back to standard without stale knobs", () => {
    applyEconomyPreset("england_1300");
    const closed = applyEconomyPreset("closed_market");
    expect(closed.sheepPerRuralPerson).toBe(3.5);
    expect(closed.woolExport).toBe("off");
    expect(closed.byproductExport).toBe("off");
    expect(detectEconomyPreset(closed)).toBe("closed_market");

    const standard = applyEconomyPreset("standard");
    expect(detectEconomyPreset(standard)).toBe("standard");
    expect(standard.woolExport).toBe(ECONOMY_PRESETS.standard.settings.woolExport);
  });

  it("reports custom when a user adjusts any preset-managed setting", () => {
    applyEconomyPreset("england_1300");
    const tweaked = setMarketSettings({ sheepPerRuralPerson: 3.1 });
    expect(detectEconomyPreset(tweaked)).toBe("custom");
  });

  it("puts back every setting changed before the preset was chosen, listed by it or not", () => {
    setMarketSettings({ ruralWorkDaysPerYear: 345, harvestTithe: "off" });
    const applied = applyEconomyPreset("england_1300");
    expect(applied.ruralWorkDaysPerYear).toBe(DEFAULT_MARKET_SETTINGS.ruralWorkDaysPerYear);
    expect(applied.harvestTithe).toBe("on");
    expect(detectEconomyPreset(applied)).toBe("england_1300");
    expect(detectEconomyPreset(setMarketSettings({ ruralWorkDaysPerYear: 345 }))).toBe("custom");
  });
});
