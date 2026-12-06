import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { BELLOWS_LEATHER_WEIGHTS, FULLING_WOOL_GOODS, getByproductAuxNeeds } from "./byproductAuxUses";
import { GOODS_DATA } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";

let mockGoods: Good[] = [];

vi.mock("@/extensions/economy/economyContext", () => ({
  getGoods: () => mockGoods
}));

function makeGood(i: number, name: string): Good {
  return { i, name, value: 1 } as unknown as Good;
}

describe("getByproductAuxNeeds", () => {
  beforeEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    mockGoods = [makeGood(1, "Soap"), makeGood(2, "Leather")];
  });

  it("references only goods that exist in GOODS_DATA", () => {
    const catalogNames = new Set(GOODS_DATA.map(good => good.name));
    for (const name of FULLING_WOOL_GOODS) expect(catalogNames.has(name)).toBe(true);
    for (const name of Object.keys(BELLOWS_LEATHER_WEIGHTS)) expect(catalogNames.has(name)).toBe(true);
    expect(catalogNames.has("Soap")).toBe(true);
    expect(catalogNames.has("Leather")).toBe(true);
  });

  it("returns Soap for woolen cloth and blankets fulling", () => {
    for (const name of FULLING_WOOL_GOODS) {
      const needs = getByproductAuxNeeds(name, 10);
      expect(needs).toHaveLength(1);
      expect(needs[0].good.name).toBe("Soap");
      expect(needs[0].units).toBeCloseTo(10 * 0.02, 6);
    }
  });

  it("returns Leather for forge and smelter bellows including Steel", () => {
    for (const [name, weight] of Object.entries(BELLOWS_LEATHER_WEIGHTS)) {
      const needs = getByproductAuxNeeds(name, 20);
      expect(needs).toHaveLength(1);
      expect(needs[0].good.name).toBe("Leather");
      expect(needs[0].units).toBeCloseTo(20 * 0.05 * weight, 6);
    }
  });

  it("respects zero settings, unrelated goods, disabled auxiliary goods, and non-positive lots", () => {
    expect(getByproductAuxNeeds("Beer", 10)).toEqual([]);
    expect(getByproductAuxNeeds("Wool Cloth", 0)).toEqual([]);
    setMarketSettings({ fullingSoapBarrelsPerLot: 0, bellowsLeatherPerLot: 0 });
    expect(getByproductAuxNeeds("Wool Cloth", 10)).toEqual([]);
    expect(getByproductAuxNeeds("Tools", 10)).toEqual([]);
    expect(getByproductAuxNeeds("Steel", 10)).toEqual([]);
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    mockGoods = [];
    expect(getByproductAuxNeeds("Wool Cloth", 10)).toEqual([]);
    expect(getByproductAuxNeeds("Tools", 10)).toEqual([]);
  });
});
