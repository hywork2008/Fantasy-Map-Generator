import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { fitWallToGround, WALL_STEEP_GROUND, type WallGround } from "./wallTerrain";

const square = (half: number): Point[] => [
  [-half, -half],
  [half, -half],
  [half, half],
  [-half, half]
];
const ground = (heightAt: (p: Point) => number): WallGround => ({
  heightAt,
  slopeAt: ([x, y]) =>
    Math.hypot(heightAt([x + 1, y]) - heightAt([x - 1, y]), heightAt([x, y + 1]) - heightAt([x, y - 1])) / 2
});
/** Length of the closed line where it climbs ground steeper than WALL_STEEP_GROUND at a slant. */
function slanting(line: Point[], g: WallGround) {
  let total = 0;
  for (let i = 0; i < line.length; i++) {
    const a = line[i],
      b = line[(i + 1) % line.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let k = 0; k < n; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n],
        q: Point = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n],
        d = Math.hypot(q[0] - p[0], q[1] - p[1]),
        climb = Math.abs(g.heightAt(q) - g.heightAt(p)) / d,
        s = g.slopeAt([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      if (s > WALL_STEEP_GROUND && climb > 0.12 && climb < s * 0.94) total += d;
    }
  }
  return total;
}

describe("town wall line on natural relief (§6.5)", () => {
  it("leaves the outline alone where no ground is steep", () => {
    const ring = square(200);
    expect(
      fitWallToGround(
        ring,
        [0, 0],
        ground(([x]) => 0.2 * x)
      )
    ).toBe(ring);
  });

  it("keeps to the contour on a steep valley side instead of slanting across it", () => {
    // A valley along the y axis: level floor within 60 m of it, 50% sides beyond; the square is turned 45° so its
    // sides cross the valley sides at a slant.
    const g = ground(([x]) => 0.5 * Math.max(0, Math.abs(x) - 60)),
      ring = square(200).map(([x, y]): Point => [(x - y) * Math.SQRT1_2, (x + y) * Math.SQRT1_2]),
      line = fitWallToGround(ring, [0, 0], g);
    expect(line).not.toBe(ring);
    expect(slanting(line, g)).toBeLessThan(slanting(ring, g) * 0.3);
  });

  it("keeps to the top edge of a cliff just outside the outline", () => {
    // A 30 m cliff (100%) from x = 170 to x = 200 falling east: the square's east side stands on its face.
    const g = ground(([x]) => (x < 170 ? 30 : x > 200 ? 0 : 200 - x)),
      line = fitWallToGround(square(190), [0, 0], g),
      east = line.filter(p => p[0] > 100 && Math.abs(p[1]) < 120);
    expect(east.length).toBeGreaterThan(0);
    for (const p of east) expect(p[0]).toBeLessThanOrEqual(171);
  });
});
