import { beforeEach, describe, expect, it, vi } from "vitest";
import { STAPLE_CROP_PROFILES } from "@/data/stapleCrops";
import { getGrainRation } from "@/generators/grainRation";
import { setMarketSettings } from "@/simulation/marketSettings";
import { getRuralNeedLots, getTownNeedLots } from "./foodConstants";
import {
  DEFAULT_QUARTERLY_WEIGHTS,
  FoodProduction,
  getGlobalQuarterlyFoodWeights,
  getStartHarvestBridge,
  RURAL_HOUSEHOLD_SURPLUS_ANNUAL_LOSS
} from "./foodProduction";
import type { Good } from "./goodsGeneratorTypes";
import { emptyFoodLedger } from "./stapleFood";

/** A country person's and a town person's grain a year, in lots. */
const RURAL_NEED = getRuralNeedLots(getGrainRation());
const TOWN_NEED = getTownNeedLots(getGrainRation());

// Mock economy context
vi.mock("@/extensions/economy/economyContext", () => ({
  getWorldContext: vi.fn(),
  getEconomicMonth: () => 1,
  getSimulationMonth: () => 1,
  getMarkets: vi.fn(),
  getMarketCellColumn: vi.fn(),
  getGoods: vi.fn(() => []),
  getIrrigatedArea: vi.fn(() => new Float32Array()),
  getIrrigationDeliveredWater: vi.fn(() => new Float32Array()),
  getCultivableArea: vi.fn(() => new Float32Array()),
  getCultivatedArea: vi.fn(() => new Float32Array()),
  getFarmLaborRequired: vi.fn(() => new Float32Array()),
  getFoodPotential: vi.fn(() => new Float32Array()),
  getCropLaborCoverage: vi.fn(() => new Float32Array()),
  getHarvestWeatherFactor: vi.fn(() => new Float32Array()),
  getRuralFoodCapacity: vi.fn(() => new Float32Array()),
  getRuralHouseholdFoodStock: vi.fn(() => new Float32Array()),
  setRuralHouseholdFoodStock: vi.fn()
}));

vi.mock("./cropResidueHarvest", () => ({
  recordCropResidueHarvest: vi.fn()
}));
vi.mock("./foodProcessingLedger", () => ({
  getAleDemandSnapshot: vi.fn(() => ({
    baselineDemand: 0,
    waterSafetyDemand: 0,
    monthlyDemand: 0,
    drinkingWaterRisk: 0
  })),
  getAnnualBrewingGrain: vi.fn(() => 0),
  refreshAleHouseholdDemand: vi.fn()
}));

import {
  getCultivableArea,
  getCultivatedArea,
  getFarmLaborRequired,
  getFoodPotential,
  getGoods,
  getHarvestWeatherFactor,
  getIrrigatedArea,
  getIrrigationDeliveredWater,
  getMarketCellColumn,
  getMarkets,
  getRuralHouseholdFoodStock,
  getWorldContext,
  setRuralHouseholdFoodStock
} from "@/extensions/economy/economyContext";
import { getAnnualBrewingGrain } from "./foodProcessingLedger";

