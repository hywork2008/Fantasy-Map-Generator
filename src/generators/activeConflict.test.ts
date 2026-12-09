import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { isStateInActiveConflict } from "./activeConflict";

describe("isStateInActiveConflict", () => {
  const originalOptions = worldContext.options;
  const originalExtensions = simulationContext.extensions;
  const originalGoals = simulationContext.strategicGoals;

  beforeEach(() => {
    simulationContext.extensions = {};
    simulationContext.strategicGoals = {};
  });

  afterEach(() => {
    worldContext.options = originalOptions;
    simulationContext.extensions = originalExtensions;
    simulationContext.strategicGoals = originalGoals;
  });

  it("does not treat a player-directed diplomatic Enemy relation as an active conflict", () => {
    worldContext.options = { conflictAutonomy: "playerDirected" } as typeof worldContext.options;

    expect(isStateInActiveConflict(1)).toBe(false);
  });

  it("treats no state as in conflict in peace mode, even with a player authorization", () => {
    worldContext.options = { conflictAutonomy: "peace" } as typeof worldContext.options;
    simulationContext.extensions = { nobility: { conflictAuthorizationsByState: { 1: { 2: { origin: "player" } } } } };

    expect(isStateInActiveConflict(1)).toBe(false);
  });

  it("recognizes a player-directed conflict only after player authorization", () => {
    worldContext.options = { conflictAutonomy: "playerDirected" } as typeof worldContext.options;
    simulationContext.extensions = {
      nobility: {
        conflictAuthorizationsByState: {
          1: { 2: { origin: "player" } }
        }
      }
    };

    expect(isStateInActiveConflict(1)).toBe(true);
    expect(isStateInActiveConflict(2)).toBe(true);
  });

  it("recognizes an autonomous conflict only once a committed goal has troops on it", () => {
    const originalPack = worldContext.pack;
    onTestFinished(() => {
      worldContext.pack = originalPack;
    });
    const regiment = { a: 100 } as { a: number; goalTargetBurg?: number; destinationCell?: number };
    worldContext.pack = {
      ...originalPack,
      states: [{ i: 0 }, { i: 1, military: [regiment] }, { i: 2, military: [] }],
      burgs: [{ i: 0 }, { i: 1 }, { i: 2, cell: 7, state: 2 }]
    } as unknown as typeof worldContext.pack;
    worldContext.options = { conflictAutonomy: "autonomous" } as typeof worldContext.options;
    simulationContext.strategicGoals = {
      1: [
        {
          targetBurg: 2,
          targetState: 2,
          type: "siege",
          tension: 99,
          expectedCasualties: "low",
          justification: "test",
          requiredAttackForce: 1
        }
      ]
    };

    regiment.destinationCell = 7;
    expect(isStateInActiveConflict(1)).toBe(false);
    simulationContext.strategicGoals[1][0].tension = 100;
    expect(isStateInActiveConflict(1)).toBe(true);
    expect(isStateInActiveConflict(2)).toBe(true);

    // Committed, but no one sent: not yet at war (war-status-review.md §13).
    regiment.destinationCell = undefined;
    expect(isStateInActiveConflict(1)).toBe(false);
    expect(isStateInActiveConflict(2)).toBe(false);
    regiment.goalTargetBurg = 2;
    expect(isStateInActiveConflict(2)).toBe(true);
    regiment.a = 0;
    expect(isStateInActiveConflict(1)).toBe(false);
  });
});
