import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { clearCharactersContext, initCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { clearNobilityContext, initNobilityContext, setRulerId } from "@/extensions/nobility/nobilityContext";
import { startTestWar } from "@/test-support/war";
import {
  allocateTreasury,
  CENTRAL_OFFICE_STIPEND_CAP,
  CENTRAL_OFFICE_STIPEND_FLOOR,
  clearTreasuryAllocationSnapshots,
  DEPARTMENT_BUDGET_MULTIPLIER_MAX,
  DEPARTMENT_BUDGET_MULTIPLIER_MIN,
  drawFromMarshalcyThenTreasury,
  ensureDepartmentBalances,
  FIELD_COMMANDER_STIPEND_FLOOR,
  getCentralOfficePersonalStipend,
  getFieldCommanderStipend,
  getHouseholdStipendRate,
  getMilitaryFundingCeiling,
  getMilitaryStructuralMultiplier,
  getRulerHouseholdStipend,
  getTreasuryAllocationSnapshots,
  HOUSEHOLD_STIPEND_CAP,
  payMilitaryUpkeep,
  payRulerHouseholdStipend
} from "./treasuryAllocation";

function makeRuler(overrides: Partial<Character> = {}): Character {
  return {
    i: 1,
    name: "Ruler",
    age: 40,
    gender: "male",
    culture: 0,
    titles: [],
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

describe("treasuryAllocation", () => {
  describe("getHouseholdStipendRate()", () => {
    it("returns the form-specific rate", () => {
      expect(getHouseholdStipendRate({ form: "Monarchy" })).toBe(0.25);
      expect(getHouseholdStipendRate({ form: "Republic" })).toBe(0.05);
      expect(getHouseholdStipendRate({ form: "Theocracy" })).toBe(0.08);
      expect(getHouseholdStipendRate({ form: "Union" })).toBe(0.08);
      expect(getHouseholdStipendRate({ form: "Anarchy" })).toBe(0.15);
    });

    it("falls back to the Monarchy rate for an unknown/missing form", () => {
      expect(getHouseholdStipendRate({ form: undefined })).toBe(0.25);
      expect(getHouseholdStipendRate({ form: "Something Else" })).toBe(0.25);
    });
  });

  describe("payRulerHouseholdStipend()", () => {
    it("skips (returns 0) when Characters context is not initialized", () => {
      const state = { i: 1, form: "Monarchy" } as unknown as State;
      expect(payRulerHouseholdStipend(state, 1000)).toBe(0);
    });

    describe("with Characters/Nobility context initialized", () => {
      afterEach(() => {
        clearNobilityContext();
        clearCharactersContext();
      });

      beforeEach(() => {
        const api = { worldContext } as unknown as ExtensionAPI;
        initNobilityContext(api);
        initCharactersContext(api);
        worldContext.pack = { characters: [] } as unknown as PackedGraph;
      });

      it("skips when domestic income is zero or negative", () => {
        const state = { i: 1, form: "Monarchy" } as unknown as State;
        expect(payRulerHouseholdStipend(state, 0)).toBe(0);
        expect(payRulerHouseholdStipend(state, -5)).toBe(0);
      });

      it("skips when the state has no ruler on file", () => {
        const state = { i: 1, form: "Monarchy" } as unknown as State;
        expect(payRulerHouseholdStipend(state, 1000)).toBe(0);
      });

      it("skips when the ruler id points at a dead or missing character", () => {
        const state = { i: 1, form: "Monarchy" } as unknown as State;
        setRulerId(state, 1);
        worldContext.pack.characters = [makeRuler({ dead: true })];

        expect(payRulerHouseholdStipend(state, 1000)).toBe(0);
      });

      it("pays the Monarchy household share capped at HOUSEHOLD_STIPEND_CAP from the household purse", () => {
        const state = { i: 1, form: "Monarchy", householdPurse: 100 } as unknown as State;
        setRulerId(state, 1);
        const ruler = makeRuler();
        worldContext.pack.characters = [ruler];

        // Raw 25% of 1000 = 250 → personal cap 15, drawn from L1
        const paid = payRulerHouseholdStipend(state, 1000);

        expect(paid).toBe(HOUSEHOLD_STIPEND_CAP);
        expect(ruler.wealth).toBe(HOUSEHOLD_STIPEND_CAP);
        expect(state.householdPurse).toBe(100 - HOUSEHOLD_STIPEND_CAP);
        expect(getRulerHouseholdStipend(state, 1000)).toBe(HOUSEHOLD_STIPEND_CAP);
      });

      it("accumulates wealth across multiple cycles instead of overwriting it", () => {
        const state = { i: 1, form: "Republic", householdPurse: 100 } as unknown as State;
        setRulerId(state, 1);
        const ruler = makeRuler({ wealth: 10 });
        worldContext.pack.characters = [ruler];

        // Republic 5% of 1000 = 50 → still capped at 15, from L1
        payRulerHouseholdStipend(state, 1000);
        payRulerHouseholdStipend(state, 1000);

        expect(ruler.wealth).toBe(10 + HOUSEHOLD_STIPEND_CAP * 2);
        expect(state.householdPurse).toBe(100 - HOUSEHOLD_STIPEND_CAP * 2);
      });

      it("pays nothing when the household purse is empty even if income is large", () => {
        const state = { i: 1, form: "Monarchy", householdPurse: 0, treasury: 0 } as unknown as State;
        setRulerId(state, 1);
        const ruler = makeRuler();
        worldContext.pack.characters = [ruler];

        expect(payRulerHouseholdStipend(state, 1000)).toBe(0);
        expect(ruler.wealth).toBe(0);
      });
    });
  });

  describe("creditHouseholdPurse() + allocateTreasury multi-ledger", () => {
    afterEach(() => {
      clearEconomyContext();
      clearNobilityContext();
      clearCharactersContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      initNobilityContext({ worldContext } as unknown as ExtensionAPI);
      initCharactersContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [], characters: [] } as unknown as PackedGraph;
    });

    it("moves the nominal household share L2→L1 then pays the capped personal stipend L1→L0", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        householdPurse: 0
      } as unknown as State;
      setRulerId(state, 1);
      const ruler = makeRuler({ i: 1 });
      worldContext.pack.characters = [ruler];
      worldContext.pack.states = [undefined, state] as unknown as State[];

      const allocation = allocateTreasury(state, 1000);

      // Nominal HH 25% = 250 → L1; depts 750 → L3a; personal cap 5 → L0 from L1
      expect(allocation.householdNominal).toBe(250);
      expect(allocation.householdPurseCredit).toBe(250);
      expect(allocation.household).toBe(HOUSEHOLD_STIPEND_CAP);
      expect(allocation.departmentBalancesCredit).toBe(750);
      expect(state.householdPurse).toBe(250 - HOUSEHOLD_STIPEND_CAP);
      expect(state.treasury).toBe(0);
      expect(state.departmentBalances?.marshalcy).toBe(350);
      expect(state.departmentBalances?.chancery).toBe(150);
      expect(ruler.wealth).toBe(HOUSEHOLD_STIPEND_CAP);
    });

    it("parks department cash in L3a when the office is vacant (no personal pay)", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        householdPurse: 0
      } as unknown as State;
      worldContext.pack.characters = [];
      worldContext.pack.states = [undefined, state] as unknown as State[];

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.officeStipendsPaid).toBe(0);
      expect(allocation.departmentBalancesCredit).toBe(750);
      expect(state.departmentBalances?.marshalcy).toBe(350);
      expect(state.departmentBalances?.ecclesiastica).toBe(60);
      expect(state.treasury).toBe(0);
    });
  });

  describe("getMilitaryStructuralMultiplier()", () => {
    it("is 1 for a sovereign Monarchy with no vassal diplomacy", () => {
      const state = { form: "Monarchy", diplomacy: ["Ally", "Enemy"] } as unknown as State;
      expect(getMilitaryStructuralMultiplier(state)).toBe(1);
    });

    it("applies the vassal multiplier when diplomacy includes Vassal", () => {
      const state = { form: "Monarchy", diplomacy: ["Vassal"] } as unknown as State;
      expect(getMilitaryStructuralMultiplier(state)).toBe(0.55);
    });

    it("applies the Union multiplier for Union-form states", () => {
      const state = { form: "Union", diplomacy: [] } as unknown as State;
      expect(getMilitaryStructuralMultiplier(state)).toBe(0.75);
    });

    it("stacks vassal and Union multipliers", () => {
      const state = { form: "Union", diplomacy: ["Vassal"] } as unknown as State;
      expect(getMilitaryStructuralMultiplier(state)).toBeCloseTo(0.55 * 0.75, 10);
    });
  });

  describe("getMilitaryFundingCeiling()", () => {
    it("uses the peacetime tolerance floor when the state is not at war, Enemy relation or not", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: ["Enemy"] } as unknown as State;
      expect(getMilitaryFundingCeiling(state)).toBe(0.6);
    });

    it("uses the tighter wartime tolerance floor when the state is at war", () => {
      onTestFinished(startTestWar(1));
      const state = { i: 1, form: "Monarchy", diplomacy: ["Enemy"] } as unknown as State;
      expect(getMilitaryFundingCeiling(state)).toBe(0.9);
    });

    it("combines the vassal structural multiplier with the peacetime floor (§4.3 worked example)", () => {
      const state = { form: "Union", diplomacy: ["Vassal"] } as unknown as State;
      // baseline(Union Marshalcy 20%) × structural(0.55×0.75) × peacetime(0.6) ≈ 6.6% per the design doc.
      expect(getMilitaryFundingCeiling(state)).toBeCloseTo(0.55 * 0.75 * 0.6, 2);
    });
  });

  describe("allocateTreasury()", () => {
    afterEach(() => {
      clearEconomyContext();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [] } as unknown as PackedGraph;
    });

    it("splits domestic income across all 7 departments per the form's baseline table", () => {
      const state = { i: 1, form: "Theocracy", diplomacy: [] } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.marshalcy).toBe(150); // 15%, no vassal/Union structural adjustment
      expect(allocation.household).toBe(0); // no Characters/Nobility context in this describe block
      expect(allocation.chancery).toBe(120);
      expect(allocation.stewardship).toBe(120);
      expect(allocation.spymastery).toBe(50);
      expect(allocation.ecclesiastica).toBe(430);
      expect(allocation.publicWorks).toBe(50);
    });

    it("scales the Marshalcy Budget down by the structural multiplier for a vassal", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: ["Vassal"] } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.marshalcy).toBe(rn(1000 * 0.35 * 0.55, 2));
    });

    it("reports militaryFundingRatio 1 (no discontent risk) when the state has no troops to pay for", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [], military: [] } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.militaryFundingRatio).toBe(1);
      expect(state.militaryFundingRatio).toBe(1);
      expect(state.militaryDiscontent ?? 0).toBe(0);
    });

    it("accumulates militaryDiscontent while the funding ratio stays underfunded, and decays once well-funded", () => {
      // Marshalcy Budget = 1000 × 0.35 = 350; Need is forced far above that so the ratio lands under 0.5.
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        military: [{ u: { Infantry: 100000 } }]
      } as unknown as State;

      allocateTreasury(state, 1000);
      expect(state.militaryFundingRatio).toBeLessThan(0.5);
      expect(state.militaryDiscontent).toBe(10); // strong gain, first cycle

      allocateTreasury(state, 1000);
      expect(state.militaryDiscontent).toBe(20); // strong gain again

      // Remove the troops so Need drops to 0 and the ratio becomes fully funded again.
      state.military = [];
      allocateTreasury(state, 1000);
      expect(state.militaryFundingRatio).toBe(1);
      expect(state.militaryDiscontent).toBe(15); // decays by 5
    });

    it("dispatches fmg:military-discontent-threshold exactly once when discontent crosses 100", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        military: [{ u: { Infantry: 100000 } }]
      } as unknown as State;
      const handler = vi.fn();
      document.addEventListener("fmg:military-discontent-threshold", handler);

      try {
        // Strong gain is 10/cycle; 11 cycles crosses the 100 threshold exactly once.
        for (let i = 0; i < 11; i++) allocateTreasury(state, 1000);
        expect(handler).toHaveBeenCalledTimes(1);
        expect((handler.mock.calls[0][0] as CustomEvent).detail).toEqual({ stateId: 1, discontent: 100 });

        allocateTreasury(state, 1000); // stays above threshold — must not re-fire
        expect(handler).toHaveBeenCalledTimes(1);
      } finally {
        document.removeEventListener("fmg:military-discontent-threshold", handler);
      }
    });
  });

  describe("allocateTreasury() central office stipends (payCentralOfficeStipends)", () => {
    afterEach(() => {
      clearEconomyContext();
      clearCharactersContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      initCharactersContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [], characters: [] } as unknown as PackedGraph;
    });

    it("pays each living central office holder from L3a department balances (not 100% of Budget)", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [], treasury: 1000 } as unknown as State;
      const chancellor = makeRuler({
        i: 10,
        titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }]
      });
      const marshal = makeRuler({
        i: 11,
        titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }]
      });
      worldContext.pack.characters = [chancellor, marshal];

      const allocation = allocateTreasury(state, 1000);

      // Nominal budgets still full for funding-ratio / overview; personal pay is share+cap from L3a.
      expect(allocation.chancery).toBe(150);
      expect(allocation.marshalcy).toBe(350);
      expect(chancellor.wealth).toBe(getCentralOfficePersonalStipend(150));
      expect(marshal.wealth).toBe(getCentralOfficePersonalStipend(350));
      expect(chancellor.wealth).toBeLessThanOrEqual(CENTRAL_OFFICE_STIPEND_CAP);
      expect(marshal.wealth).toBeLessThanOrEqual(CENTRAL_OFFICE_STIPEND_CAP);
      expect(marshal.wealth).toBeGreaterThanOrEqual(CENTRAL_OFFICE_STIPEND_FLOOR);
      expect(allocation.officeStipendsPaid).toBe(chancellor.wealth + marshal.wealth);
      // Institutional remainder stays in L3a
      expect(state.departmentBalances?.chancery).toBe(rn(150 - chancellor.wealth, 2));
      expect(state.departmentBalances?.marshalcy).toBe(rn(350 - marshal.wealth, 2));
    });

    it("leaves a vacant office's share in L3a instead of paying anyone", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [], treasury: 1000 } as unknown as State;
      worldContext.pack.characters = [];

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.officeStipendsPaid).toBe(0);
      expect(allocation.chancery).toBe(150); // nominal Budget unaffected by vacancy
      expect(state.departmentBalances?.chancery).toBe(150);
      expect(state.departmentBalances?.marshalcy).toBe(350);
    });

    it("does not pay a dead office holder", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [], treasury: 1000 } as unknown as State;
      const deadChancellor = makeRuler({
        i: 10,
        dead: true,
        titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }]
      });
      worldContext.pack.characters = [deadChancellor];

      allocateTreasury(state, 1000);

      expect(deadChancellor.wealth).toBe(0);
      expect(state.departmentBalances?.chancery).toBe(150);
    });

    it("does not pay a same-title office holder of a different state", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [], treasury: 1000 } as unknown as State;
      const otherStateChancellor = makeRuler({
        i: 10,
        titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 2 }]
      });
      worldContext.pack.characters = [otherStateChancellor];

      allocateTreasury(state, 1000);

      expect(otherStateChancellor.wealth).toBe(0);
    });

    it("keeps the nominal Marshalcy Budget (and militaryFundingRatio) unaffected by Marshal vacancy", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [], military: [], treasury: 1000 } as unknown as State;
      worldContext.pack.characters = [];

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.militaryFundingRatio).toBe(1); // no troops => Need 0 => ratio 1, unaffected by vacancy
      expect(allocation.marshalcy).toBe(350);
      expect(state.departmentBalances?.marshalcy).toBe(350);
    });
  });

  describe("allocateTreasury() field commander stipends (payFieldCommanderStipends)", () => {
    afterEach(() => {
      clearEconomyContext();
      clearCharactersContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      initCharactersContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [], characters: [] } as unknown as PackedGraph;
    });

    it("pays a regiment's living commander a share of that regiment's own upkeep from L3a.marshalcy", () => {
      const commander = makeRuler({
        i: 20,
        titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
      });
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        military: [{ state: 1, commanderId: 20, u: { Infantry: 100 } }]
      } as unknown as State;
      worldContext.pack.characters = [commander];

      const allocation = allocateTreasury(state, 1000);

      // regiment upkeep = 100 heads × 0.12/head = 12 (BASE_UPKEEP_PER_HEAD deliberately not
      // rescaled — see characterStipends.ts's ladder doc comment); stipend =
      // clamp(12 × 0.15, 1.5, 4.5) = 1.8, between the ×3-rescaled floor/cap.
      const expectedStipend = 1.8;
      expect(allocation.fieldCommanderStipendsPaid).toBe(expectedStipend);
      expect(commander.wealth).toBe(expectedStipend);
      expect(getFieldCommanderStipend({ u: { Infantry: 100 } })).toBe(expectedStipend);
      // No Marshal office holder → full marshalcy credit 350, then field pay 1.8 from L3a
      expect(state.departmentBalances?.marshalcy).toBe(rn(350 - expectedStipend, 2));
      expect(state.treasury).toBe(0);
    });

    it("applies the personal-pay floor when a company-scale regiment's upkeep would yield copper scraps", () => {
      const commander = makeRuler({
        i: 22,
        titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
      });
      // 80 heads (minimum independent command) → upkeep 9.6 → proportional 1.44, floor lifts to 1.5
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        military: [{ state: 1, commanderId: 22, u: { Infantry: 80 } }]
      } as unknown as State;
      worldContext.pack.characters = [commander];

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.fieldCommanderStipendsPaid).toBe(FIELD_COMMANDER_STIPEND_FLOOR);
      expect(commander.wealth).toBe(FIELD_COMMANDER_STIPEND_FLOOR);
      expect(state.departmentBalances?.marshalcy).toBe(rn(350 - FIELD_COMMANDER_STIPEND_FLOOR, 2));
    });

    it("pays nothing to a commander attached to a sub-company remnant", () => {
      const commander = makeRuler({
        i: 24,
        titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
      });
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        military: [{ state: 1, commanderId: 24, a: 17, u: { Infantry: 17 } }]
      } as unknown as State;
      worldContext.pack.characters = [commander];

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.fieldCommanderStipendsPaid).toBe(0);
      expect(commander.wealth).toBe(0);
      expect(state.departmentBalances?.marshalcy).toBe(350);
    });

    it("never pays the capital guard's commander (already paid as Marshal via officeStipendsPaid)", () => {
      const marshal = makeRuler({
        i: 21,
        titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }]
      });
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        military: [{ state: 1, commanderId: 21, isCapitalGuard: true, u: { Infantry: 100 } }]
      } as unknown as State;
      worldContext.pack.characters = [marshal];

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.fieldCommanderStipendsPaid).toBe(0);
      expect(marshal.wealth).toBe(getCentralOfficePersonalStipend(350));
    });

    it("skips a regiment with no living dedicated officer", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        military: [{ state: 1, u: { Infantry: 100 } }]
      } as unknown as State;
      worldContext.pack.characters = [];

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.fieldCommanderStipendsPaid).toBe(0);
    });

    it("pays nothing when both marshalcy and public treasury are empty", () => {
      const commander = makeRuler({
        i: 23,
        titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
      });
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 0,
        military: [{ state: 1, commanderId: 23, u: { Infantry: 100 } }]
      } as unknown as State;
      worldContext.pack.characters = [commander];

      // income 0 → no L2 credit path; empty purses
      const allocation = allocateTreasury(state, 0);

      expect(allocation.fieldCommanderStipendsPaid).toBe(0);
      expect(commander.wealth).toBe(0);
    });
  });

  describe("capDepartmentBalances() / departmentBalanceRemit (PR-17a)", () => {
    afterEach(() => {
      clearEconomyContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [] } as unknown as PackedGraph;
    });

    it("caps a non-marshalcy department balance at nominal × CAP_CYCLES and remits the excess to state.treasury", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        departmentBalances: { marshalcy: 0, chancery: 5000, stewardship: 0, spymastery: 0, ecclesiastica: 0 }
      } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      // Chancery nominal this cycle = 1000 × 0.15 = 150; cap = 150 × 6 = 900.
      // Pre-existing 5000 + this cycle's 150 credit = 5150, over cap by 4250.
      expect(allocation.departmentBalanceRemit).toBe(4250);
      expect(state.departmentBalances?.chancery).toBe(900);
      expect(state.treasury).toBe(4250);
    });

    it("does not cap the marshalcy balance (actively drawn down by upkeep, not dead weight)", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        departmentBalances: { marshalcy: 5000, chancery: 0, stewardship: 0, spymastery: 0, ecclesiastica: 0 }
      } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.departmentBalanceRemit).toBe(0);
      expect(state.departmentBalances?.marshalcy).toBe(rn(5000 + 350, 2));
    });

    it("leaves an existing balance untouched when this cycle's nominal budget is 0 (no income to anchor the cap to)", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 0,
        departmentBalances: { marshalcy: 0, chancery: 5000, stewardship: 0, spymastery: 0, ecclesiastica: 0 }
      } as unknown as State;

      const allocation = allocateTreasury(state, 0);

      expect(allocation.departmentBalanceRemit).toBe(0);
      expect(state.departmentBalances?.chancery).toBe(5000);
      expect(state.treasury).toBe(0);
    });
  });

  describe("applyDepartmentBudgetOverride() / departmentBudgetMultiplier (PR-17c)", () => {
    afterEach(() => {
      clearEconomyContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [] } as unknown as PackedGraph;
    });

    it("cuts a department's nominal budget without redistributing the freed share to marshalcy or other departments", () => {
      const state = {
        i: 1,
        form: "Theocracy",
        diplomacy: [],
        departmentBudgetMultiplier: { ecclesiastica: 0.5 }
      } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.ecclesiastica).toBe(215); // 1000 × 0.43 × 0.5, halved from the unmodified 430
      expect(allocation.marshalcy).toBe(150); // untouched — no compensating boost
      expect(allocation.chancery).toBe(120);
      expect(allocation.stewardship).toBe(120);
      expect(allocation.spymastery).toBe(50);
    });

    it("clamps an out-of-range multiplier to [DEPARTMENT_BUDGET_MULTIPLIER_MIN, MAX]", () => {
      const state = {
        i: 1,
        form: "Theocracy",
        diplomacy: [],
        departmentBudgetMultiplier: { ecclesiastica: 5, chancery: 0.01 }
      } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.ecclesiastica).toBe(rn(1000 * 0.43 * DEPARTMENT_BUDGET_MULTIPLIER_MAX, 2));
      expect(allocation.chancery).toBe(rn(1000 * 0.12 * DEPARTMENT_BUDGET_MULTIPLIER_MIN, 2));
    });

    it("never touches marshalcy or household — only Chancery/Stewardship/Spymastery/Ecclesiastica are adjustable", () => {
      const state = {
        i: 1,
        form: "Theocracy",
        diplomacy: [],
        // Only the 4 adjustable keys exist on the type; marshalcy/household have no lever here.
        departmentBudgetMultiplier: { chancery: 0.5, stewardship: 0.5, spymastery: 0.5, ecclesiastica: 0.5 }
      } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.marshalcy).toBe(150); // unaffected by any non-marshalcy cut
    });

    it("leaves the freed share unspent in state.treasury as real savings, not redistributed elsewhere", () => {
      const cutState = {
        i: 1,
        form: "Theocracy",
        diplomacy: [],
        treasury: 1000,
        departmentBudgetMultiplier: { ecclesiastica: 0.5 }
      } as unknown as State;
      const baselineState = { i: 1, form: "Theocracy", diplomacy: [], treasury: 1000 } as unknown as State;

      allocateTreasury(cutState, 1000);
      allocateTreasury(baselineState, 1000);

      expect(baselineState.treasury).toBe(0); // fully committed away, as before this PR
      expect(cutState.treasury).toBe(215); // exactly the freed ecclesiastica share (430 − 215)
    });

    it("is a no-op when departmentBudgetMultiplier is unset (existing states/saves unaffected)", () => {
      const state = { i: 1, form: "Theocracy", diplomacy: [] } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.ecclesiastica).toBe(430);
    });

    describe("council approval gate (PR-17f)", () => {
      function makeApprovals(overrides: Partial<NonNullable<State["councilApprovals"]>> = {}) {
        return {
          debtIssue: true,
          warFooting: true,
          extraordinaryTax: true,
          militaryExpansion: true,
          cutChancery: true,
          cutStewardship: true,
          cutSpymastery: true,
          cutEcclesiastica: true,
          ...overrides
        };
      }

      it("blocks a cut (reverts to baseline) when the department's council line is not approved", () => {
        const state = {
          i: 1,
          form: "Theocracy",
          diplomacy: [],
          departmentBudgetMultiplier: { ecclesiastica: 0.5 },
          councilApprovals: makeApprovals({ cutEcclesiastica: false })
        } as unknown as State;

        const allocation = allocateTreasury(state, 1000);

        expect(allocation.ecclesiastica).toBe(430); // unmodified baseline — the cut did not go through
      });

      it("applies a cut once the department's council line is approved", () => {
        const state = {
          i: 1,
          form: "Theocracy",
          diplomacy: [],
          departmentBudgetMultiplier: { ecclesiastica: 0.5 },
          councilApprovals: makeApprovals({ cutEcclesiastica: true })
        } as unknown as State;

        const allocation = allocateTreasury(state, 1000);

        expect(allocation.ecclesiastica).toBe(215);
      });

      it("never gates a boost (multiplier ≥ 1) regardless of council approval", () => {
        const state = {
          i: 1,
          form: "Theocracy",
          diplomacy: [],
          departmentBudgetMultiplier: { ecclesiastica: 1.5 },
          councilApprovals: makeApprovals({ cutEcclesiastica: false })
        } as unknown as State;

        const allocation = allocateTreasury(state, 1000);

        expect(allocation.ecclesiastica).toBe(645); // 430 × 1.5, unaffected by the (irrelevant) cut line
      });

      it("defaults to permissive when no council snapshot exists yet (pre-PR-17f behavior preserved)", () => {
        const state = {
          i: 1,
          form: "Theocracy",
          diplomacy: [],
          departmentBudgetMultiplier: { ecclesiastica: 0.5 }
          // councilApprovals intentionally omitted
        } as unknown as State;

        const allocation = allocateTreasury(state, 1000);

        expect(allocation.ecclesiastica).toBe(215);
      });
    });
  });

  describe("departmentServiceLevel (PR-17b)", () => {
    afterEach(() => {
      clearEconomyContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [] } as unknown as PackedGraph;
    });

    it("stays at the healthy default (1) while the treasury fully covers household + department budgets", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [], treasury: 100000 } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.departmentServiceLevel).toEqual({
        chancery: 1,
        stewardship: 1,
        spymastery: 1,
        ecclesiastica: 1,
        publicWorks: 1
      });
      expect(state.departmentServiceLevel).toEqual(allocation.departmentServiceLevel);
    });

    it("smooths (EWMA) toward 0 across consecutive cycles where the treasury cannot afford any department credit", () => {
      // Household alone (250) exceeds a 100 treasury, so creditDepartmentBalances sees 0
      // available and departmentBalancesCredit is 0 every cycle — deptFundingScale = 0.
      const state = { i: 1, form: "Monarchy", diplomacy: [], treasury: 100 } as unknown as State;

      allocateTreasury(state, 1000);
      expect(state.departmentServiceLevel?.chancery).toBe(0.75); // 1 + (0 − 1) × 0.25

      state.treasury = 100; // caller re-credits a thin cycle's income before the next call
      allocateTreasury(state, 1000);
      expect(state.departmentServiceLevel?.chancery).toBe(0.5625); // 0.75 + (0 − 0.75) × 0.25

      // Monotonically decreasing while starved, and never negative.
      state.treasury = 100;
      allocateTreasury(state, 1000);
      expect(state.departmentServiceLevel?.chancery).toBeLessThan(0.5625);
      expect(state.departmentServiceLevel?.chancery).toBeGreaterThan(0);
      // The uniform pro-rata scale applies identically to all 5 non-marshalcy departments.
      expect(state.departmentServiceLevel?.stewardship).toBe(state.departmentServiceLevel?.chancery);
      expect(state.departmentServiceLevel?.spymastery).toBe(state.departmentServiceLevel?.chancery);
      expect(state.departmentServiceLevel?.ecclesiastica).toBe(state.departmentServiceLevel?.chancery);
      expect(state.departmentServiceLevel?.publicWorks).toBe(state.departmentServiceLevel?.chancery);
    });

    it("does not update departmentServiceLevel when this cycle's domestic income is 0 (no data to anchor the scale to)", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 0,
        departmentServiceLevel: {
          chancery: 0.4,
          stewardship: 0.4,
          spymastery: 0.4,
          ecclesiastica: 0.4,
          publicWorks: 0.4
        }
      } as unknown as State;

      // income 0 → desiredDeptTotal 0 → deptFundingScale defaults to 1 (no penalty applied),
      // which the EWMA still nudges the stored level toward.
      allocateTreasury(state, 0);

      expect(state.departmentServiceLevel?.chancery).toBe(0.55); // 0.4 + (1 − 0.4) × 0.25
    });
  });

  describe("departmentActualCredit (PR-17e)", () => {
    afterEach(() => {
      clearEconomyContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [] } as unknown as PackedGraph;
    });

    it("equals the nominal per-department budget when the treasury fully covers this cycle's credit", () => {
      const state = { i: 1, form: "Theocracy", diplomacy: [], treasury: 100000 } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.departmentActualCredit).toEqual({
        marshalcy: 150,
        chancery: 120,
        stewardship: 120,
        spymastery: 50,
        ecclesiastica: 430,
        publicWorks: 50
      });
    });

    it("scales every department's actual credit by the same pro-rata factor when the treasury is short, and sums to departmentBalancesCredit", () => {
      // Household (80) + 460 of the 920 desired department total = 540 available.
      const state = { i: 1, form: "Theocracy", diplomacy: [], treasury: 540 } as unknown as State;

      const allocation = allocateTreasury(state, 1000);

      expect(allocation.departmentActualCredit).toEqual({
        marshalcy: 75,
        chancery: 60,
        stewardship: 60,
        spymastery: 25,
        ecclesiastica: 215,
        publicWorks: 25
      });
      const sum = Object.values(allocation.departmentActualCredit).reduce((total, value) => total + value, 0);
      expect(sum).toBe(allocation.departmentBalancesCredit);
    });
  });

  describe("allocateTreasury() war footing reweight (PR-6)", () => {
    afterEach(() => {
      clearEconomyContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [] } as unknown as PackedGraph;
    });

    it("raises nominal marshalcy Budget when warFooting is on", () => {
      const peacetime = { i: 1, form: "Monarchy", diplomacy: [], treasury: 1000 } as unknown as State;
      const wartime = {
        i: 2,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        warFooting: true
      } as unknown as State;

      const peaceAlloc = allocateTreasury(peacetime, 1000);
      const warAlloc = allocateTreasury(wartime, 1000);

      expect(warAlloc.marshalcy).toBeGreaterThan(peaceAlloc.marshalcy);
      expect(warAlloc.householdNominal).toBeLessThan(peaceAlloc.householdNominal);
    });

    it("sets militaryMobilizationBoost only when war footing and overfunded", () => {
      // No troops → Need 0 → funding ratio 1 → no overfund boost
      const state = {
        i: 1,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        warFooting: true,
        military: []
      } as unknown as State;
      allocateTreasury(state, 1000);
      expect(state.militaryMobilizationBoost).toBe(0);

      // Tiny army → Need small → Budget >> Need → boost
      const rich = {
        i: 2,
        form: "Monarchy",
        diplomacy: [],
        treasury: 1000,
        warFooting: true,
        military: [{ state: 2, u: { Infantry: 1 } }]
      } as unknown as State;
      allocateTreasury(rich, 1000);
      expect(rich.militaryFundingRatio).toBeGreaterThan(1);
      expect(rich.militaryMobilizationBoost).toBeGreaterThan(0);
    });
  });

  describe("drawFromMarshalcyThenTreasury() / payMilitaryUpkeep() (PR-5)", () => {
    it("draws from L3a.marshalcy before touching L2 public treasury", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        treasury: 40,
        departmentBalances: { marshalcy: 100, chancery: 0, stewardship: 0, spymastery: 0, ecclesiastica: 0 }
      } as unknown as State;

      const result = drawFromMarshalcyThenTreasury(state, 70);

      expect(result).toEqual({ fromMarshalcy: 70, fromTreasury: 0, paid: 70 });
      expect(state.departmentBalances?.marshalcy).toBe(30);
      expect(state.treasury).toBe(40);
    });

    it("spills the remainder onto L2 when marshalcy is short", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        treasury: 50,
        departmentBalances: { marshalcy: 20, chancery: 0, stewardship: 0, spymastery: 0, ecclesiastica: 0 }
      } as unknown as State;

      const result = drawFromMarshalcyThenTreasury(state, 60);

      expect(result).toEqual({ fromMarshalcy: 20, fromTreasury: 40, paid: 60 });
      expect(state.departmentBalances?.marshalcy).toBe(0);
      expect(state.treasury).toBe(10);
    });

    it("pays only what both purses can cover (no debt, no free money)", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        treasury: 5,
        departmentBalances: { marshalcy: 10, chancery: 0, stewardship: 0, spymastery: 0, ecclesiastica: 0 }
      } as unknown as State;

      const result = drawFromMarshalcyThenTreasury(state, 100);

      expect(result).toEqual({ fromMarshalcy: 10, fromTreasury: 5, paid: 15 });
      expect(state.departmentBalances?.marshalcy).toBe(0);
      expect(state.treasury).toBe(0);
    });

    it("payMilitaryUpkeep settles troop Need from marshalcy first", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        treasury: 0,
        departmentBalances: { marshalcy: 200, chancery: 0, stewardship: 0, spymastery: 0, ecclesiastica: 0 }
      } as unknown as State;
      // Pass Need explicitly so this unit test does not depend on militaryLogistics worldContext.
      const result = payMilitaryUpkeep(state, 12);

      expect(result.need).toBe(12);
      expect(result.paid).toBe(12);
      expect(result.fromMarshalcy).toBe(12);
      expect(result.fromTreasury).toBe(0);
      expect(state.departmentBalances?.marshalcy).toBe(188);
      expect(state.treasury).toBe(0);
    });

    it("leaves other department balances untouched when paying military costs", () => {
      const state = {
        i: 1,
        form: "Monarchy",
        treasury: 0,
        departmentBalances: {
          marshalcy: 5,
          chancery: 99,
          stewardship: 40,
          spymastery: 10,
          ecclesiastica: 7
        }
      } as unknown as State;

      drawFromMarshalcyThenTreasury(state, 5);

      expect(state.departmentBalances?.chancery).toBe(99);
      expect(state.departmentBalances?.stewardship).toBe(40);
      expect(state.departmentBalances?.spymastery).toBe(10);
      expect(state.departmentBalances?.ecclesiastica).toBe(7);
      expect(state.departmentBalances?.marshalcy).toBe(0);
    });

    it("creates departmentBalances if missing when drawing", () => {
      const state = { i: 1, form: "Monarchy", treasury: 25 } as unknown as State;

      const result = drawFromMarshalcyThenTreasury(state, 10);

      expect(result).toEqual({ fromMarshalcy: 0, fromTreasury: 10, paid: 10 });
      expect(ensureDepartmentBalances(state).marshalcy).toBe(0);
      expect(state.treasury).toBe(15);
    });
  });

  describe("getTreasuryAllocationSnapshots() / clearTreasuryAllocationSnapshots()", () => {
    afterEach(() => {
      clearEconomyContext();
      clearTreasuryAllocationSnapshots();
    });

    beforeEach(() => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      worldContext.pack = { states: [] } as unknown as PackedGraph;
      clearTreasuryAllocationSnapshots();
    });

    it("is empty before any allocateTreasury() call", () => {
      expect(getTreasuryAllocationSnapshots()).toEqual([]);
    });

    it("records the latest breakdown per state, keyed by stateId", () => {
      const state = { i: 7, form: "Monarchy", diplomacy: [] } as unknown as State;

      allocateTreasury(state, 1000);
      const [snapshot] = getTreasuryAllocationSnapshots();

      expect(snapshot).toMatchObject({ stateId: 7, domesticIncome: 1000, marshalcy: 350, ecclesiastica: 60 });
    });

    it("overwrites rather than accumulates on repeated calls for the same state", () => {
      const state = { i: 1, form: "Monarchy", diplomacy: [] } as unknown as State;

      allocateTreasury(state, 1000);
      allocateTreasury(state, 2000);

      const snapshots = getTreasuryAllocationSnapshots();
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].domesticIncome).toBe(2000);
    });

    it("clears all recorded snapshots", () => {
      allocateTreasury({ i: 1, form: "Monarchy", diplomacy: [] } as unknown as State, 1000);
      clearTreasuryAllocationSnapshots();

      expect(getTreasuryAllocationSnapshots()).toEqual([]);
    });
  });
});
