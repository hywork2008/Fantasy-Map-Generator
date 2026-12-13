import { makeRng } from "@/city-editor/generators/prng";
import { partHeightAt } from "@/city-editor/generators/terrainField/parts";
import type { Point } from "@/city-editor/types/primitives";
import type { PointTerrainPart } from "@/city-editor/types/terrain";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";

/** Outer coarse grid resolution (33 x 33) covering `rangeExtentMeters`. */
export const FORT_COARSE_GRID_SIZE = 33;
/** Inner fine grid resolution (65 x 65) covering the town-scale stronghold area. */
export const FORT_FINE_GRID_SIZE = 65;
/** Default border ring width tapered strictly to 0 m on the inner fine lattice. */
export const FORT_FINE_EDGE_MASK_CELLS = 3;

export interface FortHeightGrid {
  origin: Point;
  spacingMeters: number;
  columns: number;
  rows: number;
  elevations: Float32Array;
}

export type FortTerrainOp =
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
    };

export interface FortTerrainErosionOptions {
  hydroIterations?: number;
  hydroStrength?: number;
  maxIncisionPerIterMeters?: number;
  thermalIterations?: number;
  talusSlope?: number;
  thermalTransfer?: number;
}

export interface TwoTierFortTerrainInput {
  seed: string;
  center: Point;
  rangeExtentMeters: number;
  townExtentMeters: number;
  ops: readonly FortTerrainOp[];
  erosion?: FortTerrainErosionOptions;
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
  postErode?: (grid: FortHeightGrid, tier: "coarse" | "fine") => void;
}

export interface TwoTierFortTerrainResult {
  coarse?: VectorReliefLatticePart;
  fine: VectorReliefLatticePart;
  parts: VectorReliefLatticePart[];
  townSpanMeters: number;
  coarseJsonChars: number;
  fineJsonChars: number;
  totalJsonChars: number;
  computeMs: number;
}

