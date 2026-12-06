import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HISTORICAL_RURAL_GRAIN_NEED_KG, HISTORICAL_RURAL_STAPLE_SHARE } from "@/generators/grainRation";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { WAIN_KG } from "./goodMeasureCatalog";
import { MILL_OPERATORS_PER_PAIR } from "./millCapacity";
import {
  getVillageMillersByCell,
  getVillageMillStock,
  planVillageMills,
  refreshMillPlans,
  replanVillageMills
} from "./villageMills";

const state = vi.hoisted(() => ({
  slice: {} as Record<string, unknown>,
  year: 1350,
  markets: [] as { i: number }[],
  column: [] as number[],
  world: {} as Record<string, unknown>,
  riverWidth: undefined as number | undefined
}));

vi.mock("@/extensions/economy/context/economyApi", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/economy/context/economyApi")>()),
  getEconomySlice: () => state.slice,
  getSimulationYear: () => state.year
}));
vi.mock("@/extensions/economy/economyContext", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/economy/economyContext")>()),
  getGoods: () => [
    { i: 1, name: "Grain", tags: ["food", "stapleFood", "stapleCrop"], value: 1, unit: "wain" },
    { i: 2, name: "Flour", tags: ["food"], value: 0.16, unit: "sack", recipes: [{ 1: 0.134 }] }
  ],
  getMarkets: () => state.markets,
  getMarketById: (id: number) => state.markets.find(market => market.i === id),
  getMarketCellColumn: () => state.column,
  getRuralFoodCapacity: () => undefined,
  getWorldContext: () => state.world
}));
vi.mock("./production-utils", async importOriginal => ({
  ...(await importOriginal<typeof import("./production-utils")>()),
  getCurrentCropMix: () => []
}));
vi.mock("./ruralDiet", async importOriginal => ({
  ...(await importOriginal<typeof import("./ruralDiet")>()),
  getRuralGrainDietShare: () => 1
}));
/** The water's width FMG draws each river at (`riverWidthProfile`); none drawn turns every wheel asked. */
vi.mock("@/services/riverWidth", async importOriginal => ({
  ...(await importOriginal<typeof import("@/services/riverWidth")>()),
  riverWidthProfile: (river: { i: number }) =>
    state.riverWidth === undefined ? null : [{ x: 0, y: 0, w: state.riverWidth, i: river.i }]
}));

/** Village bread grain of one pair of stones a year, at the planning rate. */
const PAIR_KG = DEFAULT_MARKET_SETTINGS.millPlanSacksPerMonth * 12 * 0.134 * WAIN_KG;
const PEOPLE_PER_PAIR = PAIR_KG / (HISTORICAL_RURAL_GRAIN_NEED_KG * HISTORICAL_RURAL_STAPLE_SHARE);

/** Cells: 0 by a formed river, 1 by a brook (cell 2), 2 the brook's empty cell, 3 dry. */
function world(people: [number, number, number, number]) {
  return {
    populationRate: 1,
    options: { historicalPeriod: "earlyMedieval" },
    pack: {
      rivers: [{ i: 1 }, { i: 2 }],
      cells: {
        i: [0, 1, 2, 3],
        pop: people,
        h: [30, 30, 30, 30],
        r: [1, 0, 0, 0],
        fl: [40, 0, 25, 0],
        c: [[], [2], [1], []],
        p: [
          [0, 0],
          [1, 0],
          [2, 0],
          [3, 0]
        ]
      }
    }
  };
}

beforeEach(() => {
  setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, homeQuernShare: 0, handQuernSuppression: "off" });
  state.slice = {};
  state.year = 1350;
  state.markets = [{ i: 1 }];
  state.column = [1, 1, 1, 1];
  state.riverWidth = undefined;
  // earlyMedieval keeps the windmills out, so the plans are water alone.
  state.world = world([2.5 * PEOPLE_PER_PAIR, 0.5 * PEOPLE_PER_PAIR, 0, 0]);
});

afterEach(() => setMarketSettings(DEFAULT_MARKET_SETTINGS));

