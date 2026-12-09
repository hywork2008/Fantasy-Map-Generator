import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMarkets } from "@/extensions/economy/context/trade";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { evaluateDiplomaticIncorporation } from "@/generators/independentBurgIncorporation";
import { setBurgDefectionEnabled, setBurgUprisingsEnabled } from "@/simulation/famineReliefSettings";
import { settleAutonomyMood, settleBurgDefections } from "./burgDefection";
import { clearBurgHinterlands } from "./burgHinterlands";
import { getUprisingLines, monthIndex } from "./burgUnrest";
import type { Market } from "./marketTypes";

// The totals need a whole map; here only the call is checked.
const aggregates = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/extensions/hostCore", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/hostCore")>()),
  recomputePoliticalAggregates: () => {
    aggregates.calls++;
  }
}));

const burgs = () => worldContext.pack.burgs as Burg[];
const states = () => worldContext.pack.states as State[];

/**
 * Cells 0–3 belong to State 1 (capital town 1 at cell 0, towns 2 and 3 at cells 2 and 3), cells 4–5
 * to State 2 (capital town 4 at cell 5), all in a row. Towns 1–3 are in uprising: town 3 for a
 * year, town 2 for two months.
 */
function setUp(relation: string): void {
  worldContext.options = { year: 1000, month: 6, historicalPeriod: "highMedieval" } as typeof worldContext.options;
  const now = monthIndex();
  worldContext.pack = {
    cells: {
      i: [0, 1, 2, 3, 4, 5],
      h: [30, 30, 30, 30, 30, 30],
      c: [[1], [0, 2], [1, 3], [2, 4], [3, 5], [4]],
      state: [1, 1, 1, 1, 2, 2],
      province: [1, 1, 1, 1, 2, 2],
      religion: [1, 1, 1, 1, 1, 1],
      pop: [2, 2, 2, 2, 2, 2]
    },
    burgs: [
      { i: 0 },
      { i: 1, name: "Crown", cell: 0, x: 0, y: 0, state: 1, capital: 1, culture: 1, population: 5 },
      { i: 2, name: "Ash", cell: 2, x: 20, y: 0, state: 1, culture: 1, population: 2 },
      { i: 3, name: "Birch", cell: 3, x: 30, y: 0, state: 1, culture: 1, population: 2 },
      { i: 4, name: "Cedar", cell: 5, x: 50, y: 0, state: 2, capital: 1, culture: 1, population: 4, market: 1 }
    ],
    provinces: [{ i: 0 }, { i: 1, state: 1 }, { i: 2, state: 2 }],
    states: [
      { i: 0 },
      { i: 1, name: "North", capital: 1, diplomacy: ["x", "x", relation] },
      { i: 2, name: "South", capital: 4, droughtStage: "calm", diplomacy: ["x", relation, "x"] }
    ]
  } as unknown as PackedGraph;
  for (const id of [1, 2, 3]) Object.assign(burgs()[id], { unrestStage: "uprising", discontent: 84 });
  burgs()[1].uprisingSince = now - 20;
  burgs()[2].uprisingSince = now - 2;
  burgs()[3].uprisingSince = now - 12;
  setMarkets([
    {
      i: 1,
      centerBurgId: 4,
      goods: {},
      foodLedger: { foodStockAge0: 500, foodStockAge1: 0, foodStockAge2: 0 }
    } as unknown as Market
  ]);
  clearBurgHinterlands();
}

