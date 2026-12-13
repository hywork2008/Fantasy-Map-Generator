import { describe, expect, it } from "vitest";
import { coverageWithoutShortfall } from "./ironShortfallObservation";

describe("iron shortfall loss (iron-distribution.md §5 J-1 option D3)", () => {
  it("gives the unworked days to the short stock's extra days first", () => {
    // 150 days with the stock, 100 without: 30 unworked of 150 all fall in the 50 extra days.
    expect(coverageWithoutShortfall(0.8, 150, 1.5)).toBeCloseTo(1, 10);
    // 90 unworked: 50 go with the extra days, 40 stay unworked of the 100 needed.
    expect(coverageWithoutShortfall(0.4, 150, 1.5)).toBeCloseTo(0.6, 10);
  });

  it("loses nothing with a full stock or no fields", () => {
    expect(coverageWithoutShortfall(0.7, 150, 1)).toBe(0.7);
    expect(coverageWithoutShortfall(0.7, 0, 1.5)).toBe(0.7);
  });
});
