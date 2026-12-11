import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext, setGoods } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { getDefaultGoodTradeProfile } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { getTradeCargo } from "./merchantOrganizations";
import { isMetalGood } from "./metalGoods";
import { getGoodValueDensity } from "./tradeOpportunityEstimator";

const good = (i: number, name: string, tags: string[], recipes?: Record<number, number>[], value = 1): Good =>
  ({ i, name, tags, recipes, value, unit: "lot", icon: "", color: "" }) as unknown as Good;

describe("metal goods as cargo (iron-supply.md §25)", () => {
  const goods = [
    good(1, "Iron Ingot", ["ingot", "metal"], undefined, 8),
    good(2, "Charcoal", ["fuel"]),
    good(3, "Copper Ingot", ["ingot", "metal"]),
    good(4, "Tin Ingot", ["ingot", "metal"]),
    good(5, "Nails", ["construction"], [{ 1: 0.1, 2: 0.2 }], 3),
    good(6, "Bronze", [], [{ 3: 0.9, 4: 0.1 }]),
    good(7, "Cauldrons", ["utilities"], [{ 1: 1, 2: 1 }, { 6: 1 }]),
    good(8, "Leather", []),
    good(9, "Arms", ["military"], [{ 1: 0.5, 2: 1, 8: 0.5 }]),
    good(10, "Iron Ore", ["ore"])
  ];

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {} as unknown as PackedGraph;
    setGoods(goods);
  });

  afterEach(() => {
    clearEconomyContext();
  });

  it("counts ore, ingots and wares made of metal alone besides the forge's fuel", () => {
    const metal = goods.filter(candidate => isMetalGood(candidate)).map(candidate => candidate.name);
    expect(metal).toEqual(["Iron Ingot", "Copper Ingot", "Tin Ingot", "Nails", "Bronze", "Cauldrons", "Iron Ore"]);
  });

  it("gives Nails the metal cargo flag and leaves Arms without it", () => {
    expect(getTradeCargo(goods[4]).metal).toBe(true);
    expect(getTradeCargo(goods[8]).metal).toBe(false);
  });

  it("prices a metal ware's reach by its value a kilo against the Iron Ingot's (§25.6 option S1)", () => {
    // A keg of nails is 100 kg at 3, a wagon of ingots 1 t at 8: 3.75 times the value a kilo.
    expect(getGoodValueDensity(goods[4])).toBeCloseTo(getGoodValueDensity(goods[0]) * 3.75, 6);
    const arms = goods[8];
    const trade = getDefaultGoodTradeProfile(arms);
    expect(getGoodValueDensity(arms)).toBeCloseTo(arms.value / Math.max(1, trade.weight + trade.bulk), 6);
  });
});
