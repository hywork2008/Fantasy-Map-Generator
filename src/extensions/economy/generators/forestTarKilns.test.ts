import { describe, expect, it } from "vitest";
import { canopyCode } from "../../../types/biomeAttributes";
import { getForestTarLots, getPineShare, getTarKilnCapacity, TAR_KILN_HOUSEHOLD_SIZE } from "./forestTarKilns";
import { TAR_WOOD_PER_LOT } from "./woodRecipeContracts";

const biomesData = {
  keys: ["marine", "taiga", "temperateDeciduousForest", "centralEuropeanGreatForest", "grassland"],
  tags: [[], ["forest"], ["forest"], ["forest"], []]
} as never;

const base = { capacityLots: 10, targetStock: 6, stock: 1, transportShortfall: 0, treasury: 100, tarPrice: 2 };

describe("forest tar kilns", () => {
  it("burns tar in pine forest only, mixed forest counting half", () => {
    const canopy = Uint8Array.from(["conifer", "mixed", "broadleaf", "none"].map(key => canopyCode(key as never)));
    const withCanopy = { canopy, biomeCode: Uint8Array.from([1, 1, 1, 1]) };
    expect([0, 1, 2, 3].map(cellId => getPineShare(withCanopy, biomesData, cellId))).toEqual([1, 0.5, 0, 0]);
    // A saved map without the canopy layer reads it from the biome key; land without forest burns none.
    const fromBiome = { biomeCode: Uint8Array.from([1, 2, 3, 4]) };
    expect([0, 1, 2, 3].map(cellId => getPineShare(fromBiome, biomesData, cellId))).toEqual([1, 0, 0.5, 0]);
  });

  it("caps a month's tar at the farm households' yearly barrels and the wood they may fell", () => {
    const people = TAR_KILN_HOUSEHOLD_SIZE * 12;
    expect(getTarKilnCapacity(people, 10, Infinity)).toBe(10);
    expect(getTarKilnCapacity(people, 10, 3 * TAR_WOOD_PER_LOT)).toBeCloseTo(3);
    expect(getTarKilnCapacity(0, 10, Infinity)).toBe(0);
  });

  it("burns up to the stock target plus the river craft's shortfall, within capacity and the treasury", () => {
    expect(getForestTarLots(base)).toBe(5);
    expect(getForestTarLots({ ...base, transportShortfall: 2 })).toBe(7);
    expect(getForestTarLots({ ...base, stock: 9, transportShortfall: 2 })).toBe(2);
    expect(getForestTarLots({ ...base, transportShortfall: 20 })).toBe(10);
    expect(getForestTarLots({ ...base, treasury: 6 })).toBe(3);
    expect(getForestTarLots({ ...base, tarPrice: 0 })).toBe(0);
  });
});
