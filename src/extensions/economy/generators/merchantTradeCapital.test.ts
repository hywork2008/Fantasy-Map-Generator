import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import {
  clearEconomyContext,
  getMarkets,
  initEconomyContext,
  setMarkets,
  setMintLedgers
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { getHouseholdWealth } from "./burgMarketLedgers";
import { MONEY_TRADE_CAPACITY_FLOOR } from "./currencySufficiency";
import type { Market } from "./marketTypes";
import {
  getImporterPurchaseRoom,
  getTradeCapitalMoney,
  MerchantTradeCapital,
  TRADE_ARRIVAL_PROFIT_RATE,
  TRADE_LOSS_RECOVERY_RATE
} from "./merchantTradeCapital";

describe("MerchantTradeCapital", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [
        { i: 0 } as Burg,
        { i: 1, population: 10, market: 1, treasury: 100, state: 1 } as Burg,
        { i: 2, population: 5, market: 1, treasury: 50, state: 1 } as Burg
      ],
      states: [{ i: 0 } as State, { i: 1 } as State],
      markets: []
    } as unknown as PackedGraph;
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#000",
        goods: {},
        marketTreasury: {
          balance: 80,
          tradeWorkingCapital: 100,
          tradeCapitalLocked: 0
        }
      } as Market
    ]);
  });

  afterEach(() => {
    clearEconomyContext();
  });

  it("locks and unlocks available capital", () => {
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(100);
    expect(MerchantTradeCapital.lock(1, 40)).toBe(true);
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(60);
    MerchantTradeCapital.unlock(1, 15);
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(75);
  });

  it("refuses to lock more than available capital", () => {
    expect(MerchantTradeCapital.lock(1, 150)).toBe(false);
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(100);
  });

  it("credits soft profit on arrival settlement", () => {
    MerchantTradeCapital.lock(1, 50);
    MerchantTradeCapital.settleArrival(1, 50);
    const m = getMarkets()[0];
    expect(m.marketTreasury!.tradeCapitalLocked).toBeCloseTo(0);
    expect(m.marketTreasury!.tradeWorkingCapital).toBeCloseTo(100 + 50 * TRADE_ARRIVAL_PROFIT_RATE);
  });

  it("writes off most locked capital on loss with a small recovery", () => {
    MerchantTradeCapital.lock(1, 50);
    MerchantTradeCapital.settleLoss(1, 50);
    const m = getMarkets()[0];
    expect(m.marketTreasury!.tradeCapitalLocked).toBeCloseTo(0);
    expect(m.marketTreasury!.tradeWorkingCapital).toBeCloseTo(100 - 50 * (1 - TRADE_LOSS_RECOVERY_RATE));
  });

  it("caps deployable capital when mint circulation is empty (L7)", () => {
    setMintLedgers([
      {
        stateId: 1,
        mintMarketId: 1,
        currencyDemand: 10,
        circulation: 0,
        lastMintedValue: 0,
        totalMintedValue: 0,
        lastSeigniorage: 0
      }
    ]);
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(100 * MONEY_TRADE_CAPACITY_FLOOR);
    expect(MerchantTradeCapital.lock(1, 50)).toBe(false);
    expect(MerchantTradeCapital.lock(1, 40)).toBe(true);
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(0);
  });

  it("does not cap capital when circulation is at the 12-month target (L7)", () => {
    setMintLedgers([
      {
        stateId: 1,
        mintMarketId: 1,
        currencyDemand: 10,
        circulation: 120,
        lastMintedValue: 0,
        totalMintedValue: 0,
        lastSeigniorage: 0
      }
    ]);
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(100);
    expect(MerchantTradeCapital.lock(1, 100)).toBe(true);
  });
});

