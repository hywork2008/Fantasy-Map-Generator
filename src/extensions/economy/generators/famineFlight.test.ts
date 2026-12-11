import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { setCrossBorderMigrationEnabled } from "@/simulation/famineReliefSettings";
import { getDiscontentOutflowRate } from "./burgDiscontent";
import { clearBurgHinterlands, FOREIGN_VIEW_WEIGHT } from "./burgHinterlands";
import {
  CROSSING_MAX_SHARE,
  recordCrossing,
  releaseFamineFlight,
  SPARED_NEIGHBOUR_PULL,
  splitCrossingCohort
} from "./famineFlight";
import type { MobileAdultCohort } from "./urbanLaborIntakeTypes";

const cells = () => worldContext.pack.cells as unknown as Record<string, number[]>;
const states = () => worldContext.pack.states as State[];
const burgs = () => worldContext.pack.burgs as Burg[];

describe("famineFlight", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    clearBurgHinterlands();
    setCrossBorderMigrationEnabled(true);
    worldContext.options = { year: 1000 } as typeof worldContext.options;
    // Cells 0-1 State 1 (town 1 at cell 0), cells 2-3 State 2 (town 2 at cell 3); 10 adults a cell.
    worldContext.pack = {
      cells: {
        i: [0, 1, 2, 3],
        h: [30, 30, 30, 30],
        c: [[1], [0, 2], [1, 3], [2]],
        state: [1, 1, 2, 2],
        children: [0, 0, 0, 0],
        maleAdults: [5, 5, 5, 5],
        femaleAdults: [5, 5, 5, 5],
        elders: [0, 0, 0, 0],
        pop: [10, 10, 10, 10]
      },
      burgs: [{ i: 0 }, { i: 1, cell: 0, state: 1, discontent: 100 }, { i: 2, cell: 3, state: 2 }],
      states: [{ i: 0 }, { i: 1, droughtStage: "severe", droughtSeverity: 0.4 }, { i: 2, droughtStage: "calm" }]
    } as unknown as PackedGraph;
  });

  afterEach(() => {
    setCrossBorderMigrationEnabled(true);
    clearEconomyContext();
  });

  it("takes the flight out of an aggrieved town's hinterland in severe famine only", () => {
    const queued: MobileAdultCohort[] = [];
    const rate = getDiscontentOutflowRate(100);
    expect(releaseFamineFlight(worldContext, cohort => queued.push(cohort))).toBeCloseTo(20 * rate, 6);
    expect(cells().pop[1]).toBeCloseTo(10 * (1 - rate), 6);
    expect(cells().pop[2]).toBe(10);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ originState: 1, excludeBurgId: 1 });
    expect(states()[1].emigration?.fled).toBeCloseTo(20 * rate, 3);

    states()[1].droughtStage = "active";
    expect(releaseFamineFlight(worldContext, cohort => queued.push(cohort))).toBe(0);
  });

  it("sends a share toward a neighbour spared the famine, and none with the setting off", () => {
    const cohort: MobileAdultCohort = {
      originCell: 1,
      originState: 1,
      maleAdults: 1,
      femaleAdults: 1,
      yearsSearching: 0
    };
    const [crossing, staying] = splitCrossingCohort(worldContext, cohort);
    const share = 0.4 * FOREIGN_VIEW_WEIGHT.border * SPARED_NEIGHBOUR_PULL;
    expect(crossing.destinationStateIds).toEqual([2]);
    expect(crossing.maleAdults + crossing.femaleAdults).toBeCloseTo(2 * share, 6);
    expect(staying.maleAdults + staying.femaleAdults).toBeCloseTo(2 * (1 - share), 6);

    setCrossBorderMigrationEnabled(false);
    expect(splitCrossingCohort(worldContext, cohort)).toEqual([cohort]);
  });

  it("follows the town's better-relieved foreign State, up to half of the leavers", () => {
    states()[2].droughtStage = "severe";
    burgs()[1].reliefGrievance = { value: 1, months: 6, foreignStateId: 2, foreignGap: 0.9 };
    const cohort: MobileAdultCohort = {
      originCell: 0,
      originState: 1,
      maleAdults: 2,
      femaleAdults: 2,
      yearsSearching: 0
    };
    const [crossing] = splitCrossingCohort(worldContext, cohort);
    expect(crossing.destinationStateIds).toEqual([2]);
    expect(crossing.maleAdults + crossing.femaleAdults).toBeCloseTo(4 * CROSSING_MAX_SHARE, 6);
  });

  it("counts settled crossers out of one State and into the other", () => {
    recordCrossing(worldContext, 1, 2, 3);
    recordCrossing(worldContext, 1, 1, 5);
    expect(states()[1].emigration).toMatchObject({ year: 1000, out: 3, in: 0 });
    expect(states()[2].emigration).toMatchObject({ year: 1000, out: 0, in: 3 });
  });
});
