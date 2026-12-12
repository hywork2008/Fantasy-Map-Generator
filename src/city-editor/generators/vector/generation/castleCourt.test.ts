import { describe, expect, it } from "vitest";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/generators/castlePatterns";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { castleAssemblyInput } from "./castleAssembly";
import { fitVectorCastlePlan } from "./castleCourt";

const square = (side: number): Point[] => [
  [0, 0],
  [side, 0],
  [side, side],
  [0, side]
];
const plan = (side: number, style: keyof typeof CASTLE_STYLE_PROFILES, artillery = false) => {
  const ring = square(side),
    gate: Point = [side / 2, 0],
    styled = buildFortressPlanOnRing(ring, gate, CASTLE_STYLE_PROFILES[style]);
  return { ring, plan: fitVectorCastlePlan(styled, ring, gate, { wallWidthMeters: 4.2, artillery }) };
};

describe("meshless castle works fitted to their curtain (castle overhaul C4)", () => {
  it("keeps every building inside a small castle's curtain", () => {
    for (const style of ["bastion-citadel", "norman-keep", "concentric", "motte-bailey"] as const) {
      const { ring, plan: fitted } = plan(26, style);
      for (const b of fitted.buildings) expect(b.polygon.every(p => pointInPolygon(p, ring))).toBe(true);
      // A motte drawn for a larger bailey is brought in within the curtain.
      const motte = fitted.ramparts.find(r => r.kind === "motte_slope");
      if (motte) expect(motte.polygon.every(p => pointInPolygon(p, ring))).toBe(true);
    }
  });

  it("sizes a bastion's face at 2/7 of the curtain it flanks", () => {
    for (const side of [47, 118]) {
      const bastions = plan(side, "bastion-citadel").plan.towers.filter(t => t.kind === "star_bastion");
      expect(bastions).toHaveLength(4);
      const [tip, shoulder] = bastions[0].polygon!;
      expect(Math.hypot(tip[0] - shoulder[0], tip[1] - shoulder[1])).toBeCloseTo((side * 2) / 7, 0);
    }
  });

  it("builds ranges against a large court's curtain and leaves its middle open", () => {
    const { ring, plan: fitted } = plan(118, "motte-bailey"),
      ranges = fitted.buildings.filter(b => b.id.startsWith("curtain-range-"));
    expect(ranges.length).toBeGreaterThan(4);
    for (const b of fitted.buildings) expect(b.polygon.every(p => pointInPolygon(p, ring))).toBe(true);
  });

  it("cuts an artillery castle's outer drum towers down into gun towers", () => {
    const towers = plan(79, "concentric", true).plan.towers;
    expect(towers.some(t => t.kind === "gun_tower")).toBe(true);
    // The towers of the gate and of the inner ward keep their height.
    expect(towers.some(t => t.kind === "drum_tower")).toBe(true);
  });
  it("flanks the gate with its towers clear of the passage", () => {
    const { plan: fitted } = plan(79, "concentric"),
      gate: [number, number] = [79 / 2, 0];
    for (const t of fitted.towers) {
      const along = Math.abs(t.point[0] - gate[0]),
        across = Math.abs(t.point[1] - gate[1]);
      // A tower on the curtain beside the gate keeps the 4.5 m passage open.
      if (across < 1 && along < 12) expect(along).toBeGreaterThanOrEqual(4.5 / 2 + (t.radius ?? 3.5) - 1e-6);
    }
  });
  it("keeps a ward between a concentric castle's two curtains, 15% of its side and 10 to 20 m", () => {
    const inner = plan(79, "concentric").plan.ramparts.find(r => r.kind === "inner_wall")!.polygon,
      ward = Math.min(...inner.flatMap(p => [p[0], 79 - p[0], p[1], 79 - p[1]]));
    expect(ward).toBeGreaterThanOrEqual(11.5);
    expect(ward).toBeLessThanOrEqual(20);
  });
  it("opens a gate in a concentric castle's inner curtain, facing the outer gate, with a clear way into the court", () => {
    const { plan: fitted } = plan(79, "concentric"),
      inner = fitted.ramparts.find(r => r.kind === "inner_wall")!.polygon,
      gate = fitted.defensiveGates.find(d => d.kind === "simple_gate")?.innerGate;
    expect(gate).toBeDefined();
    // On the inner curtain's side towards the outer gate (at y = 0).
    const ward = Math.min(...inner.map(p => p[1]));
    expect(gate![1]).toBeCloseTo(ward, 6);
    expect(Math.abs(gate![0] - 79 / 2)).toBeLessThan(8);
    // No building, nor an inner tower, stands in its passage or just inside it.
    for (const b of fitted.buildings)
      expect(b.polygon.some(p => Math.abs(p[0] - gate![0]) < 3.5 && p[1] > gate![1] && p[1] < gate![1] + 12)).toBe(
        false
      );
    for (const t of fitted.towers)
      if (Math.abs(t.point[1] - gate![1]) < 1) expect(Math.abs(t.point[0] - gate![0])).toBeGreaterThanOrEqual(2.25);
  });
  it("matches a concentric castle's outer curtain to town-wall height and opens its walk at clear wall junctions", () => {
    const { ring, plan: fitted } = plan(79, "concentric"),
      gate: Point = [79 / 2, 0],
      existingTower = fitted.towers[0].point,
      clearJunction: Point = [79, 35],
      nearExistingJunction: Point = [existingTower[0], existingTower[1] + 2];
    const input = castleAssemblyInput(fitted, ring, gate, {
      id: "feature:castle",
      toGround: ([x, y]) => [x, -y],
      wallJunctions: [clearJunction, nearExistingJunction]
    });
    expect(input.walls).toHaveLength(2);
    expect(input.walls[0].heightMeters).toBe(8);
    expect(input.walls[1].heightMeters).toBe(12);
    // The town wall's walk runs onto the curtain's through a gap in its parapet, with no tower added (cfdfe9fd5);
    // a junction beside an existing tower meets that tower instead.
    expect(input.towers).toHaveLength(fitted.towers.filter(t => t.kind !== "star_bastion").length);
    const openings = input.walls[0].walkOpenings ?? [];
    expect(openings.some(o => Math.hypot(o.at[0] - clearJunction[0], o.at[1] + clearJunction[1]) < 1e-6)).toBe(true);
    expect(
      openings.some(o => Math.hypot(o.at[0] - nearExistingJunction[0], o.at[1] + nearExistingJunction[1]) < 1e-6)
    ).toBe(false);
  });
});
