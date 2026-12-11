import { describe, expect, it } from "vitest";
import type { State } from "@/extensions/hostTypes";
import { WAR_INTENSITY_MAX } from "./burgDiscontent";
import { enemyArmyPositions, stepWarIntensity, WAR_FRONT_RADIUS, warIntensityCap } from "./warFront";

describe("warFront (docs/plan/war-status-review.md §5.3)", () => {
  const states = [
    { i: 0 },
    { i: 1, diplomacy: ["x", "x", "Enemy", "Enemy"], military: [{ a: 10, x: 0, y: 0 }] },
    {
      i: 2,
      diplomacy: ["x", "Enemy", "x", "x"],
      military: [
        { a: 10, x: 50, y: 0 },
        { a: 0, x: 900, y: 0 }
      ]
    },
    { i: 3, diplomacy: ["x", "Enemy", "x", "x"], military: [{ a: 10, x: 400, y: 0 }] }
  ] as unknown as State[];

  it("counts only the living regiments of enemies that are at war", () => {
    const armies = enemyArmyPositions(states, new Set([1, 2]));
    expect(armies.get(1)).toEqual([{ x: 50, y: 0 }]);
    expect(armies.get(2)).toEqual([{ x: 0, y: 0 }]);
  });

  it("gives front-line towns the full cap and rear towns the rear share", () => {
    const armies = [{ x: 0, y: 0 }];
    expect(warIntensityCap({ x: WAR_FRONT_RADIUS, y: 0 }, armies, 0.3)).toBe(WAR_INTENSITY_MAX);
    expect(warIntensityCap({ x: WAR_FRONT_RADIUS + 1, y: 0 }, armies, 0.3)).toBeCloseTo(WAR_INTENSITY_MAX * 0.3);
    expect(warIntensityCap({ x: 500, y: 0 }, armies, 1)).toBe(WAR_INTENSITY_MAX);
  });

  it("moves a step toward the cap from either side", () => {
    expect(stepWarIntensity(0, 0.75)).toBeCloseTo(0.1);
    expect(stepWarIntensity(0.7, 0.75)).toBe(0.75);
    expect(stepWarIntensity(2.5, 0.75)).toBeCloseTo(2.4);
    expect(stepWarIntensity(0.8, 0.75)).toBe(0.75);
  });
});