describe("planVillageMills", () => {
  it("builds watermills for the river and brook bread, up to what the river turns (grain-milling-methods.md §12, §18)", () => {
    // Three pairs of bread by water: the brook turns one wheel, the river the rest.
    expect(planVillageMills(1)).toMatchObject({ water: 3, wind: 0 });
    // A 2 m river turns one wheel (profiles are kept per rivers array, so the world is drawn again).
    state.riverWidth = 2;
    state.world = world([2.5 * PEOPLE_PER_PAIR, 0.5 * PEOPLE_PER_PAIR, 0, 0]);
    expect(planVillageMills(1)).toMatchObject({ water: 2, wind: 0 });
    // Brooks above the formed-river flux turn nothing.
    setMarketSettings({ villageBrookMinFlux: 30 });
    expect(planVillageMills(1)).toMatchObject({ water: 1, wind: 0 });
  });
});

describe("refreshMillPlans", () => {
  it("replans on a settings change and each year only beyond the tolerance (§20)", () => {
    // A save without the record keeps its mills.
    state.slice.villageMills = { 1: { water: 9, wind: 0, windByMonth: [], breadShare: 1 } };
    refreshMillPlans();
    expect(getVillageMillStock(1)?.water).toBe(9);
    setMarketSettings({ millReplanTolerance: 0.4 });
    state.year++;
    refreshMillPlans();
    expect(getVillageMillStock(1)?.water).toBe(3);
    // Four pairs are within 0.4 of three: the three stand until the settings change.
    state.world = world([3 * PEOPLE_PER_PAIR, 0.5 * PEOPLE_PER_PAIR, 0, 0]);
    state.year++;
    refreshMillPlans();
    expect(getVillageMillStock(1)?.water).toBe(3);
    setMarketSettings({ millMinTownPeople: DEFAULT_MARKET_SETTINGS.millMinTownPeople + 1 });
    refreshMillPlans();
    expect(state.slice.villageMills).toBeUndefined();
    expect(getVillageMillStock(1)?.water).toBe(4);
  });

  it("drops a market's mills when its countryside is gone, even if it had none", () => {
    state.slice.villageMills = { 1: { water: 0, wind: 0, windByMonth: [], breadShare: 1 } };
    state.world = world([0, 0, 0, 0]);
    replanVillageMills(0.2);
    expect(getVillageMillStock(1)).toBeNull();
  });
});

describe("getVillageMillersByCell", () => {
  it("follows millSacksPerMonth and a new market's mills (§19)", () => {
    state.column = [1, 1, 1, 2];
    state.world = world([2.5 * PEOPLE_PER_PAIR, 0.5 * PEOPLE_PER_PAIR, 0, 1.5 * PEOPLE_PER_PAIR]);
    const sacks = (pairs: number) =>
      (pairs * PAIR_KG) / 12 / (0.134 * WAIN_KG) / DEFAULT_MARKET_SETTINGS.millSacksPerMonth;
    const first = getVillageMillersByCell();
    expect(first[0] + first[1]).toBeCloseTo(sacks(3) * MILL_OPERATORS_PER_PAIR, 3);
    expect(first[3]).toBe(0);

    // The dry market's countryside has no mills, so its millers stay at zero; a market with a river added later counts.
    state.markets.push({ i: 2 });
    state.world = world([2.5 * PEOPLE_PER_PAIR, 0.5 * PEOPLE_PER_PAIR, 0, 1.5 * PEOPLE_PER_PAIR]);
    (state.world.pack as { cells: { r: number[]; fl: number[] } }).cells.r[3] = 2;
    (state.world.pack as { cells: { r: number[]; fl: number[] } }).cells.fl[3] = 40;
    const second = getVillageMillersByCell();
    expect(second[3]).toBeCloseTo(sacks(1.5) * MILL_OPERATORS_PER_PAIR, 3);

    // A pair grinding half the sacks needs twice the millers for the same bread.
    setMarketSettings({ millSacksPerMonth: DEFAULT_MARKET_SETTINGS.millSacksPerMonth / 2 });
    const third = getVillageMillersByCell();
    expect(third).not.toBe(second);
    expect(third[3]).toBeCloseTo(second[3] * 2, 3);
  });
});
