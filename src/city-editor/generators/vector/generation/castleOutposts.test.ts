import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import {
  CASTLE_OUTPOST_LIMITS,
  type CastleOutpostSearchInput,
  castleOutpostEarthwork,
  castleOutpostProblems,
  castleOutpostsFromEarthworks,
  chooseCastleOutposts,
  parseCastleOutpostId,
  planCastleOutposts,
  searchCastleOutposts,
  withCastleOutpostEarthworks
} from "./castleOutposts";
import { castleTierEarthwork } from "./castleTiers";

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

  it("saves its outposts as platforms and reads the same back, and plans them again alike (N4-1)", () => {
    const input = hillside(),
      outposts = planCastleOutposts(input, "mountain");
    expect(outposts.length).toBeGreaterThan(1);
    expect(outposts.map(o => o.k)).toEqual(outposts.map((_, k) => k));
    for (const o of outposts) expect(parseCastleOutpostId(o.id)).toEqual({ k: o.k, kind: o.kind });
    expect(planCastleOutposts(input, "mountain")).toEqual(outposts);
    expect(planCastleOutposts(input, "hill")).toEqual([]);

    const tier = castleTierEarthwork({
        id: "",
        n: 0,
        role: "summit",
        outline: [
          [-40, -40],
          [-10, -40],
          [-10, -10],
          [-40, -10]
        ],
        levelMeters: 110,
        bed: "rock-cut"
      }),
      road: VectorEarthwork = {
        kind: "road-grade",
        id: "feature:castle:approach-grade",
        ownerId: "feature:castle",
        line: input.route,
        elevationsMeters: [100, 55],
        widthMeters: 4,
        bankWidthMeters: 2
      },
      stale = castleOutpostEarthwork({ ...outposts[0], id: "", k: 5 }),
      earthworks = withCastleOutpostEarthworks([tier, road, stale], outposts);
    // After the tiers' floors, before what was laid after them; the outposts it held are gone.
    expect(earthworks.map(w => w.id)).toEqual([tier.id, ...outposts.map(o => o.id), road.id]);
    const read = castleOutpostsFromEarthworks(earthworks, input.route);
    expect(read.map(({ atMeters, ...o }) => o)).toEqual(outposts.map(({ atMeters, ...o }) => o));
    for (const [i, o] of read.entries()) expect(o.atMeters).toBeCloseTo(outposts[i].atMeters, 0);
    expect(castleOutpostsFromEarthworks([tier, road], input.route)).toEqual([]);
  });

  it("finds what is wrong with saved outposts (§6.1)", () => {
    const ring = (x: number, y: number, size = 6): Point[] => [
        [x, y],
        [x + size, y],
        [x + size, y + size],
        [x, y + size]
      ],
      platform = (id: string, outline: Point[]): VectorEarthwork => ({
        kind: "platform",
        id,
        ownerId: "feature:castle",
        outline,
        levelMeters: 90,
        edge: "cliff",
        runMeters: 0
      }),
      // Boxes overlap where a corner of one lies in the other: enough for these squares.
      overlaps = (a: Point[], b: Point[]) => a.some(p => pointInPolygon(p, b) || b.some(q => pointInPolygon(q, a))),
      check = { overlaps, inStillWater: (o: Point[]) => o.some(([, y]) => y < -5) },
      gate = platform("feature:castle:outpost:0:gate", ring(0, 0)),
      ward = platform("feature:castle:outpost:1:ward", ring(40, 0, 16));
    expect(castleOutpostProblems([gate, ward], check)).toEqual([]);
    expect(castleOutpostProblems([gate, platform("feature:castle:outpost:0:ward", ring(40, 0))], check)).toEqual([
      "outpost-id"
    ]);
    expect(castleOutpostProblems([platform("feature:castle:outpost:1:keep", ring(40, 0))], check)).toEqual([
      "outpost-id"
    ]);
    expect(
      castleOutpostProblems(
        [
          platform("feature:castle:outpost:0:gate", [
            [0, 0],
            [6, 6],
            [6, 0],
            [0, 6]
          ])
        ],
        check
      )
    ).toEqual(["outpost-shape"]);
    expect(castleOutpostProblems([gate, platform("feature:castle:outpost:1:ward", ring(3, 3))], check)).toEqual([
      "outpost-overlap"
    ]);
    expect(castleOutpostProblems([platform("feature:castle:tier:0:summit", ring(2, 2)), gate], check)).toEqual([
      "outpost-overlap"
    ]);
    expect(castleOutpostProblems([platform("feature:castle:outpost:0:tower", ring(0, -10))], check)).toEqual([
      "outpost-water"
    ]);
    expect(
      castleOutpostProblems(
        Array.from({ length: 7 }, (_, k) => platform(`feature:castle:outpost:${k}:tower`, ring(k * 20, 0))),
        check
      )
    ).toEqual(["outpost-count"]);
  });
});
