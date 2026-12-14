import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import {
  applyFortStrongholdRelief,
  fmgRelief,
  fortStrongholdRelief,
  reliefHeightFunction
} from "@/city-editor/generators/vector/relief";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { sampleTerrainFieldMetrics } from "@/city-editor/generators/vector/validation/fortTerrainMetrics";
import { FORT_TERRAIN_ARCHETYPES, type FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";
import { resolveFortTerrainArchetype } from "./fortTerrainArchetypes";
import { STRONGHOLD_MAX_RISE_METERS } from "./strongholdBlueprint";

function makeCoastDoc(seed: string): ReturnType<typeof createVectorDocument> {
  const doc = createVectorDocument(seed, 1200);
  doc.site = {
    kind: "synthetic",
    id: "t2-coast",
    revision: 0,
    transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
    center: [0, 0],
    domain: [
      {
        outer: [
          [-600, -600],
          [600, -600],
          [600, 600],
          [-600, 600]
        ],
        holes: []
      }
    ],
    water: [
      {
        id: "fmg-coast:sea",
        polygons: [
          {
            outer: [
              [220, -600],
              [600, -600],
              [600, 600],
              [220, 600]
            ],
            holes: []
          }
        ]
      }
    ],
    fixedPaths: [],
    crossings: []
  };
  return doc;
}

describe("fortTerrainArchetypes (Phase T2)", () => {
  it("resolves weighted auto-selection across environments, styles, and explicit overrides", () => {
    expect(resolveFortTerrainArchetype({ seed: "off", fortTerrain: "off" })).toBeUndefined();
    expect(resolveFortTerrainArchetype({ seed: "explicit", fortTerrain: "mountain-pass" })).toBe("mountain-pass");
    expect(resolveFortTerrainArchetype({ seed: "tpl", terrainTemplate: "spur" })).toBeUndefined();

    let lowlandCount = 0;
    const total = 200;
    for (let i = 0; i < total; i++) {
      const a = resolveFortTerrainArchetype({ seed: `t2-inland-${i}` });
      expect(a).toBeDefined();
      if (a === "lowland-moated") lowlandCount++;
    }
    // §3.2 / §10-5: ~90% upland strongholds, ~10% lowland-moated.
    expect(lowlandCount).toBeGreaterThanOrEqual(8);
    expect(lowlandCount).toBeLessThanOrEqual(38);

    // Motte-and-bailey favors lowland-moated (75%) or river-bend / escarpment-edge.
    let motteLow = 0;
    for (let i = 0; i < 60; i++) {
      if (resolveFortTerrainArchetype({ seed: `m-${i}`, castleStyle: "motte-bailey" }) === "lowland-moated") motteLow++;
    }
    expect(motteLow).toBeGreaterThan(30);

    // River + coast prioritizes coastal-headland and river-bend.
    const rcCounts = new Map<FortTerrainArchetype, number>();
    for (let i = 0; i < 120; i++) {
      const a = resolveFortTerrainArchetype({ seed: `rc-${i}`, hasRivers: true, hasCoast: true })!;
      rcCounts.set(a, (rcCounts.get(a) ?? 0) + 1);
    }
    expect((rcCounts.get("coastal-headland") ?? 0) + (rcCounts.get("river-bend") ?? 0)).toBeGreaterThan(45);

    // Explicit elevationPreset & approachMode constraints (§3.2 / §6.1).
    expect(["mountain-pass", "river-bend", "spur-fort"]).toContain(
      resolveFortTerrainArchetype({ seed: "val", elevationPreset: "valley" })
    );
    expect(["lowland-moated", "river-bend", "escarpment-edge"]).toContain(
      resolveFortTerrainArchetype({ seed: "moat", approachMode: "barbican-moat" })
    );
  });

  it.each(FORT_TERRAIN_ARCHETYPES)("builds valid two-tier relief under 45 KB for %s", archetype => {
    const doc =
      archetype === "coastal-headland"
        ? makeCoastDoc(`t2-${archetype}`)
        : createVectorDocument(`t2-${archetype}`, 2400);
    if (archetype === "river-bend") {
      doc.paths.river0 = {
        id: "river0",
        revision: 0,
        role: "river",
        origin: "manual",
        editPolicy: "fixed",
        source: curveSource(
          [
            [-1200, 320],
            [-320, 200],
            [0, -140],
            [340, 210],
            [1200, 300]
          ],
          "polyline",
          false
        ),
        width: { leftMeters: 14, rightMeters: 14, stations: [] }
      };
    }
    const res = applyFortStrongholdRelief(doc, { fortTerrain: archetype }, `t2-${archetype}`)!;
    expect(res).toBeDefined();
    expect(res.archetype).toBe(archetype);
    expect(res.totalJsonChars).toBeLessThan(45_000);
    expect(validateVectorDocument(doc)).toEqual([]);

    const m = sampleTerrainFieldMetrics(reliefHeightFunction(res.relief), [0, 0], 1100);
    if (archetype === "lowland-moated") {
      expect(m.totalReliefMeters).toBeGreaterThanOrEqual(8);
      expect(m.totalReliefMeters).toBeLessThanOrEqual(34);
    } else {
      expect(m.totalReliefMeters).toBeGreaterThanOrEqual(20);
      expect(m.aspectEntropy).toBeGreaterThan(0.5);
    }
  });

  it("clamps sea polygons to <= 0 m, enforces monotonic river bed, and respects frameScale & elevationRelief clamp", () => {
    const coastDoc = makeCoastDoc("t2-sea-clamp");
    const coastRes = fortStrongholdRelief(coastDoc, { fortTerrain: "coastal-headland" }, "t2-sea-clamp")!;
    const coastHeight = reliefHeightFunction(coastRes.relief);
    const seaLat = coastRes.relief.parts.filter((p): p is VectorReliefLatticePart => p.kind === "lattice");
    expect(seaLat).toHaveLength(2);
    // Lattice elevation (before noise) strictly <= 0 over deep sea polygon [350, 0]..[550, 200].
    const latticeOnlyAt = reliefHeightFunction({ ...coastRes.relief, parts: seaLat });
    expect(latticeOnlyAt([380, 0])).toBeLessThanOrEqual(0.05);
    expect(latticeOnlyAt([460, 220])).toBeLessThanOrEqual(0.05);
    expect(Number.isFinite(coastHeight([0, 0]))).toBe(true);

    // Real river path monotonic downstream trough carving.
    const riverDoc = createVectorDocument("t2-river-mono", 2400);
    riverDoc.paths.r0 = {
      id: "r0",
      revision: 0,
      role: "river",
      origin: "manual",
      editPolicy: "fixed",
      source: curveSource(
        [
          [-600, 120],
          [-200, 40],
          [200, -30],
          [600, 80]
        ],
        "polyline",
        false
      ),
      width: { leftMeters: 12, rightMeters: 12, stations: [] }
    };
    const rRes = fortStrongholdRelief(riverDoc, { fortTerrain: "river-bend" }, "t2-river-mono")!;
    const rLatAt = reliefHeightFunction({
      ...rRes.relief,
      parts: rRes.relief.parts.filter(p => p.kind === "lattice")
    });
    const riverPts = samplePath(riverDoc.paths.r0).map(s => s.point);
    const startH = rLatAt(riverPts[0]);
    const endH = rLatAt(riverPts[riverPts.length - 1]);
    expect(endH).toBeLessThanOrEqual(startH + 2);

    // `elevationRelief = 8` raises the castle until the cap on its rise holds it (steep-stronghold §5.2): no clamp of
    // the whole relief any more.
    const scaled = fortStrongholdRelief(
      createVectorDocument("t2-scale-8", 2400),
      { fortTerrain: "summit-crag", elevationRelief: 8 },
      "t2-scale-8"
    )!;
    expect(scaled.blueprint.capped).toBe(true);
    expect(scaled.blueprint.summitRise).toBeLessThanOrEqual(STRONGHOLD_MAX_RISE_METERS);
    expect(scaled.blueprint.askedRise).toBeGreaterThan(scaled.blueprint.summitRise);

    // `frameScale` invariance: changing `extentMeters` while preserving `townExtentMeters` & `rangeExtentMeters` gives identical lattices.
    const d1 = createVectorDocument("t2-fs", 1200);
    d1.frame.townExtentMeters = 800;
    d1.frame.rangeExtentMeters = 3600;
    const d2 = createVectorDocument("t2-fs", 2400);
    d2.frame.townExtentMeters = 800;
    d2.frame.rangeExtentMeters = 3600;
    const fs1 = fortStrongholdRelief(d1, { fortTerrain: "spur-fort" }, "t2-fs")!;
    const fs2 = fortStrongholdRelief(d2, { fortTerrain: "spur-fort" }, "t2-fs")!;
    expect(fs1.relief.parts.filter(p => p.kind === "lattice")).toEqual(
      fs2.relief.parts.filter(p => p.kind === "lattice")
    );
  });

  it("overlays onto FMG 17x17 low-frequency relief while preserving base band and document validity (§4.5-3)", () => {
    const doc = createVectorDocument("t2-fmg", 1800);
    const base = fmgRelief(
      {
        size: 17,
        spacingMeters: 112.5,
        elevationsMeters: Array.from({ length: 17 * 17 }, (_, i) => {
          const r = Math.floor(i / 17);
          const c = i % 17;
          return 420 + r * 6 + c * 4;
        })
      },
      "t2-fmg"
    )!;
    doc.environment = { features: {}, hidden: [], relief: base };

    const res = applyFortStrongholdRelief(doc, { fortTerrain: "ridge-crest" }, "t2-fmg")!;
    expect(res.relief.source).toBe("fmg");
    expect(res.relief.parts[0].kind).toBe("lattice");
    expect((res.relief.parts[0] as VectorReliefLatticePart).columns).toBe(17);
    const fine = res.relief.parts.filter((p): p is VectorReliefLatticePart => p.kind === "lattice")[1];
    expect(fine.columns).toBe(65);
    const fineMean = fine.elevationsMeters.reduce((s, v) => s + v, 0) / fine.elevationsMeters.length;
    expect(Math.abs(fineMean)).toBeLessThan(0.5);
    expect(validateVectorDocument(doc)).toEqual([]);
    // The map's heights (a mean over 350 m) make it a mountain; the document says how high it was built (§13).
    expect(res.blueprint.reliefClass).toBe("mountain");
    expect(doc.context.fortStronghold).toEqual({
      reliefClass: "mountain",
      archetype: "ridge-crest",
      castleRiseMeters: Math.round(res.blueprint.summitRise * 10) / 10
    });
    // A class asked for wins over the one the map's heights give (§5.1, decision 2).
    const asked = fortStrongholdRelief(doc, { fortTerrain: "ridge-crest", fortRelief: "hill" }, "t2-fmg")!;
    expect(asked.blueprint.reliefClass).toBe("hill");

    // Also verifies `elevationPreset` macro composition retains a `preset` part alongside lattices.
    const macroDoc = createVectorDocument("t2-macro", 2400);
    const macroRes = fortStrongholdRelief(macroDoc, { fortTerrain: "auto", elevationPreset: "valley" }, "t2-macro")!;
    expect(macroRes.relief.parts.some(p => p.kind === "preset")).toBe(true);
    expect(macroRes.relief.parts.filter(p => p.kind === "lattice")).toHaveLength(2);
    // Keep unused Point/VectorPolygon imports clean if not referenced separately.
    const dummy: [Point, VectorPolygon] | undefined = undefined;
    expect(dummy).toBeUndefined();
  });

  it("follows §6.1 interaction matrix across fortTerrain, elevationPreset, terrainField, approachMode and siteTerrain", () => {
    // 1. `fortTerrain: "off"` always suppresses broad stronghold terrain.
    expect(resolveFortTerrainArchetype({ seed: "m1", fortTerrain: "off", elevationPreset: "valley" })).toBeUndefined();
    // 2. Explicit `terrainField.template` (except `"cells"`) suppresses `"auto"` stronghold terrain, whereas explicit archetype overrides.
    expect(resolveFortTerrainArchetype({ seed: "m2", fortTerrain: "auto", terrainTemplate: "crag" })).toBeUndefined();
    expect(resolveFortTerrainArchetype({ seed: "m2", fortTerrain: "spur-fort", terrainTemplate: "crag" })).toBe(
      "spur-fort"
    );
    expect(resolveFortTerrainArchetype({ seed: "m2", fortTerrain: "auto", terrainTemplate: "cells" })).toBeDefined();
    // 3. Explicit `elevationPreset` filters compatible archetypes while macro-composing.
    expect(["escarpment-edge", "spur-fort", "coastal-headland", "cuesta-crest"]).toContain(
      resolveFortTerrainArchetype({ seed: "m3", fortTerrain: "auto", elevationPreset: "slope" })
    );
    expect(["summit-crag", "ridge-crest", "spur-fort", "crag-and-tail", "pinnacle"]).toContain(
      resolveFortTerrainArchetype({ seed: "m4", fortTerrain: "auto", elevationPreset: "dome" })
    );
    expect(["lowland-moated", "summit-crag", "pinnacle"]).toContain(
      resolveFortTerrainArchetype({ seed: "m5", fortTerrain: "auto", elevationPreset: "basin" })
    );
    // 4. Explicit `castle.siteTerrain: "low-hill"` and `"cliff-crag"` align with compatible archetypes.
    expect(["spur-fort", "escarpment-edge", "river-bend", "crag-and-tail", "lowland-moated"]).toContain(
      resolveFortTerrainArchetype({ seed: "m6", fortTerrain: "auto", siteTerrain: "low-hill" })
    );
    expect(resolveFortTerrainArchetype({ seed: "m7", fortTerrain: "auto", siteTerrain: "cliff-crag" })).not.toBe(
      "lowland-moated"
    );
  });
});
