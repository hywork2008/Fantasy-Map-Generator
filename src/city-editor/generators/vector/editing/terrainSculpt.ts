import { pointInPolygon } from "@/city-editor/generators/geom";
import { classifyReliefRange } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { naturalReliefHeight } from "@/city-editor/generators/vector/relief";
import {
  applyHeightmapErosion,
  createHeightmapGrid,
  fbm2d,
  gridToLatticePart,
  type HeightmapGrid,
  TERRAIN_STANDARD_GRID_SIZE
} from "@/city-editor/generators/vector/terrain/heightmapEngine";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorReliefRockMassPart } from "@/city-editor/types/vector/relief";
import { commitVectorBeside } from "./objects";

export const MIN_SCULPT_ELEVATION_METERS = -80;
export const MAX_SCULPT_ELEVATION_METERS = 450;
export const MIN_BRUSH_RADIUS_METERS = 15;
export const MAX_BRUSH_RADIUS_METERS = 250;
export const MIN_BRUSH_STRENGTH = 0.1;
export const MAX_BRUSH_STRENGTH = 1.0;
export const MAX_BRUSH_DELTA_METERS = 12;
export const MAX_SCULPT_SLOPE = 3.5;

export const TERRAIN_BRUSH_KINDS = ["raise", "lower", "smooth", "flatten", "steep", "erode", "ramp"] as const;

export type TerrainBrushKind = (typeof TERRAIN_BRUSH_KINDS)[number];
export type TerrainBrushFalloff = "smooth" | "sharp" | "plateau";
export type TerrainFlattenMode = "both" | "raise-only" | "lower-only";

export interface TerrainBrushSettings {
  kind: TerrainBrushKind;
  radiusMeters: number;
  strength: number;
  falloff: TerrainBrushFalloff;
  flattenTargetMode: "auto" | "fixed";
  flattenTargetMeters: number;
  flattenMode: TerrainFlattenMode;
  preserveWater: boolean;
}

export const DEFAULT_TERRAIN_BRUSH_SETTINGS: TerrainBrushSettings = {
  kind: "raise",
  radiusMeters: 60,
  strength: 0.45,
  falloff: "smooth",
  flattenTargetMode: "auto",
  flattenTargetMeters: 20,
  flattenMode: "both",
  preserveWater: false
};

export interface DirtyGridBounds {
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SculptableLatticeState {
  grid: HeightmapGrid;
  hasRockMass: boolean;
  resampled: boolean;
  waterMask: Uint8Array;
}

export interface SculptStrokeContext {
  flattenTargetMeters?: number;
  invert?: boolean;
  waterMask?: Uint8Array;
  seed?: number;
  baseElevations?: Float32Array;
}

export interface SculptCursorSample {
  elevationMeters: number;
  slope: number;
  slopeDegrees: number;
  inWater: boolean;
}

const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));
const smoothstep = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

function cubicCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

/** Clamps and fills partial brush settings to safe ranges. */
export function normalizeBrushSettings(settings: Partial<TerrainBrushSettings>): TerrainBrushSettings {
  const kind = TERRAIN_BRUSH_KINDS.includes(settings.kind as TerrainBrushKind)
    ? (settings.kind as TerrainBrushKind)
    : DEFAULT_TERRAIN_BRUSH_SETTINGS.kind;
  const falloff: TerrainBrushFalloff =
    settings.falloff === "sharp" || settings.falloff === "plateau" || settings.falloff === "smooth"
      ? settings.falloff
      : DEFAULT_TERRAIN_BRUSH_SETTINGS.falloff;
  const flattenTargetMode =
    settings.flattenTargetMode === "fixed" || settings.flattenTargetMode === "auto"
      ? settings.flattenTargetMode
      : DEFAULT_TERRAIN_BRUSH_SETTINGS.flattenTargetMode;
  const flattenMode: TerrainFlattenMode =
    settings.flattenMode === "raise-only" || settings.flattenMode === "lower-only" || settings.flattenMode === "both"
      ? settings.flattenMode
      : DEFAULT_TERRAIN_BRUSH_SETTINGS.flattenMode;
  const radiusRaw = Number.isFinite(settings.radiusMeters)
    ? (settings.radiusMeters as number)
    : DEFAULT_TERRAIN_BRUSH_SETTINGS.radiusMeters;
  const strengthRaw = Number.isFinite(settings.strength)
    ? (settings.strength as number)
    : DEFAULT_TERRAIN_BRUSH_SETTINGS.strength;
  const targetRaw = Number.isFinite(settings.flattenTargetMeters)
    ? (settings.flattenTargetMeters as number)
    : DEFAULT_TERRAIN_BRUSH_SETTINGS.flattenTargetMeters;

  return {
    kind,
    radiusMeters: clamp(radiusRaw, MIN_BRUSH_RADIUS_METERS, MAX_BRUSH_RADIUS_METERS),
    strength: clamp(strengthRaw, MIN_BRUSH_STRENGTH, MAX_BRUSH_STRENGTH),
    falloff,
    flattenTargetMode,
    flattenTargetMeters: clamp(targetRaw, MIN_SCULPT_ELEVATION_METERS, MAX_SCULPT_ELEVATION_METERS),
    flattenMode,
    preserveWater: Boolean(settings.preserveWater)
  };
}

