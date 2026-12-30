import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { riverBankWall, riverBankWallScale, riverFrontWall } from "./riverBankWall";

const circle = (r: number, n = 96): Point[] =>
  Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
const length = (line: Point[]) =>
  line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
// A river 40 m wide whose near bank runs 60 m north of the town's centre.
const river: VectorPolygon[] = [
  {
    outer: [
      [-500, 60],
      [500, 60],
      [500, 100],
      [-500, 100]
    ],
    holes: []
  }
];
const domain: VectorPolygon[] = [{ outer: circle(130), holes: [] }];

describe("riverBankWall", () => {
  it("runs from the widest span square down to the near bank and leaves the waterfront open", () => {
    const line = riverBankWall(circle(100), [0, 0], river, 1)!;
    expect(line).toBeDefined();
    const [a, b] = [line[0], line.at(-1)!];
    // The ends are founded out in the river, past the bank by the wall's half width and a metre.
    for (const end of [a, b]) expect(end[1]).toBeCloseTo(62, 5);
    // Square to the river: each run is straight up from the span's ends at x = ±100.
    expect(Math.abs(a[0])).toBeCloseTo(100, 5);
    expect(Math.abs(b[0])).toBeCloseTo(100, 5);
    // The land arc keeps to the side away from the river.
    expect(line.slice(1, -1).every(p => p[1] <= 1e-6)).toBe(true);
    // Shorter than the closed ring: half the circle and two runs to the bank.
    expect(length(line)).toBeLessThan(2 * Math.PI * 100);
  });

  it("is closed along the bank of a river shallow enough to wade, back from the water", () => {
    const front = riverFrontWall(circle(100), [0, 0], river, 1)!;
    // The bank runs at y = 60; the wall stands 10 m and its half width back from it, and nowhere across.
    expect(Math.max(...front.map(p => p[1]))).toBeCloseTo(49, 0);
    expect(Math.min(...front.map(p => p[1]))).toBeCloseTo(-100, 0);
    expect(riverFrontWall(circle(100), [0, 80], river, 1)).toBeUndefined();
  });

  it("is drawn in so it holds no more dry land than the closed outline", () => {
    const scale = riverBankWallScale(k => circle(100 * k), [0, 0], domain, river, 1)!;
    expect(scale).toBeGreaterThan(0.5);
    expect(scale).toBeLessThan(1);
  });

  it("keeps the closed outline when the town holds much of the far bank", () => {
    const narrow: VectorPolygon[] = [
      {
        outer: [
          [-500, 20],
          [500, 20],
          [500, 30],
          [-500, 30]
        ],
        holes: []
      }
    ];
    expect(riverBankWallScale(k => circle(100 * k), [0, 0], domain, narrow, 1)).toBeUndefined();
  });

  it("closes the fork of two rivers with one land arc, each end square to its own river", () => {
    // A second river, 40 m wide, whose near bank runs 60 m east of the centre (burg 190 of world-20261205).
    const fork: VectorPolygon[] = [
      ...river,
      {
        outer: [
          [60, -500],
          [100, -500],
          [100, 60],
          [60, 60]
        ],
        holes: []
      }
    ];
    const line = riverBankWall(circle(100), [0, 0], fork, 1)!;
    expect(line).toBeDefined();
    const [a, b] = [line[0], line.at(-1)!].sort((p, q) => p[0] - q[0]);
    // One end runs north into the first river from the span's west end, the other east into the second.
    expect(a[0]).toBeCloseTo(-100, 5);
    expect(a[1]).toBeCloseTo(62, 5);
    expect(b[0]).toBeCloseTo(62, 5);
    expect(b[1]).toBeCloseTo(-100, 5);
    // The land arc keeps to the south-west, away from both rivers.
    expect(line.slice(1, -1).every(p => p[0] <= 1e-6 && p[1] <= 1e-6)).toBe(true);
  });

  it("leaves an outline clear of the river alone", () => {
    expect(riverBankWallScale(k => circle(50 * k), [0, 0], domain, river, 1)).toBeUndefined();
  });
});
