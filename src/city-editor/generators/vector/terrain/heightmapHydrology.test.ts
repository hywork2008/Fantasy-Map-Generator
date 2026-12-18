import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import {
  applyHeightmapErosion,
  applyHeightmapOps,
  buildHeightmapLattice,
  createHeightmapGrid,
  gridToLatticePart,
  sampleLatticeHeight,
  TERRAIN_STANDARD_GRID_SIZE
} from "./heightmapEngine";
import { deriveHeightmapHydrology, extractHeightmapRivers, extractStandingWaterBodies } from "./heightmapHydrology";

function buildTestDocument(
  seed: string,
  spanMeters: number,
  grid: ReturnType<typeof createHeightmapGrid>,
  hydrology: ReturnType<typeof deriveHeightmapHydrology>
): VectorCityDocument {
  const half = spanMeters / 2;
  const doc = createVectorDocument(seed, spanMeters);
  for (const r of hydrology.rivers) {
    doc.paths[r.path.id] = r.path;
  }
  doc.site = {
    kind: "synthetic",
    id: "terrain-site",
    revision: 0,
    transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
    center: [0, 0],
    domain: [
      {
        outer: [
          [-half, -half],
          [half, -half],
          [half, half],
          [-half, half]
        ],
        holes: []
      }
    ],
    water: hydrology.waterBodies.map(w => ({ id: w.id, polygons: w.polygons })),
    fixedPaths: [],
    crossings: []
  };
  doc.environment = {
    features: {},
    hidden: [],
    relief: {
      version: 1,
      source: "settings",
      seed: 1,
      channelMode: "follow-heightmap",
      shoreMode: "heightmap-level",
      waterLevels: hydrology.waterLevels,
      parts: [gridToLatticePart(grid)],
      earthworks: []
    }
  };
  return doc;
}

