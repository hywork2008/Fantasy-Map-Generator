import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { startPlayerConflict } from "@/extensions/nobility/conflictDirector";
import { clearNobilityContext, initNobilityContext } from "@/extensions/nobility/nobilityContext";
import { isStateInActiveConflict } from "@/generators/activeConflict";
import "@/extensions/nobility/types";
import { StrategicPlannerGenerator } from "./strategic-planner";

/**
 * Two states share a land border (cell 0 -> state 1, cell 1 -> state 2, both on landmass 1).
 * State 2's border burg sits on cell 1. A second, distant state-2 burg (cell 2) keeps the
 * target from being treated as "cornered" (targetBurgsOnLandmass.length === 1).
 */
function makeFrontierPack(overrides: {
  defenderBurgPopulation: number;
  defenderLocalRegimentPower?: number;
  defenderBulkRegimentPower: number;
  attackerPower: number;
  fortified: boolean;
}): PackedGraph {
  const { defenderBurgPopulation, defenderLocalRegimentPower, defenderBulkRegimentPower, attackerPower, fortified } =
    overrides;

  const defenderMilitary = [
    // A huge army stationed far from the border burg — must NOT count as its defense.
    { i: 0, a: defenderBulkRegimentPower, x: 100000, y: 100000, u: { infantry: defenderBulkRegimentPower }, state: 2 }
  ];
  if (defenderLocalRegimentPower) {
    defenderMilitary.push({
      i: 1,
      a: defenderLocalRegimentPower,
      x: 10,
      y: 0, // co-located with the target burg
      u: { infantry: defenderLocalRegimentPower },
      state: 2
    });
  }

  return {
    cells: {
      i: [0, 1],
      h: [50, 50],
      c: [[1], [0]],
      state: [1, 2],
      f: [1, 1, 1], // shared landmass, plus an entry for the second (unconnected) defender burg's cell
      p: [
        [0, 0],
        [10, 0]
      ]
    },
    states: [
      { i: 0, name: "Neutrals", diplomacy: [] },
      {
        i: 1,
        name: "Attacker",
        diplomacy: [undefined, "x", "Enemy"],
        military: [{ i: 0, a: attackerPower, x: 0, y: 0, u: { infantry: attackerPower }, state: 1 }]
      },
      {
        i: 2,
        name: "Defender",
        diplomacy: [undefined, "Enemy", "x"],
        military: defenderMilitary
      }
    ],
    burgs: [
      { i: 0, cell: -1, x: 0, y: 0 }, // unused placeholder index
      {
        i: 1,
        cell: 1,
        x: 10,
        y: 0,
        state: 2,
        population: defenderBurgPopulation,
        citadel: fortified ? 1 : 0,
        walls: fortified ? 1 : 0
      },
      { i: 2, cell: 2, x: 500, y: 500, state: 2, population: 1 }
    ],
    characters: []
  } as unknown as PackedGraph;
}

