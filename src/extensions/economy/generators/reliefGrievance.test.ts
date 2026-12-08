import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { RELIEF_GRIEVANCE_MONTHS } from "./burgDiscontent";
import {
  clearBurgHinterlands,
  getBurgHinterlands,
  getReliefGrievanceReference,
  getReliefGrievanceValue,
  settleStateReliefGrievance
} from "./reliefGrievance";

const outcome = { remission: 0, alms: 0, grain: 0, grainDelivered: 0, coverage: 0, foodStress: 0.4 };

describe("reliefGrievance", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    clearBurgHinterlands();
    worldContext.options = { year: 1000, historicalPeriod: "highMedieval" } as typeof worldContext.options;
    // A row of 6 cells: 0-3 State 1 (town 1 at cell 0, town 2 at cell 3), 4 sea, 5 State 1 cut off by it.
    worldContext.pack = {
      cells: {
        i: [0, 1, 2, 3, 4, 5],
        h: [30, 30, 30, 30, 10, 30],
        c: [[1], [0, 2], [1, 3], [2, 4], [3, 5], [4]],
        state: [1, 1, 1, 1, 0, 1],
        pop: [1, 1, 1, 1, 0, 1]
      },
      burgs: [{ i: 0 }, { i: 1, cell: 0, state: 1, population: 1 }, { i: 2, cell: 3, state: 1, population: 1 }],
      states: [{ i: 0 }, { i: 1, form: "Monarchy", rural: 5, urban: 2 }]
    } as unknown as PackedGraph;
  });

  afterEach(() => clearEconomyContext());

  it("scales the gap between expected and received relief and ignores a surplus", () => {
    const reference = getReliefGrievanceReference();
    expect(getReliefGrievanceValue(reference / 2, 0)).toBeCloseTo(0.5, 3);
    expect(getReliefGrievanceValue(reference, 2 * reference)).toBe(0);
    expect(getReliefGrievanceValue(0, 0)).toBe(0);
    expect(getReliefGrievanceValue(1, 0)).toBe(1);
  });

  it("gives each land cell of a State to its nearest town over the State's own land", () => {
    expect([...getBurgHinterlands()]).toEqual([1, 1, 2, 2, 0, 0]);
  });

  it("sets every town of a stricken State from the State's coverage, and none outside a famine", () => {
    const state = worldContext.pack.states[1];
    state.reliefCoverage = 0.02 * getReliefGrievanceReference();
    settleStateReliefGrievance(state, "calm", 0.4, outcome);
    expect(worldContext.pack.burgs[1].reliefGrievance).toBeUndefined();

    settleStateReliefGrievance(state, "severe", 0.4, outcome);
    // Monarchy 0.5 x base cover x high medieval 1.
    const value = getReliefGrievanceValue(0.5 * getReliefGrievanceReference(), 0.02 * getReliefGrievanceReference());
    expect(worldContext.pack.burgs[1].reliefGrievance).toEqual({ value, months: RELIEF_GRIEVANCE_MONTHS });
    expect(worldContext.pack.burgs[2].reliefGrievance).toEqual({ value, months: RELIEF_GRIEVANCE_MONTHS });
  });

  it("measures a Union town by town against what each paid", () => {
    const state = worldContext.pack.states[1];
    state.form = "Union";
    settleStateReliefGrievance(state, "severe", 0.4, { ...outcome, paidByTown: new Map([[1, 1e9]]) });
    expect(worldContext.pack.burgs[1].reliefGrievance).toBeUndefined();
    expect(worldContext.pack.burgs[2].reliefGrievance?.value).toBeGreaterThan(0);
  });
});
