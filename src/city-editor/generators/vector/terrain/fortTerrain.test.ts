import { describe, expect, it } from "vitest";
import { makeRng } from "@/city-editor/generators/prng";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { reliefHeightFunction, reliefPartHeight } from "@/city-editor/generators/vector/relief";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { sampleTerrainFieldMetrics } from "@/city-editor/generators/vector/validation/fortTerrainMetrics";
import {
  applyFortTerrainErosion,
  applyFortTerrainOp,
  applyFortTerrainOps,
  buildTwoTierFortLattices,
  createFortHeightGrid,
  FORT_COARSE_GRID_SIZE,
  FORT_FINE_GRID_SIZE,
  type FortTerrainOp,
  sampleLatticeHeight
} from "./fortTerrain";

const sampleOps = (): FortTerrainOp[] => [
  { kind: "hill", center: [-80, -40], heightMeters: 28, radiusMeters: 260 },
  { kind: "range", from: [-420, -280], to: [120, 60], heightMeters: 34, widthMeters: 150, meander: 0.18 },
  { kind: "range", from: [80, 30], to: [380, -180], heightMeters: 24, widthMeters: 120, meander: 0.15 },
  { kind: "trough", from: [-460, 220], to: [460, 140], depthMeters: 18, widthMeters: 100 },
  { kind: "gorge", from: [-150, -350], to: [-90, 260], depthMeters: 14, widthMeters: 52 },
  { kind: "pit", center: [240, 240], depthMeters: 10, radiusMeters: 95 },
  { kind: "ridgeSharpen", exponent: 1.35, valleyFlatten: 0.25 }
];

