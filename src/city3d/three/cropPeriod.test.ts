import { expect, it } from "vitest";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import { WEED_PLANTS } from "./cropFieldPlan";
import {
  CROP_BY_PERIOD,
  type CropKind,
  GROUND_PLANT_KINDS,
  WEED_KINDS,
  WHEAT_BY_PERIOD,
  wheatHabit
} from "./cropPeriod";

it("grows tall landraces up to the 18th century and ever shorter wheat after it", () => {
  const heights = HISTORICAL_PERIODS.map(period => wheatHabit(period).height);
  expect(heights).toEqual([1.6, 1.6, 1.6, 1.6, 1.6, 1.6, 1.6, 1.5, 1.3, 1.2, 1.1, 0.9]);
  expect(wheatHabit(undefined)).toBe(WHEAT_BY_PERIOD.highMedieval);
  expect(wheatHabit("bronzeAge")).toBe(WHEAT_BY_PERIOD.highMedieval);
});

it("has a model as tall as the tallest wheat: shorter wheat is cut from it, never stretched", () => {
  const { heightMeters } = CROP_ASSET_MANIFEST.crops.wheat;
  expect(Math.max(...Object.values(WHEAT_BY_PERIOD).map(h => h.height))).toBe(heightMeters);
});

it("draws every kind of weed from its own models, none taller than they are", () => {
  const { plants, heightMeters } = CROP_ASSET_MANIFEST.crops.wheat.weeds!;
  const used = WEED_KINDS.flatMap(kind => WEED_PLANTS[kind].plants.map(([plant]) => [plant, kind]));
  expect(used).toEqual(plants.map(({ kind }, i) => [i, kind]));
  for (const kind of WEED_KINDS) {
    expect(WEED_PLANTS[kind].plants.reduce((n, [, share]) => n + share, 0)).toBeCloseTo(1, 6);
    expect(WEED_PLANTS[kind].max).toBeLessThanOrEqual(heightMeters);
  }
});

it("has a model as tall as the tallest of every crop, and never grows one taller later on", () => {
  for (const [kind, periods] of Object.entries(CROP_BY_PERIOD)) {
    const heights = HISTORICAL_PERIODS.map(period => periods[period].height);
    expect(Math.max(...heights), kind).toBe(CROP_ASSET_MANIFEST.crops[kind as CropKind].heightMeters);
    expect(heights, kind).toEqual([...heights].sort((a, b) => b - a));
  }
});

it("draws every plant of the open ground from its own model", () => {
  const used = GROUND_PLANT_KINDS.flatMap(kind => WEED_PLANTS[kind].plants.map(([plant]) => [plant, kind]));
  expect(used).toEqual(CROP_ASSET_MANIFEST.ground.weeds.plants.map(({ kind }, i) => [i, kind]));
});