/** Evaluates brush falloff weight in [0, 1] for normalized radial distance `t` in [0, 1]. */
export function falloffWeight(t: number, falloff: TerrainBrushFalloff): number {
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  if (falloff === "sharp") return (1 - t) * (1 - t);
  if (falloff === "plateau") return t <= 0.6 ? 1 : 1 - smoothstep((t - 0.6) / 0.4);
  return 1 - smoothstep(t);
}

/** Samples a `HeightmapGrid` with clamped Catmull-Rom interpolation matching `relief.ts`. */
export function sampleHeightmapGrid(grid: HeightmapGrid, point: Point): number {
  const cols = grid.columns;
  const rows = grid.rows;
  const elev = grid.elevations;
  const x = (point[0] - grid.origin[0]) / grid.spacingMeters;
  const y = (point[1] - grid.origin[1]) / grid.spacingMeters;
  const cx = clamp(x, 0, cols - 1);
  const cy = clamp(y, 0, rows - 1);
  const x0 = Math.min(cols - 2, Math.floor(cx));
  const y0 = Math.min(rows - 2, Math.floor(cy));
  const tx = cx - x0;
  const ty = cy - y0;

  const maxC = cols - 1;
  const maxR = rows - 1;
  const c0 = Math.max(0, x0 - 1);
  const c1 = x0;
  const c2 = Math.min(x0 + 1, maxC);
  const c3 = Math.min(x0 + 2, maxC);
  const r0 = Math.max(0, y0 - 1);
  const r1 = y0;
  const r2 = Math.min(y0 + 1, maxR);
  const r3 = Math.min(y0 + 2, maxR);

  const o0 = r0 * cols;
  const o1 = r1 * cols;
  const o2 = r2 * cols;
  const o3 = r3 * cols;

  const row0 = cubicCatmullRom(elev[o0 + c0], elev[o0 + c1], elev[o0 + c2], elev[o0 + c3], tx);
  const n00 = elev[o1 + c1];
  const n10 = elev[o1 + c2];
  const row1 = cubicCatmullRom(elev[o1 + c0], n00, n10, elev[o1 + c3], tx);
  const n01 = elev[o2 + c1];
  const n11 = elev[o2 + c2];
  const row2 = cubicCatmullRom(elev[o2 + c0], n01, n11, elev[o2 + c3], tx);
  const row3 = cubicCatmullRom(elev[o3 + c0], elev[o3 + c1], elev[o3 + c2], elev[o3 + c3], tx);

  const lo = Math.min(n00, n10, n01, n11);
  const hi = Math.max(n00, n10, n01, n11);
  return clamp(cubicCatmullRom(row0, row1, row2, row3, ty), lo, hi);
}

/** Samples continuous elevation, gradient slope, and standing-water status at `point`. */
export function sampleSculptCursorInfo(grid: HeightmapGrid, point: Point, waterMask?: Uint8Array): SculptCursorSample {
  const elevationMeters = sampleHeightmapGrid(grid, point);
  const step = Math.max(1, grid.spacingMeters * 0.5);
  const gx =
    (sampleHeightmapGrid(grid, [point[0] + step, point[1]]) - sampleHeightmapGrid(grid, [point[0] - step, point[1]])) /
    (2 * step);
  const gy =
    (sampleHeightmapGrid(grid, [point[0], point[1] + step]) - sampleHeightmapGrid(grid, [point[0], point[1] - step])) /
    (2 * step);
  const slope = Math.hypot(gx, gy);
  const slopeDegrees = (Math.atan(slope) * 180) / Math.PI;
  const col = clamp(Math.round((point[0] - grid.origin[0]) / grid.spacingMeters), 0, grid.columns - 1);
  const row = clamp(Math.round((point[1] - grid.origin[1]) / grid.spacingMeters), 0, grid.rows - 1);
  const inWater = Boolean(waterMask?.[row * grid.columns + col]);
  return { elevationMeters, slope, slopeDegrees, inWater };
}

