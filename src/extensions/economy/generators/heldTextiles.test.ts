import { describe, expect, it } from "vitest";
import type { Burg } from "@/extensions/hostTypes";
import { getHeldTextileShare, getHeldTextileWant, settleHeldTextiles } from "./heldTextiles";

const town = (population = 10, blankets?: number): Burg =>
  ({
    i: 1,
    population,
    ...(blankets === undefined ? {} : { householdTextiles: { blankets, clothes: 1, population } })
  }) as Burg;

/** docs/plan/living-shortfall-penalties.md §3.2: what a town's households hold. */
describe("held textiles", () => {
  it("leaves a fully supplied town at its steady need for good", () => {
    const burg = town();
    for (let month = 0; month < 120; month++) {
      expect(getHeldTextileWant(burg, "blankets")).toBe(1);
      settleHeldTextiles(burg, { blankets: { need: 2, bought: 2 }, clothes: { need: 3, bought: 3 } });
    }
    expect(getHeldTextileShare(burg, "blankets")).toBe(1);
    expect(getHeldTextileShare(burg, "clothes")).toBe(1);
  });

  it("halves the blankets of a town that buys none in five and a half years, and fills them again", () => {
    const burg = town();
    for (let month = 0; month < 66; month++) settleHeldTextiles(burg, { blankets: { need: 2, bought: 0 } });
    expect(getHeldTextileShare(burg, "blankets")).toBeCloseTo(0.5, 2);
    for (let month = 0; month < 48; month++)
      settleHeldTextiles(burg, { blankets: { need: 2, bought: 2 * getHeldTextileWant(burg, "blankets") } });
    expect(getHeldTextileShare(burg, "blankets")).toBeGreaterThan(0.9);
  });

  it("spreads the set over the children born, not over arrivals or an edited town", () => {
    const born = town(10, 0.8);
    born.population = 10.1;
    settleHeldTextiles(born, { blankets: { need: 1, bought: 0.8 } });
    expect(getHeldTextileShare(born, "blankets")).toBeCloseTo((0.8 / 1.01) * (95 / 96) + 0.8 / 96, 5);

    const edited = town(10, 0.8);
    edited.population = 100;
    settleHeldTextiles(edited, { blankets: { need: 1, bought: 0.8 } });
    expect(getHeldTextileShare(edited, "blankets")).toBeCloseTo(0.8, 5);
  });
});
