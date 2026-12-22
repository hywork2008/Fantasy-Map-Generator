import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getMarkets,
  initEconomyContext,
  setGoods,
  setMarketCellColumn,
  setMarkets,
  setMigratableAdults
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { getMarketSettings } from "@/simulation/marketSettings";
import { CLAY_DIGGING_DAYS_PER_WAIN, supplyRuralClay } from "./clayPits";
import { Goods } from "./goods-generator";

const CLAY = 1;

/** Cell 0 is a river bank, cell 1 dry inland; market 1 holds cell 0 and market 2 cell 1. */
function dig(options: { stock?: number; spare?: number } = {}): Map<number, number> {
  setMarkets(
    [1, 2].map(i => ({
      i,
      centerBurgId: i,
      color: "#111",
      goods: { [CLAY]: { stock: options.stock ?? 0, price: 0.01 } },
      rawGoodDemand: { [CLAY]: 100 }
    }))
  );
  setMigratableAdults(Float32Array.from([options.spare ?? 10, 10]));
  const dug = new Map<number, number>();
  supplyRuralClay(
    (_cellId, marketId) => marketId,
    (marketId, _burgId, _goodId, units) => dug.set(marketId, (dug.get(marketId) ?? 0) + units)
  );
  return dug;
}

describe("clay dug to order (docs/plan/bulk-building-materials-1300.md §9, Decision 11A)", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.populationRate = 1000;
    worldContext.pack = {
      burgs: [],
      cells: { i: Uint32Array.from([0, 1]), h: [30, 30], t: [3, 3], r: [1, 0], pop: [20, 20], biomeCode: [0, 0] }
    } as unknown as PackedGraph;
    setMarketCellColumn(Uint16Array.from([1, 2]));
    setGoods([
      {
        i: CLAY,
        name: "Clay",
        tags: ["mineral"],
        value: 0.01,
        unit: "wain",
        icon: "",
        color: "",
        distribution: "random(1) && (shore(1) || river())"
      }
    ]);
    Goods.sync();
  });
  afterEach(() => clearEconomyContext());

  it("digs what the stock lacks, only where the ground has clay", () => {
    const keep = 100 * getMarketSettings().ruralGoodsStockMonths;
    const dug = dig({ stock: 30 });
    expect(dug.get(1)).toBeCloseTo(keep - 30, 6);
    expect(dug.has(2)).toBe(false);
    expect(getMarkets()[0].clayPits?.personDays).toBeCloseTo((keep - 30) * CLAY_DIGGING_DAYS_PER_WAIN, 3);
    expect(dig({ stock: keep }).size).toBe(0);
  });

  it("is held to the farms' spare hands", () => {
    expect(dig({ spare: 0 }).size).toBe(0);
    const few = dig({ spare: 0.001 }).get(1) ?? 0;
    expect(few).toBeGreaterThan(0);
    expect(few).toBeCloseTo(getMarkets()[0].clayPits?.capacityLots ?? 0, 3);
  });
});
