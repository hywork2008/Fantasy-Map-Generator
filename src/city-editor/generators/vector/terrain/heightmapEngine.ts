import { makeRng } from "@/city-editor/generators/prng";
import { partHeightAt } from "@/city-editor/generators/terrainField/parts";
import type { Point } from "@/city-editor/types/primitives";
import type { PointTerrainPart } from "@/city-editor/types/terrain";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";

/** Outer coarse grid resolution (33 x 33) covering `rangeExtentMeters` for fort strongholds. */
export const FORT_COARSE_GRID_SIZE = 33;
/** Inner fine grid resolution (65 x 65) covering the town-scale stronghold area. */
export const FORT_FINE_GRID_SIZE = 65;
/** Default border ring width tapered strictly to 0 m on the inner fine lattice. */
export const FORT_FINE_EDGE_MASK_CELLS = 3;
/** Standard single-tier heightmap grid resolution (129 x 129) for Terrain mode. */
export const TERRAIN_STANDARD_GRID_SIZE = 129;

export interface HeightmapGrid {
  origin: Point;
  spacingMeters: number;
  columns: number;
  rows: number;
  elevations: Float32Array;
}

export type HeightmapOp =
  | {
      kind: "hill";
      center: Point;
      heightMeters: number;
      radiusMeters?: number;
      jitter?: number;
    }
  | {
      kind: "pit";
      center: Point;
      depthMeters: number;
      radiusMeters?: number;
      jitter?: number;
    }
  | {
      kind: "range";
      from: Point;
      to: Point;
      heightMeters: number;
      widthMeters?: number;
      meander?: number;
      prominences?: boolean;
      prominenceIntervalMeters?: number;
    }
  | {
      kind: "trough";
      from: Point;
      to: Point;
      depthMeters: number;
      widthMeters?: number;
      meander?: number;
      points?: Point[];
      monotonicDownstream?: boolean;
    }
  | {
      kind: "gorge";
      from: Point;
      to: Point;
      depthMeters: number;
      widthMeters: number;
      wallSteepness?: number;
      meander?: number;
    }
  | {
      kind: "escarpment";
      origin: Point;
      downhill: Point;
      heightMeters: number;
      cliffRunMeters: number;
      gentleRunMeters?: number;
      wobbleMeters?: number;
    }
  | {
      kind: "ridgeSharpen";
      exponent?: number;
      valleyFlatten?: number;
      thresholdRatio?: number;
    }
  | {
      kind: "smooth";
      iterations?: number;
      weight?: number;
    }
  | {
      kind: "mask";
      marginCells?: number;
      power?: number;
    }
  | {
      kind: "scale";
      factor: number;
      offsetMeters?: number;
      minMeters?: number;
      maxMeters?: number;
    }
  | {
      kind: "invert";
      pivotMeters?: number;
    }
  | {
      kind: "terrainPart";
      part: PointTerrainPart;
      weight?: number;
    }
  | {
      kind: "noise";
      amplitudeMeters: number;
      wavelengthMeters: number;
      octaves?: number;
      persistence?: number;
      lacunarity?: number;
      ridged?: boolean;
      ridgePower?: number;
      positiveOnly?: boolean;
      seedOffset?: number;
    }
  | {
      kind: "meanderChannel";
      points: Point[];
      widthMeters: number;
      depthMeters: number;
      outerSteepness?: number;
      innerSlopeScale?: number;
      flatBottomShare?: number;
      jitter?: number;
    }
  | {
      kind: "terrace";
      stepMeters: number;
      flatness?: number;
      riserShare?: number;
      minMeters?: number;
      maxMeters?: number;
    }
  | {
      kind: "saddle";
      center: Point;
      axisRadians: number;
      lengthMeters: number;
      widthMeters: number;
      depthMeters: number;
      targetElevationMeters?: number;
    }
  | {
      kind: "basin";
      center: Point;
      radiusXMeters: number;
      radiusYMeters?: number;
      rotationRadians?: number;
      depthMeters: number;
      flatBottomShare?: number;
      jitter?: number;
      sillBearingRadians?: number;
      sillDropMeters?: number;
    }
  | {
      kind: "seaSlope";
      origin: Point;
      seaward: Point;
      waterLevelMeters?: number;
      seaDepthMeters?: number;
      seaRunMeters?: number;
      shoreRunMeters?: number;
      wobbleMeters?: number;
      wobbleWavelengthMeters?: number;
      preserveLand?: boolean;
    };

export interface HeightmapErosionOptions {
  hydroIterations?: number;
  hydroStrength?: number;
  maxIncisionPerIterMeters?: number;
  thermalIterations?: number;
  talusSlope?: number;
  thermalTransfer?: number;
  /** Optional per-cell erosion multiplier in [0, 1] (0 preserves flat corridors/plates). */
  erosionMask?: Float32Array;
  /** When true, distributes flow across all downhill neighbors (MFD) to reduce grid-axis bias. */
  useMfdFlow?: boolean;
  /** Elevation above which `hardRockTalusSlope` applies during thermal erosion. */
  hardRockElevationMeters?: number;
  /** Steeper talus slope for upper hard-rock bands (e.g. escarpments and gorges). */
  hardRockTalusSlope?: number;
}

export interface SingleTierHeightmapInput {
  seed: string;
  center: Point;
  spanMeters: number;
  gridSize?: number;
  ops: readonly HeightmapOp[];
  erosion?: HeightmapErosionOptions;
  postErode?: (grid: HeightmapGrid) => void;
  seedTag?: string;
}

export interface SingleTierHeightmapResult {
  grid: HeightmapGrid;
  lattice: VectorReliefLatticePart;
  jsonChars: number;
  computeMs: number;
  minMeters: number;
  maxMeters: number;
}

export interface TwoTierLatticeInput {
  seed: string;
  center: Point;
  rangeExtentMeters: number;
  townExtentMeters: number;
  ops: readonly HeightmapOp[];
  erosion?: HeightmapErosionOptions;
  coarseSize?: number;
  fineSize?: number;
  fineEdgeMaskCells?: number;
  /** Center the inner residual around 0 m while preserving exact 0 m borders (FMG 17x17 overlay mode). */
  zeroMeanFine?: boolean;
  /** Emit only the fine residual lattice (used when an existing coarse lattice like `fmgRelief` is already present). */
  fineOnly?: boolean;
  /** Optional extra padding added to the outer coarse grid span so origin shifting never exposes clamped edges. */
  coarsePadMeters?: number;
  /** Optional hook invoked right after ops + erosion on each grid tier (e.g., sea-level clamping or relief capping). */
  postErode?: (grid: HeightmapGrid, tier: "coarse" | "fine") => void;
  seedTag?: string;
}

export interface TwoTierLatticeResult {
  coarse?: VectorReliefLatticePart;
  fine: VectorReliefLatticePart;
  parts: VectorReliefLatticePart[];
  townSpanMeters: number;
  coarseJsonChars: number;
  fineJsonChars: number;
  totalJsonChars: number;
  computeMs: number;
}

const DC8 = new Int32Array([-1, 1, 0, 0, -1, 1, -1, 1]);
const DR8 = new Int32Array([0, 0, -1, 1, -1, -1, 1, 1]);
const STEP8 = new Float64Array([1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2]);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const smoothstep = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

const round01 = (v: number) => Math.round(v * 10) / 10 || 0;

function cubicCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