/** Builds a binary cell mask for standing waterbodies (`!w.riverPathId`) on `grid`. */
export function buildStandingWaterMask(doc: Readonly<VectorCityDocument>, grid: HeightmapGrid): Uint8Array {
  const mask = new Uint8Array(grid.columns * grid.rows);
  const standing = (doc.site?.water ?? []).filter(w => !w.riverPathId);
  if (!standing.length) return mask;

  const { origin, spacingMeters, columns, rows } = grid;
  for (const body of standing) {
    for (const poly of body.polygons) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [x, y] of poly.outer) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      const c0 = clamp(Math.floor((minX - origin[0]) / spacingMeters), 0, columns - 1);
      const c1 = clamp(Math.ceil((maxX - origin[0]) / spacingMeters), 0, columns - 1);
      const r0 = clamp(Math.floor((minY - origin[1]) / spacingMeters), 0, rows - 1);
      const r1 = clamp(Math.ceil((maxY - origin[1]) / spacingMeters), 0, rows - 1);
      for (let r = r0; r <= r1; r++) {
        const wy = origin[1] + r * spacingMeters;
        for (let c = c0; c <= c1; c++) {
          const idx = r * columns + c;
          if (mask[idx]) continue;
          const pt: Point = [origin[0] + c * spacingMeters, wy];
          if (!pointInPolygon(pt, poly.outer)) continue;
          if (poly.holes.some(hole => pointInPolygon(pt, hole))) continue;
          mask[idx] = 1;
        }
      }
    }
  }
  return mask;
}

/**
 * Extracts or normalizes a sculptable 129x129 `HeightmapGrid` from any meshless document.
 * Rock masses are preserved by default unless `includeRockMass: true` is passed.
 */
export function extractSculptableGrid(
  doc: Readonly<VectorCityDocument>,
  options?: { includeRockMass?: boolean }
): SculptableLatticeState {
  const relief = doc.environment?.relief;
  const extent = Math.max(100, doc.frame.extentMeters);

  const center: Point = doc.site?.center ? [doc.site.center[0], doc.site.center[1]] : [0, 0];

  if (!relief || relief.parts.length === 0) {
    const grid = createHeightmapGrid(center, extent, TERRAIN_STANDARD_GRID_SIZE);
    return {
      grid,
      hasRockMass: false,
      resampled: false,
      waterMask: buildStandingWaterMask(doc, grid)
    };
  }

  const singlePart = relief.parts.length === 1 ? relief.parts[0] : undefined;
  if (
    singlePart?.kind === "lattice" &&
    singlePart.columns === TERRAIN_STANDARD_GRID_SIZE &&
    singlePart.rows === TERRAIN_STANDARD_GRID_SIZE
  ) {
    const grid: HeightmapGrid = {
      origin: [singlePart.origin[0], singlePart.origin[1]],
      spacingMeters: singlePart.spacingMeters,
      columns: singlePart.columns,
      rows: singlePart.rows,
      elevations: Float32Array.from(singlePart.elevationsMeters)
    };
    return {
      grid,
      hasRockMass: false,
      resampled: false,
      waterMask: buildStandingWaterMask(doc, grid)
    };
  }

  const hasRockMass = relief.parts.some(p => p.kind === "rock-mass");
  const partsToSample = options?.includeRockMass ? relief.parts : relief.parts.filter(p => p.kind !== "rock-mass");
  const grid = createHeightmapGrid(center, extent, TERRAIN_STANDARD_GRID_SIZE);

  if (partsToSample.length > 0) {
    for (let r = 0; r < grid.rows; r++) {
      const wy = grid.origin[1] + r * grid.spacingMeters;
      const rowOffset = r * grid.columns;
      for (let c = 0; c < grid.columns; c++) {
        const wx = grid.origin[0] + c * grid.spacingMeters;
        grid.elevations[rowOffset + c] = naturalReliefHeight(partsToSample, [wx, wy]);
      }
    }
  }

  return {
    grid,
    hasRockMass,
    resampled: true,
    waterMask: buildStandingWaterMask(doc, grid)
  };
}

function makeDirtyBounds(
  grid: HeightmapGrid,
  minCol: number,
  maxCol: number,
  minRow: number,
  maxRow: number
): DirtyGridBounds {
  return {
    minCol,
    maxCol,
    minRow,
    maxRow,
    minX: grid.origin[0] + minCol * grid.spacingMeters,
    maxX: grid.origin[0] + maxCol * grid.spacingMeters,
    minY: grid.origin[1] + minRow * grid.spacingMeters,
    maxY: grid.origin[1] + maxRow * grid.spacingMeters
  };
}

