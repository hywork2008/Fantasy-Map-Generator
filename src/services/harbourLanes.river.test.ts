import { describe, expect, it } from "vitest";
import { riverLaneGeometry } from "./harbourLanes";
import { catmullRomRiverCubics, evaluateRiverCubic } from "./riverCurveGeometry";

// A bending river: the lane's control points are its centreline points, plus each quay and its
// projection on the chord (alongRiverToBurg in src/generators/routes/riverRoutes.ts).
const centre: [number, number, number][] = [
  [0, 0, 1],
  [10, 4, 2],
  [20, 0, 3],
  [30, 4, 4],
  [40, 0, 5]
];
const cubics = catmullRomRiverCubics(
  centre.map(p => [p[0], p[1]] as const),
  0.1
)!;
const centrelines = new Map([[7, { points: centre, cubics }]]);

function distanceToCurve(p: readonly number[]) {
  let best = Infinity;
  for (const c of cubics)
    for (let s = 0; s <= 2000; s++) {
      const [x, y] = evaluateRiverCubic(c, s / 2000).point;
      best = Math.min(best, Math.hypot(x - p[0], y - p[1]));
    }
  return best;
}

describe("riverLaneGeometry", () => {
  it("follows the river's centreline curve between the quays", () => {
    const lane = riverLaneGeometry(
      [
        [5, 3, 1],
        [5, 2, 1],
        [10, 4, 2],
        [20, 0, 3],
        [30, 4, 4],
        [35, 2, 4],
        [35, 3, 4]
      ],
      centrelines,
      0.5,
      2
    )!;
    expect(lane[0]).toEqual([5, 3, 1]);
    expect(lane.at(-1)).toEqual([35, 3, 4]);
    // Every point but the quays lies on the curve, not on the chords between centreline points.
    for (const p of lane.slice(1, -1)) expect(distanceToCurve(p)).toBeLessThan(5e-3);
    expect(lane.length).toBeGreaterThan(40);
  });

  it("starts on the lane's first reach when the quay stands beside it", () => {
    const lane = riverLaneGeometry(
      [
        [15, 3, 2],
        [10, 4, 2],
        [20, 0, 3],
        [30, 4, 4],
        [30, 5, 4]
      ],
      centrelines,
      0.5,
      2
    )!;
    // No hairpin back to the centreline point at x = 10: the lane runs on downstream from x ≈ 15.
    expect(lane[1][0]).toBeGreaterThan(13);
    for (let i = 2; i < lane.length - 1; i++) expect(lane[i][0]).toBeGreaterThanOrEqual(lane[i - 1][0] - 1e-9);
    for (const p of lane.slice(1, -1)) expect(distanceToCurve(p)).toBeLessThan(5e-3);
  });

  it("is not laid when a quay stands off the curve the lane follows", () => {
    expect(
      riverLaneGeometry(
        [
          [5, 3, 1],
          [5, 2, 1],
          [10, 4, 2],
          [20, 0, 3],
          [30, 12, 4]
        ],
        centrelines,
        0.5,
        2
      )
    ).toBeNull();
  });
});
