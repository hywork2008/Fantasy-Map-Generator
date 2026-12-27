import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { validateVectorForest } from "@/city-editor/generators/vector/forest";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { resolveFortTerrainArchetype } from "@/city-editor/generators/vector/terrain/fortTerrainArchetypes";
import {
  createHeightmapGrid,
  TERRAIN_STANDARD_GRID_SIZE
} from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { extractSteepSlopePolygons } from "@/city-editor/generators/vector/terrain/heightmapHydrology";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import {
  FORT_TERRAIN_ARCHETYPES,
  TERRAIN_ARCHETYPES,
  type TerrainArchetype
} from "@/city-editor/types/generationSettings";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest, vectorTerrainRequest } from "./editorCity";
import { DEFAULT_VECTOR_GENERATION } from "./pipeline";
import { generateVectorTerrain } from "./terrainGeneration";

function makeSyntheticFmgDescriptor(seed: string): BurgSiteDescriptor {
  const size = 33;
  const spacingMeters = 40;
  const half = ((size - 1) * spacingMeters) / 2;
  const elevationsMeters: number[] = [];
  const waterMask: (0 | 1)[] = [];
  for (let r = 0; r < size; r++) {
    const y = -half + r * spacingMeters;
    for (let c = 0; c < size; c++) {
      const x = -half + c * spacingMeters;
      elevationsMeters.push(25 + ((y + half) / (2 * half)) * 45 + Math.abs(x) * 0.03);
      waterMask.push(0);
    }
  }
  return {
    version: 3,
    burg: {
      id: 101,
      name: "Testburg",
      group: "town",
      type: "Highland",
      seed,
      population: 1200,
      dwellings: 240,
      capital: false,
      port: false,
      citadel: false,
      plaza: true,
      walls: true,
      temple: true,
      shanty: false
    },
    frame: {
      originMapUnits: [100, 100],
      metersPerMapUnit: 20,
      extentMeters: 1200,
      cityRadiusMeters: 220
    },
    climate: {
      temperatureC: 11,
      biomeId: 6,
      biomeKey: "temperate-deciduous-forest",
      biomeName: "Temperate deciduous forest",
      annualPrecipitationMm: 780
    },
    biome: {
      id: 6,
      key: "temperate-deciduous-forest",
      name: "Temperate deciduous forest",
      color: "#669944",
      tags: ["forest"]
    },
    terrain: {
      elevationMeters: 48,
      downhillAzimuthDeg: 180,
      gradePercent: 4.5,
      heightfield: { size, spacingMeters, elevationsMeters, waterMask }
    },
    rivers: [],
    waterbody: null,
    roads: [],
    suggestedGates: 2,
    suggestedArchetype: "crossroads"
  };
}

