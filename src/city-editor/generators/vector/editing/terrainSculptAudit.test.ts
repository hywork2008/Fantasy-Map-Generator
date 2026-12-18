import { performance } from "node:perf_hooks";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createVectorDocument, createVectorExample } from "@/city-editor/generators/vector/document";
import { generateVectorTerrain } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import {
  createHeightmapGrid,
  type HeightmapGrid,
  TERRAIN_STANDARD_GRID_SIZE
} from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { patchGroundGeometryFromGrid } from "@/city-editor/renderers/vector/sculptPreview";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import { addTerrainWaterSource, recalculateTerrainHydrology, simulateWaterSourcesHydrology } from "./terrainHydrology";
import {
  applyBrushDab,
  applyGlobalTerrainSmooth,
  applyTerrainRamp,
  bakeRockMassesToLattice,
  commitSculptedGridToDocument,
  DEFAULT_TERRAIN_BRUSH_SETTINGS,
  extractSculptableGrid,
  sampleHeightmapGrid,
  TERRAIN_BRUSH_KINDS
} from "./terrainSculpt";

function buildSpillBasinGrid(): HeightmapGrid {
  const grid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
  for (let r = 0; r < grid.rows; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = 0; c < grid.columns; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      let h = 26 + (y / 600) * 14;
      const dBasin = Math.hypot(x, y - 60);
      if (dBasin < 105) {
        const t = 1 - dBasin / 105;
        h -= 22 * t * t;
      }
      if (y < 0 && Math.abs(x) < 35) {
        const across = 1 - Math.abs(x) / 35;
        h -= 12 * across * across;
      }
      grid.elevations[r * grid.columns + c] = h;
    }
  }
  return grid;
}

