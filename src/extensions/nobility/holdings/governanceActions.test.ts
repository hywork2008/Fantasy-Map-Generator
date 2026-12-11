import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getCultivableArea,
  getFieldDrainage,
  getFloodProtection,
  getIrrigationConveyanceEfficiency,
  getIrrigationDevelopment,
  initEconomyContext,
  setCultivableArea,
  setFieldDrainage,
  setFloodProtection,
  setIrrigationConveyanceEfficiency,
  setIrrigationDevelopment,
  setMarketCellColumn,
  setMarkets,
  setSoilFertility
} from "@/extensions/economy/economyContext";
import { setMoneyLedger } from "@/extensions/economy/generators/accounts";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import { getLordPurses } from "@/extensions/economy/generators/rightsOwnership";
import {
  clearNobilityContext,
  ensureHoldingGovernance,
  getHoldingGovernance,
  initNobilityContext,
  setHoldingGovernance,
  setHoldingsLedger
} from "@/extensions/nobility/nobilityContext";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { stepHoldingGovernanceState } from "./governance";
import {
  applyHoldingInfrastructureFloors,
  applyHoldingSanitationFloors,
  executeGovernanceAction,
  getHoldingEffectiveRentRate,
  getHoldingMillMultureShare,
  MILL_MULTURE_PRESETS,
  previewGovernanceAction,
  runAiHoldingGovernanceAnnual,
  settleCompletedHoldingProjects,
  settleHoldingAnnualPolicies
} from "./governanceActions";
import type { NobleHolding } from "./types";

