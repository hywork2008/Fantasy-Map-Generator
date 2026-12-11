import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSolidarity, setSolidarity } from "@/extensions/characters/backstoryProfile";
import { clearCharactersContext, initCharactersContext } from "@/extensions/characters/charactersContext";
import type { WorldRoster } from "@/extensions/characters/roster/types";
import {
  clearEconomyContext,
  initEconomyContext,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { setMoneyLedger } from "@/extensions/economy/generators/accounts";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import {
  clearNobilityContext,
  ensureHoldingGovernance,
  getHoldingGovernance,
  getHoldingsLedger,
  initNobilityContext,
  setHoldingGovernance,
  setHoldingsLedger,
  setRulerId
} from "@/extensions/nobility/nobilityContext";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getHoldingEffectiveRentRate, getHoldingMillMultureShare, previewGovernanceAction } from "./governanceActions";
import {
  advanceRebellionStage,
  concedeHoldingUprising,
  findForeignDefectionCandidates,
  HYSTERESIS_CALM_MONTHS,
  resolveUprisingDefection,
  suppressHoldingUprising,
  TAX_REFUSAL_ESCALATION_MONTHS,
  tickHoldingGovernanceRebellion
} from "./governanceRebellion";
import { createDefaultHoldingGovernanceState } from "./governanceTypes";
import type { NobleHolding } from "./types";

