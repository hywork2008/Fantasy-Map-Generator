import { describe, expect, it } from "vitest";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/generators/castlePatterns";
import type { Point } from "@/city-editor/types/primitives";
import { castleAssemblyInput } from "./castleAssembly";
import { fitVectorCastlePlan } from "./castleCourt";
import { OUTER_WARD } from "./castleInnerWard";
import { ringDistance } from "./castleRings";

const oblong: Point[] = [
    [0, 0],
    [190, 0],
    [190, 62],
    [0, 62]
  ],
  /** A curtain drawn to a hill's brow: short sides and a shallow bay, which a plain inset cannot follow. */
  brow: Point[] = [
    [0, 10],
    [6, 2],
    [14, 0],
    [70, 6],
    [120, 0],
    [128, 3],
    [134, 10],
    [138, 50],
    [130, 72],
    [122, 78],
    [60, 84],
    [8, 74],
    [1, 64]
  ],
  fitted = (ring: Point[], style: "concentric" | "japanese-shiro", singleCurtain = false) => {
    const gate: Point = [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2];
    return {
      gate,
      plan: fitVectorCastlePlan(buildFortressPlanOnRing(ring, gate, CASTLE_STYLE_PROFILES[style]), ring, gate, {
        wallWidthMeters: 4.2,
        singleCurtain
      })
    };
  };

describe("a castle's second curtain keeps its ward or is not built", () => {
  it.each([
    ["oblong", oblong, "concentric"],
    ["oblong", oblong, "japanese-shiro"],
    ["brow", brow, "concentric"],
    ["brow", brow, "japanese-shiro"]
  ] as const)("keeps the ward open all round within an %s curtain (%#, %s)", (_, ring, style) => {
    const { plan } = fitted(ring, style),
      inner = plan.ramparts.find(r => r.kind === "inner_wall")!.polygon;
    expect(Math.min(...inner.map(p => ringDistance(p, ring)))).toBeGreaterThanOrEqual(OUTER_WARD.min - 1e-6);
    expect(Math.min(...ring.map(p => ringDistance(p, inner)))).toBeGreaterThanOrEqual(OUTER_WARD.min - 1e-6);
    // No inner tower closes the ward or runs into another tower.
    const onInner = plan.towers.filter(t => ringDistance(t.point, inner) < 1e-6);
    if (style === "concentric") expect(onInner.length).toBeGreaterThanOrEqual(3);
    for (const t of onInner) {
      expect(ringDistance(t.point, ring)).toBeGreaterThan(t.radius! + 2);
      for (const o of plan.towers)
        if (o !== t)
          expect(Math.hypot(o.point[0] - t.point[0], o.point[1] - t.point[1])).toBeGreaterThan(t.radius! + o.radius!);
    }
  });

  it("gives a small castle, or one standing on tiers, one curtain of full height with its hall in the court", () => {
    const small: Point[] = [
      [0, 0],
      [47, 0],
      [47, 47],
      [0, 47]
    ];
    for (const [ring, tiers] of [
      [small, false],
      [oblong, true]
    ] as const) {
      const { plan, gate } = fitted(ring, "concentric", tiers);
      expect(plan.ramparts.some(r => r.kind === "inner_wall")).toBe(false);
      expect(plan.defensiveGates.some(d => d.kind === "simple_gate")).toBe(false);
      // Every tower left stands on the one curtain.
      for (const t of plan.towers) expect(ringDistance(t.point, ring)).toBeLessThan(1e-6);
      for (const corner of ring) expect(plan.towers.some(t => t.point === corner)).toBe(true);
      expect(plan.buildings.some(b => b.kind === "great_hall")).toBe(true);
      const { walls } = castleAssemblyInput(plan, ring, gate, { id: "castle", toGround: ([x, y]) => [x, -y] });
      expect(walls.map(w => w.heightMeters)).toEqual([10]);
    }
  });
});