/** Merges two optional dirty grid bounds into one enclosing bounding box. */
export function mergeDirtyBounds(a: DirtyGridBounds | null, b: DirtyGridBounds | null): DirtyGridBounds | null {
  if (!a) return b;
  if (!b) return a;
  return {
    minCol: Math.min(a.minCol, b.minCol),
    maxCol: Math.max(a.maxCol, b.maxCol),
    minRow: Math.min(a.minRow, b.minRow),
    maxRow: Math.max(a.maxRow, b.maxRow),
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minY: Math.min(a.minY, b.minY),
    maxY: Math.max(a.maxY, b.maxY)
  };
}

function cellIndexRange(
  grid: HeightmapGrid,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  padCells = 0
): { minCol: number; maxCol: number; minRow: number; maxRow: number } {
  return {
    minCol: clamp(Math.floor((minX - grid.origin[0]) / grid.spacingMeters) - padCells, 0, grid.columns - 1),
    maxCol: clamp(Math.ceil((maxX - grid.origin[0]) / grid.spacingMeters) + padCells, 0, grid.columns - 1),
    minRow: clamp(Math.floor((minY - grid.origin[1]) / grid.spacingMeters) - padCells, 0, grid.rows - 1),
    maxRow: clamp(Math.ceil((maxY - grid.origin[1]) / grid.spacingMeters) + padCells, 0, grid.rows - 1)
  };
}

function applyLocalErosionPatch(
  grid: HeightmapGrid,
  center: Point,
  settings: TerrainBrushSettings,
  context: SculptStrokeContext | undefined,
  stepFactor: number
): DirtyGridBounds | null {
  const { radiusMeters, strength, falloff, preserveWater } = settings;
  const waterMask = preserveWater ? context?.waterMask : undefined;
  const range = cellIndexRange(
    grid,
    center[0] - radiusMeters,
    center[0] + radiusMeters,
    center[1] - radiusMeters,
    center[1] + radiusMeters,
    2
  );
  const patchCols = range.maxCol - range.minCol + 1;
  const patchRows = range.maxRow - range.minRow + 1;
  if (patchCols < 2 || patchRows < 2) return null;

  const patch = new Float32Array(patchCols * patchRows);
  for (let pr = 0; pr < patchRows; pr++) {
    const gr = range.minRow + pr;
    for (let pc = 0; pc < patchCols; pc++) {
      patch[pr * patchCols + pc] = grid.elevations[gr * grid.columns + (range.minCol + pc)];
    }
  }

  // Two thermal talus iterations limited to the local subgrid.
  const talusDiff = 0.95 * grid.spacingMeters;
  const dr8 = [-1, 0, 1, -1, 1, -1, 0, 1];
  const dc8 = [-1, -1, -1, 0, 0, 1, 1, 1];
  const distScale = [Math.SQRT2, 1, Math.SQRT2, 1, 1, Math.SQRT2, 1, Math.SQRT2];
  const next = new Float32Array(patch);

  for (let iter = 0; iter < 2; iter++) {
    next.set(patch);
    for (let pr = 1; pr < patchRows - 1; pr++) {
      for (let pc = 1; pc < patchCols - 1; pc++) {
        const pIdx = pr * patchCols + pc;
        const h = patch[pIdx];
        let maxExcess = 0;
        let totalExcess = 0;
        const excesses = [0, 0, 0, 0, 0, 0, 0, 0];
        for (let k = 0; k < 8; k++) {
          const nIdx = (pr + dr8[k]) * patchCols + (pc + dc8[k]);
          const diff = h - patch[nIdx];
          const excess = diff - talusDiff * distScale[k];
          if (excess > 0) {
            excesses[k] = excess;
            totalExcess += excess;
            if (excess > maxExcess) maxExcess = excess;
          }
        }
        if (totalExcess > 0) {
          const move = Math.min(maxExcess * 0.45, totalExcess * 0.35) * strength;
          next[pIdx] -= move;
          for (let k = 0; k < 8; k++) {
            if (excesses[k] > 0) {
              const nIdx = (pr + dr8[k]) * patchCols + (pc + dc8[k]);
              next[nIdx] += move * (excesses[k] / totalExcess);
            }
          }
        }
      }
    }
    patch.set(next);
  }

  const blendScale = clamp(strength * stepFactor, 0.15, 1.0);
  const wavelength = Math.max(24, radiusMeters * 0.65);
  const noiseSeed = context?.seed ?? 1337;
  let dirtyMinCol = grid.columns;
  let dirtyMaxCol = -1;
  let dirtyMinRow = grid.rows;
  let dirtyMaxRow = -1;

  for (let pr = 0; pr < patchRows; pr++) {
    const gr = range.minRow + pr;
    const wy = grid.origin[1] + gr * grid.spacingMeters;
    for (let pc = 0; pc < patchCols; pc++) {
      const gc = range.minCol + pc;
      const gIdx = gr * grid.columns + gc;
      if (waterMask?.[gIdx]) continue;
      const wx = grid.origin[0] + gc * grid.spacingMeters;
      const d = Math.hypot(wx - center[0], wy - center[1]);
      if (d >= radiusMeters) continue;
      const w = falloffWeight(d / radiusMeters, falloff);
      if (w <= 0) continue;

      const rocky = fbm2d(wx, wy, wavelength, noiseSeed) * 1.2 * strength;
      const eroded = patch[pr * patchCols + pc] + rocky * 0.5;
      const current = grid.elevations[gIdx];
      const updated = clamp(
        current + (eroded - current) * w * blendScale,
        MIN_SCULPT_ELEVATION_METERS,
        MAX_SCULPT_ELEVATION_METERS
      );
      if (Math.abs(updated - current) > 1e-6) {
        grid.elevations[gIdx] = updated;
        if (gc < dirtyMinCol) dirtyMinCol = gc;
        if (gc > dirtyMaxCol) dirtyMaxCol = gc;
        if (gr < dirtyMinRow) dirtyMinRow = gr;
        if (gr > dirtyMaxRow) dirtyMaxRow = gr;
      }
    }
  }

  return dirtyMaxCol >= dirtyMinCol ? makeDirtyBounds(grid, dirtyMinCol, dirtyMaxCol, dirtyMinRow, dirtyMaxRow) : null;
}

