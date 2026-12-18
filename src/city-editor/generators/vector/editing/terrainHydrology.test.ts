import { describe, expect, it } from "vitest";
import { createVectorDocument, createVectorExample } from "@/city-editor/generators/vector/document";
import { generateVectorTerrain } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import {
  createHeightmapGrid,
  type HeightmapGrid,
  sampleLatticeHeight,
  TERRAIN_STANDARD_GRID_SIZE
} from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { measureRiverHydrologyMetrics } from "@/city-editor/generators/vector/terrain/heightmapHydrology";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";
import {
  addTerrainWaterSource,
  canRecalculateHydrologySafely,
  recalculateTerrainHydrology,
  recalculateTerrainWoodland,
  removeTerrainWaterSource,
  setTerrainFloodLevel,
  simulateWaterSourcesHydrology,
  updateTerrainWaterSource
} from "./terrainHydrology";
import { applyTerrainRamp, commitSculptedGridToDocument, extractSculptableGrid } from "./terrainSculpt";

function buildBasinWithSpillGrid(): HeightmapGrid {
  // Gently sloping plain south-to-north (+Y high -> -Y low) with a deep closed basin at (0, 60)
  // and a clear outlet notch at the southern rim (0, -20) draining toward -Y border.
  const grid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
  for (let r = 0; r < grid.rows; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = 0; c < grid.columns; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      let h = 25 + (y / 600) * 14; // +39m north -> +11m south
      const dBasin = Math.hypot(x, y - 60);
      if (dBasin < 110) {
        const t = 1 - dBasin / 110;
        h -= 22 * t * t; // basin floor drops to ~5m while rim around it is ~23-26m
      }
      // Carve a southern spill notch from (0, -20) down to (0, -600)
      if (y < 0 && Math.abs(x) < 35) {
        const across = 1 - Math.abs(x) / 35;
        h -= 12 * across * across;
      }
      grid.elevations[r * grid.columns + c] = h;
    }
  }
  return grid;
}

function buildTwoBasinCascadeGrid(): HeightmapGrid {
  const grid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
  for (let r = 0; r < grid.rows; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = 0; c < grid.columns; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      let h = 35 + (y / 600) * 20;
      const dUpper = Math.hypot(x, y - 220);
      if (dUpper < 95) {
        const t = 1 - dUpper / 95;
        h -= 22 * t * t;
      }
      const dLower = Math.hypot(x, y + 120);
      if (dLower < 105) {
        const t = 1 - dLower / 105;
        h -= 24 * t * t;
      }
      // Outlet channel between upper and lower, and from lower to southern edge.
      if (Math.abs(x) < 32 && y < 140 && y > -40) {
        const across = 1 - Math.abs(x) / 32;
        h -= 8 * across;
      }
      if (Math.abs(x) < 32 && y < -200) {
        const across = 1 - Math.abs(x) / 32;
        h -= 10 * across;
      }
      grid.elevations[r * grid.columns + c] = h;
    }
  }
  return grid;
}

function makeManualRiverPath(
  id: string,
  origin: VectorPath["origin"],
  editPolicy: VectorPath["editPolicy"]
): VectorPath {
  return {
    id,
    revision: 0,
    role: "river",
    origin,
    editPolicy,
    source: {
      kind: "curve",
      closed: false,
      segments: [
        {
          id: `${id}:seg:0`,
          kind: "line",
          from: [-200, 350],
          to: [-180, -350]
        }
      ]
    },
    width: { leftMeters: 4, rightMeters: 4, stations: [], interpolation: "linear" }
  };
}

