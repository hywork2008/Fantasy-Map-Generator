import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { setMarketSettings } from "@/simulation/marketSettings";
import { setTestSettings } from "@/test-support/settings";
import type { PackedGraph } from "@/types/PackedGraph";
import { simulateDemographics } from "./demography-simulator";
import { resetPopulationLossTracker } from "./populationLossTracker";
import { setTownVitalObserver } from "./townVitalObserver";

/**
 * Cold mortality driven by burg.coldExposure — a town that cannot buy or find its fuel.
 * Design: docs/plan/farm-labour-calibration.md §23.
 */
function baseBurgDemographics() {
  return {
    // Generous capacity so roomForGrowth stays >= 0 — isolates cold mortality from starvation.
    capacity: 100_000,
    effectiveCapacity: 100_000,
    children: 200,
    maleAdults: 300,
    femaleAdults: 400,
    elders: 100
  };
}

function makeWorld(coldExposure: number | undefined): PackedGraph {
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
        coldExposure,
        demographics: baseBurgDemographics()
      }
    ],
    states: [undefined, { i: 1, name: "A" }]
  } as unknown as PackedGraph;
}

describe("simulateDemographics cold mortality", () => {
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

  it("does not reduce population when coldExposure is unset or 0", () => {
    worldContext.pack = makeWorld(undefined);
    const before = worldContext.pack.burgs[1]!.population!;
    simulateDemographics(1 / 12);
    expect(worldContext.pack.burgs[1]!.population).toBeCloseTo(before, 5);

    worldContext.pack = makeWorld(0);
    simulateDemographics(1 / 12);
    expect(worldContext.pack.burgs[1]!.population).toBeCloseTo(before, 5);
  });

  it("kills the old first, then children, and few working adults", () => {
    worldContext.pack = makeWorld(0);
    simulateDemographics(1 / 12);
    const warm = { ...worldContext.pack.burgs[1]!.demographics! };
    worldContext.pack = makeWorld(1);
    simulateDemographics(1 / 12);
    const cold = worldContext.pack.burgs[1]!.demographics!;

    // One fully unheated month at 0 °C at the default 0.1 a year, half that for children, a tenth for adults.
    expect(1 - cold.elders / warm.elders).toBeCloseTo(0.1 / 12, 5);
    expect(1 - cold.children / warm.children).toBeCloseTo(0.05 / 12, 5);
    expect(1 - cold.maleAdults / warm.maleAdults).toBeCloseTo(0.01 / 12, 5);
  });

  it("turns the deaths of cold off at a rate of 0", () => {
    setMarketSettings({ coldElderDeathRate: 0 });
    try {
      worldContext.pack = makeWorld(1);
      simulateDemographics(1 / 12);
      expect(worldContext.pack.burgs[1]!.population).toBeCloseTo(1000, 5);
    } finally {
      setMarketSettings({ coldElderDeathRate: 0.1 });
    }
  });

  it("kills more in a weak town than hunger and cold do apart, and births do not make up for it", () => {
    setTestSettings({ demographicBirthRate: 0, demographicChildMortalityRate: 0.2 });
    const left = (cold: number, reserve: number | undefined) => {
      worldContext.pack = makeWorld(cold);
      worldContext.pack.burgs[1]!.bodyReserve = reserve;
      simulateDemographics(1 / 12);
      return worldContext.pack.burgs[1]!.population!;
    };
    const well = left(0, undefined);
    expect(left(0, 1)).toBe(well);
    expect(left(1, 1)).toBe(left(1, undefined));
    const lostToCold = well - left(1, 1);
    const lostToWeakness = well - left(0, 0);
    expect(lostToWeakness).toBeGreaterThan(0);
    expect(well - left(1, 0)).toBeGreaterThan((lostToCold + lostToWeakness) * 1.2);
  });

  it("reports every town death once, by reason, in people", () => {
    worldContext.pack = makeWorld(1);
    const burg = worldContext.pack.burgs[1]!;
    burg.foodSecurity = 0.4;
    burg.waterSecurity = 10;
    burg.bodyReserve = 0.5;
    setTestSettings({ demographicBirthRate: 0, demographicChildMortalityRate: 0.2 });
    worldContext.populationRate = 500;
    const seen: Record<string, number> = {};
    setTownVitalObserver((burgId, reason, people) => {
      expect(burgId).toBe(1);
      seen[reason] = (seen[reason] ?? 0) + people;
    });
    try {
      simulateDemographics(1 / 12);
    } finally {
      setTownVitalObserver(null);
    }
    expect(seen.hunger).toBeGreaterThan(0);
    expect(seen.cold).toBeGreaterThan(0);
    expect(seen.water).toBeGreaterThan(0);
    // Half starved, at the default 2 for a starved town: half as many again of each.
    expect(seen.coldWeak).toBeCloseTo(seen.cold / 2, 6);
    expect(seen.waterWeak).toBeCloseTo(seen.water / 2, 6);
    expect(seen.childhoodWeak).toBeCloseTo(seen.childhood / 2, 6);
    const { birth = 0, birthForgone: _forgone, ...deaths } = seen;
    const died = Object.values(deaths).reduce((sum, people) => sum + people, 0);
    expect(died - birth).toBeCloseTo((1000 - burg.population!) * 500 * (worldContext.urbanization || 1), 3);
  });
});
