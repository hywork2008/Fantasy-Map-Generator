import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { laborPointsForLots } from "./craftDemandCalibration";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { TownDietForms } from "./grainDietForms";
import {
  getShoeMakingShare,
  getShoeShopWorkPoints,
  getTownBreadWorkPoints,
  getTownMendingWorkPoints,
  laborPointsForPersonDays
} from "./tradeServiceWork";

const diet = (millBread: number, quernBread: number): TownDietForms => ({
  breadWanted: millBread + quernBread,
  millBread,
  quernBread,
  pottage: 0,
  quernHours: 0
});

describe("tradeServiceWork", () => {
  afterEach(() => {
    setMarketSettings({
      bootsLaborDaysPerPair: DEFAULT_MARKET_SETTINGS.bootsLaborDaysPerPair,
      shoeShopLaborDaysPerPair: DEFAULT_MARKET_SETTINGS.shoeShopLaborDaysPerPair,
      footwearPairsPerPerson: DEFAULT_MARKET_SETTINGS.footwearPairsPerPerson,
      breadSellingLaborDaysPer100Kg: DEFAULT_MARKET_SETTINGS.breadSellingLaborDaysPer100Kg,
      clothesMendingLaborDaysPerWardrobe: DEFAULT_MARKET_SETTINGS.clothesMendingLaborDaysPerWardrobe,
      shoeMendingLaborDaysPerPair: DEFAULT_MARKET_SETTINGS.shoeMendingLaborDaysPerPair
    });
  });

  it("bakes the quern flour's bread but sells only the mills'", () => {
    setMarketSettings({ breadSellingLaborDaysPer100Kg: 2 });
    const rate = 1000;
    const baking = (wains: number) => laborPointsForLots("Bread", (wains * WAIN_KG) / 20, rate);
    const selling = (wains: number) => laborPointsForPersonDays(((wains * WAIN_KG) / 100) * 2, rate);

    expect(getTownBreadWorkPoints(diet(0, 3), rate)).toBeCloseTo(baking(3));
    expect(getTownBreadWorkPoints(diet(3, 0), rate)).toBeCloseTo(baking(3) + selling(3));
    expect(getTownBreadWorkPoints(undefined, rate)).toBe(0);
  });

  it("keeps the shoemakers' shop apart from the making, and out of the village shoemakers' making time", () => {
    setMarketSettings({ bootsLaborDaysPerPair: 0.25, shoeShopLaborDaysPerPair: 0.75, footwearPairsPerPerson: 1 });
    // 12,000 people wear out 1,000 pairs a month.
    expect(getShoeShopWorkPoints(12, 1000)).toBeCloseTo(laborPointsForPersonDays(750, 1000), 9);
    expect(getShoeMakingShare()).toBe(0.25);
    setMarketSettings({ shoeShopLaborDaysPerPair: 0 });
    expect(getShoeShopWorkPoints(12, 1000)).toBe(0);
    expect(getShoeMakingShare()).toBe(1);
  });

  it("counts no mending when its settings are 0, and grows with the town", () => {
    setMarketSettings({ clothesMendingLaborDaysPerWardrobe: 0, shoeMendingLaborDaysPerPair: 0 });
    expect(getTownMendingWorkPoints(10, 1000)).toEqual({ textiles: 0, leather: 0 });

    setMarketSettings({
      clothesMendingLaborDaysPerWardrobe: DEFAULT_MARKET_SETTINGS.clothesMendingLaborDaysPerWardrobe,
      shoeMendingLaborDaysPerPair: DEFAULT_MARKET_SETTINGS.shoeMendingLaborDaysPerPair
    });
    const small = getTownMendingWorkPoints(1, 1000);
    const large = getTownMendingWorkPoints(4, 1000);
    expect(small.textiles).toBeGreaterThan(0);
    expect(large.textiles).toBeCloseTo(small.textiles * 4);
    expect(large.leather).toBeCloseTo(small.leather * 4);
  });
});
