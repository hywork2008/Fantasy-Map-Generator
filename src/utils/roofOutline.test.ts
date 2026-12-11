import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { isRoofOutlineConvex, roofOutline } from "./roofOutline";

const area = (ring: readonly Point[]) =>
  Math.abs(
    ring.reduce((sum, a, i) => sum + a[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * a[1], 0)
  ) / 2;

describe("roofOutline", () => {
  it("removes a 1 cm grid jog that made a rectangle concave", () => {
    // A 6 x 10 m house whose front wall steps in by 1 cm halfway along.
    const jogged: Point[] = [
      [0, 0],
      [6, 0],
      [6, 10],
      [3, 10],
      [3, 9.99],
      [0, 9.99]
    ];
    expect(isRoofOutlineConvex(jogged)).toBe(true);
    const outline = roofOutline(jogged);
    expect(outline).toHaveLength(4);
    expect(area(outline)).toBeCloseTo(area(jogged), 0);
    // Real corners stay where they were drawn.
    expect(outline).toContainEqual([0, 0]);
    expect(outline).toContainEqual([6, 0]);
  });

  it("drops a slight kink in a straight wall and keeps the orientation of the input", () => {
    const kinked: Point[] = [
      [0, 0],
      [4, 0.2],
      [8, 0],
      [8, 5],
      [0, 5]
    ].reverse() as Point[];
    const outline = roofOutline(kinked);
    expect(outline).toHaveLength(4);
    const signed = (r: readonly Point[]) =>
      r.reduce((sum, a, i) => sum + a[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * a[1], 0);
    expect(Math.sign(signed(outline))).toBe(Math.sign(signed(kinked)));
  });

  it("keeps skewed quadrilaterals, real L-shapes and many-cornered outlines as drawn", () => {
    const skewed: Point[] = [
      [0, 0],
      [5, 0],
      [7, 9],
      [-1, 8]
    ];
    expect(roofOutline(skewed)).toEqual(skewed);
    const ell: Point[] = [
      [0, 0],
      [8, 0],
      [8, 4],
      [4, 4],
      [4, 8],
      [0, 8]
    ];
    expect(roofOutline(ell)).toEqual(ell);
    expect(isRoofOutlineConvex(ell)).toBe(false);
    const circle = Array.from({ length: 36 }, (_, i) => [Math.cos(i / 5.73), Math.sin(i / 5.73)] as Point);
    expect(roofOutline(circle)).toEqual(circle);
  });

  it("does not depend on where the ring starts", () => {
    const jogged: Point[] = [
      [0, 0],
      [6, 0],
      [6, 10],
      [3, 10],
      [3, 9.99],
      [0, 9.99]
    ];
    const key = (r: Point[]) =>
      r
        .map(p => p.map(v => v.toFixed(4)).join(","))
        .sort()
        .join(";");
    const expected = key(roofOutline(jogged));
    for (let k = 1; k < jogged.length; k++)
      expect(key(roofOutline([...jogged.slice(k), ...jogged.slice(0, k)]))).toBe(expected);
  });
});
