import { describe, expect, it } from "vitest";
import { RESOLVED_FORT_APPROACH_MODES } from "@/city-editor/generators/vector/generation/castleChoice";
import {
  APPROACH_RESERVE_DEPTH_RANGE,
  APPROACH_RESERVE_WIDTH_RANGE,
  approachRiverSkewDegrees,
  buildFortApproachPlan,
  computeFoundationSkirtDepth,
  computeSegmentSkirtDepth,
  fortApproachCompatible,
  resolveFortApproachMode
} from "@/city-editor/generators/vector/generation/fortApproach";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import type { ResolvedFortApproachMode } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import { resolveBridgeSkewLimit } from "@/utils/bridgeSkewPolicy";

function rectDimensions(poly: readonly [number, number][]) {
  const d0 = Math.hypot(poly[1][0] - poly[0][0], poly[1][1] - poly[0][1]);
  const d1 = Math.hypot(poly[2][0] - poly[1][0], poly[2][1] - poly[1][1]);
  return { length: Math.max(d0, d1), width: Math.min(d0, d1) };
}

describe("fortApproach (Phase F3)", () => {
  it("keeps an explicit FortApproachMode its terrain carries and replaces one it cannot in the §5.3 order", () => {
    for (const mode of RESOLVED_FORT_APPROACH_MODES) {
      for (const terrain of ["natural", "low-hill", "steep-hill", "cliff-crag"] as const) {
        for (const hasMoat of [false, true]) {
          const resolved = resolveFortApproachMode({
            explicit: mode,
            terrain,
            isFort: true,
            isMotte: false,
            hasMoat,
            seed: `explicit-${mode}-${terrain}`
          });
          if (fortApproachCompatible(terrain, mode, hasMoat)) expect(resolved).toBe(mode);
          else if (resolved) expect(fortApproachCompatible(terrain, resolved, hasMoat)).toBe(true);
        }
      }
    }
    const asked = (terrain: "natural" | "cliff-crag", mode: ResolvedFortApproachMode, hasMoat = false) =>
      resolveFortApproachMode({ explicit: mode, terrain, isFort: true, isMotte: false, hasMoat, seed: "fallback" });
    expect(asked("natural", "crag-viaduct")).toBe("barbican-moat");
    expect(asked("natural", "graded-ramp")).toBeUndefined();
    expect(asked("cliff-crag", "barbican-flat")).toBeUndefined();
    expect(asked("natural", "barbican-flat", true)).toBeUndefined();
  });

  it("auto-selects crag-viaduct on cliff-crag and moat/flat-barbican modes on natural terrain", () => {
    let cragViaductCount = 0;
    for (let i = 0; i < 40; i++) {
      const m = resolveFortApproachMode({
        explicit: "auto",
        terrain: "cliff-crag",
        isFort: true,
        isMotte: false,
        hasMoat: false,
        seed: `crag-${i}`
      });
      if (m === "crag-viaduct") cragViaductCount++;
    }
    expect(cragViaductCount).toBeGreaterThanOrEqual(15);

    for (let i = 0; i < 20; i++) {
      const m = resolveFortApproachMode({
        explicit: "auto",
        terrain: "natural",
        isFort: true,
        isMotte: false,
        hasMoat: true,
        seed: `nat-${i}`
      });
      expect(["drawbridge-moat", "stone-bridge-moat", "barbican-moat"]).toContain(m);
    }

    expect(
      resolveFortApproachMode({
        explicit: "auto",
        terrain: "cliff-crag",
        isFort: false,
        isMotte: false,
        hasMoat: false,
        seed: "non-fort"
      })
    ).toBeUndefined();
  });

  it("reserves 25-55 m depth x 16-24 m width corridor for all 6 explicit modes", () => {
    for (const mode of RESOLVED_FORT_APPROACH_MODES) {
      const plan = buildFortApproachPlan({
        mode,
        gatePoint: [0, 0],
        outward: [1, 0],
        straightMeters: 36,
        totalApproachMeters: 80,
        gateLevelMeters: 22,
        curtainHalfSpanMeters: 35,
        groundAt: ([x]) => Math.max(2, 22 - Math.max(0, x) * 0.4),
        seed: `plan-${mode}`
      });
      const dims = rectDimensions(plan.reserve.outer);
      expect(dims.length).toBeGreaterThanOrEqual(APPROACH_RESERVE_DEPTH_RANGE.min);
      expect(dims.length).toBeLessThanOrEqual(APPROACH_RESERVE_DEPTH_RANGE.max);
      expect(dims.width).toBeGreaterThanOrEqual(APPROACH_RESERVE_WIDTH_RANGE.min);
      expect(dims.width).toBeLessThanOrEqual(APPROACH_RESERVE_WIDTH_RANGE.max);
    }
  });

  it("builds Corvin-style crag-viaduct with deep gorge (8-18 m), viaduct span (18-45 m), 4-6 m drawbridge, and deeply grounded piers", () => {
    const plan = buildFortApproachPlan({
      mode: "crag-viaduct",
      gatePoint: [0, 0],
      outward: [1, 0],
      straightMeters: 36,
      totalApproachMeters: 90,
      gateLevelMeters: 24,
      curtainHalfSpanMeters: 36,
      groundAt: ([x]) => (x <= 5 ? 24 : 18),
      seed: "corvin-1"
    });
    expect(plan.ditch).toBeDefined();
    expect(plan.ditch!.depthMeters).toBeGreaterThanOrEqual(8);
    expect(plan.ditch!.depthMeters).toBeLessThanOrEqual(18);
    expect(plan.ditch!.widthMeters).toBeGreaterThanOrEqual(18);
    expect(plan.ditch!.widthMeters).toBeLessThanOrEqual(40);
    // Castle-side ditch lip stays outside gatePoint by >= 2.5 m so curtain base does not erode.
    const ditchCenterX = (plan.ditch!.line[0][0] + plan.ditch!.line[1][0]) / 2;
    expect(ditchCenterX - plan.ditch!.widthMeters / 2).toBeGreaterThanOrEqual(2.49);

    expect(plan.viaduct).toBeDefined();
    const totalSpan = distance(plan.viaduct!.stoneFrom, plan.gatePoint);
    expect(totalSpan).toBeGreaterThanOrEqual(18);
    expect(totalSpan).toBeLessThanOrEqual(45);
    expect(plan.viaduct!.toMeters).toBe(24);
    expect(plan.viaduct!.drawbridgeFrom).toBeDefined();
    expect(plan.viaduct!.drawbridgeTo).toEqual([0, 0]);
    const drawLen = distance(plan.viaduct!.drawbridgeFrom!, plan.viaduct!.drawbridgeTo!);
    expect(drawLen).toBeGreaterThanOrEqual(4);
    expect(drawLen).toBeLessThanOrEqual(6);
    expect(plan.viaduct!.pierFloorMeters).toBeLessThanOrEqual(plan.ditch!.floorMeters - 2.0);
  });

  it("configures moat drawbridge, stone-arch, barbican-moat, barbican-flat, and graded-ramp accurately", () => {
    const base = {
      gatePoint: [0, 0] as [number, number],
      outward: [0, 1] as [number, number],
      straightMeters: 32,
      totalApproachMeters: 70,
      gateLevelMeters: 10,
      curtainHalfSpanMeters: 30,
      groundAt: () => 8,
      seed: "mode-check"
    };

    const drawMoat = buildFortApproachPlan({ ...base, mode: "drawbridge-moat" });
    expect(drawMoat.ditch?.widthMeters).toBeGreaterThanOrEqual(10);
    expect(drawMoat.ditch?.widthMeters).toBeLessThanOrEqual(16);
    expect(drawMoat.viaduct?.drawbridgeFrom).toBeDefined();

    const stoneMoat = buildFortApproachPlan({ ...base, mode: "stone-bridge-moat" });
    expect(stoneMoat.viaduct?.kind).toBe("stone-arch");
    expect(stoneMoat.viaduct?.drawbridgeFrom).toBeUndefined();

    const barbMoat = buildFortApproachPlan({ ...base, mode: "barbican-moat" });
    expect(barbMoat.ditch).toBeDefined();
    expect(barbMoat.outerBarbican?.kind).toBe("barbican-gate");

    const barbFlat = buildFortApproachPlan({ ...base, mode: "barbican-flat" });
    expect(barbFlat.ditch).toBeUndefined();
    expect(barbFlat.viaduct).toBeUndefined();
    expect(barbFlat.outerBarbican?.kind).toBe("forecourt");

    const ramp = buildFortApproachPlan({ ...base, mode: "graded-ramp" });
    expect(ramp.ditch).toBeUndefined();
    expect(ramp.viaduct).toBeUndefined();
    expect(ramp.outerBarbican).toBeUndefined();
  });

  it("computes wall/tower foundation skirts extending >= 2 m below lowest exterior terrain", () => {
    const skirt = computeFoundationSkirtDepth(
      [
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20]
      ],
      25,
      ([x]) => (x >= 18 ? 10 : 25),
      3.0
    );
    // baseMeters 25 - minGround 10 + 2.5 = 17.5 m (>= 25 - 10 + 2.0)
    expect(skirt).toBeGreaterThanOrEqual(17);

    const flatSkirt = computeFoundationSkirtDepth([[0, 0]], 10, () => 10, 4.0);
    expect(flatSkirt).toBeGreaterThanOrEqual(2.0);
  });

  it("deepens only the curtain stretch whose own foot falls away (design doc 1 §4.3)", () => {
    // A slope falling east: the east stretch stands over the low ground, the west one on the summit.
    const ground = ([x]: Point) => (x >= 18 ? 10 : 25);
    const east = computeSegmentSkirtDepth([20, 0], [20, 20], [1, 0], 25, ground, 3.0);
    const west = computeSegmentSkirtDepth([0, 20], [0, 0], [-1, 0], 25, ground, 3.0);
    expect(east).toBeCloseTo(17.5);
    expect(west).toBe(2.5);
  });

  it("detects excessive river crossing skew and enforces bridgeSkewPolicy ceiling", () => {
    // Diagonal river at 40 deg skew against east-west bridge crossing at [10,0]
    const skew = approachRiverSkewDegrees(
      [0, 0],
      [20, 0],
      [
        [
          [5, -10],
          [15, 10]
        ]
      ]
    );
    expect(skew).toBeDefined();
    expect(skew!).toBeGreaterThan(resolveBridgeSkewLimit("highMedieval", undefined, "stone"));

    const plan = buildFortApproachPlan({
      mode: "stone-bridge-moat",
      gatePoint: [0, 0],
      outward: [1, 0],
      straightMeters: 30,
      totalApproachMeters: 60,
      gateLevelMeters: 10,
      curtainHalfSpanMeters: 25,
      groundAt: () => 10,
      riverLines: [
        [
          [5, -10],
          [15, 10]
        ]
      ],
      historicalPeriod: "highMedieval",
      seed: "skew-test"
    });
    expect(plan.viaduct).toBeUndefined();
    // No bridge, no ditch: the road never runs into a ditch it cannot cross.
    expect(plan.ditch).toBeUndefined();
  });

  it("stops the gorge short of the approach road's own course where it turns along the curtain beyond the bridge", () => {
    const base = {
      mode: "crag-viaduct" as const,
      gatePoint: [0, 0] as [number, number],
      outward: [1, 0] as [number, number],
      straightMeters: 36,
      totalApproachMeters: 120,
      gateLevelMeters: 24,
      curtainHalfSpanMeters: 40,
      groundAt: ([x]: [number, number]) => (x <= 5 ? 24 : 18),
      seed: "corvin-turn"
    };
    const straight = buildFortApproachPlan(base);
    expect(straight.ditch).toBeDefined();
    const reach = distance(straight.viaduct!.stoneFrom, base.gatePoint);
    // The road leaves the bridge's outer end and doubles back along the castle, 10 m off the gorge's centre line.
    const ditchX = (straight.ditch!.line[0][0] + straight.ditch!.line[1][0]) / 2;
    const turned = buildFortApproachPlan({
      ...base,
      approachLine: [
        [0, 0],
        [reach + 2, 0],
        [reach + 2, 12],
        [ditchX + straight.ditch!.widthMeters / 2 + 1, 14],
        [ditchX + straight.ditch!.widthMeters / 2 + 1, 60]
      ]
    });
    const halfReach = (plan: typeof straight) => Math.max(...plan.ditch!.line.map(p => Math.abs(p[1])));
    expect(halfReach(straight)).toBeGreaterThan(14);
    expect(turned.ditch).toBeDefined();
    const [a, b] = turned.ditch!.line;
    // Its far end on the turned side stays short of the road; the other side keeps its full reach.
    expect(Math.max(a[1], b[1])).toBeLessThan(12);
    expect(-Math.min(a[1], b[1])).toBeCloseTo(halfReach(straight), 6);
  });
});
