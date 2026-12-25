import { describe, expect, it } from "vitest";
import { claimConsignedSold, releaseConsignedUnpaid } from "./craftConsignment";
import { craftClaims } from "./marketClaims";
import type { Market } from "./marketTypes";

const BEER = 7;

function marketWithConsignment(): Market {
  return {
    i: 1,
    goods: {},
    marketTreasury: { balance: 0, craftConsigned: { [BEER]: { 2: [30, 60], 3: [10, 20] } } }
  } as unknown as Market;
}

describe("claimConsignedSold()", () => {
  it("moves the units taken from each town's consignment, by its share, to what the market owes it", () => {
    const market = marketWithConsignment();

    expect(claimConsignedSold(market, BEER, 20)).toBe(20);

    const consigned = market.marketTreasury!.craftConsigned![BEER];
    expect(consigned[2]).toEqual([15, 30]);
    expect(consigned[3]).toEqual([5, 10]);
    const claims = craftClaims(market.marketTreasury!);
    expect(claims?.[2]?.[BEER]).toEqual([15, 30]);
    expect(claims?.[3]?.[BEER]).toEqual([5, 10]);
  });

  it("takes no more than is consigned, and with what is left released unpaid the consignment is gone", () => {
    const market = marketWithConsignment();

    expect(claimConsignedSold(market, BEER, 30)).toBe(30);
    expect(releaseConsignedUnpaid(market, BEER, 50)).toBe(10);

    expect(market.marketTreasury!.craftConsigned![BEER]).toBeUndefined();
    const claims = craftClaims(market.marketTreasury!);
    expect((claims?.[2]?.[BEER]?.[0] ?? 0) + (claims?.[3]?.[BEER]?.[0] ?? 0)).toBeCloseTo(30);
  });
});
