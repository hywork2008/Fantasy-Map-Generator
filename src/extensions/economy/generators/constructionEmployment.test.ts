import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getConstructionOperations,
  getMarkets,
  initEconomyContext,
  setConstructionOperations,
  setGoodCellColumn,
  setGoods,
  setMarketCellColumn,
  setMarkets,
  setQuarryOperations
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { setTestSettings } from "@/test-support/settings";
import { creditHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import {
  BASE_ANNUAL_STOCK_GROWTH,
  CONSTRUCTION_EMPLOYMENT_BASE_PEOPLE,
  ConstructionOperations,
  estimateDwellingsUnderConstruction,
  getAnnualMasonryNeedByMarket,
  getConstructionCapacityMultiplier,
  getConstructionProductivityMultiplier,
  getConstructionRequiredPeople,
  getConstructionRequiredWorkers,
  getEffectiveConstructionBacklog,
  getHousingBacklog,
  getMasonShare,
  getRequiredDwellings,
  getTargetBuildingStock,
  MAX_CONSTRUCTION_CAPACITY_SHARE,
  normalizeConstructionOperation,
  SHANTY_START_HOUSED_SHARE,
  seedStartHousing
} from "./constructionEmployment";
import type { ConstructionOperation, LegacyConstructionOperation } from "./constructionEmploymentTypes";
import { getCalibratedMonthlyLots } from "./craftDemandCalibration";
import { Goods } from "./goods-generator";
import { getHousingRecipe, getMasonMaterialShare } from "./housingRecipes";
import { Markets } from "./markets-generator";
import { clearTownBrickFloor } from "./townBrickFloor";

function setUpWorld(
  options: { includeConcrete?: boolean; includeBrick?: boolean; populationRate?: number; cultureType?: string } = {}
): void {
  worldContext.populationRate = options.populationRate ?? 1000;
  worldContext.grid = { cells: { temp: Int8Array.from([10]) } } as unknown as typeof worldContext.grid;
  worldContext.pack = {
    burgs: [
      { i: 0, removed: 1 },
      {
        i: 1,
        cell: 0,
        x: 0,
        y: 0,
        market: 1,
        removed: 0,
        population: 5,
        group: "town",
        // The town treasury pays the builders (docs/plan/construction-wages.md).
        treasury: 1e9,
        type: options.cultureType ?? "Generic",
        culture: 1,
        demographics: {
          capacity: 1000,
          effectiveCapacity: 1000,
          maleAdults: 200,
          femaleAdults: 200,
          children: 0,
          elders: 0
        }
      }
    ],
    cultures: [null, { i: 1, name: "Test", type: options.cultureType ?? "Generic" }],
    cells: {
      i: [0],
      g: Uint16Array.from([0]),
      p: [[0, 0]],
      h: Uint8Array.from([10]),
      r: Uint16Array.from([0]),
      routes: {}
    }
  } as unknown as PackedGraph;

  const goods: Parameters<typeof setGoods>[0] = [
    { i: 1, name: "Stone", tags: ["construction"], value: 0.08, unit: "pallet", icon: "good-stone", color: "#979EA2" },
    { i: 2, name: "Wood", tags: ["construction", "fuel"], value: 1, unit: "pile", icon: "good-wood", color: "#966F33" }
  ];
  if (options.includeBrick) {
    goods.push({
      i: 4,
      name: "Brick",
      tags: ["construction"],
      value: 0.07,
      unit: "wain",
      icon: "good-clay",
      color: "#a65d3f",
      recipes: [{ Clay: 1, Wood: 0.1 }]
    });
    goods.push({
      i: 5,
      name: "Clay",
      tags: ["mineral", "construction"],
      value: 0.01,
      unit: "wain",
      icon: "good-clay",
      color: "#b07c60"
    });
  }
  if (options.includeConcrete) {
    goods.push({
      i: 3,
      name: "Roman Concrete",
      tags: ["construction"],
      value: 6,
      unit: "pallet",
      icon: "good-stone",
      color: "#8c8577"
    });
  }
  setGoods(goods);

  const marketGoods: Record<number, { stock: number; price: number }> = {
    1: { stock: 100000, price: 0.08 },
    2: { stock: 100000, price: 1 }
  };
  if (options.includeConcrete) marketGoods[3] = { stock: 100000, price: 6 };
  if (options.includeBrick) {
    marketGoods[4] = { stock: 100000, price: 0.07 };
    marketGoods[5] = { stock: 100000, price: 0.01 };
  }

  setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: marketGoods }]);
  setGoodCellColumn(new Uint16Array(1));
  setMarketCellColumn(Uint16Array.from([1]));
  setQuarryOperations([]);
  Goods.sync();
  Markets.sync();
}

