import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearNobilityContext,
  getHoldingGovernance,
  initNobilityContext,
  setHoldingGovernance,
  setHoldingsLedger
} from "@/extensions/nobility/nobilityContext";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import {
  applyHoldingRaidPenalty,
  createDefaultHoldingGovernanceState,
  getHolderGovernanceModifiers,
  stepHoldingGovernanceState,
  tickHoldingGovernance
} from "./governance";
import type { NobleHolding } from "./types";

describe("NobleHoldingGovernanceState & tickHoldingGovernance", () => {
  let api: SimulationExtensionAPI;

  beforeEach(() => {
    api = {
      worldContext: {
        options: { year: 1000, historicalPeriod: "highMedieval" },
        pack: {
          states: [{ i: 0 }, { i: 1, name: "Kingdom", droughtStage: "calm" }],
          burgs: [{ i: 0 }, { i: 1, state: 1, name: "Seat", security: 70 }],
          characters: [
            {
              i: 10,
              skills: { stewardship: 100, diplomacy: 75 },
              personality: { compassion: 20, greed: 80 }
            }
          ]
        }
      },
      simulationContext: {
        currentYear: 1000,
        currentMonth: 1,
        currentDay: 1,
        extensions: { nobility: {} }
      },
      isExtensionEnabled: () => true,
      events: new EventTarget()
    } as unknown as SimulationExtensionAPI;
    initNobilityContext(api);
  });

  afterEach(() => {
    clearNobilityContext();
  });

  it("initializes defaults and preserves neutral 1.0 modifiers for unmaterialized seats", () => {
    const state = createDefaultHoldingGovernanceState(7);
    expect(state).toMatchObject({
      holdingId: 7,
      opinion: 0,
      customaryTrust: 55,
      unrest: 10,
      burdenCorvee: 2,
      customaryRentDelta: 0,
      millMultureOverride: null,
      forestAccessPolicy: "customary",
      justicePolicy: "standard",
      granaryReserveWains: 0,
      rebellionStage: "compliant",
      calmMonthsInStage: 0
    });
    expect(getHolderGovernanceModifiers(undefined)).toEqual({
      projectCostMultiplier: 1,
      opinionGainMultiplier: 1,
      slowNegativeOpinionRecovery: false
    });
    const greedy = getHolderGovernanceModifiers({
      skills: { stewardship: 100, diplomacy: 100 },
      personality: { compassion: 20, greed: 80 }
    });
    expect(greedy.projectCostMultiplier).toBeCloseTo(0.8, 5);
    expect(greedy.opinionGainMultiplier).toBeCloseTo(1.2, 5);
    expect(greedy.slowNegativeOpinionRecovery).toBe(true);
  });

  it("updates opinion, trust, unrest, disaster multipliers, annual decay, and active project timers", () => {
    const harsh = {
      ...createDefaultHoldingGovernanceState(1),
      burdenCorvee: 4 as const,
      customaryRentDelta: 0.04,
      forestAccessPolicy: "enclosed" as const,
      justicePolicy: "extortive" as const,
      activeProjects: [
        {
          id: "p1",
          actionId: "build_levee" as const,
          laborMode: "paid" as const,
          remainingMonths: 3,
          totalMonths: 6,
          spentPurse: 35
        }
      ]
    };
    const calmStep = stepHoldingGovernanceState(harsh, {
      currentYear: 1000,
      isAnnualBoundary: false,
      disasterStage: "calm"
    });
    expect(calmStep.opinion).toBeLessThan(0);
    expect(calmStep.customaryTrust).toBeLessThan(55);
    expect(calmStep.unrest).toBeGreaterThan(10);
    expect(calmStep.activeProjects[0].remainingMonths).toBe(2);

    const severeStep = stepHoldingGovernanceState(
      { ...createDefaultHoldingGovernanceState(1), opinion: -30, unrest: 20 },
      { currentYear: 1000, isAnnualBoundary: false, disasterStage: "severe" }
    );
    const baselineStep = stepHoldingGovernanceState(
      { ...createDefaultHoldingGovernanceState(1), opinion: -30, unrest: 20 },
      { currentYear: 1000, isAnnualBoundary: false, disasterStage: "calm" }
    );
    expect(severeStep.unrest - 20).toBeGreaterThan((baselineStep.unrest - 20) * 2);

    const calmOpinionSevere = stepHoldingGovernanceState(
      { ...createDefaultHoldingGovernanceState(1), opinion: 0, unrest: 10 },
      { currentYear: 1000, isAnnualBoundary: false, disasterStage: "severe" }
    );
    expect(calmOpinionSevere.unrest).toBeGreaterThan(10);

    const relievedStep = stepHoldingGovernanceState(
      { ...createDefaultHoldingGovernanceState(1), opinion: -30, unrest: 20, lastDisasterReliefYear: 1000 },
      { currentYear: 1000, isAnnualBoundary: false, disasterStage: "severe" }
    );
    expect(relievedStep.unrest).toBeLessThan(baselineStep.unrest);

    const cruelHolder = { skills: { stewardship: 50, diplomacy: 50 }, personality: { compassion: 10, greed: 50 } };
    const neutralDecay = stepHoldingGovernanceState(
      { ...createDefaultHoldingGovernanceState(1), opinion: -20 },
      { currentYear: 1001, isAnnualBoundary: true }
    );
    const cruelDecay = stepHoldingGovernanceState(
      { ...createDefaultHoldingGovernanceState(1), opinion: -20 },
      { currentYear: 1001, isAnnualBoundary: true, holder: cruelHolder }
    );
    expect(neutralDecay.opinion).toBe(-18);
    expect(cruelDecay.opinion).toBe(-19);
  });

  it("ticks non-crown holdings using state disasterStage and burg security, and applies raid penalties", () => {
    const holdings: NobleHolding[] = [
      {
        id: 1,
        stateId: 1,
        dignity: null,
        office: "none",
        tenure: "demesne",
        cellIds: [0],
        provinceIds: [1],
        burgIds: [],
        knightFees: 0,
        holderKind: "crown",
        hereditary: true,
        frontier: false
      },
      {
        id: 2,
        stateId: 1,
        dignity: "count",
        office: "none",
        tenure: "fief",
        cellIds: [1],
        provinceIds: [1],
        burgIds: [1],
        knightFees: 5,
        holderKind: "character",
        holderCharacterId: 10,
        hereditary: true,
        frontier: false
      }
    ];
    setHoldingsLedger(holdings);
    setHoldingGovernance(2, { ...createDefaultHoldingGovernanceState(2), opinion: 0, unrest: 15 });

    expect(tickHoldingGovernance({ isAnnualBoundary: false })).toBe(true);
    expect(getHoldingGovernance(1)).toBeUndefined();
    expect(getHoldingGovernance(2)!.unrest).toBeLessThan(15);

    applyHoldingRaidPenalty(2);
    expect(getHoldingGovernance(2)!.opinion).toBe(-15);
    expect(getHoldingGovernance(2)!.customaryTrust).toBe(43);
  });
});
