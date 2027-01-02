import { describe, expect, it } from "vitest";
import {
  closeStockLimitedUse,
  getHarvestYearNeed,
  getHarvestYearRoom,
  getStockRoom,
  getYearlyWorksUse,
  isCountedUse,
  recordClothUse,
  takeMeanClothUse
} from "./clothUse";
import type { GoodFlowRecord } from "./goodFlowTypes";
import type { Market } from "./marketTypes";

const LINEN = { i: 1, name: "Linen" };
const flow = (over: Partial<GoodFlowRecord>): GoodFlowRecord => ({
  direction: "sink",
  category: "recipeInput",
  goodId: 1,
  units: 6,
  marketId: 1,
  ...over
});

describe("clothUse", () => {
  it("counts what the market's cloth is used for, not cloth sent away or woven and sewn at home", () => {
    expect(isCountedUse("Linen", flow({}))).toBe(true);
    expect(isCountedUse("Linen", flow({ category: "funeral" }))).toBe(true);
    expect(isCountedUse("Linen", flow({ direction: "transfer", category: "burgShelfUse" }))).toBe(false);
    expect(isCountedUse("Linen", flow({ offMarket: true }))).toBe(false);
    expect(isCountedUse("Linen", flow({ category: "exportDeparture" }))).toBe(false);
    expect(isCountedUse("Linen", flow({ direction: "source", category: "burgCraft" }))).toBe(false);
    expect(isCountedUse("Linen Garments", flow({}))).toBe(false);
    expect(isCountedUse("Tools", flow({ category: "householdFood" }))).toBe(true);
    expect(isCountedUse("Tools", flow({ category: "exportDeparture" }))).toBe(false);
  });

  it("prices from the mean of the last twelve months, so one empty month does not end the demand", () => {
    const market = { i: 1 } as unknown as Market;
    recordClothUse(market, flow({}));
    expect(takeMeanClothUse(market, LINEN)).toBeUndefined();
    recordClothUse(market, flow({}));
    expect(takeMeanClothUse(market, LINEN)).toBe(6);
    expect(takeMeanClothUse(market, LINEN)).toBe(3);
    for (let month = 0; month < 12; month++) takeMeanClothUse(market, LINEN);
    expect(takeMeanClothUse(market, LINEN)).toBe(0);
    expect(takeMeanClothUse(market, { i: 2, name: "Linen Garments" })).toBeUndefined();
  });

  it("leaves weavers three months of the market's use, less what is in stock", () => {
    const market = (past: number[], stock: number) =>
      ({ i: 1, goods: { 1: { stock } }, clothUse: { 1: { month: 0, past } } }) as unknown as Market;
    expect(getStockRoom(market([6, 2], 5), LINEN, 1)).toBe(6);
    expect(getStockRoom(market([6, 2], 500), LINEN, 0)).toBe(0);
    // A market that used none can still be woven a little for.
    expect(getStockRoom(market([0, 0], 0), LINEN, 0)).toBe(3);
    // Wool cloth comes in lots of 4 t: its least use is a twentieth of a lot.
    expect(getStockRoom(market([0, 0], 0), { i: 1, name: "Wool Cloth" }, 0)).toBeCloseTo(0.15, 9);
    expect(getStockRoom(market([0.4, 0.2], 0.5), { i: 1, name: "Undyed Wool Cloth" }, 0)).toBeCloseTo(0.4, 9);
    // No limit before a month of use is known, nor for the other cloths.
    expect(getStockRoom(market([], 500), LINEN, 0)).toBe(Number.POSITIVE_INFINITY);
    expect(getStockRoom(market([6], 500), { i: 1, name: "Ramie Cloth" }, 0)).toBe(Number.POSITIVE_INFINITY);
  });

  it("bounds honey, timber and volcanic ash by their use, what other markets take of them included", () => {
    const HONEY = { i: 1, name: "Honey" };
    expect(isCountedUse("Honey", flow({ category: "exportDeparture" }))).toBe(true);
    expect(isCountedUse("Honey", flow({ category: "navyExport" }))).toBe(false);
    expect(isCountedUse("Barilla", flow({}))).toBe(false);
    const market = { i: 1, goods: { 1: { stock: 4 } } } as unknown as Market;
    closeStockLimitedUse(market, [HONEY, { i: 2, name: "Barilla" }]);
    expect(getStockRoom(market, HONEY, 0)).toBe(Number.POSITIVE_INFINITY);
    recordClothUse(market, flow({}));
    closeStockLimitedUse(market, [HONEY, { i: 2, name: "Barilla" }]);
    expect(getStockRoom(market, HONEY, 0)).toBe(14);
    expect(market.clothUse?.[2]).toBeUndefined();
    expect(getStockRoom({ ...market, clothUse: { 1: { month: 0, past: [0] } } }, { i: 1, name: "Timber" }, 0)).toBe(8);
  });

  it("lays in few sails where no yard takes any, and leaves the household goods to their floor", () => {
    const market = { i: 1, goods: { 1: { stock: 0.1 } }, clothUse: { 1: { month: 0, past: [0, 0] } } };
    expect(getStockRoom(market as unknown as Market, { i: 1, name: "Sails" }, 0)).toBeCloseTo(0.2, 9);
    // Bounded by their use, they lost it with the stock (docs/analytics/stock-use-20270101.md).
    for (const name of ["Cauldrons", "Nails", "Paper", "Fine Wool Garments"])
      expect(getStockRoom(market as unknown as Market, { i: 1, name }, 0)).toBe(Number.POSITIVE_INFINITY);
  });

  it("reads the use of the yearly works as a year's sum, from the first month of it known", () => {
    const TIMBER = { i: 1, name: "Timber" };
    const market = (past: number[], stock: number) =>
      ({ i: 1, goods: { 1: { stock } }, clothUse: { 1: { month: 0, past } } }) as unknown as Market;
    expect(getYearlyWorksUse(market([], 0), TIMBER)).toBeUndefined();
    expect(getYearlyWorksUse(market([24], 0), LINEN)).toBeUndefined();
    // The first month's 24 beams are the year's, not every month's.
    expect(getYearlyWorksUse(market([24], 0), TIMBER)).toBe(2);
    expect(getStockRoom(market([24], 4), TIMBER, 0)).toBe(20);
    expect(getStockRoom(market([24, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4), TIMBER, 0)).toBe(20);
  });

  it("lays in a harvest year of a yearly crop, from its use or its demand where that is more", () => {
    const market = (past: number[], stock: number, demand: number) =>
      ({
        i: 1,
        goods: { 1: { stock } },
        rawGoodDemand: { 1: demand },
        clothUse: { 1: { month: 0, past } }
      }) as unknown as Market;
    for (const name of ["Madder", "Woad", "Indigo", "Olives", "Chestnuts", "Dates"]) {
      expect(getHarvestYearRoom(market([6, 2], 5, 1), { i: 1, name })).toBe(43);
      expect(getHarvestYearRoom(market([], 0, 3), { i: 1, name })).toBe(36);
      expect(getHarvestYearRoom(market([0], 700, 0), { i: 1, name })).toBe(0);
    }
    expect(getHarvestYearNeed(market([6], 0, 1), { i: 1, name: "Flax" })).toBeUndefined();
  });
});
