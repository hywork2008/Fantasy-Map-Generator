import { afterEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { CaravanMovement } from "@/extensions/economy/generators/caravanMovement";
import { TradeLogisticsSettings } from "@/extensions/economy/generators/tradeLogisticsSettings";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { getMilitaryGradeEffectStrength } from "@/generators/regimentMovement";
import { materializeWorldSettings, resetWorldSettingsFromHost, worldSettings } from "./worldSettings";

afterEach(() => {
  delete simulationContext.worldSettings;
  localStorage.clear();
});

describe("world-scoped simulation settings", () => {
  it("falls back to the browser only for a world saved before the field existed", () => {
    localStorage.setItem("fmg-grade-effect-strength", "0.4");
    expect(worldSettings.getItem("fmg-grade-effect-strength")).toBe("0.4");

    simulationContext.worldSettings = {};
    // A world with its own settings never consults the browser: missing means the code default.
    expect(worldSettings.getItem("fmg-grade-effect-strength")).toBeNull();
    expect(getMilitaryGradeEffectStrength()).toBe(1);
  });

  it("adopts the browser values once, then keeps them when the browser changes", () => {
    localStorage.setItem("fmg-merchant-route-preference", "avoidHardPass");
    materializeWorldSettings();
    localStorage.setItem("fmg-merchant-route-preference", "preferSpeed");
    expect(worldSettings.getItem("fmg-merchant-route-preference")).toBe("avoidHardPass");
    expect(CaravanMovement.getOptions().merchantRoutePreference).toBe("avoidHardPass");
  });

  it("writes to the world and remembers the value as the browser default for new maps", () => {
    simulationContext.worldSettings = {};
    CaravanMovement.configure({ gradeEffectStrength: 0.25 });
    expect(simulationContext.worldSettings["fmg-grade-effect-strength"]).toBe("0.25");
    expect(localStorage.getItem("fmg-grade-effect-strength")).toBe("0.25");
    expect(getMilitaryGradeEffectStrength()).toBe(0.25);

    resetWorldSettingsFromHost();
    expect(simulationContext.worldSettings["fmg-grade-effect-strength"]).toBe("0.25");
  });

  it("re-reads cached module settings when another world is loaded", () => {
    simulationContext.worldSettings = {
      "fmg-trade-logistics-settings": JSON.stringify({ maxWaitDaysLand: 5 }),
      "caravan-movement": JSON.stringify({ landKmPerDay: 20, settingsVersion: 2 })
    };
    expect(TradeLogisticsSettings.getOptions().maxWaitDaysLand).toBe(5);
    expect(CaravanMovement.getOptions().landKmPerDay).toBe(20);

    simulationContext.worldSettings = {
      "fmg-trade-logistics-settings": JSON.stringify({ maxWaitDaysLand: 9 }),
      "caravan-movement": JSON.stringify({ landKmPerDay: 44, settingsVersion: 2 })
    };
    expect(TradeLogisticsSettings.getOptions().maxWaitDaysLand).toBe(9);
    expect(CaravanMovement.getOptions().landKmPerDay).toBe(44);
  });

  it("turns new behaviour on for new worlds only, unless the host says otherwise", () => {
    resetWorldSettingsFromHost();
    expect(worldSettings.getItem("fmg-luxury-value-demand")).toBe("on");

    localStorage.setItem("fmg-luxury-value-demand", "off");
    resetWorldSettingsFromHost();
    expect(worldSettings.getItem("fmg-luxury-value-demand")).toBe("off");

    // A world saved before the key existed keeps running without it.
    localStorage.clear();
    simulationContext.worldSettings = {};
    expect(worldSettings.getItem("fmg-luxury-value-demand")).toBeNull();
    delete simulationContext.worldSettings;
    materializeWorldSettings();
    expect(worldSettings.getItem("fmg-luxury-value-demand")).toBeNull();
  });
});

describe("settings browser stores held before K3 (options-three-sections.md §6 3.)", () => {
  it("takes the browser stores' old values once and fills them into a map saved without them", () => {
    localStorage.setItem("fmg-economy-calibration", JSON.stringify({ state: { applyCalibration: false }, version: 0 }));
    localStorage.setItem(
      "fmg-ui-preferences",
      JSON.stringify({ state: { nobilityCharacterGenerationBias: "youngFemaleHeavy" }, version: 0 })
    );
    simulationContext.worldSettings = { "fmg-money-supply": "on" };
    materializeWorldSettings();
    expect(simulationContext.worldSettings).toEqual({
      "fmg-money-supply": "on",
      "fmg-economy-apply-calibration": "off",
      "fmg-nobility-character-bias": "youngFemaleHeavy"
    });
    expect(localStorage.getItem("fmg-economy-apply-calibration")).toBe("off");
    expect(getEconomyCalibrationState().applyCalibration).toBe(false);
  });

  it("keeps a map's own value and writes the default when the browser has none", () => {
    simulationContext.worldSettings = { "fmg-nobility-character-bias": "youngMaleHeavy" };
    materializeWorldSettings();
    expect(simulationContext.worldSettings).toEqual({
      "fmg-nobility-character-bias": "youngMaleHeavy",
      "fmg-economy-apply-calibration": "on"
    });
    expect(getEconomyCalibrationState().applyCalibration).toBe(true);
    resetWorldSettingsFromHost();
    expect(simulationContext.worldSettings).toMatchObject({
      "fmg-economy-apply-calibration": "on",
      "fmg-nobility-character-bias": "none"
    });
  });
});
