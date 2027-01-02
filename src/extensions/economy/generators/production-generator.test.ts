import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Wage fixtures below read wageByOccupation as coins per labor point; pin the subsistence wage it
// scales to 1 so they keep that meaning (docs/plan/craft-wage-subsistence-scale.md).
vi.mock("./subsistenceWage", () => ({ getSubsistenceWage: () => 1, WAGE_SUBSISTENCE_MULTIPLE: 1.5 }));

import { simulationContext } from "@/context/simulationContext";
import {
  clearEconomyContext,
  initEconomyContext,
  setBurgMarketLedgers,
  setGoods,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { setEconomyCalibrationState } from "@/extensions/economy/store/economyCalibrationState";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { createEmptyTechnologySimulationState } from "@/generators/technologyTypes";
import { getBurgMarketLedger } from "./burgMarketLedgers";
import {
  getGoodDemandCalibration,
  getLaborPointsPerLotAtDefaultRate,
  laborPointsForLots
} from "./craftDemandCalibration";
import { smoothCraftWorkers } from "./craftEmployment";
import { type Good, Goods } from "./goods-generator";
import { type GoodFlowRecord, setGoodFlowObserver } from "./goodsBalanceLedger";
import { Markets } from "./markets-generator";
import type { Market } from "./marketTypes";
import { buildRemainingCalibratedLots } from "./production/burgProductionState";
import { solveRuralBudgetScale } from "./production/householdPurchases";
import { isGoodManufacturableInState } from "./production/manufacture";
import { settlePomaceWineMarketProcessing } from "./production/pomaceWine";
import { buildRecipesArray } from "./production/productionIndex";
import { LOCAL_STAGE_PLAN_LOTS, runWorkerLoop, settleCalibratedProduction } from "./production/workerLoop";
import { ProductionModule } from "./production-generator";
import type { ProductionConstraint, ProductionCycleDiagnostic } from "./productionDiagnostics";
import type { MfgRecord, ProductionRecord } from "./productionRecordTypes";

type ManufactureHarness = {
  executeManufacture(
    state: {
      burg: { i: number; cell: number; treasury: number; state?: number; market?: number };
      market: { i: number; goods: Record<number, { stock: number; price: number }> };
      inventory: number[];
      demandCoverage: number[];
      records: ProductionRecord[];
      ingredientCosts: number;
      smithingProgramByGood: Map<string, never>;
      strategicLaborMarket: { wageByOccupation: Record<string, number> } | undefined;
      strategicDemandByGood: ReadonlyMap<number, object>;
    },
    index: { demandCoverageByGood: number[][] },
    decision: {
      action: {
        good: Good;
        ingredients: { goodId: number; amount: number }[];
        byproducts: { goodId: number; amount: number }[];
        maxYield: number;
        ingredientCostPerUnit: number;
        smithingProgram: null;
      };
      candidates: [];
      goalGoodId: number;
      laborProductivity: number;
    },
    laborBudget: number
  ): { yieldLots: number; laborUsed: number };
};

describe("ProductionModule byproducts", () => {
  it("routes food animals away from legacy recipes while retaining draft-animal manufacture", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const previous = worldContext.options;
    try {
      worldContext.options = {
        ...previous,
        winterLivestockSlaughter: "experimental-temperate",
        ruralEcosystemDetail: "detailed"
      };
      const goods = [
        { i: 1, name: "Pig", tags: ["food", "liveAnimal"], value: 2 },
        { i: 2, name: "Horses", tags: ["draft", "liveAnimal"], value: 8 },
        { i: 3, name: "Salt", tags: [], value: 3 },
        { i: 4, name: "Preserved food", tags: ["food"], value: 6, recipes: [{ 1: 1, 3: 1 }] },
        { i: 5, name: "Harness team", tags: [], value: 12, recipes: [{ 2: 1 }] }
      ] as Good[];
      setGoods(goods);
      Goods.sync();
      expect(buildRecipesArray(goods).map(recipe => recipe.good.name)).toEqual(["Harness team"]);
      worldContext.options.winterLivestockSlaughter = "off";
      expect(buildRecipesArray(goods).map(recipe => recipe.good.name)).toEqual(["Preserved food", "Harness team"]);
    } finally {
      worldContext.options = previous;
    }
  });
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    simulationContext.technology = createEmptyTechnologySimulationState();
    setGoods([
      { i: 1, name: "Clay", tags: [], value: 1, unit: "wain", icon: "", color: "" },
      { i: 2, name: "Wood", tags: [], value: 1, unit: "wain", icon: "", color: "" },
      { i: 3, name: "Brick", tags: [], value: 2, unit: "wain", icon: "", color: "" },
      { i: 4, name: "Ash", tags: [], value: 1.5, unit: "sack", icon: "", color: "" },
      { i: 5, name: "Liquor", tags: [], value: 12, unit: "vessel", icon: "", color: "" }
    ]);
    Goods.sync();
  });

  afterEach(() => {
    clearEconomyContext();
  });

  it("keeps the casks' first claim when Wine may also go out in pots or bottles", () => {
    const goods = [
      { i: 1, name: "Grapes", tags: ["food", "freshFood"], value: 1 },
      { i: 2, name: "Wood", tags: [], value: 1 },
      { i: 3, name: "Barrels", tags: [], value: 0.1, recipes: [{ 2: 0.2 }] },
      { i: 4, name: "Ceramics", tags: [], value: 4, recipes: [{ 2: 1 }] },
      {
        i: 5,
        name: "Wine",
        tags: ["food"],
        value: 2,
        recipes: [
          { 1: 0.26, 3: 0.08 },
          { 1: 0.26, 4: 0.0129 }
        ]
      }
    ] as Good[];
    setGoods(goods);
    Goods.sync();
    const production = new ProductionModule() as unknown as {
      buildProductionIndex(goods: Good[]): { priorityGoods: Good[] };
    };
    const priority = production.buildProductionIndex(goods).priorityGoods.map(good => good.name);
    expect(priority).toContain("Barrels");
    expect(priority).not.toContain("Ceramics");
  });
  it("credits combustion byproducts beside the primary manufactured output", () => {
    const goods = [
      { i: 1, name: "Clay", tags: [], value: 1, unit: "wain", icon: "", color: "" },
      { i: 2, name: "Wood", tags: [], value: 1, unit: "wain", icon: "", color: "" },
      { i: 3, name: "Brick", tags: [], value: 2, unit: "wain", icon: "", color: "" },
      { i: 4, name: "Ash", tags: [], value: 1.5, unit: "sack", icon: "", color: "" }
    ] as Good[];
    const state = {
      burg: { i: 1, cell: 0, treasury: 0 },
      market: { i: 1, goods: {} },
      inventory: [0, 1, 0.1],
      demandCoverage: [],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map<number, never>()
    };
    const production = new ProductionModule() as unknown as ManufactureHarness;
    const flows: GoodFlowRecord[] = [];
    setGoodFlowObserver(flow => flows.push(flow));

    production.executeManufacture(
      state,
      { demandCoverageByGood: [] },
      {
        action: {
          good: goods[2],
          ingredients: [
            { goodId: 1, amount: 1 },
            { goodId: 2, amount: 0.1 }
          ],
          byproducts: [{ goodId: 4, amount: 0.1 }],
          maxYield: 1,
          ingredientCostPerUnit: 0,
          smithingProgram: null
        },
        candidates: [],
        goalGoodId: 3,
        laborProductivity: 1
      },
      1
    );

    setGoodFlowObserver(null);
    expect(state.inventory[3]).toBe(1);
    expect(state.market.goods[4].stock).toBe(0.1);
    // The town's own Clay and Wood, and the Brick it made, stay on its shelf: transfers, not market sinks or sources.
    const shelf = flows.filter(flow => flow.category.startsWith("burgShelf"));
    expect(shelf.every(flow => flow.direction === "transfer")).toBe(true);
    expect(
      shelf.map(({ category, goodId, units, relatedGoodId }) => ({ category, goodId, units, relatedGoodId }))
    ).toEqual([
      { category: "burgShelfUse", goodId: 1, units: 1, relatedGoodId: 3 },
      { category: "burgShelfUse", goodId: 2, units: 0.1, relatedGoodId: 3 },
      { category: "burgShelfMade", goodId: 3, units: 1, relatedGoodId: undefined }
    ]);
    expect(state.records.find((record): record is MfgRecord => "recipe" in record)?.byproducts).toEqual([
      { goodId: 4, units: 0.1 }
    ]);
  });

  it.each([0.5, 1, 2])("keeps material and co-product ratios fixed at productivity %s", productivity => {
    setEconomyCalibrationState({ applyCalibration: false });
    const state = {
      burg: { i: 1, cell: 0, treasury: 0 },
      market: { i: 1, goods: {} },
      inventory: [0, 2, 0.01],
      demandCoverage: [],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map<number, never>()
    };
    const result = (new ProductionModule() as unknown as ManufactureHarness).executeManufacture(
      state,
      { demandCoverageByGood: [] },
      {
        action: {
          good: Goods.get(3)!,
          ingredients: [
            { goodId: 1, amount: 1 },
            { goodId: 2, amount: 0.005 }
          ],
          byproducts: [{ goodId: 4, amount: 0.004 }],
          maxYield: 2,
          ingredientCostPerUnit: 0,
          smithingProgram: null
        },
        candidates: [],
        goalGoodId: 3,
        laborProductivity: productivity
      },
      1
    );
    expect(result.yieldLots).toBeCloseTo(productivity, 8);
    expect(result.laborUsed).toBeCloseTo(1, 8);
    expect(2 - state.inventory[1]).toBeCloseTo(productivity, 8);
    expect(0.01 - state.inventory[2]).toBeCloseTo(productivity * 0.005, 8);
    const record = state.records.find((row): row is MfgRecord => "recipe" in row)!;
    expect(record.recipe[1].units).toBeCloseTo(result.yieldLots * 0.005, 10);
    expect(state.market.goods[4].stock).toBeCloseTo(result.yieldLots * 0.004, 10);
  });

  it("buys no input it cannot use when a later input has run short since the decision", () => {
    // Beer's grain was bought, then its casks could not be, and the grain was lost unpaid
    // (docs/plan/urban-craft-staffing.md §10.12).
    setEconomyCalibrationState({ applyCalibration: false });
    setGoods([
      { i: 1, name: "Test Grain", tags: [], value: 1, unit: "wain", icon: "", color: "" },
      { i: 2, name: "Test Cask", tags: [], value: 1, unit: "cask", icon: "", color: "" },
      { i: 3, name: "Test Drink", tags: [], value: 4, unit: "tun", icon: "", color: "" }
    ]);
    Goods.sync();
    const market = {
      i: 1,
      centerBurgId: 1,
      goods: { 1: { stock: 10, price: 1 }, 2: { stock: 1, price: 1 } }
    } as unknown as Market;
    setMarkets([market]);
    (Markets as unknown as { indexMarkets(markets: Market[]): void }).indexMarkets([market]);
    const burg = { i: 1, cell: 0, treasury: 1_000, market: 1 };
    const state = {
      burg,
      market,
      inventory: [] as number[],
      demandCoverage: [],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map<number, never>()
    };
    const result = (new ProductionModule() as unknown as ManufactureHarness).executeManufacture(
      state,
      { demandCoverageByGood: [] },
      {
        action: {
          good: Goods.get(3)!,
          ingredients: [
            { goodId: 1, amount: 1 },
            { goodId: 2, amount: 0.4 }
          ],
          byproducts: [],
          // Planned when the market still held enough of both.
          maxYield: 10,
          ingredientCostPerUnit: 1.4,
          smithingProgram: null
        },
        candidates: [],
        goalGoodId: 3,
        laborProductivity: 1
      },
      10
    );
    expect(result.yieldLots).toBeCloseTo(2.5, 2);
    expect(market.goods[1].stock).toBeCloseTo(7.5, 2);
    expect(market.goods[2].stock).toBeCloseTo(0, 2);
    // The inputs are paid for (wages come on top).
    expect(1_000 - burg.treasury).toBeGreaterThanOrEqual(2.5 * 1.4 - 0.01);
  });

  it("keeps the thousandths of a barrel of ink a town boils, and writes its book with no more", () => {
    // Rounded to 0.01 of a lot, all of Europe's ink vanished (docs/analytics/paper-ink-20270101.md).
    setEconomyCalibrationState({ applyCalibration: false });
    const inkPerBook = 0.5 / 120;
    setGoods([
      { i: 1, name: "Test Pigment", tags: [], value: 1, unit: "bag", icon: "", color: "" },
      { i: 2, name: "Ink", tags: [], value: 3.4, unit: "barrel", icon: "", color: "" },
      { i: 3, name: "Books", tags: [], value: 18, unit: "volume", icon: "", color: "" }
    ]);
    Goods.sync();
    const market = {
      i: 1,
      centerBurgId: 1,
      goods: { 1: { stock: 10, price: 1 }, 2: { stock: 0, price: 3.4 } }
    } as unknown as Market;
    setMarkets([market]);
    (Markets as unknown as { indexMarkets(markets: Market[]): void }).indexMarkets([market]);
    const state = {
      burg: { i: 1, cell: 0, treasury: 1_000, market: 1 },
      market,
      inventory: [] as number[],
      demandCoverage: [],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map<number, never>()
    };
    const make = (goodId: number, ingredient: { goodId: number; amount: number }, lots: number) =>
      (new ProductionModule() as unknown as ManufactureHarness).executeManufacture(
        state,
        { demandCoverageByGood: [] },
        {
          action: {
            good: Goods.get(goodId)!,
            ingredients: [ingredient],
            byproducts: [],
            maxYield: lots,
            ingredientCostPerUnit: 0.1,
            smithingProgram: null
          },
          candidates: [],
          goalGoodId: goodId,
          laborProductivity: 1
        },
        lots
      );
    make(2, { goodId: 1, amount: 0.1 }, 0.003);
    expect(state.inventory[2]).toBeCloseTo(0.003, 9);
    // On the market's shelf, as another town finds it.
    state.inventory[2] = 0;
    market.goods[2].stock = 0.003;
    const lots = 0.003 / inkPerBook;
    make(3, { goodId: 2, amount: inkPerBook }, lots);
    expect(state.inventory[3]).toBeCloseTo(lots, 9);
    expect(market.goods[2].stock).toBeCloseTo(0, 9);
  });

  it.each(["Cloth", "Wool Cloth", "Fine Wool Cloth", "Fine Wool Garments"])(
    "does not multiply %s material when productivity doubles",
    name => {
      setEconomyCalibrationState({ applyCalibration: false });
      const good = { i: 3, name, value: 12, tags: [], unit: "bale", icon: "", color: "" } as Good;
      const state = {
        burg: { i: 1, cell: 0, treasury: 0 },
        market: { i: 1, goods: {} },
        inventory: [0, 1],
        demandCoverage: [],
        records: [] as ProductionRecord[],
        ingredientCosts: 0,
        smithingProgramByGood: new Map<string, never>(),
        strategicLaborMarket: undefined,
        strategicDemandByGood: new Map<number, never>()
      };
      const result = (new ProductionModule() as unknown as ManufactureHarness).executeManufacture(
        state,
        { demandCoverageByGood: [] },
        {
          action: {
            good,
            ingredients: [{ goodId: 1, amount: 1 }],
            byproducts: [],
            maxYield: 1,
            ingredientCostPerUnit: 0,
            smithingProgram: null
          },
          candidates: [],
          goalGoodId: 3,
          laborProductivity: 2
        },
        1
      );
      expect(result.yieldLots).toBe(1);
      expect(result.laborUsed).toBe(0.5);
      expect(state.inventory[1]).toBe(0);
      expect(state.inventory[3]).toBe(1);
    }
  );

  it.each([0, 0.005])("requires and pays for sub-hundredth Wood, available=%s", stock => {
    setEconomyCalibrationState({ applyCalibration: false });
    const market: Market = {
      i: 1,
      centerBurgId: 1,
      color: "#000",
      goods: { 1: { stock: 1, price: 1 }, 2: { stock, price: 1 } }
    };
    const burg = { i: 1, cell: 0, treasury: 10, market: 1 };
    worldContext.pack = { burgs: [{ i: 0 }, burg], states: [{ i: 0 }] } as unknown as PackedGraph;
    setMarkets([market]);
    Markets.sync();
    const state = {
      burg,
      market,
      inventory: [] as number[],
      demandCoverage: [],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map<number, never>()
    };
    const result = (new ProductionModule() as unknown as ManufactureHarness).executeManufacture(
      state,
      { demandCoverageByGood: [] },
      {
        action: {
          good: Goods.get(3)!,
          ingredients: [
            { goodId: 1, amount: 1 },
            { goodId: 2, amount: 0.005 }
          ],
          byproducts: [],
          maxYield: 1,
          ingredientCostPerUnit: 1.005,
          smithingProgram: null
        },
        candidates: [],
        goalGoodId: 3,
        laborProductivity: 1
      },
      1
    );
    if (stock === 0) {
      expect(result.yieldLots).toBe(0);
      expect(market.goods[1].stock).toBe(1);
      expect(burg.treasury).toBe(10);
    } else {
      expect(result.yieldLots).toBe(1);
      expect(market.goods[2].stock).toBe(0);
      expect(state.ingredientCosts).toBeCloseTo(1.005 * 1.1, 10);
      expect(10 - burg.treasury).toBeCloseTo(state.ingredientCosts, 10);
      expect(market.marketTreasury?.balance).toBeCloseTo(state.ingredientCosts, 10);
    }
  });

  it("credits byproducts to getBurgProduction alongside the primary manufactured good", () => {
    // Regression guard: tooltips, the burg economy summary, economyTotals.ts's world/state
    // production totals (Goods editor table, Balance History), and the Goods map layer all read
    // this method as "everything this burg produced" — a byproduct silently missing from it (while
    // still landing in state.inventory) makes a real, market-affecting good invisible to the player.
    const production = new ProductionModule();
    const burg = {
      i: 1,
      production: [
        { goodId: 3, units: 1, recipe: [], byproducts: [{ goodId: 4, units: 0.1 }] } satisfies MfgRecord
      ] as ProductionRecord[]
    } as unknown as Burg;

    expect(production.getBurgProduction(burg)).toEqual({ 3: 1, 4: 0.1 });
  });

  it("makes State military work on the town's money, not the State treasury (market-stock-draw-payments.md §3.3)", () => {
    const market: Market = {
      i: 1,
      centerBurgId: 1,
      color: "#111",
      goods: { 1: { stock: 2, price: 1 } }
    };
    const stateTreasury = 10;
    worldContext.pack = {
      burgs: [{ i: 0 } as Burg, { i: 1, cell: 0, state: 1, market: 1, treasury: 10 } as Burg],
      states: [{ i: 0 } as State, { i: 1, treasury: stateTreasury } as State],
      markets: [market]
    } as unknown as PackedGraph;
    setMarkets([market]);
    Markets.sync();
    const state = {
      burg: worldContext.pack.burgs[1] as { i: number; cell: number; treasury: number; state: number; market: number },
      market,
      inventory: [],
      demandCoverage: [],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map([[3, {}]])
    };
    const production = new ProductionModule() as unknown as ManufactureHarness;

    production.executeManufacture(
      state,
      { demandCoverageByGood: [] },
      {
        action: {
          good: Goods.get(3)!,
          ingredients: [{ goodId: 1, amount: 1 }],
          byproducts: [],
          maxYield: 1,
          ingredientCostPerUnit: 1,
          smithingProgram: null
        },
        candidates: [],
        goalGoodId: 3,
        laborProductivity: 1
      },
      1
    );

    expect(state.inventory[3]).toBe(1);
    expect(worldContext.pack.burgs[1].treasury).toBeLessThan(10);
    expect(worldContext.pack.states[1].treasury).toBe(stateTreasury);
  });

  it("blocks Liquor until the burg's state knows distillation", () => {
    const liquor = { name: "Liquor" };
    expect(isGoodManufacturableInState(liquor, 1)).toBe(false);
    simulationContext.technology.progress = [
      { technologyId: "distillation", scope: "state", ownerId: 1, stage: "known", diffusion: 0 }
    ];
    expect(isGoodManufacturableInState(liquor, 1)).toBe(true);
  });

  it("settles accumulated Pomace into Pomace Wine at the market recipe ratio", () => {
    const pomace = { i: 1, name: "Pomace", tags: ["food"], value: 0.5, unit: "lot", icon: "", color: "" };
    const barrels = { i: 2, name: "Barrels", tags: [], value: 2, unit: "barrel", icon: "", color: "" };
    const pomaceWine = {
      i: 3,
      name: "Pomace Wine",
      tags: ["food", "beverage"],
      value: 2,
      unit: "cask",
      icon: "",
      color: "",
      recipes: [{ 1: 1.2, 2: 0.08 }]
    };
    const goods = [pomace, barrels, pomaceWine] as Good[];
    setGoods(goods);
    Goods.sync();

    const market = {
      i: 1,
      goods: {
        1: { stock: 63.6, price: 0.5 },
        2: { stock: 5, price: 2 }
      }
    } as Market;

    expect(settlePomaceWineMarketProcessing(market)).toBe(53);
    expect(market.goods[1].stock).toBe(0);
    expect(market.goods[2].stock).toBeCloseTo(0.76, 8);
    expect(market.goods[3].stock).toBe(53);
  });

  describe("labor/yield split under applyCalibration (docs/plan/craft-demand-calibration.md §3.5, PR 3)", () => {
    afterEach(() => setEconomyCalibrationState({ applyCalibration: false }));

    function harnessState() {
      return {
        burg: { i: 1, cell: 0, treasury: 0 },
        market: { i: 1, goods: {} },
        inventory: [] as number[],
        demandCoverage: [] as number[],
        records: [] as ProductionRecord[],
        ingredientCosts: 0,
        smithingProgramByGood: new Map<string, never>(),
        strategicLaborMarket: undefined,
        strategicDemandByGood: new Map<number, never>()
      };
    }

    it("decouples laborUsed from yieldLots for a low-labor-intensity calibrated good (Barrels)", () => {
      setEconomyCalibrationState({ applyCalibration: true });
      worldContext.populationRate = 1000;
      const barrels = { i: 10, name: "Barrels", tags: [], value: 2, unit: "barrel", icon: "", color: "" } as Good;
      const laborPerLot = laborPointsForLots("Barrels", 1, 1000);
      expect(getGoodDemandCalibration("Barrels")).toBeDefined();
      const production = new ProductionModule() as unknown as ManufactureHarness;

      // 9.36 lots' worth of labor at the authored rate (docs/plan/craft-demand-calibration.md §3).
      const laborBudget = 9.36 * laborPerLot;
      const { yieldLots, laborUsed } = production.executeManufacture(
        harnessState(),
        { demandCoverageByGood: [] },
        {
          action: {
            good: barrels,
            ingredients: [],
            byproducts: [],
            maxYield: 100,
            ingredientCostPerUnit: 0,
            smithingProgram: null
          },
          candidates: [],
          goalGoodId: 10,
          laborProductivity: 1
        },
        laborBudget
      );

      expect(laborUsed).toBeCloseTo(laborBudget, 6);
      expect(yieldLots).toBeGreaterThan(9);
      // The old bug: labor and yield were the same quantity (yieldLots === laborBudget ≈ 0.0099).
      expect(yieldLots).not.toBeCloseTo(laborBudget, 2);
    });

    it("behaves identically to the legacy 1:1 labor=yield identity when applyCalibration is off", () => {
      const unmapped = {
        i: 11,
        name: "Not Calibrated Good",
        tags: [],
        value: 1,
        unit: "wain",
        icon: "",
        color: ""
      } as Good;
      const production = new ProductionModule() as unknown as ManufactureHarness;

      const { yieldLots, laborUsed } = production.executeManufacture(
        harnessState(),
        { demandCoverageByGood: [] },
        {
          action: {
            good: unmapped,
            ingredients: [],
            byproducts: [],
            maxYield: 100,
            ingredientCostPerUnit: 0,
            smithingProgram: null
          },
          candidates: [],
          goalGoodId: 11,
          laborProductivity: 1
        },
        0.7
      );

      expect(yieldLots).toBeCloseTo(0.7, 6);
      expect(laborUsed).toBeCloseTo(0.7, 6);
    });

    it("leaves the hungry craftsmen's share undone for the month, however often it is tried", () => {
      setEconomyCalibrationState({ applyCalibration: true });
      worldContext.populationRate = 1000;
      const wood = { i: 12, name: "Wood", tags: [], value: 1, unit: "wain", icon: "", color: "" } as Good;
      const mill = { i: 11, name: "Mill", tags: [], value: 3, unit: "piece", icon: "", color: "" } as Good;
      setGoods([mill, wood]);
      Goods.sync();
      const makeAll = (workCapacity: number, batch: number) => {
        const production = new ProductionModule() as unknown as ManufactureHarness;
        const state = Object.assign(harnessState(), { workCapacity, undoneLots: new Map<number, number>() });
        state.inventory[12] = 10;
        const action = {
          good: mill,
          ingredients: [{ goodId: 12, amount: 1 }],
          byproducts: [],
          maxYield: 100,
          ingredientCostPerUnit: 0,
          smithingProgram: null
        };
        let made = 0;
        for (let attempt = 0; attempt < 30; attempt++)
          made += production.executeManufacture(
            state,
            { demandCoverageByGood: [] },
            { action, candidates: [], goalGoodId: 11, laborProductivity: 1 },
            batch
          ).yieldLots;
        return { made, woodLeft: state.inventory[12] };
      };
      expect(makeAll(1, 100).made).toBeCloseTo(10, 1);
      // Wood for ten: eight are made, in one go or in many, and the wood for two is left.
      for (const batch of [100, 1]) {
        const { made, woodLeft } = makeAll(0.8, batch);
        expect(made).toBeCloseTo(8, 1);
        expect(woodLeft).toBeCloseTo(2, 1);
      }
    });

    it("returns laborUsed 0 (not the offered budget) when an ingredient purchase fails", () => {
      setEconomyCalibrationState({ applyCalibration: true });
      worldContext.populationRate = 1000;
      const wood = { i: 12, name: "Wood", tags: [], value: 1, unit: "wain", icon: "", color: "" } as Good;
      const arrows = { i: 13, name: "Arrows", tags: [], value: 3, unit: "quiver", icon: "", color: "" } as Good;
      setGoods([wood, arrows]);
      Goods.sync();
      const production = new ProductionModule() as unknown as ManufactureHarness;
      const state = harnessState();
      // No Wood in inventory and none on the market — the ingredient buy must fail.
      state.market.goods = {};

      const { yieldLots, laborUsed } = production.executeManufacture(
        state,
        { demandCoverageByGood: [] },
        {
          action: {
            good: arrows,
            ingredients: [{ goodId: 12, amount: 1 }],
            byproducts: [],
            maxYield: 100,
            ingredientCostPerUnit: 0,
            smithingProgram: null
          },
          candidates: [],
          goalGoodId: 13,
          laborProductivity: 1
        },
        0.05
      );

      expect(yieldLots).toBe(0);
      expect(laborUsed).toBe(0);
    });
  });

  it("applies the mechanized-textiles output bonus to the textiles guild domain (docs/plan/technology-development-roadmap.md §8)", () => {
    const cloth = {
      i: 20,
      name: "Cloth",
      tags: ["clothing"],
      value: 15,
      unit: "wardrobe bolt",
      icon: "",
      color: ""
    } as Good;
    const production = new ProductionModule() as unknown as ManufactureHarness;
    const stateFor = (stateId: number) => ({
      burg: { i: 1, cell: 0, treasury: 0, state: stateId },
      market: { i: 1, goods: {} },
      inventory: [] as number[],
      demandCoverage: [] as number[],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map<number, never>()
    });
    const decision = {
      action: {
        good: cloth,
        ingredients: [] as { goodId: number; amount: number }[],
        byproducts: [] as { goodId: number; amount: number }[],
        maxYield: 100,
        ingredientCostPerUnit: 0,
        smithingProgram: null
      },
      candidates: [] as never[],
      goalGoodId: 20,
      laborProductivity: 1
    };

    const baseline = production.executeManufacture(stateFor(1), { demandCoverageByGood: [] }, decision, 1);
    expect(baseline.yieldLots).toBeCloseTo(1, 6);

    simulationContext.technology.progress = [
      { technologyId: "mechanizedTextiles", scope: "state", ownerId: 1, stage: "adopted", diffusion: 1 }
    ];
    const mechanized = production.executeManufacture(stateFor(1), { demandCoverageByGood: [] }, decision, 1);
    // getMechanizedTextilesOutputMultiplier("adopted") = 1 + 0.35 * 0.75 = 1.2625, rn()'d to 2 places.
    expect(mechanized.yieldLots).toBeCloseTo(1.26, 2);
    expect(mechanized.yieldLots).toBeGreaterThan(baseline.yieldLots);

    // A different state without the technology still gets the plain guild-only bonus (1×).
    const other = production.executeManufacture(stateFor(2), { demandCoverageByGood: [] }, decision, 1);
    expect(other.yieldLots).toBeCloseTo(1, 6);
  });
});

