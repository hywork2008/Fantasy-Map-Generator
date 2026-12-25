import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  initEconomyContext,
  setDamSites,
  setGoods,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import type { DamSite } from "./damTypes";
import type { Good } from "./goods-generator";
import type { FoodLedger, Market } from "./marketTypes";
import { drawTradeableGrain, marketTownFlourSacksPerMonth, millCountsForBurg, settleMilling } from "./millCapacity";
import {
  burgForDamSite,
  getHorseMillHorsesAtCell,
  prevailingWindDeg,
  replanTownMills,
  resetTownMillStocks,
  windmillsAllowed
} from "./townMills";

/** The water's width FMG draws each river at, by river id (`riverWidthProfile`). */
const riverWidths = vi.hoisted(() => new Map<number, number>());
vi.mock("@/services/riverWidth", async importOriginal => ({
  ...(await importOriginal<typeof import("@/services/riverWidth")>()),
  riverWidthProfile: (river: { i: number }) =>
    riverWidths.has(river.i) ? [{ x: 0, y: 0, w: riverWidths.get(river.i)! }] : null
}));

function ledger(overrides: Partial<FoodLedger> = {}): FoodLedger {
  return {
    foodProduced: 0,
    ruralNeed: 0,
    urbanNeed: 0,
    exportable: 0,
    importNeed: 0,
    targetStock: 0,
    satisfiedImport: 0,
    importCapacityBonus: 0,
    foodStockAge0: 0,
    foodStockAge1: 0,
    foodStockAge2: 0,
    foodStockAge0UnitCost: 0,
    foodStockAge1UnitCost: 0,
    foodStockAge2UnitCost: 0,
    storageOverflow: 0,
    ruralFoodStressQuarters: 0,
    urbanFoodStressQuarters: 0,
    ruralSevereDeficitQuarters: 0,
    urbanSevereDeficitQuarters: 0,
    ...overrides
  };
}

const GOODS = [
  { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1, unit: "wain" },
  { i: 2, name: "Flour", tags: ["food"], value: 0.16, unit: "sack", recipes: [{ 1: 0.134 }] }
] as Good[];

function dam(cell: number, x = 0, y = 0): DamSite {
  return {
    i: cell + 1,
    cell,
    x,
    y,
    riverId: 1,
    dischargePotential: 1,
    headPotential: 1,
    qualityScore: 1,
    downstreamCells: []
  };
}

describe("drawTradeableGrain", () => {
  it("leaves the reserve and spends overflow before the oldest bucket", () => {
    const book = ledger({ foodStockAge0: 10, foodStockAge2: 4, exportable: 6, storageOverflow: 2 });
    expect(drawTradeableGrain(book, 100)).toBe(8);
    expect(book.storageOverflow).toBe(0);
    expect(book.foodStockAge2).toBe(0);
    expect(book.foodStockAge0).toBe(8);
    expect(book.exportable).toBe(0);
  });

  it("draws only the tradeable share of a named crop", () => {
    const book = ledger({
      foodStockAge0: 10,
      exportable: 4,
      stapleCropInventories: {
        3: { age0: 10, age1: 0, age2: 0, age0UnitCost: 1, age1UnitCost: 0, age2UnitCost: 0, overflow: 0 }
      }
    });
    expect(drawTradeableGrain(book, 100)).toBe(4);
    expect(book.stapleCropInventories?.[3].age0).toBe(6);
    expect(book.foodStockAge0).toBe(6);
    expect(book.exportable).toBe(0);
  });

  it("grinds each crop by its bread share and leaves the pulses (grain-milling-methods.md §4.1)", () => {
    const lot = (units: number) => ({
      age0: units,
      age1: 0,
      age2: 0,
      age0UnitCost: 1,
      age1UnitCost: 0,
      age2UnitCost: 0,
      overflow: 0
    });
    const book = ledger({
      foodStockAge0: 20,
      exportable: 20,
      stapleCropInventories: { 1: lot(10), 2: lot(10) }
    });
    // Crop 1 is wheat (bread share 1), crop 2 peas (0).
    expect(drawTradeableGrain(book, 100, goodId => (goodId === 1 ? 1 : 0))).toBe(10);
    expect(book.stapleCropInventories?.[1].age0).toBe(0);
    expect(book.stapleCropInventories?.[2].age0).toBe(10);
  });
});