describe("heightmapHydrology (Phase T1)", () => {
  it("extracts closed sea polygons with <= 512 vertices and valid contours from seaSlope", () => {
    const { grid } = buildHeightmapLattice({
      seed: "t1-sea",
      center: [0, 0],
      spanMeters: 1200,
      ops: [
        { kind: "scale", factor: 0, offsetMeters: 45 },
        { kind: "noise", amplitudeMeters: 8, wavelengthMeters: 220, octaves: 3 },
        {
          kind: "seaSlope",
          origin: [120, 0],
          seaward: [1, 0],
          waterLevelMeters: 0,
          seaDepthMeters: 22,
          seaRunMeters: 260,
          shoreRunMeters: 18,
          wobbleMeters: 35,
          preserveLand: true
        }
      ]
    });

    const bodies = extractStandingWaterBodies(grid, { waterLevelMeters: 0 });
    expect(bodies).toHaveLength(1);
    const sea = bodies[0];
    expect(sea.kind).toBe("sea");
    expect(sea.polygons.length).toBeGreaterThanOrEqual(1);
    for (const poly of sea.polygons) {
      expect(poly.outer.length).toBeLessThanOrEqual(512);
      expect(simpleContour(poly.outer, true)).toBe(true);
    }

    const doc = buildTestDocument("t1-sea", 1200, grid, {
      waterBodies: bodies,
      waterLevels: { [sea.id]: 0 },
      rivers: [],
      metrics: { riverCount: 0, monotonicDownstream: true, meanThalwegOffsetMeters: 0, maxThalwegOffsetMeters: 0 }
    });
    expect(validateVectorDocument(doc)).toEqual([]);
  });

  it("extracts enclosed lake polygons with island holes and filters tiny puddles", () => {
    const grid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
    grid.elevations.fill(32);
    applyHeightmapOps(
      grid,
      [
        {
          kind: "basin",
          center: [0, 0],
          radiusXMeters: 260,
          radiusYMeters: 210,
          depthMeters: 45,
          jitter: 0.2
        },
        // Central island rising above water level (10 m).
        { kind: "hill", center: [0, 0], heightMeters: 42, radiusMeters: 65, jitter: 0.1 },
        // Tiny puddle away from the lake (must be filtered by minLakeAreaMeters2).
        { kind: "pit", center: [-450, 450], depthMeters: 26, radiusMeters: 16, jitter: 0 }
      ],
      "t1-lake-island"
    );

    const bodies = extractStandingWaterBodies(grid, {
      waterLevelMeters: 10,
      minLakeAreaMeters2: 1200,
      minIslandAreaMeters2: 300
    });
    expect(bodies).toHaveLength(1);
    const lake = bodies[0];
    expect(lake.kind).toBe("lake");
    expect(lake.polygons[0].holes.length).toBeGreaterThanOrEqual(1);

    const doc = buildTestDocument("t1-lake-island", 1200, grid, {
      waterBodies: bodies,
      waterLevels: { [lake.id]: 10 },
      rivers: [],
      metrics: { riverCount: 0, monotonicDownstream: true, meanThalwegOffsetMeters: 0, maxThalwegOffsetMeters: 0 }
    });
    expect(validateVectorDocument(doc)).toEqual([]);
  });

  it("derives 1 and 2 drainage rivers (with tributary confluence) flowing monotonically downhill", () => {
    const grid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
    // Broad north-to-south slope with a carved main valley and western tributary valley.
    for (let r = 0; r < grid.rows; r++) {
      const y = grid.origin[1] + r * grid.spacingMeters;
      for (let c = 0; c < grid.columns; c++) {
        const x = grid.origin[0] + c * grid.spacingMeters;
        const slope = ((y + 600) / 1200) * 65 + Math.abs(x) * 0.04;
        grid.elevations[r * grid.columns + c] = slope + 10;
      }
    }
    applyHeightmapOps(
      grid,
      [
        {
          kind: "trough",
          points: [
            [40, 560],
            [-20, 150],
            [30, -200],
            [0, -580]
          ],
          depthMeters: 18,
          widthMeters: 75
        },
        {
          kind: "trough",
          points: [
            [-500, 320],
            [-220, 120],
            [-5, -40]
          ],
          depthMeters: 14,
          widthMeters: 60
        },
        { kind: "noise", amplitudeMeters: 2.5, wavelengthMeters: 150, octaves: 3 }
      ],
      "t1-drainage"
    );
    applyHeightmapErosion(grid, { hydroIterations: 3, thermalIterations: 1, useMfdFlow: true });

    const single = deriveHeightmapHydrology(grid, { river: { mode: "drainage", riverCount: 1 } });
    expect(single.rivers).toHaveLength(1);
    expect(single.metrics.monotonicDownstream).toBe(true);
    expect(single.metrics.meanThalwegOffsetMeters).toBeLessThanOrEqual(1.5);

    const two = deriveHeightmapHydrology(grid, { river: { mode: "drainage", riverCount: 2 } });
    expect(two.rivers.length).toBe(2);
    expect(two.metrics.monotonicDownstream).toBe(true);
    expect(two.metrics.meanThalwegOffsetMeters).toBeLessThanOrEqual(1.5);

    const lattice = gridToLatticePart(grid);
    for (const r of two.rivers) {
      expect(() => pathSurface(r.path)).not.toThrow();
      const startH = sampleLatticeHeight(lattice, r.centerline[0]);
      const endH = sampleLatticeHeight(lattice, r.centerline[r.centerline.length - 1]);
      expect(startH).toBeGreaterThan(endH);
      expect(r.widthsMeters[r.widthsMeters.length - 1]).toBeGreaterThan(r.widthsMeters[0]);
    }

    const doc = buildTestDocument("t1-drainage", 1200, grid, two);
    expect(validateVectorDocument(doc)).toEqual([]);
    const terrain = vectorTerrain(doc);
    for (const r of two.rivers) {
      expect(terrain.heightAt(r.centerline[0])).toBeGreaterThan(
        terrain.heightAt(r.centerline[r.centerline.length - 1])
      );
    }
  });

  it("snaps guided omega-meander river to true post-erosion valley bottom within 1.5 m thalweg offset", () => {
    const omegaGuide: Point[] = [
      [-540, -340],
      [-210, -280],
      [-185, -35],
      [-120, 210],
      [0, 285],
      [130, 200],
      [185, -30],
      [215, -285],
      [540, -360]
    ];
    const grid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
    // Gentle downstream slope from left (-X) to right (+X) plus elevated core inside the omega loop.
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.columns; c++) {
        grid.elevations[r * grid.columns + c] = 85 - (c / (grid.columns - 1)) * 18;
      }
    }
    applyHeightmapOps(
      grid,
      [
        { kind: "hill", center: [0, 30], heightMeters: 52, radiusMeters: 165, jitter: 0.2 },
        {
          kind: "meanderChannel",
          points: omegaGuide,
          widthMeters: 85,
          depthMeters: 50,
          outerSteepness: 1.9,
          innerSlopeScale: 0.8,
          flatBottomShare: 0.28,
          jitter: 0.14
        },
        { kind: "noise", amplitudeMeters: 4, wavelengthMeters: 160, octaves: 3 }
      ],
      "t1-omega"
    );
    applyHeightmapErosion(grid, { hydroIterations: 2, thermalIterations: 2, useMfdFlow: true });

    // Intentionally perturb the guide laterally by ~18 m to verify DP thalweg snapping tracks the true trough.
    const perturbedGuide: Point[] = omegaGuide.map(([x, y], i) => [x + (i % 2 === 0 ? 18 : -16), y + 14]);
    const rivers = extractHeightmapRivers(grid, {
      mode: "guided",
      guideLines: [perturbedGuide],
      guideSearchHalfWidthMeters: 55
    });

    expect(rivers).toHaveLength(1);
    const omega = rivers[0];
    expect(omega.meanThalwegOffsetMeters).toBeLessThanOrEqual(1.5);
    expect(() => pathSurface(omega.path)).not.toThrow();

    const doc = buildTestDocument("t1-omega", 1200, grid, {
      waterBodies: [],
      waterLevels: {},
      rivers,
      metrics: {
        riverCount: 1,
        monotonicDownstream: true,
        meanThalwegOffsetMeters: omega.meanThalwegOffsetMeters,
        maxThalwegOffsetMeters: omega.maxThalwegOffsetMeters
      }
    });
    expect(validateVectorDocument(doc)).toEqual([]);
  });

  it("connects inlet and outlet rivers across an extracted lake and its sill", () => {
    const started = performance.now();
    const grid = createHeightmapGrid([0, 0], 1200, TERRAIN_STANDARD_GRID_SIZE);
    // North-to-south regional slope (higher in +Y, lower in -Y) with a central lake basin and southern sill.
    for (let r = 0; r < grid.rows; r++) {
      const y = grid.origin[1] + r * grid.spacingMeters;
      for (let c = 0; c < grid.columns; c++) {
        const x = grid.origin[0] + c * grid.spacingMeters;
        grid.elevations[r * grid.columns + c] = 36 + ((y + 600) / 1200) * 62 + Math.abs(x) * 0.04;
      }
    }
    applyHeightmapOps(
      grid,
      [
        {
          kind: "trough",
          points: [
            [0, 580],
            [20, 360],
            [0, 200]
          ],
          depthMeters: 22,
          widthMeters: 75
        },
        {
          kind: "basin",
          center: [0, 80],
          radiusXMeters: 190,
          radiusYMeters: 150,
          depthMeters: 60,
          jitter: 0.15,
          sillBearingRadians: -Math.PI / 2,
          sillDropMeters: 16
        },
        {
          kind: "trough",
          points: [
            [0, -90],
            [-25, -340],
            [0, -580]
          ],
          depthMeters: 11,
          widthMeters: 70
        }
      ],
      "t1-lake-conn"
    );

    const hydrology = deriveHeightmapHydrology(grid, {
      standingWater: { waterLevelMeters: 0, minDepressionDepthMeters: 2, minLakeAreaMeters2: 1200 },
      river: { mode: "lake-connected", minLengthMeters: 160 }
    });
    const elapsedMs = performance.now() - started;

    expect(hydrology.waterBodies.some(b => b.kind === "lake")).toBe(true);
    expect(hydrology.rivers.some(r => r.role === "lake-inlet")).toBe(true);
    expect(hydrology.rivers.some(r => r.role === "lake-outlet")).toBe(true);
    expect(hydrology.metrics.monotonicDownstream).toBe(true);
    expect(elapsedMs).toBeLessThan(250);

    const doc = buildTestDocument("t1-lake-conn", 1200, grid, hydrology);
    expect(validateVectorDocument(doc)).toEqual([]);
  });
});