describe("executeManufacture wages (docs/plan/economy-coupling-audit.md L2 Phase 1)", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setEconomyCalibrationState({ applyCalibration: false });
    setGoods([{ i: 1, name: "Barrels", tags: [], value: 2, unit: "barrel", icon: "", color: "" }]);
    Goods.sync();
    worldContext.pack = {
      burgs: [{ i: 0 }, { i: 1, cell: 0, market: 1, treasury: 10 }]
    } as unknown as PackedGraph;
  });

  afterEach(() => {
    setEconomyCalibrationState({ applyCalibration: false });
    clearEconomyContext();
  });

  function decision() {
    return {
      action: {
        good: Goods.get(1)!,
        ingredients: [] as { goodId: number; amount: number }[],
        byproducts: [] as { goodId: number; amount: number }[],
        maxYield: 100,
        ingredientCostPerUnit: 0,
        smithingProgram: null
      },
      candidates: [] as never[],
      goalGoodId: 1,
      laborProductivity: 1
    };
  }

  function stateWithWage(wage: number, treasury: number) {
    worldContext.pack.burgs[1].treasury = treasury;
    return {
      burg: worldContext.pack.burgs[1] as {
        i: number;
        cell: number;
        treasury: number;
        state?: number;
        market?: number;
      },
      market: { i: 1, goods: {} },
      inventory: [] as number[],
      demandCoverage: [] as number[],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: {
        marketId: 1,
        workersByOccupation: {},
        wageByOccupation: { forestry: wage },
        skillByOccupation: {},
        capacityByOccupation: {}
      },
      strategicDemandByGood: new Map<number, never>()
    };
  }

  it("does not charge wages when no labor market has been reconciled", () => {
    const production = new ProductionModule() as unknown as ManufactureHarness;
    const state = stateWithWage(4, 10);
    state.strategicLaborMarket = undefined;

    const { yieldLots } = production.executeManufacture(state, { demandCoverageByGood: [] }, decision(), 1);

    expect(yieldLots).toBeCloseTo(1, 6);
    expect(worldContext.pack.burgs[1].treasury).toBe(10);
    expect(getBurgMarketLedger(1)?.householdWealth ?? 0).toBe(0);
  });

  it("deducts laborUsed × wageRate from burg.treasury and credits householdWealth", () => {
    const production = new ProductionModule() as unknown as ManufactureHarness;
    const state = stateWithWage(4, 10);

    const { laborUsed } = production.executeManufacture(state, { demandCoverageByGood: [] }, decision(), 1);

    expect(laborUsed).toBeCloseTo(1, 6);
    expect(worldContext.pack.burgs[1].treasury).toBeCloseTo(6, 6);
    expect(getBurgMarketLedger(1)?.householdWealth).toBeCloseTo(4, 6);
    expect(state.productionDiagnostics.rows).toContainEqual(
      expect.objectContaining({
        stage: "execution",
        goodId: 1,
        primary: null,
        wagesPaid: 4,
        outputLots: 1,
        laborPoints: 1
      })
    );
  });

  it("records the actual funding guard without creating output or wages", () => {
    const state = stateWithWage(4, 0);
    const before = getBurgMarketLedger(1)?.householdWealth ?? 0;
    const result = (new ProductionModule() as unknown as ManufactureHarness).executeManufacture(
      state,
      { demandCoverageByGood: [] },
      decision(),
      1
    );
    expect(result).toEqual({ yieldLots: 0, laborUsed: 0 });
    expect(state.productionDiagnostics.rows).toMatchObject([
      { stage: "execution", goodId: 1, primary: "funds", count: 1 }
    ]);
    expect(getBurgMarketLedger(1)?.householdWealth ?? 0).toBe(before);
  });

  it("produces more in a cheap-labor market than a tight one on the same purse", () => {
    const production = new ProductionModule() as unknown as ManufactureHarness;

    const cheap = production.executeManufacture(stateWithWage(1, 5), { demandCoverageByGood: [] }, decision(), 10);
    const expensive = production.executeManufacture(stateWithWage(5, 5), { demandCoverageByGood: [] }, decision(), 10);

    expect(cheap.yieldLots).toBeGreaterThan(expensive.yieldLots);
    expect(cheap.yieldLots).toBeCloseTo(5, 6);
    expect(expensive.yieldLots).toBeCloseTo(1, 6);
  });

  it("cuts manufacture output when burg.discontent is high (L9-b)", () => {
    const production = new ProductionModule() as unknown as ManufactureHarness;
    const calm = production.executeManufacture(stateWithWage(0, 10), { demandCoverageByGood: [] }, decision(), 1);
    worldContext.pack.burgs[1].discontent = 100;
    const restless = production.executeManufacture(stateWithWage(0, 10), { demandCoverageByGood: [] }, decision(), 1);
    expect(restless.yieldLots).toBeLessThan(calm.yieldLots);
    expect(restless.yieldLots).toBeCloseTo(calm.yieldLots * 0.85, 2);
  });
});