/** Growth tests start from a town with no dwellings yet. */
function emptyTown(operation: { dwellingStock: number; buildingStock: number }): void {
  operation.dwellingStock = 0;
  operation.buildingStock = 0;
}

describe("getTargetBuildingStock / getMasonShare (K17)", () => {
  afterEach(() => setTestSettings({ culturesSet: "world" }));

  it("saturates toward 1 as adults grow, and is 0 with no population", () => {
    expect(getTargetBuildingStock(0)).toBe(0);
    expect(getTargetBuildingStock(400)).toBeCloseTo(1 - Math.exp(-1), 4);
    expect(getTargetBuildingStock(40000)).toBeGreaterThan(0.99);
  });

  it("is 0 without quarry when brick is unavailable", () => {
    expect(getMasonShare(false, { brickAvailable: false })).toBe(0);
    setTestSettings({ culturesSet: "highFantasy" });
    expect(getMasonShare(false, { brickAvailable: false, highFantasy: true })).toBe(0);
  });

  it("allows masons without quarry when brick is available for River", () => {
    const share = getMasonShare(false, {
      cultureType: "River",
      brickAvailable: true,
      highFantasy: false
    });
    expect(share).toBeGreaterThan(0);
    expect(share).toBeCloseTo(
      getMasonMaterialShare(
        getHousingRecipe({
          cultureType: "River",
          hasQuarryAccess: false,
          highFantasy: false,
          brickAvailable: true
        })
      ),
      5
    );
  });

  it("uses Generic culture mason share with quarry (stone+brick)", () => {
    const share = getMasonShare(true, { cultureType: "Generic", brickAvailable: true, highFantasy: false });
    expect(share).toBeCloseTo(0.55, 5);
  });

  it("boosts stone on High Fantasy when quarry exists", () => {
    const base = getMasonShare(true, { cultureType: "Generic", brickAvailable: true, highFantasy: false });
    const hf = getMasonShare(true, { cultureType: "Generic", brickAvailable: true, highFantasy: true });
    expect(hf).toBeGreaterThan(base);
  });
});

describe("housing ledger formulas (K14/K16/K18)", () => {
  it("derives required dwellings from population × populationRate / 4.5", () => {
    expect(getRequiredDwellings(5, 1000)).toBe(1112);
    expect(getRequiredDwellings(0, 1000)).toBe(1);
  });

  it("uses full housing backlog for gap and size-aware product for employment", () => {
    expect(getHousingBacklog(0, 100)).toBe(1);
    expect(getHousingBacklog(50, 100)).toBe(0.5);
    expect(getHousingBacklog(100, 100)).toBe(0);

    const sizeTarget = getTargetBuildingStock(400);
    expect(getEffectiveConstructionBacklog(0, 100, 400)).toBeCloseTo(sizeTarget, 5);
    expect(getEffectiveConstructionBacklog(100, 100, 400)).toBe(0);
  });
});

describe("normalizeConstructionOperation (K15)", () => {
  it("seeds dwellingStock from legacy buildingStock and write-through sat", () => {
    const legacy: LegacyConstructionOperation = {
      i: 1,
      burgId: 1,
      marketId: 1,
      masonWorkers: 0,
      carpenterWorkers: 0,
      buildingStock: 0.5,
      hasQuarryAccess: false,
      active: true
    };
    const required = getRequiredDwellings(5, 1000);
    const normalized = normalizeConstructionOperation(legacy, { population: 5 }, 1000);

    expect(normalized.dwellingStock).toBeCloseTo(0.5 * required, 4);
    expect(normalized.buildingStock).toBeCloseTo(0.5, 4);
  });

  it("clamps seed overshoot at 1.2 × required when sat would overshoot", () => {
    const legacy: LegacyConstructionOperation = {
      i: 1,
      burgId: 1,
      marketId: 1,
      masonWorkers: 0,
      carpenterWorkers: 0,
      buildingStock: 2,
      hasQuarryAccess: false,
      active: true
    };
    const required = getRequiredDwellings(5, 1000);
    const normalized = normalizeConstructionOperation(legacy, { population: 5 }, 1000);
    expect(normalized.dwellingStock).toBeLessThanOrEqual(required * 1.2);
    expect(normalized.buildingStock).toBeCloseTo(1, 4);
  });

  it("preserves existing dwellingStock and re-syncs buildingStock", () => {
    const required = getRequiredDwellings(5, 1000);
    const op: ConstructionOperation = {
      i: 1,
      burgId: 1,
      marketId: 1,
      masonWorkers: 0,
      carpenterWorkers: 0,
      buildingStock: 0.1,
      dwellingStock: required * 0.8,
      hasQuarryAccess: false,
      active: true
    };
    const normalized = normalizeConstructionOperation(op, { population: 5 }, 1000);
    expect(normalized.dwellingStock).toBeCloseTo(required * 0.8, 4);
    expect(normalized.buildingStock).toBeCloseTo(0.8, 4);
  });
});

