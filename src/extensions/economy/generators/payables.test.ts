import { describe, expect, it } from "vitest";
import type { MarketTreasury } from "./marketTypes";
import { migrateLegacyClaims, readClaim, sumClaims } from "./payables";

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
