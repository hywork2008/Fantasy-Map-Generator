import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Character } from "@/extensions/characters/characterTypes";
import { emptySpecializations, recordSpecializationExperience } from "@/extensions/characters/specializations";
import {
  clearEconomyContext,
  getGuildKnowledgeStocks,
  initEconomyContext,
  setGuildKnowledgeStocks,
  setIndividualSkills,
  setMartialDisciplineStocks
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, MilitaryRegiment, PackedGraph } from "@/extensions/hostTypes";
import type { Burg } from "@/types/models";
import {
  burgPopulationPeople,
  canOccupyBurg,
  captureBurg,
  commanderPowerMultiplier,
  DEFAULT_FORTIFICATION_QUALITY,
  FORTIFIED_ATTACK_RATIO,
  fortificationAttackRatio,
  isBurgFortified,
  occupyingDisciplineMultiplier
} from "./localDefense";

// The State totals need a whole map; here only the call is checked.
const aggregates = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/extensions/hostCore", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/hostCore")>()),
  recomputePoliticalAggregates: () => {
    aggregates.calls++;
  }
}));

const burg = { population: 20 } as Burg;

describe("fortificationAttackRatio", () => {
  it("keeps the field ratio for an unfortified town", () => {
    expect(isBurgFortified({})).toBe(false);
    expect(fortificationAttackRatio({}, 1.3)).toBe(1.3);
  });

  it("uses the classic 3× ratio when walls exist but quality is missing", () => {
    expect(isBurgFortified({ walls: 1 })).toBe(true);
    expect(fortificationAttackRatio({ walls: 1 }, 1.3)).toBe(FORTIFIED_ATTACK_RATIO);
    expect(fortificationAttackRatio({ citadel: 1, fortificationQuality: DEFAULT_FORTIFICATION_QUALITY }, 1.5)).toBe(
      FORTIFIED_ATTACK_RATIO
    );
  });

  it("raises the required ratio for excellent design and lowers it only toward the fortified floor", () => {
    expect(fortificationAttackRatio({ walls: 1, fortificationQuality: 100 }, 1.3)).toBeCloseTo(4.2, 5);
    expect(fortificationAttackRatio({ walls: 1, fortificationQuality: 0 }, 1.3)).toBeCloseTo(2.4, 5);
    expect(fortificationAttackRatio({ walls: 1, fortificationQuality: 0 }, 1.3)).toBeGreaterThan(1.3);
  });
});

describe("local burg defense", () => {
  it("converts a burg's population points to inhabitants", () => {
    expect(burgPopulationPeople(burg, 1000, 1.5)).toBe(30_000);
  });

  it("requires an occupying force based on inhabitants, not raw population points", () => {
    expect(canOccupyBurg(burg, 999, 1000, 1)).toBe(false);
    expect(canOccupyBurg(burg, 1000, 1000, 1)).toBe(true);
  });
});

describe("occupyingDisciplineMultiplier()", () => {
  it("returns 1 when no occupying regiment remains", () => {
    expect(occupyingDisciplineMultiplier([], [])).toBe(1);
  });

  it("ignores routed (a = 0) regiments and returns 1 with no commander bonus", () => {
    const routed = { state: 1, a: 0, u: { infantry: 0 } } as unknown as MilitaryRegiment;
    const living = { state: 1, a: 20, u: { infantry: 20 } } as unknown as MilitaryRegiment;
    expect(occupyingDisciplineMultiplier([], [routed, living])).toBe(1);
  });
});

describe("commanderPowerMultiplier()", () => {
  const regiment = { state: 1, u: { infantry: 100 } } as unknown as MilitaryRegiment;

  it("returns 1 (no commander, no economy context) when neither bonus applies", () => {
    expect(commanderPowerMultiplier([], regiment)).toBe(1);
  });

  describe("with economy context initialized", () => {
    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.options = {
        military: [{ icon: "", name: "infantry", rural: 0, urban: 0, crew: 1, power: 1, type: "melee", separate: 0 }]
      };
    });

    afterEach(() => clearEconomyContext());

    it("stacks the State's MartialDisciplineStock bonus on top of the commander bonus", () => {
      setMartialDisciplineStocks([{ stateId: 1, domain: "swordsmanship", stock: 1 }]);

      const withoutStock = commanderPowerMultiplier([], {
        state: 2,
        u: { infantry: 100 }
      } as unknown as MilitaryRegiment);
      const withStock = commanderPowerMultiplier([], regiment);

      expect(withStock).toBeGreaterThan(withoutStock);
    });

    it("adds a small unit-mix-weighted bonus from a commander's practical weapon skill", () => {
      const commander = {
        i: 7,
        dead: false,
        skills: { martial: 50 },
        titles: [{ title: "Commander", entityType: "state", entityId: 1 }]
      };
      const commandedRegiment = { ...regiment, commanderId: commander.i };
      const broadSkillOnly = commanderPowerMultiplier([commander] as unknown as Character[], commandedRegiment);
      setIndividualSkills([
        {
          characterId: commander.i,
          domain: "swordsmanship",
          proficiency: 90,
          aptitude: "gifted",
          techniques: []
        }
      ]);

      expect(commanderPowerMultiplier([commander] as unknown as Character[], commandedRegiment)).toBeGreaterThan(
        broadSkillOnly
      );
    });
  });
});