/** Applies a single brush dab centered at `center` directly onto `grid`. */
export function applyBrushDab(
  grid: HeightmapGrid,
  center: Point,
  rawSettings: TerrainBrushSettings,
  context?: SculptStrokeContext,
  stepFactor = 1
): DirtyGridBounds | null {
  const settings = normalizeBrushSettings(rawSettings);
  if (settings.kind === "ramp") return null;
  if (settings.kind === "erode") return applyLocalErosionPatch(grid, center, settings, context, stepFactor);

  const { kind, radiusMeters, strength, falloff, flattenTargetMode, flattenTargetMeters, flattenMode, preserveWater } =
    settings;
  const waterMask = preserveWater ? context?.waterMask : undefined;
  const pad = kind === "smooth" || kind === "steep" ? 1 : 0;
  const range = cellIndexRange(
    grid,
    center[0] - radiusMeters,
    center[0] + radiusMeters,
    center[1] - radiusMeters,
    center[1] + radiusMeters,
    pad
  );

  let dirtyMinCol = grid.columns;
  let dirtyMaxCol = -1;
  let dirtyMinRow = grid.rows;
  let dirtyMaxRow = -1;

  if (kind === "raise" || kind === "lower") {
    const baseSign = kind === "raise" ? 1 : -1;
    const sign = context?.invert ? -baseSign : baseSign;
    const amp = sign * MAX_BRUSH_DELTA_METERS * strength * stepFactor;
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const wy = grid.origin[1] + r * grid.spacingMeters;
      const rowOffset = r * grid.columns;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const idx = rowOffset + c;
        if (waterMask?.[idx]) continue;
        const wx = grid.origin[0] + c * grid.spacingMeters;
        const d = Math.hypot(wx - center[0], wy - center[1]);
        if (d >= radiusMeters) continue;
        const w = falloffWeight(d / radiusMeters, falloff);
        if (w <= 0) continue;
        const current = grid.elevations[idx];
        const updated = clamp(current + amp * w, MIN_SCULPT_ELEVATION_METERS, MAX_SCULPT_ELEVATION_METERS);
        if (Math.abs(updated - current) > 1e-6) {
          grid.elevations[idx] = updated;
          if (c < dirtyMinCol) dirtyMinCol = c;
          if (c > dirtyMaxCol) dirtyMaxCol = c;
          if (r < dirtyMinRow) dirtyMinRow = r;
          if (r > dirtyMaxRow) dirtyMaxRow = r;
        }
      }
    }
    return dirtyMaxCol >= dirtyMinCol
      ? makeDirtyBounds(grid, dirtyMinCol, dirtyMaxCol, dirtyMinRow, dirtyMaxRow)
      : null;
  }

  if (kind === "flatten") {
    const target =
      flattenTargetMode === "fixed"
        ? flattenTargetMeters
        : (context?.flattenTargetMeters ?? sampleHeightmapGrid(grid, center));
    const maxAlpha = clamp(strength * 0.85 * stepFactor, 0, 0.95);
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const wy = grid.origin[1] + r * grid.spacingMeters;
      const rowOffset = r * grid.columns;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const idx = rowOffset + c;
        if (waterMask?.[idx]) continue;
        const wx = grid.origin[0] + c * grid.spacingMeters;
        const d = Math.hypot(wx - center[0], wy - center[1]);
        if (d >= radiusMeters) continue;
        const w = falloffWeight(d / radiusMeters, falloff);
        if (w <= 0) continue;
        const current = grid.elevations[idx];
        if (flattenMode === "raise-only" && current >= target) continue;
        if (flattenMode === "lower-only" && current <= target) continue;
        const alpha = maxAlpha * w;
        const updated = clamp(
          current + (target - current) * alpha,
          MIN_SCULPT_ELEVATION_METERS,
          MAX_SCULPT_ELEVATION_METERS
        );
        if (Math.abs(updated - current) > 1e-6) {
          grid.elevations[idx] = updated;
          if (c < dirtyMinCol) dirtyMinCol = c;
          if (c > dirtyMaxCol) dirtyMaxCol = c;
          if (r < dirtyMinRow) dirtyMinRow = r;
          if (r > dirtyMaxRow) dirtyMaxRow = r;
        }
      }
    }
    return dirtyMaxCol >= dirtyMinCol
      ? makeDirtyBounds(grid, dirtyMinCol, dirtyMaxCol, dirtyMinRow, dirtyMaxRow)
      : null;
  }

  const patchCols = range.maxCol - range.minCol + 1;
  const patchRows = range.maxRow - range.minRow + 1;
  const snapshot = new Float32Array(patchCols * patchRows);
  for (let pr = 0; pr < patchRows; pr++) {
    const gr = range.minRow + pr;
    for (let pc = 0; pc < patchCols; pc++) {
      snapshot[pr * patchCols + pc] = grid.elevations[gr * grid.columns + (range.minCol + pc)];
    }
  }
  const snapAt = (gc: number, gr: number) =>
    snapshot[clamp(gr - range.minRow, 0, patchRows - 1) * patchCols + clamp(gc - range.minCol, 0, patchCols - 1)];

  if (kind === "smooth") {
    const alphaScale = clamp(strength * 0.75 * stepFactor, 0, 0.85);
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const wy = grid.origin[1] + r * grid.spacingMeters;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const idx = r * grid.columns + c;
        if (waterMask?.[idx]) continue;
        const wx = grid.origin[0] + c * grid.spacingMeters;
        const d = Math.hypot(wx - center[0], wy - center[1]);
        if (d >= radiusMeters) continue;
        const w = falloffWeight(d / radiusMeters, falloff);
        if (w <= 0) continue;

        const avg =
          (snapAt(c, r) * 4 +
            (snapAt(c - 1, r) + snapAt(c + 1, r) + snapAt(c, r - 1) + snapAt(c, r + 1)) * 2 +
            (snapAt(c - 1, r - 1) + snapAt(c + 1, r - 1) + snapAt(c - 1, r + 1) + snapAt(c + 1, r + 1))) /
          16;
        const current = grid.elevations[idx];
        const updated = clamp(
          current + (avg - current) * alphaScale * w,
          MIN_SCULPT_ELEVATION_METERS,
          MAX_SCULPT_ELEVATION_METERS
        );
        if (Math.abs(updated - current) > 1e-6) {
          grid.elevations[idx] = updated;
          if (c < dirtyMinCol) dirtyMinCol = c;
          if (c > dirtyMaxCol) dirtyMaxCol = c;
          if (r < dirtyMinRow) dirtyMinRow = r;
          if (r > dirtyMaxRow) dirtyMaxRow = r;
        }
      }
    }
    return dirtyMaxCol >= dirtyMinCol
      ? makeDirtyBounds(grid, dirtyMinCol, dirtyMaxCol, dirtyMinRow, dirtyMaxRow)
      : null;
  }

  // kind === "steep": contrast stretch around weighted local mean with neighbor slope clamp.
  let sumWH = 0;
  let sumW = 0;
  for (let r = range.minRow; r <= range.maxRow; r++) {
    const wy = grid.origin[1] + r * grid.spacingMeters;
    for (let c = range.minCol; c <= range.maxCol; c++) {
      const idx = r * grid.columns + c;
      if (waterMask?.[idx]) continue;
      const wx = grid.origin[0] + c * grid.spacingMeters;
      const d = Math.hypot(wx - center[0], wy - center[1]);
      if (d >= radiusMeters) continue;
      const w = falloffWeight(d / radiusMeters, falloff);
      if (w <= 0) continue;
      sumWH += snapAt(c, r) * w;
      sumW += w;
    }
  }
  if (sumW <= 1e-6) return null;

  const mean = sumWH / sumW;
  const gain = strength * 0.6 * stepFactor;
  const maxStep = MAX_SCULPT_SLOPE * grid.spacingMeters;

  for (let r = range.minRow; r <= range.maxRow; r++) {
    const wy = grid.origin[1] + r * grid.spacingMeters;
    for (let c = range.minCol; c <= range.maxCol; c++) {
      const idx = r * grid.columns + c;
      if (waterMask?.[idx]) continue;
      const wx = grid.origin[0] + c * grid.spacingMeters;
      const d = Math.hypot(wx - center[0], wy - center[1]);
      if (d >= radiusMeters) continue;
      const w = falloffWeight(d / radiusMeters, falloff);
      if (w <= 0) continue;

      const current = snapAt(c, r);
      const rawTarget = current + (current - mean) * gain * w;
      const nbAvg = (snapAt(c - 1, r) + snapAt(c + 1, r) + snapAt(c, r - 1) + snapAt(c, r + 1)) * 0.25;
      const slopeClamped = clamp(rawTarget, nbAvg - maxStep, nbAvg + maxStep);
      const updated = clamp(slopeClamped, MIN_SCULPT_ELEVATION_METERS, MAX_SCULPT_ELEVATION_METERS);
      if (Math.abs(updated - current) > 1e-6) {
        grid.elevations[idx] = updated;
        if (c < dirtyMinCol) dirtyMinCol = c;
        if (c > dirtyMaxCol) dirtyMaxCol = c;
        if (r < dirtyMinRow) dirtyMinRow = r;
        if (r > dirtyMaxRow) dirtyMaxRow = r;
      }
    }
  }

  return dirtyMaxCol >= dirtyMinCol ? makeDirtyBounds(grid, dirtyMinCol, dirtyMaxCol, dirtyMinRow, dirtyMaxRow) : null;
}

