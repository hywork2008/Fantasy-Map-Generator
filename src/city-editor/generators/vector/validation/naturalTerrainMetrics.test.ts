import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { castleSite, groundForm, median, riverClimb, roadGrades, WAY_GRADES } from "./naturalTerrainMetrics";

const square = (half: number): Point[] => [
  [-half, -half],
  [half, -half],
  [half, half],
  [-half, half]
];
const way = (grade: (typeof WAY_GRADES)[number], heightAt: (p: Point) => number) =>
  castleSite(heightAt, square(40), 400)!.detours[WAY_GRADES.indexOf(grade)];

describe("natural terrain metrics", () => {
  it("tells a lone cone from country that runs on past the castle", () => {
    const cone = groundForm(p => 100 - Math.hypot(...p) / 4, [0, 0], 400),
      ridge = groundForm(p => 100 - Math.abs(p[0]) / 4, [0, 0], 400),
      slope = groundForm(p => p[0] / 4, [0, 0], 400);
    expect(cone.radial).toBeGreaterThan(0.95);
    expect(ridge.radial).toBeLessThan(0.6);
    expect(slope.radial).toBeLessThan(0.02);
    expect(slope.lag80).toBeCloseTo(20 / Math.SQRT2, 5);
    expect(slope.ringShare).toBeGreaterThan(cone.ringShare);
  });

  it("finds a way up only where a grade cap can be kept, straight or by winding", () => {
    // A 20% slope on every side: straight at 20%, winding at 15%.
    const cone = (p: Point) => -Math.hypot(...p) / 5;
    expect(way(0.3, cone)).toBeLessThan(1.1);
    expect(way(0.15, cone)).toBeGreaterThan(1.2);
    // A 30 m cliff all round is climbed at no grade; a ramp one lattice row wide (12.5%) opens the way.
    const cliff = (p: Point) => (Math.hypot(...p) < 150 ? 30 : 0),
      ramp = (p: Point) => (Math.abs(p[1]) < 5 && p[0] > 0 ? Math.min(30, Math.max(0, (370 - p[0]) / 8)) : cliff(p));
    expect(way(0.3, cliff)).toBeNull();
    expect(way(0.15, ramp)).not.toBeNull();
    expect(way(0.1, ramp)).toBeNull();
  });

  it("reads the guarded sides and the ground inside the wall", () => {
    const site = castleSite(p => (p[0] > 60 ? 0 : 20 + p[0] / 10), square(40), 400)!;
    expect(site.guardedShare).toBeGreaterThan(0.3);
    expect(site.guardedShare).toBeLessThan(0.7);
    // 8 m across the ward, its outer twentieths left out.
    expect(site.innerReliefMeters).toBeGreaterThan(6);
    expect(site.innerReliefMeters).toBeLessThanOrEqual(8);
    // A curtain that reaches the edge of what is measured has no land around it to read.
    expect(castleSite(() => 0, square(300), 400)).toBeNull();
  });

  it("reads roads by the length over each grade, and rivers by the bed that climbs", () => {
    const road = roadGrades(
      p => (p[0] > 100 ? (p[0] - 100) * 0.2 : 0),
      [
        [0, 0],
        [200, 0]
      ]
    );
    expect(road.lengthMeters).toBeCloseTo(200);
    expect(road.over15Meters).toBeCloseTo(100);
    expect(road.maxGrade).toBeCloseTo(0.2);

    const line: Point[] = [
      [0, 0],
      [200, 0]
    ];
    expect(riverClimb(p => p[0] / 100, line, true)).toBeCloseTo(2);
    expect(riverClimb(p => p[0] / 100, line, false)).toBe(0);
    expect(riverClimb(p => -Math.abs(p[0] - 100) / 100, line, false)).toBeCloseTo(1);
  });

  it("counts a missing way as the longest in a median", () => {
    expect(median([1, null, 3])).toBe(3);
    expect(median([1, 2, 3, null])).toBe(2.5);
    expect(median([1, null, null])).toBeNull();
  });
});