const NEIGHBORS_8: readonly [number, number, number][] = [
  [-1, 0, 1],
  [1, 0, 1],
  [0, -1, 1],
  [0, 1, 1],
  [-1, -1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, 1, Math.SQRT2]
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const smoothstep = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

const round01 = (v: number) => Math.round(v * 10) / 10 || 0;

/** Allocate a square CE-scale height grid centered at `center` covering `spanMeters`. */
export function createFortHeightGrid(center: Point, spanMeters: number, size: number): FortHeightGrid {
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
  const x = (point[0] - part.origin[0]) / part.spacingMeters;
  const y = (point[1] - part.origin[1]) / part.spacingMeters;
  const cx = clamp(x, 0, part.columns - 1);
  const cy = clamp(y, 0, part.rows - 1);
  const x0 = Math.min(part.columns - 2, Math.floor(cx));
  const y0 = Math.min(part.rows - 2, Math.floor(cy));
  const tx = cx - x0;
  const ty = cy - y0;
  const at = (c: number, r: number) =>
    part.elevationsMeters[clamp(r, 0, part.rows - 1) * part.columns + clamp(c, 0, part.columns - 1)];
  const cubic = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  const r0 = cubic(at(x0 - 1, y0 - 1), at(x0, y0 - 1), at(x0 + 1, y0 - 1), at(x0 + 2, y0 - 1), tx);
  const r1 = cubic(at(x0 - 1, y0), at(x0, y0), at(x0 + 1, y0), at(x0 + 2, y0), tx);
  const r2 = cubic(at(x0 - 1, y0 + 1), at(x0, y0 + 1), at(x0 + 1, y0 + 1), at(x0 + 2, y0 + 1), tx);
  const r3 = cubic(at(x0 - 1, y0 + 2), at(x0, y0 + 2), at(x0 + 1, y0 + 2), at(x0 + 2, y0 + 2), tx);
  const n0 = at(x0, y0);
  const n1 = at(x0 + 1, y0);
  const n2 = at(x0, y0 + 1);
  const n3 = at(x0 + 1, y0 + 1);
  const lo = Math.min(n0, n1, n2, n3);
  const hi = Math.max(n0, n1, n2, n3);
  return clamp(cubic(r0, r1, r2, r3, ty), lo, hi);
}

/** Serialize a `FortHeightGrid` to a `VectorReliefLatticePart` rounded to 0.1 m. */
export function gridToLatticePart(grid: FortHeightGrid): VectorReliefLatticePart {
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

function worldToCell(grid: FortHeightGrid, p: Point): [number, number] {
  const c = clamp(Math.round((p[0] - grid.origin[0]) / grid.spacingMeters), 0, grid.columns - 1);
  const r = clamp(Math.round((p[1] - grid.origin[1]) / grid.spacingMeters), 0, grid.rows - 1);
  return [c, r];
}

function cellWorldPoint(grid: FortHeightGrid, c: number, r: number): Point {
  return [grid.origin[0] + c * grid.spacingMeters, grid.origin[1] + r * grid.spacingMeters];
}

/** Fast deterministic 2D value noise in [-1, 1] evaluated purely in world meters (resolution-invariant). */
function valueNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const hash = (gx: number, gy: number) => {
    let h = (Math.imul(gx, 374761393) + Math.imul(gy, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2147483647.5 - 1;
  };
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Two-octave smooth world-space fBm in [-1, 1] for organic domain warping without grid-aligned bumps. */
function fbm2d(x: number, y: number, wavelengthMeters: number, seed: number): number {
  const inv = 1 / Math.max(12, wavelengthMeters);
  const n0 = valueNoise2d(x * inv, y * inv, seed);
  const n1 = valueNoise2d(x * inv * 2.03 + 17.3, y * inv * 2.03 - 9.1, seed ^ 0x5bf03635);
  return (n0 + 0.35 * n1) / 1.35;
}

/** Build a smooth resolution-invariant meandering polyline in world meters between `fromPt` and `toPt`. */
function buildMeanderingPolyline(fromPt: Point, toPt: Point, meander: number, rng: () => number): Point[] {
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

function pointToPolylineDistance(pt: Point, pts: readonly Point[]): number {
  if (pts.length === 1) return Math.hypot(pt[0] - pts[0][0], pt[1] - pts[0][1]);
  let bestSq = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-9 ? clamp(((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq, 0, 1) : 0;
    const px = a[0] + dx * t - pt[0];
    const py = a[1] + dy * t - pt[1];
    const dSq = px * px + py * py;
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

function rasterizePolylineSpine(grid: FortHeightGrid, points: readonly Point[]): number[] {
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

/**
 * Smooth, resolution-invariant hill/pit using world-space continuous distance with low-frequency domain warping.
 * Avoids the grid-axis octagonal ripples and cumulative jitter bumps caused by square-grid BFS flood-fill.
 */
function addRadialBlob(
  grid: FortHeightGrid,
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
  const bound = cut + warpAmp;

  const cols = grid.columns;
  const rows = grid.rows;
  const c0 = clamp(Math.floor((center[0] - bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const c1 = clamp(Math.ceil((center[0] + bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const r0 = clamp(Math.floor((center[1] - bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
  const r1 = clamp(Math.ceil((center[1] + bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);

  for (let r = r0; r <= r1; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = c0; c <= c1; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      const wx = warpAmp > 0 ? x + fbm2d(x, y, warpWave, seed) * warpAmp : x;
      const wy = warpAmp > 0 ? y + fbm2d(x + 311.7, y - 197.3, warpWave, seed ^ 0x27d4eb2d) * warpAmp : y;
      const d = Math.hypot(wx - center[0], wy - center[1]);
      if (d >= cut) continue;
      const u = d / radius;
      const profile = (1 - smoothstep(d / cut)) * Math.exp(-0.55 * u * u);
      grid.elevations[r * cols + c] += signedMeters * profile;
    }
  }
}

/**
 * Smooth, resolution-invariant ridge or valley band evaluated from a world-space polyline with domain warping.
 * Coarse and fine lattices evaluate the exact same world geometry so residuals remain clean and bump-free.
 */
function applySpineBand(
  grid: FortHeightGrid,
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
  const bound = cut + warpAmp;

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
  const c0 = clamp(Math.floor((minX - bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const c1 = clamp(Math.ceil((maxX + bound - grid.origin[0]) / grid.spacingMeters), 0, cols - 1);
  const r0 = clamp(Math.floor((minY - bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);
  const r1 = clamp(Math.ceil((maxY + bound - grid.origin[1]) / grid.spacingMeters), 0, rows - 1);

  for (let r = r0; r <= r1; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = c0; c <= c1; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      const wx = warpAmp > 0 ? x + fbm2d(x, y, warpWave, seed) * warpAmp : x;
      const wy = warpAmp > 0 ? y + fbm2d(x + 211.1, y - 347.9, warpWave, seed ^ 0x165667b1) * warpAmp : y;
      const d = pointToPolylineDistance([wx, wy], polyline);
      if (d >= cut) continue;
      const u = d / width;
      const profile = (1 - smoothstep(d / cut)) * Math.exp(-falloffPower * u * u);
      grid.elevations[r * cols + c] += signedMeters * profile;
    }
  }
}

function applySmooth(grid: FortHeightGrid, iterations: number, weight: number): void {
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

function applyEdgeMask(grid: FortHeightGrid, marginCells: number, power: number): void {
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

/** Apply a single `FortTerrainOp` in-place on `grid`. */
export function applyFortTerrainOp(grid: FortHeightGrid, op: FortTerrainOp, rng: () => number): void {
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
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const pt = cellWorldPoint(grid, c, r);
          const bestD = pointToPolylineDistance(pt, spinePts);
          if (bestD >= wallSpan) continue;
          const profile = bestD <= half ? 1 : 1 - smoothstep((bestD - half) / Math.max(1, wallSpan - half));
          elev[r * cols + c] -= depth * profile;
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
  }
}

/** Run an ordered `FortTerrainOp` program deterministically on `grid`. */
export function applyFortTerrainOps(grid: FortHeightGrid, ops: readonly FortTerrainOp[], seed: string): void {
  const rng = makeRng(`${seed}:fort-terrain:ops`);
  for (const op of ops) applyFortTerrainOp(grid, op, rng);
}

/**
 * Lightweight 2-pass erosion calibrated for CE stronghold lattices:
 * 1) D8 flow accumulation hydrological gully carving (creates dendritic tributary valleys)
 * 2) Angle-of-repose thermal relaxation (builds natural talus slopes beneath sharp cliffs)
 */
export function applyFortTerrainErosion(grid: FortHeightGrid, options: FortTerrainErosionOptions = {}): void {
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

  if (hydroIterations > 0 || thermalIterations > 0) {
    const order = new Int32Array(count);
    const flow = new Float32Array(count);
    const lowestNb = new Int32Array(count);
    const lowestDrop = new Float32Array(count);
    const lowestSlope = new Float32Array(count);

    for (let it = 0; it < hydroIterations; it++) {
      for (let i = 0; i < count; i++) {
        order[i] = i;
        flow[i] = 1;
      }
      order.sort((a, b) => elev[b] - elev[a]);

      for (let i = 0; i < count; i++) {
        const idx = order[i];
        const c = idx % cols;
        const r = (idx - c) / cols;
        const h = elev[idx];
        let bestNb = -1;
        let bestSlope = 0;
        let bestDrop = 0;
        for (const [dc, dr, stepDist] of NEIGHBORS_8) {
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const nb = nr * cols + nc;
          const drop = h - elev[nb];
          if (drop <= 1e-5) continue;
          const sl = drop / (stepDist * spacing);
          if (sl > bestSlope) {
            bestSlope = sl;
            bestNb = nb;
            bestDrop = drop;
          }
        }
        lowestNb[idx] = bestNb;
        lowestDrop[idx] = bestDrop;
        lowestSlope[idx] = bestSlope;
        if (bestNb >= 0) flow[bestNb] += flow[idx];
      }

      for (let idx = 0; idx < count; idx++) {
        if (lowestNb[idx] < 0 || flow[idx] < 3) continue;
        const c = idx % cols;
        const r = (idx - c) / cols;
        if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) continue;
        const avail = Math.max(0, lowestDrop[idx] - 0.05);
        if (avail <= 0) continue;
        const carve = Math.min(maxIncision, avail * 0.75, hydroStrength * Math.sqrt(flow[idx]) * lowestSlope[idx]);
        elev[idx] -= carve;
      }
    }

    if (thermalIterations > 0) {
      const delta = new Float32Array(count);
      for (let it = 0; it < thermalIterations; it++) {
        delta.fill(0);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c;
            const h = elev[idx];
            let excessSum = 0;
            let maxExcess = 0;
            for (const [dc, dr, stepDist] of NEIGHBORS_8) {
              const nc = c + dc;
              const nr = r + dr;
              if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
              const excess = h - elev[nr * cols + nc] - talusSlope * stepDist * spacing;
              if (excess > 0) {
                excessSum += excess;
                if (excess > maxExcess) maxExcess = excess;
              }
            }
            if (excessSum <= 1e-6) continue;
            const totalMove = thermalTransfer * maxExcess;
            delta[idx] -= totalMove;
            for (const [dc, dr, stepDist] of NEIGHBORS_8) {
              const nc = c + dc;
              const nr = r + dr;
              if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
              const nb = nr * cols + nc;
              const excess = h - elev[nb] - talusSlope * stepDist * spacing;
              if (excess > 0) delta[nb] += totalMove * (excess / excessSum);
            }
          }
        }
        for (let i = 0; i < count; i++) elev[i] += delta[i];
      }
    }
  }
}

/**
 * Generate the two-tier `VectorReliefLatticePart` set for CE meshless strongholds:
 * - Outer coarse lattice (33x33) spanning `rangeExtentMeters` (prevents outer clamping stripes & maintains `frameScale` invariance)
 * - Inner fine residual lattice (65x65) spanning `min(rangeExtentMeters, max(1200, townExtentMeters * 1.5))` with 0 m border mask
 */
export function buildTwoTierFortLattices(input: TwoTierFortTerrainInput): TwoTierFortTerrainResult {
  const started = performance.now();
  const coarseSize = input.coarseSize ?? FORT_COARSE_GRID_SIZE;
  const fineSize = input.fineSize ?? FORT_FINE_GRID_SIZE;
  const edgeMaskCells = input.fineEdgeMaskCells ?? FORT_FINE_EDGE_MASK_CELLS;
  const townSpanMeters = Math.min(input.rangeExtentMeters, Math.max(1200, input.townExtentMeters * 1.5));

  // Use the exact same op seed on both coarse and fine tiers so world-space ridges/hills align identically and
  // `fine - coarse` captures pure high-resolution detail without shifted double-bumps or border cliff artifacts.
  let coarse: VectorReliefLatticePart | undefined;
  if (!input.fineOnly) {
    const coarseSpan = Math.max(input.rangeExtentMeters, townSpanMeters) + Math.max(0, input.coarsePadMeters ?? 0);
    const coarseGrid = createFortHeightGrid(input.center, coarseSpan, coarseSize);
    applyFortTerrainOps(coarseGrid, input.ops, input.seed);
    applyFortTerrainErosion(coarseGrid, { hydroIterations: 0, thermalIterations: 1, ...(input.erosion ?? {}) });
    input.postErode?.(coarseGrid, "coarse");
    coarse = gridToLatticePart(coarseGrid);
  }

  const fineGrid = createFortHeightGrid(input.center, townSpanMeters, fineSize);
  applyFortTerrainOps(fineGrid, input.ops, input.seed);
  applyFortTerrainErosion(fineGrid, input.erosion);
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

  // Strictly taper border cells to 0 m so fine residual adds seamlessly over outer relief with zero stripes.
  applyEdgeMask(fineGrid, edgeMaskCells, 1);

  if (input.zeroMeanFine) {
    // Re-center residual mean over weighted interior without disturbing the exact 0 m perimeter.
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
