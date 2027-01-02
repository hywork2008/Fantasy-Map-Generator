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

it("does not let a sale push bar iron and charcoal in either region: their stock prices them", () => {
  const options = worldContext.options;
  for (const economyRegionProfile of ["japanSengoku", "europe1300"] as EconomyRegionProfile[]) {
    worldContext.options = { economyRegionProfile } as typeof options;
    for (const name of ["Iron Ingot", "Charcoal"]) expect(isPricedByHouseholdDemand({ name })).toBe(true);
    expect(isPricedByHouseholdDemand({ name: "Copper Ingot" })).toBe(false);
  }
  worldContext.options = options;
});

it("does not let the smiths' sales push Tools below what the towns and farms ask for them", () => {
  expect(isPricedByHouseholdDemand({ name: "Tools" })).toBe(true);
  expect(isPricedByHouseholdDemand({ name: "Nails" })).toBe(false);
});