/** Applies interpolated brush dabs along a pointer drag segment `[from, to]`. */
export function applyBrushStrokeSegment(
  grid: HeightmapGrid,
  from: Point,
  to: Point,
  rawSettings: TerrainBrushSettings,
  context?: SculptStrokeContext
): DirtyGridBounds | null {
  const settings = normalizeBrushSettings(rawSettings);
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (dist < 1e-4) {
    return applyBrushDab(grid, to, settings, context, 1);
  }
  const step = Math.max(grid.spacingMeters * 0.35, settings.radiusMeters * 0.15);
  const steps = Math.max(1, Math.ceil(dist / step));
  const stepFactor = clamp(step / (settings.radiusMeters * 0.5), 0.25, 1.0);
  let dirty: DirtyGridBounds | null = null;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const pt: Point = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    dirty = mergeDirtyBounds(dirty, applyBrushDab(grid, pt, settings, context, stepFactor));
  }
  return dirty;
}

/** Shapes a linear ramp or valley corridor from `start` to `end` based on `baseElevations` (or current grid). */
export function applyTerrainRamp(
  grid: HeightmapGrid,
  start: Point,
  end: Point,
  rawSettings: TerrainBrushSettings,
  context?: SculptStrokeContext
): DirtyGridBounds | null {
  const settings = normalizeBrushSettings(rawSettings);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return null;

  const base = context?.baseElevations ?? new Float32Array(grid.elevations);
  if (context?.baseElevations) grid.elevations.set(base);
  const baseGrid: HeightmapGrid = { ...grid, elevations: base };
  const hStart = sampleHeightmapGrid(baseGrid, start);
  const hEnd = sampleHeightmapGrid(baseGrid, end);

  const waterMask = settings.preserveWater ? context?.waterMask : undefined;
  const radius = settings.radiusMeters;
  const minX = Math.min(start[0], end[0]) - radius;
  const maxX = Math.max(start[0], end[0]) + radius;
  const minY = Math.min(start[1], end[1]) - radius;
  const maxY = Math.max(start[1], end[1]) + radius;
  const range = cellIndexRange(grid, minX, maxX, minY, maxY, 0);
  const alphaMax = clamp(settings.strength * 0.95, 0, 1);

  let dirtyMinCol = grid.columns;
  let dirtyMaxCol = -1;
  let dirtyMinRow = grid.rows;
  let dirtyMaxRow = -1;

  for (let r = range.minRow; r <= range.maxRow; r++) {
    const wy = grid.origin[1] + r * grid.spacingMeters;
    const rowOffset = r * grid.columns;
    for (let c = range.minCol; c <= range.maxCol; c++) {
      const idx = rowOffset + c;
      if (waterMask?.[idx]) continue;
      const wx = grid.origin[0] + c * grid.spacingMeters;
      const t = clamp(((wx - start[0]) * dx + (wy - start[1]) * dy) / lenSq, 0, 1);
      const px = start[0] + dx * t;
      const py = start[1] + dy * t;
      const d = Math.hypot(wx - px, wy - py);
      if (d >= radius) continue;
      const w = falloffWeight(d / radius, settings.falloff);
      if (w <= 0) continue;

      const target = hStart + (hEnd - hStart) * t;
      const baseH = base[idx];
      const updated = clamp(
        baseH + (target - baseH) * alphaMax * w,
        MIN_SCULPT_ELEVATION_METERS,
        MAX_SCULPT_ELEVATION_METERS
      );
      if (Math.abs(updated - baseH) > 1e-6) {
        grid.elevations[idx] = updated;
        if (c < dirtyMinCol) dirtyMinCol = c;
        if (c > dirtyMaxCol) dirtyMaxCol = c;
        if (r < dirtyMinRow) dirtyMinRow = r;
        if (r > dirtyMaxRow) dirtyMaxRow = r;
      }
    }
  }

  return dirtyMaxCol >= dirtyMinCol ? makeDirtyBounds(grid, dirtyMinCol, dirtyMaxCol, dirtyMinRow, dirtyMaxRow) : null;
}