describe("generateVectorTerrain (Phase T2)", () => {
  it("generates all 12 terrain archetypes across 3 seeds within budget, valid schema, and downhill rivers", () => {
    // Warm up JIT once before measuring individual generations.
    generateVectorTerrain(undefined, {
      seed: "warmup",
      terrainGeneration: { archetype: "rolling-hills" }
    });

    const seeds = ["alpha", "beta", "gamma"];
    for (const archetype of TERRAIN_ARCHETYPES) {
      for (const seedTag of seeds) {
        const seed = `t2-${archetype}-${seedTag}`;
        const phases: Record<string, number> = {};
        const t0 = performance.now();
        const { document: doc } = generateVectorTerrain(
          undefined,
          {
            seed,
            terrainGeneration: { archetype }
          },
          (phase, ms) => {
            phases[phase] = Math.round(ms);
          }
        );
        const elapsedMs = performance.now() - t0;

        expect(
          elapsedMs,
          `${archetype}/${seedTag} elapsedMs ${JSON.stringify(phases)} rivers=${Object.values(doc.paths)
            .filter(p => p.role === "river")
            .map(p =>
              p.source.kind === "curve" ? p.source.segments.length : 0
            )} forest=${doc.environment?.forest?.regions.length ?? 0}:${doc.environment?.forest?.regions.reduce((n, r) => n + r.outer.length, 0) ?? 0}`
        ).toBeLessThan(300);
        expect(validateVectorDocument(doc), `${archetype}/${seedTag} validation`).toEqual([]);
        expect(doc.site?.domain).toEqual([]);
        expect(doc.urban).toBeUndefined();
        expect(doc.context.terrainSummary?.archetype).toBe(archetype);

        const relief = doc.environment?.relief;
        expect(relief).toBeDefined();
        expect(relief!.channelMode).toBe("follow-heightmap");
        expect(relief!.shoreMode).toBe("heightmap-level");
        expect(JSON.stringify(relief).length, `${archetype}/${seedTag} relief JSON`).toBeLessThanOrEqual(150_000);

        const lattice = relief!.parts.find((p): p is VectorReliefLatticePart => p.kind === "lattice");
        expect(lattice?.columns).toBe(TERRAIN_STANDARD_GRID_SIZE);
        expect(lattice?.rows).toBe(TERRAIN_STANDARD_GRID_SIZE);

        const terrain = vectorTerrain(doc);
        const rivers = Object.values(doc.paths).filter(p => p.role === "river");
        for (const river of rivers) {
          const allSamples = samplePath(river).map(s => s.point);
          const step = Math.max(1, Math.floor(allSamples.length / 20));
          const samples = allSamples.filter((_, i) => i % step === 0 || i === allSamples.length - 1);
          expect(samples.length).toBeGreaterThanOrEqual(2);
          const startH = terrain.heightAt(samples[0]);
          const endH = terrain.heightAt(samples[samples.length - 1]);
          expect(startH, `${archetype}/${seedTag} river ${river.id} start > end`).toBeGreaterThan(endH);

          // Step-by-step downstream check along the heightmap channel.
          let prev = startH;
          for (let i = 1; i < samples.length; i++) {
            const cur = terrain.heightAt(samples[i]);
            expect(cur).toBeLessThanOrEqual(prev + 0.5);
            prev = cur;
          }
        }
      }
    }
  });

  it("satisfies morphological signatures for omega-meander, coastal-pass, deep-gorge, lakeside, and river-confluence", () => {
    // 1. omega-meander: elevated core inside bend above river channel
    const omega = generateVectorTerrain(undefined, {
      seed: "morph-omega",
      terrainGeneration: { archetype: "omega-meander", rotationDegrees: 0 }
    }).document;
    const omegaTerrain = vectorTerrain(omega);
    const omegaRivers = Object.values(omega.paths).filter(p => p.role === "river");
    expect(omegaRivers.length).toBe(1);
    const omegaSamples = samplePath(omegaRivers[0]).map(s => s.point);
    const minRiverH = Math.min(...omegaSamples.map(p => omegaTerrain.heightAt(p)));
    expect(omegaTerrain.heightAt([0, 35])).toBeGreaterThan(minRiverH + 15);

    // 2. coastal-pass (Thermopylae): coastal sea + low traversable pass band + tall steep inland wall
    const pass = generateVectorTerrain(undefined, {
      seed: "morph-pass",
      terrainGeneration: { archetype: "coastal-pass", rotationDegrees: 0 }
    }).document;
    expect(pass.context.terrainSummary?.hasCoast).toBe(true);
    expect(pass.site?.water.length).toBeGreaterThanOrEqual(1);
    expect(pass.context.terrainSummary!.maxElevationMeters).toBeGreaterThanOrEqual(80);
    const passTerrain = vectorTerrain(pass);
    // East coast (`rotationDegrees: 0` => seaSide "east"), pass corridor centered near x = +85 m.
    const passSamples = [-200, -100, 0, 100, 200].map(y => passTerrain.heightAt([85, y]));
    for (const h of passSamples) {
      expect(h).toBeGreaterThanOrEqual(4);
      expect(h).toBeLessThanOrEqual(15);
    }

    // 3. deep-gorge: dramatic canyon walls with river flowing along floor
    const gorge = generateVectorTerrain(undefined, {
      seed: "morph-gorge",
      terrainGeneration: { archetype: "deep-gorge" }
    }).document;
    const gorgeSummary = gorge.context.terrainSummary!;
    expect(gorgeSummary.maxElevationMeters - gorgeSummary.minElevationMeters).toBeGreaterThanOrEqual(60);
    expect(gorgeSummary.riverCount).toBeGreaterThanOrEqual(1);

    // 4. lakeside: lake water body extracted with connected stream(s)
    const lakeside = generateVectorTerrain(undefined, {
      seed: "morph-lake",
      terrainGeneration: { archetype: "lakeside" }
    }).document;
    expect(lakeside.context.terrainSummary?.lakeCount).toBeGreaterThanOrEqual(1);
    expect(lakeside.site?.water.some(w => w.id.includes("lake"))).toBe(true);

    // 5. river-confluence: 2 rivers present
    const confluence = generateVectorTerrain(undefined, {
      seed: "morph-conf",
      terrainGeneration: { archetype: "river-confluence" }
    }).document;
    expect(confluence.context.terrainSummary?.riverCount).toBe(2);
  });

  it("applies waterPreset overrides cleanly on inland archetypes", () => {
    const noneDoc = generateVectorTerrain(undefined, {
      seed: "wp-none",
      terrainGeneration: { archetype: "rolling-hills", waterPreset: "none" }
    }).document;
    expect(noneDoc.context.terrainSummary?.riverCount).toBe(0);
    expect(noneDoc.site?.water).toEqual([]);

    const coastDoc = generateVectorTerrain(undefined, {
      seed: "wp-coast",
      terrainGeneration: { archetype: "rolling-hills", waterPreset: "coast" }
    }).document;
    expect(coastDoc.context.terrainSummary?.hasCoast).toBe(true);
    expect(coastDoc.site?.water.length).toBeGreaterThanOrEqual(1);

    const lakeDoc = generateVectorTerrain(undefined, {
      seed: "wp-lake",
      terrainGeneration: { archetype: "rolling-hills", waterPreset: "lake" }
    }).document;
    expect(lakeDoc.context.terrainSummary?.lakeCount).toBeGreaterThanOrEqual(1);

    const twoDoc = generateVectorTerrain(undefined, {
      seed: "wp-two",
      terrainGeneration: { archetype: "rolling-hills", waterPreset: "two-rivers" }
    }).document;
    expect(twoDoc.context.terrainSummary?.riverCount).toBe(2);
  });

  it("defaults forest to surroundings (excluding water/cliffs) and honors legacy override", () => {
    const crag = generateVectorTerrain(undefined, {
      seed: "forest-default",
      terrainGeneration: { archetype: "isolated-crag" }
    }).document;
    expect(crag.environment?.forest?.mode).toBe("surroundings");
    expect(crag.environment?.forest?.regions.length).toBeGreaterThan(0);
    expect(validateVectorForest(crag)).toEqual([]);

    // A density alone grows the woodland of the default mode at that density.
    const [byDefault, chosen] = [{}, { mode: "surroundings" as const }].map(
      mode =>
        generateVectorTerrain(undefined, {
          seed: "forest-default",
          terrainGeneration: { archetype: "isolated-crag" },
          forestSettings: { ...mode, density: "dense" }
        }).document.environment?.forest
    );
    expect(byDefault).toMatchObject({ mode: "surroundings", density: "dense" });
    expect(byDefault).toEqual(chosen);

    // Confirm steep polygon extraction produces non-empty zones on dramatic cliffs.
    const lattice = crag.environment!.relief!.parts.find((p): p is VectorReliefLatticePart => p.kind === "lattice")!;
    const grid = createHeightmapGrid([0, 0], crag.frame.extentMeters, lattice.columns);
    grid.elevations.set(lattice.elevationsMeters);
    expect(extractSteepSlopePolygons(grid, 0.7, 600).length).toBeGreaterThan(0);

    const legacy = generateVectorTerrain(undefined, {
      seed: "forest-legacy",
      terrainGeneration: { archetype: "rolling-hills" },
      forestSettings: { version: 1, mode: "legacy", density: "standard" }
    }).document;
    expect(legacy.environment?.forest).toBeUndefined();
    expect(validateVectorDocument(legacy)).toEqual([]);
  });

  it("switches between FMG upsampling on archetype='auto' and fresh archetype on explicit choice", () => {
    const descriptor = makeSyntheticFmgDescriptor("fmg-link-1");

    const fmgAuto = generateVectorTerrain(undefined, {
      seed: "fmg-auto",
      descriptor,
      terrainGeneration: { archetype: "auto" }
    }).document;
    expect(fmgAuto.site?.kind).toBe("fmg");
    expect(fmgAuto.environment?.relief?.source).toBe("fmg");
    const autoLattice = fmgAuto.environment!.relief!.parts[0] as VectorReliefLatticePart;
    expect(autoLattice.columns).toBe(TERRAIN_STANDARD_GRID_SIZE);
    expect(TERRAIN_ARCHETYPES).toContain(fmgAuto.context.terrainSummary!.archetype as TerrainArchetype);
    expect(validateVectorDocument(fmgAuto)).toEqual([]);

    const explicit = generateVectorTerrain(undefined, {
      seed: "fmg-explicit",
      descriptor,
      terrainGeneration: { archetype: "deep-gorge" }
    }).document;
    expect(explicit.site?.kind).toBe("fmg");
    expect(explicit.environment?.relief?.source).toBe("settings");
    expect(explicit.context.terrainSummary?.archetype).toBe("deep-gorge");
    expect(validateVectorDocument(explicit)).toEqual([]);
  });

  it("routes terrain requests through vectorTerrainRequest and dispatchVectorGeneration", () => {
    const { source, task } = vectorTerrainRequest(undefined, {
      seed: "dispatch-terrain-1",
      extentMeters: 1200,
      terrainGeneration: { archetype: "mountain-pass" }
    });
    const res = dispatchVectorGeneration(source, task);
    expect(validateVectorDocument(res.document)).toEqual([]);
    expect(res.document.context.terrainSummary?.archetype).toBe("mountain-pass");
  });
});