describe("mill counts", () => {
  const pack = worldContext.pack;
  const options = worldContext.options;
  const coordinates = worldContext.mapCoordinates;
  const graphHeight = worldContext.graphHeight;

  beforeEach(() => {
    initEconomyContext({ worldContext, simulationContext: { currentYear: 1350 } } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{}, { i: 1, cell: 0, market: 1, x: 0, y: 10 }],
      cells: { r: [1], fl: [40], h: [30] }
    } as unknown as PackedGraph;
    worldContext.options = { ...options, historicalPeriod: "highMedieval", winds: undefined };
    setDamSites([]);
  });

  afterEach(() => {
    worldContext.pack = pack;
    worldContext.options = options;
    worldContext.mapCoordinates = coordinates;
    worldContext.graphHeight = graphHeight;
    clearEconomyContext();
  });

  it("counts one watermill on a formed river and does not add another for a dam on that cell", () => {
    // However few its people, a river town keeps one watermill; with nobody there to eat bread, none.
    expect(millCountsForBurg(1)).toEqual({ wind: 0, water: 0 });
    worldContext.pack.burgs[1].population = 0.1;
    resetTownMillStocks();
    expect(millCountsForBurg(1)).toEqual({ wind: 0, water: 1 });
    setDamSites([dam(0)]);
    expect(millCountsForBurg(1)).toEqual({ wind: 0, water: 1 });
  });

  it("puts as many pairs as the town's bread takes, up to what its rivers turn (grain-milling-methods.md §10.2)", () => {
    setGoods(GOODS);
    // 2,000 townspeople take about 5.2 pairs of stones of bread a year, the pairs counted at millPlanSacksPerMonth
    // and their home querns left out (§14): six pairs where the river allows.
    worldContext.pack.burgs[1].population = 2000;
    const sites = [dam(0), { ...dam(0), i: 2 }];
    // A brook 0.5 m wide turns no wheel, the town's own formed river included; 2 m turns one; 20 m turns all six.
    for (const [width, water] of [
      [0.5, 0],
      [2, 1],
      [20, 6]
    ]) {
      riverWidths.set(1, width);
      worldContext.pack.rivers = [{ i: 1 }] as never;
      for (const damSites of [sites, []]) {
        setDamSites(damSites);
        resetTownMillStocks();
        expect(millCountsForBurg(1).water).toBe(water);
      }
    }
    riverWidths.clear();
  });

  it("rebuilds a town's mills on the yearly plan only beyond the tolerance (grain-milling-methods.md §20)", () => {
    setGoods(GOODS);
    worldContext.pack.burgs[1].population = 2000;
    riverWidths.set(1, 20);
    worldContext.pack.rivers = [{ i: 1 }] as never;
    setDamSites([dam(0)]);
    resetTownMillStocks();
    expect(millCountsForBurg(1).water).toBe(6);
    // A fifth more bread asks seven pairs: within 0.2 of six, the six stand.
    worldContext.pack.burgs[1].population = 2400;
    replanTownMills(0.2);
    expect(millCountsForBurg(1).water).toBe(6);
    replanTownMills(0);
    expect(millCountsForBurg(1).water).toBe(7);
    // Half the bread strays beyond the tolerance: the mills follow it down.
    worldContext.pack.burgs[1].population = 1100;
    replanTownMills(0.2);
    expect(millCountsForBurg(1).water).toBe(3);
    riverWidths.clear();
  });

  it("gives a dam to the nearest burg of its market", () => {
    const burgs = [
      { i: 1, cell: 0, market: 1, x: 0, y: 0 },
      { i: 2, cell: 4, market: 1, x: 100, y: 0 }
    ];
    const owner = burgForDamSite(dam(9, 80, 0), burgs as never, () => 1);
    expect(owner?.i).toBe(2);
  });

  it("builds windmills for the bread its river cannot grind, and horse mills where there is no wind", () => {
    setGoods([...GOODS, { i: 3, name: "Horses", tags: ["liveAnimal"], value: 1 } as Good]);
    worldContext.pack.cells = { r: [0], fl: [0], h: [30], pop: [1] } as never;
    worldContext.pack.burgs[1].population = 2000;
    worldContext.mapCoordinates = { latN: 90, latT: 180 };
    worldContext.graphHeight = 100;
    worldContext.options = { ...worldContext.options, winds: [0, 0, 90, 0, 0, 0], historicalPeriod: "highMedieval" };
    worldContext.pack.burgs[1].y = 50;
    expect(prevailingWindDeg(50)).toBe(90);
    // No wind climate to read: a windmill grinds in full, so six of them.
    expect(millCountsForBurg(1)).toEqual({ wind: 6, water: 0 });

    expect(windmillsAllowed("earlyMedieval")).toBe(false);
    worldContext.options = { ...worldContext.options, historicalPeriod: "earlyMedieval" };
    resetTownMillStocks();
    expect(millCountsForBurg(1)).toEqual({ wind: 0, water: 0, horse: 5 });
    // Each horse mill keeps two horses at the town's cell, counted into its herd target (decision 6).
    expect(getHorseMillHorsesAtCell(0)).toBe(10);
    // No farm people at the town's cell keep herds, so no teams for horse mills there.
    worldContext.pack.cells = { r: [0], fl: [0], h: [30], pop: [0] } as never;
    resetTownMillStocks();
    expect(millCountsForBurg(1)).toEqual({ wind: 0, water: 0 });
    worldContext.pack.cells = { r: [0], fl: [0], h: [30], pop: [1] } as never;

    // Too small a town to build either: its bread is ground on querns.
    worldContext.pack.burgs[1].population = 200;
    resetTownMillStocks();
    expect(millCountsForBurg(1)).toEqual({ wind: 0, water: 0 });
  });
});

