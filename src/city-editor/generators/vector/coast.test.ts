import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { SEA_LEVEL_METERS, SHORE_FREEBOARD_METERS, vectorCoast } from "./coast";

// The sea west of x = 0; the land rising east at 1 in 10.
const sea = {
  outer: [
    [-2000, -2000],
    [0, -2000],
    [0, 2000],
    [-2000, 2000]
  ] as Point[],
  holes: []
};
const natural = ([x]: Point) => 20 + 0.1 * x;
const quay = {
  outer: [
    [-6, 0],
    [20, 0],
    [20, 20],
    [-6, 20]
  ] as Point[],
  holes: []
};

describe("the sea on natural relief (P8i-2)", () => {
  const coast = vectorCoast([{ level: SEA_LEVEL_METERS, polygons: [sea] }], [quay])!;
  const ground = (p: Point) => coast.shape(p, natural(p));

  it("lies level, the land coming down to it", () => {
    expect(coast.waterAt([-50, 500])).toBe(SEA_LEVEL_METERS);
    expect(coast.waterAt([-1500, 500])).toBe(SEA_LEVEL_METERS);
    expect(coast.waterAt([50, 500])).toBeNull();
    // A bed under the water, near the shore and far out.
    expect(ground([-10, 500])).toBeLessThan(SEA_LEVEL_METERS - 1);
    expect(ground([-1500, 500])).toBeLessThan(SEA_LEVEL_METERS - 1);
    // The shore just over the water; the land as it was further in.
    expect(ground([0.5, 500])).toBeCloseTo(SEA_LEVEL_METERS + SHORE_FREEBOARD_METERS, 0);
    expect(ground([400, 500])).toBeCloseTo(natural([400, 500]), 6);
  });

  it("keeps a quay level at the shore, out over the water too", () => {
    for (const p of [
      [-5, 10],
      [10, 10],
      [19, 19]
    ] as Point[])
      expect(ground(p)).toBeCloseTo(SEA_LEVEL_METERS + SHORE_FREEBOARD_METERS, 6);
  });

  it("preserves land cliffs untouched when easeLand is false (heightmap-level mode)", () => {
    const cliffCoast = vectorCoast([{ level: 0, polygons: [sea] }], [], { easeLand: false })!;
    const steepLand = ([x]: Point) => (x >= 0 ? 85 + 0.2 * x : -5);
    expect(cliffCoast.waterAt([-10, 0])).toBe(0);
    expect(cliffCoast.waterAt([1, 0])).toBeNull();
    expect(cliffCoast.shape([-20, 0], steepLand([-20, 0]))).toBeLessThan(0);
    expect(cliffCoast.shape([1, 0], steepLand([1, 0]))).toBeCloseTo(85.2, 6);
    expect(cliffCoast.shape([10, 0], steepLand([10, 0]))).toBeCloseTo(87, 6);
  });
});
