import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import {
  getArcherLevyShare,
  resetTechnologyProgress,
  seedTechnologyStartProfile
} from "@/generators/technologyProgress";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { getLaborPointsPerLotAtDefaultRate } from "./craftDemandCalibration";
import { getFirearmAmmunitionPerPoint, getFirearmGoodName, getFirearmLotsPerPoint } from "./firearmSupply";
import { getCatalogueRows, isGoodEnabled } from "./goods-generator";

const { options, pack, populationRate } = worldContext;

/** A map with one State, its technologies those of the year. */
function mapOf(economyRegionProfile: EconomyRegionProfile, historicalPeriod: HistoricalPeriod, year: number) {
  worldContext.options = { economyRegionProfile, historicalPeriod, year, gunpowderEraEnabled: true } as typeof options;
  worldContext.pack = { states: [{ i: 0 }, { i: 1, name: "Kai" }], cultures: [] } as unknown as typeof pack;
  worldContext.populationRate = 1000;
  simulationContext.currentYear = year;
  resetTechnologyProgress();
  seedTechnologyStartProfile(year);
}

beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
afterEach(() => {
  clearEconomyContext();
  worldContext.options = options;
  worldContext.pack = pack;
  worldContext.populationRate = populationRate;
  resetTechnologyProgress();
});

describe("guns in Japan (docs/plan/technology-path-japan.md §4.5)", () => {
  it("has matchlocks from the 1550s, muskets from the steam era, and neither before", () => {
    const enabled = () =>
      ["Matchlock", "Muskets", "Gunpowder", "Sulfur"].filter(name =>
        isGoodEnabled({ name, requiredTechnology: undefined })
      );
    mapOf("japanSengoku", "ageOfExploration", 1500);
    expect(enabled()).toEqual(["Sulfur"]);
    mapOf("japanSengoku", "ageOfExploration", 1580);
    expect(enabled()).toEqual(["Matchlock", "Gunpowder", "Sulfur"]);
    expect(getFirearmGoodName()).toBe("Matchlock");
    mapOf("japanSengoku", "steamEra", 1865);
    expect(enabled()).toContain("Muskets");
    expect(getFirearmGoodName()).toBe("Muskets");
  });

  it("counts a gun a soldier there, and leaves Europe's count as it was", () => {
    mapOf("japanSengoku", "maritimeEra", 1600);
    expect(getFirearmLotsPerPoint()).toBe(10);
    expect(getFirearmAmmunitionPerPoint()!.shot).toBe(1);
    mapOf("europe1300", "maritimeEra", 1600);
    expect(getFirearmGoodName()).toBe("Muskets");
    expect(getFirearmLotsPerPoint()).toBe(1);
    expect(getFirearmAmmunitionPerPoint()).toBeUndefined();
    expect(getArcherLevyShare(1)).toBe(1);
  });

  it("levies fewer archers as guns spread", () => {
    const shares = [1550, 1580, 1600].map(year => {
      mapOf("japanSengoku", "ageOfExploration", year);
      return getArcherLevyShare(1);
    });
    expect(shares[0]).toBe(1);
    expect(shares[1]).toBeCloseTo(0.4, 9);
    expect(shares[2]).toBeCloseTo(0.2, 9);
  });

  it("prices guns, saltpeter, powder and shot at their materials and labour", () => {
    mapOf("japanSengoku", "maritimeEra", 1600);
    const rows = getCatalogueRows("japanSengoku");
    const priceOf = (name: string) => rows.find(good => good.name === name)!.value;
    // A day of a town's craftsman is 5.9 kg of rice; a point of labour is 20,000 days.
    const dayValue = 5.9 / 465;
    for (const name of ["Matchlock", "Saltpeter", "Gunpowder", "Bullets"]) {
      const materials = Object.entries(rows.find(good => good.name === name)!.recipes![0]).reduce(
        (sum, [ingredient, units]) => sum + units * priceOf(ingredient),
        0
      );
      const cost = materials + getLaborPointsPerLotAtDefaultRate(name)! * 20_000 * dayValue;
      expect(cost / priceOf(name)).toBeGreaterThan(0.8);
      expect(cost / priceOf(name)).toBeLessThan(0.9);
    }
  });
});
