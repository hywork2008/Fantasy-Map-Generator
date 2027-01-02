import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { setTestSettings } from "@/test-support/settings";
import type { PackedGraph } from "@/types/PackedGraph";
import { simulateDemographics } from "./demography-simulator";
import { registerRuralHungerProvider, unregisterRuralHungerProvider } from "./hungerDeaths";
import { getDeathsByState, resetPopulationLossTracker } from "./populationLossTracker";
import { setRuralVitalObserver } from "./ruralVitalObserver";

/**
 * Deaths of long hunger from burg.bodyReserve below 0 and births cut by burg.foodSecurity — independent of
 * roomForGrowth / carrying-capacity starvation. Design: docs/plan/great-famine-mortality.md §4.4.
 */
function baseBurgDemographics() {
  return {
    // Generous capacity so roomForGrowth stays >= 0 — isolates ledger famine from overcap starvation.
    capacity: 100_000,
    effectiveCapacity: 100_000,
    children: 200,
    maleAdults: 300,
    femaleAdults: 400,
    elders: 100
  };
}

function makeWorld(foodSecurity: number | undefined, bodyReserve?: number): PackedGraph {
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
        foodSecurity,
        bodyReserve,
        demographics: baseBurgDemographics()
      }
    ],
    states: [undefined, { i: 1, name: "A" }]
  } as unknown as PackedGraph;
}