describe("Terrain sculpt §7 audit suite (Phase S4)", () => {
  it("meets §7 brush, 3D vertex patch, Fill-Spill, hydrology recalc, validation, and preservation budgets", () => {
    // 1. Warm up JIT before measuring.
    const { document: rollingDoc } = generateVectorTerrain(undefined, {
      seed: "s4-audit-rolling",
      terrainGeneration: { archetype: "rolling-hills" }
    });
    const { document: gorgeDoc } = generateVectorTerrain(undefined, {
      seed: "s4-audit-gorge",
      terrainGeneration: { archetype: "deep-gorge" }
    });
    const warmupState = extractSculptableGrid(rollingDoc);
    applyBrushDab(warmupState.grid, [0, 0], DEFAULT_TERRAIN_BRUSH_SETTINGS);
    applyTerrainRamp(warmupState.grid, [-80, 0], [80, 0], { ...DEFAULT_TERRAIN_BRUSH_SETTINGS, kind: "ramp" });

    // 2. Measure `brushDabComputeMs` across all 7 brushes (10 runs each).
    const dabSamples: number[] = [];
    for (const kind of TERRAIN_BRUSH_KINDS) {
      const state = extractSculptableGrid(rollingDoc);
      const baseElevations = new Float32Array(state.grid.elevations);
      for (let i = 0; i < 10; i++) {
        const pt: [number, number] = [(i - 5) * 18, ((i % 3) - 1) * 25];
        const t0 = performance.now();
        if (kind === "ramp") {
          applyTerrainRamp(
            state.grid,
            [-120, 0],
            [120, i * 10],
            { ...DEFAULT_TERRAIN_BRUSH_SETTINGS, kind: "ramp", radiusMeters: 60 },
            { baseElevations }
          );
        } else {
          applyBrushDab(
            state.grid,
            pt,
            { ...DEFAULT_TERRAIN_BRUSH_SETTINGS, kind, radiusMeters: 60, strength: 0.5 },
            { seed: 100 + i }
          );
        }
        dabSamples.push(performance.now() - t0);
      }
    }
    const avgDabMs = dabSamples.reduce((s, v) => s + v, 0) / dabSamples.length;
    const maxDabMs = Math.max(...dabSamples);
    expect(avgDabMs).toBeLessThanOrEqual(1.0);
    expect(maxDabMs).toBeLessThanOrEqual(5.0);

    // 3. Measure `preview3dFrameMs` on `rolling-hills` and `deep-gorge` meshes (5 runs each).
    const previewSamples: number[] = [];
    for (const doc of [rollingDoc, gorgeDoc]) {
      const data = vectorRenderData(doc, "regions");
      const datum = data.terrain!.points[0][1];
      const groupPos = new THREE.Vector3(data.center[0], datum, -data.center[1]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          data.terrain!.points.flatMap(p => [p[0] - data.center[0], p[1] - datum, -p[2] + data.center[1]]),
          3
        )
      );
      geo.setIndex(data.terrain!.indices);
      geo.setAttribute("color", new THREE.Float32BufferAttribute(data.terrain!.colors!.slice(), 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true }));
      mesh.userData.hasReliefTerrain = true;
      const state = extractSculptableGrid(doc);
      // Warm up patch once.
      const warmDirty = applyBrushDab(state.grid, [0, 0], { ...DEFAULT_TERRAIN_BRUSH_SETTINGS, radiusMeters: 60 })!;
      patchGroundGeometryFromGrid(mesh, groupPos, state.grid, warmDirty);

      for (let i = 0; i < 5; i++) {
        const dirty = applyBrushDab(state.grid, [i * 20 - 40, 0], {
          ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
          radiusMeters: 60
        })!;
        const t0 = performance.now();
        const updated = patchGroundGeometryFromGrid(mesh, groupPos, state.grid, dirty);
        previewSamples.push(performance.now() - t0);
        expect(updated).toBeGreaterThan(0);
      }
      geo.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    const avgPreview3dMs = previewSamples.reduce((s, v) => s + v, 0) / previewSamples.length;
    const maxPreview3dMs = Math.max(...previewSamples);
    expect(avgPreview3dMs).toBeLessThanOrEqual(8.0);
    expect(maxPreview3dMs).toBeLessThanOrEqual(15.0);

    // 4. Measure `waterSourceFillSpillMs` and `waterSourceFillSpillBehavior`.
    const basinGrid = buildSpillBasinGrid();
    simulateWaterSourcesHydrology(basinGrid, [{ id: "warm", position: [0, 60], discharge: 10 }]);
    const fillSpillSamples: number[] = [];

    const smallSim = simulateWaterSourcesHydrology(basinGrid, [{ id: "s1", position: [0, 60], discharge: 1.2 }]);
    fillSpillSamples.push(smallSim.elapsedMs);
    expect(smallSim.waterBodies.some(w => w.kind === "lake")).toBe(true);
    expect(smallSim.rivers).toHaveLength(0);

    const largeSim = simulateWaterSourcesHydrology(basinGrid, [{ id: "s1", position: [0, 60], discharge: 18 }]);
    fillSpillSamples.push(largeSim.elapsedMs);
    expect(largeSim.waterBodies.some(w => w.kind === "lake")).toBe(true);
    expect(largeSim.rivers.length).toBeGreaterThanOrEqual(1);
    expect(largeSim.metrics.monotonicDownstream).toBe(true);

    const mergeSim = simulateWaterSourcesHydrology(basinGrid, [
      { id: "s1", position: [-160, 320], discharge: 6 },
      { id: "s2", position: [160, 320], discharge: 10 }
    ]);
    fillSpillSamples.push(mergeSim.elapsedMs);
    expect(mergeSim.metrics.monotonicDownstream).toBe(true);

    const maxFillSpillMs = Math.max(...fillSpillSamples);
    expect(maxFillSpillMs).toBeLessThanOrEqual(50);

    // 5. Measure `hydrologyRecalcMs` across 4 scenarios + `retraceThalwegOffsetMeters` + `manualRiverPreservation`.
    const hydroSamples: number[] = [];
    const { document: withSource } = addTerrainWaterSource(rollingDoc, [0, 260], 10, "spring");
    const fromSourcesRes = recalculateTerrainHydrology(withSource, { riverMode: "from-sources" });
    hydroSamples.push(fromSourcesRes.elapsedMs);
    expect(validateVectorDocument(fromSourcesRes.document)).toEqual([]);

    const { document: omegaDoc } = generateVectorTerrain(undefined, {
      seed: "s4-audit-omega",
      terrainGeneration: { archetype: "omega-meander" }
    });
    const omegaState = extractSculptableGrid(omegaDoc);
    applyBrushDab(omegaState.grid, [25, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "lower",
      radiusMeters: 45,
      strength: 0.7
    });
    const omegaSculpted = commitSculptedGridToDocument(omegaDoc, omegaState.grid);
    const retraceRes = recalculateTerrainHydrology(omegaSculpted, { riverMode: "retrace-existing" });
    hydroSamples.push(retraceRes.elapsedMs);
    expect(validateVectorDocument(retraceRes.document)).toEqual([]);
    expect(retraceRes.metrics.monotonicDownstream).toBe(true);
    expect(retraceRes.metrics.meanThalwegOffsetMeters).toBeLessThanOrEqual(1.5);

    const drainageRes = recalculateTerrainHydrology(rollingDoc, { riverMode: "drainage", riverCount: 1 });
    hydroSamples.push(drainageRes.elapsedMs);
    expect(validateVectorDocument(drainageRes.document)).toEqual([]);

    const floodRes = recalculateTerrainHydrology(rollingDoc, {
      floodLevelMeters: rollingDoc.context.terrainSummary!.minElevationMeters + 15,
      riverMode: "keep-rivers"
    });
    hydroSamples.push(floodRes.elapsedMs);
    expect(validateVectorDocument(floodRes.document)).toEqual([]);

    const sortedHydro = [...hydroSamples].sort((a, b) => a - b);
    const medianHydroMs = sortedHydro[Math.floor(sortedHydro.length / 2)];
    const maxHydroMs = Math.max(...hydroSamples);
    expect(medianHydroMs).toBeLessThanOrEqual(120);
    expect(maxHydroMs).toBeLessThanOrEqual(200);

    // 6. Manual/fixed river preservation check + validation + relief JSON budget across all document types.
    const { document: bareTerrain } = generateVectorTerrain(undefined, {
      seed: "s4-audit-manual-keep",
      terrainGeneration: { archetype: "rolling-hills" },
      forestSettings: { mode: "off" }
    });
    const manualPath: VectorPath = {
      id: "manual-river:audit",
      revision: 0,
      role: "river",
      origin: "manual",
      editPolicy: "editable",
      source: {
        kind: "curve",
        closed: false,
        segments: [{ id: "manual-river:audit:0", kind: "line", from: [-240, 360], to: [-220, -360] }]
      },
      width: { leftMeters: 4, rightMeters: 4, stations: [], interpolation: "linear" }
    };
    const withManual: VectorCityDocument = {
      ...bareTerrain,
      paths: { ...bareTerrain.paths, [manualPath.id]: manualPath }
    };
    const keptManual = recalculateTerrainHydrology(withManual, { riverMode: "drainage", riverCount: 1 });
    expect(keptManual.document.paths[manualPath.id]).toEqual(manualPath);

    const flatDoc = commitSculptedGridToDocument(
      createVectorDocument("s4-flat", 1200),
      extractSculptableGrid(createVectorDocument("s4-flat", 1200)).grid
    );
    const urbanSmoothed = applyGlobalTerrainSmooth(createVectorExample(), 0.4);
    const rockDoc: VectorCityDocument = {
      ...createVectorDocument("s4-rock", 1200),
      environment: {
        features: {},
        hidden: [],
        relief: {
          version: 1,
          source: "settings",
          seed: 3,
          earthworks: [],
          parts: [
            {
              kind: "rock-mass",
              id: "crag-audit",
              brow: [
                [-20, -20],
                [20, -20],
                [20, 20],
                [-20, 20]
              ],
              summitMeters: 40,
              faces: [],
              defaultFace: { kind: "cliff", batterDegrees: 75, talusRunMeters: 8, talusDropShare: 0.2 }
            }
          ]
        }
      }
    };
    const bakedRock = bakeRockMassesToLattice(rockDoc);
    for (const d of [
      fromSourcesRes.document,
      retraceRes.document,
      drainageRes.document,
      floodRes.document,
      flatDoc,
      urbanSmoothed,
      bakedRock
    ]) {
      expect(validateVectorDocument(d)).toEqual([]);
      expect(JSON.stringify(d.environment?.relief).length).toBeLessThanOrEqual(150_000);
    }

    // 7. Undo/Redo integrity with `VectorDocumentHistory`.
    const history = new VectorDocumentHistory(rollingDoc);
    const beforeH = sampleHeightmapGrid(extractSculptableGrid(history.peek()).grid, [0, 0]);
    const editState = extractSculptableGrid(history.document);
    applyBrushDab(editState.grid, [0, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 60,
      strength: 1
    });
    const committed = commitSculptedGridToDocument(history.document, editState.grid);
    history.commit(committed, "Sculpt raise");
    const afterH = sampleHeightmapGrid(extractSculptableGrid(history.peek()).grid, [0, 0]);
    expect(afterH).toBeGreaterThan(beforeH + 5);
    history.undo();
    expect(sampleHeightmapGrid(extractSculptableGrid(history.peek()).grid, [0, 0])).toBeCloseTo(beforeH, 5);
    history.redo();
    expect(sampleHeightmapGrid(extractSculptableGrid(history.peek()).grid, [0, 0])).toBeCloseTo(afterH, 5);

    console.info(
      `[Phase S4 Audit] dabAvg=${avgDabMs.toFixed(3)}ms max=${maxDabMs.toFixed(3)}ms | ` +
        `3dPatchAvg=${avgPreview3dMs.toFixed(3)}ms max=${maxPreview3dMs.toFixed(3)}ms | ` +
        `fillSpillMax=${maxFillSpillMs.toFixed(2)}ms | hydroMed=${medianHydroMs.toFixed(2)}ms max=${maxHydroMs.toFixed(2)}ms | ` +
        `retraceThalweg=${retraceRes.metrics.meanThalwegOffsetMeters.toFixed(3)}m`
    );
  });
});
