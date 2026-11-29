import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "../../../simulation/marketSettings";
import { worldContext } from "../../hostCore";
import type { ExtensionAPI, PackedGraph } from "../../hostTypes";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "../economyContext";
import { getWoolBarterPortRoom, settleByproductExport, settleWoolBarter } from "./byproductExport";
import type { Good } from "./goods-generator";
import type { Market } from "./marketTypes";

const RETURN_GOODS = ["Fine Wool Cloth", "Wine", "Salt", "Spices", "Silk"];

function goodsWithReturns(): Good[] {
  const wool = { i: 1, name: "Wool", tags: [], unit: "lot", value: 40, icon: "", color: "" } as unknown as Good;
  const returns = RETURN_GOODS.map(
    (name, index) => ({ i: index + 2, name, tags: [], unit: "lot", value: 10, icon: "", color: "" }) as unknown as Good
  );
  return [wool, ...returns];
}

/** Salt is the one return good the map does not send: its running use and inflow are set here. */
function marketWithSaltNeed(i: number, stock: number, demand: number, saltUse: number): Market {
  return {
    i,
    goods: { 1: { stock, price: 30 }, 4: { stock: 0, price: 10 } },
    rawGoodDemand: { 1: demand },
    marketTreasury: { balance: 0 },
    byproductUse: { 4: { intake: 0, stock: 0, shipped: 0, use: saltUse, inflow: 0 } }
  } as unknown as Market;
}

function setupWorld(ports: number[]): void {
  initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  worldContext.pack = {
    burgs: [{}, ...ports.map(i => ({ i, market: i, port: 1 })), { i: 90, market: 9 }],
    cells: { i: [] },
    states: []
  } as unknown as PackedGraph;
  setGoods(goodsWithReturns());
}

describe("wool barter export", () => {
  afterEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  it("sells a port's wool beyond its keep for return goods, with no coin coming in", () => {
    setupWorld([1]);
    const port = marketWithSaltNeed(1, 20, 3, 100);
    setMarkets([port]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 0 });
    const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    const value = settleWoolBarter();
    expect(port.goods[1].stock).toBeCloseTo(keep, 4);
    expect(value).toBeCloseTo((20 - keep) * 40, 2);
    expect(port.marketTreasury!.balance).toBe(0);
    // The value comes back as salt at its own price: 10 each.
    expect(port.goods[4].stock).toBeCloseTo(((20 - keep) * 40) / 10, 4);
  });

  it("ships no more wool than the return goods can take up to the return months", () => {
    setupWorld([1]);
    // Salt use 2 a month, return months 3: room 6 lots × 10 = 60 of value; the wool price is 40 a lot.
    const port = marketWithSaltNeed(1, 20, 3, 2);
    setMarkets([port]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
    const room = 2 * 3 - 0;
    const value = settleWoolBarter();
    expect(value).toBeCloseTo(room * 10, 2);
    expect(port.goods[1].stock).toBeCloseTo(20 - (room * 10) / 40, 4);
    expect(port.goods[4].stock).toBeCloseTo(room, 4);
  });

  it("holds back the inland markets' shortfall for their months of use at the ports, by port stock", () => {
    setupWorld([1, 2]);
    const portA = marketWithSaltNeed(1, 60, 1, 100);
    const portB = { ...marketWithSaltNeed(2, 20, 1, 100) } as Market;
    const inland = {
      i: 3,
      goods: { 1: { stock: 4, price: 40 } },
      rawGoodDemand: { 1: 2 },
      marketTreasury: { balance: 0 }
    } as unknown as Market;
    setMarkets([portA, portB, inland]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 12 });
    // Inland lacks 12 × 2 − 4 = 20 lots, held 3:1 by the ports' stock (15 and 5) above their own keep.
    const own = DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    settleWoolBarter();
    expect(portA.goods[1].stock).toBeCloseTo(own + 15, 4);
    expect(portB.goods[1].stock).toBeCloseTo(own + 5, 4);
    expect(inland.goods[1].stock).toBe(4);
  });

  it("lets the port hold beyond its own keep only what the barter takes, plus the inland keep", () => {
    setupWorld([1]);
    // Room 6 lots of salt × 10 = 60 of value over the wool's export price 40: the foreign buyers take 1.5 lots.
    const port = marketWithSaltNeed(1, 20, 3, 2);
    setMarkets([port]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
    expect(getWoolBarterPortRoom().get(1)).toBeCloseTo(1.5, 4);
  });

  it("ships no wool, and holds none for the barter, while the port's wool is dearer than the export price", () => {
    setupWorld([1]);
    const port = marketWithSaltNeed(1, 20, 3, 100);
    port.goods[1].price = 50;
    setMarkets([port]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 0 });
    expect(getWoolBarterPortRoom().get(1)).toBe(0);
    expect(settleWoolBarter()).toBe(0);
    expect(port.goods[1].stock).toBe(20);
  });

  describe("wool's first claim on the return goods", () => {
    const LEATHER = 8;
    /** A port with wool, 50 lots of leather used 1 a month, and salt it lacks used 2 a month. */
    function portWithLeather(woolStock: number, unsoldWool: number): Market {
      setupWorld([1]);
      setGoods([
        ...goodsWithReturns(),
        { i: LEATHER, name: "Leather", tags: [], unit: "lot", value: 10, icon: "", color: "" } as unknown as Good
      ]);
      const port = marketWithSaltNeed(1, woolStock, 3, 2);
      port.goods[LEATHER] = { stock: 50, price: 10 } as Market["goods"][number];
      port.byproductUse![LEATHER] = { intake: 0, stock: 50, shipped: 0, use: 1, inflow: 0 };
      port.unsoldRuralGoods = { 1: unsoldWool };
      setMarkets([port]);
      setMarketSettings({
        woolExport: "barter",
        woolExportDomesticMonths: 0,
        byproductExport: "staple",
        byproductReturnMonths: 3,
        byproductExcessSpoil: 0
      });
      return port;
    }
    const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;

    it("ships no leather while the port has wool it could not ship", () => {
      const port = portWithLeather(keep + 5, 0);
      settleByproductExport();
      // The barter took 1.5 lots of wool; the 3.5 left wait for the room.
      expect(port.goods[1].stock).toBeCloseTo(keep + 3.5, 4);
      expect(port.goods[LEATHER].stock).toBe(50);
    });

    it("ships no leather while the farms have wool the port did not buy", () => {
      const port = portWithLeather(keep, 4);
      settleByproductExport();
      expect(port.goods[LEATHER].stock).toBe(50);
    });

    it("ships leather into the room when no wool is waiting", () => {
      const port = portWithLeather(keep, 0);
      settleByproductExport();
      expect(port.goods[LEATHER].stock).toBeLessThan(50);
    });
  });

  it("ships nothing when wool export is off", () => {
    setupWorld([1]);
    const port = marketWithSaltNeed(1, 20, 3, 100);
    setMarkets([port]);
    setMarketSettings({ woolExport: "off", woolExportDomesticMonths: 0 });
    expect(settleWoolBarter()).toBe(0);
    expect(port.goods[1].stock).toBe(20);
  });
});
