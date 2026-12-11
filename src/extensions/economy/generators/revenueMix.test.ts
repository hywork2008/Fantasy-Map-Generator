import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { clearCharactersContext, initCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { clearNobilityContext, initNobilityContext, setRulerId } from "@/extensions/nobility/nobilityContext";
import { getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { startTestWar } from "@/test-support/war";
import {
  ANARCHY_PLUNDER_SHARE,
  applyFormRevenueMix,
  getWarSubsidyDemand,
  isWarSubsidyLevied,
  THEOCRACY_TITHE_SHARE
} from "./revenueMix";

function makeRuler(overrides: Partial<Character> = {}): Character {
  return {
    i: 1,
    name: "Ruler",
    age: 40,
    gender: "male",
    culture: 0,
    titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }],
    affinities: {},
    marriages: [],
    state: 1,
    skills: {} as Character["skills"],
    personality: {} as Character["personality"],
    family: {} as Character["family"],
    appearance: 0,
    prestige: 0,
    wealth: 0,
    pastTitles: [],
    ...overrides
  };
}

describe("revenueMix (PR-6)", () => {
  afterEach(() => {
    clearEconomyContext();
    clearCharactersContext();
    clearNobilityContext();
  });

  beforeEach(() => {
    const api = { worldContext } as unknown as ExtensionAPI;
    initEconomyContext(api);
    initCharactersContext(api);
    initNobilityContext(api);
  });

  describe("war subsidy", () => {
    // State 1 is at war (war-status-review.md §5.1); state 2 only holds Enemy relations, which is not war.
    let endWar: (() => void) | undefined;
    beforeEach(() => {
      endWar = startTestWar(1);
    });
    afterEach(() => endWar?.());

    it("is levied by a Monarchy at war only, and not when its council refuses it", () => {
      expect(isWarSubsidyLevied({ i: 1, form: "Monarchy" })).toBe(true);
      expect(isWarSubsidyLevied({ i: 2, form: "Monarchy" })).toBe(false);
      expect(isWarSubsidyLevied({ i: 1, form: "Republic" })).toBe(false);
      expect(
        isWarSubsidyLevied({ i: 1, form: "Monarchy", councilApprovals: { extraordinaryTax: false } } as State)
      ).toBe(false);
    });

    it("asks a twelfth of the year's share of town and rural household cash each month", () => {
      const before = getMarketSettings();
      try {
        setMarketSettings({ ...before, warSubsidyUrbanShare: 0.12, warSubsidyRuralShare: 0.06 });
        expect(getWarSubsidyDemand({ i: 1, form: "Monarchy" }, 1000, 2000)).toEqual({
          urban: 10,
          rural: 10
        });
        expect(getWarSubsidyDemand({ i: 2, form: "Monarchy" }, 1000, 2000)).toEqual({ urban: 0, rural: 0 });
        setMarketSettings({ ...before, warSubsidyUrbanShare: 0, warSubsidyRuralShare: 0 });
        expect(getWarSubsidyDemand({ i: 1, form: "Monarchy" }, 1000, 2000)).toEqual({
          urban: 0,
          rural: 0
        });
      } finally {
        setMarketSettings(before);
      }
    });
  });

  describe("applyFormRevenueMix()", () => {
    it("credits what the wartime Monarchy levy raised onto L2 and raises adjusted income", () => {
      onTestFinished(startTestWar(1));
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: ["Enemy"],
        treasury: 100
      } as unknown as State;

      const result = applyFormRevenueMix(state, 100, () => 15);

      expect(result.wartimeSubsidy).toBe(15);
      expect(result.adjustedDomesticIncome).toBe(115);
      expect(state.treasury).toBe(115);
      expect(result.titheToEcclesiastica).toBe(0);
      expect(result.plunderToRuler).toBe(0);
    });

    it("moves Theocracy tithe from L2 into L3a.ecclesiastica", () => {
      const state = {
        i: 1,
        form: "Theocracy",
        diplomacy: [],
        treasury: 100
      } as unknown as State;

      const result = applyFormRevenueMix(state, 100);

      expect(result.titheToEcclesiastica).toBe(THEOCRACY_TITHE_SHARE * 100);
      expect(state.treasury).toBe(80);
      expect(state.departmentBalances?.ecclesiastica).toBe(20);
      expect(result.adjustedDomesticIncome).toBe(100);
    });

    it("skims Anarchy plunder share to the living ruler", () => {
      const ruler = makeRuler();
      const state = {
        i: 1,
        form: "Anarchy",
        diplomacy: [],
        treasury: 100
      } as unknown as State;
      worldContext.pack = { characters: [ruler], states: [undefined, state] } as unknown as PackedGraph;
      setRulerId(state, 1);

      const result = applyFormRevenueMix(state, 100);

      expect(result.plunderToRuler).toBe(ANARCHY_PLUNDER_SHARE * 100);
      expect(state.treasury).toBe(65);
      expect(ruler.wealth).toBe(35);
    });

    it("is a no-op for Republic peacetime (no routing off the top)", () => {
      const state = {
        i: 1,
        form: "Republic",
        diplomacy: [],
        treasury: 100
      } as unknown as State;

      const result = applyFormRevenueMix(state, 100);

      expect(result).toEqual({
        adjustedDomesticIncome: 100,
        titheToEcclesiastica: 0,
        plunderToRuler: 0,
        wartimeSubsidy: 0
      });
      expect(state.treasury).toBe(100);
    });
  });
});