describe("getConstructionRequiredWorkers", () => {
  it("requires more workers the larger the housing backlog", () => {
    const noBacklog = getConstructionRequiredWorkers({ buildingStock: 1, hasQuarryAccess: true }, 400, {
      cultureType: "Generic",
      brickAvailable: true
    });
    const fullBacklog = getConstructionRequiredWorkers({ buildingStock: 0, hasQuarryAccess: true }, 400, {
      cultureType: "Generic",
      brickAvailable: true
    });

    expect(fullBacklog.mason + fullBacklog.carpenter).toBeGreaterThan(noBacklog.mason + noBacklog.carpenter);
  });

  it("matches Phase 2 empty-town worker band within ±20% for mid-size adults", () => {
    const adults = 400;
    const sizeTarget = getTargetBuildingStock(adults);
    const phase2EmptyTotal = 1 + sizeTarget * adults * 0.05;
    const housingEmpty = getConstructionRequiredWorkers({ buildingStock: 0, hasQuarryAccess: true }, adults, {
      cultureType: "Generic",
      brickAvailable: true
    });
    const total = housingEmpty.mason + housingEmpty.carpenter;
    expect(total).toBeGreaterThanOrEqual(phase2EmptyTotal * 0.8);
    expect(total).toBeLessThanOrEqual(phase2EmptyTotal * 1.2);
    expect(total).toBeCloseTo(phase2EmptyTotal, 1);
  });

  it("puts all required workers into carpentry without quarry and without brick", () => {
    const required = getConstructionRequiredWorkers({ buildingStock: 0, hasQuarryAccess: false }, 400, {
      brickAvailable: false
    });
    expect(required.mason).toBe(0);
    expect(required.carpenter).toBeGreaterThan(0);
  });

  it("assigns masons without quarry when brick is available for River culture", () => {
    const required = getConstructionRequiredWorkers({ buildingStock: 0, hasQuarryAccess: false }, 400, {
      cultureType: "River",
      brickAvailable: true
    });
    expect(required.mason).toBeGreaterThan(0);
  });

  it("scales empty small vs mid vs large towns by sizeTarget product", () => {
    const ctx = { brickAvailable: false as const };
    const small = getConstructionRequiredWorkers({ buildingStock: 0, hasQuarryAccess: false }, 40, ctx);
    const mid = getConstructionRequiredWorkers({ buildingStock: 0, hasQuarryAccess: false }, 400, ctx);
    const large = getConstructionRequiredWorkers({ buildingStock: 0, hasQuarryAccess: false }, 4000, ctx);
    expect(mid.carpenter).toBeGreaterThan(small.carpenter);
    expect(large.carpenter).toBeGreaterThan(mid.carpenter);
  });
});