describe("governanceRebellion (Phase 4)", () => {
  let api: SimulationExtensionAPI;
  let market: Market;
  let ledgerSum: number;

  beforeEach(() => {
    ledgerSum = 0;
    market = {
      i: 1,
      name: "Market",
      centerBurg: 1,
      stateId: 1,
      goods: {},
      marketTreasury: { balance: 200 },
      foodLedger: { ruralHouseholdWealth: 500, exportable: 20, storageOverflow: 0 }
    } as unknown as Market;

    api = {
      worldContext: {
        options: { year: 1200, historicalPeriod: "highMedieval" },
        pack: {
          states: [
            { i: 0 },
            {
              i: 1,
              name: "HomeRealm",
              capital: 1,
              treasury: 300,
              culture: 1,
              religion: 1,
              civilUnrest: 0,
              diplomacy: ["x", "x", "Enemy", "Ally"]
            },
            {
              i: 2,
              name: "RivalRealm",
              capital: 2,
              treasury: 300,
              culture: 1,
              religion: 1,
              diplomacy: ["x", "Enemy", "x", "Neutral"]
            },
            {
              i: 3,
              name: "AllyRealm",
              capital: 3,
              treasury: 300,
              culture: 2,
              religion: 2,
              diplomacy: ["x", "Ally", "Neutral", "x"]
            }
          ],
          burgs: [
            { i: 0 },
            { i: 1, state: 1, cell: 1, market: 1, name: "Capital", population: 10, security: 70, discontent: 0.1 },
            { i: 2, state: 2, cell: 4, market: 1, name: "RivalCap", population: 8, security: 70, discontent: 0.1 },
            { i: 3, state: 3, cell: 5, market: 1, name: "AllyCap", population: 8, security: 70, discontent: 0.1 },
            { i: 4, state: 1, cell: 2, market: 1, name: "BorderTown", population: 4, security: 65, discontent: 0.1 }
          ],
          cells: {
            i: [0, 1, 2, 3, 4, 5],
            h: [10, 35, 35, 35, 35, 35],
            pop: [0, 10, 10, 10, 10, 10],
            state: [0, 1, 1, 1, 2, 3],
            burg: [0, 1, 4, 0, 2, 3],
            culture: [0, 1, 1, 1, 1, 2],
            religion: [0, 1, 1, 1, 1, 2],
            c: [[], [2, 3], [1, 4], [1, 5], [2], [3]],
            area: [0, 1, 1, 1, 1, 1],
            province: [0, 1, 1, 1, 2, 3]
          },
          provinces: [{ i: 0 }, { i: 1, state: 1, burg: 1 }, { i: 2, state: 2, burg: 2 }, { i: 3, state: 3, burg: 3 }],
          characters: [
            {
              i: 1,
              state: 1,
              wealth: 500,
              prestige: 20,
              personality: { compassion: 50, greed: 50, honor: 70, boldness: 50 }
            },
            {
              i: 10,
              state: 1,
              wealth: 500,
              prestige: 20,
              personality: { compassion: 30, greed: 70, honor: 40, boldness: 50 }
            },
            {
              i: 20,
              state: 2,
              wealth: 500,
              prestige: 20,
              personality: { compassion: 40, greed: 60, honor: 40, boldness: 70 }
            },
            {
              i: 30,
              state: 3,
              wealth: 500,
              prestige: 20,
              personality: { compassion: 70, greed: 30, honor: 80, boldness: 40 }
            }
          ]
        }
      },
      simulationContext: {
        currentYear: 1200,
        currentMonth: 1,
        currentDay: 1,
        extensions: { nobility: {}, economy: {} }
      },
      isExtensionEnabled: () => true,
      events: new EventTarget()
    } as unknown as SimulationExtensionAPI;

    initNobilityContext(api);
    initEconomyContext(api);
    setMarkets([market]);
    setMarketCellColumn(new Int32Array([0, 1, 1, 1, 1, 1]));

    setRulerId(api.worldContext.pack.states[1]!, 1);
    setRulerId(api.worldContext.pack.states[2]!, 20);
    setRulerId(api.worldContext.pack.states[3]!, 30);
    setSolidarity(api.worldContext.pack.characters![0]!, 10, 50);

    const holdings: NobleHolding[] = [
      {
        id: 1,
        stateId: 1,
        dignity: "earl",
        office: "none",
        tenure: "fief",
        cellIds: [2],
        provinceIds: [1],
        burgIds: [4],
        knightFees: 6,
        holderKind: "character",
        holderCharacterId: 10,
        hereditary: true,
        frontier: false,
        seatName: "BorderTown",
        seatBurgId: 4
      },
      {
        id: 2,
        stateId: 1,
        dignity: "baron",
        office: "none",
        tenure: "fief",
        cellIds: [3],
        provinceIds: [1],
        burgIds: [],
        knightFees: 3,
        holderKind: "character",
        holderCharacterId: 10,
        hereditary: true,
        frontier: false,
        seatName: "AllyBorder",
        seatBurgId: 0
      }
    ];
    setHoldingsLedger(holdings);

    setMoneyLedger({
      post(_kind, _channel, delta) {
        ledgerSum += delta;
      }
    });
  });

  afterEach(() => {
    clearCharactersContext();
    setMoneyLedger(null);
    clearEconomyContext();
    clearNobilityContext();
  });

  it("enforces 5-stage escalation, 12-month hysteresis de-escalation, and 24-month taxRefusal escalation", () => {
    let s = createDefaultHoldingGovernanceState(1);
    s = advanceRebellionStage({ ...s, unrest: 26 });
    expect(s.rebellionStage).toBe("grumbling");

    // Stays in grumbling when unrest=20 (above 15 calm threshold).
    s = advanceRebellionStage({ ...s, unrest: 20, opinion: 0 });
    expect(s.rebellionStage).toBe("grumbling");
    expect(s.calmMonthsInStage).toBe(0);

    // 12 consecutive months below threshold de-escalates to compliant.
    for (let m = 0; m < HYSTERESIS_CALM_MONTHS - 1; m++) {
      s = advanceRebellionStage({ ...s, unrest: 10, opinion: 0 });
      expect(s.rebellionStage).toBe("grumbling");
    }
    s = advanceRebellionStage({ ...s, unrest: 10, opinion: 0 });
    expect(s.rebellionStage).toBe("compliant");

    // 24 consecutive worsening months in taxRefusal escalates to uprising even below unrest 85.
    s = advanceRebellionStage({ ...s, unrest: 70, opinion: -70 });
    expect(s.rebellionStage).toBe("taxRefusal");
    for (let m = 1; m < TAX_REFUSAL_ESCALATION_MONTHS - 1; m++) {
      s = advanceRebellionStage({ ...s, unrest: 70, opinion: -70 });
      expect(s.rebellionStage).toBe("taxRefusal");
    }
    s = advanceRebellionStage({ ...s, unrest: 70, opinion: -70 });
    expect(s.rebellionStage).toBe("uprising");

    // Uprising never de-escalates automatically.
    s = advanceRebellionStage({ ...s, unrest: 0, opinion: 80 });
    expect(s.rebellionStage).toBe("uprising");
  });

  it("applies rent collection penalties, mill multure suspension, tenant flight, and taxRefusal royal appeal", () => {
    setHoldingGovernance(1, {
      ...createDefaultHoldingGovernanceState(1),
      rebellionStage: "grumbling",
      unrest: 30
    });
    expect(getHoldingEffectiveRentRate(1, 0.16, 1200)).toBeCloseTo(0.152, 4);
    const grumblingCorvee = previewGovernanceAction(1, "build_irrigation", { laborMode: "corvee", targetCellId: 2 });
    expect(grumblingCorvee?.durationMonths).toBe(8); // 6 * 1.25 = 7.5 -> ceil 8

    // Evasion: flight moves rural pop to neighbor while conserving total population, blocks corvee.
    setHoldingGovernance(1, {
      ...createDefaultHoldingGovernanceState(1),
      rebellionStage: "evasion",
      unrest: 50
    });
    expect(getHoldingEffectiveRentRate(1, 0.16, 1200)).toBeCloseTo(0.136, 4);
    expect(previewGovernanceAction(1, "build_irrigation", { laborMode: "corvee", targetCellId: 2 })?.reason).toBe(
      "rebellion_blocked"
    );
    const totalPopBefore = api.worldContext.pack.cells.pop.reduce((a: number, b: number) => a + b, 0);
    tickHoldingGovernanceRebellion({ isAnnualBoundary: true, playerCharacterId: 10 });
    const totalPopAfter = api.worldContext.pack.cells.pop.reduce((a: number, b: number) => a + b, 0);
    expect(api.worldContext.pack.cells.pop[2]).toBeLessThan(10);
    expect(totalPopAfter).toBeCloseTo(totalPopBefore, 2);

    // Tax refusal: -50% rent, 0 mill multure, ruler solidarity drop, burg.discontent spillover, money conserved, state.civilUnrest untouched.
    setHoldingGovernance(1, {
      ...createDefaultHoldingGovernanceState(1),
      rebellionStage: "taxRefusal",
      unrest: 76
    });
    expect(getHoldingEffectiveRentRate(1, 0.16, 1200)).toBeCloseTo(0.08, 4);
    expect(getHoldingMillMultureShare(1, 0.0625)).toBe(0);
    const solidarityBefore = getSolidarity(api.worldContext.pack.characters![0]!, 10);
    const discontentBefore = api.worldContext.pack.burgs[4]!.discontent ?? 0;
    tickHoldingGovernanceRebellion({ isAnnualBoundary: true, playerCharacterId: 10 });
    expect(getSolidarity(api.worldContext.pack.characters![0]!, 10)).toBeLessThan(solidarityBefore);
    expect(api.worldContext.pack.burgs[4]!.discontent).toBeGreaterThan(discontentBefore);
    expect((api.worldContext.pack.states[1] as unknown as { civilUnrest: number }).civilUnrest).toBe(0);
    expect(Math.abs(ledgerSum)).toBeLessThan(0.05);
  });

  it("supports uprising suppression and Charter of Liberties concession with 5-year lock and money conservation", () => {
    setHoldingGovernance(1, {
      ...createDefaultHoldingGovernanceState(1),
      rebellionStage: "uprising",
      unrest: 90,
      customaryTrust: 50,
      uprisingMonths: 2
    });
    expect(getHoldingEffectiveRentRate(1, 0.16, 1200)).toBe(0);
    expect(previewGovernanceAction(1, "build_irrigation", { targetCellId: 2 })?.reason).toBe("uprising_active");

    const sup = suppressHoldingUprising(1);
    expect(sup.ok).toBe(true);
    expect(sup.outcome).toBe("suppressed");
    expect(getHoldingGovernance(1)?.rebellionStage).toBe("evasion");
    expect(getHoldingGovernance(1)?.unrest).toBe(45);
    expect(getHoldingGovernance(1)?.customaryTrust).toBe(25);
    expect(api.worldContext.pack.cells.pop[2]).toBeCloseTo(9.5, 2);

    // Now test Charter of Liberties concession.
    setHoldingGovernance(1, {
      ...ensureHoldingGovernance(1),
      rebellionStage: "uprising",
      unrest: 90
    });
    const conc = concedeHoldingUprising(1);
    expect(conc.ok).toBe(true);
    expect(conc.outcome).toBe("conceded");
    expect(conc.reparationsPaid).toBeGreaterThan(0);
    expect(Math.abs(ledgerSum)).toBeLessThan(0.05);
    const after = getHoldingGovernance(1)!;
    expect(after.rebellionStage).toBe("grumbling");
    expect(after.burdenCorvee).toBe(0);
    expect(after.customaryRentDelta).toBeLessThanOrEqual(-0.04);
    expect(after.justicePolicy).toBe("fair");
    expect(after.charterLockedUntilYear).toBe(1205);
    // Attempting to revoke corvee commutation during lock is blocked.
    const revoke = previewGovernanceAction(1, "set_corvee_commutation", { burdenCorvee: 2 });
    expect(revoke?.canExecute).toBe(false);
    expect(revoke?.reason).toBe("charter_locked");
  });

  it("folds a confiscated holding into the existing crown demesne instead of adding a second crown", () => {
    const ledger = api.simulationContext.extensions.nobility.holdings as NobleHolding[];
    ledger.push({
      id: 9,
      stateId: 1,
      dignity: null,
      office: "none",
      tenure: "demesne",
      cellIds: [1],
      shares: [],
      provinceIds: [1],
      burgIds: [1],
      knightFees: 2,
      holderKind: "crown",
      hereditary: true,
      frontier: false,
      seatName: "Crown",
      seatBurgId: 1
    });
    // The deposed lord's roster appointment must close, or the ledger would restore him.
    const roster = {
      organizations: [{ id: "holding:2", name: "AllyBorder", kind: "territory", stateId: 1 }],
      roles: [{ id: "holding:2:holder", organizationId: "holding:2", name: "Baron", count: 1 }],
      slots: [{ id: "holding:2:holder:0:g0", roleId: "holding:2:holder", ordinal: 0, characterId: 10 }],
      appointments: [{ roleId: "holding:2:holder", ordinal: 0, slotId: "holding:2:holder:0:g0", startYear: 1190 }]
    } as unknown as WorldRoster;
    api.simulationContext.extensions.characters = { roster };
    initCharactersContext(api);
    setHoldingGovernance(2, { ...createDefaultHoldingGovernanceState(2), rebellionStage: "uprising", unrest: 90 });
    const result = resolveUprisingDefection(2);
    expect(roster.appointments[0]!.endYear).toBe(1200);
    expect(roster.roles[0]!.count).toBe(0);
    expect(result.outcome).toBe("crown_confiscated");
    const crown = getHoldingsLedger().find(h => h.id === 9)!;
    const confiscated = getHoldingsLedger().find(h => h.id === 2)!;
    expect(crown.cellIds).toEqual([1, 3]);
    expect(crown.knightFees).toBe(5);
    expect(confiscated.retiredYear).toBe(1200);
    expect(confiscated.holderCharacterId).toBeUndefined();
    expect(ledger.filter(h => h.holderKind === "crown" && h.retiredYear === undefined)).toHaveLength(1);
    expect(Math.abs(ledgerSum)).toBeLessThan(0.05);
  });

  it("handles 2-stage uprising defection: domestic commune/crown and gated foreign defection", () => {
    // Stage 1 (default): holding 1 with seatBurgId=4 becomes commune; holding 2 without seatBurgId becomes crown.
    setHoldingGovernance(1, { ...createDefaultHoldingGovernanceState(1), rebellionStage: "uprising", unrest: 90 });
    const domesticCommune = resolveUprisingDefection(1, { allowForeignDefection: false });
    expect(domesticCommune.outcome).toBe("commune");

    // Stage 2: holding 2 borders AllyRealm (state 3) whose honorable ruler (honor=80) refuses defection -> crown fallback.
    setHoldingGovernance(2, { ...createDefaultHoldingGovernanceState(2), rebellionStage: "uprising", unrest: 90 });
    const allyCandidates = findForeignDefectionCandidates({
      id: 2,
      stateId: 1,
      cellIds: [3]
    } as NobleHolding);
    expect(allyCandidates[0]?.neighborStateId).toBe(3);
    const refused = resolveUprisingDefection(2, { allowForeignDefection: true });
    expect(refused.outcome).toBe("crown_confiscated");

    // Reset holding 1 to character-held and test Stage 2 defection to RivalRealm (state 2, Enemy).
    const h1 = api.simulationContext.extensions.nobility.holdings as NobleHolding[];
    h1[0]!.holderKind = "character";
    h1[0]!.tenure = "fief";
    setHoldingGovernance(1, { ...createDefaultHoldingGovernanceState(1), rebellionStage: "uprising", unrest: 90 });
    const defected = resolveUprisingDefection(1, { allowForeignDefection: true });
    expect(defected.outcome).toBe("defected_foreign");
    expect(defected.targetStateId).toBe(2);
    expect(api.worldContext.pack.cells.state[2]).toBe(2);
    expect(api.worldContext.pack.burgs[4]!.state).toBe(2);
    // The province and the political aggregates follow the moved cell.
    expect(api.worldContext.pack.cells.province[2]).toBe(2);
    expect(api.worldContext.pack.states[1]!.neighbors).toContain(2);
    // The defected holding leaves the ledger; each state re-allocates its changed land.
    expect(h1[0]!.retiredYear).toBe(1200);
    expect(h1[0]!.holderCharacterId).toBeUndefined();
  });
});
