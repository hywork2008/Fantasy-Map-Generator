import { makeRng } from "@/city-editor/generators/prng";
import {
  TERRAIN_ARCHETYPES,
  type TerrainArchetype,
  type TerrainGenerationSettings,
  type TerrainReliefClass,
  type TerrainWaterPreset
} from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { HeightmapErosionOptions, HeightmapGrid, HeightmapOp } from "./heightmapEngine";
import type { RiverExtractionOptions, StandingWaterExtractionOptions } from "./heightmapHydrology";

export type ExplicitTerrainArchetype = TerrainArchetype;
export type ExplicitWaterPreset = Exclude<TerrainWaterPreset, "auto">;
export type SeaSide = "north" | "east" | "south" | "west";

export interface TerrainArchetypePlan {
  archetype: TerrainArchetype;
  reliefClass: TerrainReliefClass;
  waterPreset: ExplicitWaterPreset;
  seaSide: SeaSide;
  riverCount: number;
  baseField?: (grid: HeightmapGrid) => void;
  ops: HeightmapOp[];
  erosion?: HeightmapErosionOptions;
  buildErosionMask?: (grid: HeightmapGrid) => Float32Array;
  postOps?: (grid: HeightmapGrid) => void;
  standingWater?: StandingWaterExtractionOptions;
  riverOptions?: RiverExtractionOptions;
  /** Optional morphological landmarks used for generation diagnostics or testing. */
  omegaCoreCenter?: Point;
  passBand?: { axis: "x" | "y"; centerCoord: number; halfWidthMeters: number };
}

export const EXPLICIT_TERRAIN_ARCHETYPES: readonly TerrainArchetype[] = TERRAIN_ARCHETYPES;

const DEFAULT_RELIEF_BY_ARCHETYPE: Record<TerrainArchetype, TerrainReliefClass> = {
  "alluvial-plain": "lowland",
  "rolling-hills": "hill",
  "river-confluence": "hill",
  "omega-meander": "upland",
  "deep-gorge": "mountain",
  lakeside: "hill",
  "escarpment-cliff": "upland",
  "isolated-crag": "mountain",
  "mountain-range": "mountain",
  "coastal-pass": "upland",
  "mountain-pass": "mountain",
  "coastal-headland": "upland"
};

const RELIEF_SCALE_MULTIPLIER: Record<TerrainReliefClass, number> = {
  lowland: 0.55,
  hill: 0.9,
  upland: 1.25,
  mountain: 1.75
};

const DEFAULT_WATER_BY_ARCHETYPE: Record<TerrainArchetype, ExplicitWaterPreset> = {
  "alluvial-plain": "river",
  "rolling-hills": "river",
  "river-confluence": "two-rivers",
  "omega-meander": "river",
  "deep-gorge": "river",
  lakeside: "lake",
  "escarpment-cliff": "river",
  "isolated-crag": "none",
  "mountain-range": "river",
  "coastal-pass": "coast",
  "mountain-pass": "none",
  "coastal-headland": "coast"
};

const ARCHETYPE_WEIGHTS_GENERAL: Record<TerrainArchetype, number> = {
  "alluvial-plain": 10,
  "rolling-hills": 12,
  "river-confluence": 10,
  "omega-meander": 11,
  "deep-gorge": 9,
  lakeside: 9,
  "escarpment-cliff": 8,
  "isolated-crag": 7,
  "mountain-range": 8,
  "coastal-pass": 6,
  "mountain-pass": 5,
  "coastal-headland": 5
};