describe("captureBurg()", () => {
  function makePack(): PackedGraph {
    return { cells: { burg: [1], state: [0] } } as unknown as PackedGraph;
  }

  it("transfers the burg and its cells to the winner, recording stateHistory", () => {
    const pack = makePack();
    const burg = { i: 1 } as Burg;

    captureBurg(pack, burg, 2);

    expect(burg.state).toBe(2);
    expect(burg.stateHistory).toEqual([2]);
    expect(pack.cells.state[0]).toBe(2);
  });

  it("takes a town that broke away into self-rule back with its hinterland (burg-defection.md D2)", () => {
    aggregates.calls = 0;
    // Cells 0–1: the old State 1; cells 2–3: the autonomous town at cell 2 and its hinterland.
    const pack = {
      cells: {
        burg: [0, 0, 1, 0],
        state: [1, 1, 0, 0],
        province: [5, 5, 0, 0],
        c: [[1], [0, 2], [1, 3], [2]],
        h: [30, 30, 30, 30]
      },
      provinces: [{ i: 0 }, {}, {}, {}, {}, { i: 5, state: 1 }]
    } as unknown as PackedGraph;
    const town = {
      i: 1,
      cell: 2,
      state: 0,
      stateHistory: [1, 0],
      defection: { year: 1000, month: 1, fromStateId: 1, toStateId: 0, kind: "autonomy", cells: [2, 3] },
      independentGovernance: { form: "free_commune", factions: [], stances: {}, defenseResolve: 80, leagueId: 1 }
    } as Burg;

    captureBurg(pack, town, 1);

    expect([...pack.cells.state]).toEqual([1, 1, 1, 1]);
    expect(pack.cells.province[3]).toBe(5);
    expect(town.independentGovernance).toBeUndefined();
    expect(town.defection).toBeUndefined();
    expect(aggregates.calls).toBe(1);
  });

  describe("with economy context initialized", () => {
    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    });

    afterEach(() => clearEconomyContext());

    it("disrupts the burg's GuildKnowledgeStock on a genuinely new conquest", () => {
      setGuildKnowledgeStocks([{ burgId: 1, domain: "metallurgy", stock: 0.8, treasury: 0 }]);
      const burg = { i: 1, stateHistory: [1] } as Burg;

      captureBurg(makePack(), burg, 2);

      expect(getGuildKnowledgeStocks()[0].stock).toBeLessThan(0.8);
    });

    it("does not disrupt the stock when the winner is reclaiming a burg it held before", () => {
      setGuildKnowledgeStocks([{ burgId: 1, domain: "metallurgy", stock: 0.8, treasury: 0 }]);
      const burg = { i: 1, stateHistory: [1, 2] } as Burg;

      captureBurg(makePack(), burg, 1);

      expect(getGuildKnowledgeStocks()[0].stock).toBe(0.8);
    });
  });
});

it("uses newly acquired siege expertise only in the relevant siege evaluation", () => {
  const commander = {
    i: 7,
    skills: { martial: 50 },
    titles: [{ title: "Commander", entityType: "state", entityId: 1 }],
    specializations: emptySpecializations()
  } as unknown as Character;
  commander.specializations!.domains = [{ domainId: "martial.siege", practice: 20 }];
  const regiment = { commanderId: 7, state: 1, a: 100, u: { infantry: 100 } } as unknown as MilitaryRegiment;
  const terrain = [{ kind: "terrain" as const, id: "urban" }];
  const before = commanderPowerMultiplier([commander], regiment, terrain);
  const field = commanderPowerMultiplier([commander], regiment);
  recordSpecializationExperience(commander, {
    id: "siege",
    year: 1000,
    domainId: "martial.siege",
    coverage: 0.2,
    mode: "battle",
    role: "commander",
    outcome: "defeat",
    source: "simulation",
    targets: []
  });
  expect(commanderPowerMultiplier([commander], regiment, terrain)).toBeGreaterThan(before);
  expect(commanderPowerMultiplier([commander], regiment)).toBe(field);
});
