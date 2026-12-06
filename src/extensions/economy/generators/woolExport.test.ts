import { afterEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import {
  getWoolBarterExportDemand,
  getWoolBarterPortRoom,
  settleByproductExport,
  settleWoolBarter
} from "./byproductExport";
import { MONEY_SUPPLY_SETTING } from "./currencySufficiency";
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
    simulationContext.worldSettings = undefined;
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  it("sells a port's wool beyond its keep for return goods at market price, with no coin coming in", () => {
    setupWorld([1]);
    const port = marketWithSaltNeed(1, 20, 3, 100);
    setMarkets([port]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 0 });
    const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    const value = settleWoolBarter();
    expect(port.goods[1].stock).toBeCloseTo(keep, 4);
    // Market wool price (30) is below the export ceiling (40), so barter clears at 30 per lot.
    expect(value).toBeCloseTo((20 - keep) * 30, 2);
    expect(port.marketTreasury!.balance).toBe(0);
    // The value comes back as salt at its own price: 10 each.
    expect(port.goods[4].stock).toBeCloseTo(((20 - keep) * 30) / 10, 4);
  });

  it("ships no more wool than the return goods can take up to the return months", () => {
    setupWorld([1]);
    // Salt use 2 a month, return months 3: room 6 lots × 10 = 60 of value; market wool price is 30 a lot -> 2 lots.
    const port = marketWithSaltNeed(1, 20, 3, 2);
    setMarkets([port]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
    const room = 2 * 3 - 0;
    const value = settleWoolBarter();
    expect(value).toBeCloseTo(room * 10, 2);
    expect(port.goods[1].stock).toBeCloseTo(20 - (room * 10) / 30, 4);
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
    // Room 6 lots of salt × 10 = 60 of value over the market wool price 30: the foreign buyers take 2 lots.
    const port = marketWithSaltNeed(1, 20, 3, 2);
    setMarkets([port]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
    expect(getWoolBarterPortRoom().get(1)).toBeCloseTo(2, 4);
    // Even when salt starts full at the 3-month cap (6 lots) after last month's export, month-start room
    // projects this month's consumption (2 lots × 10 = 20 -> 20/30 lots) so farms are not turned away early.
    port.goods[4].stock = 6;
    expect(getWoolBarterPortRoom().get(1)).toBeCloseTo(20 / 30, 4);
  });

  it("pairs surplus wool at a small port with spare return room at another open port and prioritizes wool over hides across ports", () => {
    const LEATHER = 8;
    setupWorld([1, 2]);
    setGoods([
      ...goodsWithReturns(),
      { i: LEATHER, name: "Leather", tags: [], unit: "lot", value: 10, icon: "", color: "" } as unknown as Good
    ]);
    const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    // Port 1 has huge salt need (30/m -> room 900) and leather, but zero surplus wool;
    // Port 2 has tiny salt need (1/m -> room 30) and 10 surplus wool (value 300) plus 5 unsold wool (value 150).
    const port1 = marketWithSaltNeed(1, keep, 3, 30);
    port1.goods[LEATHER] = { stock: 50, price: 10 } as Market["goods"][number];
    port1.byproductUse![LEATHER] = { intake: 0, stock: 50, shipped: 0, use: 1, inflow: 0 };
    const port2 = marketWithSaltNeed(2, keep + 10, 3, 1);
    port2.unsoldRuralGoods = { 1: 5 };
    setMarkets([port1, port2]);
    setMarketSettings({
      woolExport: "barter",
      woolExportDomesticMonths: 0,
      byproductExport: "staple",
      byproductReturnMonths: 3,
      byproductExcessSpoil: 0
    });
    // Before shipping, getWoolBarterPortRoom lends part of port 1's spare room to port 2 (total conserved).
    const rooms = getWoolBarterPortRoom();
    expect(rooms.get(2)!).toBeGreaterThan(1);
    expect((rooms.get(1)! + rooms.get(2)!) * 30).toBeCloseTo(930, 1);
    // Pass 1 ships 1 lot at port 2 (value 30); Pass 2 ships the remaining 9 lots (value 270) into port 1's salt room.
    settleByproductExport();
    expect(port2.goods[1].stock).toBeCloseTo(keep, 4);
    expect(port2.goods[4].stock).toBeCloseTo(3, 4);
    expect(port1.goods[4].stock).toBeGreaterThanOrEqual(27 - 1e-4);
    // Waiting unsold wool (150) at port 2 still reserves room at port 1 before leather uses the rest.
    expect(port1.goods[LEATHER].stock).toBeGreaterThan(0);
  });

  it("blocks another port's leather export while waiting wool elsewhere exceeds its spare return room", () => {
    const LEATHER = 8;
    setupWorld([1, 2]);
    setGoods([
      ...goodsWithReturns(),
      { i: LEATHER, name: "Leather", tags: [], unit: "lot", value: 10, icon: "", color: "" } as unknown as Good
    ]);
    const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    // Port 1 has salt room 60 and leather; Port 2 has zero salt room and 5 lots of unsold wool (value 150 > 60).
    const port1 = marketWithSaltNeed(1, keep, 3, 2);
    port1.goods[LEATHER] = { stock: 50, price: 10 } as Market["goods"][number];
    port1.byproductUse![LEATHER] = { intake: 0, stock: 50, shipped: 0, use: 1, inflow: 0 };
    const port2 = marketWithSaltNeed(2, keep, 3, 0);
    port2.unsoldRuralGoods = { 1: 5 };
    setMarkets([port1, port2]);
    setMarketSettings({
      woolExport: "barter",
      woolExportDomesticMonths: 0,
      byproductExport: "staple",
      byproductReturnMonths: 3,
      byproductExcessSpoil: 0
    });
    settleByproductExport();
    expect(port1.goods[LEATHER].stock).toBe(50);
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
      // The barter took 2 lots of wool (60 / 30); the 3 left wait for the room.
      expect(port.goods[1].stock).toBeCloseTo(keep + 3, 4);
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
    expect(getWoolBarterExportDemand().size).toBe(0);
    expect(port.goods[1].stock).toBe(20);
  });

  it("reports pure export demand without inland keep and records shipped lots for pricing", () => {
    setupWorld([1]);
    const port = marketWithSaltNeed(1, 20, 3, 2);
    const inland = {
      i: 2,
      goods: { 1: { stock: 0, price: 40 } },
      rawGoodDemand: { 1: 2 },
      marketTreasury: { balance: 0 }
    } as unknown as Market;
    setMarkets([port, inland]);
    setMarketSettings({ woolExport: "barter", woolExportDomesticMonths: 6, byproductReturnMonths: 3 });
    // Port room includes 12 lots of inland keep; export demand excludes it (60 / 30 = 2 lots).
    expect(getWoolBarterExportDemand().get(1)).toBeCloseTo(2, 4);
    expect(getWoolBarterPortRoom().get(1)).toBeCloseTo(14, 4);
    settleWoolBarter();
    expect(port.woolExportShipped).toBeCloseTo(2, 4);
  });

  describe("barterAndCoin mode", () => {
    it("fills return goods first and settles only the excess surplus wool in coin when money supply is off", () => {
      setupWorld([1]);
      const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
      // Salt room = 2 * 3 * 10 = 60 -> 2 lots at market wool price 30; 5 lots surplus -> 3 excess lots in coin (90).
      const port = marketWithSaltNeed(1, keep + 5, 3, 2);
      setMarkets([port]);
      setMarketSettings({ woolExport: "barterAndCoin", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
      const value = settleWoolBarter();
      expect(port.goods[1].stock).toBeCloseTo(keep, 4);
      expect(port.goods[4].stock).toBeCloseTo(6, 4);
      expect(port.marketTreasury!.balance).toBeCloseTo(90, 2);
      expect(value).toBeCloseTo(150, 2);
      expect(port.woolExportShipped).toBeCloseTo(5, 4);
      expect(port.woolExportCoinShipped).toBeCloseTo(3, 4);
      // Next month's export demand reflects full realized export (5 lots > projected barter room 20/30),
      // and open port intake room is uncapped while price stays at or below the export ceiling.
      expect(getWoolBarterExportDemand().get(1)).toBeCloseTo(5, 4);
      expect(getWoolBarterPortRoom().get(1)).toBe(Number.POSITIVE_INFINITY);
    });

    it("delivers Silver Ingots to the port for the mint instead of direct coin when money supply is on", () => {
      const SILVER = 9;
      setupWorld([1]);
      setGoods([
        ...goodsWithReturns(),
        { i: SILVER, name: "Silver Ingot", tags: [], unit: "ingot", value: 5, icon: "", color: "" } as unknown as Good
      ]);
      simulationContext.worldSettings = { [MONEY_SUPPLY_SETTING]: "on" };
      const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
      const port = marketWithSaltNeed(1, keep + 5, 3, 2);
      setMarkets([port]);
      setMarketSettings({ woolExport: "barterAndCoin", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
      settleWoolBarter();
      expect(port.goods[1].stock).toBeCloseTo(keep, 4);
      expect(port.goods[4].stock).toBeCloseTo(6, 4);
      // 3 excess lots x 30 = 90 value -> 18 Silver Ingots (value 5 each); treasury cash stays 0 until the mint coins them.
      expect(port.goods[SILVER]?.stock).toBeCloseTo(18, 4);
      expect(port.marketTreasury!.balance).toBe(0);
    });

    it("does not ship for coin while local wool is dearer than the export ceiling", () => {
      setupWorld([1]);
      const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
      const port = marketWithSaltNeed(1, keep + 5, 3, 2);
      port.goods[1].price = 50;
      setMarkets([port]);
      setMarketSettings({ woolExport: "barterAndCoin", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
      expect(settleWoolBarter()).toBe(0);
      expect(port.goods[1].stock).toBeCloseTo(keep + 5, 4);
      expect(port.marketTreasury!.balance).toBe(0);
      expect(getWoolBarterExportDemand().get(1)).toBe(0);
      expect(getWoolBarterPortRoom().get(1)).toBe(0);
    });
  });

  describe("coin mode", () => {
    it("settles all surplus wool in coin without taking return goods when money supply is off", () => {
      setupWorld([1]);
      const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
      const port = marketWithSaltNeed(1, keep + 5, 3, 2);
      setMarkets([port]);
      setMarketSettings({ woolExport: "coin", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
      const value = settleWoolBarter();
      expect(port.goods[1].stock).toBeCloseTo(keep, 4);
      // No return goods (salt) are imported by wool in pure coin mode.
      expect(port.goods[4].stock).toBe(0);
      expect(port.marketTreasury!.balance).toBeCloseTo(150, 2);
      expect(value).toBeCloseTo(150, 2);
      expect(port.woolExportShipped).toBeCloseTo(5, 4);
      expect(port.woolExportCoinShipped).toBeCloseTo(5, 4);
      expect(getWoolBarterExportDemand().get(1)).toBeCloseTo(5, 4);
      expect(getWoolBarterPortRoom().get(1)).toBe(Number.POSITIVE_INFINITY);
    });

    it("delivers Silver Ingots for all surplus wool without return goods when money supply is on", () => {
      const SILVER = 9;
      setupWorld([1]);
      setGoods([
        ...goodsWithReturns(),
        { i: SILVER, name: "Silver Ingot", tags: [], unit: "ingot", value: 5, icon: "", color: "" } as unknown as Good
      ]);
      simulationContext.worldSettings = { [MONEY_SUPPLY_SETTING]: "on" };
      const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
      const port = marketWithSaltNeed(1, keep + 5, 3, 2);
      setMarkets([port]);
      setMarketSettings({ woolExport: "coin", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
      settleWoolBarter();
      expect(port.goods[1].stock).toBeCloseTo(keep, 4);
      expect(port.goods[4].stock).toBe(0);
      // All 5 surplus lots x 30 = 150 value -> 30 Silver Ingots (value 5 each).
      expect(port.goods[SILVER]?.stock).toBeCloseTo(30, 4);
      expect(port.marketTreasury!.balance).toBe(0);
    });

    it("does not ship in coin mode while local wool is dearer than the export ceiling", () => {
      setupWorld([1]);
      const keep = 3 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
      const port = marketWithSaltNeed(1, keep + 5, 3, 2);
      port.goods[1].price = 50;
      setMarkets([port]);
      setMarketSettings({ woolExport: "coin", woolExportDomesticMonths: 0, byproductReturnMonths: 3 });
      expect(settleWoolBarter()).toBe(0);
      expect(port.goods[1].stock).toBeCloseTo(keep + 5, 4);
      expect(port.marketTreasury!.balance).toBe(0);
      expect(getWoolBarterExportDemand().get(1)).toBe(0);
      expect(getWoolBarterPortRoom().get(1)).toBe(0);
    });
  });
});
