import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "../../../simulation/marketSettings";
import { worldContext } from "../../hostCore";
import type { ExtensionAPI, PackedGraph } from "../../hostTypes";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "../economyContext";
import type { Good } from "./goods-generator";
import type { Market } from "./marketTypes";
import { settleWoolExport } from "./woolExport";

describe("wool export", () => {
  afterEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  it("sells a port's wool beyond its keep off the map for money, and none from an inland market", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{}, { i: 1, market: 1, port: 1 }, { i: 2, market: 2 }],
      cells: { i: [] },
      states: []
    } as unknown as PackedGraph;
    const wool = { i: 1, name: "Wool", tags: [], unit: "lot", value: 40, icon: "", color: "" } as unknown as Good;
    setGoods([wool]);
    const market = (i: number) =>
      ({
        i,
        goods: { 1: { stock: 20, price: 30 } },
        rawGoodDemand: { 1: 3 },
        marketTreasury: { balance: 0 }
      }) as unknown as Market;
    const port = market(1);
    const inland = market(2);
    setMarkets([port, inland]);
    setMarketSettings({ woolExport: "staple", woolExportDomesticMonths: 0 });
    const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    const paid = settleWoolExport();
    expect(port.goods[1].stock).toBeCloseTo(keep, 4);
    expect(paid).toBeCloseTo((20 - keep) * 40, 2);
    expect(port.marketTreasury!.balance).toBeCloseTo(paid, 2);
    expect(inland.goods[1].stock).toBe(20);
    setMarketSettings({ woolExport: "off" });
    port.goods[1].stock = 20;
    expect(settleWoolExport()).toBe(0);
  });

  it("holds back the inland markets' shortfall for their months of use at the ports, by port stock", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{}, { i: 1, market: 1, port: 1 }, { i: 2, market: 2, port: 1 }, { i: 3, market: 3 }],
      cells: { i: [] },
      states: []
    } as unknown as PackedGraph;
    setGoods([{ i: 1, name: "Wool", tags: [], unit: "lot", value: 40, icon: "", color: "" } as unknown as Good]);
    const market = (i: number, stock: number, demand: number) =>
      ({
        i,
        goods: { 1: { stock, price: 40 } },
        rawGoodDemand: { 1: demand },
        marketTreasury: { balance: 0 }
      }) as unknown as Market;
    const portA = market(1, 60, 1);
    const portB = market(2, 20, 1);
    const inland = market(3, 4, 2);
    setMarkets([portA, portB, inland]);
    setMarketSettings({ woolExport: "staple", woolExportDomesticMonths: 12 });
    // Inland lacks 12 × 2 − 4 = 20 lots, held 3:1 by the ports' stock (15 and 5) above their own keep.
    const own = DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    settleWoolExport();
    expect(portA.goods[1].stock).toBeCloseTo(own + 15, 4);
    expect(portB.goods[1].stock).toBeCloseTo(own + 5, 4);
    expect(inland.goods[1].stock).toBe(4);
  });
});
