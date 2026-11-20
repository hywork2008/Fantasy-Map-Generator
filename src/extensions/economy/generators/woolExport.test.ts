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
});