/** Commits a sculpted `HeightmapGrid` back into a new validated `VectorCityDocument`. */
export function commitSculptedGridToDocument(
  source: VectorCityDocument,
  grid: HeightmapGrid,
  options?: { bakeRockMass?: boolean }
): VectorCityDocument {
  const clampedElevations = new Float32Array(grid.elevations.length);
  for (let i = 0; i < grid.elevations.length; i++) {
    const raw = grid.elevations[i];
    const safe = Number.isFinite(raw) ? raw : 0;
    clampedElevations[i] = clamp(safe, MIN_SCULPT_ELEVATION_METERS, MAX_SCULPT_ELEVATION_METERS);
  }
  const clampedGrid: HeightmapGrid = { ...grid, elevations: clampedElevations };
  const lattice = gridToLatticePart(clampedGrid);
  const roundedElevations = Float32Array.from(lattice.elevationsMeters);
  const rangeStats = classifyReliefRange(roundedElevations);

  return commitVectorBeside(source, doc => {
    doc.environment = doc.environment ?? { features: {}, hidden: [] };
    if (!doc.environment.relief) {
      doc.environment.relief = {
        version: 1,
        source: "settings",
        seed: 1,
        parts: [lattice],
        earthworks: []
      };
    } else {
      const rockMasses = options?.bakeRockMass
        ? []
        : doc.environment.relief.parts.filter((p): p is VectorReliefRockMassPart => p.kind === "rock-mass");
      doc.environment.relief = {
        ...doc.environment.relief,
        parts: [lattice, ...rockMasses]
      };
    }

    if (doc.context.terrainSummary) {
      doc.context.terrainSummary = {
        ...doc.context.terrainSummary,
        minElevationMeters: rangeStats.minMeters,
        maxElevationMeters: rangeStats.maxMeters,
        reliefClass: rangeStats.reliefClass
      };
    }
    return undefined;
  });
}