describe("FoodProduction", () => {
  let mockWorldContext: any;
  let ruralHouseholdFoodStock: Float32Array;

  beforeEach(() => {
    // These cases measure the larders and the market's buying; the tithe in kind takes its tenth first.
    setMarketSettings({ harvestTithe: "off" });
    vi.resetAllMocks();
    vi.mocked(getIrrigatedArea).mockReturnValue(new Float32Array());
    vi.mocked(getIrrigationDeliveredWater).mockReturnValue(new Float32Array());
    ruralHouseholdFoodStock = new Float32Array();
    vi.mocked(getRuralHouseholdFoodStock).mockImplementation(() => ruralHouseholdFoodStock);
    vi.mocked(setRuralHouseholdFoodStock).mockImplementation(value => {
      ruralHouseholdFoodStock = value;
    });

    mockWorldContext = {
      populationRate: 1000,
      urbanization: 1,
      pack: {
        options: {
          populationRate: 1000,
          urbanization: 1
        },
        markets: [
          { i: 1, goods: {} },
          { i: 2, goods: {} }
        ],
        cells: {
          i: [1, 2, 3],
          market: [0, 1, 1, 2],
          h: [0, 25, 25, 25],
          pop: [0, 10, 5, 2],
          capacity: [0, 20, 10, 2]
        },
        burgs: [
          { i: 1, market: 1, population: 5, removed: false, treasury: 0 },
          { i: 2, market: 2, population: 15, removed: false, treasury: 0 }
        ]
      }
    };

    (getWorldContext as any).mockReturnValue(mockWorldContext);
    (getMarkets as any).mockReturnValue(mockWorldContext.pack.markets);
    (getMarketCellColumn as any).mockReturnValue(mockWorldContext.pack.cells.market);
  });

  it("should calculate quarterly ledger correctly", () => {
    FoodProduction.generateQuarterlyLedger(0);

    const market1 = mockWorldContext.pack.markets[0];
    const market2 = mockWorldContext.pack.markets[1];

    expect(market1.foodLedger).toBeDefined();
    expect(market2.foodLedger).toBeDefined();

    // Market 1:
    // Cells 1, 2
    // Rural population = (10 + 5) * 1000 = 15,000
    // Capacity = (20 + 10) * 1000 = 30,000
    // Saturation = 15,000 / 30,000 = 0.5
    // Cultivation = 0.25 + 0.75 * 0.5 = 0.625
    // Annual Food Produced = 30,000 * RURAL_NEED * 0.625, a quarter of it in quarter 0

    // Rural Need = 15,000 * RURAL_NEED a year, a quarter of it this quarter.
    // Urban Population = 5 * 1000 = 5,000, needing 5,000 * TOWN_NEED a year.
    // Rural households retain their own annual provisions, so Market stock is
    // sized for urban demand only: 12-month cap plus this quarter's need,
    // 3-month export reserve = the urban quarter (no intake history yet), and a 6-month import target.

    // The ledger starts empty and buys the quarter's harvest up to the cap, leaving all but the
    // export reserve exportable and nothing heaped as overflow.
    const urbanQuarter = (5000 * TOWN_NEED) / 4;
    const bought = Math.min((30000 * RURAL_NEED * 0.625) / 4, 5000 * TOWN_NEED + urbanQuarter);
    expect(market1.foodLedger.ruralNeed).toBeCloseTo((15000 * RURAL_NEED) / 4, 1);
    expect(market1.foodLedger.urbanNeed).toBeCloseTo(urbanQuarter, 1);
    expect(market1.foodLedger.exportable).toBeCloseTo(bought - urbanQuarter, 0);
    expect(market1.foodLedger.importNeed).toBe(0);

    // The quarter's purchase lands entirely in the newest bucket; older buckets stay empty.
    expect(market1.foodLedger.foodStockAge0).toBeCloseTo(bought, 0);
    expect(market1.foodLedger.foodStockAge1).toBe(0);
    expect(market1.foodLedger.foodStockAge2).toBe(0);
    expect(market1.foodLedger.storageOverflow).toBe(0);

    // With no starting merchant capital, the farmgate cost accrues entirely as rural debt.
    expect(market1.marketTreasury).toBeDefined();
    expect(market1.marketTreasury.balance).toBe(0);
    expect(market1.marketTreasury.claims?.ruralGrain).toBeGreaterThan(0);
  });

  it("keeps the eaters' reserve from the brewers, so their grain calls for no imports", () => {
    vi.mocked(getAnnualBrewingGrain).mockReturnValue(500 * 12);

    FoodProduction.generateQuarterlyLedger(0);

    // The brewers' six months (3,000) would take all that is exportable; the urban quarter stays the eaters'.
    const urbanQuarter = (5000 * TOWN_NEED) / 4;
    const ledger = mockWorldContext.pack.markets[0].foodLedger;
    expect(ledger.exportable).toBeCloseTo((30000 * RURAL_NEED * 0.625) / 4 - urbanQuarter, 0);
    expect(ledger.brewingReserve).toBeCloseTo(ledger.exportable, 2);
    expect(ledger.importNeed).toBe(0);
  });

  it("wants from other markets only what it eats until its own farmers next sell", () => {
    const target = (laterOffers: number, ruralFromMarket = 0) => {
      const market = mockWorldContext.pack.markets[0];
      FoodProduction.generateQuarterlyLedger(0);
      // January to March are written by the quarter itself.
      market.foodLedger.offeredIntakeByMonth = new Array(12).fill(laterOffers);
      market.foodLedger.monthlyConsumption = { urbanNeed: 0, ruralFromMarket };
      FoodProduction.generateQuarterlyLedger(0);
      return market.foodLedger.targetStock;
    };
    const month = (5000 * TOWN_NEED) / 12;
    expect(target(100_000)).toBeCloseTo(month, 0);
    expect(target(100_000, 3 * month)).toBeCloseTo(3 * month, 0); // Farm families buying before the harvest.
    expect(target(0)).toBeCloseTo(6 * month, 0); // One harvest a year, just in: the most it fills up to.
  });

  it("adds harvest monthly while retaining the legacy three-month ageing bands", () => {
    FoodProduction.generateMonthlyLedger(1);
    const january = mockWorldContext.pack.markets[0].foodLedger.foodProduced;
    FoodProduction.generateMonthlyLedger(2);
    const february = mockWorldContext.pack.markets[0].foodLedger.foodProduced;

    // This legacy fixture has no crop catalogue, so its compatibility fallback is uniform.
    // The important lifecycle property is that each month enters stock rather than waiting for
    // a shared quarterly harvest.
    expect(january).toBeGreaterThan(0);
    expect(february).toBeCloseTo(january, 5);
    expect(mockWorldContext.pack.markets[0].foodLedger.foodStockAge0).toBeGreaterThan(january);
    expect(mockWorldContext.pack.markets[0].foodLedger.foodStockAge1).toBe(0);
  });

  it("uses active cultivated area when agricultural columns are available", () => {
    mockWorldContext = {
      populationRate: 1000,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0, 1]),
          h: new Uint8Array([25, 25]),
          pop: new Float32Array([10, 0]),
          capacity: new Float32Array([20, 0]),
          maleAdults: new Float32Array([1, 0]),
          femaleAdults: new Float32Array([1, 0])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {} }]
    };
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1, 1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10, 0]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10, 0]));
    vi.mocked(getFarmLaborRequired).mockReturnValue(new Float32Array([4, 0]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([8600, 0]));

    FoodProduction.generateQuarterlyLedger(0);

    // Cultivated area records maintained fields. The labour requirement feeds
    // employment/migration calculations and does not suppress this local crop.
    // The surplus offered to the market; with no town to sell to, the market buys none of it and
    // it stays in the full larder as a second year's store.
    const ledger = mockWorldContext.markets[0].foodLedger;
    expect(ledger.foodProduced).toBe(0);
    expect(ledger.unsoldHarvest).toBeCloseTo(0, 3);
    // The larder starts at a year's food and takes the quarter's 2150 on top.
    expect(ruralHouseholdFoodStock[0]).toBeCloseTo(10000 * RURAL_NEED + 2150, 0);
  });

  it("scales the year's field harvest by the cell's harvest weather factor", () => {
    mockWorldContext = {
      populationRate: 1000,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0, 1]),
          h: new Uint8Array([25, 25]),
          pop: new Float32Array([10, 0]),
          capacity: new Float32Array([20, 0]),
          maleAdults: new Float32Array([1, 0]),
          femaleAdults: new Float32Array([1, 0])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {} }]
    };
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1, 1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10, 0]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10, 0]));
    vi.mocked(getFarmLaborRequired).mockReturnValue(new Float32Array([4, 0]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([8600, 0]));
    vi.mocked(getHarvestWeatherFactor).mockReturnValue(new Float32Array([0.5, 1]));

    FoodProduction.generateQuarterlyLedger(0);

    // Half of the normal quarter's 2150 (docs/plan/harvest-weather-variability.md §4.4).
    expect(ruralHouseholdFoodStock[0]).toBeCloseTo(10000 * RURAL_NEED + 1075, 0);
    // The staple price weighs the same field harvest against normal weather (staple-price-harvest-coverage.md §10).
    const ledger = mockWorldContext.markets[0].foodLedger;
    const sum = (months: number[]) => months.filter(m => m >= 0).reduce((a, b) => a + b, 0);
    expect(sum(ledger.harvestByMonth) / sum(ledger.normalHarvestByMonth)).toBeCloseTo(0.5, 4);
  });

  it("keeps the parish's unsold tithe grain in its barn up to a year of tithe and gives the rest as alms", () => {
    setMarketSettings({ harvestTithe: "on", harvestTithePayment: "kind" });
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0]),
          h: new Uint8Array([25]),
          pop: new Float32Array([10]),
          capacity: new Float32Array([20])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {}, foodLedger: { ...emptyFoodLedger(), parishGrainStore: { 0: 3 } } }]
    };
    ruralHouseholdFoodStock = new Float32Array([0]);
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([4]));

    FoodProduction.generateQuarterlyLedger(0);

    // The quarter's harvest is 1: the parish sets aside 0.1 and the larder takes 0.9 toward its year's target.
    // With no town the market buys nothing; the barn keeps a year of tithe (0.1) of the parish's 3.1,
    // and 3 goes to the short larder.
    const ledger = mockWorldContext.markets[0].foodLedger;
    expect(ledger.parishGrainStore).toEqual({ 0: 0.1 });
    expect(ruralHouseholdFoodStock[0]).toBeCloseTo(3.9, 4);
    expect(ledger.unsoldHarvest).toBeCloseTo(0, 4);
  });

  it("buys this harvest before the parish's barn grain", () => {
    setMarketSettings({ harvestTithe: "on", harvestTithePayment: "kind" });
    const parishTitheByMonth = new Array(12).fill(0);
    parishTitheByMonth[11] = 10;
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0]),
          h: new Uint8Array([25]),
          pop: new Float32Array([10]),
          capacity: new Float32Array([20])
        },
        burgs: []
      },
      markets: [
        { i: 1, goods: {}, foodLedger: { ...emptyFoodLedger(), parishGrainStore: { 0: 2 }, parishTitheByMonth } }
      ]
    };
    ruralHouseholdFoodStock = new Float32Array([4]);
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([20]));
    vi.mocked(getAnnualBrewingGrain).mockReturnValue(0.1 * 12);

    FoodProduction.generateQuarterlyLedger(0);

    // The brewers' 1.5 is all the market may buy, and this harvest's offer (the 4.5 left after the
    // larder tops up to a year, plus the 0.5 tithe) fills it: the barn's 2 stays whole, with the
    // share of the new tithe the market did not take.
    const offered = 5 - (10 * RURAL_NEED - 4);
    const ledger = mockWorldContext.markets[0].foodLedger;
    expect(ledger.foodProduced).toBeCloseTo(1.5, 2);
    expect(ledger.parishGrainStore[0]).toBeCloseTo(2 + 0.5 * (1 - 1.5 / offered), 2);
  });

  it("retains harvest until rural household provisions are full, then wholesales only the surplus", () => {
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0]),
          h: new Uint8Array([25]),
          pop: new Float32Array([10]),
          capacity: new Float32Array([20])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {} }]
    };
    ruralHouseholdFoodStock = new Float32Array([4]);
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([40]));

    FoodProduction.generateQuarterlyLedger(0);

    // Annual household target is 10 people's year. The first quarter harvest is 10: part refills
    // the larder and the rest is offered to the Market. With no town it buys none; the barns keep
    // up to one more year and only what is above two years is lost.
    expect(ruralHouseholdFoodStock[0]).toBeCloseTo(20 * RURAL_NEED, 4);
    const ledger = mockWorldContext.markets[0].foodLedger;
    expect(ledger.foodProduced).toBe(0);
    expect(ledger.unsoldHarvest).toBeCloseTo(14 - 20 * RURAL_NEED, 2);
  });

  it("buys the brewers' grain on top of the eaters' and leaves it outside the export reserve", () => {
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0]),
          h: new Uint8Array([25]),
          pop: new Float32Array([10]),
          capacity: new Float32Array([20])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {} }]
    };
    ruralHouseholdFoodStock = new Float32Array([4]);
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([20]));
    vi.mocked(getAnnualBrewingGrain).mockReturnValue(0.1 * 12);

    FoodProduction.generateQuarterlyLedger(0);

    // Ale takes 0.1 tun a month, one lot of grain a tun: a year's 1.2 plus this quarter's 0.3 of
    // the 4.7 offered. No town eats from it, so all of it may go to the brewers.
    const ledger = mockWorldContext.markets[0].foodLedger;
    expect(ledger.foodProduced).toBeCloseTo(1.5, 2);
    expect(ledger.exportable).toBeCloseTo(1.5, 2);
  });

  it("allocates brewing grain purchase cap to brewing cereals without backfilling legumes", () => {
    const grain = {
      i: 1,
      name: "Grain",
      tags: ["food", "stapleFood"],
      value: 1,
      unit: "wain",
      icon: "grain",
      color: "#fff"
    };
    const barley = {
      i: 2,
      name: "Barley",
      tags: ["food", "crop", "stapleCrop", "cereal"],
      value: 1,
      unit: "wain",
      icon: "grain",
      color: "#fff",
      crop: STAPLE_CROP_PROFILES.Barley
    };
    const peas = {
      i: 3,
      name: "Peas",
      tags: ["food", "crop", "stapleCrop", "legume"],
      value: 1,
      unit: "wain",
      icon: "grain",
      color: "#fff",
      crop: STAPLE_CROP_PROFILES.Peas
    };
    vi.mocked(getGoods).mockReturnValue([grain, barley, peas]);
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      grid: { cells: { temp: new Float32Array([12]), prec: new Float32Array([8]) } },
      biomesData: { tags: [["arable"]] },
      pack: {
        cells: {
          i: new Uint16Array([0]),
          g: new Uint16Array([0]),
          h: new Uint8Array([25]),
          biomeCode: new Uint8Array([0]),
          r: new Uint16Array([0]),
          pop: new Float32Array([10]),
          capacity: new Float32Array([40])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {} }]
    };
    ruralHouseholdFoodStock = new Float32Array([4]);
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([40]));
    // Brewing demand only (no urban eaters): brewing cap should buy Barley, not Peas.
    vi.mocked(getAnnualBrewingGrain).mockReturnValue(0.2 * 12);

    for (let month = 1; month <= 12; month++) FoodProduction.generateMonthlyLedger(month, month - 1);

    const crops = mockWorldContext.markets[0].foodLedger.stapleCropInventories ?? {};
    const barleyTotal =
      (crops[barley.i]?.age0 ?? 0) +
      (crops[barley.i]?.age1 ?? 0) +
      (crops[barley.i]?.age2 ?? 0) +
      (crops[barley.i]?.age3 ?? 0);
    const peasTotal =
      (crops[peas.i]?.age0 ?? 0) + (crops[peas.i]?.age1 ?? 0) + (crops[peas.i]?.age2 ?? 0) + (crops[peas.i]?.age3 ?? 0);
    expect(barleyTotal).toBeGreaterThan(0);
    expect(peasTotal).toBe(0);
  });

  it("sells the lords' land tax grain to the market and leaves the rest of it in the villages", () => {
    const crop = (i: number, name: "Wheat" | "Peas") =>
      ({
        i,
        name,
        tags: ["food", "crop", "stapleCrop"],
        value: 1,
        crop: STAPLE_CROP_PROFILES[name]
      }) as unknown as Good;
    const run = (landTaxHarvestShare: number) => {
      setMarketSettings({ landTaxHarvestShare });
      const market: any = { i: 1, goods: {} };
      vi.mocked(getGoods).mockReturnValue([
        { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as unknown as Good,
        crop(2, "Wheat"),
        crop(3, "Peas")
      ]);
      vi.mocked(getWorldContext).mockReturnValue({
        ...mockWorldContext,
        populationRate: 1,
        grid: { cells: { temp: new Float32Array([12]), prec: new Float32Array([8]) } },
        biomesData: { tags: [["arable"]] },
        pack: {
          cells: { i: [0], g: [0], h: [25], biomeCode: [0], r: [0], pop: [10], capacity: [40] },
          burgs: [{ i: 0 }, { i: 1, market: 1, population: 2 }]
        }
      } as any);
      vi.mocked(getMarkets).mockReturnValue([market]);
      vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
      vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
      vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
      vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([12]));
      ruralHouseholdFoodStock = new Float32Array([0]);
      let bought = 0;
      for (let month = 1; month <= 12; month++) {
        FoodProduction.generateMonthlyLedger(month, month - 1);
        bought += market.foodLedger.foodProduced;
      }
      const { landTaxStore = 0 } = market.foodLedger;
      return {
        bought,
        larder: ruralHouseholdFoodStock[0] + landTaxStore,
        landTaxStore,
        claims: market.marketTreasury.claims
      };
    };
    const untaxed = run(0);
    const taxed = run(0.33);
    setMarketSettings({ landTaxHarvestShare: 0 });
    expect(untaxed.claims.landTaxGrain).toBeUndefined();
    expect(taxed.claims.landTaxGrain).toBeGreaterThan(0);
    // Both are rounded to 0.01 every month: the market may buy nothing but the lords' grain.
    expect(taxed.claims.landTaxGrain).toBeLessThanOrEqual(taxed.claims.ruralGrain + 0.01);
    expect(taxed.landTaxStore).toBeGreaterThan(0);
    // No grain is made or lost by the tax.
    expect(taxed.bought + taxed.larder).toBeCloseTo(untaxed.bought + untaxed.larder, 1);
  });

  it("buys back what the granary sent to other markets or lost over the last year", () => {
    const ledger = emptyFoodLedger();
    // 1.2 left the granary over the last year (sent away or spoiled), 0.6 sent away since the last purchase.
    ledger.outflowByMonth = new Array(12).fill(0.1);
    ledger.exportedSincePurchase = 0.6;
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0]),
          h: new Uint8Array([25]),
          pop: new Float32Array([10]),
          capacity: new Float32Array([20])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {}, foodLedger: ledger }]
    };
    ruralHouseholdFoodStock = new Float32Array([4]);
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([20]));

    FoodProduction.generateQuarterlyLedger(0);

    // No town and no brewers: the year's 1.2 plus this quarter's 0.3 is bought for it alone.
    expect(ledger.foodProduced).toBeCloseTo(1.5, 2);
    expect(ledger.exportedSincePurchase).toBe(0);
    expect(ledger.outflowByMonth!.reduce((sum, units) => sum + units, 0)).toBeCloseTo(0.9 + 0.6, 2);
  });

  it("loses part of the household grain held above the reserve", () => {
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      pack: {
        cells: {
          i: new Uint16Array([0]),
          h: new Uint8Array([25]),
          pop: new Float32Array([10]),
          capacity: new Float32Array([20])
        },
        burgs: []
      },
      markets: [{ i: 1, goods: {} }]
    };
    ruralHouseholdFoodStock = new Float32Array([20 * RURAL_NEED]);
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getCultivableArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getCultivatedArea).mockReturnValue(new Float32Array([10]));
    vi.mocked(getFoodPotential).mockReturnValue(new Float32Array([0]));

    FoodProduction.generateQuarterlyLedger(0);

    expect(ruralHouseholdFoodStock[0]).toBeCloseTo(
      20 * RURAL_NEED - (10 * RURAL_NEED * RURAL_HOUSEHOLD_SURPLUS_ANNUAL_LOSS * 3) / 12,
      4
    );
  });

  it("does not create anonymous Grain when no catalogued crop is viable", () => {
    const grain: Good = {
      i: 1,
      name: "Grain",
      tags: ["food", "stapleFood"],
      value: 1,
      unit: "wain",
      icon: "grain",
      color: "#fff"
    };
    const wheat: Good = {
      i: 2,
      name: "Wheat",
      tags: ["food", "crop", "stapleCrop"],
      value: 1,
      unit: "wain",
      icon: "wheat",
      color: "#fff",
      crop: STAPLE_CROP_PROFILES.Wheat
    };
    vi.mocked(getGoods).mockReturnValue([grain, wheat]);
    mockWorldContext.grid = { cells: { temp: new Float32Array([30, 30, 30, 30]), prec: new Float32Array(4) } };
    mockWorldContext.biomesData = { tags: [[]] };
    mockWorldContext.pack.cells.g = new Uint16Array([0, 1, 2, 3]);
    mockWorldContext.pack.cells.biomeCode = new Uint8Array([0, 0, 0, 0]);
    mockWorldContext.pack.cells.r = new Uint16Array(4);

    FoodProduction.generateQuarterlyLedger(0);

    expect(mockWorldContext.pack.markets[0].foodLedger.foodProduced).toBe(0);
    expect(mockWorldContext.pack.markets[0].foodLedger.stapleCropInventories).toBeUndefined();
  });

  it("keeps the quarterly food allocation uniform at the equator", () => {
    const weights = getGlobalQuarterlyFoodWeights({
      mapCoordinates: { latN: 5, latS: -5 },
      climate: { temperatureEquator: 30, temperatureNorthPole: -20, temperatureSouthPole: -20 }
    });

    expect(weights).toEqual(DEFAULT_QUARTERLY_WEIGHTS);
  });

  it("applies a small, normalized northern harvest peak in strongly seasonal worlds", () => {
    const weights = getGlobalQuarterlyFoodWeights({
      mapCoordinates: { latN: 90, latS: 70 },
      climate: { temperatureEquator: 30, temperatureNorthPole: -20, temperatureSouthPole: -20 }
    });

    expect(weights[2]).toBeGreaterThan(weights[0]);
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 12);
  });

  it("moves the mild harvest peak by half a year for southern maps", () => {
    const weights = getGlobalQuarterlyFoodWeights({
      mapCoordinates: { latN: -70, latS: -90 },
      climate: { temperatureEquator: 30, temperatureNorthPole: -20, temperatureSouthPole: -20 }
    });

    expect(weights[0]).toBeGreaterThan(weights[2]);
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 12);
  });

  it("ages buckets into carried-over Age3 with quarterly spoilage instead of discarding them", () => {
    const market: any = {
      i: 1,
      goods: {},
      foodLedger: {
        foodProduced: 0,
        ruralNeed: 0,
        urbanNeed: 0,
        exportable: 0,
        importNeed: 0,
        targetStock: 0,
        satisfiedImport: 0,
        importCapacityBonus: 0,
        foodStockAge0: 100,
        foodStockAge1: 200,
        foodStockAge2: 300,
        foodStockAge0UnitCost: 1,
        foodStockAge1UnitCost: 1,
        foodStockAge2UnitCost: 1,
        storageOverflow: 0,
        ruralFoodStressQuarters: 0,
        urbanFoodStressQuarters: 0,
        ruralSevereDeficitQuarters: 0,
        urbanSevereDeficitQuarters: 0
      },
      marketTreasury: { balance: 0 }
    };
    mockWorldContext = {
      populationRate: 1000,
      urbanization: 1,
      pack: {
        // One rural cell (id 1; index 0 is an unused placeholder, matching the array-by-cellId
        // convention used elsewhere in this file) with no production capacity of its own, but
        // enough population that annualDemand keeps the storage cap well above the 300 units
        // already in the buckets — this isolates the bucket-shift behavior from the separate
        // cap-trim behavior.
        cells: { i: [1], h: [0, 25], pop: [0, 10], capacity: [0, 0] },
        // Market storage is sized for urban buyers, so add an urban burg
        // large enough that its storage cap does not affect this bucket test.
        burgs: [{ i: 1, market: 1, population: 3000, removed: false }]
      },
      markets: [market]
    };
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarkets).mockReturnValue(mockWorldContext.markets);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([0, 1]));

    FoodProduction.generateQuarterlyLedger(0);

    // No production this quarter (zero capacity). Every bucket first loses its quarterly spoilage
    // (no climate data: multiplier 1.175, so 1.7625%), then old Age2 joins Age3 rather than being
    // discarded, Age1 becomes Age2, Age0 becomes Age1, and the new Age0 is empty.
    expect(market.foodLedger.storageOverflow).toBe(0);
    expect(market.foodLedger.foodStockAge3).toBeCloseTo(294.71, 2);
    expect(market.foodLedger.foodStockAge2).toBeCloseTo(196.48, 2);
    expect(market.foodLedger.foodStockAge1).toBeCloseTo(98.24, 2);
    expect(market.foodLedger.foodStockAge0).toBe(0);
    expect(market.foodLedger.storageSpoiled).toBeCloseTo(10.57, 2);
  });
});

describe("getStartHarvestBridge", () => {
  const august = Array.from({ length: 12 }, (_, month) => (month === 7 ? 1 : 0));

  it("holds the months until the first harvest has reached the granary", () => {
    // August's harvest comes in after August's eating: January to August lean on the old stock.
    expect(getStartHarvestBridge(1200, august, 1)).toBeCloseTo(800);
    expect(getStartHarvestBridge(1200, august, 8)).toBeCloseTo(100);
    expect(getStartHarvestBridge(1200, august, 9)).toBeCloseTo(1200);
  });

  it("needs nothing without a harvest profile", () => {
    expect(getStartHarvestBridge(1200, undefined, 1)).toBe(0);
  });
});
