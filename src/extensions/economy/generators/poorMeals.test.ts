import { describe, expect, it } from "vitest";
import { getPoorUnbought, splitMeals } from "./poorMeals";

/** docs/plan/great-famine-mortality.md §4.2, half the people poor. */
describe("splitMeals", () => {
  it("lets the poor go short first and gives them the alms", () => {
    expect(splitMeals(10, 10, 0, 0.5)).toEqual({ betterOff: 5, poor: 5 });
    expect(splitMeals(10, 8, 0, 0.5)).toEqual({ betterOff: 5, poor: 3 });
    expect(splitMeals(10, 4, 0, 0.5)).toEqual({ betterOff: 4, poor: 0 });
    expect(splitMeals(10, 4, 2, 0.5)).toEqual({ betterOff: 4, poor: 2 });
  });

  it("passes alms beyond the need of the poor on to the rest", () => {
    expect(splitMeals(10, 4, 6, 0.5)).toEqual({ betterOff: 5, poor: 5 });
  });
});

describe("getPoorUnbought", () => {
  it("cuts only the bought share, and only past the price a wage bears", () => {
    expect(getPoorUnbought(1.3, 0.6)).toBe(0);
    expect(getPoorUnbought(2.6, 0.6)).toBeCloseTo(0.3, 6);
  });
});