describe("getConstructionRequiredPeople (docs/plan/craft-demand-calibration.md §2.2, Key Decision 11)", () => {
  it("is BASE_PEOPLE at zero backlog, independent of getConstructionRequiredWorkers' points BASE", () => {
    const people = getConstructionRequiredPeople({ buildingStock: 1, hasQuarryAccess: true }, 5, 1000, {
      cultureType: "Generic",
      brickAvailable: true
    });
    expect(people.mason + people.carpenter).toBeCloseTo(CONSTRUCTION_EMPLOYMENT_BASE_PEOPLE, 1);
  });

  it("matches the 9-point empty-town fixture (~5 adults, backlog≈0 → ~8 people)", () => {
    const people = getConstructionRequiredPeople({ buildingStock: 1, hasQuarryAccess: true }, 5, 1000, {
      cultureType: "Generic",
      brickAvailable: true
    });
    const total = people.mason + people.carpenter;
    expect(total).toBeGreaterThanOrEqual(7.5);
    expect(total).toBeLessThanOrEqual(8.5);
  });

  // The size target counts adults by the head: 50,000 adults are past it, so a full backlog asks
  // 5% of them (docs/plan/child-labour-history.md §6.4; the points reading gave 302).
  it("asks 5% of a 50-point capital's adults at full backlog (~2,508 people)", () => {
    const people = getConstructionRequiredPeople({ buildingStock: 0, hasQuarryAccess: true }, 50, 1000, {
      cultureType: "Generic",
      brickAvailable: true
    });
    const total = people.mason + people.carpenter;
    expect(total).toBeCloseTo(2508, -1);
  });

  it("scales the variable term inversely with populationRate while BASE stays fixed", () => {
    const atDefaultRate = getConstructionRequiredPeople({ buildingStock: 0, hasQuarryAccess: true }, 50, 1000, {
      cultureType: "Generic",
      brickAvailable: true
    });
    const atHalfRate = getConstructionRequiredPeople({ buildingStock: 0, hasQuarryAccess: true }, 50, 500, {
      cultureType: "Generic",
      brickAvailable: true
    });
    const totalDefault = atDefaultRate.mason + atDefaultRate.carpenter;
    const totalHalf = atHalfRate.mason + atHalfRate.carpenter;
    expect(totalHalf).toBeLessThan(totalDefault);
    expect(totalHalf).toBeGreaterThanOrEqual(CONSTRUCTION_EMPLOYMENT_BASE_PEOPLE);
  });
});

describe("estimateDwellingsUnderConstruction", () => {
  it("is 0 when the housing gap is closed", () => {
    expect(
      estimateDwellingsUnderConstruction({
        dwellingStock: 100,
        requiredDwellings: 100,
        masonWorkers: 10,
        carpenterWorkers: 10,
        requiredMason: 5,
        requiredCarpenter: 5
      })
    ).toBe(0);
  });

  it("is 25% of the gap when fully staffed", () => {
    expect(
      estimateDwellingsUnderConstruction({
        dwellingStock: 0,
        requiredDwellings: 100,
        masonWorkers: 10,
        carpenterWorkers: 10,
        requiredMason: 5,
        requiredCarpenter: 5
      })
    ).toBeCloseTo(100 * BASE_ANNUAL_STOCK_GROWTH, 5);
  });

  it("scales down with labor shortfall", () => {
    const half = estimateDwellingsUnderConstruction({
      dwellingStock: 0,
      requiredDwellings: 100,
      masonWorkers: 2.5,
      carpenterWorkers: 2.5,
      requiredMason: 5,
      requiredCarpenter: 5
    });
    expect(half).toBeCloseTo(100 * BASE_ANNUAL_STOCK_GROWTH * 0.5, 5);
  });
});

describe("getConstructionProductivityMultiplier", () => {
  it("is neutral (1) when there is no operation yet", () => {
    expect(getConstructionProductivityMultiplier(undefined)).toBe(1);
  });

  it("ranges from 0.5 at buildingStock=0 to 1 at buildingStock=1", () => {
    expect(getConstructionProductivityMultiplier({ buildingStock: 0 })).toBeCloseTo(0.5, 5);
    expect(getConstructionProductivityMultiplier({ buildingStock: 1 })).toBeCloseTo(1, 5);
  });
});

describe("getConstructionCapacityMultiplier", () => {
  it("is neutral (1) when there is no operation yet", () => {
    expect(getConstructionCapacityMultiplier(undefined)).toBe(1);
  });

  it("ranges from 0.5 at buildingStock=0 to 1.3 at buildingStock=1", () => {
    expect(getConstructionCapacityMultiplier({ buildingStock: 0 })).toBeCloseTo(0.5, 5);
    expect(getConstructionCapacityMultiplier({ buildingStock: 1 })).toBeCloseTo(MAX_CONSTRUCTION_CAPACITY_SHARE, 5);
  });
});

