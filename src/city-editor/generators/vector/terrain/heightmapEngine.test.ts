import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import {
  applyHeightmapErosion,
  applyHeightmapOps,
  buildHeightmapLattice,
  createHeightmapGrid,
  sampleLatticeHeight,
  TERRAIN_STANDARD_GRID_SIZE
} from "./heightmapEngine";

describe("heightmapEngine (Phase T0)", () => {
  it("applies noise (fBm and ridged) deterministically in world meters", () => {
    const g1 = createHeightmapGrid([0, 0], 1200, 65);
    const g2 = createHeightmapGrid([0, 0], 1200, 65);
    const g3 = createHeightmapGrid([0, 0], 1200, 65);

    applyHeightmapOps(
      g1,
      [
        { kind: "noise", amplitudeMeters: 12, wavelengthMeters: 200, octaves: 4 },
        { kind: "noise", amplitudeMeters: 20, wavelengthMeters: 300, ridged: true, ridgePower: 2 }
      ],
      "noise-seed"
    );
    applyHeightmapOps(
      g2,
      [
        { kind: "noise", amplitudeMeters: 12, wavelengthMeters: 200, octaves: 4 },
        { kind: "noise", amplitudeMeters: 20, wavelengthMeters: 300, ridged: true, ridgePower: 2 }
      ],
      "noise-seed"
    );
    applyHeightmapOps(g3, [{ kind: "noise", amplitudeMeters: 12, wavelengthMeters: 200, octaves: 4 }], "other-seed");

    expect(g1.elevations).toEqual(g2.elevations);
    expect(g1.elevations).not.toEqual(g3.elevations);
    let min = Infinity;
    let max = -Infinity;
    for (const v of g1.elevations) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    expect(max - min).toBeGreaterThan(8);
  });

  it("carves asymmetric meanderChannel with steeper outer cut bank and gentler inner slip-off bank", () => {
    // A right-turning bend around (0, 0): from (-300, -100) -> (0, 120) -> (300, -100).
    // At the apex (0, 120), the turn is clockwise (right turn): outer bank lies north (+Y), inner bank south (-Y).
    const grid = createHeightmapGrid([0, 0], 1200, 121);
    grid.elevations.fill(80);
    applyHeightmapOps(
      grid,
      [
        {
          kind: "meanderChannel",
          points: [
            [-300, -100],
            [-120, 40],
            [0, 120],
            [120, 40],
            [300, -100]
          ],
          widthMeters: 120,
          depthMeters: 50,
          outerSteepness: 2.5,
          innerSlopeScale: 0.65,
          flatBottomShare: 0.2,
          jitter: 0
        }
      ],
      "meander-asym"
    );
    const colMid = 60;
    const rowAtY = (y: number) => Math.round((y - grid.origin[1]) / grid.spacingMeters);
    const apexH = grid.elevations[rowAtY(120) * grid.columns + colMid];
    const outerH = grid.elevations[rowAtY(200) * grid.columns + colMid]; // +80 m outer bank (north)
    const innerH = grid.elevations[rowAtY(40) * grid.columns + colMid]; // -80 m inner bank (south)
    expect(apexH).toBeCloseTo(30, 1);
    // Outer bank rises sharply back toward 80 m, while inner bank slopes up more gently.
    expect(outerH).toBeGreaterThan(innerH + 10);
  });

  it("shapes terrace, saddle, basin with sill, and land-preserving seaSlope", () => {
    const grid = createHeightmapGrid([0, 0], 1000, 101);
    grid.elevations.fill(100);
    applyHeightmapOps(
      grid,
      [
        { kind: "saddle", center: [0, 0], axisRadians: 0, lengthMeters: 200, widthMeters: 120, depthMeters: 40 },
        {
          kind: "saddle",
          center: [0, 0],
          axisRadians: 0,
          lengthMeters: 200,
          widthMeters: 120,
          depthMeters: 50,
          targetElevationMeters: 75
        },
        {
          kind: "basin",
          center: [-250, 0],
          radiusXMeters: 120,
          radiusYMeters: 90,
          depthMeters: 35,
          jitter: 0,
          sillBearingRadians: 0,
          sillDropMeters: 12
        }
      ],
      "combo"
    );
    const idx = (x: number, y: number) =>
      Math.round((y - grid.origin[1]) / grid.spacingMeters) * grid.columns +
      Math.round((x - grid.origin[0]) / grid.spacingMeters);
    expect(grid.elevations[idx(0, 0)]).toBeCloseTo(60, 1);
    expect(grid.elevations[idx(-250, 0)]).toBeCloseTo(65, 1);
    expect(grid.elevations[idx(-125, 0)]).toBeLessThan(98);

    // Terrace test on sloped ground.
    const tGrid = createHeightmapGrid([0, 0], 400, 41);
    for (let r = 0; r < tGrid.rows; r++) {
      for (let c = 0; c < tGrid.columns; c++) tGrid.elevations[r * tGrid.columns + c] = r * 2.5;
    }
    const before = tGrid.elevations.slice();
    applyHeightmapOps(tGrid, [{ kind: "terrace", stepMeters: 20, flatness: 0.9, minMeters: 15 }], "terrace");
    expect(tGrid.elevations[idxFor(tGrid, 0, -180)]).toBeCloseTo(before[idxFor(tGrid, 0, -180)], 2);
    expect(tGrid.elevations).not.toEqual(before);

    // Sea slope with preserveLand: true keeps high inland cliffs untouched.
    const sGrid = createHeightmapGrid([0, 0], 1000, 101);
    sGrid.elevations.fill(90);
    applyHeightmapOps(
      sGrid,
      [
        {
          kind: "seaSlope",
          origin: [0, 0],
          seaward: [1, 0],
          waterLevelMeters: 0,
          seaDepthMeters: 20,
          seaRunMeters: 250,
          shoreRunMeters: 20,
          wobbleMeters: 0,
          preserveLand: true
        }
      ],
      "sea"
    );
    expect(sGrid.elevations[idxFor(sGrid, -50, 0)]).toBeCloseTo(90, 2);
    expect(sGrid.elevations[idxFor(sGrid, 0, 0)]).toBeLessThanOrEqual(0.5);
    expect(sGrid.elevations[idxFor(sGrid, 300, 0)]).toBeCloseTo(-20, 1);
  });

  it("supports erosionMask and MFD flow accumulation in applyHeightmapErosion", () => {
    const grid = createHeightmapGrid([0, 0], 800, 65);
    applyHeightmapOps(
      grid,
      [{ kind: "hill", center: [0, 0], heightMeters: 120, radiusMeters: 240, jitter: 0.2 }],
      "erosion"
    );
    const mask = new Float32Array(grid.elevations.length).fill(1);
    // Freeze a central patch so neither hydrological nor thermal erosion alters it.
    const frozenIdx = 32 * grid.columns + 32;
    mask[frozenIdx] = 0;
    const beforeFrozen = grid.elevations[frozenIdx];
    const beforeAll = grid.elevations.slice();
    applyHeightmapErosion(grid, {
      hydroIterations: 3,
      thermalIterations: 2,
      useMfdFlow: true,
      erosionMask: mask
    });
    expect(grid.elevations[frozenIdx]).toBe(beforeFrozen);
    expect(grid.elevations).not.toEqual(beforeAll);
  });

  it("builds a 129x129 single-tier lattice under validation limits and passes validateVectorDocument", () => {
    const res = buildHeightmapLattice({
      seed: "t0-single",
      center: [0, 0],
      spanMeters: 1200,
      ops: [
        { kind: "noise", amplitudeMeters: 18, wavelengthMeters: 280, octaves: 4 },
        { kind: "hill", center: [0, 0], heightMeters: 85, radiusMeters: 220, jitter: 0.25 },
        {
          kind: "meanderChannel",
          points: [
            [-550, -300],
            [-100, -200],
            [0, 180],
            [180, -180],
            [550, -280]
          ],
          widthMeters: 90,
          depthMeters: 45
        }
      ],
      erosion: { hydroIterations: 3, thermalIterations: 2, useMfdFlow: true }
    });

    expect(res.lattice.columns).toBe(TERRAIN_STANDARD_GRID_SIZE);
    expect(res.lattice.rows).toBe(TERRAIN_STANDARD_GRID_SIZE);
    expect(res.jsonChars).toBeLessThan(150_000);
    expect(res.maxMeters).toBeGreaterThan(res.minMeters);
    expect(sampleLatticeHeight(res.lattice, [0, 0])).toBeGreaterThan(res.minMeters);

    const doc = createVectorDocument("t0-single", 1200);
    doc.environment = {
      features: {},
      hidden: [],
      relief: {
        version: 1,
        source: "settings",
        seed: 1,
        channelMode: "follow-heightmap",
        shoreMode: "heightmap-level",
        waterLevels: { sea: 0 },
        parts: [res.lattice],
        earthworks: []
      }
    };
    doc.context.terrainSummary = {
      archetype: "omega-meander",
      reliefClass: "upland",
      minElevationMeters: res.minMeters,
      maxElevationMeters: res.maxMeters,
      riverCount: 1,
      lakeCount: 0,
      hasCoast: false
    };
    expect(validateVectorDocument(doc)).toEqual([]);
  });
});

function idxFor(grid: ReturnType<typeof createHeightmapGrid>, x: number, y: number): number {
  const c = Math.max(0, Math.min(grid.columns - 1, Math.round((x - grid.origin[0]) / grid.spacingMeters)));
  const r = Math.max(0, Math.min(grid.rows - 1, Math.round((y - grid.origin[1]) / grid.spacingMeters)));
  return r * grid.columns + c;
}
