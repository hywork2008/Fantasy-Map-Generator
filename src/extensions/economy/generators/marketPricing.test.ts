import { describe, expect, it } from "vitest";
import { customerBuyPrice, isPricedByHouseholdDemand } from "./marketPricing";
import { Markets } from "./markets-generator";

describe("customer prices (docs/plan/bulk-building-materials-1300.md §9, Decision 10A)", () => {
  it("keeps a price on a good worth less than a cent", () => {
    expect(customerBuyPrice(0.0043)).toBe(0.0047);
    expect(Markets.customerSellPrice(0.0043)).toBe(0.0039);
  });
});

it("does not let a sale push the price of the towns' Brick, Clay and Stone", () => {
  expect(isPricedByHouseholdDemand({ name: "Brick" })).toBe(true);
  expect(isPricedByHouseholdDemand({ name: "Clay" })).toBe(true);
  expect(isPricedByHouseholdDemand({ name: "Stone" })).toBe(true);
  expect(isPricedByHouseholdDemand({ name: "Marble" })).toBe(false);
});