describe("burgDefection", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setBurgUprisingsEnabled(true);
    setBurgDefectionEnabled(true);
    aggregates.calls = 0;
  });

  afterEach(() => {
    setBurgUprisingsEnabled(false);
    setBurgDefectionEnabled(false);
    clearBurgHinterlands();
    clearEconomyContext();
  });

  it("takes the tied towns in uprising over to a hostile neighbour with grain, and the capital stays", () => {
    setUp("Rival");
    expect(settleBurgDefections()).toEqual({ autonomy: 0, defection: 2, civilUnrest: [] });
    const { cells } = worldContext.pack;
    expect([...cells.state]).toEqual([1, 1, 2, 2, 2, 2]);
    expect([...cells.province]).toEqual([1, 1, 2, 2, 2, 2]);
    expect(burgs()[1].state).toBe(1);
    expect(burgs()[1].unrestStage).toBe("uprising");
    for (const id of [2, 3]) {
      const burg = burgs()[id];
      expect(burg.state).toBe(2);
      expect(burg.stateHistory).toEqual([1, 2]);
      expect(burg.unrestStage).toBeUndefined();
      expect(burg.discontent).toBe(42);
      expect(burg.defection).toMatchObject({ fromStateId: 1, toStateId: 2, kind: "defection" });
    }
    expect(states()[1].diplomacy?.[2]).toBe("Enemy");
    expect(states()[2].diplomacy?.[1]).toBe("Enemy");
    expect(aggregates.calls).toBe(1);
  });

  it("goes autonomous in a league when no neighbour can take the towns in", () => {
    setUp("Neutral");
    states()[1].defectionLog = [{ month: monthIndex() - 2, burgId: 9 }];
    expect(settleBurgDefections()).toEqual({ autonomy: 2, defection: 0, civilUnrest: [1] });
    expect([...worldContext.pack.cells.state]).toEqual([1, 1, 0, 0, 2, 2]);
    expect([...worldContext.pack.cells.province]).toEqual([1, 1, 0, 0, 2, 2]);
    for (const id of [2, 3]) {
      const governance = burgs()[id].independentGovernance;
      expect(governance).toMatchObject({ form: "free_commune", autonomyStatus: "full_independent", leagueId: 2 });
      expect(governance?.stances[1]?.overallStance).toBe("hostile");
      expect(burgs()[id].defection?.cells).toEqual([id]);
    }
    // Three of four towns left within a year: civil unrest.
    expect(states()[1]).toMatchObject({ civilUnrest: true, coupLegitimacy: 40, militaryDiscontent: 20 });
    expect(states()[2].diplomacy?.[1]).toBe("Neutral");
  });

  it("waits for a hostile neighbour's harvest, then goes autonomous after another year", () => {
    setUp("Rival");
    setMarkets([
      {
        i: 1,
        centerBurgId: 4,
        goods: {},
        foodLedger: { foodStockAge0: 500, foodStockAge1: 0, foodStockAge2: 0, exportReserve: 600 }
      } as unknown as Market
    ]);
    expect(settleBurgDefections()).toBeNull();
    expect(burgs()[3].state).toBe(1);
    burgs()[3].uprisingSince = monthIndex() - 24;
    expect(settleBurgDefections()).toEqual({ autonomy: 2, defection: 0, civilUnrest: [] });
  });

  it("stays while the ruler granted something within the year, before a year in uprising, or with the setting off", () => {
    setUp("Rival");
    burgs()[3].lastConcessionMonth = monthIndex() - 11;
    expect(settleBurgDefections()).toBeNull();
    delete burgs()[3].lastConcessionMonth;
    burgs()[3].uprisingSince = monthIndex() - 11;
    expect(settleBurgDefections()).toBeNull();
    burgs()[3].uprisingSince = monthIndex() - 12;
    setBurgDefectionEnabled(false);
    expect(settleBurgDefections()).toBeNull();
    expect(burgs()[3].state).toBe(1);
  });

  it("keeps a town calming below the line it would rise at now (decision 19)", () => {
    setUp("Rival");
    // Town 3 is tied to town 2 in uprising, so its line is below 80 (swept or invited).
    const line = getUprisingLines().get(3) ?? 80;
    expect(line).toBeLessThan(80);
    burgs()[3].discontent = line - 1;
    expect(settleBurgDefections()).toBeNull();
    expect(burgs()[3].state).toBe(1);
    burgs()[3].discontent = line;
    expect(settleBurgDefections()).not.toBeNull();
    expect(burgs()[3].state).not.toBe(1);
  });

  it("leaves a tied town calming below its line behind when the group goes (decision 21)", () => {
    setUp("Rival");
    burgs()[2].discontent = (getUprisingLines().get(2) ?? 80) - 1;
    expect(settleBurgDefections()).toEqual({ autonomy: 0, defection: 1, civilUnrest: [] });
    expect(burgs()[2].state).toBe(1);
    expect(burgs()[2].unrestStage).toBe("uprising");
    expect(burgs()[3].state).toBe(2);
  });

  it("keeps a town that left a State within a year where it is, even when swept into an uprising (D2)", () => {
    setUp("Rival");
    const year = 1000;
    burgs()[2].defection = { year, month: 1, fromStateId: 2, toStateId: 1, kind: "defection", cells: [2] };
    expect(settleBurgDefections()).toEqual({ autonomy: 0, defection: 1, civilUnrest: [] });
    expect(burgs()[2].state).toBe(1);
    burgs()[3].state = 1;
    burgs()[3].defection = { year, month: 1, fromStateId: 2, toStateId: 1, kind: "defection", cells: [3] };
    Object.assign(burgs()[3], { unrestStage: "uprising", uprisingSince: monthIndex() - 13 });
    expect(settleBurgDefections()).toBeNull();
  });

  it("softens an autonomous town toward its old State as its discontent falls (D2)", () => {
    setUp("Neutral");
    settleBurgDefections();
    const town = burgs()[3];
    const offer = () =>
      evaluateDiplomaticIncorporation({
        burg: town,
        state: states()[1],
        stance: town.independentGovernance!.stances[1],
        guaranteeAutonomy: true
      }).accepted;
    expect(offer()).toBe(false);
    town.discontent = 50;
    expect(settleAutonomyMood(town)).toBe(true);
    expect(town.independentGovernance?.stances[1]?.overallStance).toBe("cautious");
    expect(offer()).toBe(false);
    town.discontent = 40;
    settleAutonomyMood(town);
    expect(offer()).toBe(true);
    expect(settleAutonomyMood(town)).toBe(false);
  });
});
