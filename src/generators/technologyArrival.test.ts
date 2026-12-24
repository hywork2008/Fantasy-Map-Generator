import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { TECHNOLOGY_PATHS } from "@/data/technologyPaths";
import { setTechnologyArrivalsEnabled, setTechnologyArrivalYears } from "@/simulation/technologyArrivalSettings";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { rearmArchersAnnual } from "./rearmament";
import {
  getTechnologyStage,
  resetTechnologyProgress,
  seedTechnologyStartProfile,
  settleTechnologyAnnual
} from "./technologyProgress";

const { options, pack } = worldContext;

/** Three States in a row, the first with a port, each with a regiment of 1,000 archers. */
function startIn(year: number, economyRegionProfile: EconomyRegionProfile = "japanSengoku") {
  worldContext.options = {
    economyRegionProfile,
    historicalPeriod: "ageOfExploration",
    year,
    gunpowderEraEnabled: true,
    military: [
      { name: "archers", rural: 0.12, urban: 0.2 },
      {
        name: "musketeers",
        rural: 0.1,
        urban: 0.08,
        requiresTechnology: { id: "massFirearms", minimum: "demonstrated" }
      }
    ]
  } as unknown as typeof options;
  const state = (i: number, neighbors: number[]) => ({
    i,
    name: `State ${i}`,
    neighbors,
    military: [{ i: 0, u: { archers: 1000 }, a: 1000, t: 1000 }]
  });
  worldContext.pack = {
    cells: { i: [] },
    states: [{ i: 0 }, state(1, [2]), state(2, [1, 3]), state(3, [2])],
    burgs: [0, { i: 1, state: 1, port: 1, population: 1 }],
    cultures: []
  } as unknown as typeof pack;
  simulationContext.currentYear = year;
  resetTechnologyProgress();
  seedTechnologyStartProfile(year);
}

function runTo(year: number) {
  while (simulationContext.currentYear < year) {
    simulationContext.currentYear++;
    settleTechnologyAnnual(simulationContext.currentYear);
    rearmArchersAnnual();
  }
}
const guns = () => [1, 2, 3].map(id => getTechnologyStage("massFirearms", id));
const gunners = () => [1, 2, 3].map(id => Math.round(worldContext.pack.states[id].military![0].u.musketeers ?? 0));

describe("knowledge from abroad (docs/plan/technology-path-japan.md §4.4)", () => {
  beforeEach(() => {
    simulationContext.worldSettings = {};
  });
  afterEach(() => {
    worldContext.options = options;
    worldContext.pack = pack;
    delete simulationContext.worldSettings;
    resetTechnologyProgress();
  });

  it("brings guns to the port in 1543 and inland three years a border later", () => {
    startIn(1530);
    runTo(1542);
    expect(guns()).toEqual(["locked", "locked", "locked"]);
    runTo(1543);
    expect(guns()).toEqual(["known", "locked", "locked"]);
    runTo(1549);
    expect(guns()).toEqual(["known", "known", "known"]);
    runTo(1558);
    expect(guns()).toEqual(["demonstrated", "demonstrated", "known"]);
  });

  it("has archers take up guns year by year, the regiments' numbers unchanged", () => {
    startIn(1530);
    runTo(1554);
    expect(gunners()).toEqual([0, 0, 0]);
    runTo(1555);
    const [first] = gunners();
    expect(first).toBeGreaterThan(0);
    runTo(1630);
    for (const id of [1, 2, 3]) {
      const { archers, musketeers } = worldContext.pack.states[id].military![0].u;
      expect(archers + musketeers).toBeCloseTo(1000, 6);
      // A new levy of 1600 has 0.1 : 0.12 x 0.2, some 81% guns.
      expect(musketeers).toBeGreaterThan(780);
      expect(musketeers).toBeLessThan(810);
    }
  });

  it("can be switched off, and spreads at the set pace", () => {
    startIn(1530);
    setTechnologyArrivalsEnabled(false);
    runTo(1560);
    expect(guns()).toEqual(["locked", "locked", "locked"]);

    startIn(1530);
    setTechnologyArrivalsEnabled(true);
    setTechnologyArrivalYears(0);
    runTo(1543);
    expect(guns()).toEqual(["known", "known", "known"]);
  });

  it("does not bring back on a later map what going abroad was forbidden for", () => {
    startIn(1700);
    runTo(1705);
    expect(getTechnologyStage("oceanNavigation", 1)).toBe("known");
    // A map that ran through the red-seal years keeps what it learned.
    startIn(1600);
    runTo(1640);
    expect(getTechnologyStage("oceanNavigation", 1)).toBe("demonstrated");
  });

  it("leaves a map without a course of its own alone", () => {
    startIn(1530, "europe1300");
    const before = guns();
    runTo(1545);
    expect(guns()).toEqual(before);
    expect(gunners()).toEqual([0, 0, 0]);
  });

  it("dates only technologies the timelines have, from one of their years", () => {
    const { fromAbroad, timelines } = TECHNOLOGY_PATHS.japanSengoku!;
    for (const [id, since] of Object.entries(fromAbroad))
      expect(timelines[id]?.some(([year]) => year === since)).toBe(true);
  });
});
