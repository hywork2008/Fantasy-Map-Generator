import { describe, expect, it } from "vitest";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { reliefPartHeight } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { ResolvedCastlePlacementMode } from "@/city-editor/types/castle";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorReliefCastleLandformPart } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { resolveCastlePlacementMode, resolveCastleSiteTerrain } from "./castlePlacementMode";

const emptyDoc = (): Pick<VectorCityDocument, "site" | "environment"> => ({
  site: undefined,
  environment: { features: {} }
});

describe("castlePlacementMode and castle site terrain", () => {
  it("follows historical frequency order (4 > 1 > 2 > 3 > 5) on walled towns with relief", () => {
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
    expect(counts["inner-wall"]).toBeGreaterThan(counts.detached);
    expect(counts.detached).toBeGreaterThan(counts["outer-wall"]);
    expect(counts["outer-wall"]).toBeGreaterThan(counts.straddling);
    expect(counts.straddling).toBeGreaterThan(counts.interior);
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
        const heightAt = vectorTerrain(doc).heightAt;
        const center = doc.site!.center;
        const castleCenter = landform?.kind === "castle-landform" ? landform.center : center;
        expect(heightAt(castleCenter) - heightAt(center)).toBeGreaterThan(15);
      }
    }
  });
});