function drawWeightedArchetype(
  rng: () => number,
  weights: Partial<Record<TerrainArchetype, number>>
): TerrainArchetype {
  const entries = (Object.entries(weights) as [TerrainArchetype, number][]).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let pick = rng() * total;
  for (const [k, w] of entries) {
    pick -= w;
    if (pick <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

export function defaultReliefClassForArchetype(archetype: TerrainArchetype): TerrainReliefClass {
  return DEFAULT_RELIEF_BY_ARCHETYPE[archetype];
}

export function resolveTerrainArchetype(seed: string, settings?: Partial<TerrainGenerationSettings>): TerrainArchetype {
  if (settings?.archetype && settings.archetype !== "auto") return settings.archetype;
  const rng = makeRng(`terrain-archetype:${seed}`);
  const water = settings?.waterPreset;
  if (water === "coast") {
    return drawWeightedArchetype(rng, { "coastal-pass": 55, "coastal-headland": 45 });
  }
  if (water === "lake") {
    return drawWeightedArchetype(rng, { lakeside: 65, "rolling-hills": 20, "mountain-range": 15 });
  }
  if (water === "two-rivers") {
    return drawWeightedArchetype(rng, { "river-confluence": 70, "alluvial-plain": 15, "rolling-hills": 15 });
  }
  if (water === "none") {
    return drawWeightedArchetype(rng, {
      "isolated-crag": 30,
      "mountain-pass": 30,
      "escarpment-cliff": 20,
      "rolling-hills": 20
    });
  }
  return drawWeightedArchetype(rng, ARCHETYPE_WEIGHTS_GENERAL);
}

function rotatePoint(p: Point, theta: number): Point {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
}

function rotateLine(line: readonly Point[], theta: number): Point[] {
  return line.map(p => rotatePoint(p, theta));
}

function seaUnitVector(seaSide: SeaSide): Point {
  switch (seaSide) {
    case "east":
      return [1, 0];
    case "west":
      return [-1, 0];
    case "north":
      return [0, 1];
    case "south":
      return [0, -1];
  }
}

function resolveSeaSide(seed: string, settings?: Partial<TerrainGenerationSettings>): SeaSide {
  if (settings?.rotationDegrees !== undefined) {
    const rad = (settings.rotationDegrees * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    if (Math.abs(c) >= Math.abs(s)) return c >= 0 ? "east" : "west";
    return s >= 0 ? "north" : "south";
  }
  const sides: readonly SeaSide[] = ["east", "west", "south", "north"];
  return sides[makeRng(`terrain-seaside:${seed}`).int(0, sides.length)];
}

function setPlanarSlope(
  grid: HeightmapGrid,
  baseMeters: number,
  slopeDir: Point,
  dropAcrossSpanMeters: number,
  ridgeWeight = 0
): void {
  const half = (grid.columns - 1) * grid.spacingMeters * 0.5 || 1;
  const nx = -slopeDir[1];
  const ny = slopeDir[0];
  for (let r = 0; r < grid.rows; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = 0; c < grid.columns; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      const along = (x * slopeDir[0] + y * slopeDir[1]) / half;
      const across = Math.abs(x * nx + y * ny) / half;
      grid.elevations[r * grid.columns + c] = baseMeters - along * dropAcrossSpanMeters * 0.5 + across * ridgeWeight;
    }
  }
}

function shiftGridMin(grid: HeightmapGrid, minTargetMeters: number): void {
  let low = Infinity;
  for (const h of grid.elevations) if (h < low) low = h;
  if (!Number.isFinite(low) || low >= minTargetMeters) return;
  const delta = minTargetMeters - low;
  for (let i = 0; i < grid.elevations.length; i++) grid.elevations[i] += delta;
}

export function buildTerrainArchetypePlan(
  seed: string,
  spanMeters: number,
  settings?: Partial<TerrainGenerationSettings>,
  reliefScaleArg = 1
): TerrainArchetypePlan {
  const rng = makeRng(`terrain-plan:${seed}`);
  const archetype = resolveTerrainArchetype(seed, settings);
  const defaultClass = defaultReliefClassForArchetype(archetype);
  const reliefClass: TerrainReliefClass =
    settings?.reliefClass && settings.reliefClass !== "auto" ? settings.reliefClass : defaultClass;
  const scaleRatio = RELIEF_SCALE_MULTIPLIER[reliefClass] / RELIEF_SCALE_MULTIPLIER[defaultClass];
  const reliefScale = Math.max(0.2, settings?.reliefScale ?? reliefScaleArg);
  const meanderStrength = Math.max(0.2, settings?.meanderStrength ?? 1);
  const erosionStrength = Math.max(0, settings?.erosionStrength ?? 1);
  const s = spanMeters / 1200;
  const theta =
    settings?.rotationDegrees !== undefined ? (settings.rotationDegrees * Math.PI) / 180 : rng.range(0, Math.PI * 2);
  const seaSide = resolveSeaSide(seed, settings);

  const rawWater =
    settings?.waterPreset && settings.waterPreset !== "auto"
      ? settings.waterPreset
      : DEFAULT_WATER_BY_ARCHETYPE[archetype];
  const waterPreset: ExplicitWaterPreset =
    (archetype === "coastal-pass" || archetype === "coastal-headland") && rawWater === "none" ? "coast" : rawWater;
  const riverCount = waterPreset === "two-rivers" ? 2 : waterPreset === "river" || waterPreset === "lake" ? 1 : 0;

  const rp = (x: number, y: number): Point => rotatePoint([x * s, y * s], theta);
  const rl = (pts: readonly Point[]): Point[] =>
    rotateLine(
      pts.map(([x, y]) => [x * s, y * s]),
      theta
    );
  const amp = (v: number) => Math.max(1.5, v * scaleRatio * reliefScale);

  const ops: HeightmapOp[] = [];
  let baseField: ((grid: HeightmapGrid) => void) | undefined;
  let erosion: HeightmapErosionOptions | undefined = {
    hydroIterations: 3,
    hydroStrength: 0.55,
    thermalIterations: 2,
    talusSlope: 1.05,
    useMfdFlow: true
  };
  let buildErosionMask: ((grid: HeightmapGrid) => Float32Array) | undefined;
  let postOps: ((grid: HeightmapGrid) => void) | undefined;
  let omegaCoreCenter: Point | undefined;
  let passBand: TerrainArchetypePlan["passBand"];
  let guideLines: Point[][] | undefined;

  switch (archetype) {
    case "alluvial-plain": {
      const flow = rotatePoint([0, -1], theta);
      const bend = 80 * Math.min(1.6, meanderStrength);
      baseField = grid => setPlanarSlope(grid, 18 * scaleRatio, flow, amp(16), 2);
      ops.push(
        { kind: "noise", amplitudeMeters: amp(3.2), wavelengthMeters: 260 * s, octaves: 4 },
        {
          kind: "meanderChannel",
          points: rl([
            [-bend, 560],
            [bend * 0.75, 220],
            [-bend * 0.9, -140],
            [bend * 0.55, -560]
          ]),
          widthMeters: 110 * s,
          depthMeters: amp(6),
          flatBottomShare: 0.4,
          jitter: 0.2
        },
        { kind: "smooth", iterations: 1, weight: 0.3 }
      );
      erosion = { hydroIterations: 2, hydroStrength: 0.3, thermalIterations: 1, talusSlope: 0.7, useMfdFlow: true };
      break;
    }

    case "rolling-hills": {
      const flow = rotatePoint([0, -1], theta);
      const bend = 52 * Math.min(1.6, meanderStrength);
      baseField = grid => setPlanarSlope(grid, 38 * scaleRatio, flow, amp(24), amp(12));
      ops.push(
        { kind: "noise", amplitudeMeters: amp(11), wavelengthMeters: 280 * s, octaves: 4 },
        { kind: "hill", center: rp(-260, 140), heightMeters: amp(28), radiusMeters: 210 * s, jitter: 0.25 },
        { kind: "hill", center: rp(270, 90), heightMeters: amp(24), radiusMeters: 195 * s, jitter: 0.22 },
        { kind: "hill", center: rp(-230, -210), heightMeters: amp(22), radiusMeters: 185 * s, jitter: 0.2 },
        { kind: "hill", center: rp(240, -230), heightMeters: amp(26), radiusMeters: 200 * s, jitter: 0.22 },
        {
          kind: "trough",
          from: rp(20, 560),
          to: rp(-10, -560),
          points: rl([
            [30, 560],
            [-bend, 220],
            [bend, -160],
            [-20, -560]
          ]),
          depthMeters: amp(16),
          widthMeters: 95 * s,
          monotonicDownstream: true
        }
      );
      erosion = { hydroIterations: 3, hydroStrength: 0.45, thermalIterations: 2, talusSlope: 0.85, useMfdFlow: true };
      break;
    }

    case "river-confluence": {
      const flow = rotatePoint([0, -1], theta);
      baseField = grid => setPlanarSlope(grid, 44 * scaleRatio, flow, amp(32), amp(16));
      ops.push(
        { kind: "noise", amplitudeMeters: amp(9), wavelengthMeters: 240 * s, octaves: 4 },
        { kind: "hill", center: rp(0, 175), heightMeters: amp(36), radiusMeters: 145 * s, jitter: 0.18 },
        {
          kind: "trough",
          from: rp(-420, 560),
          to: rp(-55, 35),
          points: rl([
            [-420, 560],
            [-220, 290],
            [-110, 120],
            [-55, 35]
          ]),
          depthMeters: amp(20),
          widthMeters: 74 * s,
          monotonicDownstream: true
        },
        {
          kind: "trough",
          from: rp(410, 550),
          to: rp(55, 35),
          points: rl([
            [410, 550],
            [225, 270],
            [115, 115],
            [55, 35]
          ]),
          depthMeters: amp(20),
          widthMeters: 74 * s,
          monotonicDownstream: true
        },
        {
          kind: "trough",
          from: rp(0, -10),
          to: rp(15, -580),
          points: rl([
            [0, -10],
            [-25, -290],
            [15, -580]
          ]),
          depthMeters: amp(24),
          widthMeters: 88 * s,
          monotonicDownstream: true
        }
      );
      break;
    }

    case "omega-meander": {
      const flow = rotatePoint([1, 0], theta);
      const loopReach = Math.min(1.25, 0.8 + 0.2 * meanderStrength);
      const rawGuide: Point[] = [
        [-540, -330],
        [-225, -260],
        [-190, -25],
        [-125, 205 * loopReach],
        [0, 280 * loopReach],
        [125, 200 * loopReach],
        [190, -30],
        [225, -265],
        [540, -340]
      ];
      const worldGuide = rl(rawGuide);
      guideLines = [worldGuide];
      omegaCoreCenter = rp(0, 35);
      baseField = grid => setPlanarSlope(grid, 72 * scaleRatio, flow, amp(18), 0);
      ops.push(
        { kind: "hill", center: omegaCoreCenter, heightMeters: amp(44), radiusMeters: 155 * s, jitter: 0.16 },
        {
          kind: "range",
          from: rp(-520, 440),
          to: rp(520, 440),
          heightMeters: amp(24),
          widthMeters: 150 * s,
          meander: 0.15
        },
        {
          kind: "meanderChannel",
          points: worldGuide,
          widthMeters: 88 * s,
          depthMeters: amp(46),
          outerSteepness: 1.9,
          innerSlopeScale: 0.78,
          flatBottomShare: 0.28,
          jitter: 0.12
        },
        { kind: "noise", amplitudeMeters: amp(4.5), wavelengthMeters: 170 * s, octaves: 3 }
      );
      erosion = { hydroIterations: 2, hydroStrength: 0.4, thermalIterations: 2, talusSlope: 1.15, useMfdFlow: true };
      break;
    }

    case "deep-gorge": {
      const flow = rotatePoint([0, -1], theta);
      const bend = 60 * Math.min(1.5, meanderStrength);
      const canyonGuide = rl([
        [-40, 560],
        [bend, 210],
        [-bend, -140],
        [35, -560]
      ]);
      guideLines = [canyonGuide];
      baseField = grid => setPlanarSlope(grid, 115 * scaleRatio, flow, amp(22), amp(28));
      ops.push(
        {
          kind: "noise",
          amplitudeMeters: amp(22),
          wavelengthMeters: 260 * s,
          octaves: 4,
          ridged: true,
          ridgePower: 1.8
        },
        {
          kind: "range",
          from: rp(-260, 520),
          to: rp(-230, -520),
          heightMeters: amp(55),
          widthMeters: 190 * s,
          meander: 0.2
        },
        {
          kind: "range",
          from: rp(260, 520),
          to: rp(230, -520),
          heightMeters: amp(55),
          widthMeters: 190 * s,
          meander: 0.2
        },
        {
          kind: "meanderChannel",
          points: canyonGuide,
          widthMeters: 84 * s,
          depthMeters: amp(92),
          outerSteepness: 2.2,
          innerSlopeScale: 1.35,
          flatBottomShare: 0.16,
          jitter: 0.12
        },
        {
          kind: "gorge",
          from: canyonGuide[0],
          to: canyonGuide[canyonGuide.length - 1],
          depthMeters: amp(18),
          widthMeters: 44 * s
        }
      );
      erosion = { hydroIterations: 2, hydroStrength: 0.45, thermalIterations: 2, talusSlope: 1.35, useMfdFlow: true };
      break;
    }

    case "lakeside": {
      // The lake lies to one side of the valley under a ridge, a wooded hill on its other shore, so the land does not
      // ring the middle of the map (docs/plan/ce-meshless-natural-fort-terrain.md §4.2).
      const flow = rotatePoint([0, -1], theta);
      const inlet = rl([
        [-60, 580],
        [-170, 420],
        [-165, 240]
      ]);
      const outlet = rl([
        [-130, -60],
        [-40, -330],
        [-90, -580]
      ]);
      baseField = grid => setPlanarSlope(grid, 44 * scaleRatio, flow, amp(58), amp(12));
      ops.push(
        { kind: "noise", amplitudeMeters: amp(11), wavelengthMeters: 230 * s, octaves: 4 },
        {
          kind: "range",
          from: rp(430, 560),
          to: rp(330, -480),
          heightMeters: amp(46),
          widthMeters: 150 * s,
          meander: 0.2
        },
        {
          kind: "range",
          from: rp(-560, 250),
          to: rp(-470, -420),
          heightMeters: amp(26),
          widthMeters: 120 * s,
          meander: 0.18
        },
        {
          kind: "trough",
          from: inlet[0],
          to: inlet[2],
          points: inlet,
          depthMeters: amp(20),
          widthMeters: 72 * s,
          monotonicDownstream: true
        },
        {
          kind: "basin",
          center: rp(-150, 80),
          radiusXMeters: 215 * s,
          radiusYMeters: 185 * s,
          depthMeters: amp(56),
          jitter: 0.3,
          sillBearingRadians: theta - Math.PI / 2,
          sillDropMeters: amp(10)
        },
        { kind: "hill", center: rp(125, 30), heightMeters: amp(40), radiusMeters: 80 * s, jitter: 0.35 },
        {
          kind: "trough",
          from: outlet[0],
          to: outlet[2],
          points: outlet,
          depthMeters: amp(11),
          widthMeters: 68 * s,
          monotonicDownstream: true
        }
      );
      erosion = { hydroIterations: 2, hydroStrength: 0.35, thermalIterations: 1, talusSlope: 0.95, useMfdFlow: true };
      break;
    }

    case "escarpment-cliff": {
      const dip = rotatePoint([1, 0], theta);
      baseField = grid => {
        const half = (grid.columns - 1) * grid.spacingMeters * 0.5 || 1;
        for (let r = 0; r < grid.rows; r++) {
          const y = grid.origin[1] + r * grid.spacingMeters;
          for (let c = 0; c < grid.columns; c++) {
            const x = grid.origin[0] + c * grid.spacingMeters;
            const along = (x * dip[0] + y * dip[1]) / half;
            const cross = ((-x * dip[1] + y * dip[0]) / half) * 10;
            const ridge =
              along < 0.08
                ? 28 + (along + 1) * 52 * scaleRatio
                : 22 + Math.max(0, 1 - (along - 0.08) * 5.2) * (62 * scaleRatio);
            grid.elevations[r * grid.columns + c] = ridge - cross;
          }
        }
      };
      ops.push(
        {
          kind: "noise",
          amplitudeMeters: amp(10),
          wavelengthMeters: 210 * s,
          octaves: 4,
          ridged: true,
          ridgePower: 1.4
        },
        { kind: "terrace", stepMeters: amp(18), flatness: 0.65, minMeters: 26 },
        {
          kind: "trough",
          from: rp(260, 560),
          to: rp(240, -560),
          points: rl([
            [260, 560],
            [290, 100],
            [235, -240],
            [250, -560]
          ]),
          depthMeters: amp(12),
          widthMeters: 80 * s,
          monotonicDownstream: true
        }
      );
      break;
    }

    case "isolated-crag": {
      // The crag stands off the middle of a tilted country with low ridges and lesser rocks of its own: alone in the
      // middle of a plain it reads as a cone on a table (docs/plan/ce-meshless-natural-fort-terrain.md §4.2).
      const flow = rotatePoint([-0.3, -1], theta),
        crag: Point = [95, 60];
      baseField = grid => setPlanarSlope(grid, 30 * scaleRatio, flow, amp(34), amp(10));
      ops.push(
        { kind: "noise", amplitudeMeters: amp(13), wavelengthMeters: 260 * s, octaves: 5 },
        {
          kind: "range",
          from: rp(-560, 330),
          to: rp(-60, 470),
          heightMeters: amp(40),
          widthMeters: 135 * s,
          meander: 0.2
        },
        {
          kind: "range",
          from: rp(560, -120),
          to: rp(230, -520),
          heightMeters: amp(44),
          widthMeters: 125 * s,
          meander: 0.2
        },
        { kind: "hill", center: rp(-330, -200), heightMeters: amp(36), radiusMeters: 105 * s, jitter: 0.4 },
        {
          kind: "trough",
          from: rp(-540, 90),
          to: rp(120, -540),
          depthMeters: amp(20),
          widthMeters: 90 * s,
          meander: 0.2
        },
        { kind: "hill", center: rp(...crag), heightMeters: amp(66), radiusMeters: 118 * s, jitter: 0.4 },
        {
          kind: "range",
          from: rp(...crag),
          to: rp(crag[0] + 330, crag[1] + 130),
          heightMeters: amp(40),
          widthMeters: 85 * s,
          meander: 0.12
        },
        { kind: "terrace", stepMeters: amp(22), flatness: 0.45, minMeters: 40 * scaleRatio },
        { kind: "ridgeSharpen", exponent: 1.2, valleyFlatten: 0.2 }
      );
      break;
    }

    case "mountain-range": {
      const flow = rotatePoint([0, -1], theta);
      baseField = grid => setPlanarSlope(grid, 65 * scaleRatio, flow, amp(42), amp(22));
      ops.push(
        {
          kind: "noise",
          amplitudeMeters: amp(34),
          wavelengthMeters: 270 * s,
          octaves: 5,
          ridged: true,
          ridgePower: 2.1
        },
        {
          kind: "range",
          from: rp(-500, 160),
          to: rp(500, 220),
          heightMeters: amp(92),
          widthMeters: 220 * s,
          meander: 0.25,
          prominences: true
        },
        {
          kind: "range",
          from: rp(-140, 220),
          to: rp(-320, -280),
          heightMeters: amp(54),
          widthMeters: 160 * s,
          meander: 0.2
        },
        {
          kind: "range",
          from: rp(170, 210),
          to: rp(310, -290),
          heightMeters: amp(56),
          widthMeters: 160 * s,
          meander: 0.2
        },
        {
          kind: "trough",
          from: rp(20, 480),
          to: rp(-20, -560),
          points: rl([
            [20, 480],
            [-40, 100],
            [35, -220],
            [-15, -560]
          ]),
          depthMeters: amp(38),
          widthMeters: 85 * s,
          monotonicDownstream: true
        },
        { kind: "ridgeSharpen", exponent: 1.35, valleyFlatten: 0.25 }
      );
      break;
    }

    case "coastal-pass": {
      const sw = seaUnitVector(seaSide);
      const axis: "x" | "y" = sw[0] !== 0 ? "x" : "y";
      const sign = sw[0] + sw[1];
      const coastEdge = 150 * s * sign;
      const passCenter = 85 * s * sign;
      const mountainRidgeCenter = -155 * s * sign;
      passBand = { axis, centerCoord: passCenter, halfWidthMeters: 34 * s };

      baseField = grid => {
        for (let r = 0; r < grid.rows; r++) {
          const y = grid.origin[1] + r * grid.spacingMeters;
          for (let c = 0; c < grid.columns; c++) {
            const x = grid.origin[0] + c * grid.spacingMeters;
            const alongSea = axis === "x" ? x * sign : y * sign;
            const inward = coastEdge * sign - alongSea;
            let h = 10;
            if (inward > 155 * s) {
              const t = Math.min(1, (inward - 155 * s) / (260 * s));
              h = 12 + t * t * amp(145);
            } else if (inward > 0) {
              h = 6 + (inward / (155 * s)) * 5;
            }
            grid.elevations[r * grid.columns + c] = h;
          }
        }
      };

      const ridgeFrom: Point = axis === "x" ? [mountainRidgeCenter, -540 * s] : [-540 * s, mountainRidgeCenter];
      const ridgeTo: Point = axis === "x" ? [mountainRidgeCenter, 540 * s] : [540 * s, mountainRidgeCenter];
      const seaOrigin: Point = axis === "x" ? [coastEdge, 0] : [0, coastEdge];

      ops.push(
        {
          kind: "range",
          from: ridgeFrom,
          to: ridgeTo,
          heightMeters: amp(82),
          widthMeters: 210 * s,
          meander: 0.14,
          prominences: true
        },
        {
          kind: "noise",
          amplitudeMeters: amp(16),
          wavelengthMeters: 180 * s,
          octaves: 4,
          ridged: true,
          ridgePower: 1.7
        },
        {
          kind: "seaSlope",
          origin: seaOrigin,
          seaward: sw,
          waterLevelMeters: 0,
          seaDepthMeters: 22,
          seaRunMeters: 260 * s,
          shoreRunMeters: 24 * s,
          wobbleMeters: 20 * s,
          preserveLand: true
        }
      );

      buildErosionMask = grid => {
        const mask = new Float32Array(grid.elevations.length).fill(1);
        for (let r = 0; r < grid.rows; r++) {
          const y = grid.origin[1] + r * grid.spacingMeters;
          for (let c = 0; c < grid.columns; c++) {
            const x = grid.origin[0] + c * grid.spacingMeters;
            const coord = axis === "x" ? x : y;
            if (Math.abs(coord - passCenter) <= 44 * s) mask[r * grid.columns + c] = 0;
          }
        }
        return mask;
      };

      postOps = grid => {
        const smooth = (t: number) => {
          const c = Math.max(0, Math.min(1, t));
          return c * c * (3 - 2 * c);
        };
        const innerHalf = 22 * s;
        const outerHalf = 38 * s;
        for (let r = 0; r < grid.rows; r++) {
          const y = grid.origin[1] + r * grid.spacingMeters;
          for (let c = 0; c < grid.columns; c++) {
            const x = grid.origin[0] + c * grid.spacingMeters;
            const coord = axis === "x" ? x : y;
            const i = r * grid.columns + c;
            const h = grid.elevations[i];
            const distFromPass = Math.abs(coord - passCenter);
            if (distFromPass <= outerHalf) {
              const clampedPass = Math.max(4.5, Math.min(13.5, h));
              const blend =
                distFromPass <= innerHalf ? 1 : 1 - smooth((distFromPass - innerHalf) / (outerHalf - innerHalf));
              grid.elevations[i] = h + (clampedPass - h) * blend;
            }
            const seaDist = coord * sign - coastEdge * sign;
            if (seaDist > 5 * s) {
              const seaTarget = Math.min(-1.5, grid.elevations[i]);
              const seaBlend = smooth((seaDist - 5 * s) / (20 * s));
              grid.elevations[i] = grid.elevations[i] + (seaTarget - grid.elevations[i]) * seaBlend;
            }
          }
        }
      };
      break;
    }

    case "mountain-pass": {
      const flow = rotatePoint([0, -1], theta);
      baseField = grid => setPlanarSlope(grid, 42 * scaleRatio, flow, amp(18), 0);
      ops.push(
        {
          kind: "noise",
          amplitudeMeters: amp(26),
          wavelengthMeters: 230 * s,
          octaves: 4,
          ridged: true,
          ridgePower: 1.9
        },
        {
          kind: "range",
          from: rp(-520, 120),
          to: rp(-105, 10),
          heightMeters: amp(118),
          widthMeters: 215 * s,
          meander: 0.14,
          prominences: true
        },
        {
          kind: "range",
          from: rp(520, 120),
          to: rp(105, 10),
          heightMeters: amp(118),
          widthMeters: 215 * s,
          meander: 0.14,
          prominences: true
        },
        {
          kind: "saddle",
          center: rp(0, 0),
          axisRadians: theta + Math.PI / 2,
          lengthMeters: 420 * s,
          widthMeters: 115 * s,
          depthMeters: amp(62),
          targetElevationMeters: 42 * scaleRatio
        },
        { kind: "ridgeSharpen", exponent: 1.3, valleyFlatten: 0.25 }
      );
      break;
    }

    case "coastal-headland": {
      const sw = seaUnitVector(seaSide);
      const axis: "x" | "y" = sw[0] !== 0 ? "x" : "y";
      const sign = sw[0] + sw[1];
      const coastOrigin: Point = axis === "x" ? [150 * s * sign, 0] : [0, 150 * s * sign];
      const headlandCenter: Point = axis === "x" ? [85 * s * sign, 0] : [0, 85 * s * sign];
      const neckCenter: Point = axis === "x" ? [-195 * s * sign, 0] : [0, -195 * s * sign];

      baseField = grid => {
        for (let r = 0; r < grid.rows; r++) {
          const y = grid.origin[1] + r * grid.spacingMeters;
          for (let c = 0; c < grid.columns; c++) {
            const x = grid.origin[0] + c * grid.spacingMeters;
            const dPerp = Math.abs(axis === "x" ? y : x);
            const along = (axis === "x" ? x : y) * sign;
            const peninsulaBoost = along > -120 * s ? Math.max(0, 1 - dPerp / (220 * s)) * 34 : 18;
            grid.elevations[r * grid.columns + c] = 18 * scaleRatio + peninsulaBoost;
          }
        }
      };
      ops.push(
        { kind: "hill", center: headlandCenter, heightMeters: amp(54), radiusMeters: 160 * s, jitter: 0.22 },
        { kind: "hill", center: neckCenter, heightMeters: amp(24), radiusMeters: 170 * s, jitter: 0.25 },
        { kind: "noise", amplitudeMeters: amp(9), wavelengthMeters: 190 * s, octaves: 4 },
        {
          kind: "seaSlope",
          origin: coastOrigin,
          seaward: sw,
          waterLevelMeters: 0,
          seaDepthMeters: 24,
          seaRunMeters: 240 * s,
          shoreRunMeters: 18 * s,
          wobbleMeters: 65 * s,
          preserveLand: true
        }
      );
      break;
    }
  }

  if (waterPreset === "coast" && archetype !== "coastal-pass" && archetype !== "coastal-headland") {
    const sw = seaUnitVector(seaSide);
    const axis: "x" | "y" = sw[0] !== 0 ? "x" : "y";
    const sign = sw[0] + sw[1];
    ops.push({
      kind: "seaSlope",
      origin: axis === "x" ? [240 * s * sign, 0] : [0, 240 * s * sign],
      seaward: sw,
      waterLevelMeters: 0,
      seaDepthMeters: 22,
      seaRunMeters: 240 * s,
      shoreRunMeters: 20 * s,
      wobbleMeters: 30 * s,
      preserveLand: false
    });
  } else if (waterPreset === "lake" && archetype !== "lakeside") {
    ops.push({
      kind: "basin",
      center: rp(40, -140),
      radiusXMeters: 170 * s,
      radiusYMeters: 135 * s,
      depthMeters: amp(48),
      jitter: 0.2,
      sillBearingRadians: theta - Math.PI / 2,
      sillDropMeters: 10
    });
  } else if (
    (waterPreset === "river" || waterPreset === "two-rivers") &&
    (archetype === "isolated-crag" || archetype === "mountain-pass")
  ) {
    ops.push({
      kind: "trough",
      from: rp(-540, -290),
      to: rp(540, -260),
      points: rl([
        [-540, -290],
        [-140, -220],
        [160, -280],
        [540, -260]
      ]),
      depthMeters: amp(22),
      widthMeters: 78 * s,
      monotonicDownstream: true
    });
    if (waterPreset === "two-rivers") {
      ops.push({
        kind: "trough",
        from: rp(-420, 480),
        to: rp(-100, -220),
        points: rl([
          [-420, 480],
          [-250, 120],
          [-100, -220]
        ]),
        depthMeters: amp(18),
        widthMeters: 64 * s,
        monotonicDownstream: true
      });
    }
  }

  if (erosion) {
    if (erosionStrength <= 0) {
      erosion = undefined;
    } else {
      erosion = {
        ...erosion,
        hydroStrength: (erosion.hydroStrength ?? 0.5) * erosionStrength
      };
    }
  }

  const hasSea = waterPreset === "coast" || archetype === "coastal-pass" || archetype === "coastal-headland";
  const hasLake = waterPreset === "lake" || archetype === "lakeside";

  const basePostOps = postOps;
  postOps = grid => {
    basePostOps?.(grid);
    if (!hasSea) shiftGridMin(grid, 6);
  };

  const standingWater: StandingWaterExtractionOptions | undefined =
    waterPreset === "none"
      ? undefined
      : {
          waterLevelMeters: hasSea ? 0 : -100,
          ...(hasLake ? { minDepressionDepthMeters: 2 } : {}),
          minLakeAreaMeters2: 1200 * s * s,
          minIslandAreaMeters2: 280 * s * s
        };

  let riverOptions: RiverExtractionOptions | undefined;
  const widthScale = settings?.riverWidthScale;
  if (waterPreset !== "none" && riverCount > 0) {
    if (hasLake) {
      riverOptions = {
        mode: "lake-connected",
        minLengthMeters: 140 * s,
        riverCount,
        ...(widthScale !== undefined ? { widthScale } : {})
      };
    } else if (guideLines && guideLines.length > 0 && riverCount === 1) {
      riverOptions = {
        mode: "guided",
        guideLines,
        guideSearchHalfWidthMeters: 60 * s,
        minLengthMeters: 160 * s,
        ...(widthScale !== undefined ? { widthScale } : {})
      };
    } else {
      riverOptions = {
        mode: "drainage",
        riverCount: Math.min(2, riverCount),
        minLengthMeters: 180 * s,
        ...(widthScale !== undefined ? { widthScale } : {})
      };
    }
  }

  return {
    archetype,
    reliefClass,
    waterPreset,
    seaSide,
    riverCount,
    baseField,
    ops,
    erosion,
    buildErosionMask,
    postOps,
    standingWater,
    riverOptions,
    omegaCoreCenter,
    passBand
  };
}