describe("ConstructionOperationsModule", () => {
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => {
    clearEconomyContext();
    setTestSettings({ culturesSet: "world" });
  });

  it("creates one operation per market Burg, housed at the start and a shanty town only in part", () => {
    setUpWorld();

    ConstructionOperations.generate();

    const operations = getConstructionOperations();
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({
      burgId: 1,
      marketId: 1,
      buildingStock: 1,
      dwellingStock: getRequiredDwellings(5, 1000),
      hasQuarryAccess: false
    });

    setUpWorld();
    worldContext.pack.burgs[1].shanty = 1;
    ConstructionOperations.generate();
    expect(getConstructionOperations()[0].buildingStock).toBeCloseTo(SHANTY_START_HOUSED_SHARE, 6);
  });

  it("houses a loaded world-birth save that stored no dwellings, and keeps built ones", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const [op] = getConstructionOperations();
    emptyTown(op);
    seedStartHousing();
    expect(op.buildingStock).toBeCloseTo(1, 6);
    op.dwellingStock *= 0.4;
    seedStartHousing();
    expect(op.dwellingStock).toBeCloseTo(getRequiredDwellings(5, 1000) * 0.4, 4);
  });

  it("skips forts even when they have a market (K8)", () => {
    setUpWorld();
    worldContext.pack.burgs[1].group = "fort";

    ConstructionOperations.generate();

    expect(getConstructionOperations()).toHaveLength(0);
  });

  it("preserves dwellingStock across generate()", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const required = getRequiredDwellings(5, 1000);
    const [op] = getConstructionOperations();
    op.dwellingStock = required * 0.4;
    op.buildingStock = 0.4;

    ConstructionOperations.generate();

    const [next] = getConstructionOperations();
    expect(next.dwellingStock).toBeCloseTo(required * 0.4, 4);
    expect(next.buildingStock).toBeCloseTo(0.4, 4);
  });

  it("seeds archive-shaped ops missing dwellingStock on produceMonth", () => {
    setUpWorld();
    const required = getRequiredDwellings(5, 1000);
    setConstructionOperations([
      {
        i: 1,
        burgId: 1,
        marketId: 1,
        masonWorkers: 0,
        carpenterWorkers: 100,
        buildingStock: 0.25,
        hasQuarryAccess: false,
        active: true
      } as unknown as ConstructionOperation
    ]);

    ConstructionOperations.produceMonth();

    const [op] = getConstructionOperations();
    expect(op.dwellingStock).toBeGreaterThan(0.25 * required * 0.99);
    expect(op.buildingStock).toBeCloseTo(op.dwellingStock / required, 4);
    expect(op.buildingStock).toBeLessThanOrEqual(1);
  });

  it("reflects quarry access from QuarryOperations at generation time", () => {
    setUpWorld();
    setQuarryOperations([
      {
        i: 1,
        burgId: 1,
        marketId: 1,
        quarryWorkers: 5,
        stoneRatio: 0.5,
        marbleRatio: 0,
        annualOutputTons: {},
        active: true
      }
    ]);

    ConstructionOperations.generate();

    expect(getConstructionOperations()[0].hasQuarryAccess).toBe(true);
  });

  it("gives every town of a quarry's market stone, and refreshes the access a save stored", () => {
    setUpWorld({ includeBrick: true });
    const quarry = {
      i: 1,
      burgId: 2,
      marketId: 1,
      quarryWorkers: 5,
      stoneRatio: 0.5,
      marbleRatio: 0,
      annualOutputTons: {},
      active: true
    };
    setQuarryOperations([quarry]);
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    expect(operation.hasQuarryAccess).toBe(true);

    operation.hasQuarryAccess = false;
    creditHouseholdWealth(1, 1e6, "test");
    ConstructionOperations.produceMonth();
    expect(operation.hasQuarryAccess).toBe(true);
    expect(getMarkets()[0].goods[1].stock).toBeLessThan(100000);

    setQuarryOperations([{ ...quarry, marketId: 2 }]);
    ConstructionOperations.produceMonth();
    expect(operation.hasQuarryAccess).toBe(false);
  });

  it("sets the brickmakers' floor to the brick its towns lay", () => {
    setUpWorld({ includeBrick: true });
    ConstructionOperations.generate();
    clearTownBrickFloor();
    creditHouseholdWealth(1, 1e6, "test");
    const need = getAnnualMasonryNeedByMarket().get(1)!;
    expect(need.stoneTonnes).toBe(0);
    expect(need.brickWains).toBeGreaterThan(0);

    const floor = getCalibratedMonthlyLots({
      goodName: "Brick",
      laborPeopleBurg: 5000,
      port: false,
      market: { i: 1 }
    });
    expect(floor).toBeCloseTo(need.brickWains / 12, 6);
    ConstructionOperations.produceMonth();
    expect(100000 - getMarkets()[0].goods[4].stock).toBeCloseTo(floor, 3);
  });

  it("grows dwellingStock and write-through buildingStock when fully staffed with carpenters", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    emptyTown(operation);
    operation.carpenterWorkers = 100;
    const required = getRequiredDwellings(5, 1000);
    // The town's households buy the timber (docs/plan/market-stock-draw-payments.md §3.1).
    creditHouseholdWealth(1, 1e9, "test");

    ConstructionOperations.produceMonth();

    const [after] = getConstructionOperations();
    expect(after.dwellingStock).toBeGreaterThan(0);
    expect(after.buildingStock).toBeCloseTo(0.25 / 12, 3);
    expect(after.buildingStock).toBeCloseTo(after.dwellingStock / required, 4);
    expect(getMarkets()[0].goods[2].stock).toBeLessThan(100000);
  });

  it("pays the builders from the town treasury into its households, and builds only what it paid for", () => {
    const grow = (treasury: number) => {
      setUpWorld();
      ConstructionOperations.generate();
      const [operation] = getConstructionOperations();
      emptyTown(operation);
      operation.carpenterWorkers = 100;
      const burg = worldContext.pack.burgs[1];
      burg.treasury = treasury;
      creditHouseholdWealth(1, 1e6, "test");
      const households = getHouseholdWealth(1);
      ConstructionOperations.produceMonth();
      return {
        stock: getConstructionOperations()[0].dwellingStock,
        wages: treasury - (burg.treasury ?? 0),
        households: getHouseholdWealth(1) - households
      };
    };

    const paid = grow(1e9);
    expect(paid.wages).toBeGreaterThan(0);
    // The wages reach the households; the timber they buy goes out again.
    expect(paid.households).toBeGreaterThan(-paid.wages);

    const half = grow(paid.wages / 2);
    expect(half.wages).toBeCloseTo(paid.wages / 2, 2);
    expect(half.stock).toBeCloseTo(paid.stock / 2, 3);

    expect(grow(0).stock).toBe(0);
  });

  it("pays a hungry town's builders for less, and builds less", () => {
    const build = (bodyReserve?: number) => {
      setUpWorld();
      ConstructionOperations.generate();
      const [operation] = getConstructionOperations();
      emptyTown(operation);
      operation.carpenterWorkers = 100;
      const burg = worldContext.pack.burgs[1];
      burg.treasury = 1e9;
      burg.bodyReserve = bodyReserve;
      creditHouseholdWealth(1, 1e6, "test");
      ConstructionOperations.produceMonth();
      return { stock: getConstructionOperations()[0].dwellingStock, wages: 1e9 - (burg.treasury ?? 0) };
    };
    const fed = build();
    const starved = build(0);
    expect(starved.wages).toBeCloseTo(fed.wages * 0.7, 2);
    expect(starved.stock).toBeCloseTo(fed.stock * 0.7, 3);
  });

  it("does not use sizeTarget in Δdwellings (full housing gap growth, K14)", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    emptyTown(operation);
    worldContext.pack.burgs[1].demographics = {
      capacity: 1000,
      effectiveCapacity: 1000,
      maleAdults: 20,
      femaleAdults: 20,
      children: 0,
      elders: 0
    };
    operation.carpenterWorkers = 100;
    operation.masonWorkers = 0;

    ConstructionOperations.produceMonth();

    const sat = getConstructionOperations()[0].buildingStock;
    expect(sat).toBeGreaterThan(0.01);
    expect(sat).toBeCloseTo(0.25 / 12, 3);
  });

  it("prefers Roman Concrete over Stone for the stone portion of mason need", () => {
    setUpWorld({ includeConcrete: true, includeBrick: true, cultureType: "Highland" });
    setQuarryOperations([
      {
        i: 1,
        burgId: 1,
        marketId: 1,
        quarryWorkers: 5,
        stoneRatio: 0.5,
        marbleRatio: 0,
        annualOutputTons: {},
        active: true
      }
    ]);
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    operation.masonWorkers = 100;
    operation.carpenterWorkers = 100;
    operation.hasQuarryAccess = true;

    creditHouseholdWealth(1, 1e6, "test");
    ConstructionOperations.produceMonth();

    // Concrete covers stone portion; brick is a separate channel.
    expect(getMarkets()[0].goods[3].stock).toBeLessThan(100000);
    expect(getMarkets()[0].goods[1].stock).toBe(100000);
  });

  it("consumes Brick (not Stone) for River culture without quarry", () => {
    setUpWorld({ includeBrick: true, cultureType: "River" });
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    operation.masonWorkers = 100;
    operation.carpenterWorkers = 100;
    operation.hasQuarryAccess = false;

    ConstructionOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(100000); // Stone untouched
    expect(getMarkets()[0].goods[4].stock).toBeLessThan(100000); // Brick consumed
    expect(getConstructionOperations()[0].buildingStock).toBeGreaterThan(0);
  });

  it("holds up masonry without timber for its scaffolding and roofs", () => {
    const grow = (woodStock: number) => {
      setUpWorld({ includeBrick: true, cultureType: "River" });
      getMarkets()[0].goods[2].stock = woodStock;
      ConstructionOperations.generate();
      const [operation] = getConstructionOperations();
      emptyTown(operation);
      operation.masonWorkers = 100;
      operation.carpenterWorkers = 100;
      operation.hasQuarryAccess = false;
      ConstructionOperations.produceMonth();
      return { stock: getConstructionOperations()[0].dwellingStock, wood: getMarkets()[0].goods[2].stock };
    };

    const withWood = grow(100000);
    const withoutWood = grow(0);

    expect(withWood.wood).toBeLessThan(100000);
    expect(withoutWood.stock).toBe(0);
    expect(withWood.stock).toBeGreaterThan(0);
  });

  it("does not consume Stone for a Generic Burg with no quarry and no brick good", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    operation.carpenterWorkers = 100;
    operation.masonWorkers = 100;

    ConstructionOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(100000);
  });

  it("caps effectiveCapacity toward base capacity as buildingStock is low", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    operation.buildingStock = 0;
    operation.dwellingStock = 0;

    ConstructionOperations.constrainEffectiveCapacity();

    const burg = worldContext.pack.burgs[1];
    expect(burg.demographics.effectiveCapacity).toBeCloseTo(500, 5);
  });

  it("keeps import-boosted effectiveCapacity when housing is full, up to 1.3× capacity", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    operation.buildingStock = 1;
    operation.dwellingStock = getRequiredDwellings(5, 1000);
    const burg = worldContext.pack.burgs[1];
    burg.demographics.effectiveCapacity = 1200;

    ConstructionOperations.constrainEffectiveCapacity();

    expect(burg.demographics.effectiveCapacity).toBeCloseTo(1200, 5);

    burg.demographics.effectiveCapacity = 2000;
    ConstructionOperations.constrainEffectiveCapacity();
    expect(burg.demographics.effectiveCapacity).toBeCloseTo(1000 * MAX_CONSTRUCTION_CAPACITY_SHARE, 5);
  });

  it("floors effectiveCapacity at half of food-derived capacity", () => {
    setUpWorld();
    ConstructionOperations.generate();
    const [operation] = getConstructionOperations();
    operation.buildingStock = 1;
    worldContext.pack.burgs[1].demographics.effectiveCapacity = 100;

    ConstructionOperations.constrainEffectiveCapacity();

    expect(worldContext.pack.burgs[1].demographics.effectiveCapacity).toBeCloseTo(500, 5);
  });

  it("produces no operations once cleared", () => {
    setUpWorld();
    ConstructionOperations.generate();

    ConstructionOperations.clear();

    expect(getConstructionOperations()).toHaveLength(0);
  });
});

describe("Brick good catalogue (K6)", () => {
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => clearEconomyContext());

  it("is defined in GOODS_DATA with Clay+Wood recipe and construction demand", async () => {
    const { GOODS_DATA } = await import("./goods-generator");
    const { BRICK_WOOD_PER_LOT } = await import("./woodRecipeContracts");
    const brick = GOODS_DATA.find(good => good.name === "Brick");
    expect(brick).toBeDefined();
    expect(brick?.tags).toContain("construction");
    expect(brick?.demandCoverage).toEqual({ construction: 1 });
    // Dry clay loses 5% on firing; the wood supplies the kiln's heat.
    expect(brick?.recipes).toEqual([{ Clay: 1 / 0.95, Wood: BRICK_WOOD_PER_LOT }]);
    expect(brick?.warEconomyType).toBe("strategic");
  });
});
