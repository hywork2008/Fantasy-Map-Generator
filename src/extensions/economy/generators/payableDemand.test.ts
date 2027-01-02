import { describe, expect, it } from "vitest";
import type { Market } from "./marketTypes";
import { getPayableShare, recordPayableShare } from "./payableDemand";

describe("payableDemand", () => {
  it("keeps the share last paid for while the shelf is empty, and rises again with the purse", () => {
    const market = { i: 1 } as unknown as Market;
    expect(getPayableShare(market, 7)).toBe(1);
    recordPayableShare(market, 7, 10, 1);
    expect(getPayableShare(market, 7)).toBe(0.1);
    recordPayableShare(market, 7, 0, 0);
    expect(getPayableShare(market, 7)).toBe(0.1);
    recordPayableShare(market, 7, 10, 10);
    expect(getPayableShare(market, 7)).toBe(1);
  });
});
