import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  initEconomyContext,
  setCultivatedArea,
  setFloweringForageArea,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { resetTechnologyProgress, setTechnologyProgressForTests } from "@/generators/technologyProgress";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN, LIVESTOCK_TIER_PROFILES } from "@/utils/livestockHusbandryPolicy";
import { getArableForageAreas } from "./husbandry";
import {
  getEffectiveCandleKgPerPerson,
  getEffectiveFootwearPairsPerPerson,
  getEffectiveLivestockProgress,
  getLivestockBodyProfile,
  getLivestockPastureYieldMultiplier,
  setStateLivestockProgressForTests,
  settleAnnualLivestockProgress
} from "./livestockBodyPolicy";
import { calculateLivestockHayPlan } from "./livestockFeedPolicy";
import type { Market } from "./marketTypes";
import { createWinterSlaughterState, settleWinterSlaughterCell } from "./winterSlaughter";

const simulation = {
  currentYear: 1300,
  extensions: { economy: {} as Record<string, unknown> }
};

describe("livestockBodyPolicy", () => {
  beforeEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    resetTechnologyProgress();
    simulation.currentYear = 1300;
    simulation.extensions = { economy: {} };
    worldContext.options = { ...worldContext.options, historicalPeriod: "highMedieval" };
    worldContext.pack = {
      states: [{ i: 0 } as State, { i: 1, removed: false } as State],
      burgs: [],
      cells: { i: [], h: [], pop: [], state: Uint16Array.from([]) }
    } as unknown as PackedGraph;
    initEconomyContext({ worldContext, simulationContext: simulation } as unknown as ExtensionAPI);
    setMarkets([{ i: 1, centerBurgId: 1, color: "#000", goods: {} } as Market]);
  });

  afterEach(() => {
    clearEconomyContext();
    resetTechnologyProgress();
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
  });

  it("returns c.1300 Tier 0 live weights, edible meat and tallow on highMedieval maps", () => {
    const cattle = getLivestockBodyProfile("Cattle", 1, 1);
    const sheep = getLivestockBodyProfile("Sheep", 1, 1);
    const pig = getLivestockBodyProfile("Pig", 1, 1);

    expect(cattle.liveWeightKg).toBeCloseTo(177, 6);
    expect(cattle.tallowLiveWeightShare).toBeCloseTo(0.029, 6);
    expect(cattle.tallowKgPerHead).toBeCloseTo(177 * 0.029, 6);
    expect(cattle.edibleMeatKg).toBeCloseTo(177 * 0.52 * 0.78, 6);

    expect(sheep.liveWeightKg).toBeCloseTo(20, 6);
    expect(sheep.tallowKgPerHead).toBeCloseTo(20 * 0.029, 6);
    expect(pig.edibleMeatKg).toBeCloseTo(20.5, 6);
    expect(pig.tallowKgPerHead).toBe(0);
  });

  it("caps annual livestock progress gain to herd-generation lag instead of jumping on tech adoption", () => {
    setTechnologyProgressForTests([
      { technologyId: "fourCourseRotation", scope: "state", ownerId: 1, stage: "diffused", diffusion: 1 }
    ]);

    expect(getEffectiveLivestockProgress(1, 1)).toBe(0);
    expect(settleAnnualLivestockProgress()).toBe(true);
    expect(getEffectiveLivestockProgress(1, 1)).toBeCloseTo(LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN, 6);
    // Same calendar year is gated and must not advance a second time.
    expect(settleAnnualLivestockProgress()).toBe(false);
    expect(getEffectiveLivestockProgress(1, 1)).toBeCloseTo(LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN, 6);

    // Next year advances by another generation step.
    simulation.currentYear = 1301;
    expect(settleAnnualLivestockProgress()).toBe(true);
    expect(getEffectiveLivestockProgress(1, 1)).toBeCloseTo(LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN * 2, 6);
  });

  it("drives Tier 2->3 from real market chemical-fertilizer stocks rather than technology flags", () => {
    setStateLivestockProgressForTests(1, 2);
    // Even with Era 6 fertilizer techs diffused, zero real fertilizer stock keeps progress at Tier 2.
    setTechnologyProgressForTests([
      { technologyId: "phosphateFertilizer", scope: "state", ownerId: 1, stage: "diffused", diffusion: 1 },
      { technologyId: "syntheticAmmonia", scope: "state", ownerId: 1, stage: "diffused", diffusion: 1 }
    ]);
    expect(getEffectiveLivestockProgress(1, 1)).toBeCloseTo(2, 6);
    expect(getLivestockPastureYieldMultiplier(1, 1)).toBeCloseTo(LIVESTOCK_TIER_PROFILES[2].pastureYieldMultiplier, 6);

    // Accumulating market fertilizer stocks lifts effective progress toward Tier 3.
    setMarkets([
      { i: 1, centerBurgId: 1, color: "#000", goods: {}, fertilizerStock: 0.6, nitrogenFertilizerStock: 0.4 } as Market
    ]);
    simulation.currentYear = 1301;
    settleAnnualLivestockProgress();
    expect(getEffectiveLivestockProgress(1, 1)).toBeCloseTo(2.5, 6);
  });

  it("ties footwear and candle demand to starting era floor only, never to livestock technology progress", () => {
    expect(getEffectiveFootwearPairsPerPerson()).toBe(1);
    expect(getEffectiveCandleKgPerPerson()).toBe(1);

    setStateLivestockProgressForTests(1, 2);
    expect(getEffectiveFootwearPairsPerPerson()).toBe(1);
    expect(getEffectiveCandleKgPerPerson()).toBe(1);

    // Raising starting floor to earlyModern updates household demand norms without double-applying weights.
    setMarketSettings({ livestockEraFloor: "earlyModern" });
    expect(getEffectiveFootwearPairsPerPerson()).toBe(2);
    expect(getEffectiveCandleKgPerPerson()).toBe(2);
    expect(getLivestockBodyProfile("Cattle", 1, 1).liveWeightKg).toBeCloseTo(380, 6);

    worldContext.options = { ...worldContext.options, historicalPeriod: "ageOfExploration" };
    setStateLivestockProgressForTests(1, 1);
    expect(getLivestockBodyProfile("Cattle", 1, 1).liveWeightKg).toBeCloseTo(260, 6);
    expect(getLivestockBodyProfile("Sheep", 1, 1).liveWeightKg).toBeCloseTo(28, 6);
  });

  it("holds baseline settings and pig meat fixed when livestockEraScaling is fixed", () => {
    worldContext.options = { ...worldContext.options, historicalPeriod: "preIndustrialEra" };
    setStateLivestockProgressForTests(1, 2);
    setMarketSettings({
      livestockEraScaling: "fixed",
      cattleLiveWeightKg: 210,
      tallowLiveWeightShare: 0.04,
      footwearPairsPerPerson: 1.5,
      candleKgPerPerson: 1.25
    });

    expect(getEffectiveLivestockProgress(1, 1)).toBe(0);
    expect(getLivestockBodyProfile("Cattle", 1, 1).liveWeightKg).toBeCloseTo(210, 6);
    expect(getLivestockBodyProfile("Cattle", 1, 1).tallowLiveWeightShare).toBeCloseTo(0.04, 6);
    expect(getLivestockBodyProfile("Pig", 1, 1).edibleMeatKg).toBeCloseTo(20.5, 6);
    expect(getEffectiveFootwearPairsPerPerson()).toBe(1.5);
    expect(getEffectiveCandleKgPerPerson()).toBe(1.25);
  });

  it("applies arable winter root fodder directly to lean-season gaps in hay planning", () => {
    const weights = [0, 0, 0, 0.05, 0.15, 0.25, 0.25, 0.15, 0.1, 0.05, 0, 0];
    const withoutRoots = calculateLivestockHayPlan(1200, 1800, weights, 0);
    const withRoots = calculateLivestockHayPlan(1200, 1800, weights, 300);

    expect(withoutRoots.monthlyArableWinterFodderKg.every(v => v === 0)).toBe(true);
    expect(withRoots.monthlyArableWinterFodderKg.reduce((s, v) => s + v, 0)).toBeCloseTo(300, 6);
    // Summer months (zero gap) receive no winter root allocation.
    expect(withRoots.monthlyArableWinterFodderKg[5]).toBe(0);
    expect(withRoots.monthlyArableWinterFodderKg[6]).toBe(0);
    // Lean-season hay gap drops by the full 300 kg without drying loss.
    expect(withRoots.seasonalGapKg).toBeCloseTo(withoutRoots.seasonalGapKg - 300, 6);
    expect(withRoots.rawHarvestKg).toBeLessThan(withoutRoots.rawHarvestKg);
  });

  it("flushes cached progress immediately when a new map replaces the economy slice under identical settings", () => {
    setStateLivestockProgressForTests(1, 1.5);
    expect(getEffectiveLivestockProgress(1, 1)).toBeCloseTo(1.5, 6);

    // Simulate loading a fresh map with the same MarketSettings and historicalPeriod.
    simulation.extensions = { economy: {} };
    expect(getEffectiveLivestockProgress(1, 1)).toBe(0);
    expect(getLivestockBodyProfile("Cattle", 1, 1).liveWeightKg).toBeCloseTo(177, 6);
  });

  it("conserves cropland across sown grain, clover ley, winter roots and bare fallow under four-course rotation", () => {
    worldContext.pack.cells = {
      i: [0],
      h: [25],
      pop: [1],
      state: Uint16Array.from([1])
    } as unknown as PackedGraph["cells"];
    setMarketCellColumn(Uint16Array.from([1]));
    setCultivatedArea(Float32Array.from([100]));
    setFloweringForageArea(Float32Array.from([25]));
    setTechnologyProgressForTests([
      { technologyId: "fourCourseRotation", scope: "state", ownerId: 1, stage: "diffused", diffusion: 1 }
    ]);

    // Diffused four-course raises sown share to 0.77, leaving 23 ha non-sown for ley + root + bare fallow.
    const rotated = getArableForageAreas(worldContext, 0);
    expect(rotated.bareFallowHa).toBeCloseTo(0, 6);
    expect(rotated.leyHa + rotated.rootHa + rotated.bareFallowHa).toBeCloseTo(23, 6);
    expect(rotated.leyHa / rotated.rootHa).toBeCloseTo(2, 6);

    // Adding full nitrogen fertilizer raises sown share to 0.92, leaving 8 ha non-sown.
    setMarkets([{ i: 1, centerBurgId: 1, color: "#000", goods: {}, nitrogenFertilizerStock: 1 } as Market]);
    const fertilized = getArableForageAreas(worldContext, 0);
    expect(fertilized.bareFallowHa).toBeCloseTo(0, 6);
    expect(fertilized.leyHa + fertilized.rootHa + fertilized.bareFallowHa).toBeCloseTo(8, 6);
  });

  it("uses state-specific livestock progress in settleWinterSlaughterCell", () => {
    setStateLivestockProgressForTests(1, 1);
    const temperaturesC = [0, 1, 4, 8, 13, 17, 19, 18, 14, 9, 4, 1];
    const baseInput = {
      cellId: 0,
      period: 10,
      people: 400,
      herds: { Cattle: { young: 0, breeding: 10, old: 2 } },
      allowedSpecies: ["Cattle"],
      temperaturesC,
      forageKg: [0, 0, 0],
      hayKg: 0,
      workDays: 100,
      handlingKg: 10000,
      storageKg: 10000,
      saltKg: 1000,
      woodKg: 1000,
      saltPricePerKg: 0.1,
      woodPricePerKg: 0.1,
      cashBudget: 1000
    };

    const tier0Sample = settleWinterSlaughterCell(createWinterSlaughterState(), {
      ...baseInput,
      herds: { Cattle: { young: 0, breeding: 10, old: 2 } },
      stateId: 0
    });
    const tier1Sample = settleWinterSlaughterCell(createWinterSlaughterState(), {
      ...baseInput,
      herds: { Cattle: { young: 0, breeding: 10, old: 2 } },
      stateId: 1,
      marketId: 1
    });

    expect(tier0Sample).not.toBeNull();
    expect(tier1Sample).not.toBeNull();
    expect(tier1Sample!.feedNeedBeforeKg).toBeGreaterThan(tier0Sample!.feedNeedBeforeKg * 1.4);
    expect(tier1Sample!.carcassKg).toBeGreaterThan(tier0Sample!.carcassKg * 1.4);
  });
});
