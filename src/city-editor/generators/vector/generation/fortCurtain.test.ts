import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import {
  buildFortCurtainPolygon,
  buildFortMultiWardPlan,
  type FortCurtainShapeKind,
  fortAreaFallbackSequence,
  fortTargetCurtainArea,
  fortTargetPrecinctArea,
  MULTI_WARD_MIN_GARRISON,
  resolveFortCurtainPlan,
  supportsFortMultiWard
} from "./fortCurtain";

function isNonSquare(ring: Point[]): boolean {
  if (ring.length !== 4) return true;
  const edges = ring.map((p, i) => distance(p, ring[(i + 1) % ring.length]));
  const maxEdge = Math.max(...edges);
  const minEdge = Math.min(...edges);
  if (maxEdge / minEdge >= 1.15) return true;
  // Also accept non-rectangular trapezoids.
  const dot =
    (ring[1][0] - ring[0][0]) * (ring[3][0] - ring[0][0]) + (ring[1][1] - ring[0][1]) * (ring[3][1] - ring[0][1]);
  return Math.abs(dot) / (edges[0] * edges[3]) > 0.05;
}

describe("fortCurtain continuous area scaling and freeform polygons (Phase F1)", () => {
  it("scales target curtain and precinct areas monotonically across 10..2000 garrison", () => {
    const garrisons = [10, 80, 200, 350, 700, 1000, 1500, 2000];
    const curtainAreas = garrisons.map(fortTargetCurtainArea);
    const precinctAreas = garrisons.map(g => fortTargetPrecinctArea(g));

    for (let i = 1; i < curtainAreas.length; i++) {
      expect(curtainAreas[i]).toBeGreaterThan(curtainAreas[i - 1]);
      expect(precinctAreas[i]).toBeGreaterThan(precinctAreas[i - 1]);
    }
    expect(fortTargetCurtainArea(10)).toBeGreaterThanOrEqual(2000);
    expect(fortTargetCurtainArea(80)).toBeCloseTo(4500, 3);
    expect(fortTargetCurtainArea(350)).toBeCloseTo(14000, 3);
    expect(fortTargetCurtainArea(1000)).toBeCloseTo(32000, 3);
    expect(fortTargetCurtainArea(2000)).toBeLessThanOrEqual(42000);

    const seq = fortAreaFallbackSequence(fortTargetPrecinctArea(1000));
    expect(seq[0]).toBeGreaterThan(32000);
    expect(seq.at(-1)).toBe(1800);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeLessThan(seq[i - 1]);
  });

  it("selects terrain-hugging on steep-hill/cliff-crag and polygonal on flat/low-hill, classical and bastioned forts", () => {
    const crag = resolveFortCurtainPlan({
      seed: "f1-crag",
      garrison: 250,
      terrain: "cliff-crag",
      historicalPeriod: "highMedieval",
      castleStyle: "norman-keep"
    });
    expect(crag.mode).toBe("terrain-hugging");
    expect(["ridge", "crag-spur", "contour"]).toContain(crag.shapeKind);

    const steep = resolveFortCurtainPlan({
      seed: "f1-steep",
      garrison: 250,
      terrain: "steep-hill",
      historicalPeriod: "lateMedieval",
      castleStyle: "concentric",
      hasExistingRelief: true
    });
    expect(steep.mode).toBe("terrain-hugging");
    expect(["ridge", "crag-spur", "contour"]).toContain(steep.shapeKind);

    const flat = resolveFortCurtainPlan({
      seed: "f1-flat",
      garrison: 200,
      terrain: "natural",
      historicalPeriod: "highMedieval",
      castleStyle: "norman-keep"
    });
    expect(flat.mode).toBe("polygonal");

    const classical = resolveFortCurtainPlan({
      seed: "f1-roman",
      garrison: 500,
      terrain: "low-hill",
      historicalPeriod: "classicalAntiquity",
      castleStyle: "ancient-castra"
    });
    expect(classical.mode).toBe("polygonal");

    const bastioned = resolveFortCurtainPlan({
      seed: "f1-bastion",
      garrison: 600,
      terrain: "natural",
      historicalPeriod: "ageOfExploration",
      castleStyle: "bastion-citadel"
    });
    expect(bastioned.mode).toBe("polygonal");
    expect(["pentagon", "hexagon", "heptagon"]).toContain(bastioned.shapeKind);
  });

  const allKinds: FortCurtainShapeKind[] = [
    "ridge",
    "crag-spur",
    "contour",
    "castrum-rect",
    "trapezoid",
    "pentagon",
    "hexagon",
    "heptagon",
    "octagon",
    "irregular-poly"
  ];

  it("lays a terrain-hugging curtain along the ground's ridge and keeps a flat site's template", () => {
    // A ridge running at 1.0 rad, falling 0.3 m a metre to its flanks and gently toward its far (+) end.
    const ridge = 1.0,
      along = ([x, y]: Point) => x * Math.cos(ridge) + y * Math.sin(ridge),
      across = ([x, y]: Point) => -x * Math.sin(ridge) + y * Math.cos(ridge),
      height = (p: Point) => 40 - 0.3 * Math.abs(across(p)) - 0.04 * along(p);
    const axis = (ring: Point[]) => {
      const cx = ring.reduce((n, p) => n + p[0], 0) / ring.length,
        cy = ring.reduce((n, p) => n + p[1], 0) / ring.length;
      let xx = 0,
        yy = 0,
        xy = 0;
      for (const [x, y] of ring) {
        xx += (x - cx) ** 2;
        yy += (y - cy) ** 2;
        xy += (x - cx) * (y - cy);
      }
      return 0.5 * Math.atan2(2 * xy, xx - yy);
    };
    for (const kind of ["ridge", "crag-spur"] as const) {
      const poly = buildFortCurtainPolygon([0, 0], 9000, -0.6, `hug-${kind}`, kind, {
        insetMeters: 8,
        height,
        hugTerrain: true
      });
      const off = Math.abs(((axis(poly.outer) - ridge + Math.PI / 2) % Math.PI) - Math.PI / 2);
      expect(off, kind).toBeLessThan(0.3);
      expect(Math.abs(regionArea(poly))).toBeGreaterThan(9000 * 0.95);
    }
    const flat = buildFortCurtainPolygon([0, 0], 9000, -0.6, "hug-flat", "ridge", {
      insetMeters: 8,
      height: () => 12,
      hugTerrain: true
    });
    expect(flat.outer).toEqual(
      buildFortCurtainPolygon([0, 0], 9000, -0.6, "hug-flat", "ridge", { insetMeters: 8 }).outer
    );
  });

  it.each(allKinds)("builds a valid non-square %s polygon with clean inset curtain and court", kind => {
    const height = ([x, y]: Point) => Math.max(0, 15 - Math.hypot(x * 0.8, y * 1.1) * 0.12);
    for (const area of [2800, 12000, 35000]) {
      const poly = buildFortCurtainPolygon([20, -10], area, 0.4, `shape-${area}`, kind, {
        insetMeters: 8,
        bastioned: kind === "pentagon" || kind === "hexagon" || kind === "heptagon",
        height
      });
      expect(simpleContour(poly.outer, true)).toBe(true);
      expect(isNonSquare(poly.outer)).toBe(true);
      const actualArea = Math.abs(regionArea(poly));
      expect(actualArea).toBeGreaterThan(area * 0.95);
      expect(actualArea).toBeLessThan(area * 1.05);
      const curtain = offsetRing(poly.outer, -8);
      expect(simpleContour(curtain, true)).toBe(true);
      expect(isNonSquare(curtain)).toBe(true);
      const court = offsetRing(curtain, -4.5);
      expect(simpleContour(court, true)).toBe(true);
    }
  });

  it("enables multi-ward mode at garrison >= 300 except single-ward historical exceptions", () => {
    expect(supportsFortMultiWard("norman-keep", MULTI_WARD_MIN_GARRISON - 1)).toBe(false);
    expect(supportsFortMultiWard("norman-keep", MULTI_WARD_MIN_GARRISON)).toBe(true);
    expect(supportsFortMultiWard("concentric", 600)).toBe(true);
    expect(supportsFortMultiWard("ancient-castra", 500)).toBe(false);
    expect(supportsFortMultiWard("late-roman-walled-town", 500)).toBe(false);
    expect(supportsFortMultiWard("motte-bailey", 500)).toBe(false);
    expect(supportsFortMultiWard("bastion-citadel", 500)).toBe(false);

    const mwPlan = resolveFortCurtainPlan({
      seed: "mw-plan",
      garrison: 450,
      terrain: "steep-hill",
      historicalPeriod: "highMedieval",
      castleStyle: "norman-keep"
    });
    // A multi-ward fort's outer curtain keeps its own shape family: a hill fort's still hugs its hill.
    expect(mwPlan.mode).toBe("terrain-hugging");
  });

  it("builds concentric and bailey-and-keep multi-ward plans with 3..8 m elevation steps and connecting ramps", () => {
    const outerPrecinct = buildFortCurtainPolygon([0, 0], 22000, 0.3, "mw-outer", "ridge", { insetMeters: 8 });
    const outerRing = offsetRing(outerPrecinct.outer, -8);
    const outerGate: Point = [(outerRing[0][0] + outerRing[1][0]) / 2, (outerRing[0][1] + outerRing[1][1]) / 2];

    for (const [castleStyle, terrain, expectedLayout, minRise] of [
      ["concentric", "natural", "concentric", 3.0],
      ["norman-keep", "steep-hill", "bailey-and-keep", 5.0],
      ["norman-keep", "cliff-crag", "bailey-and-keep", 5.0]
    ] as const) {
      const mw = buildFortMultiWardPlan(outerRing, outerGate, {
        seed: `mw-${castleStyle}-${terrain}`,
        terrain,
        castleStyle
      });
      expect(mw).toBeDefined();
      expect(mw!.layout).toBe(expectedLayout);
      expect(mw!.innerWardRiseMeters).toBeGreaterThanOrEqual(minRise);
      expect(mw!.innerWardRiseMeters).toBeLessThanOrEqual(8.0);
      expect(simpleContour(mw!.innerRing, true)).toBe(true);
      for (const p of mw!.innerRing) {
        expect(pointInPolygon(p, outerRing)).toBe(true);
        const edgeDist = Math.min(
          ...outerRing.map((a, i) => pointSegmentDistance(p, a, outerRing[(i + 1) % outerRing.length]))
        );
        expect(edgeDist).toBeGreaterThanOrEqual(8);
      }
      const gateDist = Math.min(
        ...mw!.innerRing.map((a, i) =>
          pointSegmentDistance(mw!.innerGate, a, mw!.innerRing[(i + 1) % mw!.innerRing.length])
        )
      );
      expect(gateDist).toBeLessThan(1e-5);
      expect(pointInPolygon(mw!.innerRamp.from, outerRing)).toBe(true);
      expect(pointInPolygon(mw!.innerRamp.from, mw!.innerRing)).toBe(false);
    }
  });
});
