import { expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { readFortLand } from "./fortLand";

it("finds the same lattice points in the water as a test of every point does", () => {
  const extent = 200;
  // Uneven rings with corners on lattice rows and columns, a hole, and one that runs out of the frame.
  const ring = (cx: number, cy: number, radius: number): Point[] =>
    Array.from({ length: 24 }, (_, i) => {
      const angle = (i / 24) * 2 * Math.PI,
        r = radius * (i % 3 ? 1 : 0.55);
      return [Math.round((cx + r * Math.cos(angle)) / 5) * 5 + (i % 4 ? 0 : 1.3), cy + r * Math.sin(angle)];
    });
  const water = [
    { outer: ring(-30, 10, 60), holes: [ring(-30, 10, 20)] },
    { outer: ring(85, -70, 45), holes: [] }
  ];
  const land = readFortLand(
    () => 0,
    () => false,
    extent,
    water
  );

  let wet = 0;
  for (let r = 0; r < land.n; r++)
    for (let q = 0; q < land.n; q++) {
      const p: Point = [-land.half + q * land.step, -land.half + r * land.step];
      if (!water.some(w => pointInPolygon(p, w.outer) && !w.holes.some(hole => pointInPolygon(p, hole)))) continue;
      wet++;
      expect(land.shore[r * land.n + q], `${p}`).toBe(0);
    }
  expect(wet).toBeGreaterThan(200);
  // The hole is dry land, as far from water as its distance to the shore.
  const middle = Math.round((10 + land.half) / land.step) * land.n + Math.round((-30 + land.half) / land.step);
  expect(land.shore[middle]).toBeGreaterThan(5);
});
