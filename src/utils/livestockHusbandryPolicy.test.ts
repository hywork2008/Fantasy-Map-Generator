import { describe, expect, it } from "vitest";
import { HISTORICAL_PERIODS } from "../types/historicalPeriod";
import {
  continuousLivestockTechStageEffect,
  ERA_HOUSEHOLD_BYPRODUCT_DEMAND,
  getEraHouseholdByproductDemand,
  hayWorkDaysMultiplierForPastureYield,
  interpolateLivestockTierProfile,
  LIVESTOCK_TIER_PROFILES,
  livestockFloorTierForPeriod,
  resolveLivestockFloorTier
} from "./livestockHusbandryPolicy";

describe("livestockHusbandryPolicy", () => {
  it("maps every HistoricalPeriod to a monotonic starting floor tier", () => {
    expect(livestockFloorTierForPeriod(undefined)).toBe(0);
    expect(livestockFloorTierForPeriod("highMedieval")).toBe(0);
    expect(livestockFloorTierForPeriod("lateMedieval")).toBe(0);
    expect(livestockFloorTierForPeriod("ageOfExploration")).toBe(1);
    expect(livestockFloorTierForPeriod("maritimeEra")).toBe(1);
    expect(livestockFloorTierForPeriod("preIndustrialEra")).toBe(2);
    expect(livestockFloorTierForPeriod("steamEra")).toBe(3);

    let prev = 0;
    for (const period of HISTORICAL_PERIODS) {
      const tier = livestockFloorTierForPeriod(period);
      expect(tier).toBeGreaterThanOrEqual(prev);
      prev = tier;
    }
  });

  it("raises the starting floor without double-applying when preset and period match", () => {
    expect(resolveLivestockFloorTier("highMedieval", "byPeriod")).toBe(0);
    expect(resolveLivestockFloorTier("highMedieval", "earlyModern")).toBe(1);
    expect(resolveLivestockFloorTier("ageOfExploration", "earlyModern")).toBe(1);
    expect(resolveLivestockFloorTier("preIndustrialEra", "earlyModern")).toBe(2);
    expect(resolveLivestockFloorTier("highMedieval", "modern")).toBe(3);
  });

  it("interpolates tier profiles monotonically and clamps out-of-range progress", () => {
    expect(interpolateLivestockTierProfile(-1)).toEqual(LIVESTOCK_TIER_PROFILES[0]);
    expect(interpolateLivestockTierProfile(0)).toEqual(LIVESTOCK_TIER_PROFILES[0]);
    expect(interpolateLivestockTierProfile(3)).toEqual(LIVESTOCK_TIER_PROFILES[3]);
    expect(interpolateLivestockTierProfile(5)).toEqual(LIVESTOCK_TIER_PROFILES[3]);

    const mid = interpolateLivestockTierProfile(0.5);
    expect(mid.liveWeightKg.Cattle).toBeCloseTo((177 + 260) / 2, 8);
    expect(mid.liveWeightKg.Sheep).toBeCloseTo((20 + 28) / 2, 8);
    expect(mid.tallowShare).toBeCloseTo((0.029 + 0.038) / 2, 8);
    expect(mid.pastureYieldMultiplier).toBeCloseTo((1 + 1.45) / 2, 8);
  });

  it("keeps per-head pasture area roughly stable across all tiers", () => {
    // At 2.5% daily intake, 1,500 kg DM/ha * 0.8 utilization = 1,200 kg usable DM/ha at Tier 0.
    const intake = 0.025 * 365;
    for (const tier of [0, 1, 2, 3] as const) {
      const profile = LIVESTOCK_TIER_PROFILES[tier];
      const usableDmPerHa = 1200 * profile.pastureYieldMultiplier;
      const cattleHa = (profile.liveWeightKg.Cattle * intake) / usableDmPerHa;
      const sheepHa = (profile.liveWeightKg.Sheep * intake) / usableDmPerHa;
      expect(cattleHa).toBeGreaterThanOrEqual(1.3);
      expect(cattleHa).toBeLessThanOrEqual(1.42);
      expect(sheepHa).toBeGreaterThanOrEqual(0.14);
      expect(sheepHa).toBeLessThanOrEqual(0.16);
    }
  });

  it("computes hay-work efficiency multiplier from area/mass split and continuous tech stage effects", () => {
    expect(hayWorkDaysMultiplierForPastureYield(1)).toBeCloseTo(1, 8);
    expect(hayWorkDaysMultiplierForPastureYield(2)).toBeCloseTo(0.75, 8);
    expect(hayWorkDaysMultiplierForPastureYield(0.5)).toBeCloseTo(1, 8);

    expect(getEraHouseholdByproductDemand(0)).toEqual(ERA_HOUSEHOLD_BYPRODUCT_DEMAND[0]);
    expect(getEraHouseholdByproductDemand(1)).toEqual({ footwearPairsPerPerson: 2, candleKgPerPerson: 2 });
    expect(getEraHouseholdByproductDemand(2)).toEqual({ footwearPairsPerPerson: 2, candleKgPerPerson: 2.6 });

    expect(continuousLivestockTechStageEffect("locked", 0)).toBe(0);
    expect(continuousLivestockTechStageEffect("known", 0)).toBe(0);
    expect(continuousLivestockTechStageEffect("demonstrated", 0)).toBe(0.25);
    expect(continuousLivestockTechStageEffect("adopted", 0)).toBe(0.5);
    expect(continuousLivestockTechStageEffect("adopted", 0.5)).toBe(0.75);
    expect(continuousLivestockTechStageEffect("adopted", 1)).toBe(1);
    expect(continuousLivestockTechStageEffect("diffused", 1)).toBe(1);
  });
});