/** Allocate a square CE-scale height grid centered at `center` covering `spanMeters`. */
export function createHeightmapGrid(center: Point, spanMeters: number, size: number): HeightmapGrid {
  const cols = Math.max(3, Math.round(size));
  const safeSpan = Math.max(100, spanMeters);
  const half = safeSpan / 2;
  return {
    origin: [center[0] - half, center[1] - half],
    spacingMeters: safeSpan / (cols - 1),
    columns: cols,
    rows: cols,
    elevations: new Float32Array(cols * cols)
  };
}

/** Sample a `VectorReliefLatticePart` with clamped Catmull-Rom interpolation matching `relief.ts`. */
export function sampleLatticeHeight(part: VectorReliefLatticePart, point: Point): number {
  const cols = part.columns;
  const rows = part.rows;
  const elev = part.elevationsMeters;
  const x = (point[0] - part.origin[0]) / part.spacingMeters;
  const y = (point[1] - part.origin[1]) / part.spacingMeters;
  const cx = Math.max(0, Math.min(cols - 1, x));
  const cy = Math.max(0, Math.min(rows - 1, y));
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
  return Math.max(lo, Math.min(hi, cubicCatmullRom(row0, row1, row2, row3, ty)));
}

/** Serialize a `HeightmapGrid` to a `VectorReliefLatticePart` rounded to 0.1 m. */
export function gridToLatticePart(grid: HeightmapGrid): VectorReliefLatticePart {
  const elevationsMeters = new Array<number>(grid.elevations.length);
  for (let i = 0; i < grid.elevations.length; i++) elevationsMeters[i] = round01(grid.elevations[i]);
  return {
    kind: "lattice",
    origin: [round01(grid.origin[0]), round01(grid.origin[1])],
    spacingMeters: Number(grid.spacingMeters.toFixed(4)),
    columns: grid.columns,
    rows: grid.rows,
    elevationsMeters
  };
}

function worldToCell(grid: HeightmapGrid, p: Point): [number, number] {
  const c = clamp(Math.round((p[0] - grid.origin[0]) / grid.spacingMeters), 0, grid.columns - 1);
  const r = clamp(Math.round((p[1] - grid.origin[1]) / grid.spacingMeters), 0, grid.rows - 1);
  return [c, r];
}

function cellWorldPoint(grid: HeightmapGrid, c: number, r: number): Point {
  return [grid.origin[0] + c * grid.spacingMeters, grid.origin[1] + r * grid.spacingMeters];
}

function noiseHash2d(gx: number, gy: number, seed: number): number {
  let h = (Math.imul(gx, 374761393) + Math.imul(gy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483647.5 - 1;
}

/** Fast deterministic 2D value noise in [-1, 1] evaluated purely in world meters (resolution-invariant). */
export function valueNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = noiseHash2d(ix, iy, seed);
  const b = noiseHash2d(ix + 1, iy, seed);
  const c = noiseHash2d(ix, iy + 1, seed);
  const d = noiseHash2d(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Two-octave smooth world-space fBm in [-1, 1] for organic domain warping without grid-aligned bumps. */
export function fbm2d(x: number, y: number, wavelengthMeters: number, seed: number): number {
  const inv = 1 / Math.max(12, wavelengthMeters);
  const n0 = valueNoise2d(x * inv, y * inv, seed);
  const n1 = valueNoise2d(x * inv * 2.03 + 17.3, y * inv * 2.03 - 9.1, seed ^ 0x5bf03635);
  return (n0 + 0.35 * n1) / 1.35;
}

/** Build a smooth resolution-invariant meandering polyline in world meters between `fromPt` and `toPt`. */
export function buildMeanderingPolyline(fromPt: Point, toPt: Point, meander: number, rng: () => number): Point[] {
  const dx = toPt[0] - fromPt[0];
  const dy = toPt[1] - fromPt[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return [fromPt];
  const nx = -dy / len;
  const ny = dx / len;
  const amp = len * clamp(meander, 0, 0.45) * 0.42;
  const phase1 = rng() * Math.PI * 2;
  const phase2 = rng() * Math.PI * 2;
  const sign1 = rng() < 0.5 ? 1 : -1;
  const segments = Math.max(6, Math.min(18, Math.round(len / 95)));
  const pts: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const envelope = Math.sin(t * Math.PI);
    const offset =
      amp * envelope * (sign1 * 0.72 * Math.sin(t * Math.PI * 2 + phase1) + 0.28 * Math.sin(t * Math.PI * 4 + phase2));
    pts.push([fromPt[0] + dx * t + nx * offset, fromPt[1] + dy * t + ny * offset]);
  }
  return pts;
}

interface PolylineSegs {
  count: number;
  singleX: number;
  singleY: number;
  ax: Float64Array;
  ay: Float64Array;
  dx: Float64Array;
  dy: Float64Array;
  invLenSq: Float64Array;
  invLen: Float64Array;
}

function buildPolylineSegs(pts: readonly Point[]): PolylineSegs {
  const count = Math.max(0, pts.length - 1);
  const ax = new Float64Array(count);
  const ay = new Float64Array(count);
  const dx = new Float64Array(count);
  const dy = new Float64Array(count);
  const invLenSq = new Float64Array(count);
  const invLen = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const sdx = b[0] - a[0];
    const sdy = b[1] - a[1];
    const lenSq = sdx * sdx + sdy * sdy;
    const len = Math.sqrt(lenSq) || 1;
    ax[i] = a[0];
    ay[i] = a[1];
    dx[i] = sdx;
    dy[i] = sdy;
    invLenSq[i] = lenSq > 1e-9 ? 1 / lenSq : 0;
    invLen[i] = 1 / len;
  }
  return {
    count,
    singleX: pts[0]?.[0] ?? 0,
    singleY: pts[0]?.[1] ?? 0,
    ax,
    ay,
    dx,
    dy,
    invLenSq,
    invLen
  };
}

function polylineDistSq(px: number, py: number, segs: PolylineSegs): number {
  if (segs.count === 0) {
    const ex = px - segs.singleX;
    const ey = py - segs.singleY;
    return ex * ex + ey * ey;
  }
  const { count, ax, ay, dx, dy, invLenSq } = segs;
  let bestSq = Infinity;
  for (let i = 0; i < count; i++) {
    const sdx = dx[i];
    const sdy = dy[i];
    const ils = invLenSq[i];
    let t = ils > 0 ? ((px - ax[i]) * sdx + (py - ay[i]) * sdy) * ils : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const ex = ax[i] + sdx * t - px;
    const ey = ay[i] + sdy * t - py;
    const dSq = ex * ex + ey * ey;
    if (dSq < bestSq) bestSq = dSq;
  }
  return bestSq;
}

function rasterizePolylineSpine(grid: HeightmapGrid, points: readonly Point[]): number[] {
  const spine: number[] = [];
  const seen = new Uint8Array(grid.columns * grid.rows);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / (grid.spacingMeters * 0.6)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const [c, r] = worldToCell(grid, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      const idx = r * grid.columns + c;
      if (!seen[idx]) {
        seen[idx] = 1;
        spine.push(idx);
      }
    }
  }
  return spine;
}

/** Smooth, resolution-invariant hill/pit using world-space continuous distance with low-frequency domain warping. */
function addRadialBlob(
  grid: HeightmapGrid,
  center: Point,
  signedMeters: number,
  radiusMeters: number,
  jitter: number,
  rng: () => number
): void {
  const radius = Math.max(20, radiusMeters);
  const seed = Math.floor(rng() * 0x7fffffff);
  const warpAmp = radius * 0.28 * clamp(jitter, 0, 0.8);
  const warpWave = Math.max(70, radius * 1.15);
  const cut = radius * 1.95;
  const cutSq = cut * cut;
  const bound = cut + warpAmp;
  const preCut = cut + warpAmp * Math.SQRT2;
  const preCutSq = preCut * preCut;
  const cx = center[0];
  const cy = center[1];
  const invRadius = 1 / radius;
  const invCut = 1 / cut;

  const cols = grid.columns;
  const rows = grid.rows;
  const spacing = grid.spacingMeters;
  const ox = grid.origin[0];
  const oy = grid.origin[1];
  const elev = grid.elevations;
  const c0 = clamp(Math.floor((cx - bound - ox) / spacing), 0, cols - 1);
  const c1 = clamp(Math.ceil((cx + bound - ox) / spacing), 0, cols - 1);
  const r0 = clamp(Math.floor((cy - bound - oy) / spacing), 0, rows - 1);
  const r1 = clamp(Math.ceil((cy + bound - oy) / spacing), 0, rows - 1);

  for (let r = r0; r <= r1; r++) {
    const y = oy + r * spacing;
    const rowOff = r * cols;
    const dy0 = y - cy;
    for (let c = c0; c <= c1; c++) {
      const x = ox + c * spacing;
      const dx0 = x - cx;
      if (dx0 * dx0 + dy0 * dy0 >= preCutSq) continue;
      const wx = warpAmp > 0 ? x + fbm2d(x, y, warpWave, seed) * warpAmp : x;
      const wy = warpAmp > 0 ? y + fbm2d(x + 311.7, y - 197.3, warpWave, seed ^ 0x27d4eb2d) * warpAmp : y;
      const dx = wx - cx;
      const dy = wy - cy;
      const dSq = dx * dx + dy * dy;
      if (dSq >= cutSq) continue;
      const d = Math.sqrt(dSq);
      const u = d * invRadius;
      const profile = (1 - smoothstep(d * invCut)) * Math.exp(-0.55 * u * u);
      elev[rowOff + c] += signedMeters * profile;
    }
  }
}

/** Smooth, resolution-invariant ridge or valley band evaluated from a world-space polyline with domain warping. */
function applySpineBand(
  grid: HeightmapGrid,
  polyline: readonly Point[],
  signedMeters: number,
  widthMeters: number,
  jitterRange: number,
  rng: () => number,
  falloffPower = 0.65
): void {
  if (!polyline.length) return;
  const width = Math.max(20, widthMeters);
  const seed = Math.floor(rng() * 0x7fffffff);
  const warpAmp = width * 0.28 * clamp(jitterRange, 0, 0.8);
  const warpWave = Math.max(85, width * 1.25);
  const cut = width * 2.0;
  const cutSq = cut * cut;
  const bound = cut + warpAmp;
  const preCut = cut + warpAmp * Math.SQRT2;
  const preCutSq = preCut * preCut;
  const segs = buildPolylineSegs(polyline);
  const invWidth = 1 / width;
  const invCut = 1 / cut;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of polyline) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }

  const cols = grid.columns;
  const rows = grid.rows;
  const spacing = grid.spacingMeters;
  const ox = grid.origin[0];
  const oy = grid.origin[1];
  const elev = grid.elevations;
  const c0 = clamp(Math.floor((minX - bound - ox) / spacing), 0, cols - 1);
  const c1 = clamp(Math.ceil((maxX + bound - ox) / spacing), 0, cols - 1);
  const r0 = clamp(Math.floor((minY - bound - oy) / spacing), 0, rows - 1);
  const r1 = clamp(Math.ceil((maxY + bound - oy) / spacing), 0, rows - 1);

  for (let r = r0; r <= r1; r++) {
    const y = oy + r * spacing;
    const rowOff = r * cols;
    for (let c = c0; c <= c1; c++) {
      const x = ox + c * spacing;
      if (warpAmp > 0 && polylineDistSq(x, y, segs) >= preCutSq) continue;
      const wx = warpAmp > 0 ? x + fbm2d(x, y, warpWave, seed) * warpAmp : x;
      const wy = warpAmp > 0 ? y + fbm2d(x + 211.1, y - 347.9, warpWave, seed ^ 0x165667b1) * warpAmp : y;
      const dSq = polylineDistSq(wx, wy, segs);
      if (dSq >= cutSq) continue;
      const d = Math.sqrt(dSq);
      const u = d * invWidth;
      const profile = (1 - smoothstep(d * invCut)) * Math.exp(-falloffPower * u * u);
      elev[rowOff + c] += signedMeters * profile;
    }
  }
}

