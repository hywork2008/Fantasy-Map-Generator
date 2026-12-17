import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { type CastleOutpostSearchInput, planCastleOutposts } from "./castleOutposts";
import {
  CASTLE_OUTPOST_WALL_SHARE,
  castleOutpostKit,
  castleOutpostWorks,
  routeCrossesOutpost,
  steppedWallRuns
} from "./castleOutpostWorks";

/** A road down a 15% fall along a hillside that rises 60% to its left, as in `castleOutposts.test.ts`. */
const hillside: CastleOutpostSearchInput = {
  route: [
    [0, 0],
    [300, 0]
  ],
  ground: ([x, y]) => 100 - 0.15 * x + 0.6 * y,
  blocked: () => false,
  obstacles: [],
  roads: [],
  worksEndMeters: 0
};
const WALL = { material: "stone" as const, heightMeters: 9, thicknessMeters: 2.9 };

describe("castle outposts drawn (scattered castle N4-3)", () => {
  it("steps a wing wall down the ground, each stretch on its lowest ground", () => {
    const line = Array.from({ length: 10 }, (_, i): Point => [0, i]),
      ground = ([, y]: Point) => -0.8 * y,
      runs = steppedWallRuns(line, ground);
    expect(runs.length).toBeGreaterThan(1);
    for (const run of runs) {
      const heights = run.line.map(ground);
      expect(run.base).toBeCloseTo(Math.min(...heights));
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1.2 + 1e-9);
    }
    // Neighbouring stretches meet.
    for (let i = 1; i < runs.length; i++) expect(runs[i].line[0]).toEqual(runs[i - 1].line.at(-1));
  });

  it("lays each gate across the road with its wings, each ward round it with a gate where it comes in and goes out", () => {
    const outposts = planCastleOutposts(hillside, "mountain");
    expect(outposts.some(o => o.kind === "gate")).toBe(true);
    for (const outpost of outposts) {
      const works = castleOutpostWorks(outpost, hillside, { wallThicknessMeters: 2 });
      expect(works.orphan).toBe(false);
      if (outpost.kind === "gate") {
        expect(works.gates).toHaveLength(1);
        // Its passage on the road, its wall across it.
        expect(Math.abs(works.gates[0].at[1])).toBeLessThan(1e-6);
        expect(Math.abs(works.gates[0].along[0])).toBeLessThan(1e-6);
        // Wings either side, stepping with the ground, never above it.
        expect(works.walls.some(w => w.line.some(p => p[1] > 3))).toBe(true);
        expect(works.walls.some(w => w.line.some(p => p[1] < -3))).toBe(true);
        for (const w of works.walls)
          for (const p of w.line) expect(w.baseMeters).toBeLessThanOrEqual(hillside.ground(p) + 1e-6);
      }
      if (outpost.kind === "ward") {
        expect(works.gates).toHaveLength(2);
        for (const g of works.gates) expect(Math.abs(g.at[1])).toBeLessThan(1e-6);
        // Its wall in two runs between the gates, on its floor.
        expect(works.walls).toHaveLength(2);
        for (const w of works.walls) for (const p of w.line) expect(pointInPolygon(p, outpost.outline)).toBe(true);
        // Each stretch's skirt reaches the ground beside the floor (N4-4).
        for (const w of works.walls) expect(w.skirtsMeters).toHaveLength(w.line.length - 1);
      }
      if (outpost.kind === "tower") expect(works.towers).toHaveLength(1);

      const { input, baseMeters } = castleOutpostKit(works, WALL);
      expect(baseMeters).toBe(outpost.levelMeters);
      expect(input.id).toBe(`feature:castle:outpost:${outpost.k}`);
      for (const w of input.walls) {
        expect(w.heightMeters).toBeCloseTo(WALL.heightMeters * CASTLE_OUTPOST_WALL_SHARE);
        expect(w.material).toBe("stone");
      }
    }
  });

  it("leaves out an outpost's gates once the road no longer crosses its floor (§6)", () => {
    const [outpost] = planCastleOutposts(hillside, "mountain").filter(o => o.kind !== "tower"),
      moved: CastleOutpostSearchInput = {
        ...hillside,
        route: [
          [0, -40],
          [300, -40]
        ]
      };
    expect(routeCrossesOutpost(hillside.route, outpost.outline)).toBe(true);
    expect(routeCrossesOutpost(moved.route, outpost.outline)).toBe(false);
    const works = castleOutpostWorks(outpost, moved, { wallThicknessMeters: 2 });
    expect(works.orphan).toBe(true);
    expect(works.gates).toEqual([]);
  });
});