describe("terrainHydrology", () => {
  it("validates waterSources and floodLevelMeters while preserving backward compatibility", () => {
    const base = createVectorDocument("hydro-val", 1200);
    const { document: withSrc, sourceId } = addTerrainWaterSource(base, [0, 80], 6.5, "spring");
    expect(sourceId).toBe("source-1");
    expect(validateVectorDocument(withSrc)).toEqual([]);

    const updated = updateTerrainWaterSource(withSrc, sourceId, { discharge: 12.5, kind: "inflow" });
    expect(updated.environment?.relief?.waterSources?.[0].discharge).toBe(12.5);
    expect(validateVectorDocument(updated)).toEqual([]);

    const flooded = setTerrainFloodLevel(updated, 15);
    expect(flooded.environment?.relief?.floodLevelMeters).toBe(15);
    expect(validateVectorDocument(flooded)).toEqual([]);

    const removed = removeTerrainWaterSource(flooded, sourceId);
    expect(removed.environment?.relief?.waterSources).toBeUndefined();
    expect(validateVectorDocument(removed)).toEqual([]);

    // Invalid discharge / out-of-range floodLevel must fail validation.
    const badDischargeDoc = structuredClone(withSrc);
    badDischargeDoc.environment!.relief!.waterSources![0].discharge = 9999;
    expect(validateVectorDocument(badDischargeDoc).length).toBeGreaterThan(0);

    const badFloodDoc = structuredClone(flooded);
    badFloodDoc.environment!.relief!.floodLevelMeters = 999;
    expect(validateVectorDocument(badFloodDoc).length).toBeGreaterThan(0);
  });

  it("simulates Fill-Spill hydrology: small discharge forms an endorheic lake, large discharge spills into a river", () => {
    const grid = buildBasinWithSpillGrid();

    const small = simulateWaterSourcesHydrology(grid, [
      { id: "s1", position: [0, 60], discharge: 1.2, kind: "spring" }
    ]);
    expect(small.elapsedMs).toBeLessThan(100);
    const smallLakes = small.waterBodies.filter(w => w.kind === "lake");
    expect(smallLakes.length).toBeGreaterThanOrEqual(1);
    expect(small.rivers).toHaveLength(0);

    const large = simulateWaterSourcesHydrology(grid, [{ id: "s1", position: [0, 60], discharge: 18, kind: "spring" }]);
    expect(large.elapsedMs).toBeLessThan(100);
    const largeLakes = large.waterBodies.filter(w => w.kind === "lake");
    expect(largeLakes.length).toBeGreaterThanOrEqual(1);
    expect(largeLakes[0].areaMeters2).toBeGreaterThan(smallLakes[0].areaMeters2);
    expect(large.rivers.length).toBeGreaterThanOrEqual(1);
    expect(large.metrics.monotonicDownstream).toBe(true);
  });

  it("widens downstream trunk when two sources merge and cascades across two basins", () => {
    const slopeGrid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
    for (let r = 0; r < slopeGrid.rows; r++) {
      const y = slopeGrid.origin[1] + r * slopeGrid.spacingMeters;
      for (let c = 0; c < slopeGrid.columns; c++) {
        const x = slopeGrid.origin[0] + c * slopeGrid.spacingMeters;
        // V-shaped valley sloping north-to-south toward (0, -600).
        slopeGrid.elevations[r * slopeGrid.columns + c] = 10 + ((y + 600) / 1200) * 40 + Math.abs(x) * 0.08;
      }
    }
    const singleSim = simulateWaterSourcesHydrology(slopeGrid, [
      { id: "s1", position: [-180, 420], discharge: 4, kind: "spring" }
    ]);
    const mergedSim = simulateWaterSourcesHydrology(slopeGrid, [
      { id: "s1", position: [-180, 420], discharge: 4, kind: "spring" },
      { id: "s2", position: [180, 420], discharge: 16, kind: "spring" }
    ]);
    expect(singleSim.rivers.length).toBeGreaterThanOrEqual(1);
    expect(mergedSim.rivers.length).toBeGreaterThanOrEqual(1);
    const singleDownWidth = Math.max(...singleSim.rivers.flatMap(r => r.widthsMeters));
    const mergedDownWidth = Math.max(...mergedSim.rivers.flatMap(r => r.widthsMeters));
    expect(mergedDownWidth).toBeGreaterThan(singleDownWidth);
    expect(mergedSim.metrics.monotonicDownstream).toBe(true);

    const cascadeGrid = buildTwoBasinCascadeGrid();
    const cascadeSim = simulateWaterSourcesHydrology(cascadeGrid, [
      { id: "s1", position: [0, 340], discharge: 24, kind: "spring" }
    ]);
    const cascadeLakes = cascadeSim.waterBodies.filter(w => w.kind === "lake");
    expect(cascadeLakes.length).toBeGreaterThanOrEqual(2);
    expect(cascadeSim.rivers.length).toBeGreaterThanOrEqual(1);
    expect(cascadeSim.metrics.monotonicDownstream).toBe(true);
  });

  it("applies and clears floodLevelMeters submergence with valid waterLevels", () => {
    const { document: doc } = generateVectorTerrain(undefined, {
      seed: "hydro-flood",
      terrainGeneration: { archetype: "rolling-hills", waterPreset: "none" }
    });
    const minElev = doc.context.terrainSummary!.minElevationMeters;
    const maxElev = doc.context.terrainSummary!.maxElevationMeters;
    const floodLevel = Math.round((minElev + (maxElev - minElev) * 0.35) * 10) / 10;

    const flooded = recalculateTerrainHydrology(doc, {
      floodLevelMeters: floodLevel,
      riverMode: "keep-rivers"
    });
    expect(validateVectorDocument(flooded.document)).toEqual([]);
    expect(flooded.lakeCount + (flooded.hasCoast ? 1 : 0)).toBeGreaterThan(0);
    expect(Object.keys(flooded.document.environment?.relief?.waterLevels ?? {}).length).toBeGreaterThan(0);

    const cleared = recalculateTerrainHydrology(flooded.document, {
      floodLevelMeters: null,
      riverMode: "keep-rivers"
    });
    expect(validateVectorDocument(cleared.document)).toEqual([]);
    expect(cleared.document.environment?.relief?.floodLevelMeters).toBeUndefined();
    expect(cleared.lakeCount).toBe(0);
    expect(cleared.hasCoast).toBe(false);
  });

  it("retraces existing automatic rivers into a newly sculpted shifted valley within <= 1.5 m thalweg offset", () => {
    // Build a smooth sloping valley down x = 0, generate drainage river, then carve a deeper valley shifted to x = +28 m.
    const doc = createVectorDocument("hydro-retrace", 1200);
    const { grid } = extractSculptableGrid(doc);
    for (let r = 0; r < grid.rows; r++) {
      const y = grid.origin[1] + r * grid.spacingMeters;
      for (let c = 0; c < grid.columns; c++) {
        const x = grid.origin[0] + c * grid.spacingMeters;
        grid.elevations[r * grid.columns + c] = 20 + ((y + 600) / 1200) * 35 + Math.abs(x) * 0.08;
      }
    }
    const baseDoc = commitSculptedGridToDocument(doc, grid);
    const initial = recalculateTerrainHydrology(baseDoc, { riverMode: "drainage", riverCount: 1 });
    expect(initial.riverCount).toBe(1);

    // Shift the valley floor laterally by +28 m using a deeper ramp channel along x = +28.
    const { grid: shiftedGrid } = extractSculptableGrid(initial.document);
    for (let r = 0; r < shiftedGrid.rows; r++) {
      const y = shiftedGrid.origin[1] + r * shiftedGrid.spacingMeters;
      for (let c = 0; c < shiftedGrid.columns; c++) {
        const x = shiftedGrid.origin[0] + c * shiftedGrid.spacingMeters;
        shiftedGrid.elevations[r * shiftedGrid.columns + c] = 20 + ((y + 600) / 1200) * 35 + Math.abs(x) * 0.08;
      }
    }
    applyTerrainRamp(shiftedGrid, [28, 520], [28, -520], {
      kind: "ramp",
      radiusMeters: 42,
      strength: 1,
      falloff: "smooth",
      flattenTargetMode: "auto",
      flattenTargetMeters: 0,
      flattenMode: "both",
      preserveWater: false
    });
    // Deepen the shifted line specifically so x = 28 is lower than x = 0 everywhere.
    for (let r = 0; r < shiftedGrid.rows; r++) {
      const y = shiftedGrid.origin[1] + r * shiftedGrid.spacingMeters;
      for (let c = 0; c < shiftedGrid.columns; c++) {
        const x = shiftedGrid.origin[0] + c * shiftedGrid.spacingMeters;
        const d = Math.abs(x - 28);
        if (d < 36 && Math.abs(y) <= 560) {
          shiftedGrid.elevations[r * shiftedGrid.columns + c] -= 8 * (1 - d / 36);
        }
      }
    }
    const sculptedDoc = commitSculptedGridToDocument(initial.document, shiftedGrid);
    const retraced = recalculateTerrainHydrology(sculptedDoc, { riverMode: "retrace-existing" });
    expect(validateVectorDocument(retraced.document)).toEqual([]);
    expect(retraced.riverCount).toBe(1);
    expect(retraced.metrics.monotonicDownstream).toBe(true);
    expect(retraced.metrics.meanThalwegOffsetMeters).toBeLessThanOrEqual(1.5);

    const retracedPath = Object.values(retraced.document.paths).find(p => p.role === "river")!;
    const pts = samplePath(retracedPath, false).map(s => s.point);
    const meanX = pts.reduce((sum, p) => sum + p[0], 0) / pts.length;
    expect(meanX).toBeGreaterThan(14);
  });

  it("preserves manual and fixed rivers across all hydrology recalculation modes", () => {
    const { document: terrainDoc } = generateVectorTerrain(undefined, {
      seed: "hydro-protect-rivers",
      terrainGeneration: { archetype: "rolling-hills" },
      forestSettings: { mode: "off" }
    });
    const manualRiver = makeManualRiverPath("manual-river:1", "manual", "editable");
    const fixedAutoRiver = makeManualRiverPath("fixed-river:1", "automatic", "fixed");
    const withProtected: VectorCityDocument = {
      ...terrainDoc,
      paths: {
        ...terrainDoc.paths,
        [manualRiver.id]: manualRiver,
        [fixedAutoRiver.id]: fixedAutoRiver
      }
    };

    for (const mode of ["retrace-existing", "drainage", "from-sources"] as const) {
      const res = recalculateTerrainHydrology(withProtected, { riverMode: mode, riverCount: 1 });
      expect(validateVectorDocument(res.document)).toEqual([]);
      expect(res.document.paths[manualRiver.id]).toEqual(manualRiver);
      expect(res.document.paths[fixedAutoRiver.id]).toEqual(fixedAutoRiver);
    }
  });

  it("protects urban documents from accidental hydrology overwrite while allowing woodland recalculation", () => {
    const urbanDoc = createVectorExample();
    expect(canRecalculateHydrologySafely(urbanDoc).safe).toBe(false);
    expect(() => recalculateTerrainHydrology(urbanDoc)).toThrow("hydrology-urban-protected");

    const { document: terrainDoc } = generateVectorTerrain(undefined, {
      seed: "hydro-woodland",
      terrainGeneration: { archetype: "escarpment-cliff" }
    });
    const { document: flooded } = recalculateTerrainHydrology(terrainDoc, {
      floodLevelMeters: terrainDoc.context.terrainSummary!.minElevationMeters + 12,
      riverMode: "keep-rivers"
    });
    const wooded = recalculateTerrainWoodland(flooded);
    expect(validateVectorDocument(wooded)).toEqual([]);
    const lattice = wooded.environment?.relief?.parts[0] as VectorReliefLatticePart;
    expect(lattice.kind).toBe("lattice");

    // Verify helper compatibility with measureRiverHydrologyMetrics on source-derived rivers.
    const sim = simulateWaterSourcesHydrology(extractSculptableGrid(terrainDoc).grid, [
      { id: "s1", position: [0, 0] as Point, discharge: 8 }
    ]);
    const rechecked = measureRiverHydrologyMetrics(extractSculptableGrid(terrainDoc).grid, sim.rivers, lattice);
    expect(rechecked.monotonicDownstream).toBe(true);
    expect(sampleLatticeHeight(lattice, [0, 0])).toBeTypeOf("number");
  });
});
