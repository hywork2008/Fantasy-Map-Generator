import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import {
  approachFallbackChain,
  buildFortApproachPlan,
  buildFortApproachPlatform,
  evaluateFortApproachFeasibility,
  type FortApproachPlan
} from "@/city-editor/generators/vector/generation/fortApproach";
import { buildFortMultiWardPlan } from "@/city-editor/generators/vector/generation/fortCurtain";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { verifyFortApproach } from "@/city-editor/generators/vector/validation/fortApproach";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { FortTerrainArchetype } from "@/city-editor/types/castle";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

function runStrongholdFort(
  seed: string,
  population: number,
  fortTerrain: FortTerrainArchetype,
  extra: Partial<GenerationSettings> = {}
): VectorCityDocument {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    fortTerrain,
    population: defaultPopulationSettings(population),
    historicalPeriod: "highMedieval",
    ...extra
  };
  settings.config = withPortTargets({
    ...settings.config,
    rivers: [],
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1 };
  const request = vectorCityRequest(
    editorInput,
    { ...defaultVectorCityChoices(editorInput), seed, targetPopulation: population, mode: "medieval-facilities" },
    () => {
      throw new Error("editor input expected");
    }
  );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

function castleDrawn2d(doc: VectorCityDocument) {
  return vectorRenderData(doc, "housing")
    .surfaces.filter(
      s => s.kind === "bridge" || (s.id.startsWith(CASTLE_FEATURE_ID) && s.kind !== "road" && s.pieceRole !== "ground")
    )
    .flatMap(s => s.polygons);
}

describe("fortApproachStronghold (Phase T4)", () => {
  it("builds valid approach-platform and clean verifyFortApproach across broad stronghold archetypes", () => {
    const archetypes: FortTerrainArchetype[] = [
      "spur-fort",
      "summit-crag",
      "ridge-crest",
      "escarpment-edge",
      "lowland-moated"
    ];
    let platformCount = 0;
    for (const archetype of archetypes) {
      const doc = runStrongholdFort(`t4-arch-${archetype}`, 240, archetype);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(verifyFortApproach(doc, castleDrawn2d(doc))).toEqual([]);
      const works = doc.environment?.relief?.earthworks ?? [];
      if (works.some(w => w.id === `${CASTLE_FEATURE_ID}:approach-platform`)) {
        platformCount++;
      }
      const diags = doc.generation?.diagnostics ?? [];
      for (const d of diags) {
        if (d.reason !== undefined) {
          expect(d.reason).toMatch(/^[A-Za-z0-9][A-Za-z0-9:._/-]{0,127}$/);
        }
      }
    }
    expect(platformCount).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it("constructs fallback chains without incompatible modes and always terminates in undefined", () => {
    const cragChain = approachFallbackChain("crag-viaduct", "cliff-crag", false);
    expect(cragChain[0]).toBe("crag-viaduct");
    expect(cragChain.at(-1)).toBeUndefined();
    expect(cragChain).toContain("graded-ramp");

    const wetChain = approachFallbackChain("drawbridge-moat", "natural", true);
    expect(wetChain[0]).toBe("drawbridge-moat");
    expect(wetChain).not.toContain("barbican-flat");
    expect(wetChain.at(-1)).toBeUndefined();
  });

  it("builds sloped gate-front platform earthwork and skips when water or roads intrude", () => {
    const plan = buildFortApproachPlan({
      mode: "barbican-moat",
      gatePoint: [0, 0],
      outward: [1, 0],
      straightMeters: 30,
      totalApproachMeters: 80,
      gateLevelMeters: 32,
      curtainHalfSpanMeters: 35,
      groundAt: ([x]) => 32 - Math.max(0, x) * 0.04,
      hasWetMoat: false
    });
    const plat = buildFortApproachPlatform({
      id: `${CASTLE_FEATURE_ID}:approach-platform`,
      ownerId: CASTLE_FEATURE_ID,
      gatePoint: [0, 0],
      outward: [1, 0],
      gateLevelMeters: 32,
      plan,
      otherRoadLines: [],
      waterPolygons: []
    });
    expect(plat).toBeDefined();
    expect(plat!.kind).toBe("platform");
    expect(plat!.edge).toBe("slope");
    expect(plat!.levelMeters).toBeGreaterThan(28);

    const blockedByWater = buildFortApproachPlatform({
      id: `${CASTLE_FEATURE_ID}:approach-platform`,
      ownerId: CASTLE_FEATURE_ID,
      gatePoint: [0, 0],
      outward: [1, 0],
      gateLevelMeters: 32,
      plan,
      waterPolygons: [
        {
          outer: [
            [4, -20],
            [25, -20],
            [25, 20],
            [4, 20]
          ],
          holes: []
        }
      ]
    });
    expect(blockedByWater).toBeUndefined();

    const blockedByRoad = buildFortApproachPlatform({
      id: `${CASTLE_FEATURE_ID}:approach-platform`,
      ownerId: CASTLE_FEATURE_ID,
      gatePoint: [0, 0],
      outward: [1, 0],
      gateLevelMeters: 32,
      plan,
      otherRoadLines: [
        [
          [8, -30],
          [8, 30]
        ]
      ]
    });
    expect(blockedByRoad).toBeUndefined();
  });

  it("evaluates feasibility thresholds (H2, H3, B4, B6, R1) matching checkFortApproach", () => {
    const curtainRing: Point[] = [
      [0, -25],
      [-40, -25],
      [-40, 25],
      [0, 25],
      [0, -25]
    ];
    const steepPlan: FortApproachPlan = {
      mode: "crag-viaduct",
      gatePoint: [0, 0],
      outward: [1, 0],
      straightMeters: 36,
      desiredStraightMeters: 36,
      reserveDepthMeters: 36,
      reserveHalfWidthMeters: 10,
      missing: [],
      viaduct: {
        kind: "viaduct",
        stoneFrom: [20, 0],
        stoneTo: [0, 0],
        fromMeters: 35,
        toMeters: 40,
        widthMeters: 5,
        pierFloorMeters: 25,
        cutout: {
          outer: [
            [1, -4],
            [19, -4],
            [19, 4],
            [1, 4]
          ],
          holes: []
        }
      }
    };
    const steepFailures = evaluateFortApproachFeasibility({
      plan: steepPlan,
      gatePoint: [0, 0],
      outward: [1, 0],
      gateLevelMeters: 40,
      groundAt: () => 30,
      curtain: { line: curtainRing, halfWidthMeters: 2 },
      approachLine: [
        [0, 0],
        [45, 0],
        [75, 0]
      ],
      approachWidthMeters: 4
    });
    expect(steepFailures).toContain("H2");
    expect(steepFailures).toContain("H3");

    const barbicanPlan = buildFortApproachPlan({
      mode: "barbican-flat",
      gatePoint: [0, 0],
      outward: [1, 0],
      straightMeters: 26,
      totalApproachMeters: 60,
      gateLevelMeters: 20,
      curtainHalfSpanMeters: 25,
      groundAt: () => 20,
      hasWetMoat: false
    });
    const badFootFailures = evaluateFortApproachFeasibility({
      plan: barbicanPlan,
      gatePoint: [0, 0],
      outward: [1, 0],
      gateLevelMeters: 20,
      // Uneven ground under barbican (triggers B6) and short bent exit (triggers B4), plus approach hugging wall (R1)
      groundAt: ([, y]) => 20 + y * 0.5,
      curtain: { line: curtainRing, halfWidthMeters: 2 },
      approachLine: [
        [0, 0],
        [12, 0],
        [13, 12],
        [2, 16],
        [1, 27],
        [-12, 27]
      ],
      approachWidthMeters: 4
    });
    expect(badFootFailures).toContain("B6");
    expect(badFootFailures).toContain("B4");
    expect(badFootFailures).toContain("R1");
  });

  it("seats multi-ward inner ward on the highest natural ground lobe in the rear half-plane", () => {
    const outerRing: Point[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      outerRing.push([Math.cos(a) * 55, Math.sin(a) * 55]);
    }
    const outerGate: Point = [55, 0];
    // Peak offset toward the -60 deg rear direction (-X, -Y)
    const slopedHeight = ([x, y]: Point) => {
      const targetX = -22;
      const targetY = -18;
      return 40 - 0.15 * Math.hypot(x - targetX, y - targetY);
    };
    const plan = buildFortMultiWardPlan(outerRing, outerGate, {
      seed: "multi-ward-slope",
      terrain: "steep-hill",
      castleStyle: "stone-keep",
      heightAt: slopedHeight
    });
    expect(plan).toBeDefined();
    const innerCentroid = polygonCentroid(plan!.innerRing);
    expect(innerCentroid[0]).toBeLessThan(0);
    expect(innerCentroid[1]).toBeLessThan(-2);
  });

  it("keeps high-relief summit-crag and spur-fort within verifyFortApproach thresholds (§13 boundary)", () => {
    for (const archetype of ["spur-fort", "summit-crag"] as const) {
      const doc = runStrongholdFort(`t4-high-relief-${archetype}`, 220, archetype, {
        elevationRelief: 4
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(verifyFortApproach(doc, castleDrawn2d(doc))).toEqual([]);
      const diag = doc.generation?.diagnostics?.find(d => d.code === "castle-approach-fallback");
      if (diag) {
        expect(diag.reason).toMatch(/^[A-Za-z0-9][A-Za-z0-9:._/-]{0,127}$/);
        expect(doc.generation?.settings.castle?.resolvedApproach).toBeDefined();
      }
      const ground = vectorTerrain(doc).heightAt;
      const feature = doc.environment?.features[CASTLE_FEATURE_ID];
      expect(feature).toBeDefined();
      expect(Number.isFinite(ground(polygonCentroid(feature!.boundary.outer)))).toBe(true);
    }
  }, 120_000);
});
