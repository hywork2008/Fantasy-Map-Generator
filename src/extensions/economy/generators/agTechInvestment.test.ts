import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getMarkets,
  getStateAgriculturalProductivity,
  initEconomyContext,
  setCultivatedArea,
  setGoodCellColumn,
  setGoods,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { AGTECH_ADOPTION_RATE, AgTechInvestment, STATE_ADOPTION_RATE } from "./agTechInvestment";
import { getFarmToolStock } from "./farmToolsDemand";
import { Goods } from "./goods-generator";
import { Markets } from "./markets-generator";
import { getTownToolOutputMultiplier, getTownToolTechniqueMultiplier } from "./townToolStock";

const TOOLS_ID = 1;

describe("AgTechInvestmentModule", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.options = { year: 500 };
    worldContext.pack = {
      burgs: [{ i: 1, cell: 0, x: 0, y: 0, market: 1 }],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [1, 1]
        ],
        h: Uint8Array.from([55, 55]),
        r: Uint16Array.from([0, 0]),
        routes: {}
      }
    } as unknown as PackedGraph;
    setGoods([
      {
        i: TOOLS_ID,
        name: "Tools",
        tags: ["construction", "military"],
        value: 14,
        unit: "set",
        icon: "tools",
        color: "#808080"
      }
    ]);
    setGoodCellColumn(new Uint16Array([0, 0]));
    setMarketCellColumn(new Uint16Array([1, 1]));
    setCultivatedArea(new Float32Array([50, 50])); // 100 ha total under this market
    Goods.sync();
  });

  afterEach(() => clearEconomyContext());

  it("moves the town tool stock by the share of the year's tools the town bought (iron-distribution.md §5 J-1.10)", () => {
    setMarkets([
      { i: 1, centerBurgId: 1, color: "#111", goods: {}, townToolsYear: [4, 1] },
      { i: 2, centerBurgId: 1, color: "#222", goods: {}, townToolStock: 0.5 }
    ]);
    Markets.sync();

    AgTechInvestment.settleAnnual();

    const [bought, idle] = getMarkets();
    expect(bought.townToolStock).toBeCloseTo(1 - AGTECH_ADOPTION_RATE + 0.25 * AGTECH_ADOPTION_RATE, 4);
    expect(bought.townToolsYear).toBeUndefined();
    // A year with nothing asked leaves the stock.
    expect(idle.townToolStock).toBe(0.5);
    // Half the tools: a lot takes 1.25 times the labour, the guilds gain technique at 0.75 the rate (b = e = 0.5).
    expect(getTownToolOutputMultiplier(0.5)).toBeCloseTo(1 / 1.25, 10);
    expect(getTownToolTechniqueMultiplier(0.5)).toBeCloseTo(0.75, 10);
    expect(getTownToolOutputMultiplier(1)).toBe(1);
  });

  it("moves the farm tool stock by the share of the year's tools the farms bought (iron-distribution.md §5 J-1.5)", () => {
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [TOOLS_ID]: { stock: 100, price: 14 } },
        marketTreasury: { balance: 1000 },
        farmToolsYear: [2, 0.5]
      }
    ]);
    Markets.sync();

    AgTechInvestment.settleAnnual();

    const market = getMarkets()[0];
    // A full stock (no value yet) meets a quarter of the year's wear: 1 x 0.85 + 0.25 x 0.15.
    expect(market.agTechStock).toBeCloseTo(1 - AGTECH_ADOPTION_RATE + 0.25 * AGTECH_ADOPTION_RATE, 4);
    expect(market.farmToolsYear).toBeUndefined();
    // The yearly settlement buys nothing itself: the farms bought monthly.
    expect(market.goods[TOOLS_ID].stock).toBe(100);
    expect(market.marketTreasury?.balance).toBe(1000);
  });

  it("leaves the farm tool stock as it is in a year with nothing asked yet", () => {
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [TOOLS_ID]: { stock: 100, price: 14 } },
        marketTreasury: { balance: 1000 }
      }
    ]);
    Markets.sync();

    AgTechInvestment.settleAnnual();

    expect(getFarmToolStock(getMarkets()[0])).toBe(1);
  });

  it("is a no-op the second time it is called within the same simulation year", () => {
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [TOOLS_ID]: { stock: 100, price: 14 } },
        marketTreasury: { balance: 1000 }
      }
    ]);
    Markets.sync();

    AgTechInvestment.settleAnnual();
    const stockAfterFirstCall = getMarkets()[0].agTechStock;
    AgTechInvestment.settleAnnual();

    expect(getMarkets()[0].agTechStock).toBe(stockAfterFirstCall);
  });

  it("decays existing agTechStock toward zero once a market has no cultivated land", () => {
    setCultivatedArea(new Float32Array([0, 0]));
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [TOOLS_ID]: { stock: 100, price: 14 } },
        marketTreasury: { balance: 1000 },
        agTechStock: 0.5
      }
    ]);
    Markets.sync();

    AgTechInvestment.settleAnnual();

    const market = getMarkets()[0];
    expect(market.agTechStock).toBeLessThan(0.5);
    expect(market.agTechStock).toBeGreaterThan(0);
  });

  it("also funds stateAgriculturalProductivity from the state treasury, separately from the market's", () => {
    worldContext.pack.cells.state = Uint16Array.from([1, 1]);
    worldContext.pack.states = [
      { i: 0, name: "Neutral" },
      { i: 1, name: "Test State", treasury: 1000 }
    ] as unknown as PackedGraph["states"];
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [TOOLS_ID]: { stock: 100, price: 14 } },
        marketTreasury: { balance: 1000 }
      }
    ]);
    Markets.sync();

    AgTechInvestment.settleAnnual();

    const state = worldContext.pack.states[1];
    expect(state.treasury).toBeLessThan(1000);
    const productivity = getStateAgriculturalProductivity();
    expect(productivity[1]).toBeGreaterThan(0);
    expect(productivity[1]).toBeLessThanOrEqual(STATE_ADOPTION_RATE + 1e-6);
    // The farm tool stock (bought monthly by the farms) is unaffected by the state's own spend.
    expect(getFarmToolStock(getMarkets()[0])).toBe(1);
  });

  it("decays stateAgriculturalProductivity for a state with no cultivated cells", () => {
    worldContext.pack.cells.state = Uint16Array.from([0, 0]);
    worldContext.pack.states = [
      { i: 0, name: "Neutral" },
      { i: 1, name: "Test State", treasury: 1000 }
    ] as unknown as PackedGraph["states"];
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [TOOLS_ID]: { stock: 100, price: 14 } },
        marketTreasury: { balance: 1000 }
      }
    ]);
    Markets.sync();

    AgTechInvestment.settleAnnual();

    expect(getStateAgriculturalProductivity()[1] ?? 0).toBe(0);
    expect(worldContext.pack.states[1].treasury).toBe(1000);
  });
});
