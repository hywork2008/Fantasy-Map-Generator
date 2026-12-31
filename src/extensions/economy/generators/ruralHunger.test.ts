import { describe, expect, it } from "vitest";
import { splitRuralMeals } from "./ruralHunger";

/** docs/plan/great-famine-mortality.md §4.2, half the families land-poor. */
describe("splitRuralMeals", () => {
  it("lets the land-poor go short first and gives them the alms", () => {
    expect(splitRuralMeals(10, 10, 0)).toEqual({ landed: 5, poor: 5 });
    expect(splitRuralMeals(10, 8, 0)).toEqual({ landed: 5, poor: 3 });
    expect(splitRuralMeals(10, 4, 0)).toEqual({ landed: 4, poor: 0 });
    expect(splitRuralMeals(10, 4, 2)).toEqual({ landed: 4, poor: 2 });
  });

  it("passes alms beyond the need of the poor on to the rest", () => {
    expect(splitRuralMeals(10, 4, 6)).toEqual({ landed: 5, poor: 5 });
  });
});