/** Bakes existing `rock-mass` parts directly into the editable 129x129 lattice and removes them. */
export function bakeRockMassesToLattice(source: VectorCityDocument): VectorCityDocument {
  const { grid } = extractSculptableGrid(source, { includeRockMass: true });
  return commitSculptedGridToDocument(source, grid, { bakeRockMass: true });
}

/** Applies one light global Gaussian smoothing pass over the terrain lattice. */
export function applyGlobalTerrainSmooth(source: VectorCityDocument, strength = 0.5): VectorCityDocument {
  const { grid } = extractSculptableGrid(source);
  const alpha = clamp(strength * 0.65, 0.05, 0.8);
  const copy = new Float32Array(grid.elevations);
  const cols = grid.columns;
  const rows = grid.rows;
  const at = (c: number, r: number) => copy[clamp(r, 0, rows - 1) * cols + clamp(c, 0, cols - 1)];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const avg =
        (at(c, r) * 4 +
          (at(c - 1, r) + at(c + 1, r) + at(c, r - 1) + at(c, r + 1)) * 2 +
          (at(c - 1, r - 1) + at(c + 1, r - 1) + at(c - 1, r + 1) + at(c + 1, r + 1))) /
        16;
      const idx = r * cols + c;
      grid.elevations[idx] = copy[idx] + (avg - copy[idx]) * alpha;
    }
  }
  return commitSculptedGridToDocument(source, grid);
}

/** Applies a light global hydraulic + thermal erosion pass over the terrain lattice. */
export function applyGlobalTerrainErode(source: VectorCityDocument, strength = 0.5): VectorCityDocument {
  const { grid } = extractSculptableGrid(source);
  const s = clamp(strength, 0.1, 1.0);
  applyHeightmapErosion(grid, {
    hydroIterations: 2,
    hydroStrength: 0.35 * s,
    thermalIterations: 2,
    talusSlope: 0.95,
    useMfdFlow: true
  });
  return commitSculptedGridToDocument(source, grid);
}
