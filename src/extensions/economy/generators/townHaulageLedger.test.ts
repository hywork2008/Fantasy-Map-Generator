import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { simulationContext, worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import type { GoodFlowCategory, GoodFlowDirection } from "./goodFlowTypes";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import { Goods } from "./goods-generator";
import type { Market } from "./marketTypes";
import { getMeanTownHaulage, recordTownHaulage } from "./townHaulageLedger";

describe("townHaulageLedger", () => {
  beforeEach(() => {
    simulationContext.extensions = {};
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    simulationContext.currentYear = 1300;
    simulationContext.currentMonth = 1;
  });
  afterEach(() => clearEconomyContext());

  const flow = (market: Market, name: string, direction: GoodFlowDirection, category: GoodFlowCategory, units = 1) => {
    const good = Goods.getDefaultGood(name)!;
    recordTownHaulage(market, good, { direction, category, goodId: good.i, units, marketId: market.i });
  };

  it("counts trade, building materials and wine once, and leaves what is counted elsewhere", () => {
    const market = { i: 1 } as Market;
    flow(market, "Wool Cloth", "sink", "exportDeparture", 2);
    flow(market, "Stone", "source", "importArrival", 5); // carried when the builders take it
    flow(market, "Stone", "sink", "construction", 3);
    flow(market, "Wine", "sink", "householdFood", 4);
    flow(market, "Wheat", "source", "importArrival", 9); // carried when the town eats it
    flow(market, "Wood", "source", "importArrival", 9);
    flow(market, "Beer", "sink", "exportDeparture", 9);
    flow(market, "Wheat", "sink", "exportDeparture", 1);
    flow(market, "Wood", "sink", "navyExport", 1);
    flow(market, "Cheese", "sink", "householdFood", 9);
    const haulage = getMeanTownHaulage(market);
    expect(haulage.tradeKg).toBeCloseTo(
      2 * GOOD_MEASURES["Wool Cloth"].kg + GOOD_MEASURES.Wheat.kg + GOOD_MEASURES.Wood.kg,
      1
    );
    expect(haulage.buildingKg).toBeCloseTo(3 * GOOD_MEASURES.Stone.kg, 1);
    expect(haulage.drinkLiters).toBeCloseTo(4 * GOOD_MEASURES.Wine.liters, 1);
  });

  it("averages the complete months, quiet ones included, and forgets those over a year old", () => {
    const market = { i: 1 } as Market;
    flow(market, "Stone", "sink", "construction", 6);
    simulationContext.currentMonth = 4;
    flow(market, "Stone", "sink", "construction", 100); // the running month waits
    expect(getMeanTownHaulage(market).buildingKg).toBeCloseTo((6 * GOOD_MEASURES.Stone.kg) / 3, 1);
    simulationContext.currentYear = 1302;
    flow(market, "Stone", "sink", "construction", 1);
    expect(market.townHaulage).toHaveLength(1);
  });
});
