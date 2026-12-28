import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { reliefPartHeight } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { ResolvedCastlePlacementMode } from "@/city-editor/types/castle";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorReliefCastleLandformPart } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { vectorCastleAssembly } from "./castleKitAssembly";
import {
  castlePlacementFallbackOrder,
  resolveCastlePlacementMode,
  resolveCastleSiteTerrain
} from "./castlePlacementMode";

const emptyDoc = (): Pick<VectorCityDocument, "site" | "environment"> => ({
  site: undefined,
  environment: { features: {} }
});

describe("castlePlacementMode and castle site terrain", () => {
  it("excludes detached on walled towns under auto and follows wall-integrated frequency order", () => {
    const doc = emptyDoc();
    doc.environment = {
      features: {},
      relief: { version: 1, source: "settings", seed: 1, parts: [{ kind: "offset", meters: 2 }], earthworks: [] }
    };
    const counts: Record<ResolvedCastlePlacementMode, number> = {
      "inner-wall": 0,
      detached: 0,
      "outer-wall": 0,
      straddling: 0,
      interior: 0
    };
    for (let i = 0; i < 400; i++) {
      const mode = resolveCastlePlacementMode(
        doc,
        {
          seed: `hist-${i}`,
          wall: "organic",
          castle: { position: "auto", size: "auto" }
        },
        { hasWall: true }
      );
      counts[mode]++;
    }
    expect(counts.detached).toBe(0);
    expect(counts["inner-wall"]).toBeGreaterThan(counts["outer-wall"]);
    expect(counts["outer-wall"]).toBeGreaterThan(counts.straddling);
    expect(counts.straddling).toBeGreaterThan(counts.interior);

    // A prominent natural hill outside the wall still takes priority on auto (castle overhaul C7 & §6.3).
    expect(
      resolveCastlePlacementMode(
        doc,
        { seed: "hill-walled", wall: "organic", castle: { position: "auto", size: "auto" } },
        { hasWall: true, hasNaturalDetachedHill: true }
      )
    ).toBe("detached");

    // Unwalled towns with a natural hill still pick detached.
    expect(
      resolveCastlePlacementMode(
        doc,
        { seed: "hill-unwalled", wall: "none", castle: { position: "auto", size: "auto" } },
        { hasWall: false, hasNaturalDetachedHill: true }
      )
    ).toBe("detached");

    // Explicit detached still applies on a walled town.
    expect(
      resolveCastlePlacementMode(
        doc,
        {
          seed: "explicit-detached",
          wall: "organic",
          castle: { position: "auto", size: "auto", placementMode: "detached" }
        },
        { hasWall: true }
      )
    ).toBe("detached");
  });

  it("keeps detached in unwalled interior fallbacks while excluding it on walled non-detached fallbacks", () => {
    expect(castlePlacementFallbackOrder("interior", false)).toEqual(["interior", "detached"]);
    expect(castlePlacementFallbackOrder("interior", true)).toEqual(["interior", "inner-wall"]);
    expect(castlePlacementFallbackOrder("outer-wall", true)).not.toContain("detached");
  });

  it("maps legacy position/relationship settings cleanly and blocks interior for bastion citadels", () => {
    const doc = emptyDoc();
    expect(
      resolveCastlePlacementMode(
        doc,
        { seed: "s1", wall: "organic", castle: { position: "central", size: "auto" } },
        { hasWall: true }
      )
    ).toBe("interior");
    expect(
      resolveCastlePlacementMode(
        doc,
        { seed: "s1", wall: "organic", castle: { position: "edge", relationship: "detached", size: "auto" } },
        { hasWall: true }
      )
    ).toBe("detached");
    for (let i = 0; i < 40; i++) {
      const mode = resolveCastlePlacementMode(
        doc,
        { seed: `bastion-${i}`, wall: "bastioned", castle: { position: "auto", size: "auto" } },
        { hasWall: true, bastionCitadel: true }
      );
      expect(mode).not.toBe("interior");
    }
  });

  it("respects Decision 2 (explicit landform on flat) and Decision 3 (auto landform allowed on FMG)", () => {
    const flatDoc = emptyDoc();
    expect(
      resolveCastleSiteTerrain(flatDoc, { seed: "f1", castle: { position: "auto", size: "auto" } }, "detached")
    ).toBe("natural");
    expect(
      resolveCastleSiteTerrain(
        flatDoc,
        { seed: "f1", castle: { position: "auto", size: "auto", siteTerrain: "cliff-crag" } },
        "detached"
      )
    ).toBe("cliff-crag");

    const fmgDoc = emptyDoc();
    fmgDoc.site = {
      kind: "fmg",
      id: "fmg-1",
      revision: 1,
      transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
      center: [0, 0],
      domain: [
        {
          outer: [
            [-200, -200],
            [200, -200],
            [200, 200],
            [-200, 200]
          ],
          holes: []
        }
      ],
      water: [],
      fixedPaths: [],
      crossings: []
    };
    let nonNatural = 0;
    for (let i = 0; i < 40; i++) {
      const t = resolveCastleSiteTerrain(
        fmgDoc,
        { seed: `fmg-s-${i}`, castle: { position: "auto", size: "auto" } },
        "detached"
      );
      if (t !== "natural") nonNatural++;
    }
    expect(nonNatural).toBeGreaterThan(20);
  });

  it("evaluates asymmetric cliff-crag landform with a climbable approach ridge and zero beyond baseRadius", () => {
    const crag: VectorReliefCastleLandformPart = {
      kind: "castle-landform",
      variant: "cliff-crag",
      center: [0, 0],
      summitRadiusMeters: 30,
      baseRadiusMeters: 80,
      riseMeters: 25,
      approachRadians: 0
    };
    expect(reliefPartHeight(crag, [0, 0])).toBe(25);
    expect(reliefPartHeight(crag, [25, 0])).toBe(25);
    expect(reliefPartHeight(crag, [85, 0])).toBe(0);
    // At r = 55 m, the approach direction (+X) is still elevated on the ridge, while the cliff side (-X) has dropped to 0.
    expect(reliefPartHeight(crag, [55, 0])).toBeGreaterThan(5);
    expect(reliefPartHeight(crag, [-55, 0])).toBe(0);
  });

  it("generates all 5 castle placement modes and applies explicit cliff-crag landform on detached castles", () => {
    const modes: ResolvedCastlePlacementMode[] = ["inner-wall", "detached", "outer-wall", "straddling", "interior"];
    for (const mode of modes) {
      const input = syntheticVectorInput(`mode-${mode}`, 220, false, false, [], 2.5, "straight", 1600);
      const result = generateVectorSkeleton(input, {
        ...DEFAULT_VECTOR_GENERATION,
        seed: `mode-${mode}`,
        wall: "organic",
        castle: {
          position: "auto",
          size: "small",
          placementMode: mode,
          ...(mode === "detached" ? { siteTerrain: "cliff-crag" } : {})
        }
      });
      const doc = result.document;
      expect(
        doc.environment?.features[CASTLE_FEATURE_ID],
        `mode=${mode} placement=${doc.generation?.settings.castle?.placement} diags=${JSON.stringify(doc.generation?.diagnostics)}`
      ).toBeDefined();
      expect(doc.generation?.settings.castle?.placement, `mode=${mode}`).toBe(mode);
      if (mode === "detached") {
        const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
        expect(landform).toBeDefined();
        expect(landform?.kind === "castle-landform" && landform.variant).toBe("cliff-crag");
        expect(landform?.kind === "castle-landform" && landform.summitPolygon?.length).toBeGreaterThanOrEqual(4);
        const heightAt = vectorTerrain(doc).heightAt;
        const center = doc.site!.center;
        const castleCenter = landform?.kind === "castle-landform" ? landform.center : center;
        expect(heightAt(castleCenter) - heightAt(center)).toBeGreaterThan(15);
      }
    }
  });

  it("keeps a town castle's low hill in or on the town wall gentle (16–32 m foot, 5–8 m rise), unlike a fort's", () => {
    for (const mode of ["inner-wall", "interior"] as const) {
      const input = syntheticVectorInput(`gentle-${mode}`, 220, false, false, [], 2.5, "straight", 1600);
      const doc = generateVectorSkeleton(input, {
        ...DEFAULT_VECTOR_GENERATION,
        seed: `gentle-${mode}`,
        wall: "organic",
        castle: { position: "auto", size: "small", placementMode: mode, siteTerrain: "low-hill" }
      }).document;
      expect(doc.generation?.settings.castle?.placement, `mode=${mode}`).toBe(mode);
      const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
      expect(landform?.kind, `mode=${mode}`).toBe("castle-landform");
      if (landform?.kind !== "castle-landform") continue;
      const foot = landform.baseRadiusMeters - landform.summitRadiusMeters;
      expect(foot, `mode=${mode}`).toBeGreaterThanOrEqual(16 - 1e-9);
      expect(foot, `mode=${mode}`).toBeLessThanOrEqual(32 + 1e-9);
      expect(landform.riseMeters, `mode=${mode}`).toBeGreaterThanOrEqual(5);
      expect(landform.riseMeters, `mode=${mode}`).toBeLessThanOrEqual(8);
    }
  });

  it("fits detached steep-hill castles to irregular hilltop polygons, keeps terrace under the curtain, and routes approach clear of the castle", () => {
    const input = syntheticVectorInput("steep-hill-1", 220, false, false, [], 2.5, "straight", 1600);
    input.context.historicalPeriod = "highMedieval";
    const doc = generateVectorSkeleton(input, {
      ...DEFAULT_VECTOR_GENERATION,
      seed: "steep-hill-1",
      wall: "organic",
      castle: {
        position: "auto",
        size: "small",
        placementMode: "detached",
        siteTerrain: "steep-hill"
      }
    }).document;

    const feature = doc.environment?.features[CASTLE_FEATURE_ID];
    const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
    const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
    expect(feature).toBeDefined();
    expect(curtain).toBeDefined();
    expect(approach).toBeDefined();

    // Irregular ridge/crown polygon (not restricted to a 4-vertex square).
    expect(feature!.boundary.outer.length).toBeGreaterThanOrEqual(5);
    const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
    expect(landform?.kind === "castle-landform" && landform.summitPolygon?.length).toBeGreaterThanOrEqual(5);

    // Foundation terrace stays under the outer curtain wall rather than spanning the full precinct boundary.
    const assembly = vectorCastleAssembly(doc);
    expect(assembly).toBeDefined();
    if (assembly?.terrace) {
      const terraceArea = Math.abs(regionArea({ outer: assembly.terrace, holes: [] }));
      const boundaryArea = Math.abs(regionArea(feature!.boundary));
      expect(terraceArea).toBeLessThan(boundaryArea * 0.85);
    }

    // Approach road meets the castle gate and never cuts through the curtain interior.
    const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === curtain!.id);
    expect(gate).toBeDefined();
    const gatePoint = evaluateAnchor(curtain!, gate!.anchor);
    const approachPts = samplePath(approach!).map(s => s.point);
    const startDist = Math.hypot(approachPts[0][0] - gatePoint[0], approachPts[0][1] - gatePoint[1]);
    const endDist = Math.hypot(approachPts.at(-1)![0] - gatePoint[0], approachPts.at(-1)![1] - gatePoint[1]);
    expect(Math.min(startDist, endDist)).toBeLessThan(2);

    const curtainRing = samplePath(curtain!).map(s => s.point);
    const interiorSamples = approachPts.filter(
      p => Math.hypot(p[0] - gatePoint[0], p[1] - gatePoint[1]) > 4 && pointInPolygon(p, curtainRing)
    );
    expect(interiorSamples.length).toBe(0);

    // Non-castle roads (suburban approaches to the town gates) stay completely clear of the castle's hill landform.
    expect(landform?.kind).toBe("castle-landform");
    if (landform?.kind === "castle-landform") {
      for (const road of Object.values(doc.paths)) {
        if (road.role !== "road" || road.id.startsWith(`${CASTLE_FEATURE_ID}:`)) continue;
        for (const s of samplePath(road)) {
          expect(reliefPartHeight(landform, s.point), `road=${road.id}`).toBe(0);
        }
      }
    }
  });

  it("keeps unwalled town blocks and houses clear of a detached castle's landform slopes", () => {
    const input = syntheticVectorInput("unwalled-hill", 180, false, false, [], 2.5, "straight", 1600);
    input.context.historicalPeriod = "highMedieval";
    const skeleton = generateVectorSkeleton(input, {
      ...DEFAULT_VECTOR_GENERATION,
      seed: "unwalled-hill",
      wall: "none",
      castle: {
        position: "auto",
        size: "small",
        placementMode: "detached",
        siteTerrain: "steep-hill"
      }
    }).document;
    const urban = generateVectorUrban(skeleton, {
      ...DEFAULT_VECTOR_URBAN,
      population: 1000,
      lotOccupancy: 1
    });

    const landform = urban.environment?.relief?.parts.find(p => p.kind === "castle-landform");
    expect(landform?.kind).toBe("castle-landform");
    if (landform?.kind === "castle-landform") {
      for (const p of Object.values(urban.placements)) {
        expect(reliefPartHeight(landform, p.anchor), `placement=${p.id}`).toBe(0);
      }
      for (const r of Object.values(urban.regions)) {
        if (r.kind !== "district") continue;
        for (const pt of r.outer) {
          expect(reliefPartHeight(landform, pt), `district=${r.id}`).toBe(0);
        }
      }
    }
  });
});
