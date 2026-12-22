import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PENCE_PER_SP } from "@/buildings/materials/valuation";
import {
  clearEconomyContext,
  getGoods,
  initEconomyContext,
  setConstructionOperations,
  setGoods
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { setTestSettings } from "@/test-support/settings";
import type { ConstructionOperation } from "./constructionEmploymentTypes";
import { getHousingRecipe } from "./housingRecipes";
import { getBurgSettlementValue, getStateSettlementValue, unitCost } from "./settlementValuation";

function setUpWorld(options: { walls?: number; citadel?: number; state?: number } = {}): void {
  worldContext.populationRate = 1000;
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
        type: "Generic",
        culture: 1,
        state: options.state ?? 1,
        walls: options.walls ?? 0,
        citadel: options.citadel ?? 0
      },
      {
        i: 2,
        cell: 1,
        x: 1,
        y: 1,
        market: 1,
        removed: 0,
        population: 3,
        group: "town",
        type: "Generic",
        culture: 1,
        state: options.state ?? 1,
        walls: 0,
        citadel: 0
      },
      {
        i: 3,
        cell: 2,
        x: 2,
        y: 2,
        market: 1,
        removed: 0,
        population: 2,
        group: "fort",
        type: "Generic",
        culture: 1,
        state: options.state ?? 1
      }
    ],
    cells: {
      i: Uint32Array.from([0, 1, 2]),
      h: [30, 30, 30],
      c: [[1], [0, 2], [1]],
      p: [
        [0, 0],
        [1, 1],
        [2, 2]
      ],
      area: [1, 1, 1],
      biomeCode: [0, 0, 0]
    },
    cultures: [null, { i: 1, name: "Test", type: "Generic" }],
    states: [undefined, { i: 1, name: "A" }, { i: 2, name: "B" }]
  } as unknown as PackedGraph;

  setGoods([
    { i: 1, name: "Wood", tags: ["construction"], value: 1, unit: "pile", icon: "good-wood", color: "#966F33" },
    { i: 2, name: "Stone", tags: ["construction"], value: 0.08, unit: "pallet", icon: "good-stone", color: "#979EA2" },
    { i: 3, name: "Brick", tags: ["construction"], value: 0.07, unit: "wain", icon: "good-clay", color: "#a65d3f" }
  ]);
}

function op(partial: Partial<ConstructionOperation> & Pick<ConstructionOperation, "burgId">): ConstructionOperation {
  return {
    i: partial.i ?? partial.burgId,
    burgId: partial.burgId,
    marketId: partial.marketId ?? 1,
    masonWorkers: partial.masonWorkers ?? 0,
    carpenterWorkers: partial.carpenterWorkers ?? 0,
    buildingStock: partial.buildingStock ?? 0,
    dwellingStock: partial.dwellingStock ?? 0,
    hasQuarryAccess: partial.hasQuarryAccess ?? true,
    active: partial.active ?? true
  };
}

describe("unitCost", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setUpWorld();
  });
  afterEach(() => clearEconomyContext());

  it("costs a standard house within the c.1300 accounts and blends the builds by recipe", () => {
    // docs/plan/town-house-valuation-1300.md §2.1: a cottage 2 pounds, a craftsman's house 10-15.
    const pounds = (sp: number) => (sp * PENCE_PER_SP) / 240;
    const wood = unitCost({ wood: 1, stone: 0, brick: 0 });
    const stone = unitCost({ wood: 0, stone: 1, brick: 0 });
    const brick = unitCost({ wood: 0, stone: 0, brick: 1 });
    expect(pounds(wood)).toBeGreaterThan(2);
    expect(pounds(wood)).toBeLessThan(6.9);
    expect(brick).toBeGreaterThan(wood);
    expect(stone).toBeGreaterThan(brick);
    expect(pounds(stone)).toBeLessThan(15);
    const recipe = getHousingRecipe({
      cultureType: "Generic",
      hasQuarryAccess: true,
      highFantasy: false,
      brickAvailable: true
    });
    expect(unitCost(recipe)).toBeCloseTo(wood * recipe.wood + stone * recipe.stone + brick * recipe.brick, 5);
  });

  it("follows the world's own good values", () => {
    const allWood = { wood: 1, stone: 0, brick: 0 };
    const before = unitCost(allWood);
    setGoods(getGoods().map(good => (good.name === "Wood" ? { ...good, value: good.value * 3 } : good)));
    // 10 m3 is one pile of Wood.
    expect(unitCost(allWood) - before).toBeCloseTo(2, 5);
  });
});