describe("StrategicPlannerGenerator.generate", () => {
  const planner = new StrategicPlannerGenerator();

  beforeEach(() => {
    initNobilityContext({ worldContext } as unknown as ExtensionAPI);
    // The default policy (conflictAutonomy.ts) is player-directed; most tests in this block
    // exercise autonomous conflict planning directly, so it's set explicitly here. The
    // player-directed-specific test below overrides this on top.
    worldContext.options = { year: 1000, conflictAutonomy: "autonomous" } as never;
    simulationContext.currentYear = 1000;
    simulationContext.strategicGoals = {};
    simulationContext.intelligence = {
      1: {
        2: {
          estimatedMilitaryPower: 999999,
          estimatedWealth: 0,
          lastUpdatedYear: 1000,
          accuracyLevel: "accurate",
          hiddenBySpymaster: false
        }
      }
    };
  });

  afterEach(() => {
    clearNobilityContext();
  });

  it("plans an attack on a weakly-garrisoned border burg even though the defender's total army is far larger", () => {
    // Defender's real national total is ~100,010, all but 10 of it sitting far from this
    // burg. The old code used the national total as "perceived defense" and made every
    // target look impregnable; the fix estimates defense from what's actually nearby.
    worldContext.pack = makeFrontierPack({
      defenderBurgPopulation: 20, // cityGarrison = 1
      defenderLocalRegimentPower: 10,
      defenderBulkRegimentPower: 100000,
      attackerPower: 100,
      fortified: false
    });

    planner.generate();

    const goals = simulationContext.strategicGoals[1];
    expect(goals).toHaveLength(1);
    expect(goals[0].targetBurg).toBe(1);
    expect(goals[0].targetState).toBe(2);
  });

  it("does not plan an attack when the local garrison alone already beats the attacker", () => {
    worldContext.pack = makeFrontierPack({
      defenderBurgPopulation: 20,
      defenderLocalRegimentPower: 10000, // now genuinely well-defended locally
      defenderBulkRegimentPower: 100000,
      attackerPower: 100,
      fortified: false
    });

    planner.generate();

    expect(simulationContext.strategicGoals[1]).toHaveLength(0);
  });

  it("only plans a player-authorized conflict in player-directed mode", () => {
    worldContext.options = { year: 1000, conflictAutonomy: "playerDirected" } as never;
    worldContext.pack = makeFrontierPack({
      defenderBurgPopulation: 20,
      defenderLocalRegimentPower: 10,
      defenderBulkRegimentPower: 100000,
      attackerPower: 100,
      fortified: false
    });

    planner.generate();
    expect(simulationContext.strategicGoals[1]).toHaveLength(0);

    startPlayerConflict({ attackerStateId: 1, defenderStateId: 2 });
    planner.generate();
    expect(simulationContext.strategicGoals[1]).toHaveLength(1);
  });

  it("requires only a modest edge against an unfortified target but the full 3x ratio against a fortified one", () => {
    // Local defense ≈ 50 (city garrison only, no local regiment). Attacker has 100.
    // 100 clears the field ratio (50 * 1.3 = 65) but not the siege ratio (50 * 3 = 150).
    const unfortified = makeFrontierPack({
      defenderBurgPopulation: 1000,
      defenderBulkRegimentPower: 100000,
      attackerPower: 100,
      fortified: false
    });
    worldContext.pack = unfortified;
    planner.generate();
    expect(simulationContext.strategicGoals[1]).toHaveLength(1);

    simulationContext.strategicGoals = {};
    const fortified = makeFrontierPack({
      defenderBurgPopulation: 1000,
      defenderBulkRegimentPower: 100000,
      attackerPower: 100,
      fortified: true
    });
    worldContext.pack = fortified;
    planner.generate();
    expect(simulationContext.strategicGoals[1]).toHaveLength(0);
  });
});

/**
 * State 1's port (cell 0) and state 2's port (cell 2, the "lost" burg state 1 wants back)
 * are on separate, unconnected landmasses (cells.c is empty everywhere — no land border
 * exists between them at all, so analyzeFrontiers() alone would never see this pair). They
 * are linked only by a searoutes route through water cell 1, when `withRoute` is true.
 */
