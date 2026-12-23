import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import {
  castleTierBoundary,
  castleTierCorridors,
  castleTierLevelAt,
  castleTierWorks,
  placeCastleComponents,
  TIER_CORRIDOR
} from "./castleTierPlan";
import type { CastleTier, CastleTierRole } from "./castleTiers";

const SUMMIT: Point[] = [
  [-20, -20],
  [20, -20],
  [20, 20],
  [-20, 20]
];
const spine: Point[] = [
  [0, 0],
  [400, 0]
];

/** A tier over `x0`–`x1`, 40 m wide. */
const tier = (n: number, role: CastleTierRole, [x0, x1]: [number, number], levelMeters: number): CastleTier => ({
  id: `t${n}`,
  n,
  role,
  outline: [
    [x0, -20],
    [x1, -20],
    [x1, 20],
    [x0, 20]
  ],
  levelMeters,
  bed: "levelled"
});

describe("stepped castle on its tiers (stepped castle P2)", () => {
  it("joins tiers apart by a corridor with steps (§4.2, §7)", () => {
    const tiers = [tier(0, "summit", [-20, 20], 300), tier(1, "gate-ward", [45, 85], 288)],
      corridors = castleTierCorridors(tiers),
      { stairs } = castleTierWorks(tiers, [
        [-1000, -1000],
        [1000, -1000],
        [1000, 1000],
        [-1000, 1000]
      ]);
    expect(corridors).toHaveLength(1);
    const [c] = corridors,
      run = Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1]);
    expect((c.upper.levelMeters - c.lower.levelMeters) / run).toBeLessThanOrEqual(TIER_CORRIDOR.maxGrade + 0.05);
    expect(stairs.some(s => s.fromMeters === 288 && s.toMeters === 300)).toBe(true);
    const level = castleTierLevelAt(tiers, [(c.from[0] + c.to[0]) / 2, (c.from[1] + c.to[1]) / 2]);
    expect(level).toBeGreaterThan(288);
    expect(level).toBeLessThan(300);
  });

  it("finds where touching tiers meet along part of an edge, not only at shared corners (redesign N3)", () => {
    const flat = (n: number, outline: Point[], levelMeters: number): CastleTier => ({
      id: `t${n}`,
      n,
      role: n ? "lower-ward" : "summit",
      outline,
      levelMeters,
      bed: "levelled"
    });
    // The lower tier's edge x = 20 runs from y = -25 to 25, past the upper tier's from y = -20 to 20: none of the lower
    // tier's corners lies on the upper's outline, yet they meet along 40 m.
    const upper = flat(0, SUMMIT, 300),
      lower = flat(
        1,
        [
          [20, -25],
          [20, 25],
          [30, 25],
          [30, -25]
        ],
        295
      );
    const edge = castleTierBoundary(upper, lower)!;
    expect(edge).toBeDefined();
    expect(Math.hypot(edge.at(-1)![0] - edge[0][0], edge.at(-1)![1] - edge[0][1])).toBeCloseTo(40, 0);
  });

  it("places each building on its tier's floor, inside the walls and clear of the others (§6.1)", () => {
    const tiers = [
        tier(0, "summit", [-20, 20], 300),
        tier(1, "upper-ward", [20, 60], 295),
        tier(2, "gate-ward", [60, 95], 290)
      ],
      { placed, unplaced } = placeCastleComponents(
        tiers,
        [
          { id: "keep", kind: "fort.keep-tower.small", widthMeters: 10, depthMeters: 10 },
          { id: "hall", kind: "fort.officers-hall", widthMeters: 14, depthMeters: 8 },
          { id: "barracks", kind: "fort.barracks.small", widthMeters: 14, depthMeters: 7 },
          { id: "well", kind: "fort.well-cistern", widthMeters: 4, depthMeters: 4 },
          { id: "gate", kind: "fort.guard-post", widthMeters: 5, depthMeters: 5 }
        ],
        { insetMeters: 3.6, gapMeters: 1.5, spine }
      ),
      tierOf = (id: string) => tiers[placed.find(p => p.id === id)!.tier];
    expect(unplaced).toEqual([]);
    expect([tierOf("keep").role, tierOf("hall").role, tierOf("gate").role]).toEqual(["summit", "summit", "gate-ward"]);
    for (const p of placed)
      for (const corner of p.footprint) expect(pointInPolygon(corner, tiers[p.tier].outline)).toBe(true);
  });
});
