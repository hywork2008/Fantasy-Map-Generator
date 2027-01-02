import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { setTestSettings } from "@/test-support/settings";
import type { PackedGraph } from "@/types/PackedGraph";
import { simulateDemographics } from "./demography-simulator";
import { getDeathsByState, resetPopulationLossTracker } from "./populationLossTracker";
import { waterborneDeathRatePerYear } from "./waterborneMortality";

/**
 * Epidemic mortality driven by burg.waterSecurity — independent of food supply/roomForGrowth.
 * Design: docs/plan/epidemic-cholera-and-water-security.md §3.3.
 */
function baseBurgDemographics() {
  return {
    // Generous capacity so roomForGrowth stays >= 0 — isolates epidemic mortality from starvation.
    capacity: 100_000,
    effectiveCapacity: 100_000,
    children: 200,
    maleAdults: 300,
    femaleAdults: 400,
    elders: 100
  };
}

function makeWorld(waterSecurity: number | undefined): PackedGraph {
  return {
    cells: {
      i: [],
      pop: [],
      children: [],
      maleAdults: [],
      femaleAdults: [],
      elders: [],
      capacity: [],
      state: [],
      h: [],
      s: [],
      r: [],
      c: []
    },
    burgs: [
      { i: 0, removed: 1 },
      {
        i: 1,
        cell: 0,
        x: 0,
        y: 0,
        removed: 0,
        population: 1000,
        group: "town",
        state: 1,
        waterSecurity,
        demographics: baseBurgDemographics()
      }
    ],
    states: [undefined, { i: 1, name: "A" }]
  } as unknown as PackedGraph;
}

describe("simulateDemographics epidemic mortality", () => {
  beforeEach(() => {
    setTestSettings({
      demographicBirthRate: 0,
      demographicChildMortalityRate: 0
    });
    worldContext.populationRate = 1;
    resetPopulationLossTracker();
  });

  afterEach(() => {
    setTestSettings({ demographicBirthRate: 0.25, demographicChildMortalityRate: 0 });
  });

  it("does not reduce population when waterSecurity is unset (Economy off)", () => {
    worldContext.pack = makeWorld(undefined);
    const before = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    expect(worldContext.pack.burgs[1]!.population).toBe(before);
  });

  it("does not reduce population when the water is safe", () => {
    worldContext.pack = makeWorld(80);
    const before = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    expect(worldContext.pack.burgs[1]!.population).toBe(before);
  });

  it("keeps water-borne deaths in the historical range and without a sudden end", () => {
    // docs/data/urban-water-mortality-historical/README.md §4: 0.1-0.5% a year in a polluted great
    // town, a few per cent at most when the supply collapses.
    expect(waterborneDeathRatePerYear(33)).toBeGreaterThan(0.001);
    expect(waterborneDeathRatePerYear(33)).toBeLessThan(0.005);
    expect(waterborneDeathRatePerYear(0)).toBeCloseTo(0.03);
    expect(waterborneDeathRatePerYear(55)).toBeGreaterThan(0);
    for (let score = 0; score < 100; score++) {
      const step = waterborneDeathRatePerYear(score) - waterborneDeathRatePerYear(score + 1);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.002);
    }
  });

  it("reduces population as waterSecurity falls, worse water costing more", () => {
    worldContext.pack = makeWorld(40);
    const beforeModerate = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    const afterModerate = worldContext.pack.burgs[1]!.population!;
    expect(afterModerate).toBeLessThan(beforeModerate);
    const moderateLoss = beforeModerate - afterModerate;

    worldContext.pack = makeWorld(0);
    const beforeCollapsed = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    const afterCollapsed = worldContext.pack.burgs[1]!.population!;
    const collapsedLoss = beforeCollapsed - afterCollapsed;

    expect(collapsedLoss).toBeGreaterThan(moderateLoss);
  });

  it("records the loss under the 'disease' cause, not 'famine'", () => {
    worldContext.pack = makeWorld(0);
    simulateDemographics(1);

    const totals = getDeathsByState("day").get(1);
    expect(totals?.disease).toBeGreaterThan(0);
    expect(totals?.famine).toBe(0);
  });

  it("applies regardless of food supply — a well-fed, growing town still loses residents", () => {
    setTestSettings({ demographicBirthRate: 0.25, demographicChildMortalityRate: 0 });
    const populationAfterYear = (waterSecurity: number) => {
      worldContext.pack = makeWorld(waterSecurity); // plenty of capacity headroom (roomForGrowth > 0)
      simulateDemographics(1);
      return worldContext.pack.burgs[1]!.population!;
    };
    expect(populationAfterYear(0) / populationAfterYear(80)).toBeCloseTo(0.97, 5);
  });

  it("takes the yearly birth deficit of a great town off its births, never below none", () => {
    setTestSettings({ demographicBirthRate: 0.25, demographicChildMortalityRate: 0 });
    const childrenAfterYear = (birthDeficitRate?: number) => {
      worldContext.pack = makeWorld(80);
      worldContext.pack.burgs[1]!.birthDeficitRate = birthDeficitRate;
      simulateDemographics(1);
      return worldContext.pack.burgs[1]!.demographics!.children;
    };
    // The year's elder deaths come first, so the share is of slightly fewer than 1000 people.
    expect(childrenAfterYear() - childrenAfterYear(0.005)).toBeGreaterThan(4.5);
    expect(childrenAfterYear() - childrenAfterYear(0.005)).toBeLessThanOrEqual(5);
    expect(childrenAfterYear(1)).toBeGreaterThan(0);
  });
});
