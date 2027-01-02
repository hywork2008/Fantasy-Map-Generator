import { describe, expect, it } from "vitest";
import { closeMineralExports, MINERAL_EXPORT_MEAN_MONTHS } from "./mineralExportMean";

describe("closeMineralExports", () => {
  it("spreads one large cargo over the months, and starts the month's count again", () => {
    const market: Parameters<typeof closeMineralExports>[0] = {};
    for (let month = 0; month < MINERAL_EXPORT_MEAN_MONTHS; month++) closeMineralExports(market);
    market.mineralExports = { 7: 120 };
    expect(closeMineralExports(market)[7]).toBeCloseTo(120);
    expect(market.mineralExports).toEqual({});
    expect(closeMineralExports(market)[7]).toBeCloseTo(60);
  });

  it("weighs a cargo against the quiet months seen before it", () => {
    const market: Parameters<typeof closeMineralExports>[0] = { mineralExports: { 7: 12 } };
    for (let month = 0; month < 24; month++) {
      closeMineralExports(market);
      market.mineralExports = { 7: 12 };
    }
    market.mineralExports = { 7: 132 };
    expect(closeMineralExports(market)[7]).toBeCloseTo(22);
  });
});