describe("MerchantTradeCapital with paid cargo (fmg-long-distance-trade)", () => {
  const treasuryOf = (id: number) => getMarkets().find(market => market.i === id)!.marketTreasury!;
  /** Cash in both markets and the carriers' households; taxes leave with the deal. */
  const money = () =>
    [1, 2].reduce((sum, id) => sum + treasuryOf(id).balance + getTradeCapitalMoney(treasuryOf(id)), 0) +
    getHouseholdWealth(1);

  beforeEach(() => {
    simulationContext.worldSettings = { "fmg-long-distance-trade": "on" };
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{ i: 0 } as Burg, { i: 1, population: 10, market: 1, state: 1 } as Burg],
      states: [{ i: 0 } as State, { i: 1 } as State],
      markets: []
    } as unknown as PackedGraph;
    const market = (i: number, balance: number): Market =>
      ({
        i,
        centerBurgId: i,
        color: "#000",
        goods: {},
        marketTreasury: { balance, tradeWorkingCapital: 100, tradeCapitalLocked: 0 }
      }) as Market;
    setMarkets([market(1, 80), market(2, 30)]);
  });

  afterEach(() => {
    clearEconomyContext();
    delete simulationContext.worldSettings;
  });

  it("pays the exporting market and the carriers when cargo is booked", () => {
    const before = money();
    const households = getHouseholdWealth(1);
    expect(MerchantTradeCapital.lock(1, 50, { goods: 40, freight: 6 })).toBe(true);
    const treasury = treasuryOf(1);
    expect(treasury.tradeWorkingCapital).toBeCloseTo(50);
    expect(treasury.tradeCapitalLocked).toBeCloseTo(50);
    expect(treasury.balance).toBeCloseTo(120);
    expect(getHouseholdWealth(1) - households).toBeCloseTo(6);
    // The remaining 4 are the deal's taxes, credited to the treasuries by collectTaxes.
    expect(money()).toBeCloseTo(before - 4);
    expect(MerchantTradeCapital.availableCapital(1)).toBeCloseTo(50);
  });

  it("lets a buyer owe its merchants' credit on top of its cash, less what it already owes", () => {
    const months = getMarketSettings().tradeBuyerCreditMonths;
    try {
      setMarketSettings({ tradeBuyerCreditMonths: 2 });
      // Market 1 bought 120 a year from its farms (10 a month); market 2 bought nothing.
      treasuryOf(1).farmgateCostByMonth = new Array(12).fill(10);
      treasuryOf(1).claims = { ...treasuryOf(1).claims, trade: { 2: 15 } };
      const room = getImporterPurchaseRoom();
      expect(room.get(1)).toBeCloseTo(80 + 2 * 10 - 15);
      expect(room.get(2)).toBeCloseTo(30);
      setMarketSettings({ tradeBuyerCreditMonths: 0 });
      expect(getImporterPurchaseRoom().get(1)).toBeCloseTo(80 - 15);
    } finally {
      setMarketSettings({ tradeBuyerCreditMonths: months });
    }
  });

  it("is paid by the importer on arrival, owing what it cannot pay and repaying it later", () => {
    MerchantTradeCapital.lock(1, 50, { goods: 50, freight: 0 });
    const before = money();
    MerchantTradeCapital.settleArrival(1, 50, 2, 70);
    expect(treasuryOf(1).tradeCapitalLocked).toBeCloseTo(0);
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(80);
    expect(treasuryOf(2).balance).toBeCloseTo(0);
    expect(treasuryOf(2).claims?.trade).toEqual({ 1: 40 });
    expect(money()).toBeCloseTo(before);

    treasuryOf(2).balance = 25;
    expect(MerchantTradeCapital.repayPayables(getMarkets()[1])).toBeCloseTo(25);
    expect(treasuryOf(2).claims?.trade).toEqual({ 1: 15 });
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(105);
  });

  it("pays the seller from the buyer's escrow, and returns it if the cargo is lost", () => {
    MerchantTradeCapital.lock(1, 20, { goods: 20, freight: 0 });
    expect(MerchantTradeCapital.putUpEscrow(2, 25)).toBeCloseTo(25);
    expect(treasuryOf(2).balance).toBeCloseTo(5);
    expect(treasuryOf(2).tradeEscrow).toBeCloseTo(25);
    const before = money() + treasuryOf(2).tradeEscrow!;

    // The buyer's free cash is spent meanwhile; the escrow still pays in full.
    treasuryOf(2).balance = 0;
    MerchantTradeCapital.settleArrival(1, 20, 2, 25, 25);
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(105);
    expect(treasuryOf(2).tradeEscrow).toBeUndefined();
    expect(treasuryOf(2).claims?.trade).toBeUndefined();
    expect(money()).toBeCloseTo(before - 5);

    MerchantTradeCapital.putUpEscrow(2, 0);
    treasuryOf(2).balance = 30;
    MerchantTradeCapital.putUpEscrow(2, 10);
    MerchantTradeCapital.releaseEscrow(2, 10);
    expect(treasuryOf(2).balance).toBeCloseTo(30);
    expect(treasuryOf(2).tradeEscrow).toBeUndefined();
  });

  it("asks its market for what bookings lacked, and gives idle capital back with the profit split (commenda)", () => {
    const market = getMarkets()[0];
    MerchantTradeCapital.ensureTradeCapital(market);
    MerchantTradeCapital.recordShortfall(1, 30);
    MerchantTradeCapital.settleCapitalAccounts(() => true);
    expect(MerchantTradeCapital.capitalWanted(market)).toBeCloseTo(30);
    expect(MerchantTradeCapital.investFromMarket(market, 50)).toBeCloseTo(30);
    expect(treasuryOf(1).balance).toBeCloseTo(50);
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(130);
    expect(treasuryOf(1).tradeCapitalAccount?.marketPrincipal).toBeCloseTo(130);

    // A year on with no demand: capital 100 against principal 80 (60 the market's, 20 a merchant's).
    market.managerCharacterId = 9;
    treasuryOf(1).tradeWorkingCapital = 100;
    Object.assign(treasuryOf(1).tradeCapitalAccount!, {
      marketPrincipal: 60,
      characterPrincipal: { 7: 20 },
      shortfall: 0,
      demandMonthly: 0,
      demandMonths: 12
    });
    const paid = new Map<number, number>();
    const before = money();
    MerchantTradeCapital.settleCapitalAccounts((id, amount) => {
      paid.set(id, (paid.get(id) ?? 0) + amount);
      return true;
    });
    // A tenth of the idle 100 comes back: 8 principal and 2 profit, 1.5 of it to the investors.
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(90, 1);
    expect(treasuryOf(1).balance).toBeCloseTo(50 + 7.125, 1);
    expect(paid.get(7)).toBeCloseTo(2.375, 1);
    expect(paid.get(9)).toBeCloseTo(0.5, 1);
    expect(money() + paid.get(7)! + paid.get(9)!).toBeCloseTo(before, 1);
    expect(treasuryOf(1).tradeCapitalAccount?.marketPrincipal).toBeCloseTo(54, 1);
    expect(treasuryOf(1).tradeCapitalAccount?.characterPrincipal).toEqual({ 7: 18 });
  });

  it("gives no arrival profit and recovers nothing from lost cargo", () => {
    MerchantTradeCapital.lock(1, 50, { goods: 50, freight: 0 });
    MerchantTradeCapital.settleLoss(1, 50);
    expect(treasuryOf(1).tradeCapitalLocked).toBeCloseTo(0);
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(50);
  });

  it("refunds the goods' price when the exporting market takes them back", () => {
    MerchantTradeCapital.lock(1, 50, { goods: 40, freight: 10 });
    MerchantTradeCapital.unlock(1, 50, 40);
    expect(treasuryOf(1).tradeCapitalLocked).toBeCloseTo(0);
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(90);
    expect(treasuryOf(1).balance).toBeCloseTo(80);
  });

  it("turns a legacy reservation into paid cargo once", () => {
    treasuryOf(1).tradeCapitalLocked = 30;
    MerchantTradeCapital.ensureTradeCapital(getMarkets()[0]);
    expect(treasuryOf(1).tradeCapitalPaid).toBe(true);
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(70);
    expect(treasuryOf(1).balance).toBeCloseTo(110);
    MerchantTradeCapital.ensureTradeCapital(getMarkets()[0]);
    expect(treasuryOf(1).tradeWorkingCapital).toBeCloseTo(70);
  });
});