function makeSeaFrontierPack(overrides: { withRoute: boolean; attackerNavalPower: number }): PackedGraph {
  const { withRoute, attackerNavalPower } = overrides;

  return {
    cells: {
      i: [0, 1, 2],
      h: [50, 0, 50],
      c: [[], [], []], // no land adjacency anywhere — isolates this scenario to the sea path
      state: [1, 0, 2],
      f: [1, 0, 5],
      p: [
        [0, 0],
        [50, 50],
        [100, 0]
      ]
    },
    states: [
      { i: 0, name: "Neutrals", diplomacy: [] },
      {
        i: 1,
        name: "Attacker",
        diplomacy: [undefined, "x", "Enemy"],
        military: [
          { i: 0, a: attackerNavalPower, x: 0, y: 0, cell: 0, n: 1, u: { fleet: attackerNavalPower }, state: 1 }
        ]
      },
      { i: 2, name: "Defender", diplomacy: [undefined, "Enemy", "x"], military: [] }
    ],
    burgs: [
      { i: 0, cell: -1, x: 0, y: 0 }, // unused placeholder index
      { i: 1, cell: 0, x: 0, y: 0, state: 1, port: 1, population: 100 },
      { i: 2, cell: 2, x: 100, y: 0, state: 2, port: 1, population: 20 }
    ],
    routes: withRoute
      ? [
          {
            i: 0,
            group: "searoutes",
            feature: 1,
            points: [
              [0, 0, 0],
              [50, 50, 1],
              [100, 0, 2]
            ]
          }
        ]
      : [],
    characters: []
  } as unknown as PackedGraph;
}

describe.skip("StrategicPlannerGenerator.generate — sea frontiers", () => {
  const planner = new StrategicPlannerGenerator();

  beforeEach(() => {
    initNobilityContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.options = { year: 1000 } as never;
    simulationContext.currentYear = 1000;
    simulationContext.strategicGoals = {};
    simulationContext.intelligence = {
      1: {
        2: {
          estimatedMilitaryPower: 999999,
          estimatedWealth: 0,
          lastUpdatedYear: 1000,
          accuracyLevel: "accurate",
          hiddenBySpymaster: false
        }
      }
    };
  });

  afterEach(() => {
    clearNobilityContext();
  });

  it("plans a retake of an enemy-held port reachable only by a charted sea route", () => {
    worldContext.pack = makeSeaFrontierPack({ withRoute: true, attackerNavalPower: 50 });

    planner.generate();

    const goals = simulationContext.strategicGoals[1];
    expect(goals).toHaveLength(1);
    expect(goals[0].targetBurg).toBe(2);
    expect(goals[0].targetState).toBe(2);
  });

  it("plans no invasion at all when no charted sea route connects the two ports", () => {
    worldContext.pack = makeSeaFrontierPack({ withRoute: false, attackerNavalPower: 50 });

    planner.generate();

    expect(simulationContext.strategicGoals[1] ?? []).toHaveLength(0);
  });
});

describe("StrategicPlannerGenerator.generate — reclaiming a historically-own burg (docs/plan/strategy.md)", () => {
  const planner = new StrategicPlannerGenerator();

  beforeEach(() => {
    initNobilityContext({ worldContext } as unknown as ExtensionAPI);
    // The default policy (conflictAutonomy.ts) is player-directed; this block exercises
    // autonomous conflict planning directly, so it's set explicitly here.
    worldContext.options = { year: 1000, conflictAutonomy: "autonomous" } as never;
    simulationContext.currentYear = 1000;
    simulationContext.strategicGoals = {};
    simulationContext.intelligence = {
      1: {
        2: {
          estimatedMilitaryPower: 1,
          estimatedWealth: 0,
          lastUpdatedYear: 1000,
          accuracyLevel: "accurate",
          hiddenBySpymaster: false
        }
      }
    };
  });

  afterEach(() => {
    clearNobilityContext();
  });

  it("prefers a farther historically-own burg over a closer never-owned one", () => {
    worldContext.pack = {
      cells: {
        i: [0, 1, 2],
        h: [50, 50, 50],
        c: [[1], [0], []],
        state: [1, 2, 2],
        f: [1, 1, 1],
        p: [
          [0, 0],
          [10, 0],
          [50, 0]
        ]
      },
      states: [
        { i: 0, name: "Neutrals", diplomacy: [] },
        {
          i: 1,
          name: "Attacker",
          diplomacy: [undefined, "x", "Enemy"],
          military: [{ i: 0, a: 100000, x: 0, y: 0, u: { infantry: 100000 }, state: 1 }]
        },
        { i: 2, name: "Defender", diplomacy: [undefined, "Enemy", "x"], military: [] }
      ],
      burgs: [
        { i: 0, cell: -1, x: 0, y: 0 },
        { i: 1, cell: 1, x: 10, y: 0, state: 2, population: 10 }, // closer, never owned by Attacker
        { i: 2, cell: 2, x: 50, y: 0, state: 2, population: 10, stateHistory: [1, 2] } // farther, historically Attacker's
      ],
      characters: []
    } as unknown as PackedGraph;

    planner.generate();

    const goals = simulationContext.strategicGoals[1];
    expect(goals).toHaveLength(1);
    expect(goals[0].targetBurg).toBe(2);
  });
});