describe("fortTerrain (Phase T1)", () => {
  it("generates deterministic 33x33 + 65x65 two-tier lattices and changes output for different seeds", () => {
    const a1 = buildTwoTierFortLattices({
      seed: "t1-det",
      center: [0, 0],
      rangeExtentMeters: 3600,
      townExtentMeters: 800,
      ops: sampleOps()
    });
    const a2 = buildTwoTierFortLattices({
      seed: "t1-det",
      center: [0, 0],
      rangeExtentMeters: 3600,
      townExtentMeters: 800,
      ops: sampleOps()
    });
    const b = buildTwoTierFortLattices({
      seed: "t1-other",
      center: [0, 0],
      rangeExtentMeters: 3600,
      townExtentMeters: 800,
      ops: sampleOps()
    });

    expect(a1.coarse).toBeDefined();
    expect(a1.coarse!.columns).toBe(FORT_COARSE_GRID_SIZE);
    expect(a1.fine.columns).toBe(FORT_FINE_GRID_SIZE);
    expect(a1.fine.elevationsMeters).toEqual(a2.fine.elevationsMeters);
    expect(a1.coarse!.elevationsMeters).toEqual(a2.coarse!.elevationsMeters);
    expect(a1.fine.elevationsMeters).not.toEqual(b.fine.elevationsMeters);
  });

  it("completes in < 12 ms median, stays under 45 KB JSON, and passes validVectorRelief validation", () => {
    // Warm up JIT once before measuring 5 runs.
    buildTwoTierFortLattices({
      seed: "t1-warmup",
      center: [0, 0],
      rangeExtentMeters: 3600,
      townExtentMeters: 800,
      ops: sampleOps()
    });

    const timings: number[] = [];
    let last = buildTwoTierFortLattices({
      seed: "t1-perf-0",
      center: [0, 0],
      rangeExtentMeters: 3600,
      townExtentMeters: 800,
      ops: sampleOps()
    });
    timings.push(last.computeMs);
    for (let i = 1; i < 5; i++) {
      last = buildTwoTierFortLattices({
        seed: `t1-perf-${i}`,
        center: [0, 0],
        rangeExtentMeters: 3600,
        townExtentMeters: 800,
        ops: sampleOps()
      });
      timings.push(last.computeMs);
    }
    timings.sort((a, b) => a - b);
    const medianMs = timings[2];

    expect(medianMs).toBeLessThan(12);
    expect(last.totalJsonChars).toBeLessThan(45_000);
    expect(last.parts).toHaveLength(2);
    console.info(
      `[T1 perf] median=${medianMs.toFixed(2)}ms, coarse=${last.coarseJsonChars} chars, fine=${last.fineJsonChars} chars, total=${last.totalJsonChars} chars`
    );

    const doc = createVectorDocument("t1-valid", 3600);
    doc.environment = {
      features: {},
      hidden: [],
      relief: { version: 1, source: "settings", seed: 1, parts: last.parts, earthworks: [] }
    };
    expect(validateVectorDocument(doc)).toEqual([]);
  });

  it("masks fine border strictly to 0 m and blends seamlessly onto outer coarse lattice without stripes", () => {
    const res = buildTwoTierFortLattices({
      seed: "t1-seam",
      center: [0, 0],
      rangeExtentMeters: 3600,
      townExtentMeters: 800,
      ops: sampleOps()
    });
    const fine = res.fine;
    for (let r = 0; r < fine.rows; r++) {
      for (let c = 0; c < fine.columns; c++) {
        if (r === 0 || r === fine.rows - 1 || c === 0 || c === fine.columns - 1) {
          expect(fine.elevationsMeters[r * fine.columns + c]).toBe(0);
        }
      }
    }

    const atCombined = reliefHeightFunction({
      version: 1,
      source: "settings",
      seed: 1,
      parts: res.parts,
      earthworks: []
    });
    // Outside the fine span [-600, 600], combined relief matches the outer coarse lattice identically.
    for (const pt of [
      [-1500, -1200],
      [950, 0],
      [0, 1100],
      [1400, -900]
    ] as [number, number][]) {
      expect(atCombined(pt)).toBeCloseTo(reliefPartHeight(res.coarse!, pt), 5);
    }

    // Fine-only zero-mean FMG overlay mode stays centered near 0 m with exact 0 m perimeter.
    const fmgOverlay = buildTwoTierFortLattices({
      seed: "t1-fmg-overlay",
      center: [0, 0],
      rangeExtentMeters: 2400,
      townExtentMeters: 700,
      ops: sampleOps(),
      fineOnly: true,
      zeroMeanFine: true
    });
    expect(fmgOverlay.parts).toHaveLength(1);
    const mean = fmgOverlay.fine.elevationsMeters.reduce((s, v) => s + v, 0) / fmgOverlay.fine.elevationsMeters.length;
    expect(Math.abs(mean)).toBeLessThan(0.5);
    expect(fmgOverlay.fine.elevationsMeters[0]).toBe(0);
  });

  it("supports monotonic downstream trough carving, escarpments, transforms and erosion valley carving", () => {
    const grid = createFortHeightGrid([0, 0], 1200, 41);
    applyFortTerrainOps(
      grid,
      [
        { kind: "escarpment", origin: [0, 0], downhill: [1, 0], heightMeters: 30, cliffRunMeters: 30 },
        {
          kind: "trough",
          from: [-600, 0],
          to: [600, 0],
          depthMeters: 16,
          widthMeters: 90,
          meander: 0,
          monotonicDownstream: true
        }
      ],
      "t1-ops"
    );
    // Mid-row samples along the straight eastbound trough never climb uphill.
    const midRow = 20;
    for (let c = 1; c < grid.columns; c++) {
      expect(grid.elevations[midRow * grid.columns + c]).toBeLessThanOrEqual(
        grid.elevations[midRow * grid.columns + c - 1] + 1e-4
      );
    }

    const beforeMetrics = sampleTerrainFieldMetrics(
      p =>
        sampleLatticeHeight(
          {
            kind: "lattice",
            origin: grid.origin,
            spacingMeters: grid.spacingMeters,
            columns: grid.columns,
            rows: grid.rows,
            elevationsMeters: Array.from(grid.elevations)
          },
          p
        ),
      [0, 0],
      1200
    );

    // Add a steep cone and multi-hill terrain, erode it, and confirm D8 valley density rises.
    const rough = createFortHeightGrid([0, 0], 1200, 65);
    applyFortTerrainOps(
      rough,
      [
        { kind: "hill", center: [-120, -100], heightMeters: 42, radiusMeters: 220 },
        { kind: "hill", center: [140, 120], heightMeters: 36, radiusMeters: 200 },
        { kind: "range", from: [-400, 100], to: [400, -80], heightMeters: 30, widthMeters: 140 },
        { kind: "smooth", iterations: 1, weight: 0.25 }
      ],
      "t1-erode"
    );
    const preErodeAt = (p: [number, number]) =>
      sampleLatticeHeight(
        {
          kind: "lattice",
          origin: rough.origin,
          spacingMeters: rough.spacingMeters,
          columns: rough.columns,
          rows: rough.rows,
          elevationsMeters: Array.from(rough.elevations)
        },
        p
      );
    const pre = sampleTerrainFieldMetrics(preErodeAt, [0, 0], 1200);
    applyFortTerrainErosion(rough, { hydroIterations: 4, thermalIterations: 2 });
    const postAt = (p: [number, number]) =>
      sampleLatticeHeight(
        {
          kind: "lattice",
          origin: rough.origin,
          spacingMeters: rough.spacingMeters,
          columns: rough.columns,
          rows: rough.rows,
          elevationsMeters: Array.from(rough.elevations)
        },
        p
      );
    const post = sampleTerrainFieldMetrics(postAt, [0, 0], 1200);
    expect(post.valleyDensity).toBeGreaterThanOrEqual(pre.valleyDensity);
    expect(beforeMetrics.totalReliefMeters).toBeGreaterThan(20);

    // Scale and invert transforms stay finite and invert sign around 0.
    const tr = createFortHeightGrid([0, 0], 400, 11);
    const rng = makeRng("t1-tr");
    applyFortTerrainOp(tr, { kind: "scale", factor: 1, offsetMeters: 10 }, rng);
    applyFortTerrainOp(tr, { kind: "invert", pivotMeters: 0 }, rng);
    expect(tr.elevations[0]).toBeCloseTo(-10, 5);
  });

  it("compares native FortTerrainOp against existing PointTerrainPart rasterization (§4.2 comparison)", () => {
    const nativeRes = buildTwoTierFortLattices({
      seed: "t1-cmp",
      center: [0, 0],
      rangeExtentMeters: 2400,
      townExtentMeters: 800,
      ops: sampleOps()
    });
    const partOps: FortTerrainOp[] = [
      {
        kind: "terrainPart",
        part: {
          kind: "spur",
          root: [-300, 0],
          tip: [90, 0],
          topWidthMeters: 70,
          cliffRunMeters: 28,
          heightMeters: 34,
          gentleRunMeters: 320
        }
      },
      {
        kind: "terrainPart",
        part: {
          kind: "crag",
          center: [80, 0],
          topRadiusMeters: 34,
          cliffRunMeters: 20,
          heightMeters: 18,
          wobble: 0.08
        }
      },
      { kind: "trough", from: [-250, -240], to: [320, -130], depthMeters: 14, widthMeters: 90 },
      { kind: "trough", from: [-220, 240], to: [320, 120], depthMeters: 14, widthMeters: 90 }
    ];
    const partRes = buildTwoTierFortLattices({
      seed: "t1-cmp",
      center: [0, 0],
      rangeExtentMeters: 2400,
      townExtentMeters: 800,
      ops: partOps
    });

    const nativeMetrics = sampleTerrainFieldMetrics(
      reliefHeightFunction({ version: 1, source: "settings", seed: 1, parts: nativeRes.parts, earthworks: [] }),
      [0, 0],
      1200
    );
    const partMetrics = sampleTerrainFieldMetrics(
      reliefHeightFunction({ version: 1, source: "settings", seed: 1, parts: partRes.parts, earthworks: [] }),
      [0, 0],
      1200
    );

    expect(nativeRes.computeMs).toBeLessThan(12);
    expect(partRes.computeMs).toBeLessThan(12);
    expect(nativeMetrics.totalReliefMeters).toBeGreaterThan(20);
    expect(partMetrics.totalReliefMeters).toBeGreaterThan(20);
    expect(nativeMetrics.aspectEntropy).toBeGreaterThan(0.6);
    expect(partMetrics.aspectEntropy).toBeGreaterThan(0.6);
    expect(nativeMetrics.valleyDensity).toBeGreaterThan(0);
    expect(partMetrics.valleyDensity).toBeGreaterThan(0);
    // Log quantitative comparison metrics for design doc §12 observation.
    console.info(
      `[T1 comparison] nativeOp: time=${nativeRes.computeMs.toFixed(2)}ms, relief=${nativeMetrics.totalReliefMeters.toFixed(1)}m, entropy=${nativeMetrics.aspectEntropy.toFixed(3)}, valley=${nativeMetrics.valleyDensity.toFixed(3)}, peaks=${nativeMetrics.localPeakCount} | partRaster: time=${partRes.computeMs.toFixed(2)}ms, relief=${partMetrics.totalReliefMeters.toFixed(1)}m, entropy=${partMetrics.aspectEntropy.toFixed(3)}, valley=${partMetrics.valleyDensity.toFixed(3)}, peaks=${partMetrics.localPeakCount}`
    );
  });
});
