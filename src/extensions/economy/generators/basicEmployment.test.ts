import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getAdministrationEmployment,
  getBasicEmploymentSummary,
  getMineOperations,
  getSmelterOperations,
  initEconomyContext,
  setCraftEmploymentRecords,
  setMarkets,
  setMineOperations,
  setMineralDeposits,
  setSmelterOperations,
  setStrategicLaborMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { reconcileAnnualBasicEmploymentWorkers, reviewExtractionCrews } from "./basicEmployment";

describe("reconcileAnnualBasicEmploymentWorkers", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  });

  afterEach(() => {
    worldContext.populationRate = undefined as never;
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  function setBurgs(demographics: { maleAdults: number; femaleAdults: number }): void {
    worldContext.pack = {
      burgs: [
        undefined,
        {
          i: 1,
          cell: 0,
          x: 0,
          y: 0,
          market: 1,
          population: 0,
          demographics: { ...demographics, capacity: 1000, children: 0, elders: 0 }
        }
      ]
    } as unknown as PackedGraph;
  }

  it("ramps a single mine's workers toward the deposit's full requirement, bounded by the annual step", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 5,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    // richness 5 -> required workers = 4 + 5*6 = 34; starts far below that.
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 4,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);

    reconcileAnnualBasicEmploymentWorkers();

    // maxChange = max(1, 34 * 0.25) = 8.5 -> workers moves from 4 to 12.5.
    expect(getMineOperations()[0].workers).toBeCloseTo(12.5, 5);
  });

  it("reviews the mines' crews every extractionCrewReviewMonths months (iron-distribution.md §5 J-1.6 step 2)", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 5,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 4,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);

    // Every second month: month 5 is skipped, month 6 moves the crew by the same step as the yearly review.
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, extractionCrewReviewMonths: 2 });
    reviewExtractionCrews(5);
    expect(getMineOperations()[0].workers).toBe(4);
    reviewExtractionCrews(6);
    expect(getMineOperations()[0].workers).toBeCloseTo(12.5, 5);

    // Every month by default.
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    reviewExtractionCrews(7);
    expect(getMineOperations()[0].workers).toBeCloseTo(21, 5);
  });

  it("allocates the shared Burg adult pool to the smelter before the mine, in real crews", () => {
    // With no Goods catalogue the mine's crew falls to its floor of 4 people (0.004 points at 1,000
    // people a point). The smelter's 96 t of iron a year takes 96 / 13.5 water-blown hearths of 4
    // people (docs/plan/iron-distribution.md §5 J-1.6 step 2, option W1a): 28.44 people. Adults for
    // the smelter and half the mine cannot man both.
    worldContext.populationRate = 1000;
    const smelterPoints = ((120 * 0.8) / 13.5) * 4 * 0.001;
    const adults = smelterPoints + 0.002;
    setBurgs({ maleAdults: adults / 2, femaleAdults: adults / 2 });
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 5,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    // Both start at 0 (fully reconciled down previously); Burg has only 10 adults total.
    // Mine required = 4 + 5*6 = 34, smelter required = 4 + 120*0.05 = 10.
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 0,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);
    setSmelterOperations([
      {
        i: 1,
        depositId: 1,
        cell: 0,
        burgId: 1,
        marketId: 1,
        waterPower: 1,
        fuelAccess: 1,
        technology: 1,
        smeltingYield: 0.8,
        annualCapacityTons: 120,
        workers: 0,
        securityInvestment: 0,
        lastSecurityUpkeep: 0,
        lastTheftLoss: 0,
        lastTheftRisk: 0,
        active: true
      }
    ]);

    reconcileAnnualBasicEmploymentWorkers();

    // Refining is allocated first and gets its whole crew (0.8 in the smelter's own units); the
    // mine gets the remaining 0.002 points, half of its 34-unit requirement.
    const mine = getMineOperations()[0];
    const smelter = getSmelterOperations()[0];
    expect(smelter.workers).toBeCloseTo(0.8, 5);
    expect(mine.workers).toBeCloseTo(17, 4);
  });

  it("uses adults from the whole market when a resource site belongs to a tiny burg", () => {
    worldContext.populationRate = 1000;
    worldContext.pack = {
      burgs: [
        undefined,
        {
          i: 1,
          cell: 0,
          x: 0,
          y: 0,
          market: 1,
          demographics: { maleAdults: 0.05, femaleAdults: 0.05, capacity: 1, children: 0, elders: 0 }
        },
        {
          i: 2,
          cell: 1,
          x: 1,
          y: 0,
          market: 1,
          demographics: { maleAdults: 5, femaleAdults: 5, capacity: 12, children: 0, elders: 0 }
        }
      ]
    } as unknown as PackedGraph;
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 5,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 0,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);
    setSmelterOperations([
      {
        i: 1,
        depositId: 1,
        cell: 0,
        burgId: 1,
        marketId: 1,
        waterPower: 1,
        fuelAccess: 1,
        technology: 1,
        smeltingYield: 0.8,
        annualCapacityTons: 120,
        workers: 0,
        securityInvestment: 0,
        lastSecurityUpkeep: 0,
        lastTheftLoss: 0,
        lastTheftRisk: 0,
        active: true
      }
    ]);

    reconcileAnnualBasicEmploymentWorkers();

    // Both crews are manned from the market's adults, not just the tiny site burg's.
    expect(getSmelterOperations()[0].workers).toBeCloseTo(0.8, 5);
    expect(getMineOperations()[0].workers).toBeCloseTo(34, 5);
  });

  it("leaves inactive operations untouched", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 0, annualCapacityTons: 120 }],
        richness: 5,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: true
      }
    ]);
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 4,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: false
      }
    ]);

    reconcileAnnualBasicEmploymentWorkers();

    expect(getMineOperations()[0].workers).toBe(4);
  });

  it("ramps administration employment at a state's capital toward population+Burg-count demand", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    worldContext.pack.states = [
      undefined,
      { i: 1, name: "Test", capital: 1, burgs: 10, rural: 2000, urban: 3000, removed: false }
    ] as unknown as PackedGraph["states"];

    reconcileAnnualBasicEmploymentWorkers();

    // At one person a point: 8 + 10*2 + 5000*0.005 = 53, capped at 15% of 200 adults = 30;
    // maxChange = max(1, 30*0.25) = 7.5 -> 0 to 7.5.
    const [record] = getAdministrationEmployment();
    expect(record).toMatchObject({ burgId: 1, stateId: 1 });
    expect(record.workers).toBeCloseTo(7.5, 5);
  });

  it("allocates administration before a mine sharing the same capital Burg", () => {
    worldContext.populationRate = 1000;
    setBurgs({ maleAdults: 5, femaleAdults: 5 });
    worldContext.pack.states = [
      undefined,
      { i: 1, name: "Test", capital: 1, burgs: 1, rural: 0, urban: 0, removed: false }
    ] as unknown as PackedGraph["states"];
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 5,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 0,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);

    reconcileAnnualBasicEmploymentWorkers();

    // admin required = 8 + 1*2 = 10 people = 0.01 points, filled within the first annual step.
    const [administration] = getAdministrationEmployment();
    expect(administration.workers).toBeCloseTo(0.01, 5);
    // remaining adults after admin = 10 - 0.01 = 9.99; the mine's crew (a few people, well under a
    // point at 1,000 people a point) fits within that, so it reaches its full 34-unit requirement.
    expect(getMineOperations()[0].workers).toBeCloseTo(34, 5);
  });

  it("drops the administration record once a state loses its capital Burg", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    worldContext.pack.states = [
      undefined,
      { i: 1, name: "Test", capital: 1, burgs: 1, rural: 0, urban: 0, removed: false }
    ] as unknown as PackedGraph["states"];

    reconcileAnnualBasicEmploymentWorkers();
    expect(getAdministrationEmployment()).toHaveLength(1);

    worldContext.pack.states = [
      undefined,
      { i: 1, name: "Test", capital: 1, burgs: 1, rural: 0, urban: 0, removed: true }
    ] as unknown as PackedGraph["states"];
    reconcileAnnualBasicEmploymentWorkers();

    expect(getAdministrationEmployment()).toHaveLength(0);
  });

  it("attributes a market's trade employment to its center Burg without an admin/mine/smelter slot", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {} }]);
    setStrategicLaborMarkets([
      {
        marketId: 1,
        workersByOccupation: { trade: 12 },
        wageByOccupation: {},
        skillByOccupation: {},
        capacityByOccupation: {}
      }
    ]);

    reconcileAnnualBasicEmploymentWorkers();

    // No admin/mine/smelter at this Burg — trade is the only contributor, and it is read
    // (not reallocated) so it does not draw on the Burg's own adult pool here.
    const [summary] = getBasicEmploymentSummary();
    expect(summary).toMatchObject({ burgId: 1, basicEmploymentDemand: 12 });
    // Traders serve the town: no service multiplier on them (docs/plan/child-labour-history.md §6.3).
    expect(summary.serviceEmploymentDemand).toBe(0);
  });

  it("sums the non-trade strategic occupations (forestry/sailmaking/ropeMaking/tarBurning) into the center Burg's basicEmploymentDemand", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {} }]);
    setStrategicLaborMarkets([
      {
        marketId: 1,
        workersByOccupation: { forestry: 4, sailmaking: 2, ropeMaking: 1, tarBurning: 1, trade: 9 },
        wageByOccupation: {},
        skillByOccupation: {},
        capacityByOccupation: {}
      }
    ]);

    reconcileAnnualBasicEmploymentWorkers();

    // trade (9) is attributed separately from forestry+sailmaking+ropeMaking+tarBurning (4+2+1+1=8);
    // both are read (not reallocated), so basicEmploymentDemand = 9 + 8 = 17.
    const [summary] = getBasicEmploymentSummary();
    expect(summary).toMatchObject({ burgId: 1, basicEmploymentDemand: 17 });
    // Only the shipbuilding supply occupations earn from outside the town: 8 × 1.5.
    expect(summary.serviceEmploymentDemand).toBeCloseTo(8 * 1.5, 5);
  });

  it("attributes a Burg's craft employment record without an admin/mine/smelter slot", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    setCraftEmploymentRecords([{ burgId: 1, workers: 7 }]);

    reconcileAnnualBasicEmploymentWorkers();

    // Craft is read (not reallocated), like trade — it does not draw on the Burg's own adult pool.
    const [summary] = getBasicEmploymentSummary();
    expect(summary).toMatchObject({ burgId: 1, basicEmploymentDemand: 7 });
    // Workshops for the town are service work themselves (docs/plan/child-labour-history.md §6.3).
    expect(summary.serviceEmploymentDemand).toBe(0);
  });

  it("sums craft employment alongside admin/mine/smelter/trade into the same Burg's basicEmploymentDemand", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    worldContext.pack.states = [
      undefined,
      { i: 1, name: "Test", capital: 1, burgs: 1, rural: 0, urban: 0, removed: false }
    ] as unknown as PackedGraph["states"];
    setCraftEmploymentRecords([{ burgId: 1, workers: 3 }]);

    reconcileAnnualBasicEmploymentWorkers();

    // admin required = 8 + 1*2 = 10 (one person a point); maxChange = max(1, 10*0.25) = 2.5.
    const [summary] = getBasicEmploymentSummary();
    expect(summary.basicEmploymentDemand).toBeCloseTo(2.5 + 3, 5);
  });

  it("derives serviceEmploymentDemand as 1.5x the Burg's basicEmploymentDemand subtotal", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    worldContext.pack.states = [
      undefined,
      { i: 1, name: "Test", capital: 1, burgs: 1, rural: 0, urban: 0, removed: false }
    ] as unknown as PackedGraph["states"];

    reconcileAnnualBasicEmploymentWorkers();

    // Only administration is present at this Burg (no mine/smelter): required = 8 + 1*2 = 10;
    // maxChange = max(1, 10*0.25) = 2.5 -> basicEmploymentDemand = 2.5.
    const [summary] = getBasicEmploymentSummary();
    expect(summary.burgId).toBe(1);
    expect(summary.basicEmploymentDemand).toBeCloseTo(2.5, 5);
    expect(summary.serviceEmploymentDemand).toBeCloseTo(2.5 * 1.5, 5);
  });

  it("fills administration to the available-adult target on a fresh map instead of the 25% annual step", () => {
    setBurgs({ maleAdults: 100, femaleAdults: 100 });
    worldContext.pack.states = [
      undefined,
      { i: 1, name: "Test", capital: 1, burgs: 1, rural: 0, urban: 0, removed: false }
    ] as unknown as PackedGraph["states"];

    reconcileAnnualBasicEmploymentWorkers({ initial: true });

    const [summary] = getBasicEmploymentSummary();
    expect(summary.basicEmploymentDemand).toBeCloseTo(10, 5);
    expect(summary.serviceEmploymentDemand).toBeCloseTo(15, 5);
  });
});