describe("StrategicPlannerGenerator.advanceTension — stale goalTargetBurg cleanup", () => {
  const planner = new StrategicPlannerGenerator();

  beforeEach(() => {
    initNobilityContext({ worldContext } as unknown as ExtensionAPI);
    // The default policy (conflictAutonomy.ts) is player-directed; advanceTension()'s cleanup
    // path is gated by mayAdvanceConflict(), so it's set explicitly here.
    worldContext.options = { conflictAutonomy: "autonomous" } as never;
  });

  afterEach(() => {
    clearNobilityContext();
  });

  it("drops a saved expansion when a peaceful ruler takes over, but preserves existing wars", () => {
    const pack = makeFrontierPack({
      defenderBurgPopulation: 1,
      defenderBulkRegimentPower: 100,
      attackerPower: 100,
      fortified: false
    });
    pack.states[1]!.rulerId = 1;
    pack.states[1]!.diplomacy![2] = "Rival";
    pack.characters = [
      {
        i: 1,
        personality: {
          boldness: 100,
          greed: 20,
          compassion: 80,
          honor: 80,
          rationality: 70,
          sociability: 50,
          vengefulness: 20,
          zeal: 50,
          energy: 50,
          piety: 50,
          guile: 50,
          confidence: 50
        },
        backstory: {
          principles: ["reject_aggression"],
          commitment: { primary: { kind: "people" }, intensity: 80 },
          tastes: []
        }
      }
    ] as PackedGraph["characters"];
    worldContext.pack = pack;
    const regiment = pack.states[1]!.military![0]!;
    regiment.goalTargetBurg = 1;
    const goal = {
      targetBurg: 1,
      targetState: 2,
      type: "siege" as const,
      tension: 40,
      expectedCasualties: "moderate" as const,
      justification: "border_expansion",
      requiredAttackForce: 10
    };
    simulationContext.strategicGoals = { 1: [{ ...goal }] };
    planner.advanceTension();
    expect(simulationContext.strategicGoals[1]).toHaveLength(0);
    expect(regiment.goalTargetBurg).toBeUndefined();

    // A former plan may still be needed once fighting has actually begun.
    pack.states[1]!.diplomacy![2] = "Enemy";
    simulationContext.strategicGoals = { 1: [{ ...goal }] };
    planner.advanceTension();
    expect(simulationContext.strategicGoals[1]).toHaveLength(1);
  });

  it("clears a regiment's goalTargetBurg tag once its target burg is already owned by the state", () => {
    const regiment = { i: 0, a: 100, state: 1, goalTargetBurg: 1, x: 0, y: 0, u: {} };
    worldContext.pack = {
      states: [
        { i: 0, name: "Neutrals", diplomacy: [] },
        { i: 1, name: "Attacker", diplomacy: [undefined, "x"], military: [regiment] }
      ],
      burgs: [
        { i: 0, cell: -1 },
        { i: 1, cell: 0, state: 1 }
      ], // already owned by state 1
      characters: []
    } as unknown as PackedGraph;

    simulationContext.strategicGoals = {
      1: [
        {
          targetBurg: 1,
          targetState: 2,
          type: "siege",
          tension: 40,
          expectedCasualties: "moderate",
          justification: "border_expansion",
          requiredAttackForce: 10
        }
      ]
    };

    planner.advanceTension();

    expect(simulationContext.strategicGoals[1]).toHaveLength(0);
    expect((regiment as unknown as { goalTargetBurg?: number }).goalTargetBurg).toBeUndefined();
  });
});