describe("getBurgSettlementValue", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setTestSettings({ culturesSet: "world" });
    setUpWorld();
  });
  afterEach(() => {
    clearEconomyContext();
    setTestSettings({ culturesSet: "world" });
  });

  it("returns null when there is no construction operation", () => {
    setConstructionOperations([]);
    expect(getBurgSettlementValue(1)).toBeNull();
  });

  it("values a fort by its walls, with or without an op", () => {
    const value = getBurgSettlementValue(3)!;
    expect(value.housingValue).toBe(0);
    expect(value.total).toBeGreaterThan(0);
    expect(value.total).toBe(value.infrastructureValue);
    setConstructionOperations([op({ burgId: 3, dwellingStock: 50, buildingStock: 1 })]);
    expect(getBurgSettlementValue(3)).toEqual(value);
    setGoods([]);
    expect(getBurgSettlementValue(3)).toBeNull();
  });

  it("scales housing value with dwellingStock", () => {
    setConstructionOperations([
      op({ burgId: 1, dwellingStock: 10, buildingStock: 0.1, hasQuarryAccess: true }),
      op({ burgId: 2, dwellingStock: 20, buildingStock: 0.2, hasQuarryAccess: true })
    ]);
    const a = getBurgSettlementValue(1);
    const b = getBurgSettlementValue(2);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(b!.housingValue).toBeCloseTo(a!.housingValue * 2, 1);
    expect(a!.infrastructureValue).toBe(0);
    expect(a!.total).toBeCloseTo(a!.housingValue, 2);
  });

  it("adds the walls and the citadel to the houses, whatever their quality", () => {
    const valueWith = (options: { walls?: number; citadel?: number }, population = 5, quality?: number) => {
      setUpWorld(options);
      Object.assign(worldContext.pack.burgs[1], { population, fortificationQuality: quality });
      setConstructionOperations([op({ burgId: 1, dwellingStock: 10, buildingStock: 0.5, hasQuarryAccess: true })]);
      return getBurgSettlementValue(1)!;
    };
    const walls = valueWith({ walls: 1 });
    const citadel = valueWith({ citadel: 1 });
    const both = valueWith({ walls: 1, citadel: 1 });
    expect(walls.infrastructureValue).toBeGreaterThan(0);
    expect(both.total).toBeCloseTo(both.housingValue + both.infrastructureValue, 1);
    expect(both.infrastructureValue).toBeCloseTo(walls.infrastructureValue + citadel.infrastructureValue, 1);
    expect(valueWith({ walls: 1 }, 5, 100).infrastructureValue).toBe(walls.infrastructureValue);
    // Four times the people live behind twice the wall.
    expect(valueWith({ walls: 1 }, 20).infrastructureValue / walls.infrastructureValue).toBeGreaterThan(1.8);
    expect(valueWith({ walls: 1 }, 20).infrastructureValue / walls.infrastructureValue).toBeLessThan(2.1);
    // Under 1,500 people the wall is a bank and a palisade.
    expect(valueWith({ walls: 1 }, 1).infrastructureValue).toBeLessThan(walls.infrastructureValue / 10);
  });

  it("uses current recipe replacement cost (brick share raises unitCost when Brick is valuable)", () => {
    setConstructionOperations([op({ burgId: 1, dwellingStock: 10, hasQuarryAccess: false })]);
    // River without quarry is brick-heavy when Brick exists
    worldContext.pack.burgs[1].type = "River";
    worldContext.pack.cultures[1].type = "River";
    const river = getBurgSettlementValue(1);
    worldContext.pack.burgs[1].type = "Nomadic";
    worldContext.pack.cultures[1].type = "Nomadic";
    const nomadic = getBurgSettlementValue(1);
    expect(river!.unitCost).toBeGreaterThan(nomadic!.unitCost);
  });
});

describe("getStateSettlementValue", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setUpWorld({ state: 1 });
  });
  afterEach(() => clearEconomyContext());

  it("sums active market burgs and forts in the state and ignores other states", () => {
    setConstructionOperations([
      op({ burgId: 1, dwellingStock: 10, hasQuarryAccess: true }),
      op({ burgId: 2, dwellingStock: 5, hasQuarryAccess: true }),
      op({ burgId: 3, dwellingStock: 100, hasQuarryAccess: true }) // fort: its walls, not the op
    ]);
    const v1 = getBurgSettlementValue(1)!.total;
    const v2 = getBurgSettlementValue(2)!.total;
    expect(getStateSettlementValue(1)).toBeCloseTo(v1 + v2 + getBurgSettlementValue(3)!.total, 2);
    expect(getStateSettlementValue(2)).toBe(0);
    expect(getStateSettlementValue(0)).toBe(0);
  });
});
