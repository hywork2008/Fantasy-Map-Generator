import { describe, expect, it } from "vitest";
import { offsetPolygon } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonArea, segmentsIntersect } from "@/city-editor/generators/geom";
import {
  buildFortCurtainPolygon,
  buildFortMultiWardPlan,
  fortTargetCurtainArea,
  fortTargetPrecinctArea,
  resolveFortCurtainPlan
} from "@/city-editor/generators/vector/generation/fortCurtain";
import {
  buildFortWardInputs,
  FORT_BARRACKS_M2_PER_SOLDIER,
  FORT_FACILITY_CATALOG,
  type FortFacilityId,
  facilityFootprint,
  hasAuthoredFortFacilityModel,
  layoutFortFacilities
} from "@/city-editor/generators/vector/generation/fortFacilities";
import type { Point } from "@/city-editor/types/primitives";

const INTERIOR_IDS: FortFacilityId[] = [
  "fort.keep-tower.small",
  "fort.keep-tower.large",
  "fort.officers-hall",
  "fort.barracks.small",
  "fort.barracks.medium",
  "fort.barracks.large",
  "fort.curtain-barracks.module",
  "fort.gatehouse.small",
  "fort.gatehouse.twin",
  "fort.stables",
  "fort.granary",
  "fort.armory-smithy",
  "fort.chapel",
  "fort.infirmary",
  "fort.well-cistern",
  "fort.guard-post"
];

const APPROACH_IDS: FortFacilityId[] = [
  "fort.viaduct-pier.module",
  "fort.stone-bridge.module",
  "fort.drawbridge-span",
  "fort.barbican-gate"
];

function polygonsOverlapStrict(a: Point[], b: Point[]): boolean {
  if (a.some(p => pointInPolygon(p, b)) || b.some(p => pointInPolygon(p, a))) return true;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
}