function applySmooth(grid: HeightmapGrid, iterations: number, weight: number): void {
  const w = clamp(weight, 0, 1);
  const cols = grid.columns;
  const rows = grid.rows;
  const src = grid.elevations;
  const tmp = new Float32Array(src.length);
  for (let it = 0; it < iterations; it++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const nr = r + dr;
          if (nr < 0 || nr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const nc = c + dc;
            if (nc < 0 || nc >= cols) continue;
            sum += src[nr * cols + nc];
            n++;
          }
        }
        const idx = r * cols + c;
        tmp[idx] = src[idx] * (1 - w) + (sum / n) * w;
      }
    }
    src.set(tmp);
  }
}

export function applyEdgeMask(grid: HeightmapGrid, marginCells: number, power: number): void {
  const m = Math.max(1, marginCells);
  const cols = grid.columns;
  const rows = grid.rows;
  for (let r = 0; r < rows; r++) {
    const dr = Math.min(r, rows - 1 - r);
    for (let c = 0; c < cols; c++) {
      const dc = Math.min(c, cols - 1 - c);
      const edgeDist = Math.min(dr, dc);
      if (edgeDist >= m) continue;
      const t = smoothstep(edgeDist / m);
      grid.elevations[r * cols + c] *= power === 1 ? t : t ** power;
    }
  }
}

