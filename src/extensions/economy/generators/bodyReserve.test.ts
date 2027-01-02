import { describe, expect, it } from "vitest";
import type { Burg } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { getTownWorkCapacity, settleBodyReserve } from "./bodyReserve";

const reserveAfter = (months: number, eatenShare: number, bodyReserve?: number, dearth = true): number => {
  const burg = { i: 1, bodyReserve } as Burg;
  for (let month = 0; month < months; month++) settleBodyReserve(burg, 10, 10 * eatenShare, dearth);
  return burg.bodyReserve!;
};

/** docs/plan/living-shortfall-penalties.md §3.4 */
describe("body reserve", () => {
  it("stays full while the town eats, a rounding short included", () => {
    expect(reserveAfter(24, 1)).toBe(1);
    expect(reserveAfter(24, 0.995)).toBe(1);
  });

  it("falls slowly in a mild shortage, fast without food, and comes back", () => {
    expect(reserveAfter(6, 0.9)).toBeCloseTo(0.7, 6);
    expect(reserveAfter(2, 0)).toBe(0);
    expect(reserveAfter(2, 1, 0)).toBeCloseTo(0.3, 6);
    expect(reserveAfter(7, 1, 0)).toBe(1);
  });

  it("counts the hunger that goes on once it is spent, and makes that good a month for a month", () => {
    expect(reserveAfter(5, 0)).toBeCloseTo(-1.5, 6);
    expect(reserveAfter(24, 0)).toBe(-2.5);
    expect(reserveAfter(3, 1, -1.5)).toBe(0);
    expect(reserveAfter(4, 1, -1.5)).toBeCloseTo(0.15, 6);
  });

  it("stops at a spent reserve where the bread is not dear", () => {
    expect(reserveAfter(24, 0, undefined, false)).toBe(0);
    expect(reserveAfter(3, 0.5, -1, false)).toBe(-1);
    expect(reserveAfter(1, 1, -1, false)).toBeCloseTo(-0.5, 6);
  });

  it("keeps a reserve of their own for those who live by the day, who go short first", () => {
    setMarketSettings({ townPoorShare: 0.5 });
    // A game saved before the two groups: both start from the town's.
    const burg = { i: 1, bodyReserve: 0.8 } as Burg;
    settleBodyReserve(burg, 10, 7.5, true);
    const work = getTownWorkCapacity({ i: 1, bodyReserve: 1, poorBodyReserve: 0 } as Burg);
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });

    expect(burg.poorBodyReserve).toBeCloseTo(0.55, 6);
    expect(burg.bodyReserve).toBeCloseTo(0.95, 6);
    expect(work).toBeCloseTo(0.85, 6);
  });

  it("takes nothing from the work of a fed and warm town, and some from a hungry or cold one", () => {
    expect(getTownWorkCapacity({ i: 1 } as Burg)).toBe(1);
    expect(getTownWorkCapacity({ i: 1, bodyReserve: 1, coldExposure: 0 } as Burg)).toBe(1);
    expect(getTownWorkCapacity({ i: 1, bodyReserve: 0.7 } as Burg)).toBeCloseTo(0.91, 6);
    expect(getTownWorkCapacity({ i: 1, bodyReserve: 0, coldExposure: 1 } as Burg)).toBeCloseTo(0.6, 6);
  });
});
