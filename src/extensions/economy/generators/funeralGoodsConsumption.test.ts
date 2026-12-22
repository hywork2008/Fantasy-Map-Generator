import { beforeEach, describe, expect, it, vi } from "vitest";
import { getGoods, getMarketById, getMarketCellColumn, getWorldContext } from "@/extensions/economy/economyContext";
import { harvestWood } from "./forestStock";
import { consumeFuneralMaterialsFromPending } from "./funeralGoodsConsumption";
import type { Market } from "./marketTypes";
import { payForStockDraw } from "./stockDrawPayment";

vi.mock("@/extensions/economy/economyContext", () => ({
  getGoods: vi.fn(),
  getMarketById: vi.fn(),
  getMarketCellColumn: vi.fn(),
  getWorldContext: vi.fn()
}));
vi.mock("./stockDrawPayment", () => ({ payForStockDraw: vi.fn((_market, _good, units: number) => units) }));
vi.mock("./goodsBalanceLedger", () => ({ recordGoodFlow: vi.fn() }));
vi.mock("./forestStock", () => ({ harvestWood: vi.fn((_cellId: number, units: number) => units) }));

describe("consumeFuneralMaterialsFromPending", () => {
  const market: Market = {
    i: 1,
    centerBurgId: 1,
    color: "#000",
    goods: {
      10: { stock: 5, price: 1 },
      11: { stock: 3, price: 1 },
      12: { stock: 2, price: 1 }
    }
  };

  beforeEach(() => {
    vi.mocked(getGoods).mockReturnValue([
      { i: 10, name: "Wood" },
      { i: 11, name: "Stone" },
      { i: 12, name: "Linen" }
    ] as ReturnType<typeof getGoods>);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([0, 1, 1]));
    vi.mocked(getMarketById).mockImplementation(id => (id === 1 ? market : undefined));
    vi.mocked(getWorldContext).mockReturnValue({
      pack: { cells: { burg: [0, 0, 1] }, burgs: [{ i: 0 }, { i: 1, market: 1 }] }
    } as unknown as ReturnType<typeof getWorldContext>);
    vi.mocked(payForStockDraw).mockClear();
    market.goods[10].stock = 5;
    market.goods[11].stock = 3;
    market.goods[12].stock = 2;
  });

  it("debits wood, stone, and linen from the cell's market", () => {
    const consumed = consumeFuneralMaterialsFromPending({
      1: { wood: 1.5, stone: 0.5, linen: 0.25 }
    });
    expect(consumed).toBeCloseTo(2.25);
    expect(market.goods[10].stock).toBeCloseTo(3.5);
    expect(market.goods[11].stock).toBeCloseTo(2.5);
    expect(market.goods[12].stock).toBeCloseTo(1.75);
  });

  it("consumes aromatic burial supplies from the spice market", () => {
    vi.mocked(getGoods).mockReturnValue([{ i: 13, name: "Spices" }] as ReturnType<typeof getGoods>);
    market.goods[13] = { stock: 3, price: 1 };
    expect(consumeFuneralMaterialsFromPending({ 1: { wood: 0, stone: 0, linen: 0, incense: 2 } })).toBe(2);
    expect(market.goods[13].stock).toBe(1);
  });

  it("does not go negative when stock is short, and fells the rest of the pyre wood locally", () => {
    consumeFuneralMaterialsFromPending({
      1: { wood: 100, stone: 0, linen: 0 }
    });
    expect(market.goods[10].stock).toBe(0);
    expect(harvestWood).toHaveBeenCalledWith(1, 95);
  });

  it("has the cell's households pay: the town's in its own cell, the rural households elsewhere", () => {
    consumeFuneralMaterialsFromPending({ 1: { wood: 0, stone: 1, linen: 0 }, 2: { wood: 0, stone: 1, linen: 0 } });
    const payers = vi.mocked(payForStockDraw).mock.calls.map(call => call[3]);
    expect(payers).toEqual([
      { kind: "rural", market },
      { kind: "burg", burgId: 1 }
    ]);
  });

  it("draws one payer's cells together and shares the short wood out by need (advance-time-perf-20261222.md §5)", () => {
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1, 1, 1]));
    vi.mocked(harvestWood).mockClear();
    consumeFuneralMaterialsFromPending({ 0: { wood: 6, stone: 1, linen: 0 }, 1: { wood: 4, stone: 1, linen: 0 } });
    // The two rural cells pay once for each good.
    const draws = vi.mocked(payForStockDraw).mock.calls.map(call => [call[1].name, call[2]]);
    expect(draws).toEqual([
      ["Wood", 5],
      ["Stone", 2]
    ]);
    // Half the wood came from the market: each cell fells half its own need.
    expect(vi.mocked(harvestWood).mock.calls).toEqual([
      [0, 3],
      [1, 2]
    ]);
  });

  it("draws only what the households pay for, and fells the unpaid pyre wood", () => {
    vi.mocked(payForStockDraw).mockImplementation((_market, _good, units: number) => units / 2);
    consumeFuneralMaterialsFromPending({ 1: { wood: 2, stone: 0, linen: 0 } });
    expect(market.goods[10].stock).toBe(4);
    expect(harvestWood).toHaveBeenCalledWith(1, 1);
    vi.mocked(payForStockDraw).mockImplementation((_market, _good, units: number) => units);
  });
});
