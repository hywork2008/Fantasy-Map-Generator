import { describe, expect, it } from "vitest";
import { isClothUse, recordClothUse, takeMeanClothUse } from "./clothUse";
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
});
