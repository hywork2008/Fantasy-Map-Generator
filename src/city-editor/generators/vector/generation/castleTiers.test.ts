import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import {
  type CastleTier,
  castleTierId,
  castleTiersFromEarthworks,
  foundationHeightMeters,
  parseCastleTierId,
  splitTierRange,
  TIER_MAX_CUT_METERS,
  TIER_MAX_FILL_METERS,
  tierFloor,
  tierStepKind,
  withCastleTierEarthworks
} from "./castleTiers";

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1]
];

function tier(n: number, role: CastleTier["role"], outline: Point[], levelMeters: number, bed: CastleTier["bed"]) {
  return { id: castleTierId(n, role), n, role, outline, levelMeters, bed };
}

describe("stepped castle tiers (stepped castle P1)", () => {
  it("sets a tier's floor within the cut and fill its ground allows (§5.2)", () => {
    expect(tierFloor({ low: 100, high: 101 }, "rock")).toEqual({ levelMeters: 100.5, bed: "levelled" });
    // Rock takes an 8 m cut, a retaining wall 10 m of fill: 18 m of ground at most, and exactly at the limits.
    expect(tierFloor({ low: 100, high: 118 }, "rock")?.levelMeters).toBe(110);
    expect(tierFloor({ low: 100, high: 118.5 }, "rock")).toBeUndefined();
    // Soft ground takes only a 3 m cut.
    expect(tierFloor({ low: 100, high: 115 }, "soft")).toBeUndefined();
    // Cut and fill even at the ground's middle: the floor is cut into the rock, levelled on soft ground.
    expect(tierFloor({ low: 100, high: 115 }, "rock")).toEqual({ levelMeters: 107.5, bed: "rock-cut" });
    expect(tierFloor({ low: 100, high: 104 }, "soft")).toEqual({ levelMeters: 102, bed: "levelled" });
    // Past the deepest cut the floor rises, and the fill under it makes a podium.
    expect(tierFloor({ low: 100, high: 117 }, "rock")).toEqual({ levelMeters: 109, bed: "podium" });
    expect(tierFloor({ low: 100, high: 112 }, "soft")).toEqual({ levelMeters: 109, bed: "podium" });
    expect(tierFloor({ low: 104, high: 104 }, "soft")).toEqual({ levelMeters: 104, bed: "levelled" });
  });

  it("splits ground too high for one floor into tiers a retaining wall apart (§4.2, §5.2)", () => {
    expect(splitTierRange({ low: 100, high: 110 }, "rock")).toHaveLength(1);
    for (const on of ["rock", "soft"] as const) {
      const bands = splitTierRange({ low: 100, high: 160 }, on);
      expect(bands).toHaveLength(5);
      expect(bands[0].high).toBe(160);
      expect(bands.at(-1)!.low).toBeCloseTo(100, 9);
      for (const [i, b] of bands.entries()) {
        expect(b.high - b.levelMeters).toBeLessThanOrEqual(TIER_MAX_CUT_METERS[on] + 1e-9);
        expect(b.levelMeters - b.low).toBeLessThanOrEqual(TIER_MAX_FILL_METERS["retaining-wall"] + 1e-9);
        if (i) expect(tierStepKind(bands[i - 1].levelMeters - b.levelMeters)).toBe("retaining-wall");
      }
    }
  });

  it("tells how adjacent tiers meet (§4.2, §7)", () => {
    expect(tierStepKind(2)).toBe("merge");
    expect(tierStepKind(2.5)).toBe("retaining-wall");
    expect(tierStepKind(-12)).toBe("retaining-wall");
    expect(tierStepKind(12.1)).toBe("corridor");
    expect(tierStepKind(40)).toBe("corridor");
    expect(tierStepKind(41)).toBe("too-high");
  });

  it("measures a part's foundation from its floor to the lowest ground at its foot", () => {
    expect(foundationHeightMeters(110, [104, 108, Number.NaN])).toBe(6);
    expect(foundationHeightMeters(110, [111, 112])).toBe(0);
    expect(foundationHeightMeters(110, [])).toBe(0);
  });

  it("reads a tier's order and role from its id (§5.4)", () => {
    expect(parseCastleTierId("feature:castle:tier:3:gate-ward")).toEqual({ n: 3, role: "gate-ward" });
    expect(parseCastleTierId("feature:castle:tier:x:summit")).toBeUndefined();
    expect(parseCastleTierId("feature:castle:tier:1:keep")).toBeUndefined();
    expect(parseCastleTierId("feature:castle:platform")).toBeUndefined();
  });

  it("saves the tiers as platforms from the bottom up, and loads them back (§5.4)", () => {
    const summit = tier(0, "summit", rect(0, 0, 40, 30), 120, "rock-cut"),
      lower = tier(1, "lower-ward", rect(-40, 0, 0, 30), 110, "podium"),
      gateWard = tier(2, "gate-ward", rect(-60, 5, -45, 20), 95, "levelled"),
      other: VectorEarthwork = {
        kind: "ditch",
        id: "feature:castle:ditch",
        ownerId: "feature:castle",
        line: [
          [100, 0],
          [100, 50]
        ],
        closed: false,
        widthMeters: 6,
        floorMeters: 96,
        floorWidthMeters: 2
      },
      stale: VectorEarthwork = {
        kind: "platform",
        id: castleTierId(0, "summit"),
        ownerId: "feature:castle",
        outline: rect(0, 0, 10, 10),
        levelMeters: 99,
        edge: "cliff",
        runMeters: 0
      };
    const earthworks = withCastleTierEarthworks([other, stale], [summit, gateWard, lower], t =>
      t.role === "gate-ward" ? { edge: "slope", runMeters: 8 } : { edge: "cliff" }
    );
    expect(earthworks.map(w => w.id)).toEqual([
      other.id,
      castleTierId(2, "gate-ward"),
      castleTierId(1, "lower-ward"),
      castleTierId(0, "summit")
    ]);
    expect(earthworks.map(w => (w.kind === "platform" ? w.face : undefined))).toEqual([
      undefined,
      "earth",
      "masonry",
      "rock"
    ]);

    const doc = createVectorDocument("tiers", 600);
    doc.environment = {
      features: {},
      hidden: [],
      relief: { version: 1, source: "settings", seed: 1, parts: [{ kind: "offset", meters: 100 }], earthworks }
    };
    expect(validateVectorDocument(doc).filter(e => e.includes("relief"))).toEqual([]);
    const loaded = JSON.parse(JSON.stringify(doc)) as typeof doc;
    expect(validateVectorDocument(loaded).filter(e => e.includes("relief"))).toEqual([]);
    expect(castleTiersFromEarthworks(loaded.environment!.relief!.earthworks)).toEqual([summit, lower, gateWard]);

    // Each floor holds its level up to the edge it shares with the next: the upper one wins along it.
    const height = vectorTerrain(loaded).heightAt;
    expect(height([20, 15])).toBeCloseTo(120, 6);
    expect(height([0.01, 15])).toBeCloseTo(120, 6);
    expect(height([-0.01, 15])).toBeCloseTo(110, 6);
    expect(height([-20, 15])).toBeCloseTo(110, 6);
    expect(height([-52, 12])).toBeCloseTo(95, 6);

    const broken = (mutate: (w: VectorEarthwork[]) => void) => {
      const copy = structuredClone(doc);
      mutate(copy.environment!.relief!.earthworks);
      return validateVectorDocument(copy).includes("environment-relief");
    };
    const platform = (w: VectorEarthwork[], i: number) => w[i] as Extract<VectorEarthwork, { kind: "platform" }>;
    // Saved out of order: the summit no longer last.
    expect(broken(w => w.push(w.splice(2, 1)[0]))).toBe(true);
    // A gap of half a metre between the summit and the ward below it.
    expect(broken(w => (platform(w, 3).outline = rect(0.5, 0, 40, 30)))).toBe(true);
    // Floors overlapping.
    expect(broken(w => (platform(w, 3).outline = rect(-5, 0, 40, 30)))).toBe(true);
    // A gate ward above a ward.
    expect(broken(w => (w[1].id = castleTierId(2, "upper-ward")))).toBe(true);
    // A tier missing from the sequence.
    expect(broken(w => (w[1].id = castleTierId(4, "gate-ward")))).toBe(true);
    expect(broken(w => (w[1].id = "feature:castle:tier:2:keep"))).toBe(true);
    expect(broken(w => (platform(w, 1).face = "brick" as never))).toBe(true);
    // A tier apart from the others (joined by a corridor) is fine.
    expect(broken(w => (platform(w, 1).outline = rect(-70, 5, -55, 20)))).toBe(false);
  });
});
