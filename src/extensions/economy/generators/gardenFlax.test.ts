import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import {
  clearEconomyContext,
  initEconomyContext,
  setGoods,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { getGardenFlaxToSell, getMonthlyGardenFlaxLots, sellGardenFlax } from "./gardenFlax";
import { getDefaultGoods } from "./goods/goodsCatalogRows";
import type { Market } from "./marketTypes";

const flax = getDefaultGoods("europe1300").find(good => good.name === "Flax")!;

describe("garden flax sold to the towns", () => {
  let market: Market;
  let monthly: number;

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.options = { historicalPeriod: "highMedieval" } as typeof worldContext.options;
    worldContext.populationRate = 1000;
    worldContext.pack = {
      cells: { i: [0], h: [30], pop: [100] },
      burgs: [{}, { i: 1, cell: 0, market: 1, population: 9, state: 1 }]
    } as unknown as typeof worldContext.pack;
    setMarketCellColumn(new Uint16Array([1]));
    setGoods(structuredClone(getDefaultGoods("europe1300")) as never);
    market = { i: 1, centerBurgId: 1, goods: {}, gardenFlaxStock: 0 } as unknown as Market;
    setMarkets([market]);
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    monthly = getMonthlyGardenFlaxLots(market);
  });
  afterEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  const needs = (lots: number) => {
    market.ruralTextileProduction = { gardenFlaxNeedLots: lots } as Market["ruralTextileProduction"];
  };
  const sold = () => {
    let total = 0;
    sellGardenFlax((_market, good, units) => {
      expect(good.name).toBe("Flax");
      total += units;
    });
    return total;
  };

  it("keeps the families' own need and offers only what the crop gives over it", () => {
    expect(monthly).toBeGreaterThan(0);
    market.gardenFlaxStock = monthly * 6;
    expect(getGardenFlaxToSell(market)).toBe(0);
    needs(monthly);
    expect(getGardenFlaxToSell(market)).toBe(0);
    needs(monthly * 0.75);
    expect(getGardenFlaxToSell(market)).toBeCloseTo(monthly * 0.25, 6);
    needs(monthly * 0.25);
    expect(getGardenFlaxToSell(market)).toBeCloseTo(monthly * (0.75 + 3), 6);
  });

  it("sells no more than the towns' linen target takes, and leaves the rest with the families", () => {
    needs(0);
    market.gardenFlaxStock = 10_000;
    const first = sold();
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(10_000);
    expect(market.gardenFlaxStock).toBeCloseTo(10_000 - first, 6);
    market.goods[flax.i] = { stock: first, price: 0.3 } as Market["goods"][number];
    expect(sold()).toBe(0);
  });
});
