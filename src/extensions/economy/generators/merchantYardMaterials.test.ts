import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEconomyContext, initEconomyContext, setGoods } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { MerchantYardMaterials } from "./merchantYardMaterials";

vi.mock("./forestStock", () => ({ getFellableWood: (cellId: number) => (cellId === 7 ? 10 : 0) }));

const yard = (burgId: number, marketId: number, wood: number, timberCellId?: number) => ({
  burgId,
  stateId: 0,
  marketId,
  workPoints: 7.5,
  materials: { Wood: wood, Sails: 1.5, Ropes: 1.5, Tar: 0.75 },
  timberCellId
});

describe("MerchantYardMaterials (merchant-yard-material-supply.md §4)", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      markets: [{ i: 2, goods: { 3: { stock: 1, price: 2 }, 4: { stock: 2, price: 1 } } }]
    } as unknown as PackedGraph;
    setGoods([
      { i: 1, name: "Wood", value: 2, tags: [] },
      { i: 2, name: "Sails", value: 5, tags: [] },
      { i: 3, name: "Ropes", value: 6, tags: [] },
      { i: 4, name: "Tar", value: 5, tags: [] }
    ] as never);
  });

  afterEach(() => {
    MerchantYardMaterials.clear();
    clearEconomyContext();
  });

  it("keeps the yards' total demand per market, Wood less what their shared woodland can fell", () => {
    // Two yards fell the same cell (10 fellable): the first takes 8, the second the 2 left.
    MerchantYardMaterials.update([yard(1, 2, 8, 7), yard(5, 2, 8, 7)]);

    expect(Object.fromEntries(MerchantYardMaterials.getDemandByGood(2))).toEqual({ 1: 6, 2: 3, 3: 3, 4: 1.5 });
  });

  it("takes the market's stock off only in the shortfall", () => {
    MerchantYardMaterials.update([yard(1, 2, 0)]);

    // Ropes 1.5 - 1 in stock; Tar 0.75 is covered by the 2 in stock.
    expect(Object.fromEntries(MerchantYardMaterials.getShortfallByGood(2))).toEqual({ 2: 1.5, 3: 0.5 });
  });

  it("replaces last month's demand", () => {
    MerchantYardMaterials.update([yard(1, 2, 0)]);
    MerchantYardMaterials.update([]);

    expect(MerchantYardMaterials.getDemandByGood(2).size).toBe(0);
  });
});
