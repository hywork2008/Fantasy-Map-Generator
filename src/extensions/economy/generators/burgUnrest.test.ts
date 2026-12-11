import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { setBurgUprisingsEnabled } from "@/simulation/famineReliefSettings";
import { clearBurgHinterlands } from "./burgHinterlands";
import { getAllRemittedTownIds, getUprisingTownIds, monthIndex, settleAllBurgUnrest, UNREST_RULES } from "./burgUnrest";

const ruler = vi.hoisted(() => ({ compassion: 50 }));
vi.mock("./famineRelief", async importOriginal => ({
  ...(await importOriginal<typeof import("./famineRelief")>()),
  getRulerCompassion: () => ruler.compassion
}));

const town = () => worldContext.pack.burgs[1] as Burg;
const state = () => worldContext.pack.states[1] as State;

/** Runs `months` tax cycles at the given discontent (reset before each, as the discontent pass would). */
function runMonths(months: number, discontent: number): void {
  for (let month = 0; month < months; month++) {
    const options = worldContext.options as { month: number; year: number };
    options.month += 1;
    if (options.month > 12) {
      options.month = 1;
      options.year += 1;
    }
    town().discontent = discontent;
    settleAllBurgUnrest();
  }
}

describe("burgUnrest", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    clearBurgHinterlands();
    setBurgUprisingsEnabled(true);
    ruler.compassion = 50;
    worldContext.options = { year: 1000, month: 1, historicalPeriod: "highMedieval" } as typeof worldContext.options;
    worldContext.pack = {
      cells: { i: [0, 1], h: [30, 30], c: [[1], [0]], state: [1, 1], pop: [2, 2] },
      burgs: [{ i: 0 }, { i: 1, name: "Ash", cell: 0, state: 1, population: 1, security: 50 }],
      // Anarchy gives nothing, so every answer is a refusal.
      states: [{ i: 0 }, { i: 1, form: "Anarchy", treasury: 100 }]
    } as unknown as PackedGraph;
  });

  afterEach(() => {
    setBurgUprisingsEnabled(false);
    clearEconomyContext();
  });

  it("petitions after two months at 65, rises after three more at 80, and subsides below 50", () => {
    runMonths(1, 70);
    expect(town().unrestStage).toBeUndefined();
    runMonths(1, 70);
    expect(town().unrestStage).toBe("petition");
    // The refused petition angers the town once.
    expect(town().discontent).toBe(70 + UNREST_RULES.refusalAnger);
    expect(state().councilSessionLog?.length).toBe(2);

    runMonths(2, 85);
    expect(town().unrestStage).toBe("petition");
    runMonths(1, 85);
    expect(town().unrestStage).toBe("uprising");
    expect(getUprisingTownIds(1)).toEqual(new Set([1]));

    runMonths(2, 85);
    expect(town().security).toBe(50 - 2 * UNREST_RULES.uprisingSecurityLoss);

    runMonths(1, 49);
    expect(town().unrestStage).toBeUndefined();
    expect(getUprisingTownIds(1).size).toBe(0);
  });

  it("rises after two months when weapons were stolen from the town's market", () => {
    town().armsStolen = 3;
    runMonths(2, 70);
    runMonths(2, 85);
    expect(town().unrestStage).toBe("uprising");
  });

  it("restarts the count when discontent dips below the threshold", () => {
    runMonths(1, 70);
    runMonths(1, 60);
    runMonths(1, 70);
    expect(town().unrestStage).toBeUndefined();
  });

  it("answers again after twelve months in protest", () => {
    runMonths(2, 70);
    const answers = () => state().councilSessionLog?.filter(entry => entry.summary.includes("refused")).length;
    expect(answers()).toBe(1);
    runMonths(11, 70);
    expect(answers()).toBe(1);
    runMonths(1, 70);
    expect(answers()).toBe(2);
  });

  it("grants the petition of a compassionate ruler's town in famine and calms it", () => {
    Object.assign(state(), { form: "Monarchy", treasury: 1e6, droughtSeverity: 0.4 });
    town().reliefGrievance = { value: 1, months: 12 };
    ruler.compassion = 70;
    runMonths(2, 70);
    expect(town().unrestStage).toBe("petition");
    expect(town().discontent).toBe(70 - UNREST_RULES.grantCalm);
    expect(state().treasury).toBeLessThan(1e6);
    expect(state().councilSessionLog?.some(entry => entry.summary.includes("granted"))).toBe(true);
  });

  it("refuses when the ruler lacks compassion, and remits the poll tax when there is no money for alms", () => {
    Object.assign(state(), { form: "Monarchy", treasury: 1e6, droughtSeverity: 0.4 });
    town().reliefGrievance = { value: 1, months: 12 };
    runMonths(2, 70);
    expect(town().discontent).toBe(70 + UNREST_RULES.refusalAnger);
    expect(state().treasury).toBe(1e6);
    expect(town().pollTaxRemittedUntil).toBeUndefined();

    town().unrestStage = undefined;
    ruler.compassion = 70;
    state().treasury = 0.01;
    runMonths(2, 70);
    expect(town().discontent).toBe(70 - UNREST_RULES.grantCalm);
    expect(state().treasury).toBe(0.01);
    const { year, month } = worldContext.options as { year: number; month: number };
    const now = year * 12 + month;
    expect(town().pollTaxRemittedUntil).toBe(now + UNREST_RULES.remissionMonths);
    expect(getAllRemittedTownIds()).toEqual(new Set([1]));

    // The remission outlasts the protest.
    runMonths(1, 40);
    expect(town().unrestStage).toBeUndefined();
    expect(getAllRemittedTownIds()).toEqual(new Set([1]));
  });

  it("keeps no stage and withholds nothing while the setting is off", () => {
    runMonths(2, 70);
    expect(town().unrestStage).toBe("petition");
    setBurgUprisingsEnabled(false);
    town().unrestStage = "uprising";
    expect(getUprisingTownIds(1).size).toBe(0);
    runMonths(1, 90);
    expect(town().unrestStage).toBeUndefined();
    expect(town().unrestSince).toBeUndefined();
  });

  describe("ties between towns", () => {
    const burgs = () => worldContext.pack.burgs as Burg[];
    /** Three towns in a row of cells; the hinterlands of neighbours touch. */
    function threeTowns(sameFaith: boolean): void {
      worldContext.pack = {
        cells: {
          i: [0, 1, 2],
          h: [30, 30, 30],
          c: [[1], [0, 2], [1]],
          state: [1, 1, 1],
          pop: [2, 2, 2],
          religion: sameFaith ? [1, 1, 1] : [1, 2, 3]
        },
        burgs: [0, 1, 2, 3].map(i =>
          i ? { i, name: `T${i}`, cell: i - 1, state: 1, culture: sameFaith ? 1 : i, population: 1 } : { i: 0 }
        ),
        states: [{ i: 0 }, { i: 1, form: "Anarchy", treasury: 100 }]
      } as unknown as PackedGraph;
      clearBurgHinterlands();
    }
    function month(discontent: [number, number, number]): void {
      const options = worldContext.options as { month: number; year: number };
      options.month = (options.month % 12) + 1;
      if (options.month === 1) options.year += 1;
      discontent.forEach((value, index) => {
        burgs()[index + 1].discontent = value;
      });
      settleAllBurgUnrest();
    }

    it("invites tied towns into an uprising, one step a month", () => {
      threeTowns(true);
      Object.assign(burgs()[1], { unrestStage: "uprising", uprisingSince: monthIndex() - 3 });
      month([85, 55, 55]);
      expect(burgs()[2].unrestStage).toBe("uprising");
      expect(burgs()[2].unrestInvitedBy).toBe(1);
      // Town 3 is tied only to town 2, which rose this month and invites from the next.
      expect(burgs()[3].unrestStage).toBeUndefined();
      month([85, 55, 55]);
      expect(burgs()[3].unrestStage).toBe("uprising");
      expect(burgs()[3].unrestInvitedBy).toBe(2);
    });

    it("needs more discontent to join through a weaker tie", () => {
      threeTowns(false);
      Object.assign(burgs()[1], { unrestStage: "uprising", uprisingSince: monthIndex() - 3 });
      // Neighbours with no culture or faith in common: tie 0.5, join at 80 − 15 = 65.
      month([85, 60, 0]);
      expect(burgs()[2].unrestStage).toBeUndefined();
      month([85, 66, 0]);
      expect(burgs()[2].unrestStage).toBe("uprising");
    });

    it("keeps a town tied to an uprising in revolt below the usual clearing line", () => {
      threeTowns(true);
      for (const id of [1, 2]) Object.assign(burgs()[id], { unrestStage: "uprising", uprisingSince: monthIndex() });
      Object.assign(burgs()[3], { unrestStage: "uprising", uprisingSince: monthIndex() });
      // Town 2 is swept along by towns 1 and 3 (clears below 50 − 15); town 3 by town 2 alone.
      month([85, 45, 30]);
      expect(burgs()[2].unrestStage).toBe("uprising");
      expect(burgs()[3].unrestStage).toBeUndefined();
      expect(burgs()[3].uprisingSince).toBeUndefined();
    });
  });
});
