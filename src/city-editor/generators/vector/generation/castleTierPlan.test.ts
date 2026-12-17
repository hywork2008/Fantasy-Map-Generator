import { describe, expect, it } from "vitest";
import { pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import {
  castleTierBoundary,
  castleTierCorridors,
  castleTierLevelAt,
  castleTierRoles,
  castleTierWorks,
  isMultiBranchCastleTiers,
  placeCastleComponents,
  planCastleTiers,
  TIER_CORRIDOR
} from "./castleTierPlan";
import {
  type CastleTier,
  castleTierProblems,
  castleTiersFromEarthworks,
  TIER_MAX_CUT_METERS,
  TIER_MAX_FILL_METERS,
  TIER_STEP_METERS,
  withCastleTierEarthworks
} from "./castleTiers";

const SUMMIT: Point[] = [
  [-20, -20],
  [20, -20],
  [20, 20],
  [-20, 20]
];

/** A rock summit at 300 m, 50 m across, its spur running east at `grade`, its flanks falling 1:1 beyond 8 m. */
const spurGround =
  (grade: number) =>
  ([x, y]: Point): number => {
    if (Math.abs(x) <= 25 && Math.abs(y) <= 25) return 300;
    const along = Math.max(0, x - 25),
      off = Math.max(0, Math.abs(y) - 8);
    return 300 - grade * along - off - (x < -25 ? 200 : 0);
  };

const spine: Point[] = [
  [0, 0],
  [400, 0]
];

const overlaps = (a: Point[], b: Point[], minArea: number) =>
  regionsOverlap([{ outer: a, holes: [] }], [{ outer: b, holes: [] }], minArea);

describe("stepped castle plan (stepped castle P2)", () => {
  it("gives the tiers' roles down the spine (§4.1)", () => {
    expect(castleTierRoles(1)).toEqual(["summit"]);
    expect(castleTierRoles(2)).toEqual(["summit", "lower-ward"]);
    expect(castleTierRoles(3)).toEqual(["summit", "upper-ward", "gate-ward"]);
    expect(castleTierRoles(5)).toEqual(["summit", "upper-ward", "upper-ward", "lower-ward", "gate-ward"]);
    expect(castleTierRoles(7)).toEqual([
      "summit",
      "upper-ward",
      "upper-ward",
      "lower-ward",
      "gate-ward",
      "gate-ward",
      "gate-ward"
    ]);
  });

  it("steps a mountain castle down its spur in tiers a retaining wall apart (§4.2, §4.3, §5.2)", () => {
    const ground = spurGround(0.14),
      plan = planCastleTiers({
        summit: { outline: SUMMIT, levelMeters: 300 },
        spine,
        ground,
        reliefClass: "mountain",
        on: "rock",
        targetAreaM2: 1e9
      });
    expect(plan.tiers.length).toBeGreaterThanOrEqual(3);
    expect(plan.tiers.length).toBeLessThanOrEqual(7);
    expect(plan.tiers[0].role).toBe("summit");
    expect(plan.tiers.at(-1)!.role).toBe("gate-ward");
    for (const link of plan.links) {
      expect(link.touching).toBe(true);
      expect(link.kind).toBe("retaining-wall");
      expect(link.stepMeters).toBeGreaterThanOrEqual(TIER_STEP_METERS.min);
      expect(link.stepMeters).toBeLessThanOrEqual(TIER_STEP_METERS.max);
    }
    // Every floor holds over its ground: no deeper cut, no higher fill than §5.2 allows.
    for (const tier of plan.tiers.slice(1)) {
      for (const p of tier.outline) {
        expect(ground(p) - tier.levelMeters).toBeLessThanOrEqual(TIER_MAX_CUT_METERS.rock + 1e-6);
        expect(tier.levelMeters - ground(p)).toBeLessThanOrEqual(TIER_MAX_FILL_METERS["retaining-wall"] + 1e-6);
      }
      expect(Math.abs(polygonArea(tier.outline))).toBeGreaterThan(150);
    }
    // Saved, they pass the document's check: no overlap, no sliver between them.
    expect(castleTierProblems(withCastleTierEarthworks([], plan.tiers), overlaps)).toEqual([]);
  });

  it("stops at the class's count and climb (§4.2)", () => {
    const base = {
      summit: { outline: SUMMIT, levelMeters: 300 },
      spine,
      ground: spurGround(0.14),
      on: "rock" as const,
      targetAreaM2: 1e9
    };
    const hill = planCastleTiers({ ...base, reliefClass: "hill" });
    expect(hill.tiers.length).toBeLessThanOrEqual(2);
    expect(300 - hill.tiers.at(-1)!.levelMeters).toBeLessThanOrEqual(15);
    // Once the tiers hold the curtain's target area past the class's least count, no more are added.
    const small = planCastleTiers({ ...base, reliefClass: "mountain", targetAreaM2: 100 });
    expect(small.tiers.length).toBe(3);
    expect(small.stop).toBe("area");
  });

  it("joins tiers apart by a corridor where the spine is too steep to hold a floor (§4.2, §7)", () => {
    // A cliff 20 m tall across the spur 60 m out.
    const cliff = ([x, y]: Point) => spurGround(0.1)([x, y]) - (x > 60 ? 20 : 0);
    const plan = planCastleTiers({
      summit: { outline: SUMMIT, levelMeters: 300 },
      spine,
      ground: cliff,
      reliefClass: "mountain",
      on: "rock",
      targetAreaM2: 1e9
    });
    expect(plan.links.some(l => !l.touching && l.kind === "corridor")).toBe(true);
    expect(castleTierProblems(withCastleTierEarthworks([], plan.tiers), overlaps)).toEqual([]);

    // Redesign N3: the corridor is read back from the saved tiers alone (they keep no parent), climbs no steeper than
    // its grade, and its flight of steps and stepped floor run up it between the two tiers.
    const saved = castleTiersFromEarthworks(withCastleTierEarthworks([], plan.tiers)),
      corridors = castleTierCorridors(saved);
    expect(corridors.length).toBeGreaterThan(0);
    const stairs = castleTierWorks(saved, [
      [-1000, -1000],
      [1000, -1000],
      [1000, 1000],
      [-1000, 1000]
    ]).stairs;
    for (const c of corridors) {
      const run = Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1]),
        rise = c.upper.levelMeters - c.lower.levelMeters;
      expect(rise).toBeGreaterThan(0);
      expect(rise / run).toBeLessThanOrEqual(TIER_CORRIDOR.maxGrade + 0.05);
      expect(stairs.some(st => st.fromMeters === c.lower.levelMeters && st.toMeters === c.upper.levelMeters)).toBe(
        true
      );
      const mid: Point = [(c.from[0] + c.to[0]) / 2, (c.from[1] + c.to[1]) / 2],
        level = castleTierLevelAt(saved, mid);
      expect(level).toBeGreaterThan(c.lower.levelMeters);
      expect(level).toBeLessThan(c.upper.levelMeters);
    }
  });

  it("finds where touching tiers meet along part of an edge, not only at shared corners (redesign N3)", () => {
    const tier = (n: number, outline: Point[], levelMeters: number): CastleTier => ({
      id: `t${n}`,
      n,
      role: n ? "lower-ward" : "summit",
      outline,
      levelMeters,
      bed: "levelled"
    });
    // The lower tier's edge x = 20 runs from y = -25 to 25, past the upper tier's from y = -20 to 20: none of the lower
    // tier's corners lies on the upper's outline, yet they meet along 40 m.
    const upper = tier(0, SUMMIT, 300),
      lower = tier(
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

  it("keeps the tiers off water", () => {
    const plan = planCastleTiers({
      summit: { outline: SUMMIT, levelMeters: 300 },
      spine,
      ground: spurGround(0.14),
      blocked: ([x]) => x > 70,
      reliefClass: "mountain",
      on: "rock",
      targetAreaM2: 1e9
    });
    for (const t of plan.tiers.slice(1)) for (const p of t.outline) expect(p[0]).toBeLessThanOrEqual(70 + 1e-6);
  });

  it("places each building on its tier's floor, inside the walls and clear of the others (§6.1)", () => {
    const plan = planCastleTiers({
      summit: { outline: SUMMIT, levelMeters: 300 },
      spine,
      ground: spurGround(0.1),
      reliefClass: "mountain",
      on: "rock",
      targetAreaM2: 1e9
    });
    const components = [
      { id: "keep", kind: "fort.keep-tower.small", widthMeters: 10, depthMeters: 10 },
      { id: "hall", kind: "fort.officers-hall", widthMeters: 14, depthMeters: 8 },
      { id: "barracks", kind: "fort.barracks.small", widthMeters: 14, depthMeters: 7 },
      { id: "well", kind: "fort.well-cistern", widthMeters: 4, depthMeters: 4 },
      { id: "gate", kind: "fort.guard-post", widthMeters: 5, depthMeters: 5 }
    ];
    const { placed, unplaced } = placeCastleComponents(plan.tiers, components, {
      insetMeters: 3.6,
      gapMeters: 1.5,
      spine: plan.spine
    });
    expect(unplaced).toEqual([]);
    const tierOf = (id: string) => plan.tiers[placed.find(p => p.id === id)!.tier];
    expect(tierOf("keep").role).toBe("summit");
    expect(tierOf("hall").role).toBe("summit");
    expect(tierOf("gate").role).toBe("gate-ward");
    for (const p of placed)
      for (const corner of p.footprint) expect(pointInPolygon(corner, plan.tiers[p.tier].outline)).toBe(true);
  });
});

describe("stepped castle plan on one tier", () => {
  it("places every building on the summit of a castle of one tier", () => {
    const tiers = planCastleTiers({
      summit: { outline: SUMMIT, levelMeters: 300 },
      spine,
      ground: spurGround(0.14),
      reliefClass: "hill",
      on: "rock",
      targetAreaM2: 100
    }).tiers;
    expect(tiers).toHaveLength(1);
    const { unplaced, placed } = placeCastleComponents(
      tiers,
      [
        { id: "barracks", kind: "fort.barracks.small", widthMeters: 14, depthMeters: 7 },
        { id: "gate", kind: "fort.guard-post", widthMeters: 5, depthMeters: 5 }
      ],
      { insetMeters: 3.6, gapMeters: 1.5, spine }
    );
    expect(unplaced).toEqual([]);
    expect(placed.every(p => p.tier === 0)).toBe(true);
  });

  it("spreads tiers across opposite/flank slopes and balances buildings across branches (P4b §3.2, §6.1)", () => {
    const summit: Point[] = [
        [-11, -11],
        [11, -11],
        [11, 11],
        [-11, 11]
      ],
      ground = ([x, y]: Point) => 300 - Math.abs(x) * 0.35 - Math.abs(y) * 0.08,
      plan = planCastleTiers({
        summit: { outline: summit, levelMeters: 298 },
        spine: [
          [0, 0],
          [110, 0]
        ],
        flankSpines: [
          [
            [0, 0],
            [-110, 0]
          ]
        ],
        ground,
        reliefClass: "mountain",
        on: "rock",
        targetAreaM2: 3000
      });
    expect(plan.tiers.length).toBeGreaterThanOrEqual(4);
    expect(isMultiBranchCastleTiers(plan.tiers)).toBe(true);
    expect(plan.tiers.some(t => t.branch === "flank-1")).toBe(true);
    expect(plan.tiers.at(-1)!.role).toBe("gate-ward");
    const { placed, unplaced } = placeCastleComponents(
      plan.tiers,
      [
        { id: "keep", kind: "fort.keep-tower.small", widthMeters: 8, depthMeters: 8 },
        { id: "b1", kind: "fort.barracks.small", widthMeters: 8, depthMeters: 5 },
        { id: "b2", kind: "fort.barracks.small", widthMeters: 8, depthMeters: 5 },
        { id: "b3", kind: "fort.barracks.small", widthMeters: 8, depthMeters: 5 },
        { id: "b4", kind: "fort.barracks.small", widthMeters: 8, depthMeters: 5 }
      ],
      { insetMeters: 1.5, gapMeters: 1, spine: plan.spine }
    );
    expect(unplaced).toEqual([]);
    const flankTierNs = new Set(plan.tiers.filter(t => t.branch === "flank-1").map(t => t.n));
    expect(placed.some(p => flankTierNs.has(p.tier))).toBe(true);
  });
});
