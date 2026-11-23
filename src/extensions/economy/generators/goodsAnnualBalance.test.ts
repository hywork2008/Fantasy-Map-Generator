import { afterEach, describe, expect, it } from "vitest";
import { simulationContext } from "../../../context/simulationContext";
import { worldContext } from "../../hostCore";
import type { ExtensionAPI, PackedGraph } from "../../hostTypes";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "../economyContext";
import { getGoodsAnnualBalance, recordAnnualDemand, recordAnnualUnsold } from "./goodsAnnualBalance";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import type { Market } from "./marketTypes";

describe("goods annual balance", () => {
  afterEach(() => {
    clearEconomyContext();
    simulationContext.extensions = {};
  });

  it("sums the complete months of each good by group, for the world and for a state", () => {
    simulationContext.extensions = {};
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{}, { i: 1, state: 1, market: 1 }, { i: 2, state: 2, market: 2 }],
      states: []
    } as unknown as PackedGraph;
    setGoods([{ i: 1, name: "Wool", tags: [], unit: "lot", value: 40, icon: "", color: "" } as unknown as Good]);
    const market = (i: number) => ({ i, centerBurgId: i, goods: { 1: { stock: 0, price: 20 } } }) as unknown as Market;
    const [a, b] = [market(1), market(2)];
    setMarkets([a, b]);
    const month = (m: number) => {
      simulationContext.currentYear = 1300;
      simulationContext.currentMonth = m;
    };
    month(1);
    recordGoodFlow({ direction: "source", category: "ruralHarvest", goodId: 1, units: 10, marketId: 1 });
    recordGoodFlow({ direction: "sink", category: "recipeInput", goodId: 1, units: 3, marketId: 1 });
    recordGoodFlow({ direction: "sink", category: "exportDeparture", goodId: 1, units: 4, marketId: 1 });
    recordGoodFlow({ direction: "source", category: "importArrival", goodId: 1, units: 4, marketId: 2 });
    recordGoodFlow({ direction: "sink", category: "householdTextiles", goodId: 1, units: 1, burgId: 2, marketId: 2 });
    recordAnnualUnsold(a, 1, 5);
    recordAnnualDemand(a, 1, 2);
    recordAnnualDemand(a, 1, 3);
    // The month now running is left out once a complete month exists.
    month(2);
    recordGoodFlow({ direction: "source", category: "ruralHarvest", goodId: 1, units: 100, marketId: 1 });

    const world = getGoodsAnnualBalance();
    expect(world.months).toEqual([{ year: 1300, month: 1 }]);
    const wool = world.rows.find(row => row.goodName === "Wool")!;
    expect(wool.groups.harvested).toEqual([10, 200]);
    expect(wool.groups.unsold).toEqual([5, 100]);
    expect(wool.supply[0]).toBe(15);
    expect(wool.uses[0]).toBe(4);
    expect(wool.unused[0]).toBe(11);
    expect(wool.demand).toBe(3);
    // No stock moved in the markets, so the unused wool is the unsold and the rest went unrecorded.
    expect(wool.stockChange).toBe(0);
    expect(wool.unrecorded).toBe(11 - 5);

    const exporter = getGoodsAnnualBalance({ scope: 1 }).rows[0];
    expect(exporter.groups.tradeOut[0]).toBe(4);
    expect(exporter.unused[0]).toBe(15 - 3 - 4);
    const importer = getGoodsAnnualBalance({ scope: 2 }).rows[0];
    expect(importer.unused[0]).toBe(0 - 1 + 4);
    expect(importer.demand).toBeNull();
  });
});