function applyNoiseOp(grid: HeightmapGrid, op: Extract<HeightmapOp, { kind: "noise" }>, rng: () => number): void {
  const baseSeed = (Math.floor(rng() * 0x7fffffff) ^ (op.seedOffset ?? 0)) | 0;
  const octaves = clamp(Math.round(op.octaves ?? 4), 1, 6);
  const persistence = clamp(op.persistence ?? 0.5, 0.1, 0.9);
  const lacunarity = clamp(op.lacunarity ?? 2.03, 1.2, 4.0);
  const ridged = !!op.ridged;
  const ridgePower = clamp(op.ridgePower ?? 2.0, 0.5, 4.0);
  const ridgeSq = ridged && ridgePower === 2;
  const positiveOnly = op.positiveOnly ?? ridged;
  const baseInv = 1 / Math.max(12, op.wavelengthMeters);
  const cols = grid.columns;
  const rows = grid.rows;
  const spacing = grid.spacingMeters;
  const ox0 = grid.origin[0];
  const oy0 = grid.origin[1];
  const elev = grid.elevations;

  const octFreqs = new Float64Array(octaves);
  const octAmps = new Float64Array(octaves);
  const octSeeds = new Int32Array(octaves);
  const octOffX = new Float64Array(octaves);
  const octOffY = new Float64Array(octaves);
  let freq = baseInv;
  let amp = 1;
  let totalAmp = 0;
  for (let o = 0; o < octaves; o++) {
    octFreqs[o] = freq;
    octAmps[o] = amp;
    octSeeds[o] = (baseSeed ^ Math.imul(o + 1, 0x9e3779b1)) | 0;
    octOffX[o] = o * 19.7;
    octOffY[o] = o * 23.3;
    totalAmp += amp;
    freq *= lacunarity;
    amp *= persistence;
  }
  const invTotalAmp = totalAmp > 0 ? 1 / totalAmp : 0;

  for (let r = 0; r < rows; r++) {
    const y = oy0 + r * spacing;
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const x = ox0 + c * spacing;
      let sum = 0;
      for (let o = 0; o < octaves; o++) {
        const f = octFreqs[o];
        const n = valueNoise2d(x * f + octOffX[o], y * f - octOffY[o], octSeeds[o]);
        let signal: number;
        if (ridged) {
          const base = 1 - Math.abs(n);
          signal = ridgeSq ? base * base : base ** ridgePower;
        } else {
          signal = n;
        }
        sum += signal * octAmps[o];
      }
      let norm = sum * invTotalAmp;
      if (ridged && !positiveOnly) norm = norm * 2 - 1;
      else if (!ridged && positiveOnly) norm = (norm + 1) * 0.5;
      elev[rowOff + c] += op.amplitudeMeters * norm;
    }
  }
}

function applyMeanderChannelOp(
  grid: HeightmapGrid,
  op: Extract<HeightmapOp, { kind: "meanderChannel" }>,
  rng: () => number
): void {
  const pts = op.points;
  if (pts.length < 2) return;
  const seed = Math.floor(rng() * 0x7fffffff);
  const width = Math.max(16, op.widthMeters);
  const outerSpan = Math.max(8, width / Math.max(0.5, op.outerSteepness ?? 1.8));
  const innerSpan = Math.max(10, width / Math.max(0.35, op.innerSlopeScale ?? 0.7));
  const flatHalf = Math.max(2, width * clamp(op.flatBottomShare ?? 0.25, 0, 0.7) * 0.5);
  const warpAmp = width * 0.22 * clamp(op.jitter ?? 0.12, 0, 0.8);
  const warpWave = Math.max(80, width * 1.3);
  const maxReach = flatHalf + Math.max(outerSpan, innerSpan);
  const bound = maxReach + warpAmp;
  const preReach = maxReach + warpAmp * Math.SQRT2;
  const preReachSq = preReach * preReach;
  const maxReachSq = maxReach * maxReach;

  // Compute normalized turn curvature at each vertex: positive = left turn (outer bank on right / side < 0).
  const vertexBends = new Float64Array(pts.length);
  for (let i = 1; i < pts.length - 1; i++) {
    const ax = pts[i][0] - pts[i - 1][0];
    const ay = pts[i][1] - pts[i - 1][1];
    const bx = pts[i + 1][0] - pts[i][0];
    const by = pts[i + 1][1] - pts[i][1];
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la > 1e-3 && lb > 1e-3) {
      vertexBends[i] = clamp((ax * by - ay * bx) / (la * lb), -1, 1);
    }
  }
  if (pts.length >= 3) {
    vertexBends[0] = vertexBends[1] * 0.6;
    vertexBends[pts.length - 1] = vertexBends[pts.length - 2] * 0.6;
  }

  const segs = buildPolylineSegs(pts);
  const segCount = segs.count;
  const segAx = segs.ax;
  const segAy = segs.ay;
  const segDx = segs.dx;
  const segDy = segs.dy;
  const segInvLenSq = segs.invLenSq;
  const segInvLen = segs.invLen;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }

  const cols = grid.columns;
  const rows = grid.rows;
  const spacing = grid.spacingMeters;
  const ox = grid.origin[0];
  const oy = grid.origin[1];
  const elev = grid.elevations;
  const c0 = clamp(Math.floor((minX - bound - ox) / spacing), 0, cols - 1);
  const c1 = clamp(Math.ceil((maxX + bound - ox) / spacing), 0, cols - 1);
  const r0 = clamp(Math.floor((minY - bound - oy) / spacing), 0, rows - 1);
  const r1 = clamp(Math.ceil((maxY + bound - oy) / spacing), 0, rows - 1);
  const depth = Math.abs(op.depthMeters);

  for (let r = r0; r <= r1; r++) {
    const y = oy + r * spacing;
    const rowOff = r * cols;
    for (let c = c0; c <= c1; c++) {
      const x = ox + c * spacing;
      if (warpAmp > 0 && polylineDistSq(x, y, segs) >= preReachSq) continue;
      const wx = warpAmp > 0 ? x + fbm2d(x, y, warpWave, seed) * warpAmp : x;
      const wy = warpAmp > 0 ? y + fbm2d(x + 173.4, y - 261.9, warpWave, seed ^ 0x3a6f51d7) * warpAmp : y;

      let bestSq = Infinity;
      let bestSide = 1;
      let bestBend = 0;
      for (let i = 0; i < segCount; i++) {
        const sdx = segDx[i];
        const sdy = segDy[i];
        const ils = segInvLenSq[i];
        let t = ils > 0 ? ((wx - segAx[i]) * sdx + (wy - segAy[i]) * sdy) * ils : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const ex = wx - (segAx[i] + sdx * t);
        const ey = wy - (segAy[i] + sdy * t);
        const dSq = ex * ex + ey * ey;
        if (dSq < bestSq) {
          bestSq = dSq;
          const cross = (-sdy * ex + sdx * ey) * segInvLen[i];
          bestSide = cross >= 0 ? 1 : -1;
          bestBend = vertexBends[i] + (vertexBends[i + 1] - vertexBends[i]) * t;
        }
      }
      if (bestSq >= maxReachSq) continue;

      const dist = Math.sqrt(bestSq);
      // Outer bank corresponds to `side * bend < 0`. Smoothly blend between inner and outer bank spans.
      const outerWeight = clamp(0.5 - 0.5 * clamp(bestSide * bestBend * 2.8, -1, 1), 0, 1);
      const bankSpan = innerSpan * (1 - outerWeight) + outerSpan * outerWeight;
      const totalReach = flatHalf + bankSpan;
      if (dist >= totalReach) continue;
      const profile = dist <= flatHalf ? 1 : 1 - smoothstep((dist - flatHalf) / Math.max(1, bankSpan));
      elev[rowOff + c] -= depth * profile;
    }
  }
}

function applyTerraceOp(grid: HeightmapGrid, op: Extract<HeightmapOp, { kind: "terrace" }>): void {
  const step = Math.max(1, op.stepMeters);
  const riser = clamp(op.riserShare ?? 0.25, 0.05, 0.9);
  const flat = 1 - riser;
  const blend = clamp(op.flatness ?? 0.65, 0, 1);
  const elev = grid.elevations;
  for (let i = 0; i < elev.length; i++) {
    const h = elev[i];
    let mask = 1;
    if (op.minMeters !== undefined) mask *= smoothstep((h - op.minMeters) / step);
    if (op.maxMeters !== undefined) mask *= 1 - smoothstep((h - op.maxMeters) / step);
    if (mask <= 1e-4) continue;
    const p = h / step;
    const base = Math.floor(p);
    const f = p - base;
    const shaped = (base + (f < flat ? 0 : smoothstep((f - flat) / riser))) * step;
    elev[i] = h + (shaped - h) * blend * mask;
  }
}

