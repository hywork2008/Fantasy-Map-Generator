import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { cropVectorCityToMap } from "@/city-editor/generators/vector/generation/mapCrop";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { generateVectorTerrain } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import {
  createHeightmapGrid,
  type HeightmapGrid,
  TERRAIN_STANDARD_GRID_SIZE
} from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import {
  applyBrushDab,
  applyBrushStrokeSegment,
  applyGlobalTerrainErode,
  applyGlobalTerrainSmooth,
  applyTerrainRamp,
  bakeRockMassesToLattice,
  commitSculptedGridToDocument,
  DEFAULT_TERRAIN_BRUSH_SETTINGS,
  extractSculptableGrid,
  falloffWeight,
  MAX_SCULPT_ELEVATION_METERS,
  MIN_SCULPT_ELEVATION_METERS,
  normalizeBrushSettings,
  sampleHeightmapGrid,
  sampleSculptCursorInfo,
  type TerrainBrushSettings
} from "./terrainSculpt";

function makeFlatGrid(elevationMeters = 0, extentMeters = 1200): HeightmapGrid {
  const grid = createHeightmapGrid([0, 0], extentMeters, TERRAIN_STANDARD_GRID_SIZE);
  grid.elevations.fill(elevationMeters);
  return grid;
}

function maxLocalSlope(grid: HeightmapGrid): number {
  let best = 0;
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.columns; c++) {
      const idx = r * grid.columns + c;
      if (c + 1 < grid.columns) {
        best = Math.max(best, Math.abs(grid.elevations[idx + 1] - grid.elevations[idx]) / grid.spacingMeters);
      }
      if (r + 1 < grid.rows) {
        best = Math.max(
          best,
          Math.abs(grid.elevations[idx + grid.columns] - grid.elevations[idx]) / grid.spacingMeters
        );
      }
    }
  }
  return best;
}