describe("StrategicPlannerGenerator.getActiveSiegeTargets", () => {
  const planner = new StrategicPlannerGenerator();

  it("returns only goals that have reached tension 100, keyed by attacker state", () => {
    simulationContext.strategicGoals = {
      1: [
        {
          targetBurg: 5,
          targetState: 2,
          type: "siege",
          tension: 100,
          expectedCasualties: "moderate",
          justification: "x",
          requiredAttackForce: 1
        },
        {
          targetBurg: 6,
          targetState: 2,
          type: "siege",
          tension: 40,
          expectedCasualties: "moderate",
          justification: "x",
          requiredAttackForce: 1
        }
      ],
      3: [
        {
          targetBurg: 9,
          targetState: 4,
          type: "siege",
          tension: 100,
          expectedCasualties: "moderate",
          justification: "x",
          requiredAttackForce: 1
        }
      ]
    };

    const targets = planner.getActiveSiegeTargets();

    expect(targets.get(1)).toEqual([5]);
    expect(targets.get(3)).toEqual([9]);
  });

  it("omits a state entirely once none of its goals are committed", () => {
    simulationContext.strategicGoals = {
      1: [
        {
          targetBurg: 5,
          targetState: 2,
          type: "siege",
          tension: 40,
          expectedCasualties: "moderate",
          justification: "x",
          requiredAttackForce: 1
        }
      ]
    };

    expect(planner.getActiveSiegeTargets().has(1)).toBe(false);
  });
});

describe("StrategicPlannerGenerator: towns that broke away (burg-defection.md D2)", () => {
  beforeEach(() => {
    initNobilityContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.options = { year: 1000, conflictAutonomy: "autonomous" } as never;
    simulationContext.currentYear = 1000;
    simulationContext.strategicGoals = {};
    simulationContext.intelligence = {};
  });

  afterEach(() => clearNobilityContext());

  function rebelPack(attackerPower: number): PackedGraph {
    // Cell 0: State 1. Cells 1–2: the autonomous town at cell 2 and its hinterland at cell 1.
    return {
      cells: {
        i: [0, 1, 2],
        h: [50, 50, 50],
        c: [[1], [0, 2], [1]],
        state: [1, 0, 0],
        f: [1, 1, 1],
        p: [
          [0, 0],
          [10, 0],
          [20, 0]
        ]
      },
      states: [
        { i: 0, name: "Neutrals", diplomacy: [] },
        {
          i: 1,
          name: "Old",
          diplomacy: ["x", "x"],
          military: [{ i: 0, a: attackerPower, x: 0, y: 0, u: { infantry: attackerPower }, state: 1 }]
        }
      ],
      burgs: [
        { i: 0, cell: -1, x: 0, y: 0 },
        {
          i: 1,
          cell: 2,
          x: 20,
          y: 0,
          state: 0,
          population: 20,
          stateHistory: [1, 0],
          defection: { year: 999, month: 1, fromStateId: 1, toStateId: 0, kind: "autonomy", cells: [1, 2] },
          independentGovernance: {
            form: "free_commune",
            factions: [],
            stances: {},
            defenseResolve: 80,
            autonomyStatus: "full_independent"
          }
        }
      ],
      characters: []
    } as unknown as PackedGraph;
  }

  it("plans to take back a town of no State that left it, when strong enough", () => {
    worldContext.pack = rebelPack(1000);
    new StrategicPlannerGenerator().generate();
    expect(simulationContext.strategicGoals[1]).toEqual([
      expect.objectContaining({ targetBurg: 1, targetState: 0, type: "siege" })
    ]);
  });

  it("leaves it alone when too weak", () => {
    worldContext.pack = rebelPack(0);
    new StrategicPlannerGenerator().generate();
    expect(simulationContext.strategicGoals[1] ?? []).toEqual([]);
  });

  it("does not write the chronicle (States[0].diplomacy) when the goal is ripe", () => {
    worldContext.pack = rebelPack(1000);
    // The town is out of reach, so the goal waits at tension 100.
    worldContext.pack.burgs[1].x = 5000;
    simulationContext.strategicGoals = {
      1: [
        {
          targetBurg: 1,
          targetState: 0,
          type: "siege",
          tension: 99.9,
          expectedCasualties: "moderate",
          justification: "",
          requiredAttackForce: 1
        }
      ]
    };
    new StrategicPlannerGenerator().advanceTension();
    expect(worldContext.pack.states[0].diplomacy).toEqual([]);
    expect(worldContext.pack.states[1].diplomacy).toEqual(["x", "x"]);
    expect(simulationContext.strategicGoals[1][0].tension).toBe(100);
  });
});

