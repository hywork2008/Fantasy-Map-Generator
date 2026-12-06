import { describe, expect, it } from "vitest";
import type { StructureMassing } from "@/city-editor/types/contracts/structureMassing";
import type { Point } from "@/city-editor/types/primitives";
import { foundationUnder, steppedWallRun, WALK_MAX_GRADE } from "./wallRelief";

const curtain: StructureMassing = {
  id: "wall:w:0",
  kind: "wall",
  material: "stone",
  centerline: [
    [0, 0],
    [140, 0]
  ],
  widthMeters: 2.4,
  heightMeters: 8,
  baseElevationMeters: 0,
  roof: "none",
  parapet: "outer",
  parapetMeters: 1,
  parapetWidthMeters: 0.5,
  spire: false
};

describe("town walls on relief (natural relief §5.4)", () => {
  it("steps the walk up a steep slope, never below the curtain's height", () => {
    const ground = (p: Point) => p[0] * 0.3;
    const run = steppedWallRun(curtain, [[70, 1]], ground);
    expect(run.parts.length).toBeGreaterThan(2);
    // The tower is one of the breaks; the rest stand at buttresses.
    expect(run.buttresses.length).toBe(run.parts.length - 2);
    for (const part of run.parts) {
      const line = part.centerline!,
        top = part.topElevationsMeters!;
      for (let i = 0; i < line.length; i++) expect(top[i]).toBeGreaterThanOrEqual(ground(line[i]) + 8 - 1e-6);
      for (let i = 1; i < line.length; i++)
        expect(Math.abs(top[i] - top[i - 1]) / (line[i][0] - line[i - 1][0])).toBeLessThanOrEqual(
          WALK_MAX_GRADE + 1e-9
        );
    }
  });

  it("keeps one run on gentle ground", () => {
    const run = steppedWallRun(curtain, [], p => p[0] * 0.05);
    expect(run.parts).toHaveLength(1);
    expect(run.buttresses).toHaveLength(0);
  });

  it("takes a tower's foundation down to its lowest ground", () => {
    const tower: StructureMassing = {
      ...curtain,
      id: "tower-w-1",
      kind: "tower",
      centerline: undefined,
      footprint: [
        [0, 0],
        [4, 0],
        [4, 4]
      ],
      baseElevationMeters: 3
    };
    expect(foundationUnder(tower, 1.2)).toMatchObject({ id: "tower-w-1:foundation", baseElevationMeters: 1.2 });
    expect(foundationUnder(tower, 1.2)!.heightMeters).toBeCloseTo(1.8);
    expect(foundationUnder(tower, 3)).toBeUndefined();
  });
});