describe("simulateDemographics food-security famine", () => {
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

  it("spreads the refugees' sickness among the townspeople, twice as much among the starved", () => {
    const lost = (refugeeCrowding: number, reserve: number) => {
      const left = (crowding?: number) => {
        worldContext.pack = makeWorld(1, reserve);
        worldContext.pack.burgs[1]!.refugeeCrowding = crowding;
        simulateDemographics(1 / 12);
        return worldContext.pack.burgs[1]!.population!;
      };
      return 1 - left(refugeeCrowding) / left();
    };
    const { refugeeSicknessRate, weaknessDeathMultiple } = getMarketSettings();
    expect(lost(0.5, 1)).toBeCloseTo((0.5 * refugeeSicknessRate) / 12, 6);
    expect(lost(3, 0)).toBeCloseTo((weaknessDeathMultiple * refugeeSicknessRate) / 12, 6);
  });

  it("starves only the townspeople who live by the day when the others are fed", () => {
    const left = (poorBodyReserve: number | undefined) => {
      worldContext.pack = makeWorld(1, 1);
      worldContext.pack.burgs[1]!.poorBodyReserve = poorBodyReserve;
      simulateDemographics(1 / 12);
      return worldContext.pack.burgs[1]!.population!;
    };
    const fed = left(undefined);
    expect(left(-3)).toBe(fed);
    setMarketSettings({ townPoorShare: 0.5 });
    expect(left(-3) / fed).toBeCloseTo(1 - (0.5 * getMarketSettings().hungerDeathRate) / 12, 6);
    setMarketSettings({ townPoorShare: 0 });
  });

  it("does not reduce population when foodSecurity is unset (Economy off)", () => {
    worldContext.pack = makeWorld(undefined);
    const before = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    expect(worldContext.pack.burgs[1]!.population).toBe(before);
  });

  it("does not reduce population when foodSecurity is fully secure", () => {
    worldContext.pack = makeWorld(1);
    const beforeFed = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    expect(worldContext.pack.burgs[1]!.population).toBeCloseTo(beforeFed, 5);
  });

  it("does not record famine deaths until the body reserve has been spent for a while", () => {
    worldContext.pack = makeWorld(0.6, -0.7);
    simulateDemographics(1);
    expect(getDeathsByState("day").get(1)?.famine ?? 0).toBe(0);
  });

  it("kills more the longer hunger goes on after the reserve is spent", () => {
    worldContext.pack = makeWorld(0.6, -2);
    const beforeModerate = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    const afterModerate = worldContext.pack.burgs[1]!.population!;
    expect(afterModerate).toBeLessThan(beforeModerate);
    const moderateLoss = beforeModerate - afterModerate;

    worldContext.pack = makeWorld(0, -3);
    const beforeCollapsed = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    const afterCollapsed = worldContext.pack.burgs[1]!.population!;
    const collapsedLoss = beforeCollapsed - afterCollapsed;

    expect(collapsedLoss).toBeGreaterThan(moderateLoss);
  });

  it("records the loss under the 'famine' cause, not 'disease'", () => {
    worldContext.pack = makeWorld(0, -3);
    simulateDemographics(1);

    const totals = getDeathsByState("day").get(1);
    expect(totals?.famine).toBeGreaterThan(0);
    expect(totals?.disease).toBe(0);
  });

  it("applies regardless of housing headroom — a well-housed, growing town still loses residents", () => {
    setTestSettings({ demographicBirthRate: 0.25, demographicChildMortalityRate: 0 });
    worldContext.pack = makeWorld(0, -3);
    const before = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1);
    expect(worldContext.pack.burgs[1]!.population).toBeLessThan(before);
  });

  it("cuts births before deaths: foodSecurity in the birth-only band grows slower without famine deaths", () => {
    setTestSettings({ demographicBirthRate: 0.25, demographicChildMortalityRate: 0 });

    worldContext.pack = makeWorld(1);
    simulateDemographics(1);
    const childrenFed = worldContext.pack.burgs[1]!.demographics!.children;

    worldContext.pack = makeWorld(0.9);
    simulateDemographics(1);
    const childrenStressed = worldContext.pack.burgs[1]!.demographics!.children;

    expect(childrenStressed).toBeLessThan(childrenFed);
    expect(getDeathsByState("day").get(1)?.famine ?? 0).toBe(0);
  });

  it("shrinks a megacity cut off from food over several years, while a fed city of the same size grows", () => {
    setTestSettings({ demographicBirthRate: 0.25, demographicChildMortalityRate: 0 });

    worldContext.pack = makeWorld(1);
    const fedStart = worldContext.pack.burgs[1]!.population!;
    for (let year = 0; year < 5; year++) simulateDemographics(1);
    const fedAfter = worldContext.pack.burgs[1]!.population!;

    worldContext.pack = makeWorld(0, -3);
    resetPopulationLossTracker();
    const cutOffStart = worldContext.pack.burgs[1]!.population!;
    for (let year = 0; year < 5; year++) simulateDemographics(1);
    const cutOffAfter = worldContext.pack.burgs[1]!.population!;

    expect(fedAfter).toBeGreaterThan(fedStart);
    expect(cutOffAfter).toBeLessThan(cutOffStart);
    expect(cutOffAfter).toBeLessThan(cutOffStart * 0.75);
  });

  it("kills the hungry of the countryside by group, and none without a provider", () => {
    const makeCell = () =>
      ({
        ...makeWorld(1),
        cells: {
          i: [0],
          pop: [100],
          children: [40],
          maleAdults: [25],
          femaleAdults: [25],
          elders: [10],
          capacity: [1000],
          state: [1],
          h: [25],
          s: [1],
          r: [0],
          c: [[]]
        }
      }) as unknown as PackedGraph;
    const left = () => {
      worldContext.pack = makeCell();
      simulateDemographics(1 / 12);
      return worldContext.pack.cells.pop[0];
    };
    const fed = left();
    const provider = () => [
      { share: 0.5, bodyReserve: 1 },
      { share: 0.5, bodyReserve: -3 }
    ];
    registerRuralHungerProvider(provider);
    const seen: Record<string, number> = {};
    setRuralVitalObserver((_cell, reason, people) => {
      seen[reason] = (seen[reason] ?? 0) + people;
    });
    try {
      // Half the people at the full yearly rate, for a month.
      expect(left() / fed).toBeCloseTo(1 - (0.5 * getMarketSettings().hungerDeathRate) / 12, 6);
      expect(seen.hunger).toBeCloseTo(fed - worldContext.pack.cells.pop[0], 6);
    } finally {
      unregisterRuralHungerProvider(provider);
      setRuralVitalObserver(null);
    }
    expect(left()).toBe(fed);
  });
});
