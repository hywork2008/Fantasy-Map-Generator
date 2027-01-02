import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setMarketCellColumn } from "@/extensions/economy/context/cellTables";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import type { Good } from "./goods-generator";
import { getMonthlyFarmCheeseNeed, keepHomeCheese, settleHomeCheese } from "./homeCheese";
import type { Market } from "./marketTypes";

const simulation = { currentYear: 1300, currentMonth: 7 };

describe("homeCheese", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext, simulationContext: simulation } as unknown as ExtensionAPI);
    worldContext.populationRate = 1000;
    worldContext.pack = {
      burgs: [{ i: 0 }],
      cells: { i: [0], h: [30], pop: [10] }
    } as unknown as PackedGraph;
    setMarketCellColumn(Uint16Array.from([1]));
    setGoods([{ i: 1, name: "Cheese", tags: ["food"], value: 14 }] as Good[]);
  });
  afterEach(() => clearEconomyContext());

  it("lays by the unsold cheese up to the four months without milk, and eats it only then", () => {
    const market = { i: 1, goods: {}, dairyTraditionLitersPerHead: 100 } as unknown as Market;
    setMarkets([market]);
    const need = getMonthlyFarmCheeseNeed(market);
    expect(need).toBeGreaterThan(0);
    expect(keepHomeCheese(market, 1, need, need)).toBe(0);
    expect(keepHomeCheese(market, 1, 10 * need, need)).toBeCloseTo(7 * need, 4);
    expect(market.homeCheeseStock).toBeCloseTo(4 * need, 4);

    settleHomeCheese(market, 1);
    const stored = market.homeCheeseStock!;
    expect(stored).toBeGreaterThan(3.5 * need); // July: only the month's loss.
    simulation.currentMonth = 12;
    settleHomeCheese(market, 1);
    expect(stored - market.homeCheeseStock!).toBeGreaterThanOrEqual(need - 1e-6);
    expect(market.foodProcessingLedger?.Cheese?.localHouseholdConsumptionThisCycle).toBeCloseTo(need, 4);
    simulation.currentMonth = 7;
  });
});
