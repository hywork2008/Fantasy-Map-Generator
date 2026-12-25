import { afterEach, describe, expect, it } from "vitest";
import { migrateLegacyClaims } from "@/extensions/economy/archiveMigrations";
import {
  clearEconomyContext,
  initEconomyContext,
  setMarkets,
  withSettlementMonth
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { readClaim, sumClaims } from "./marketClaims";
import type { FoodLedger, Market, MarketTreasury } from "./marketTypes";
import { settlePayables } from "./payables";

describe("payables (docs/plan/economy/advance-time-economy-pipeline.md §4.4)", () => {
  it("moves a save's claims from the separate treasury fields into the one claims record", () => {
    const treasury = {
      balance: 5,
      ruralGrainPayable: 12,
      titheGrainPayable: 3,
      ruralGoodsPayable: 4,
      saltPayables: { 9: 6 },
      tradePayables: { 2: 8 },
      grainTradePayables: { 2: 5 },
      craftPayables: { 1: { 0: [2, 20] } },
      ruralSaltReceivable: 1.5,
      tradeWorkingCapital: 7
    } as unknown as MarketTreasury;

    migrateLegacyClaims(treasury);

    expect(treasury).toEqual({
      balance: 5,
      tradeWorkingCapital: 7,
      claims: {
        ruralGrain: 12,
        titheGrain: 3,
        ruralGoods: 4,
        craft: { 1: { 0: [2, 20] } },
        salt: { 9: 6 },
        trade: { 2: 8 },
        grainTrade: { 2: 5 },
        ruralSaltReceivable: 1.5
      }
    });
    expect(sumClaims(treasury, ["ruralGrain", "salt", "craft"])).toBe(38);
  });

  it("keeps no grain credit of 0, which reads as 0, and leaves a migrated treasury as it is", () => {
    const treasury = { balance: 1, ruralGrainPayable: 0 } as unknown as MarketTreasury;
    migrateLegacyClaims(treasury);
    expect(treasury).toEqual({ balance: 1 });
    expect(readClaim(treasury, "ruralGrain")).toBe(0);
    expect(readClaim(treasury, "ruralHay")).toBeUndefined();

    const migrated = { balance: 1, claims: { ruralGrain: 4, salt: { 1: 2 } } } as MarketTreasury;
    migrateLegacyClaims(migrated);
    expect(migrated).toEqual({ balance: 1, claims: { ruralGrain: 4, salt: { 1: 2 } } });
  });
});

describe("quarter-day grain repayment (docs/plan/grain-quarter-day-payment.md)", () => {
  afterEach(() => clearEconomyContext());

  it.each([
    // [settled month, clock's month, repaid]: the settlement of a month runs after it has ended.
    [3, 4, 40],
    [2, 3, 0],
    [12, 1, 40],
    [3, 7, 40]
  ])("the settlement of month %i run in month %i repays %i", (settled, clock, repaid) => {
    worldContext.pack = { burgs: [{ i: 0 }], cells: { i: [0] } } as unknown as PackedGraph;
    initEconomyContext({
      worldContext,
      simulationContext: { currentYear: 1300, currentMonth: clock, extensions: {} }
    } as unknown as ExtensionAPI);
    const market = {
      i: 1,
      goods: {},
      foodLedger: { ruralHouseholdWealth: 0 } as FoodLedger,
      marketTreasury: { balance: 0, claims: { ruralGrain: 40 } }
    } as unknown as Market;
    setMarkets([market]);
    expect(withSettlementMonth(settled, () => settlePayables(market, { phase: "stapleSale", revenue: 100 }))).toBe(
      repaid
    );
    expect(market.marketTreasury?.balance).toBe(100 - repaid);
  });
});
