import { describe, expect, it } from "vitest";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { ARABLE_MAX_SLOPE, contourAngle, type GroundSlope, steepGround } from "./steepLand";

const square = (half: number) => [
  {
    outer: [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half]
    ] as [number, number][],
    holes: []
  }
];

describe("countryside on natural relief (P8h)", () => {
  it("finds the ground steeper than each limit", () => {
    // Level west of x = 0, a 1 in 4 slope east of it.
    const slope: GroundSlope = ([x]) => ({ x: x > 0 ? 0.25 : 0, y: 0 });
    const [unploughed, ungrazed] = steepGround(slope, square(200), [ARABLE_MAX_SLOPE, 0.35]);
    const area = unploughed.reduce((n, r) => n + regionArea(r), 0);
    expect(area).toBeGreaterThan(200 * 400 * 0.9);
    expect(area).toBeLessThan(200 * 400 * 1.1);
    expect(ungrazed).toHaveLength(0);
  });

  it("turns strips along the contour on a slope, not on level ground", () => {
    const north: GroundSlope = () => ({ x: 0, y: 0.1 });
    const angle = contourAngle(north, [0, 0])!;
    // Along the contour: square to the fall line.
    expect(Math.abs(Math.cos(angle) * 0 + Math.sin(angle) * 0.1)).toBeLessThan(1e-9);
    expect(contourAngle(() => ({ x: 0.01, y: 0 }), [0, 0])).toBeUndefined();
  });
});