describe("StrategicPlannerGenerator: a war goal that never comes to blows (war-status-review.md §5.2)", () => {
  const month = 1000 * 12 + 1;

  beforeEach(() => {
    initNobilityContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.options = { year: 1000, conflictAutonomy: "autonomous" } as never;
    simulationContext.currentYear = 1000;
    simulationContext.currentMonth = 1;
    simulationContext.intelligence = {};
    // Attacker 1 and a target far beyond its army's reach: the goal waits at tension 100.
    worldContext.pack = makeFrontierPack({
      defenderBurgPopulation: 1,
      defenderBulkRegimentPower: 1,
      attackerPower: 1000,
      fortified: false
    });
    worldContext.pack.burgs[1].x = 5000;
  });

  afterEach(() => clearNobilityContext());

  function committedGoal(committedMonth: number) {
    return {
      targetBurg: 1,
      targetState: 2,
      type: "siege" as const,
      tension: 100,
      expectedCasualties: "moderate" as const,
      justification: "",
      requiredAttackForce: 1,
      committedMonth
    };
  }

  it("gives up after the patience months with no siege or battle, rests, then takes it up again", () => {
    const regiment = worldContext.pack.states[1].military![0]!;
    regiment.goalTargetBurg = 1;
    simulationContext.strategicGoals = { 1: [committedGoal(month - 11)] };
    const planner = new StrategicPlannerGenerator();

    planner.advanceTension();
    expect(simulationContext.strategicGoals[1][0]).toMatchObject({ tension: 100, committedMonth: month - 11 });
    expect(isStateInActiveConflict(1)).toBe(true);

    simulationContext.currentMonth = 2;
    planner.advanceTension();
    // Gave up in month + 1; the rest is 0.5-1.5 times the patience (12 months).
    const resting = simulationContext.strategicGoals[1][0];
    expect(resting.tension).toBe(0);
    expect(resting.restingUntilMonth).toBeGreaterThanOrEqual(month + 1 + 6);
    expect(resting.restingUntilMonth).toBeLessThanOrEqual(month + 1 + 18);
    expect(regiment.goalTargetBurg).toBeUndefined();
    expect(isStateInActiveConflict(1)).toBe(false);
    expect(isStateInActiveConflict(2)).toBe(false);

    simulationContext.currentYear = 1002;
    simulationContext.currentMonth = 2;
    planner.advanceTension();
    const goal = simulationContext.strategicGoals[1][0];
    expect(goal.restingUntilMonth).toBeUndefined();
    expect(goal.tension).toBeGreaterThan(10);
    expect(goal.tension).toBeLessThan(100);
  });

  it("restarts the count when the goal's troops fight on the ground", () => {
    const regiment = worldContext.pack.states[1].military![0]!;
    regiment.goalTargetBurg = 1;
    regiment.actionStatus = "battled";
    simulationContext.strategicGoals = { 1: [committedGoal(month - 30)] };

    new StrategicPlannerGenerator().advanceTension();

    expect(simulationContext.strategicGoals[1][0]).toMatchObject({ tension: 100, committedMonth: month });
  });
});
