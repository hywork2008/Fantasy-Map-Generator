import { describe, expect, it } from "vitest";
import {
  crownRadius,
  type ForestDensity,
  fittingCrown,
  planCrownRadius,
  standGrowth,
  standTree,
  treeHeightScale,
  trunkTest
} from "./forestStand";

describe("how a wood stands", () => {
  it("keeps the crowns and heights of the thinner woods", () => {
    for (const density of ["sparse", "standard"] as const) {
      expect([0, 1].map(roll => crownRadius(density, "european_beech", roll))).toEqual([2.7, 4]);
      expect([0, 1].map(roll => planCrownRadius(density, "european_beech", roll))).toEqual([3.5, 5]);
      expect(treeHeightScale(density, "norway_spruce", 3, 0.5)).toBeCloseTo(1);
      expect(treeHeightScale(density, "european_beech", 3, 0.5, 3.2)).toBeCloseTo(0.96);
      expect(standGrowth(density, ["european_beech"])).toBe(1);
      // A crown that does not fit is left out.
      expect(fittingCrown(density, 3, 3.09)).toBeUndefined();
    }
  });

  it("closes the crowns of a dense wood, alike on the plan and in 3D, and grows the trees with them", () => {
    for (const roll of [0, 0.5, 1])
      expect(planCrownRadius("dense", "european_beech", roll)).toBe(crownRadius("dense", "european_beech", roll));
    const radius = crownRadius("dense", "european_beech", 0.5);
    expect(2 * radius).toBeCloseTo(10.8);
    expect(10 * treeHeightScale("dense", "garden_parkland", radius, 0.5)).toBeCloseTo(16, 0);
    // Conifers stay slender instead of growing as broad as they are high.
    const spruce = 10 * treeHeightScale("dense", "norway_spruce", radius, 0.5);
    expect(spruce / radius).toBeCloseTo(3.6);
  });

  it("leaves low trees and those of dry country as they are, however dense", () => {
    for (const species of ["saxaul", "olive", "date_palm", "rowan"] as const) {
      expect(crownRadius("dense", species, 1)).toBe(4);
      expect(planCrownRadius("dense", species, 1)).toBe(5);
      expect(standGrowth("dense", [species])).toBe(1);
    }
  });

  it("lets a tree at the edge of a dense wood stay small instead of leaving it out", () => {
    expect(fittingCrown("dense", 5, 9)).toBe(5);
    expect(fittingCrown("dense", 5, 3)).toBeCloseTo(2.9);
    expect(fittingCrown("dense", 5, 2)).toBeUndefined();
  });

  it("finds the trunks that the trees are planted at", () => {
    const seed = "trunks",
      inTrunk = (density: ForestDensity, x: number, y: number) => trunkTest(seed, density)(x, y, 0.5);
    for (let gx = -3; gx < 3; gx++) {
      const { point } = standTree(seed, "dense", gx, 2)!;
      expect(inTrunk("dense", point[0] + 0.9, point[1])).toBe(true);
      expect(inTrunk("dense", point[0] + 1.2, point[1])).toBe(false);
    }
  });

  it("spreads the cherry half as wide again, and only gives up that much at the wood's edge", () => {
    for (const roll of [0, 0.5, 1])
      expect(crownRadius("standard", "edo_higan_cherry", roll)).toBeCloseTo(
        crownRadius("standard", "european_beech", roll) * 1.5
      );
    expect(fittingCrown("standard", 4.5, 3.6, "edo_higan_cherry")).toBeCloseTo(3.5);
    expect(fittingCrown("standard", 4.5, 2.9, "edo_higan_cherry")).toBeUndefined();
    expect(crownRadius("dense", "edo_higan_cherry", 1)).toBe(7.5);
  });
});
