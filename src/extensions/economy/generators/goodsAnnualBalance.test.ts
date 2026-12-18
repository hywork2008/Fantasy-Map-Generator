import { afterEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { setRuralHouseholdFoodStock } from "@/extensions/economy/context/agriculture";
import { setMarketCellColumn } from "@/extensions/economy/context/cellTables";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import {
  getGoodsAnnualBalance,
  granaryStock,
  recordAnnualCellStoreFlow,
  recordAnnualDemand,
  recordAnnualGranaryDraw,
  recordAnnualGranaryFlow,
  recordAnnualHomeDemand,
  recordAnnualUnsold
} from "./goodsAnnualBalance";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import type { FoodLedger, Market } from "./marketTypes";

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
    recordAnnualHomeDemand(b, 1, 6);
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
    // The families' use from their own keep stands beside the priced demand, never in it.
    expect(wool.homeDemand).toBe(6);
    // No stock moved in the markets, so the unused wool is the unsold and the rest went unrecorded.
    expect(wool.stockChange).toBe(0);
    expect(wool.unrecorded).toBe(11 - 5);

    const exporter = getGoodsAnnualBalance({ scope: 1 }).rows[0];
    expect(exporter.groups.tradeOut[0]).toBe(4);
    expect(exporter.unused[0]).toBe(15 - 3 - 4);
    const importer = getGoodsAnnualBalance({ scope: 2 }).rows[0];
    expect(importer.unused[0]).toBe(0 - 1 + 4);
    expect(importer.demand).toBeNull();
    expect(importer.homeDemand).toBe(6);
    expect(exporter.homeDemand).toBeNull();
  });

  it("counts staple crops from the granary, so their harvest, eating and losses close the balance", () => {
    simulationContext.extensions = {};
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    worldContext.pack = { burgs: [{}, { i: 1, state: 1, market: 1 }], states: [] } as unknown as PackedGraph;
    setGoods([
      { i: 1, name: "Grain", tags: ["stapleFood"], unit: "lot", value: 1, icon: "", color: "" },
      { i: 2, name: "Wheat", tags: ["stapleCrop"], unit: "lot", value: 1, icon: "", color: "" }
    ] as unknown as Good[]);
    const lot = {
      age0: 0,
      age1: 0,
      age2: 0,
      age3: 0,
      age0UnitCost: 0,
      age1UnitCost: 0,
      age2UnitCost: 0,
      age3UnitCost: 0
    };
    const wheat = { ...lot, age1: 50, overflow: 10 };
    const ledger = { stapleCropInventories: { 2: wheat } } as unknown as FoodLedger;
    // The market rows show only the tradeable part; the granary holds 60.
    const market = {
      i: 1,
      centerBurgId: 1,
      foodLedger: ledger,
      goods: { 1: { stock: 5, price: 1 }, 2: { stock: 5, price: 1 } }
    } as unknown as Market;
    setMarkets([market]);
    simulationContext.currentYear = 1300;
    simulationContext.currentMonth = 1;
    recordAnnualGranaryFlow(market, 2, "source", "ruralHarvest", 30);
    wheat.age0 = 30;
    const before = granaryStock(ledger);
    wheat.age1 = 20;
    recordAnnualGranaryDraw(market, before, granaryStock(ledger), "householdFood");
    recordAnnualGranaryFlow(market, 2, "sink", "spoilage", 4);
    wheat.overflow = 6;
    simulationContext.currentMonth = 2;
    recordAnnualDemand(market, 2, 1);

    const rows = getGoodsAnnualBalance().rows;
    const row = rows.find(candidate => candidate.goodName === "Wheat")!;
    expect(row.groups.harvested[0]).toBe(30);
    expect(row.groups.usedAsIs[0]).toBe(30);
    expect(row.groups.lost[0]).toBe(4);
    expect(row.stockChange).toBe(56 - 60);
    expect(row.unrecorded).toBe(0);
    // The staple food row mirrors the crops' tradeable part and is not counted again.
    expect(rows.find(candidate => candidate.goodName === "Grain")?.stockChange ?? 0).toBe(0);
  });

  it("reads the farms' larders and kept wool as stock, so what the families keep, eat and spin closes", () => {
    simulationContext.extensions = {};
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    worldContext.pack = { burgs: [{}, { i: 1, state: 1, market: 1 }], states: [] } as unknown as PackedGraph;
    setGoods([
      { i: 1, name: "Grain", tags: ["stapleFood"], unit: "lot", value: 1, icon: "", color: "" },
      { i: 2, name: "Wool", tags: [], unit: "lot", value: 40, icon: "", color: "" }
    ] as unknown as Good[]);
    const market = {
      i: 1,
      centerBurgId: 1,
      homeWoolStock: 3,
      goods: { 2: { stock: 0, price: 40 } }
    } as unknown as Market;
    setMarkets([market]);
    setMarketCellColumn(new Uint16Array([0, 1, 1]));
    const larders = new Float32Array([0, 10, 20]);
    setRuralHouseholdFoodStock(larders);
    simulationContext.currentYear = 1300;
    simulationContext.currentMonth = 1;
    // A harvest of 8 kept in cell 1, 12 eaten from cell 2 and 2 fed to the stock there; 1 wool kept, 2 spun.
    recordAnnualGranaryFlow(market, 1, "source", "ruralHarvest", 8);
    recordAnnualCellStoreFlow(2, 1, "sink", "householdFood", 12);
    recordAnnualCellStoreFlow(2, 1, "sink", "livestockFeed", 2);
    setRuralHouseholdFoodStock(new Float32Array([0, 18, 6]));
    recordAnnualGranaryFlow(market, 2, "source", "ruralHarvest", 1);
    recordAnnualGranaryFlow(market, 2, "sink", "recipeInput", 2);
    market.homeWoolStock = 2;
    simulationContext.currentMonth = 2;
    recordAnnualDemand(market, 1, 1);

    const rows = getGoodsAnnualBalance().rows;
    const grain = rows.find(row => row.goodName === "Grain")!;
    expect(grain.stockChange).toBe(24 - 30);
    expect(grain.unrecorded).toBe(0);
    const wool = rows.find(row => row.goodName === "Wool")!;
    expect(wool.stockChange).toBe(-1);
    expect(wool.unrecorded).toBe(0);
  });
});
