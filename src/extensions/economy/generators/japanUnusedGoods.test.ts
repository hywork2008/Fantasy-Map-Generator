import { afterEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { getBrewersGrains, getLaterDrinkLiters, getMainBrewedDrink } from "./brewedDrinks";
import { getCatalogueRows } from "./goods-generator";
import { isGoodDisabledInRegion, REGION_GOODS } from "./regionGoods";

const { disabled } = REGION_GOODS.japanSengoku;
const unused = new Set(disabled);
const rows = getCatalogueRows("japanSengoku");

describe("goods Japan did not use", () => {
  it("names goods of the catalogue, each once", () => {
    const names = new Set(rows.map(good => good.name));
    expect(disabled.filter(name => !names.has(name))).toEqual([]);
    expect(unused.size).toBe(disabled.length);
  });

  it("leaves every good it still makes a recipe without them", () => {
    const stranded = rows
      .filter(good => !unused.has(good.name) && good.recipes?.length)
      .filter(good => good.recipes!.every(recipe => Object.keys(recipe).some(name => unused.has(name))))
      .map(good => good.name);
    expect(stranded).toEqual([]);
  });

  it("has a good of its own for every part it does not leave to the shared one", () => {
    const names = new Set(rows.map(good => good.name));
    for (const [shared, own] of Object.entries(ECONOMY_REGION_DATA.japanSengoku.goodRoles!)) {
      expect(names.has(own)).toBe(true);
      expect(unused.has(own)).toBe(false);
      expect(unused.has(shared) || shared in REGION_GOODS.japanSengoku.disabledUntil!).toBe(true);
    }
  });

  it("salts and pickles no beef", () => {
    const preserved = rows.find(good => good.name === "Preserved food")!;
    expect(preserved.recipes!.some(recipe => "Cattle" in recipe)).toBe(false);
    expect(preserved.byproducts).toHaveLength(preserved.recipes!.length);
  });
});

describe("sake and beer in Japan", () => {
  const { options } = worldContext;
  afterEach(() => {
    worldContext.options = options;
  });
  const at = (historicalPeriod: HistoricalPeriod) => {
    worldContext.options = { economyRegionProfile: "japanSengoku", historicalPeriod } as typeof worldContext.options;
  };

  it("are two goods, of rice and of barley", () => {
    const grains = (name: string) =>
      new Set(rows.find(good => good.name === name)!.recipes!.flatMap(recipe => Object.keys(recipe)));
    expect(grains("Sake").has("Rice")).toBe(true);
    expect(grains("Sake").has("Barley")).toBe(false);
    expect(grains("Beer").has("Barley")).toBe(true);
    expect(grains("Beer").has("Rice")).toBe(false);
  });

  it("knows sake alone in 1550, and both once beer is brewed there", () => {
    at("ageOfExploration");
    expect(getMainBrewedDrink()).toBe("Sake");
    expect([isGoodDisabledInRegion("Sake"), isGoodDisabledInRegion("Beer")]).toEqual([false, true]);
    expect(getLaterDrinkLiters("Beer")).toBe(0);
    expect([...getBrewersGrains()]).toEqual(["Rice"]);
    at("rocketryEra");
    expect([isGoodDisabledInRegion("Sake"), isGoodDisabledInRegion("Beer")]).toEqual([false, false]);
    expect(getLaterDrinkLiters("Beer")).toBeGreaterThan(0);
    expect([...getBrewersGrains()].sort()).toEqual(["Barley", "Rice"]);
  });
});