function applySaddleOp(grid: HeightmapGrid, op: Extract<HeightmapOp, { kind: "saddle" }>): void {
  const halfL = Math.max(10, op.lengthMeters * 0.5);
  const halfW = Math.max(10, op.widthMeters * 0.5);
  const ux = Math.cos(op.axisRadians);
  const uy = Math.sin(op.axisRadians);
  const bound = Math.max(halfL, halfW);
  const cols = grid.columns;
  const rows = grid.rows;
  const c0 = clamp(Math.floor((op.center[0] - bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const c1 = clamp(Math.ceil((op.center[0] + bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const r0 = clamp(Math.floor((op.center[1] - bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
  const r1 = clamp(Math.ceil((op.center[1] + bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
  const depth = Math.abs(op.depthMeters);

  for (let r = r0; r <= r1; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = c0; c <= c1; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      const dx = x - op.center[0];
      const dy = y - op.center[1];
      const along = dx * ux + dy * uy;
      const across = -dx * uy + dy * ux;
      const distNorm = Math.hypot(along / halfL, across / halfW);
      if (distNorm >= 1) continue;
      const profile = 1 - smoothstep(distNorm);
      const idx = r * cols + c;
      if (op.targetElevationMeters !== undefined) {
        const excess = grid.elevations[idx] - op.targetElevationMeters;
        if (excess > 0) grid.elevations[idx] -= Math.min(depth, excess) * profile;
      } else {
        grid.elevations[idx] -= depth * profile;
      }
    }
  }
}

function applyBasinOp(grid: HeightmapGrid, op: Extract<HeightmapOp, { kind: "basin" }>, rng: () => number): void {
  const seed = Math.floor(rng() * 0x7fffffff);
  const rxMax = Math.max(25, op.radiusXMeters);
  const ryMax = Math.max(25, op.radiusYMeters ?? rxMax);
  const rAvg = (rxMax + ryMax) * 0.5;
  const flat = clamp(op.flatBottomShare ?? 0.35, 0, 0.8);
  const warpAmp = rAvg * 0.24 * clamp(op.jitter ?? 0.25, 0, 0.8);
  const warpWave = Math.max(80, rAvg * 1.15);
  const bound = Math.max(rxMax, ryMax) * 1.45 + warpAmp;
  const rot = op.rotationRadians ?? 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const cols = grid.columns;
  const rows = grid.rows;
  const c0 = clamp(Math.floor((op.center[0] - bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const c1 = clamp(Math.ceil((op.center[0] + bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const r0 = clamp(Math.floor((op.center[1] - bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
  const r1 = clamp(Math.ceil((op.center[1] + bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
  const depth = Math.abs(op.depthMeters);
  const hasSill = op.sillBearingRadians !== undefined && (op.sillDropMeters ?? 0) > 0;
  const sillUx = hasSill ? Math.cos(op.sillBearingRadians!) : 1;
  const sillUy = hasSill ? Math.sin(op.sillBearingRadians!) : 0;
  const preRad = Math.max(rxMax, ryMax) * 1.35 + warpAmp * Math.SQRT2;
  const preRadSq = preRad * preRad;

  for (let r = r0; r <= r1; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    const _rowOff = r * cols;
    const dy0 = y - op.center[1];
    for (let c = c0; c <= c1; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      const dx0 = x - op.center[0];
      if (!hasSill && warpAmp > 0 && dx0 * dx0 + dy0 * dy0 >= preRadSq) continue;
      const wx = warpAmp > 0 ? x + fbm2d(x, y, warpWave, seed) * warpAmp : x;
      const wy = warpAmp > 0 ? y + fbm2d(x + 257.1, y - 143.8, warpWave, seed ^ 0x41c64e6d) * warpAmp : y;
      const dx = wx - op.center[0];
      const dy = wy - op.center[1];
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      const u = Math.hypot(lx / rxMax, ly / ryMax);
      let drop = 0;
      if (u < 1.35) {
        const profile = u <= flat ? 1 : 1 - smoothstep((u - flat) / (1.35 - flat));
        drop = depth * profile;
      }
      if (hasSill) {
        const rdx = x - op.center[0];
        const rdy = y - op.center[1];
        const along = rdx * sillUx + rdy * sillUy;
        const across = -rdx * sillUy + rdy * sillUx;
        if (along > rAvg * 0.45 && along < rAvg * 1.65) {
          const sillHalfW = Math.max(20, rAvg * 0.28);
          if (Math.abs(across) < sillHalfW) {
            const alongT = 1 - Math.abs((along - rAvg * 1.05) / (rAvg * 0.6));
            const acrossT = 1 - smoothstep(Math.abs(across) / sillHalfW);
            drop = Math.max(drop, (op.sillDropMeters ?? 0) * smoothstep(alongT) * acrossT);
          }
        }
      }
      if (drop > 0) grid.elevations[r * cols + c] -= drop;
    }
  }
}

function applySeaSlopeOp(grid: HeightmapGrid, op: Extract<HeightmapOp, { kind: "seaSlope" }>, rng: () => number): void {
  const seed = Math.floor(rng() * 0x7fffffff);
  const sLen = Math.hypot(op.seaward[0], op.seaward[1]) || 1;
  const ux = op.seaward[0] / sLen;
  const uy = op.seaward[1] / sLen;
  const waterLevel = op.waterLevelMeters ?? 0;
  const seaDepth = Math.abs(op.seaDepthMeters ?? 18);
  const seaRun = Math.max(10, op.seaRunMeters ?? 260);
  const shoreRun = Math.max(4, op.shoreRunMeters ?? 20);
  const wobble = op.wobbleMeters ?? 25;
  const wobbleWave = Math.max(40, op.wobbleWavelengthMeters ?? 240);
  const preserveLand = op.preserveLand !== false;
  const cols = grid.columns;
  const rows = grid.rows;

  for (let r = 0; r < rows; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = 0; c < cols; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      const dx = x - op.origin[0];
      const dy = y - op.origin[1];
      const w = wobble > 0 ? fbm2d(x, y, wobbleWave, seed) * wobble : 0;
      const along = dx * ux + dy * uy + w;
      const idx = r * cols + c;
      if (along >= 0) {
        const seaTarget = waterLevel - seaDepth * smoothstep(along / seaRun);
        grid.elevations[idx] = Math.min(grid.elevations[idx], seaTarget);
      } else if (preserveLand) {
        const back = -along;
        if (back < shoreRun && grid.elevations[idx] > waterLevel) {
          const t = smoothstep(back / shoreRun);
          grid.elevations[idx] = waterLevel + (grid.elevations[idx] - waterLevel) * t;
        }
      } else {
        const back = -along;
        const beachRun = Math.max(20, shoreRun);
        if (back < beachRun) {
          const t = smoothstep(back / beachRun);
          const beachTarget = waterLevel + 0.5 + (grid.elevations[idx] - (waterLevel + 0.5)) * t;
          grid.elevations[idx] = Math.min(grid.elevations[idx], beachTarget);
        }
      }
    }
  }
}

/** Apply a single `HeightmapOp` in-place on `grid`. */
export function applyHeightmapOp(grid: HeightmapGrid, op: HeightmapOp, rng: () => number): void {
  const cols = grid.columns;
  const rows = grid.rows;
  const elev = grid.elevations;

  switch (op.kind) {
    case "hill":
      addRadialBlob(grid, op.center, op.heightMeters, op.radiusMeters ?? 160, op.jitter ?? 0.3, rng);
      return;
    case "pit":
      addRadialBlob(grid, op.center, -Math.abs(op.depthMeters), op.radiusMeters ?? 110, op.jitter ?? 0.3, rng);
      return;
    case "range": {
      const spinePts = buildMeanderingPolyline(op.from, op.to, op.meander ?? 0.16, rng);
      const width = op.widthMeters ?? 120;
      applySpineBand(grid, spinePts, op.heightMeters, width, 0.32, rng, 0.65);
      if (op.prominences !== false && spinePts.length >= 4) {
        // Add smooth branching side spurs in world space instead of 1-cell jagged writes.
        const interval = Math.max(120, op.prominenceIntervalMeters ?? width * 1.4);
        let acc = 0;
        let sideSign = rng() < 0.5 ? 1 : -1;
        for (let i = 1; i < spinePts.length - 1; i++) {
          const prev = spinePts[i - 1];
          const cur = spinePts[i];
          const segLen = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
          acc += segLen;
          if (acc < interval) continue;
          acc = 0;
          const next = spinePts[i + 1];
          const tx = next[0] - prev[0];
          const ty = next[1] - prev[1];
          const tLen = Math.hypot(tx, ty) || 1;
          const nx = (-ty / tLen) * sideSign;
          const ny = (tx / tLen) * sideSign;
          sideSign = -sideSign;
          const spurLen = width * (0.9 + rng() * 0.5);
          const angleJitter = (rng() - 0.5) * 0.5;
          const cs = Math.cos(angleJitter);
          const sn = Math.sin(angleJitter);
          const sx = nx * cs - ny * sn;
          const sy = nx * sn + ny * cs;
          const spurEnd: Point = [cur[0] + sx * spurLen, cur[1] + sy * spurLen];
          applySpineBand(grid, [cur, spurEnd], op.heightMeters * 0.34, width * 0.58, 0.25, rng, 0.72);
        }
      }
      return;
    }
    case "trough": {
      const spinePts =
        op.points && op.points.length >= 2
          ? op.points
          : buildMeanderingPolyline(op.from, op.to, op.meander ?? 0.14, rng);
      if (spinePts.length < 2) return;
      applySpineBand(grid, spinePts, -Math.abs(op.depthMeters), op.widthMeters ?? 90, 0.24, rng, 0.8);
      if (op.monotonicDownstream) {
        const spine = rasterizePolylineSpine(grid, spinePts);
        if (spine.length >= 2) {
          let floor = elev[spine[0]];
          for (let i = 1; i < spine.length; i++) {
            const idx = spine[i];
            if (elev[idx] > floor) elev[idx] = floor;
            else floor = elev[idx];
          }
        }
      }
      return;
    }
    case "gorge": {
      const spinePts = buildMeanderingPolyline(op.from, op.to, op.meander ?? 0.1, rng);
      if (!spinePts.length) return;
      const half = Math.max(grid.spacingMeters * 0.6, op.widthMeters * 0.5);
      const steep = clamp(op.wallSteepness ?? 1.4, 0.6, 3.0);
      const wallSpan = half * (1 + 1.2 / steep);
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const p of spinePts) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }
      const c0 = clamp(Math.floor((minX - wallSpan - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
      const c1 = clamp(Math.ceil((maxX + wallSpan - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
      const r0 = clamp(Math.floor((minY - wallSpan - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
      const r1 = clamp(Math.ceil((maxY + wallSpan - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
      const depth = Math.abs(op.depthMeters);
      const segs = buildPolylineSegs(spinePts);
      const wallSpanSq = wallSpan * wallSpan;
      const wallDenom = Math.max(1, wallSpan - half);
      for (let r = r0; r <= r1; r++) {
        const py = grid.origin[1] + r * grid.spacingMeters;
        const rowOff = r * cols;
        for (let c = c0; c <= c1; c++) {
          const px = grid.origin[0] + c * grid.spacingMeters;
          const dSq = polylineDistSq(px, py, segs);
          if (dSq >= wallSpanSq) continue;
          const bestD = Math.sqrt(dSq);
          const profile = bestD <= half ? 1 : 1 - smoothstep((bestD - half) / wallDenom);
          elev[rowOff + c] -= depth * profile;
        }
      }
      return;
    }
    case "escarpment": {
      const dLen = Math.hypot(op.downhill[0], op.downhill[1]) || 1;
      const ux = op.downhill[0] / dLen;
      const uy = op.downhill[1] / dLen;
      const gentle = Math.max(20, op.gentleRunMeters ?? 260);
      const cliff = Math.max(4, op.cliffRunMeters);
      const wobble = op.wobbleMeters ?? 18;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const pt = cellWorldPoint(grid, c, r);
          const dx = pt[0] - op.origin[0];
          const dy = pt[1] - op.origin[1];
          const across = -dx * uy + dy * ux;
          const w = wobble * (0.7 * Math.sin(across / 145) + 0.3 * Math.cos(across / 68));
          const along = dx * ux + dy * uy + w;
          let dh = 0;
          if (along <= 0) {
            const back = -along;
            dh = back >= gentle ? op.heightMeters : op.heightMeters * (0.85 + 0.15 * smoothstep(back / gentle));
          } else if (along < cliff) {
            dh = op.heightMeters * (1 - smoothstep(along / cliff));
          }
          elev[r * cols + c] += dh;
        }
      }
      return;
    }
    case "ridgeSharpen": {
      let minE = Infinity;
      let maxE = -Infinity;
      for (let i = 0; i < elev.length; i++) {
        if (elev[i] < minE) minE = elev[i];
        if (elev[i] > maxE) maxE = elev[i];
      }
      const span = maxE - minE;
      if (span < 1e-6) return;
      const thresh = clamp(op.thresholdRatio ?? 0.45, 0.1, 0.85);
      const exp = clamp(op.exponent ?? 1.35, 1.0, 2.5);
      const flatten = clamp(op.valleyFlatten ?? 0.25, 0, 0.7);
      for (let i = 0; i < elev.length; i++) {
        const t = (elev[i] - minE) / span;
        let nt = t;
        if (t > thresh) {
          const u = (t - thresh) / (1 - thresh);
          nt = thresh + (1 - thresh) * (0.55 * u + 0.45 * u ** exp);
        } else if (t < 0.2 && flatten > 0) {
          const u = t / 0.2;
          nt = t * (1 - flatten * (1 - u));
        }
        elev[i] = minE + nt * span;
      }
      return;
    }
    case "smooth":
      applySmooth(grid, Math.max(1, op.iterations ?? 1), op.weight ?? 0.5);
      return;
    case "mask":
      applyEdgeMask(grid, op.marginCells ?? 3, op.power ?? 1);
      return;
    case "scale": {
      const off = op.offsetMeters ?? 0;
      const lo = op.minMeters ?? -Infinity;
      const hi = op.maxMeters ?? Infinity;
      for (let i = 0; i < elev.length; i++) {
        elev[i] = clamp(elev[i] * op.factor + off, lo, hi);
      }
      return;
    }
    case "invert": {
      let pivot = op.pivotMeters;
      if (pivot === undefined) {
        let minE = Infinity;
        let maxE = -Infinity;
        for (let i = 0; i < elev.length; i++) {
          if (elev[i] < minE) minE = elev[i];
          if (elev[i] > maxE) maxE = elev[i];
        }
        pivot = (minE + maxE) * 0.5;
      }
      for (let i = 0; i < elev.length; i++) elev[i] = 2 * pivot - elev[i];
      return;
    }
    case "terrainPart": {
      const weight = op.weight ?? 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          elev[r * cols + c] += partHeightAt(op.part, cellWorldPoint(grid, c, r)) * weight;
        }
      }
      return;
    }
    case "noise":
      applyNoiseOp(grid, op, rng);
      return;
    case "meanderChannel":
      applyMeanderChannelOp(grid, op, rng);
      return;
    case "terrace":
      applyTerraceOp(grid, op);
      return;
    case "saddle":
      applySaddleOp(grid, op);
      return;
    case "basin":
      applyBasinOp(grid, op, rng);
      return;
    case "seaSlope":
      applySeaSlopeOp(grid, op, rng);
      return;
  }
}

/** Run an ordered `HeightmapOp` program deterministically on `grid`. */
export function applyHeightmapOps(
  grid: HeightmapGrid,
  ops: readonly HeightmapOp[],
  seed: string,
  seedTag = "terrain-heightmap:ops"
): void {
  const rng = makeRng(`${seed}:${seedTag}`);
  for (const op of ops) applyHeightmapOp(grid, op, rng);
}

/**
 * Lightweight 2-pass erosion calibrated for CE heightmaps:
 * 1) Flow accumulation hydrological gully carving (D8 by default, or MFD flow accumulation when `useMfdFlow` is true)
 * 2) Angle-of-repose thermal relaxation (builds natural talus slopes beneath sharp cliffs)
 */
export function applyHeightmapErosion(grid: HeightmapGrid, options: HeightmapErosionOptions = {}): void {
  const cols = grid.columns;
  const rows = grid.rows;
  const count = cols * rows;
  const elev = grid.elevations;
  const spacing = Math.max(1, grid.spacingMeters);

  const hydroIterations = Math.max(0, Math.round(options.hydroIterations ?? 3));
  const hydroStrength = options.hydroStrength ?? 0.55;
  const maxIncision = options.maxIncisionPerIterMeters ?? 1.4;
  const thermalIterations = Math.max(0, Math.round(options.thermalIterations ?? 2));
  const talusSlope = options.talusSlope ?? 0.95;
  const thermalTransfer = clamp(options.thermalTransfer ?? 0.35, 0, 0.5);
  const mask = options.erosionMask;
  const useMfd = options.useMfdFlow === true;
  const hardElev = options.hardRockElevationMeters;
  const hardSlope = options.hardRockTalusSlope ?? talusSlope;

  if (hydroIterations > 0) {
    const order = new Int32Array(count);
    const tmpOrder = new Int32Array(count);
    const keys = new Uint32Array(count);
    const radixCounts = new Int32Array(2048);
    const elevBits = new Uint32Array(elev.buffer, elev.byteOffset, count);
    const flow = new Float32Array(count);
    const lowestNb = new Int32Array(count);
    const lowestDrop = new Float32Array(count);
    const lowestSlope = new Float32Array(count);
    const nbIdx = new Int32Array(8);
    const nbWeight = new Float64Array(8);
    const invSpacing = 1 / spacing;

    for (let it = 0; it < hydroIterations; it++) {
      for (let i = 0; i < count; i++) {
        order[i] = i;
        flow[i] = 1;
        const rawBits = elevBits[i];
        const norm = rawBits === 0x80000000 ? 0 : rawBits;
        const asc = (norm & 0x80000000) !== 0 ? ~norm : norm ^ 0x80000000;
        keys[i] = ~asc >>> 0;
      }

      // 3-pass LSD radix sort (11 + 11 + 10 bits) in descending elevation order.
      radixCounts.fill(0);
      for (let i = 0; i < count; i++) radixCounts[keys[i] & 0x7ff]++;
      let acc = 0;
      for (let b = 0; b < 2048; b++) {
        const c = radixCounts[b];
        radixCounts[b] = acc;
        acc += c;
      }
      for (let i = 0; i < count; i++) {
        const id = order[i];
        tmpOrder[radixCounts[keys[id] & 0x7ff]++] = id;
      }

      radixCounts.fill(0);
      for (let i = 0; i < count; i++) radixCounts[(keys[i] >>> 11) & 0x7ff]++;
      acc = 0;
      for (let b = 0; b < 2048; b++) {
        const c = radixCounts[b];
        radixCounts[b] = acc;
        acc += c;
      }
      for (let i = 0; i < count; i++) {
        const id = tmpOrder[i];
        order[radixCounts[(keys[id] >>> 11) & 0x7ff]++] = id;
      }

      radixCounts.fill(0, 0, 1024);
      for (let i = 0; i < count; i++) radixCounts[keys[i] >>> 22]++;
      acc = 0;
      for (let b = 0; b < 1024; b++) {
        const c = radixCounts[b];
        radixCounts[b] = acc;
        acc += c;
      }
      for (let i = 0; i < count; i++) {
        const id = order[i];
        tmpOrder[radixCounts[keys[id] >>> 22]++] = id;
      }

      for (let i = 0; i < count; i++) {
        const idx = tmpOrder[i];
        const c = idx % cols;
        const r = (idx - c) / cols;
        const h = elev[idx];
        let bestNb = -1;
        let bestSlope = 0;
        let bestDrop = 0;
        let mfdSum = 0;
        let nbCount = 0;
        for (let k = 0; k < 8; k++) {
          const nc = c + DC8[k];
          const nr = r + DR8[k];
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const nb = nr * cols + nc;
          const drop = h - elev[nb];
          if (drop <= 1e-5) continue;
          const sl = (drop * invSpacing) / STEP8[k];
          if (useMfd) {
            const w = sl ** 1.1;
            nbIdx[nbCount] = nb;
            nbWeight[nbCount] = w;
            nbCount++;
            mfdSum += w;
          }
          if (sl > bestSlope) {
            bestSlope = sl;
            bestNb = nb;
            bestDrop = drop;
          }
        }
        lowestNb[idx] = bestNb;
        lowestDrop[idx] = bestDrop;
        lowestSlope[idx] = bestSlope;
        if (useMfd && mfdSum > 0) {
          const scaleFlow = flow[idx] / mfdSum;
          for (let k = 0; k < nbCount; k++) {
            flow[nbIdx[k]] += scaleFlow * nbWeight[k];
          }
        } else if (bestNb >= 0) {
          flow[bestNb] += flow[idx];
        }
      }

      for (let idx = 0; idx < count; idx++) {
        if (lowestNb[idx] < 0 || flow[idx] < 3) continue;
        const c = idx % cols;
        const r = (idx - c) / cols;
        if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) continue;
        const cellWeight = mask ? clamp(mask[idx], 0, 1) : 1;
        if (cellWeight <= 0) continue;
        const avail = Math.max(0, lowestDrop[idx] - 0.05);
        if (avail <= 0) continue;
        const carve = Math.min(maxIncision, avail * 0.75, hydroStrength * Math.sqrt(flow[idx]) * lowestSlope[idx]);
        elev[idx] -= carve * cellWeight;
      }
    }
  }

  if (thermalIterations > 0) {
    const delta = new Float32Array(count);
    const nbIdx = new Int32Array(8);
    const nbExcess = new Float64Array(8);
    const thresh8 = new Float64Array(8);
    const hardThresh8 = new Float64Array(8);
    for (let k = 0; k < 8; k++) {
      thresh8[k] = talusSlope * STEP8[k] * spacing;
      hardThresh8[k] = hardSlope * STEP8[k] * spacing;
    }
    for (let it = 0; it < thermalIterations; it++) {
      delta.fill(0);
      for (let r = 0; r < rows; r++) {
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const idx = rowOff + c;
          const cellWeight = mask ? clamp(mask[idx], 0, 1) : 1;
          if (cellWeight <= 0) continue;
          const h = elev[idx];
          const activeThresh = hardElev !== undefined && h >= hardElev ? hardThresh8 : thresh8;
          let excessSum = 0;
          let maxExcess = 0;
          let nbCount = 0;
          for (let k = 0; k < 8; k++) {
            const nc = c + DC8[k];
            const nr = r + DR8[k];
            if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
            const nb = nr * cols + nc;
            const excess = h - elev[nb] - activeThresh[k];
            if (excess > 0) {
              nbIdx[nbCount] = nb;
              nbExcess[nbCount] = excess;
              nbCount++;
              excessSum += excess;
              if (excess > maxExcess) maxExcess = excess;
            }
          }
          if (excessSum <= 1e-6) continue;
          const totalMove = thermalTransfer * maxExcess * cellWeight;
          delta[idx] -= totalMove;
          const invExcessSum = totalMove / excessSum;
          for (let k = 0; k < nbCount; k++) {
            delta[nbIdx[k]] += nbExcess[k] * invExcessSum;
          }
        }
      }
      for (let i = 0; i < count; i++) elev[i] += delta[i];
    }
  }
}

/** Generate a single-tier high-resolution `VectorReliefLatticePart` (129 x 129 by default) for Terrain mode. */
export function buildHeightmapLattice(input: SingleTierHeightmapInput): SingleTierHeightmapResult {
  const started = performance.now();
  const gridSize = input.gridSize ?? TERRAIN_STANDARD_GRID_SIZE;
  const grid = createHeightmapGrid(input.center, input.spanMeters, gridSize);
  applyHeightmapOps(grid, input.ops, input.seed, input.seedTag ?? "terrain-heightmap:ops");
  applyHeightmapErosion(grid, input.erosion);
  input.postErode?.(grid);
  let minMeters = Infinity;
  let maxMeters = -Infinity;
  for (let i = 0; i < grid.elevations.length; i++) {
    const v = grid.elevations[i];
    if (v < minMeters) minMeters = v;
    if (v > maxMeters) maxMeters = v;
  }
  const lattice = gridToLatticePart(grid);
  return {
    grid,
    lattice,
    jsonChars: JSON.stringify(lattice).length,
    computeMs: performance.now() - started,
    minMeters: Number.isFinite(minMeters) ? minMeters : 0,
    maxMeters: Number.isFinite(maxMeters) ? maxMeters : 0
  };
}

/**
 * Generate the two-tier `VectorReliefLatticePart` set for CE meshless strongholds:
 * - Outer coarse lattice (33x33) spanning `rangeExtentMeters`
 * - Inner fine residual lattice (65x65) spanning `min(rangeExtentMeters, max(1200, townExtentMeters * 1.5))`
 */
export function buildTwoTierHeightmapLattices(input: TwoTierLatticeInput): TwoTierLatticeResult {
  const started = performance.now();
  const coarseSize = input.coarseSize ?? FORT_COARSE_GRID_SIZE;
  const fineSize = input.fineSize ?? FORT_FINE_GRID_SIZE;
  const edgeMaskCells = input.fineEdgeMaskCells ?? FORT_FINE_EDGE_MASK_CELLS;
  const townSpanMeters = Math.min(input.rangeExtentMeters, Math.max(1200, input.townExtentMeters * 1.5));
  const seedTag = input.seedTag ?? "fort-terrain:ops";

  let coarse: VectorReliefLatticePart | undefined;
  if (!input.fineOnly) {
    const coarseSpan = Math.max(input.rangeExtentMeters, townSpanMeters) + Math.max(0, input.coarsePadMeters ?? 0);
    const coarseGrid = createHeightmapGrid(input.center, coarseSpan, coarseSize);
    applyHeightmapOps(coarseGrid, input.ops, input.seed, seedTag);
    applyHeightmapErosion(coarseGrid, { hydroIterations: 0, thermalIterations: 1, ...(input.erosion ?? {}) });
    input.postErode?.(coarseGrid, "coarse");
    coarse = gridToLatticePart(coarseGrid);
  }

  const fineGrid = createHeightmapGrid(input.center, townSpanMeters, fineSize);
  applyHeightmapOps(fineGrid, input.ops, input.seed, seedTag);
  applyHeightmapErosion(fineGrid, input.erosion);
  input.postErode?.(fineGrid, "fine");

  if (coarse) {
    for (let r = 0; r < fineGrid.rows; r++) {
      for (let c = 0; c < fineGrid.columns; c++) {
        const idx = r * fineGrid.columns + c;
        fineGrid.elevations[idx] -= sampleLatticeHeight(coarse, cellWorldPoint(fineGrid, c, r));
      }
    }
  }

  if (input.zeroMeanFine) {
    let sum = 0;
    for (let i = 0; i < fineGrid.elevations.length; i++) sum += fineGrid.elevations[i];
    const mean = sum / fineGrid.elevations.length;
    for (let i = 0; i < fineGrid.elevations.length; i++) fineGrid.elevations[i] -= mean;
  }

  applyEdgeMask(fineGrid, edgeMaskCells, 1);

  if (input.zeroMeanFine) {
    let maskedSum = 0;
    let weightSum = 0;
    for (let r = 0; r < fineGrid.rows; r++) {
      const dr = Math.min(r, fineGrid.rows - 1 - r);
      for (let c = 0; c < fineGrid.columns; c++) {
        const dc = Math.min(c, fineGrid.columns - 1 - c);
        const edgeDist = Math.min(dr, dc);
        const w = edgeDist >= edgeMaskCells ? 1 : smoothstep(edgeDist / Math.max(1, edgeMaskCells));
        maskedSum += fineGrid.elevations[r * fineGrid.columns + c];
        weightSum += w;
      }
    }
    if (weightSum > 1) {
      const shift = maskedSum / weightSum;
      for (let r = 0; r < fineGrid.rows; r++) {
        const dr = Math.min(r, fineGrid.rows - 1 - r);
        for (let c = 0; c < fineGrid.columns; c++) {
          const dc = Math.min(c, fineGrid.columns - 1 - c);
          const edgeDist = Math.min(dr, dc);
          if (edgeDist <= 0) continue;
          const w = edgeDist >= edgeMaskCells ? 1 : smoothstep(edgeDist / Math.max(1, edgeMaskCells));
          fineGrid.elevations[r * fineGrid.columns + c] -= shift * w;
        }
      }
    }
  }

  const fine = gridToLatticePart(fineGrid);
  const parts = coarse ? [coarse, fine] : [fine];
  const coarseJsonChars = coarse ? JSON.stringify(coarse).length : 0;
  const fineJsonChars = JSON.stringify(fine).length;

  return {
    ...(coarse ? { coarse } : {}),
    fine,
    parts,
    townSpanMeters,
    coarseJsonChars,
    fineJsonChars,
    totalJsonChars: coarseJsonChars + fineJsonChars,
    computeMs: performance.now() - started
  };
}