describe("governanceActions (Phase 3)", () => {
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
      agTechStock: 0.2,
      foodLedger: {
        ruralHouseholdWealth: 500,
        exportable: 20,
        storageOverflow: 0,
        foodStockAge0: 20,
        foodStockAge1: 0,
        foodStockAge2: 0,
        foodStockAge0UnitCost: 0.5
      }
    } as unknown as Market;

    api = {
      worldContext: {
        options: { year: 1150, historicalPeriod: "highMedieval" },
        pack: {
          states: [{ i: 0 }, { i: 1, name: "Kingdom", treasury: 300, droughtStage: "calm" }],
          burgs: [
            { i: 0 },
            {
              i: 1,
              state: 1,
              cell: 1,
              market: 1,
              name: "Seat",
              population: 5,
              treasury: 150,
              security: 55,
              sanitation: 30
            }
          ],
          cells: {
            i: [0, 1, 2],
            h: [10, 35, 35],
            pop: [0, 3, 2],
            state: [0, 1, 1],
            fl: [0, 40, 0],
            r: [0, 1, 0],
            forestCover: [0, 0.6, 0.5],
            forestStock: new Float32Array([0, 0.6, 0.5])
          },
          characters: [
            {
              i: 10,
              state: 1,
              wealth: 500,
              prestige: 10,
              skills: { stewardship: 50, diplomacy: 50 },
              personality: { compassion: 70, greed: 25, honor: 65, boldness: 50 }
            },
            {
              i: 11,
              state: 1,
              wealth: 500,
              prestige: 10,
              skills: { stewardship: 50, diplomacy: 50 },
              personality: { compassion: 80, greed: 20, honor: 75, boldness: 50 }
            },
            {
              i: 12,
              state: 1,
              wealth: 500,
              prestige: 10,
              skills: { stewardship: 50, diplomacy: 50 },
              personality: { compassion: 15, greed: 85, honor: 20, boldness: 60 }
            }
          ]
        }
      },
      simulationContext: {
        currentYear: 1150,
        currentMonth: 3,
        currentDay: 1,
        extensions: { nobility: {}, economy: {} }
      },
      isExtensionEnabled: () => true,
      events: new EventTarget()
    } as unknown as SimulationExtensionAPI;

    initNobilityContext(api);
    initEconomyContext(api);
    setMarkets([market]);
    setMarketCellColumn(new Int32Array([0, 1, 1]));
    setFloodProtection(new Float32Array([0, 0.1, 0.1]));
    setIrrigationDevelopment(new Float32Array([0, 0.1, 0.1]));
    setIrrigationConveyanceEfficiency(new Float32Array([0, 0.1, 0.1]));
    setFieldDrainage(new Float32Array([0, 0.1, 0.1]));
    setCultivableArea(new Float32Array([0, 100, 100]));
    setSoilFertility(new Float32Array([0, 1.0, 1.0]));

    const holdings: NobleHolding[] = [
      {
        id: 1,
        stateId: 1,
        dignity: "earl",
        office: "none",
        tenure: "fief",
        cellIds: [2],
        shares: [{ cellId: 1, basisPoints: 5000 }],
        provinceIds: [1],
        burgIds: [1],
        knightFees: 10,
        holderKind: "character",
        holderCharacterId: 10,
        hereditary: true,
        frontier: false,
        seatName: "Westmarch",
        seatBurgId: 1
      },
      {
        id: 2,
        stateId: 1,
        dignity: "baron",
        office: "none",
        tenure: "fief",
        cellIds: [],
        shares: [{ cellId: 1, basisPoints: 3000 }],
        provinceIds: [1],
        burgIds: [],
        knightFees: 4,
        holderKind: "character",
        holderCharacterId: 11,
        hereditary: true,
        frontier: false,
        seatName: "Eastford"
      },
      {
        id: 3,
        stateId: 1,
        dignity: "baron",
        office: "none",
        tenure: "fief",
        cellIds: [],
        shares: [{ cellId: 1, basisPoints: 2000 }],
        provinceIds: [1],
        burgIds: [],
        knightFees: 3,
        holderKind: "character",
        holderCharacterId: 12,
        hereditary: true,
        frontier: false,
        seatName: "Ironhold"
      }
    ];
    setHoldingsLedger(holdings);
    getLordPurses()["holding:1"] = 0;

    setMoneyLedger({
      post(_kind, _channel, delta) {
        ledgerSum += delta;
      }
    });
  });

  afterEach(() => {
    setMoneyLedger(null);
    clearEconomyContext();
    clearNobilityContext();
  });

  it("conserves money across lord expenses, co-holder cost sharing, tallage, and annual justice policies", () => {
    // 1. Levee with co-holder contribution: holding 2 (compassionate) contributes, holding 3 (greedy) refuses.
    const leveeRes = executeGovernanceAction(1, "build_levee", {
      laborMode: "paid",
      targetCellId: 1,
      requestCoHolderContribution: true
    });
    expect(leveeRes.ok).toBe(true);
    expect(leveeRes.coHolderContributed).toBeGreaterThan(0);
    expect(leveeRes.spent).toBeGreaterThan(0);
    expect(getHoldingGovernance(2)?.opinion).toBeGreaterThan(0);
    expect(getHoldingGovernance(3)).toBeUndefined();

    // 2. Granary stockpile & tallage
    const treasuryBefore = market.marketTreasury!.balance;
    const stockpile = executeGovernanceAction(1, "granary_relief", { granaryMode: "stockpile" });
    expect(stockpile.ok).toBe(true);
    const reserve = getHoldingGovernance(1)?.granaryReserveWains ?? 0;
    expect(reserve).toBeGreaterThan(0);
    // Grain is bought from the market granary, not created: stock falls and the market is paid.
    expect(market.foodLedger!.foodStockAge0).toBeCloseTo(20 - reserve, 2);
    expect(market.marketTreasury!.balance).toBeGreaterThan(treasuryBefore);

    // Releasing during a drought returns half the reserve to the market granary.
    (api.worldContext.pack.states[1] as { droughtStage?: string }).droughtStage = "active";
    const release = executeGovernanceAction(1, "granary_relief", { granaryMode: "release" });
    expect(release.ok).toBe(true);
    const left = getHoldingGovernance(1)?.granaryReserveWains ?? 0;
    expect(left).toBeLessThan(reserve);
    const stockAfter =
      market.foodLedger!.foodStockAge0 + market.foodLedger!.foodStockAge1 + market.foodLedger!.foodStockAge2;
    expect(stockAfter + left).toBeCloseTo(20, 1);

    const tallage = executeGovernanceAction(1, "levy_extra_tallage");
    expect(tallage.ok).toBe(true);

    // 3. Annual fair justice spend
    executeGovernanceAction(1, "set_manorial_justice", { justicePolicy: "fair" });
    const h1 = {
      id: 1,
      stateId: 1,
      cellIds: [2],
      shares: [{ cellId: 1, basisPoints: 5000 }],
      burgIds: [1]
    } as NobleHolding;
    settleHoldingAnnualPolicies(h1, ensureHoldingGovernance(1));

    // Money conservation: net change across all accounts must be ~0.
    expect(Math.abs(ledgerSum)).toBeLessThan(0.05);
  });

  it("applies completed project infrastructure floors with max() composition across annual resets", () => {
    const res = executeGovernanceAction(1, "build_levee", { laborMode: "paid", targetCellId: 1 });
    expect(res.ok).toBe(true);
    expect(res.projectStarted?.totalMonths).toBe(6);

    // Advance 6 months and settle project completion.
    let gov = ensureHoldingGovernance(1);
    for (let m = 0; m < 6; m++) {
      gov = stepHoldingGovernanceState(gov, { currentYear: 1150, isAnnualBoundary: false });
    }
    const holding = {
      id: 1,
      stateId: 1,
      cellIds: [2],
      shares: [{ cellId: 1, basisPoints: 5000 }],
      burgIds: [1]
    } as NobleHolding;
    gov = settleCompletedHoldingProjects(holding, gov);
    setHoldingGovernance(1, gov);
    expect(gov.activeProjects).toHaveLength(0);
    expect(gov.cellInfrastructureFloors?.["1"]?.floodProtection).toBeCloseTo(0.3, 3);

    // Simulate annual AgTech EWMA decay overwriting floodProtection down to 0.05.
    setFloodProtection(new Float32Array([0, 0.05, 0.05]));
    expect(applyHoldingInfrastructureFloors()).toBe(true);
    expect(getFloodProtection()[1]).toBeCloseTo(0.3, 3);

    // Overlapping floor from another holding uses max(), not sum.
    const gov2 = ensureHoldingGovernance(2);
    setHoldingGovernance(2, {
      ...gov2,
      cellInfrastructureFloors: { "1": { floodProtection: 0.25 } }
    });
    setFloodProtection(new Float32Array([0, 0.05, 0.05]));
    applyHoldingInfrastructureFloors();
    expect(getFloodProtection()[1]).toBeCloseTo(0.3, 3);

    // Urban sanitation floor survives annual reset.
    const sanRes = executeGovernanceAction(1, "urban_sanitation_roads", { laborMode: "paid", targetBurgId: 1 });
    expect(sanRes.ok).toBe(true);
    let sanGov = ensureHoldingGovernance(1);
    for (let m = 0; m < 4; m++) {
      sanGov = stepHoldingGovernanceState(sanGov, { currentYear: 1150, isAnnualBoundary: false });
    }
    sanGov = settleCompletedHoldingProjects(holding, sanGov);
    setHoldingGovernance(1, sanGov);
    const burg = api.worldContext.pack.burgs[1]!;
    burg.sanitation = 20;
    expect(applyHoldingSanitationFloors()).toBe(true);
    expect(burg.sanitation).toBeCloseTo(40, 3);
  });

  it("handles chartered assart forest/cultivable changes, rent remission, and mill multure overrides", () => {
    const assart = executeGovernanceAction(1, "chartered_assart", { targetCellId: 2 });
    expect(assart.ok).toBe(true);
    // 3-year rent remission halves effective rent rate.
    expect(getHoldingEffectiveRentRate(1, 0.16, 1150)).toBeCloseTo(0.08, 4);
    expect(getHoldingEffectiveRentRate(1, 0.16, 1153)).toBeCloseTo(0.08, 4);
    expect(getHoldingEffectiveRentRate(1, 0.16, 1154)).toBeCloseTo(0.16, 4);

    // Complete assart and verify forestStock decreased & cultivableArea increased.
    let gov = ensureHoldingGovernance(1);
    for (let m = 0; m < 12; m++) {
      gov = stepHoldingGovernanceState(gov, { currentYear: 1151, isAnnualBoundary: false });
    }
    const holding = { id: 1, stateId: 1, cellIds: [2], burgIds: [1] } as NobleHolding;
    gov = settleCompletedHoldingProjects(holding, gov);
    setHoldingGovernance(1, gov);
    expect(api.worldContext.pack.cells.forestStock![2]).toBeLessThan(0.5);
    expect(getCultivableArea()[2]).toBeGreaterThan(100);

    // Mill multure override & rent delta
    expect(
      executeGovernanceAction(1, "set_banality_mill", { millMultureOverride: MILL_MULTURE_PRESETS.heavy }).ok
    ).toBe(true);
    expect(getHoldingMillMultureShare(1, 0.0625)).toBeCloseTo(0.083, 4);

    // Corvee level 0 blocks corvee-mode actions.
    executeGovernanceAction(1, "set_corvee_commutation", { burdenCorvee: 0 });
    const corveePreview = previewGovernanceAction(1, "build_irrigation", { laborMode: "corvee" });
    expect(corveePreview?.canExecute).toBe(false);
    expect(corveePreview?.reason).toBe("corvee_commuted");

    // Irrigation & drainage floor fields stay populated when completed.
    executeGovernanceAction(1, "set_corvee_commutation", { burdenCorvee: 2 });
    expect(executeGovernanceAction(1, "build_irrigation", { laborMode: "paid", targetCellId: 2 }).ok).toBe(true);
    expect(executeGovernanceAction(1, "dig_drainage", { laborMode: "paid", targetCellId: 2 }).ok).toBe(true);
    let irrGov = ensureHoldingGovernance(1);
    for (let m = 0; m < 6; m++) {
      irrGov = stepHoldingGovernanceState(irrGov, { currentYear: 1152, isAnnualBoundary: false });
    }
    setHoldingGovernance(1, settleCompletedHoldingProjects(holding, irrGov));
    setIrrigationDevelopment(new Float32Array([0, 0, 0]));
    setIrrigationConveyanceEfficiency(new Float32Array([0, 0, 0]));
    setFieldDrainage(new Float32Array([0, 0, 0]));
    applyHoldingInfrastructureFloors();
    expect(getIrrigationDevelopment()[2]).toBeGreaterThan(0.15);
    expect(getIrrigationConveyanceEfficiency()[2]).toBeGreaterThan(0.08);
    expect(getFieldDrainage()[2]).toBeGreaterThan(0.18);
  });

  it("runs AI lord annual decisions skipping the player character and matching lord personality", () => {
    // Trigger drought crisis so compassionate holding 2 grants remission, greedy holding 3 picks extortive justice,
    // and player holding 1 (character 10) is left untouched.
    (api.worldContext.pack.states[1] as unknown as { droughtStage: string }).droughtStage = "active";
    const acted = runAiHoldingGovernanceAnnual(10);
    expect(acted).toBe(2);
    expect(getHoldingGovernance(1)).toBeUndefined();
    expect(getHoldingGovernance(2)?.rentRemissionUntilYear).toBe(1150);
    expect(getHoldingGovernance(3)?.justicePolicy).toBe("extortive");
    // Remission cannot be granted again within two years.
    expect(previewGovernanceAction(2, "set_rent_and_remission", { remission: true })?.reason).toBe("remission_recent");
  });

  it("treats an unmaterialized lord as neutral: no rent remission on a drought watch", () => {
    const holdings = api.simulationContext.extensions.nobility.holdings as NobleHolding[];
    holdings[1]!.holderCharacterId = undefined;
    (api.worldContext.pack.states[1] as unknown as { droughtStage: string }).droughtStage = "watch";
    runAiHoldingGovernanceAnnual(10);
    expect(getHoldingGovernance(2)?.rentRemissionUntilYear).toBeUndefined();
  });

  it("keeps a world rent share outside the customary band unless the lord revises it", () => {
    ensureHoldingGovernance(1);
    expect(getHoldingEffectiveRentRate(1, 0.45, 1150)).toBeCloseTo(0.45, 4);
    expect(getHoldingEffectiveRentRate(1, 0.03, 1150)).toBeCloseTo(0.03, 4);
    executeGovernanceAction(1, "set_rent_and_remission", { customaryRentDelta: 0.04 });
    // Raising stops at the higher of the band top and the world share.
    expect(getHoldingEffectiveRentRate(1, 0.45, 1150)).toBeCloseTo(0.45, 4);
    expect(getHoldingEffectiveRentRate(1, 0.16, 1150)).toBeCloseTo(0.2, 4);
    executeGovernanceAction(1, "set_rent_and_remission", { customaryRentDelta: -0.08 });
    expect(getHoldingEffectiveRentRate(1, 0.45, 1150)).toBeCloseTo(0.37, 4);
    expect(getHoldingEffectiveRentRate(1, 0.03, 1150)).toBeCloseTo(0.03, 4);
  });
});