describe("natural ground of a fort", () => {
  it("lays every landform with a river and the sea asked for, the river running down to the edge or the shore", () => {
    for (const landform of FORT_TERRAIN_ARCHETYPES) {
      const doc = generateVectorTerrain(undefined, {
        seed: `ground-${landform}`,
        extentMeters: 1200,
        fort: { landform, reliefClass: "upland", river: true, sea: true }
      }).document;
      expect(validateVectorDocument(doc), landform).toEqual([]);
      const heightAt = vectorTerrain(doc).heightAt,
        rivers = Object.values(doc.paths).filter(path => path.role === "river"),
        course = samplePath(rivers[0]).map(sample => sample.point);
      expect(rivers, landform).toHaveLength(1);
      let lowest = Infinity;
      for (const point of course) {
        expect(heightAt(point), landform).toBeLessThanOrEqual(lowest + 0.05);
        lowest = Math.min(lowest, heightAt(point));
      }
      expect(doc.site?.water.length, landform).toBeGreaterThan(0);
    }
  });

  it("is laid for a fort alone, unless its terrain is off, and is the same for the same seed", () => {
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      request = (extra: object) => {
        const editorInput = {
          seed: "g",
          frame,
          lotOccupancy: 1,
          settings: {
            ...defaultGenerationSettings(),
            settlementGroup: "fort" as const,
            population: defaultPopulationSettings(200),
            ...extra
          }
        };
        return vectorCityRequest(
          editorInput,
          { ...defaultVectorCityChoices(editorInput), seed: "g", targetPopulation: 200 },
          () => {
            throw new Error("editor input expected");
          }
        );
      };
    expect(request({ settlementGroup: "town" }).task).not.toHaveProperty("ground");
    const off = request({ fortTerrain: "off" });
    expect(off.task).not.toHaveProperty("ground");
    const plain = dispatchVectorGeneration(off.source, { ...off.task, landUse: false }).document;
    expect(validateVectorDocument(plain)).toEqual([]);
    expect((plain.environment?.relief?.parts ?? []).some(p => p.kind === "lattice")).toBe(false);
    const { source, task } = request({ fortTerrain: "spur-fort" }),
      [a, b] = [0, 1].map(() => dispatchVectorGeneration(source, { ...task, landUse: false }).document);
    expect(a.environment?.relief).toEqual(b.environment?.relief);
    expect(a.environment?.relief?.parts).toHaveLength(1);
    expect(a.context.fortStronghold).toMatchObject({ archetype: "spur-fort" });
    expect(a.context.fortStronghold!.castleRiseMeters).toBeGreaterThan(5);
  });

  it("keeps an FMG city's own heights under a fort", () => {
    const descriptor = makeSyntheticFmgDescriptor("fmg-fort"),
      fort = { landform: "spur-fort" as const, river: false, sea: false },
      bare = generateVectorTerrain(undefined, { seed: "f", descriptor }).document,
      doc = generateVectorTerrain(undefined, { seed: "f", descriptor, fort }).document,
      castle = {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "f",
        wall: "none" as const,
        settlement: "fort" as const,
        settlementGroup: "fort" as const,
        castle: { position: "central" as const, size: "auto" as const, garrison: 120 }
      },
      held = generateVectorTerrain(undefined, {
        seed: "f",
        descriptor,
        fort: { ...fort, castle, population: 120 }
      }).document;
    expect(validateVectorDocument(doc)).toEqual([]);
    // Its castle is laid on those heights too: the same land under it.
    expect(validateVectorDocument(held)).toEqual([]);
    expect(held.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
    expect(held.environment?.relief?.parts).toEqual(doc.environment?.relief?.parts);
    for (const p of [
      [0, 0],
      [300, -200],
      [-350, 250]
    ] as [number, number][])
      expect(Math.abs(vectorTerrain(doc).heightAt(p) - vectorTerrain(bare).heightAt(p))).toBeLessThan(5);
  });

  it("draws lone hills for at most a fifth of inland forts", () => {
    const drawn = Array.from({ length: 2000 }, (_, i) => resolveFortTerrainArchetype({ seed: `n${i}` })),
      lone = drawn.filter(name => name === "summit-crag" || name === "pinnacle" || name === "mesa").length;
    expect(lone / drawn.length).toBeLessThan(0.225);
  });
});