describe("runWorkerLoop steps (port-freight-queue-and-warehouses.md §10.23)", () => {
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => {
    setEconomyCalibrationState({ applyCalibration: false });
    clearEconomyContext();
  });

  type LoopHarness = {
    makeProductionDecision: (...args: unknown[]) => unknown;
    executeManufacture: (...args: unknown[]) => { yieldLots: number; laborUsed: number };
  };
  const good = (i: number, name: string) => ({ i, name, tags: [], value: 1, unit: "lot", icon: "", color: "" }) as Good;

  it("removes the current salt crew before giving labor to workshops and commissions", () => {
    const burg = { i: 1, market: 1, population: 10 } as Burg;
    setMarkets([{ i: 1, centerBurgId: 1, color: "", goods: {} }]);
    Markets.sync();
    const production = new ProductionModule() as unknown as {
      produceForBurg(burg: Burg, cycle: unknown): void;
      createBurgProductionState(...args: unknown[]): never;
    };
    const stop = new Error("Stop before manufacturing");
    const createState = vi.spyOn(production, "createBurgProductionState").mockImplementation(() => {
      throw stop;
    });
    expect(() =>
      production.produceForBurg(burg, {
        index: {},
        strategicLaborMarketById: new Map(),
        constructionOperationByBurg: new Map(),
        basicWorkersByBurg: new Map([[1, 2]]),
        saltWorkersByBurg: new Map([[1, 2.5]]),
        childLabourEquivalent: 0
      })
    ).toThrow(stop);
    expect(createState.mock.calls[0][5]).toBe(5.5);
  });

  it("gives a failed attempt's step back and skips its goal, so a small town's steps reach its work", () => {
    setEconomyCalibrationState({ applyCalibration: true });
    const failingGoal = good(1, "Failing Goal");
    const missingInput = good(2, "Missing Input");
    const work = good(3, "Work");
    const production = new ProductionModule() as unknown as LoopHarness;
    const made: string[] = [];
    // The failing goal keeps winning while it is a candidate, as an active goal would.
    production.makeProductionDecision = (...args: unknown[]) => {
      const candidates = args[7] as Good[];
      const goal = candidates.includes(failingGoal) ? failingGoal : candidates.includes(work) ? work : null;
      if (!goal) return null;
      return {
        action: { good: goal === failingGoal ? missingInput : work },
        candidates: [],
        goalGoodId: goal.i,
        laborProductivity: 1
      };
    };
    production.executeManufacture = (...args: unknown[]) => {
      const action = (args[2] as { action: { good: Good } }).action;
      made.push(action.good.name);
      return action.good === work ? { yieldLots: 1, laborUsed: 1 } : { yieldLots: 0, laborUsed: 0 };
    };

    const { total } = runWorkerLoop(
      production as never,
      { priorityGoods: [], productiveGoods: [failingGoal, missingInput, work] },
      {
        burg: { i: 0, cell: 0 },
        population: 2,
        workforce: 2,
        activeGoalGoodId: null,
        strategicDemandByGood: new Map(),
        remainingCalibratedLots: new Map(),
        orderedCalibratedLots: new Map(),
        demandTargets: [],
        demandCoverage: []
      }
    );

    expect(made).toEqual(["Missing Input", "Work", "Work"]);
    expect(total).toBe(2);
  });

  it("staffs a town's own calibrated need before the profit ranking, past its craft's headcount in the urban table", () => {
    setEconomyCalibrationState({ applyCalibration: true });
    worldContext.populationRate = 1000;
    worldContext.options = { ...worldContext.options, historicalPeriod: "highMedieval" };
    const boots = good(1, "Boots");
    const perfume = good(2, "Perfume");
    const production = new ProductionModule() as unknown as LoopHarness;
    const made: { name: string; labor: number }[] = [];
    // Perfume always pays better whenever it is a candidate.
    production.makeProductionDecision = (...args: unknown[]) => {
      const candidates = args[7] as Good[];
      const goal = candidates.includes(perfume) ? perfume : candidates.includes(boots) ? boots : null;
      return goal ? { action: { good: goal }, candidates: [], goalGoodId: goal.i, laborProductivity: 1 } : null;
    };
    production.executeManufacture = (...args: unknown[]) => {
      const action = (args[2] as { action: { good: Good } }).action;
      const labor = args[3] as number;
      made.push({ name: action.good.name, labor });
      return { yieldLots: labor / laborPointsForLots(action.good.name, 1, 1000), laborUsed: labor };
    };

    // 5,000 people: 15 shoemakers a thousand in the table are 0.075 points; the need takes 0.2.
    const lotLabor = laborPointsForLots("Boots", 1, 1000);
    runWorkerLoop(
      production as never,
      { priorityGoods: [], productiveGoods: [boots, perfume] },
      {
        burg: { i: 0, cell: 0, state: 0 },
        population: 5,
        workforce: 1,
        activeGoalGoodId: null,
        strategicDemandByGood: new Map(),
        remainingCalibratedLots: new Map([[boots.i, 0.2 / lotLabor]]),
        orderedCalibratedLots: new Map(),
        demandTargets: [],
        demandCoverage: []
      }
    );

    const firstPerfume = made.findIndex(entry => entry.name === "Perfume");
    const shoemaking = made.slice(0, firstPerfume).reduce((sum, entry) => sum + entry.labor, 0);
    expect(shoemaking).toBeCloseTo(0.2, 6);
    expect(made.slice(firstPerfume).every(entry => entry.name === "Perfume")).toBe(true);
  });

  it.each([
    // The weavers' cloth, however much is wanted, leaves labor for the blankets (weaver-craft-cap-20261229.md).
    { first: "Wool Cloth", second: "Wool Blankets", order: ["Wool Cloth", "Wool Blankets"] },
    // The glaziers wait for the soap boilers, whose need alone the Potash is burned for.
    { first: "Glass", second: "Soap", order: ["Soap", "Glass"] }
  ])("makes both $first and $second in the local stage", ({ first, second, order }) => {
    setEconomyCalibrationState({ applyCalibration: true });
    worldContext.populationRate = 1000;
    worldContext.options = { ...worldContext.options, historicalPeriod: "highMedieval" };
    const goods = [good(1, first), good(2, second)];
    const production = new ProductionModule() as unknown as LoopHarness;
    const made: string[] = [];
    const plans: number[] = [];
    production.makeProductionDecision = (...args: unknown[]) => {
      const candidates = args[7] as Good[];
      // The local stage plans one good at a time; the ranking after it is left out.
      if (candidates.length !== 1) return null;
      plans.push(args[6] as number);
      const goal = candidates[0];
      return { action: { good: goal }, candidates: [], goalGoodId: goal.i, laborProductivity: 1 };
    };
    production.executeManufacture = (...args: unknown[]) => {
      const { name } = (args[2] as { action: { good: Good } }).action.good;
      const labor = args[3] as number;
      if (!made.includes(name)) made.push(name);
      return { yieldLots: labor / laborPointsForLots(name, 1, 1000), laborUsed: labor };
    };
    runWorkerLoop(
      production as never,
      { priorityGoods: [], productiveGoods: goods },
      {
        burg: { i: 0, cell: 0, state: 0 },
        population: 5,
        workforce: 1,
        activeGoalGoodId: null,
        strategicDemandByGood: new Map(),
        remainingCalibratedLots: new Map(goods.map(({ i }) => [i, 1000])),
        orderedCalibratedLots: new Map(),
        demandTargets: [],
        demandCoverage: []
      }
    );
    expect(made).toEqual(order);
    // A small plan: the shelves need not hold the inputs of the whole month's lots.
    expect(Math.max(...plans)).toBeLessThanOrEqual(LOCAL_STAGE_PLAN_LOTS);
  });

  it("saws the town's share of the year's beams before the profit ranking", () => {
    setEconomyCalibrationState({ applyCalibration: true });
    worldContext.populationRate = 1000;
    worldContext.options = { ...worldContext.options, historicalPeriod: "highMedieval" };
    const timber = good(1, "Timber");
    const perfume = good(2, "Perfume");
    const burg = { i: 1, cell: 0, state: 0, market: 1, population: 5 } as unknown as Burg;
    worldContext.pack.burgs = [{ i: 0 } as Burg, burg, { ...burg, i: 2, population: 15 } as Burg];
    const production = new ProductionModule() as unknown as LoopHarness;
    const inventory: Record<number, number> = {};
    const made: { name: string; lots: number }[] = [];
    production.makeProductionDecision = (...args: unknown[]) => {
      const candidates = args[7] as Good[];
      const goal = candidates.includes(perfume) ? perfume : candidates[0];
      return goal ? { action: { good: goal }, candidates: [], goalGoodId: goal.i, laborProductivity: 1 } : null;
    };
    production.executeManufacture = (...args: unknown[]) => {
      const action = (args[2] as { action: { good: Good } }).action;
      const labor = args[3] as number;
      const lots = labor / laborPointsForLots(action.good.name, 1, 1000);
      inventory[action.good.i] = (inventory[action.good.i] ?? 0) + lots;
      made.push({ name: action.good.name, lots });
      return { yieldLots: lots, laborUsed: labor };
    };
    runWorkerLoop(
      production as never,
      { priorityGoods: [], productiveGoods: [perfume, timber] },
      {
        burg,
        // 24 beams a year, 4 in stock: a quarter of the market's townspeople saw 5 of the 20.
        market: { i: 1, goods: { 1: { stock: 4, price: 1 } }, clothUse: { 1: { month: 0, past: [24] } } },
        inventory,
        population: 5,
        workforce: 1,
        activeGoalGoodId: null,
        strategicDemandByGood: new Map(),
        remainingCalibratedLots: new Map(),
        orderedCalibratedLots: new Map(),
        demandTargets: [],
        demandCoverage: []
      }
    );
    expect(made[0].name).toBe("Timber");
    expect(made.filter(entry => entry.name === "Timber").reduce((sum, entry) => sum + entry.lots, 0)).toBeCloseTo(5, 6);
  });

  it("makes the farm families' Boots with the village shoemakers, outside the town's workforce (labor-per-good.md §8)", () => {
    setEconomyCalibrationState({ applyCalibration: true });
    worldContext.populationRate = 1000;
    worldContext.options = { ...worldContext.options, historicalPeriod: "highMedieval" };
    const boots = good(1, "Boots");
    const production = new ProductionModule() as unknown as LoopHarness & {
      getVillageShoemakerLots(state: unknown, good: Good): number;
      getVillageShoemakerPoints(): number;
    };
    const made: number[] = [];
    production.makeProductionDecision = (...args: unknown[]) =>
      (args[7] as Good[]).includes(boots)
        ? { action: { good: boots }, candidates: [], goalGoodId: boots.i, laborProductivity: 1 }
        : null;
    production.executeManufacture = (...args: unknown[]) => {
      const labor = args[3] as number;
      made.push(labor);
      return { yieldLots: labor / laborPointsForLots("Boots", 1, 1000), laborUsed: labor };
    };
    // Three quarters of the 100 lots are the countryside's; the village shoemakers have too few hands for them all.
    production.getVillageShoemakerLots = (_state, target) => (target.i === boots.i ? 75 : 0);
    production.getVillageShoemakerPoints = () => 0.01;

    const usage = runWorkerLoop(
      production as never,
      { priorityGoods: [], productiveGoods: [boots] },
      {
        burg: { i: 0, cell: 0, state: 0 },
        population: 5,
        workforce: 1,
        activeGoalGoodId: null,
        strategicDemandByGood: new Map(),
        remainingCalibratedLots: new Map([[boots.i, 100]]),
        orderedCalibratedLots: new Map(),
        demandTargets: [],
        demandCoverage: []
      }
    ) as { total: number; village: number };

    const lotLabor = laborPointsForLots("Boots", 1, 1000);
    expect(made[0]).toBeCloseTo(25 * lotLabor, 9);
    expect(made[1]).toBeCloseTo(0.01, 9);
    expect(usage.village).toBeCloseTo(0.01, 9);
    expect(usage.total).toBeCloseTo(made.reduce((sum, labor) => sum + labor, 0) - 0.01, 9);
  });
});

