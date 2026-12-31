import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { type GateCourtSite, layGateCourt } from "./castleMasugata";

const square = (half: number): Point[] => [
  [-half, -half],
  [half, -half],
  [half, half],
  [-half, half]
];
const rect = (x: number, y: number, w: number, d: number): Point[] => [
  [x - w / 2, y - d / 2],
  [x + w / 2, y - d / 2],
  [x + w / 2, y + d / 2],
  [x - w / 2, y + d / 2]
];
/** A castle with its gate in the middle of its south side. */
const site = (half: number, extra: Partial<GateCourtSite> = {}): GateCourtSite => ({
  ring: square(half),
  gate: [0, -half],
  buildings: [],
  towers: [],
  ...extra
});

describe("the court inside a Japanese castle's gate", () => {
  it("turns the way in at a right angle where the ground allows", () => {
    const court = layGateCourt(site(45))!;
    expect(court.kind).toBe("bent");
    const [outer, turret] = court.gates;
    expect([outer.kind, turret.kind]).toEqual(["koraimon", "yagura"]);
    expect(outer.front[1]).toBeCloseTo(-1);
    // The turret gate looks back into the court, square to the way in.
    expect(outer.front[0] * turret.front[0] + outer.front[1] * turret.front[1]).toBeCloseTo(0);
    const centre: Point = [
      court.outline.reduce((s, p) => s + p[0], 0) / 4,
      court.outline.reduce((s, p) => s + p[1], 0) / 4
    ];
    expect((centre[0] - turret.at[0]) * turret.front[0] + (centre[1] - turret.at[1]) * turret.front[1]).toBeGreaterThan(
      0
    );
    for (const p of court.walls[0].slice(1, 3)) expect(pointInPolygon(p, square(45))).toBe(true);
  });

  it("turns to the side that is free, and goes straight on where neither is", () => {
    const right = rect(17, -38, 6, 12),
      left = rect(-17, -38, 6, 12),
      turret = (buildings: Point[][]) =>
        layGateCourt(site(45, { buildings: buildings.map(polygon => ({ polygon, keep: false })) }))!;
    expect(turret([right]).gates[1].at[0]).toBeLessThan(0);
    expect(turret([left]).gates[1].at[0]).toBeGreaterThan(0);
    expect(turret([left, right]).kind).toBe("straight");
  });

  it("closes the ground between two curtains, with a side gate to the outer ward", () => {
    const inner = { ring: square(33), gate: [2, -33] as Point },
      court = layGateCourt(site(45, { inner }))!;
    expect(court.kind).toBe("between");
    expect(court.walls).toHaveLength(2);
    // The inner curtain's own turret gate serves: the court brings none.
    expect(court.gates.map(g => g.kind)).toEqual(["koraimon", "side"]);
    for (const wall of court.walls) {
      expect(wall[0][1]).toBeCloseTo(-45);
      expect(wall[1][1]).toBeCloseTo(-33);
    }
  });

  it("gives way to what stands inside a small castle's gate", () => {
    expect(layGateCourt(site(24, { buildings: [{ polygon: rect(0, -8, 14, 14), keep: true }] }))).toBeUndefined();
    expect(layGateCourt(site(10))).toBeUndefined();
  });
});
