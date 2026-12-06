import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { type SideJudgedHouse, streetHouseSides } from "./streetHouseSides";

/** A plot-wide neighbour of the given width beside a 6 × 10 m house, its eaves at `top`. */
const beside = (x0: number, x1: number, top: number, y0 = -5, y1 = 5) => ({
  ring: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1]
  ] as Point[],
  top
});

const house = (facingDegrees = 0): SideJudgedHouse => ({
  position: [0, 0],
  facingDegrees,
  width: 6,
  depth: 10,
  base: 0,
  storeyTops: [3, 5.9, 8.6]
});

describe("street house side walls (docs/plan/ce-workhome-exposed-sides.md §3)", () => {
  it("keeps party walls where neighbours of its height stand along both sides", () => {
    expect(streetHouseSides(house(), [beside(-11, -3, 8.6), beside(3.2, 9, 9)])).toBeUndefined();
  });

  it("shows a side with no neighbour from the ground, and over a lower neighbour from the first storey it tops", () => {
    expect(streetHouseSides(house(), [beside(-11, -3, 8.6)])).toEqual({ right: 0 });
    expect(streetHouseSides(house(), [beside(-11, -3, 6.2), beside(3, 9, 3.2)])).toEqual({ left: 2, right: 1 });
  });

  it("shows a side whose neighbour is shallower than the house", () => {
    expect(streetHouseSides(house(), [beside(-11, -3, 8.6), beside(3, 9, 9, -5, 1)])).toEqual({ right: 0 });
  });

  it("turns its sides with the house", () => {
    // Turned a quarter, the model's +X lies along the plan's +Y.
    expect(streetHouseSides(house(90), [beside(-5, 5, 9, 3, 9)])).toEqual({ left: 0 });
  });
});