describe("linen clothing preparation", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.populationRate = 1000;
    worldContext.pack = { burgs: [], states: [], cells: {} } as unknown as PackedGraph;
  });
  afterEach(() => {
    setEconomyCalibrationState({ applyCalibration: false });
    clearEconomyContext();
  });

  it.each([false, true])("explains unchanged null plans at the yield guard, empty recipe=%s", empty => {
    const module = new ProductionModule() as unknown as {
      buildImmediateManufactureCandidate(...args: unknown[]): unknown;
    };
    const quote = vi.spyOn(Markets, "quoteMarket").mockReturnValue({ stock: 0, buyPrice: 1, sellPrice: 1 });
    try {
      const recipe = { good: { i: 1, name: "Test" }, ingredients: empty ? [] : [{ goodId: 2, amount: 0.01 }] };
      const state = { market: {}, inventory: [] };
      const reasons = new Set<ProductionConstraint>();
      const args = [state, recipe, { multiplier: 1, category: null }, 0.01, 1];
      expect(module.buildImmediateManufactureCandidate(...args)).toBeNull();
      expect(module.buildImmediateManufactureCandidate(...args, reasons)).toBeNull();
      expect([...reasons]).toEqual([empty ? "unboundedRecipeYield" : "nonPositiveRecipeYield"]);
    } finally {
      quote.mockRestore();
    }
  });

  it("manufactures bedding only for paid orders and consumes its fabric without a productivity material bonus", () => {
    setEconomyCalibrationState({ applyCalibration: false });
    const cloth = { ...Goods.getDefaultGood("Wool Cloth")!, i: 1 };
    const blanket = { ...Goods.getDefaultGood("Wool Blankets")!, i: 2 };
    const fabricPerLot = 250 / 0.95 / 4000;
    blanket.recipes = [{ 1: fabricPerLot }];
    setGoods([cloth, blanket]);
    Goods.sync();
    const burg = { i: 1, cell: 0, market: 1, population: 10, treasury: 1000 };
    worldContext.urbanization = 1;
    worldContext.pack.burgs = [burg as Burg];
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "",
      goods: { 1: { stock: 0, price: 98 }, 2: { stock: 0, price: 8 } }
    };
    setMarkets([market]);
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 0 }]);
    const state = {
      burg,
      market,
      inventory: [0, 1],
      demandCoverage: [],
      records: [] as ProductionRecord[],
      ingredientCosts: 0,
      productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
      smithingProgramByGood: new Map<string, never>(),
      strategicLaborMarket: undefined,
      strategicDemandByGood: new Map<number, never>()
    };
    const decision = {
      action: {
        good: blanket,
        ingredients: [{ goodId: 1, amount: fabricPerLot }],
        byproducts: [],
        maxYield: 1,
        ingredientCostPerUnit: 0,
        smithingProgram: null
      },
      candidates: [] as [],
      goalGoodId: 2,
      laborProductivity: 2
    };
    const planner = new ProductionModule() as unknown as ManufactureHarness;
    expect(planner.executeManufacture(state, { demandCoverageByGood: [] }, decision, 1).yieldLots).toBe(0);
    expect(state.inventory[1]).toBe(1);
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 1000 }]);
    const result = planner.executeManufacture(state, { demandCoverageByGood: [] }, decision, 1);
    expect(result.yieldLots).toBeCloseTo(((10_000 / 5) * 2) / 8 / 100 / 12, 8);
    expect(1 - state.inventory[1]).toBeCloseTo(result.yieldLots * fabricPerLot, 8);
    expect(state.inventory[2]).toBeCloseTo(result.yieldLots, 8);
  });

  it("makes guns and cannon to order only", () => {
    const good = (i: number, name: string): Good => ({
      i,
      name,
      value: 290,
      tags: [],
      unit: "lot",
      icon: "",
      color: ""
    });
    const goods = [good(1, "Matchlock"), good(2, "Artillery"), good(3, "Instruments"), good(4, "Sword")];
    setGoods(goods);
    Goods.sync();
    setMarkets([{ i: 1, centerBurgId: 1, goods: {}, merchantOrderLots: { 1: 4 } }] as never);
    Markets.sync();
    const planner = new ProductionModule() as unknown as {
      getUrbanPopulationOfMarket(id: number): number;
    };
    planner.getUrbanPopulationOfMarket = () => 10;
    setEconomyCalibrationState({ applyCalibration: true });
    const { remainingCalibratedLots } = buildRemainingCalibratedLots(
      planner as never,
      { i: 1 },
      5,
      { productiveGoods: goods },
      1
    );
    expect(remainingCalibratedLots.get(1)).toBeCloseTo(2, 6); // Half the market's town people, half its merchants' order.
    expect(remainingCalibratedLots.get(2)).toBe(0);
    expect(remainingCalibratedLots.has(3)).toBe(false);
    expect(remainingCalibratedLots.get(4)).toBe(0); // Nobody buys single arms (medievalArmourContracts.ts).
  });

  it("weaves linen for sale up to the room in the market's stock, but all a garment needs", () => {
    setEconomyCalibrationState({ applyCalibration: true });
    const flax = { ...Goods.getDefaultGood("Flax")!, i: 1 };
    const linen = { ...Goods.getDefaultGood("Linen")!, i: 2, recipes: [{ 1: 10 }] };
    setGoods([flax, linen]);
    Goods.sync();
    const make = (goalGoodId: number): number => {
      const burg = { i: 1, cell: 0, market: 1, population: 10, treasury: 1000 };
      worldContext.pack.burgs = [burg as Burg];
      const market = {
        i: 1,
        centerBurgId: 1,
        color: "",
        goods: { 1: { stock: 0, price: 0.3 }, 2: { stock: 4, price: 18 } },
        clothUse: { 2: { month: 0, past: [2] } }
      };
      setMarkets([market]);
      const state = {
        burg,
        market,
        inventory: [0, 1000],
        demandCoverage: [],
        records: [] as ProductionRecord[],
        ingredientCosts: 0,
        productionDiagnostics: { rows: [], steps: 0, maxSteps: 0 } as ProductionCycleDiagnostic,
        smithingProgramByGood: new Map<string, never>(),
        strategicLaborMarket: undefined,
        strategicDemandByGood: new Map<number, never>(),
        orderedCalibratedLots: new Map<number, number>()
      };
      const action = {
        good: linen,
        ingredients: [{ goodId: 1, amount: 10 }],
        byproducts: [],
        maxYield: 100,
        ingredientCostPerUnit: 0,
        smithingProgram: null
      };
      const decision = { action, candidates: [] as [], goalGoodId, laborProductivity: 1 };
      const planner = new ProductionModule() as unknown as ManufactureHarness;
      return planner.executeManufacture(state, { demandCoverageByGood: [] }, decision, 1).yieldLots;
    };
    expect(make(2)).toBeCloseTo(2, 8); // Three months of a use of 2, less the 4 in stock.
    expect(make(3)).toBeGreaterThan(2);
  });

  it("shares the basic clothing production ceiling without touching luxury apparel", () => {
    const good = (i: number, name: string): Good => ({
      i,
      name,
      value: 130,
      tags: [],
      unit: "lot",
      icon: "",
      color: ""
    });
    setGoods([good(1, "Garments"), good(2, "Linen Garments"), good(3, "Fine Wool Garments"), good(4, "Wool Garments")]);
    Goods.sync();
    const state = {
      remainingCalibratedLots: new Map([
        [1, 0.2],
        [2, 0.2],
        [3, 0.2],
        [4, 0.2]
      ])
    };
    const skipped = new Set<number>();
    settleCalibratedProduction(state, 2, 0.15, 0.1, true, skipped);
    expect(state.remainingCalibratedLots.get(1)).toBeCloseTo(0.05, 10);
    expect(state.remainingCalibratedLots.get(2)).toBeCloseTo(0.05, 10);
    expect(state.remainingCalibratedLots.get(3)).toBe(0.2);
    expect(state.remainingCalibratedLots.get(4)).toBeCloseTo(0.05, 10);
    settleCalibratedProduction(state, 1, 0.05, 0.04, true, skipped);
    expect(skipped.has(1)).toBe(true);
    expect(skipped.has(2)).toBe(true);
    expect(skipped.has(3)).toBe(false);
    expect(skipped.has(4)).toBe(true);
  });

  it.each([
    [true, "Linen", "Linen Garments", 10, 12],
    [false, "Linen", "Linen Garments", 10, 12],
    [true, "Wool Cloth", "Wool Garments", 6, 4000 / 0.9 / 4000],
    [false, "Wool Cloth", "Wool Garments", 6, 4000 / 0.9 / 4000]
  ] as const)(
    "uses calibrated weaving labor for a small wardrobe order, calibration=%s, fabric=%s",
    (calibrated, fabricName, garmentName, fibreLots, fabricLots) => {
      setEconomyCalibrationState({ applyCalibration: calibrated });
      const good = (i: number, name: string, value: number): Good => ({
        i,
        name,
        value,
        tags: [],
        unit: "lot",
        icon: "",
        color: ""
      });
      const flax = good(1, "Flax", 0.3);
      const linen = good(2, fabricName, 8);
      const garments = good(3, garmentName, 130);
      setGoods([flax, linen, garments]);
      Goods.sync();
      const recipe = (good: Good, goodId: number, amount: number) => ({
        good,
        ingredients: [{ goodId, amount }],
        byproducts: []
      });
      const index = {
        recipesByOutput: [undefined, undefined, [recipe(linen, 1, fibreLots)], [recipe(garments, 2, fabricLots)]],
        minWorkersByGood: [1, 1, 1, 1]
      };
      const state = {
        burg: { i: 1, cell: 0 },
        market: {
          i: 1,
          goods: { 1: { stock: 1000, price: 0.3 }, 2: { stock: 0, price: 8 }, 3: { stock: 0, price: 130 } }
        },
        inventory: [],
        smithingProgramByGood: new Map()
      };
      const planner = new ProductionModule() as unknown as {
        planGoodAction(
          index: unknown,
          state: unknown,
          good: Good,
          target: number,
          step: number,
          workers: number,
          effect: { multiplier: number; category: null }
        ): { action: { good: Good }; workersNeeded: number; normalizedGain: number } | null;
      };
      const plan = planner.planGoodAction(index, state, garments, 0.1, 0.1, 0.2, { multiplier: 1, category: null });
      if (calibrated) {
        expect(plan?.action.good.name).toBe(fabricName);
        expect(plan?.workersNeeded).toBeCloseTo(
          0.1 * getLaborPointsPerLotAtDefaultRate(garmentName)! +
            0.1 * fabricLots * getLaborPointsPerLotAtDefaultRate(fabricName)!,
          8
        );
        const weaving = planner.planGoodAction(index, state, linen, 1, 1, 1, { multiplier: 1, category: null });
        // Direct candidates still rank by lot margin, not by the inverse of their tiny labor intensity.
        expect(weaving?.normalizedGain).toBeLessThan(8);
        expect(weaving?.normalizedGain).toBeGreaterThan(0);
      } else expect(plan).toBeNull();
    }
  );
});

