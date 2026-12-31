import { describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import type { EconomyRegionProfile } from "@/types/economyRegion";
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

it("does not let a sale push the crops gathered once a year, priced from a year of their need", () => {
  for (const name of ["Madder", "Woad", "Indigo", "Olives", "Chestnuts", "Dates"])
    expect(isPricedByHouseholdDemand({ name })).toBe(true);
  expect(isPricedByHouseholdDemand({ name: "Kermes" })).toBe(false);
});

it("does not let a sale push bar iron and charcoal in Japan, where their stock prices them, but does in Europe", () => {
  const options = worldContext.options;
  const pricedByStock = (economyRegionProfile: EconomyRegionProfile) => {
    worldContext.options = { economyRegionProfile } as typeof options;
    return ["Iron Ingot", "Charcoal"].map(name => isPricedByHouseholdDemand({ name }));
  };
  expect(pricedByStock("japanSengoku")).toEqual([true, true]);
  expect(pricedByStock("europe1300")).toEqual([false, false]);
  worldContext.options = options;
});