describe("terrainSculpt", () => {
  it("evaluates falloff curves and normalizes brush settings safely", () => {
    for (const falloff of ["smooth", "sharp", "plateau"] as const) {
      expect(falloffWeight(0, falloff)).toBe(1);
      expect(falloffWeight(-0.2, falloff)).toBe(1);
      expect(falloffWeight(1, falloff)).toBe(0);
      expect(falloffWeight(1.5, falloff)).toBe(0);
    }
    expect(falloffWeight(0.5, "plateau")).toBe(1);
    expect(falloffWeight(0.5, "sharp")).toBeCloseTo(0.25, 6);
    expect(falloffWeight(0.5, "smooth")).toBeCloseTo(0.5, 6);

    const normalized = normalizeBrushSettings({
      radiusMeters: 999,
      strength: -3,
      flattenTargetMeters: 1000
    });
    expect(normalized.radiusMeters).toBe(250);
    expect(normalized.strength).toBe(0.1);
    expect(normalized.flattenTargetMeters).toBe(MAX_SCULPT_ELEVATION_METERS);
  });

  it("applies raise, lower, and inverted raise symmetrically while leaving outside radius untouched", () => {
    const base = makeFlatGrid(10);
    const settings: TerrainBrushSettings = {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 60,
      strength: 0.5
    };
    const dirty = applyBrushDab(base, [0, 0], settings);
    expect(dirty).not.toBeNull();
    expect(sampleHeightmapGrid(base, [0, 0])).toBeGreaterThan(15);
    expect(sampleHeightmapGrid(base, [200, 200])).toBe(10);

    const lowerGrid = makeFlatGrid(10);
    applyBrushDab(lowerGrid, [0, 0], { ...settings, kind: "lower" });
    const invertedGrid = makeFlatGrid(10);
    applyBrushDab(invertedGrid, [0, 0], settings, { invert: true });
    expect(sampleHeightmapGrid(lowerGrid, [0, 0])).toBeLessThan(5);
    expect(sampleHeightmapGrid(invertedGrid, [0, 0])).toBeCloseTo(sampleHeightmapGrid(lowerGrid, [0, 0]), 5);
  });

  it("smooths sharp step discontinuities without disturbing cells outside the brush", () => {
    const grid = makeFlatGrid(0);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.columns; c++) {
        const wx = grid.origin[0] + c * grid.spacingMeters;
        if (wx >= 0) grid.elevations[r * grid.columns + c] = 40;
      }
    }
    const beforeSlope = maxLocalSlope(grid);
    applyBrushDab(grid, [0, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "smooth",
      radiusMeters: 80,
      strength: 0.9
    });
    const centerSample = sampleSculptCursorInfo(grid, [0, 0]);
    expect(centerSample.slope).toBeLessThan(beforeSlope);
    expect(sampleHeightmapGrid(grid, [-250, 0])).toBe(0);
    expect(sampleHeightmapGrid(grid, [250, 0])).toBe(40);
  });

  it("flattens terrain in auto, fixed, raise-only, and lower-only modes", () => {
    const grid = makeFlatGrid(0);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.columns; c++) {
        const wx = grid.origin[0] + c * grid.spacingMeters;
        grid.elevations[r * grid.columns + c] = wx > 0 ? 30 : 10;
      }
    }

    const raiseOnly = { ...grid, elevations: new Float32Array(grid.elevations) };
    applyBrushDab(raiseOnly, [0, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "flatten",
      radiusMeters: 70,
      strength: 1,
      flattenTargetMode: "fixed",
      flattenTargetMeters: 20,
      flattenMode: "raise-only"
    });
    expect(sampleHeightmapGrid(raiseOnly, [-20, 0])).toBeGreaterThan(15);
    expect(sampleHeightmapGrid(raiseOnly, [20, 0])).toBe(30);

    const lowerOnly = { ...grid, elevations: new Float32Array(grid.elevations) };
    applyBrushDab(lowerOnly, [0, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "flatten",
      radiusMeters: 70,
      strength: 1,
      flattenTargetMode: "fixed",
      flattenTargetMeters: 20,
      flattenMode: "lower-only"
    });
    expect(sampleHeightmapGrid(lowerOnly, [-20, 0])).toBe(10);
    expect(sampleHeightmapGrid(lowerOnly, [20, 0])).toBeLessThan(25);

    const autoFlat = makeFlatGrid(12);
    autoFlat.elevations[(64 + 2) * autoFlat.columns + 64] = 42;
    applyBrushDab(
      autoFlat,
      [0, 18],
      {
        ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
        kind: "flatten",
        radiusMeters: 50,
        strength: 1,
        flattenTargetMode: "auto"
      },
      { flattenTargetMeters: 12 }
    );
    expect(sampleHeightmapGrid(autoFlat, [0, 18])).toBeLessThan(20);
  });

  it("steepens slopes cleanly without spiking beyond clamp limits across repeated dabs", () => {
    const grid = makeFlatGrid(0);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.columns; c++) {
        const wx = grid.origin[0] + c * grid.spacingMeters;
        grid.elevations[r * grid.columns + c] = 20 + Math.tanh(wx / 45) * 15;
      }
    }
    const slopeBefore = sampleSculptCursorInfo(grid, [0, 0]).slope;
    const settings: TerrainBrushSettings = {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "steep",
      radiusMeters: 75,
      strength: 0.9
    };
    for (let i = 0; i < 6; i++) applyBrushDab(grid, [0, 0], settings);
    const slopeAfter = sampleSculptCursorInfo(grid, [0, 0]).slope;
    expect(slopeAfter).toBeGreaterThan(slopeBefore);
    for (const h of grid.elevations) {
      expect(Number.isFinite(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(MIN_SCULPT_ELEVATION_METERS);
      expect(h).toBeLessThanOrEqual(MAX_SCULPT_ELEVATION_METERS);
    }
  });

  it("erodes locally within brush bounds while leaving distant terrain unchanged", () => {
    const grid = makeFlatGrid(0);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.columns; c++) {
        const wx = grid.origin[0] + c * grid.spacingMeters;
        const wy = grid.origin[1] + r * grid.spacingMeters;
        if (Math.hypot(wx, wy) < 40) grid.elevations[r * grid.columns + c] = 65;
      }
    }
    const dirty = applyBrushDab(
      grid,
      [0, 0],
      {
        ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
        kind: "erode",
        radiusMeters: 80,
        strength: 0.8
      },
      { seed: 42 }
    );
    expect(dirty).not.toBeNull();
    expect(sampleHeightmapGrid(grid, [0, 0])).toBeLessThan(65);
    expect(sampleHeightmapGrid(grid, [-300, -300])).toBe(0);
  });

  it("shapes monotonic ramp corridors idempotently when baseElevations is supplied", () => {
    const grid = makeFlatGrid(10);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.columns; c++) {
        const wx = grid.origin[0] + c * grid.spacingMeters;
        if (wx > 80) grid.elevations[r * grid.columns + c] = 50;
      }
    }
    const baseElevations = new Float32Array(grid.elevations);
    const rampSettings: TerrainBrushSettings = {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "ramp",
      radiusMeters: 45,
      strength: 1,
      falloff: "plateau"
    };
    applyTerrainRamp(grid, [-120, 0], [120, 0], rampSettings, { baseElevations });
    const hA = sampleHeightmapGrid(grid, [-60, 0]);
    const hMid = sampleHeightmapGrid(grid, [0, 0]);
    const hB = sampleHeightmapGrid(grid, [60, 0]);
    expect(hA).toBeLessThan(hMid);
    expect(hMid).toBeLessThan(hB);

    const firstPass = new Float32Array(grid.elevations);
    applyTerrainRamp(grid, [-120, 0], [120, 0], rampSettings, { baseElevations });
    expect(grid.elevations).toEqual(firstPass);
  });

  it("interpolates long drag strokes continuously and protects standing water when enabled", () => {
    const grid = makeFlatGrid(5);
    applyBrushStrokeSegment(grid, [-150, 0], [150, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 30,
      strength: 0.7
    });
    expect(sampleHeightmapGrid(grid, [-100, 0])).toBeGreaterThan(8);
    expect(sampleHeightmapGrid(grid, [0, 0])).toBeGreaterThan(8);
    expect(sampleHeightmapGrid(grid, [100, 0])).toBeGreaterThan(8);

    const { document: lakeDoc } = generateVectorTerrain(undefined, {
      seed: "sculpt-water-mask",
      terrainGeneration: { archetype: "lakeside" }
    });
    const state = extractSculptableGrid(lakeDoc);
    const protectedIndices: number[] = [];
    for (let i = 0; i < state.waterMask.length; i++) {
      if (state.waterMask[i]) protectedIndices.push(i);
    }
    expect(protectedIndices.length).toBeGreaterThan(10);
    const beforeWaterElevs = protectedIndices.map(i => state.grid.elevations[i]);
    const sampleIdx = protectedIndices[Math.floor(protectedIndices.length / 2)];
    const col = sampleIdx % state.grid.columns;
    const row = Math.floor(sampleIdx / state.grid.columns);
    const waterPoint: [number, number] = [
      state.grid.origin[0] + col * state.grid.spacingMeters,
      state.grid.origin[1] + row * state.grid.spacingMeters
    ];
    applyBrushDab(
      state.grid,
      waterPoint,
      { ...DEFAULT_TERRAIN_BRUSH_SETTINGS, kind: "raise", radiusMeters: 120, strength: 1, preserveWater: true },
      { waterMask: state.waterMask }
    );
    for (let k = 0; k < protectedIndices.length; k++) {
      expect(state.grid.elevations[protectedIndices[k]]).toBe(beforeWaterElevs[k]);
    }
  });

  it("handles Terrain, flat, and composite rock-mass documents while enforcing validation and budgets", () => {
    const { document: terrainDoc } = generateVectorTerrain(undefined, {
      seed: "sculpt-terrain-doc",
      terrainGeneration: { archetype: "rolling-hills" }
    });
    const terrainState = extractSculptableGrid(terrainDoc);
    expect(terrainState.resampled).toBe(false);
    expect(terrainState.hasRockMass).toBe(false);

    const beforeCenter = sampleHeightmapGrid(terrainState.grid, [0, 0]);
    const dabStart = performance.now();
    applyBrushDab(terrainState.grid, [0, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 90,
      strength: 1
    });
    const dabMs = performance.now() - dabStart;
    expect(dabMs).toBeLessThan(15);
    expect(sampleHeightmapGrid(terrainState.grid, [0, 0])).toBeGreaterThan(beforeCenter + 8);

    // Raise enough at [0, 0] to exceed the previous terrain-wide peak so terrainSummary updates visibly.
    for (let i = 0; i < 8; i++) {
      applyBrushDab(terrainState.grid, [0, 0], {
        ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
        kind: "raise",
        radiusMeters: 90,
        strength: 1
      });
    }

    const committedTerrain = commitSculptedGridToDocument(terrainDoc, terrainState.grid);
    expect(validateVectorDocument(committedTerrain)).toEqual([]);
    expect(JSON.stringify(committedTerrain.environment?.relief).length).toBeLessThanOrEqual(150_000);
    expect(committedTerrain.context.terrainSummary?.maxElevationMeters).toBeGreaterThan(
      terrainDoc.context.terrainSummary!.maxElevationMeters
    );
    // Original source document remains untouched for undo history.
    expect(committedTerrain.revision).toBe(terrainDoc.revision + 1);
    expect(committedTerrain).not.toBe(terrainDoc);

    // Flat document without relief creates a valid 129x129 lattice on commit.
    const flatDoc = createVectorDocument("sculpt-flat", 1200);
    const flatState = extractSculptableGrid(flatDoc);
    expect(flatState.resampled).toBe(false);
    applyBrushDab(flatState.grid, [40, -40], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 60,
      strength: 0.8
    });
    const committedFlat = commitSculptedGridToDocument(flatDoc, flatState.grid);
    expect(validateVectorDocument(committedFlat)).toEqual([]);
    expect(committedFlat.environment?.relief?.parts).toHaveLength(1);
    expect(committedFlat.environment?.relief?.parts[0].kind).toBe("lattice");

    // Composite document with preset + rock-mass preserves rock-mass until explicitly baked.
    const compositeDoc: VectorCityDocument = {
      ...createVectorDocument("sculpt-composite", 1200),
      environment: {
        features: {},
        hidden: [],
        relief: {
          version: 1,
          source: "settings",
          seed: 7,
          earthworks: [],
          parts: [
            {
              kind: "preset",
              preset: "dome",
              center: [0, 0],
              azimuthRadians: 0,
              halfMeters: 300,
              amplitudeMeters: 25
            },
            {
              kind: "rock-mass",
              id: "crag-1",
              brow: [
                [-30, -30],
                [30, -30],
                [30, 30],
                [-30, 30]
              ],
              summitMeters: 55,
              faces: [],
              defaultFace: { kind: "cliff", batterDegrees: 78, talusRunMeters: 8, talusDropShare: 0.2 }
            }
          ]
        }
      }
    };
    const compositeState = extractSculptableGrid(compositeDoc);
    expect(compositeState.resampled).toBe(true);
    expect(compositeState.hasRockMass).toBe(true);
    expect(sampleHeightmapGrid(compositeState.grid, [0, 0])).toBeCloseTo(25, 0);

    const committedComposite = commitSculptedGridToDocument(compositeDoc, compositeState.grid);
    expect(validateVectorDocument(committedComposite)).toEqual([]);
    expect(committedComposite.environment?.relief?.parts.map(p => p.kind)).toEqual(["lattice", "rock-mass"]);

    const bakedComposite = bakeRockMassesToLattice(compositeDoc);
    expect(validateVectorDocument(bakedComposite)).toEqual([]);
    expect(bakedComposite.environment?.relief?.parts.map(p => p.kind)).toEqual(["lattice"]);
    const bakedState = extractSculptableGrid(bakedComposite);
    expect(sampleHeightmapGrid(bakedState.grid, [0, 0])).toBeCloseTo(55, 0);
  });

  it("clamps extremes, rounds to 0.1m, and runs global smooth and erode helpers", () => {
    const doc = createVectorDocument("sculpt-global", 1200);
    const { grid } = extractSculptableGrid(doc);
    grid.elevations[0] = 9999;
    grid.elevations[1] = -9999;
    grid.elevations[2] = 12.3456;
    const clampedDoc = commitSculptedGridToDocument(doc, grid);
    const part = clampedDoc.environment?.relief?.parts[0];
    expect(part?.kind).toBe("lattice");
    if (part?.kind === "lattice") {
      expect(part.elevationsMeters[0]).toBe(MAX_SCULPT_ELEVATION_METERS);
      expect(part.elevationsMeters[1]).toBe(MIN_SCULPT_ELEVATION_METERS);
      expect(part.elevationsMeters[2]).toBe(12.3);
    }

    const smoothed = applyGlobalTerrainSmooth(clampedDoc, 0.7);
    const eroded = applyGlobalTerrainErode(smoothed, 0.5);
    expect(validateVectorDocument(smoothed)).toEqual([]);
    expect(validateVectorDocument(eroded)).toEqual([]);
  });

  it("accumulates overlapping raise strokes on compound settlements (monastery) and cropped urban docs", () => {
    const settings = {
      ...defaultGenerationSettings(),
      settlementGroup: "monastery" as const,
      population: defaultPopulationSettings(250),
      historicalPeriod: "highMedieval" as const
    };
    settings.config = withPortTargets({
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, walls: false }
    });
    const editorInput = {
      seed: "sculpt-compound",
      settings,
      frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      lotOccupancy: 1
    };
    const req = vectorCityRequest(
      editorInput,
      {
        ...defaultVectorCityChoices(editorInput),
        seed: "sculpt-compound",
        targetPopulation: 250,
        mode: "medieval-facilities"
      },
      () => {
        throw new Error("editor input expected");
      }
    );
    const compoundDoc = dispatchVectorGeneration(req.source, req.task).document;
    expect(compoundDoc.urban?.compound).toBeDefined();

    const s0 = extractSculptableGrid(compoundDoc);
    const h0 = sampleHeightmapGrid(s0.grid, [0, 0]);
    applyBrushDab(s0.grid, [0, 0], { ...DEFAULT_TERRAIN_BRUSH_SETTINGS, kind: "raise", radiusMeters: 80, strength: 1 });
    const doc1 = commitSculptedGridToDocument(compoundDoc, s0.grid);
    expect(validateVectorDocument(doc1)).toEqual([]);

    const s1 = extractSculptableGrid(doc1);
    const h1 = sampleHeightmapGrid(s1.grid, [0, 0]);
    expect(h1).toBeGreaterThan(h0 + 5);

    applyBrushDab(s1.grid, [25, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 80,
      strength: 1
    });
    const doc2 = commitSculptedGridToDocument(doc1, s1.grid);
    expect(validateVectorDocument(doc2)).toEqual([]);

    const h2 = sampleHeightmapGrid(extractSculptableGrid(doc2).grid, [0, 0]);
    expect(h2).toBeGreaterThan(h1 + 5);

    // Cropped town with outsideMapDwellings/outsideMapPopulation preserves urban totals across strokes.
    const rawUrban = generateVectorUrban(
      generateVectorSkeleton(syntheticVectorInput("sculpt-crop", 180, false), {
        ...DEFAULT_VECTOR_GENERATION,
        branches: 4
      }).document,
      { ...DEFAULT_VECTOR_URBAN, mode: "medieval", population: 1200, maxLanes: 6 }
    );
    const cropped = cropVectorCityToMap({ ...rawUrban, frame: { ...rawUrban.frame, mapExtentMeters: 140 } });
    expect(cropped.urban?.report.outsideMapDwellings).toBeGreaterThan(0);

    const cs0 = extractSculptableGrid(cropped);
    expect(cs0.grid.origin[0]).toBeCloseTo((cropped.site?.center?.[0] ?? 0) - cropped.frame.extentMeters / 2, 3);
    applyBrushDab(cs0.grid, [0, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 60,
      strength: 0.8
    });
    const cropped1 = commitSculptedGridToDocument(cropped, cs0.grid);
    expect(validateVectorDocument(cropped1)).toEqual([]);

    const cs1 = extractSculptableGrid(cropped1);
    const ch1 = sampleHeightmapGrid(cs1.grid, [0, 0]);
    applyBrushDab(cs1.grid, [20, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 60,
      strength: 0.8
    });
    const cropped2 = commitSculptedGridToDocument(cropped1, cs1.grid);
    expect(validateVectorDocument(cropped2)).toEqual([]);
    expect(sampleHeightmapGrid(extractSculptableGrid(cropped2).grid, [0, 0])).toBeGreaterThan(ch1 + 2);
  });
});
