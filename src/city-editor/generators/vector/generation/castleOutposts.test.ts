import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import {
  CASTLE_OUTPOST_LIMITS,
  type CastleOutpostSearchInput,
  chooseCastleOutposts,
  searchCastleOutposts
} from "./castleOutposts";

/** A road down a 15% fall along a hillside that rises 60% to its left: a gate's wings reach rock and drop. */
function hillside(blocked: (p: Point) => boolean = () => false): CastleOutpostSearchInput {
  return {
    route: [
      [0, 0],
      [300, 0]
    ],
    ground: ([x, y]) => 100 - 0.15 * x + 0.6 * y,
    blocked,
    obstacles: [],
    roads: [],
    worksEndMeters: 0
  };
}

describe("castle outposts (scattered castle N4)", () => {
  it("finds gates on the guarded stretch and keeps the class's count and gaps", () => {
    const input = hillside(),
      search = searchCastleOutposts(input);
    // Down to 35% of the climb to the foot: 100 - 0.65 * 45 m at 15% is 195 m along.
    expect(search.stretch.fromMeters).toBe(20);
    expect(search.stretch.toMeters).toBeCloseTo(196, 0);
    expect(search.gates.length).toBeGreaterThan(0);

    const { outposts, gatesPassed } = chooseCastleOutposts(search, input, "mountain"),
      passes = outposts.filter(o => o.kind !== "tower");
    expect(passes.length).toBeGreaterThan(1);
    expect(passes.length).toBeLessThanOrEqual(CASTLE_OUTPOST_LIMITS.mountain.passes);
    expect(gatesPassed).toBe(1 + passes.reduce((n, o) => n + (o.kind === "ward" ? 2 : 1), 0));
    for (let i = 1; i < passes.length; i++)
      expect(passes[i - 1].levelMeters - passes[i].levelMeters).toBeGreaterThanOrEqual(
        CASTLE_OUTPOST_LIMITS.mountain.climbGapMeters
      );
    expect(chooseCastleOutposts(search, input, "hill").outposts).toEqual([]);
  });

  it("puts no gate whose wing would reach into water", () => {
    const search = searchCastleOutposts(hillside(([, y]) => y < -5));
    expect(search.gates).toEqual([]);
    expect(search.rejected.water).toBeGreaterThan(0);
  });
});
