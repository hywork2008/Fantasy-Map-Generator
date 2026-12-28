import { describe, expect, it } from "vitest";
import { getClothSaleHeadroom, isClothUse, recordClothUse, takeMeanClothUse } from "./clothUse";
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
    expect(isClothUse("Linen", flow({}))).toBe(true);
    expect(isClothUse("Linen", flow({ category: "funeral" }))).toBe(true);
    expect(isClothUse("Linen", flow({ direction: "transfer", category: "burgShelfUse" }))).toBe(false);
    expect(isClothUse("Linen", flow({ offMarket: true }))).toBe(false);
    expect(isClothUse("Linen", flow({ category: "exportDeparture" }))).toBe(false);
    expect(isClothUse("Linen", flow({ direction: "source", category: "burgCraft" }))).toBe(false);
    expect(isClothUse("Linen Garments", flow({}))).toBe(false);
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
    expect(getClothSaleHeadroom(market([6, 2], 5), LINEN, 1)).toBe(6);
    expect(getClothSaleHeadroom(market([6, 2], 500), LINEN, 0)).toBe(0);
    // A market that used none can still be woven a little for.
    expect(getClothSaleHeadroom(market([0, 0], 0), LINEN, 0)).toBe(3);
    // No limit before a month of use is known, nor for the other cloths.
    expect(getClothSaleHeadroom(market([], 500), LINEN, 0)).toBe(Number.POSITIVE_INFINITY);
    expect(getClothSaleHeadroom(market([6], 500), { i: 1, name: "Ramie Cloth" }, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});