describe("fortFacilities (Phase F4)", () => {
  it("defines all 16 interior + 4 approach facility specs and fallback hook", () => {
    expect(Object.keys(FORT_FACILITY_CATALOG)).toHaveLength(20);
    for (const id of [...INTERIOR_IDS, ...APPROACH_IDS]) {
      const entry = FORT_FACILITY_CATALOG[id];
      expect(entry.id).toBe(id);
      expect(entry.widthMeters).toBeGreaterThan(0);
      expect(entry.depthMeters).toBeGreaterThan(0);
      expect(entry.heightMeters).toBeGreaterThan(0);
      expect(entry.foundationSkirtMeters).toBeGreaterThanOrEqual(2.0);
      expect(hasAuthoredFortFacilityModel(id)).toBe(false);
    }
  });

  it("aligns +Z front footprint consistently for drop-in replacement", () => {
    // 2D [0, -1] maps via toGround([x, y]) = [x, -y] to Three.js +Z [0, 1].
    const fp = facilityFootprint([0, 0], 10, 6, [0, -1]);
    // 3D ground mapping: p0->[-5,-3], p1->[5,-3] (back -Z), p2->[5,3], p3->[-5,3] (+Z entrance front).
    expect(fp[0]).toEqual([-5, 3]);
    expect(fp[1]).toEqual([5, 3]);
    expect(fp[2]).toEqual([5, -3]);
    expect(fp[3]).toEqual([-5, -3]);
  });

  it.each([
    [10, "low-hill", "f4-10"],
    [50, "natural", "f4-50"],
    [80, "steep-hill", "f4-80"],
    [200, "cliff-crag", "f4-200"],
    [400, "steep-hill", "f4-400"],
    [700, "cliff-crag", "f4-700"],
    [1000, "natural", "f4-1000"]
  ] as const)(
    "houses 100% of %i soldiers on %s terrain with non-overlapping footprints inside buildable courts",
    (garrison, terrain, seed) => {
      const curtainPlan = resolveFortCurtainPlan({
        seed,
        garrison,
        terrain,
        historicalPeriod: "highMedieval",
        castleStyle: garrison >= 300 ? "concentric" : "norman-keep"
      });
      const precinctArea = fortTargetPrecinctArea(garrison);
      expect(fortTargetCurtainArea(garrison)).toBeGreaterThan(0);
      const precinct = buildFortCurtainPolygon([0, 0], precinctArea, 0.25, seed, curtainPlan.shapeKind, {
        insetMeters: curtainPlan.insetMeters
      });
      const ring = offsetPolygon(precinct.outer, -curtainPlan.insetMeters);
      const gatePoint: Point = [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2];
      const multiWard =
        curtainPlan.mode === "multi-ward"
          ? buildFortMultiWardPlan(ring, gatePoint, {
              seed,
              terrain,
              castleStyle: "concentric",
              wallWidthMeters: 4.2
            })
          : undefined;
      const wards = buildFortWardInputs({
        outerRing: ring,
        outerGate: gatePoint,
        wallWidthMeters: 4.2,
        ...(multiWard ? { multiWard } : {})
      });
      const result = layoutFortFacilities({
        wards,
        targetCapacity: garrison,
        seed,
        hasInnerGate: !!multiWard
      });

      expect(result.overflowPopulation).toBe(0);
      expect(result.castleHoused).toBeGreaterThanOrEqual(garrison);

      for (const ward of wards) {
        const placedInWard = result.facilities.filter(f => f.wardId === ward.wardId);
        expect(placedInWard.length).toBeGreaterThan(0);
        for (const fac of placedInWard) {
          for (const corner of fac.footprint) {
            expect(pointInPolygon(corner, ward.buildableCourt)).toBe(true);
          }
          for (const gp of ward.gatePoints) {
            expect(polygonsOverlapStrict(fac.footprint, gp.clearancePolygon)).toBe(false);
          }
          for (const ex of ward.exclusionPolygons ?? []) {
            expect(polygonsOverlapStrict(fac.footprint, ex)).toBe(false);
          }
        }
        for (let i = 0; i < placedInWard.length; i++) {
          for (let j = i + 1; j < placedInWard.length; j++) {
            expect(polygonsOverlapStrict(placedInWard[i].footprint, placedInWard[j].footprint)).toBe(false);
          }
        }
      }

      if (garrison >= 350) {
        expect(result.facilities.some(f => f.fortFacilityId === "fort.infirmary")).toBe(true);
        expect(result.facilities.some(f => f.fortFacilityId === "fort.stables")).toBe(true);
        expect(result.facilities.some(f => f.fortFacilityId === "fort.barracks.large")).toBe(true);
      }
      const curtainBars = result.facilities.filter(f => f.fortFacilityId === "fort.curtain-barracks.module");
      for (const cb of curtainBars) {
        expect(cb.capacity).toBe(
          Math.floor((cb.widthMeters * cb.depthMeters * cb.storeys) / FORT_BARRACKS_M2_PER_SOLDIER)
        );
        expect(cb.highSide).toBeDefined();
      }
      expect(Math.abs(polygonArea(ring))).toBeGreaterThan(1500);
    }
  );

  it("places facilities and exits cleanly within 500 ms when targetCapacity exceeds a 42,000 m² multi-ward fort (8,000 soldiers)", () => {
    const curtainPlan = resolveFortCurtainPlan({
      seed: "f4-overflow-perf",
      garrison: 8000,
      terrain: "natural",
      historicalPeriod: "highMedieval",
      castleStyle: "concentric"
    });
    const precinctArea = fortTargetPrecinctArea(8000);
    const precinct = buildFortCurtainPolygon([0, 0], precinctArea, 0.25, "f4-overflow-perf", curtainPlan.shapeKind, {
      insetMeters: curtainPlan.insetMeters
    });
    const ring = offsetPolygon(precinct.outer, -curtainPlan.insetMeters);
    const gatePoint: Point = [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2];
    const multiWard = buildFortMultiWardPlan(ring, gatePoint, {
      seed: "f4-overflow-perf",
      terrain: "natural",
      castleStyle: "concentric",
      wallWidthMeters: 4.2
    });
    const wards = buildFortWardInputs({
      outerRing: ring,
      outerGate: gatePoint,
      wallWidthMeters: 4.2,
      ...(multiWard ? { multiWard } : {})
    });

    const t0 = performance.now();
    const result = layoutFortFacilities({
      wards,
      targetCapacity: 8000,
      seed: "f4-overflow-perf",
      hasInnerGate: !!multiWard
    });
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(500);
    expect(result.castleHoused).toBeGreaterThan(2000);
    expect(result.overflowPopulation).toBe(Math.max(0, 8000 - result.castleHoused));
    expect(result.overflowPopulation).toBeGreaterThan(0);
    for (const ward of wards) {
      const placed = result.facilities.filter(f => f.wardId === ward.wardId);
      for (const fac of placed) {
        for (const corner of fac.footprint) {
          expect(pointInPolygon(corner, ward.buildableCourt)).toBe(true);
        }
      }
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          expect(polygonsOverlapStrict(placed[i].footprint, placed[j].footprint)).toBe(false);
        }
      }
    }
  });
});