describe("commission employment", () => {
  it("smooths combined normal and paid work once from the original observation", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.populationRate = 1000;
    const module = new ProductionModule() as unknown as {
      recordServiceEmployment(cycle: unknown, burgId: number, domain: string, points: number): void;
    };
    const cycle = {
      craftObservationsByBurg: new Map([
        [
          1,
          {
            priorTotal: 1,
            observedTotal: 2,
            priorByDomain: new Map([["textiles", 0.25]]),
            observedByDomain: new Map([["textiles", 0.5]])
          }
        ]
      ]),
      craftWorkersByBurg: new Map([[1, smoothCraftWorkers(1, 2, 1000)]]),
      craftDomainWorkersByKey: new Map([["1:textiles", smoothCraftWorkers(0.25, 0.5, 1000)]])
    };
    module.recordServiceEmployment(cycle, 1, "textiles", 0.1);
    module.recordServiceEmployment(cycle, 1, "textiles", 0.2);
    expect(cycle.craftWorkersByBurg.get(1)).toBe(smoothCraftWorkers(1, 2.3, 1000));
    expect(cycle.craftDomainWorkersByKey.get("1:textiles")).toBe(smoothCraftWorkers(0.25, 0.8, 1000));
    clearEconomyContext();
  });
});

describe("solveRuralBudgetScale", () => {
  it("returns 1 when stock-capped demand fits in openBudget even if raw demand exceeds it", () => {
    const scale = solveRuralBudgetScale(1600, [
      { wantedUnits: 100, availableStock: 200, unitPrice: 10 },
      { wantedUnits: 100, availableStock: 50, unitPrice: 10 }
    ]);
    expect(scale).toBe(1);
  });

  it("water-fills remaining budget onto uncapped goods when a scarce good hits its stock ceiling", () => {
    // Max buyable is 1000 + 500 = 1500 > 1200. Scarce good takes 500 (50 units), leaving 700 / 1000 = 0.7.
    const scale = solveRuralBudgetScale(1200, [
      { wantedUnits: 100, availableStock: 200, unitPrice: 10 },
      { wantedUnits: 100, availableStock: 50, unitPrice: 10 }
    ]);
    expect(scale).toBeCloseTo(0.7, 8);
    expect(
      solveRuralBudgetScale(800, [
        { wantedUnits: 100, availableStock: 200, unitPrice: 10 },
        { wantedUnits: 100, availableStock: 50, unitPrice: 10 }
      ])
    ).toBeCloseTo(0.4, 8);
    expect(solveRuralBudgetScale(0, [{ wantedUnits: 100, availableStock: 200, unitPrice: 10 }])).toBe(0);
  });

  it("does not under-buy abundant Boots when scarce Leather Goods stock is shared across burgs", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setEconomyCalibrationState({ applyCalibration: true });
    worldContext.populationRate = 1000;
    worldContext.urbanization = 1;
    worldContext.pack.cells = { i: [0, 1], h: [0, 25], pop: [0, 90], state: [0, 1] } as unknown as PackedGraph["cells"];
    const burgs: Burg[] = [
      { i: 0 } as unknown as Burg,
      { i: 1, market: 1, population: 5, treasury: 5000, cell: 1 } as unknown as Burg,
      { i: 2, market: 1, population: 5, treasury: 5000, cell: 1 } as unknown as Burg
    ];
    worldContext.pack.burgs = burgs;
    setMarketCellColumn(Uint16Array.from([0, 1]));

    const boots: Good = { i: 1, name: "Boots", value: 1, tags: [], unit: "pair", icon: "", color: "" };
    const leatherGoods: Good = { i: 2, name: "Leather Goods", value: 1, tags: [], unit: "roll", icon: "", color: "" };
    setGoods([boots, leatherGoods]);
    Goods.sync();

    // Rural people = 90,000 -> ~375 Boots/mo and ~375 Leather Goods/mo across both burgs (~187.5 each).
    // Boots has abundant stock (1000); Leather Goods has only 60 (scarce, shared across both burgs).
    // At price 1 (customerBuyPrice ~1.1), total rural buyable bill is ~(375 + ~18) * 1.1 ~= 432,
    // while raw un-decremented bill across both burgs would be ~(375 + 120) * 1.1 ~= 545.
    // Give openBudget = 500 (budget = 500 / 0.7): old code shrunk scale < 1 and under-bought Boots.
    const openBudgetTarget = 500;
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {
        1: { stock: 1000, price: 1 },
        2: { stock: 60, price: 1 }
      },
      marketTreasury: { balance: 10000 },
      foodLedger: {
        ruralFoodStressQuarters: 0,
        urbanFoodStressQuarters: 0,
        ruralHouseholdWealth: 10000,
        ruralTownBudget: openBudgetTarget / 0.7,
        ruralTownGoodsPaid: 0
      }
    } as unknown as Market;
    setMarkets([market]);
    Markets.sync();

    const module = new ProductionModule() as unknown as {
      fillBurgsDemand(sortedBurgs: Burg[], index: unknown): void;
    };
    module.fillBurgsDemand([burgs[1], burgs[2]], {
      goods: [boots, leatherGoods],
      demandCoverageByGood: [],
      demandGoodsByCategory: Array.from({ length: 10 }, () => []),
      demandTargetScale: []
    });

    // Both urban (~41.67) and rural (~375) Boots demand (~416.67) should be fully bought without scaling down.
    expect(1000 - market.goods[1].stock).toBeGreaterThan(410);
    // Scarce Leather Goods stock should be completely cleared (<= 0.01 left).
    expect(market.goods[2].stock).toBeLessThanOrEqual(0.01);
    clearEconomyContext();
  });
});
