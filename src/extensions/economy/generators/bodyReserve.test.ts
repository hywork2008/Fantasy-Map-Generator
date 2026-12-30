import { describe, expect, it } from "vitest";
import type { Burg } from "@/extensions/hostTypes";
import { getTownWorkCapacity, settleBodyReserve } from "./bodyReserve";

const reserveAfter = (months: number, eatenShare: number, bodyReserve?: number): number => {
  const burg = { i: 1, bodyReserve } as Burg;
  for (let month = 0; month < months; month++) settleBodyReserve(burg, 10, 10 * eatenShare);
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

  it("takes nothing from the work of a fed and warm town, and some from a hungry or cold one", () => {
    expect(getTownWorkCapacity({ i: 1 } as Burg)).toBe(1);
    expect(getTownWorkCapacity({ i: 1, bodyReserve: 1, coldExposure: 0 } as Burg)).toBe(1);
    expect(getTownWorkCapacity({ i: 1, bodyReserve: 0.7 } as Burg)).toBeCloseTo(0.91, 6);
    expect(getTownWorkCapacity({ i: 1, bodyReserve: 0, coldExposure: 1 } as Burg)).toBeCloseTo(0.6, 6);
  });
});