describe("settleMilling", () => {
  const pack = worldContext.pack;
  const options = worldContext.options;

  beforeEach(() => {
    initEconomyContext({ worldContext, simulationContext: { currentYear: 1350 } } as unknown as ExtensionAPI);
    worldContext.options = { ...options, historicalPeriod: "highMedieval" };
    worldContext.pack = {
      // 50 townspeople: under one pair of stones' bread, so one watermill.
      burgs: [{}, { i: 1, cell: 0, market: 1, x: 0, y: 0, population: 50 }],
      cells: { r: [1], fl: [40], h: [30] }
    } as unknown as PackedGraph;
    setGoods([
      { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1, unit: "wain" },
      { i: 2, name: "Flour", tags: ["food"], value: 1.5, unit: "sack", recipes: [{ 1: 1 }] }
    ] as Good[]);
    setDamSites([]);
    // A year of the town's bread ahead, so the stock cap does not bind unless a test lowers it.
    setMarketSettings({ millSacksPerMonth: 2, flourStockDemandMonths: 6 });
  });

  afterEach(() => {
    worldContext.pack = pack;
    worldContext.options = options;
    setMarketSettings({
      millSacksPerMonth: DEFAULT_MARKET_SETTINGS.millSacksPerMonth,
      flourStockDemandMonths: DEFAULT_MARKET_SETTINGS.flourStockDemandMonths
    });
    clearEconomyContext();
  });

  it("mills millSacksPerMonth sacks per watermill and leaves the rest of the surplus", () => {
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#000",
      goods: {},
      foodLedger: ledger({ foodStockAge0: 8, exportable: 8 })
    } as Market;
    setMarkets([market]);
    expect(settleMilling()).toBe(2);
    expect(market.goods[2].stock).toBe(2);
    expect(market.foodLedger?.foodStockAge0).toBe(6);
    expect(market.foodLedger?.exportable).toBe(6);
    expect(market.goods[1].stock).toBe(6);
    // The grind is recorded for the millers' employment: two sacks of a pair's two (grain-milling-methods.md §4.6).
    expect(market.foodLedger?.monthlyMilling).toMatchObject({ sacks: 2, millsAtWork: 1, millers: 1.15 });
    expect(market.foodLedger?.monthlyMilling?.sacksByBurg[1]).toBe(2);
  });

  it("mills nothing where there is no wind and no river", () => {
    worldContext.pack = {
      burgs: [{}, { i: 1, cell: 0, market: 1, x: 0, y: 0 }],
      cells: { r: [0], fl: [0], h: [30] }
    } as unknown as PackedGraph;
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#000",
      goods: {},
      foodLedger: ledger({ foodStockAge0: 8, exportable: 8 })
    } as Market;
    setMarkets([market]);
    expect(settleMilling()).toBe(0);
    expect(market.goods[2]).toBeUndefined();
    expect(market.foodLedger?.foodStockAge0).toBe(8);
  });

  it("stops at flourStockDemandMonths of the towns' bread (grain-milling-methods.md §11)", () => {
    setMarketSettings({ flourStockDemandMonths: 1 });
    const demand = marketTownFlourSacksPerMonth(1);
    expect(demand).toBeGreaterThan(0.5);
    expect(demand).toBeLessThan(2);
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#000",
      goods: { 2: { stock: 0.5, price: 1.5 } },
      foodLedger: ledger({ foodStockAge0: 8, exportable: 8 })
    } as Market;
    setMarkets([market]);
    // The mill could grind 2 sacks; the town eats less than that a month, and 0.5 sack is already held.
    expect(settleMilling()).toBeCloseTo(demand - 0.5, 1);
    // Once at the cap, further milling stops.
    expect(settleMilling()).toBe(0);
  });
});
