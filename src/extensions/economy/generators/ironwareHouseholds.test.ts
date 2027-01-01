import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";

// The town and farm purses, and what each paid (docs/plan/market-goods-settlement.md §2.1).
const purses = vi.hoisted(() => ({ town: 100, rural: 100, paidByTown: 0, paidByRural: 0 }));
vi.mock("./burgMarketLedgers", async importOriginal => ({
  ...(await importOriginal<typeof import("./burgMarketLedgers")>()),
  debitHouseholdWealth: (_burgId: number, amount: number) => {
    const paid = Math.min(purses.town, amount);
    purses.town -= paid;
    purses.paidByTown += paid;
    return paid;
  }
}));
vi.mock("./householdWealth", async importOriginal => ({
  ...(await importOriginal<typeof import("./householdWealth")>()),
  openRuralTownBudget: () => purses.rural,
  recordRuralTownGoodsPaid: () => undefined,
  getUrbanHouseholdSpendable: () => purses.town
}));
vi.mock("./ruralHouseholdWealth", async importOriginal => ({
  ...(await importOriginal<typeof import("./ruralHouseholdWealth")>()),
  debitRuralHouseholdWealth: (_market: unknown, amount: number) => {
    const paid = Math.min(purses.rural, amount);
    purses.rural -= paid;
    purses.paidByRural += paid;
    return paid;
  }
}));

import {
  clearEconomyContext,
  getMarkets,
  initEconomyContext,
  setGoods,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { Goods } from "./goods-generator";
import { settleIronwareHouseholds } from "./ironwareHouseholds";
import { Markets } from "./markets-generator";
import { getLordPurses } from "./rightsOwnership";

const CAULDRONS_ID = 1;
/** 1,000 town people and 3,000 farm people at 0.01 kg (0.0001 lots) a person a year: 0.033 lots a month. */
const MONTHLY_LOTS = (4000 * 0.0001) / 12;

describe("ironwareHouseholds cauldrons", () => {
  beforeEach(() => {
    Object.assign(purses, { town: 100, rural: 100, paidByTown: 0, paidByRural: 0 });
    initEconomyContext({ worldContext, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    worldContext.options = { year: 500 };
    worldContext.populationRate = 1000;
    worldContext.urbanization = 1;
    worldContext.pack = {
      burgs: [{}, { i: 1, cell: 0, x: 0, y: 0, market: 1, population: 1 }],
      states: [],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [1, 1]
        ],
        h: Uint8Array.from([55, 55]),
        pop: Float32Array.from([1.5, 1.5]),
        r: Uint16Array.from([0, 0]),
        routes: {}
      }
    } as unknown as PackedGraph;
    setGoods([{ i: CAULDRONS_ID, name: "Cauldrons", tags: ["utilities"], value: 4, unit: "pot", icon: "", color: "" }]);
    setMarketCellColumn(new Uint16Array([1, 1]));
    Goods.sync();
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [CAULDRONS_ID]: { stock: 10, price: 4 } },
        marketTreasury: { balance: 0 }
      }
    ]);
    Markets.sync();
  });

  afterEach(() => clearEconomyContext());

  it("buys for the towns and the countryside, each paying by its people", () => {
    settleIronwareHouseholds();
    const market = getMarkets()[0];
    expect(market.goods[CAULDRONS_ID].stock).toBeCloseTo(10 - MONTHLY_LOTS, 4);
    const bill = MONTHLY_LOTS * 4;
    expect(purses.paidByTown).toBeCloseTo(bill * 0.25, 2);
    expect(purses.paidByRural).toBeCloseTo(bill * 0.75, 2);
    // What the households paid is what the market took in: no money is made or lost.
    expect(market.marketTreasury!.balance).toBeCloseTo(purses.paidByTown + purses.paidByRural, 2);
  });

  it("takes only what the purses can pay for", () => {
    purses.rural = 0;
    settleIronwareHouseholds();
    const market = getMarkets()[0];
    expect(purses.paidByRural).toBe(0);
    expect(10 - market.goods[CAULDRONS_ID].stock).toBeCloseTo(purses.paidByTown / 4, 4);
  });
});

describe("ironwareHouseholds village church lead (mineral-earth-composition.md §13)", () => {
  const LEAD_ID = 2;
  beforeEach(() => {
    Object.assign(purses, { town: 100, rural: 100, paidByTown: 0, paidByRural: 0 });
    initEconomyContext({ worldContext, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    worldContext.options = { year: 500 };
    worldContext.populationRate = 1000;
    worldContext.urbanization = 1;
    worldContext.pack = {
      burgs: [{}, { i: 1, cell: 0, x: 0, y: 0, market: 1, population: 1 }],
      states: [],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [1, 1]
        ],
        h: Uint8Array.from([55, 55]),
        pop: Float32Array.from([1.5, 1.5]),
        r: Uint16Array.from([0, 0]),
        routes: {}
      }
    } as unknown as PackedGraph;
    setGoods([{ i: LEAD_ID, name: "Lead Ingot", tags: ["ingot"], value: 7, unit: "wagon", icon: "", color: "" }]);
    setMarketCellColumn(new Uint16Array([1, 1]));
    Goods.sync();
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { [LEAD_ID]: { stock: 10, price: 7 } },
        marketTreasury: { balance: 0 }
      }
    ]);
    Markets.sync();
  });

  afterEach(() => clearEconomyContext());

  it("has the parish buy its churches' lead from the tithe, 0.05 kg a country person a year", () => {
    getLordPurses()["parish:1"] = 50;
    settleIronwareHouseholds();
    // 3,000 farm people × 0.05 kg = 0.15 t a year, 0.0125 t a month; the towns' lead is their builders'.
    const tons = (3000 * 0.05) / 1000 / 12;
    const market = getMarkets()[0];
    expect(10 - market.goods[LEAD_ID].stock).toBeCloseTo(tons, 6);
    expect(purses.paidByTown + purses.paidByRural).toBe(0);
    // What the parish paid is what the market took in.
    expect(50 - getLordPurses()["parish:1"]).toBeCloseTo(market.marketTreasury!.balance, 6);
    expect(market.marketTreasury!.balance).toBeGreaterThan(0);
  });

  it("buys no lead with an empty parish purse", () => {
    settleIronwareHouseholds();
    expect(getMarkets()[0].goods[LEAD_ID].stock).toBe(10);
  });
});
