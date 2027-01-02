import { afterEach, describe, expect, it } from "vitest";
import { setMarketSettings } from "@/simulation/marketSettings";
import { getFarmLarderTarget } from "./farmLarder";

/** One harvest a year, in August. */
const AUGUST = Array.from({ length: 12 }, (_, month) => (month === 7 ? 1 : 0));

describe("getFarmLarderTarget", () => {
  afterEach(() => setMarketSettings({ farmGrainCarryoverMonths: 3 }));

  it("keeps the months to the next harvest and the carry-over", () => {
    setMarketSettings({ farmGrainCarryoverMonths: 3 });
    // From September twelve months pass before the August harvest is eaten; in August only that month's meals are left.
    expect(getFarmLarderTarget(AUGUST, 12, 9)).toBeCloseTo(15, 6);
    expect(getFarmLarderTarget(AUGUST, 12, 8)).toBeCloseTo(4, 6);
    setMarketSettings({ farmGrainCarryoverMonths: 0 });
    expect(getFarmLarderTarget(AUGUST, 12, 1)).toBeCloseTo(8, 6);
  });

  it("keeps more when this year's crop is seen to fail, but not for next year's", () => {
    setMarketSettings({ farmGrainCarryoverMonths: 0 });
    // Twenty months to the end of next August, 10.8 of them fed by this August's harvest.
    expect(getFarmLarderTarget(AUGUST, 12, 1, 0.9)).toBeCloseTo(9.2, 6);
    expect(getFarmLarderTarget(AUGUST, 12, 1, 0.4)).toBeCloseTo(12, 6);
    expect(getFarmLarderTarget(AUGUST, 12, 9, 0.5)).toBeCloseTo(12, 6);
  });

  it("keeps a year's food where nothing is grown", () => {
    expect(getFarmLarderTarget(null, 12, 5)).toBe(12);
  });
});
