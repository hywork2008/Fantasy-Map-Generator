import { pointInPolygon, polygonArea, segmentsIntersect } from "@/city-editor/generators/geom";
import { Heap } from "@/city-editor/generators/vector/geometry/heap";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPath, VectorSegment, WidthStation } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";
import { gridToLatticePart, type HeightmapGrid, sampleLatticeHeight } from "./heightmapEngine";

export interface ExtractedWaterBody {
  id: string;
  kind: "sea" | "lake";
  waterLevelMeters: number;
  areaMeters2: number;
  polygons: VectorPolygon[];
  /** Grid cell indices belonging to this water body (used for sink masking and lake inlet/outlet). */
  cellIndices: number[];
}

export interface StandingWaterExtractionOptions {
  waterLevelMeters: number;
  /**
   * Optional minimum depression depth (m) for extracting elevated inland lakes above `waterLevelMeters`
   * using Priority-Flood basin detection (e.g. mountain/upland lakes draining to lower valleys).
   */
  minDepressionDepthMeters?: number;
  /** Minimum enclosed lake area in m² (default 1200). Smaller puddles are ignored. */
  minLakeAreaMeters2?: number;
  /** Minimum island hole area in m² (default 300). */
  minIslandAreaMeters2?: number;
  /** Maximum ring vertices per polygon after simplification (default 400, safely under 512). */
  maxRingVertices?: number;
  /** Chaikin smoothing passes for interior shoreline vertices (default 1). */
  smoothPasses?: number;
}

export interface PriorityFloodResult {
  filled: Float32Array;
  /** D8 downhill neighbor index per cell (-1 at grid border or sink/water). */
  flowDir: Int32Array;
  /** Contributing cell count per cell (accumulated in descending `filled` order). */
  flowAcc: Float32Array;
  /** Cells from the outlets up: each comes after the cell it drains to. */
  order: Int32Array;
}

export type RiverDerivationMode = "drainage" | "guided" | "lake-connected";

export interface RiverExtractionOptions {
  mode: RiverDerivationMode;
  /** Target number of rivers in `drainage` mode (default 1, max 2). */
  riverCount?: number;
  /** Guide centerlines for `guided` mode (e.g. omega-meander, deep-gorge, confluence). */
  guideLines?: readonly Point[][];
  /** Lateral half-width (m) searched around each guide sample in `guided` mode (default 48). */
  guideSearchHalfWidthMeters?: number;
  /** Upstream half-width of river channel in m (default 3.0). */
  upstreamHalfWidthMeters?: number;
  /** Downstream half-width of river channel in m (default 8.5). */
  downstreamHalfWidthMeters?: number;
  /** Multiplier applied to both half-widths (default 1.0). */
  widthScale?: number;
  /** Minimum polyline length (m) to accept a river (default 160). */
  minLengthMeters?: number;
  /** Standing water bodies already extracted (for sea termination / lake inlet-outlet). */
  waterBodies?: readonly ExtractedWaterBody[];
  /** Path id prefix (default "terrain-river"). */
  idPrefix?: string;
  /** Optional pre-built rounded lattice matching `grid` to avoid duplicate serialization. */
  lattice?: VectorReliefLatticePart;
}

export interface ExtractedRiver {
  path: VectorPath;
  centerline: Point[];
  widthsMeters: number[];
  role: "main" | "tributary" | "lake-inlet" | "lake-outlet";
  meanThalwegOffsetMeters: number;
  maxThalwegOffsetMeters: number;
}

export interface RiverHydrologyMetrics {
  riverCount: number;
  monotonicDownstream: boolean;
  meanThalwegOffsetMeters: number;
  maxThalwegOffsetMeters: number;
}

export interface HeightmapHydrologyResult {
  waterBodies: ExtractedWaterBody[];
  waterLevels: Record<string, number>;
  rivers: ExtractedRiver[];
  metrics: RiverHydrologyMetrics;
  lattice?: VectorReliefLatticePart;
}

const DC8 = new Int32Array([-1, 1, 0, 0, -1, 1, -1, 1]);
const DR8 = new Int32Array([0, 0, -1, 1, -1, -1, 1, 1]);
const STEP8 = new Float64Array([1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2]);
const DC4 = new Int32Array([-1, 1, 0, 0]);
const DR4 = new Int32Array([0, 0, -1, 1]);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round2 = (v: number) => Math.round(v * 100) / 100 || 0;

/**
 * Marching Squares segment table where the water region (`z <= level`) stays on the LEFT of each directed edge.
 * Cell corners: 0=BL, 1=BR, 2=TR, 3=TL. Edges: 0=bottom(0-1), 1=right(1-2), 2=top(2-3), 3=left(3-0).
 */
const MS_SEGMENTS: Record<number, readonly [number, number][]> = {
  0: [],
  1: [[0, 3]],
  2: [[1, 0]],
  3: [[1, 3]],
  4: [[2, 1]],
  5: [
    [2, 3],
    [0, 1]
  ],
  6: [[2, 0]],
  7: [[2, 3]],
  8: [[3, 2]],
  9: [[0, 2]],
  10: [
    [3, 0],
    [1, 2]
  ],
  11: [[1, 2]],
  12: [[3, 1]],
  13: [[0, 1]],
  14: [[3, 0]],
  15: []
};

interface Segment2 {
  a: Point;
  b: Point;
  ka: number;
  kb: number;
}

const edgeVertexKey = (c: number, r: number, edge: number, stride: number, vOffset: number): number => {
  // Edges 0 (bottom) and 2 (top) are horizontal; edges 1 (right) and 3 (left) are vertical.
  if (edge === 0) return r * stride + c;
  if (edge === 2) return (r + 1) * stride + c;
  if (edge === 3) return vOffset + r * stride + c;
  return vOffset + r * stride + (c + 1);
};

function interpolateIsoPoint(p0: Point, z0: number, p1: Point, z1: number, level: number): Point {
  const denom = z1 - z0;
  const t = Math.abs(denom) > 1e-9 ? clamp((level - z0) / denom, 1e-4, 1 - 1e-4) : 0.5;
  return [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
}

/** Ramer-Douglas-Peucker simplification preserving endpoints and optional pinned vertices. */
function simplifyRingRdp(ring: readonly Point[], tolerance: number, pinned?: readonly boolean[]): Point[] {
  if (ring.length <= 4) return ring.map(p => [p[0], p[1]]);
  // Split at an anchor vertex (prefer a pinned corner if any) to run open-polyline RDP cleanly.
  let anchorIdx = 0;
  if (pinned) {
    const firstPinned = pinned.findIndex(Boolean);
    if (firstPinned >= 0) anchorIdx = firstPinned;
  }
  const ordered: Point[] = [];
  const orderedPinned: boolean[] = [];
  for (let i = 0; i < ring.length; i++) {
    const idx = (anchorIdx + i) % ring.length;
    ordered.push(ring[idx]);
    orderedPinned.push(pinned ? pinned[idx] : false);
  }
  ordered.push(ordered[0]);
  orderedPinned.push(orderedPinned[0]);

  const keep = new Uint8Array(ordered.length);
  keep[0] = 1;
  keep[ordered.length - 1] = 1;
  for (let i = 1; i < ordered.length - 1; i++) if (orderedPinned[i]) keep[i] = 1;

  const stack: [number, number][] = [[0, ordered.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    if (hi - lo <= 1) continue;
    const a = ordered[lo];
    const b = ordered[hi];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    let maxDist = -1;
    let split = -1;
    for (let i = lo + 1; i < hi; i++) {
      if (keep[i]) {
        split = i;
        maxDist = Infinity;
        break;
      }
      const p = ordered[i];
      const d =
        lenSq > 1e-12 ? Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / Math.sqrt(lenSq) : dist(p, a);
      if (d > maxDist) {
        maxDist = d;
        split = i;
      }
    }
    if (split > lo && split < hi && maxDist > tolerance) {
      keep[split] = 1;
      stack.push([lo, split], [split, hi]);
    }
  }

  const out: Point[] = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    if (keep[i]) out.push([round2(ordered[i][0]), round2(ordered[i][1])]);
  }
  return out;
}

/** Chaikin corner cutting on closed rings while leaving border-pinned vertices fixed. */
function smoothClosedRing(ring: readonly Point[], isPinned: (p: Point) => boolean, passes: number): Point[] {
  let cur = ring.map(p => [p[0], p[1]] as Point);
  for (let pass = 0; pass < passes; pass++) {
    if (cur.length < 4) break;
    const next: Point[] = [];
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % cur.length];
      if (isPinned(a) && isPinned(b)) {
        next.push([a[0], a[1]]);
      } else if (isPinned(a)) {
        next.push([a[0], a[1]], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      } else if (isPinned(b)) {
        next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      } else {
        next.push(
          [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
          [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]
        );
      }
    }
    cur = dedupeConsecutivePoints(next, true, 1e-3);
  }
  return cur;
}

function dedupeConsecutivePoints(points: readonly Point[], closed: boolean, eps = 1e-4): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    if (!out.length || dist(p, out[out.length - 1]) > eps) out.push([p[0], p[1]]);
  }
  if (closed && out.length > 2 && dist(out[0], out[out.length - 1]) <= eps) out.pop();
  return out;
}

function ringsTouchOrIntersect(a: readonly Point[], b: readonly Point[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i];
    const a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j];
      const b1 = b[(j + 1) % b.length];
      if (segmentsIntersect(a0, a1, b0, b1)) return true;
    }
  }
  return false;
}

/**
 * Drop the lattice's points along a straight run of the frame's border. They are pinned, so on a fine lattice a sea
 * along two sides of the frame would keep more of them than a ring may hold, and be lost whole.
 */
function straightenBorderRuns(ring: readonly Point[], bordersAt: (p: Point) => readonly boolean[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    if (out.length) {
      const before = bordersAt(out[out.length - 1]),
        after = bordersAt(ring[(i + 1) % ring.length]);
      if (bordersAt(ring[i]).some((on, side) => on && before[side] && after[side])) continue;
    }
    out.push([ring[i][0], ring[i][1]]);
  }
  return out;
}

function prepareSimpleRing(
  rawLoop: readonly Point[],
  bordersAt: (p: Point) => readonly boolean[],
  spacingMeters: number,
  maxVertices: number,
  smoothPasses: number
): Point[] | null {
  const isBorderVertex = (p: Point) => bordersAt(p).some(Boolean);
  const cleanRaw = straightenBorderRuns(dedupeConsecutivePoints(rawLoop, true, 1e-3), bordersAt);
  if (cleanRaw.length < 3) return null;

  const simplifyUntilFit = (candidate: Point[]): Point[] | null => {
    let tol = Math.max(0.25, spacingMeters * 0.08);
    for (let attempt = 0; attempt < 8; attempt++) {
      const pinned = candidate.map(isBorderVertex);
      const simplified = dedupeConsecutivePoints(simplifyRingRdp(candidate, tol, pinned), true, 1e-3);
      if (simplified.length >= 3 && simplified.length <= maxVertices && simpleContour(simplified, true)) {
        return simplified;
      }
      tol *= 1.65;
    }
    return null;
  };

  if (smoothPasses > 0) {
    const smoothed = smoothClosedRing(cleanRaw, isBorderVertex, smoothPasses);
    const fitSmoothed = simplifyUntilFit(smoothed);
    if (fitSmoothed) return fitSmoothed;
  }
  const fitRaw = simplifyUntilFit(cleanRaw);
  if (fitRaw) return fitRaw;
  return simpleContour(cleanRaw, true) && cleanRaw.length <= maxVertices ? cleanRaw : null;
}

function contourPolygonsForField(
  grid: HeightmapGrid,
  level: number,
  compId: Int32Array,
  compCount: number,
  minIslandArea: number,
  maxRingVertices: number,
  smoothPasses: number,
  valueAtCell: (idx: number) => number
): { polygonsByComp: VectorPolygon[][]; areasByComp: number[] } {
  const cols = grid.columns;
  const rows = grid.rows;
  const spacing = grid.spacingMeters;
  const minX = grid.origin[0];
  const minY = grid.origin[1];
  const maxX = minX + (cols - 1) * spacing;
  const maxY = minY + (rows - 1) * spacing;
  const pCols = cols + 2;
  const pRows = rows + 2;
  const padOffset = spacing * 0.01;
  const pxAt = (pc: number) =>
    pc === 0 ? minX - padOffset : pc === pCols - 1 ? maxX + padOffset : minX + (pc - 1) * spacing;
  const pyAt = (pr: number) =>
    pr === 0 ? minY - padOffset : pr === pRows - 1 ? maxY + padOffset : minY + (pr - 1) * spacing;
  const pzAt = (pc: number, pr: number) => {
    if (pc === 0 || pc === pCols - 1 || pr === 0 || pr === pRows - 1) return level + 100;
    const v = valueAtCell((pr - 1) * cols + (pc - 1));
    return Math.abs(v - level) < 1e-4 ? level - 1e-4 : v;
  };

  const edgeStride = pCols + 1;
  const edgeVOffset = edgeStride * (pRows + 1);
  const segments: Segment2[] = [];
  const nextByStart = new Map<number, number[]>();

  for (let pr = 0; pr < pRows - 1; pr++) {
    const y0 = pyAt(pr);
    const y1 = pyAt(pr + 1);
    for (let pc = 0; pc < pCols - 1; pc++) {
      const x0 = pxAt(pc);
      const x1 = pxAt(pc + 1);
      const z0 = pzAt(pc, pr);
      const z1 = pzAt(pc + 1, pr);
      const z2 = pzAt(pc + 1, pr + 1);
      const z3 = pzAt(pc, pr + 1);
      const mask = (z0 <= level ? 1 : 0) | (z1 <= level ? 2 : 0) | (z2 <= level ? 4 : 0) | (z3 <= level ? 8 : 0);
      if (mask === 0 || mask === 15) continue;

      const corners: [Point, number][] = [
        [[x0, y0], z0],
        [[x1, y0], z1],
        [[x1, y1], z2],
        [[x0, y1], z3]
      ];
      let pairs = MS_SEGMENTS[mask];
      if (mask === 5 || mask === 10) {
        const centerVal = (z0 + z1 + z2 + z3) * 0.25;
        const centerWet = centerVal <= level;
        if (mask === 5) {
          pairs = centerWet
            ? [
                [0, 3],
                [2, 1]
              ]
            : [
                [2, 3],
                [0, 1]
              ];
        } else {
          pairs = centerWet
            ? [
                [1, 0],
                [3, 2]
              ]
            : [
                [3, 0],
                [1, 2]
              ];
        }
      }
      const edgePt = (e: number): Point => {
        const c0 = corners[e];
        const c1 = corners[(e + 1) % 4];
        return interpolateIsoPoint(c0[0], c0[1], c1[0], c1[1], level);
      };
      for (const [eFrom, eTo] of pairs) {
        const ka = edgeVertexKey(pc, pr, eFrom, edgeStride, edgeVOffset);
        const kb = edgeVertexKey(pc, pr, eTo, edgeStride, edgeVOffset);
        const segIdx = segments.length;
        segments.push({ a: edgePt(eFrom), b: edgePt(eTo), ka, kb });
        const list = nextByStart.get(ka);
        if (list) list.push(segIdx);
        else nextByStart.set(ka, [segIdx]);
      }
    }
  }

  const used = new Uint8Array(segments.length);
  const rawOuters: { ring: Point[]; area: number }[] = [];
  const rawHoles: { ring: Point[]; area: number }[] = [];
  const borderTol = spacing * 0.15;
  const bordersAt = (p: Point) => [
    p[0] <= minX + borderTol,
    p[0] >= maxX - borderTol,
    p[1] <= minY + borderTol,
    p[1] >= maxY - borderTol
  ];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop: Point[] = [segments[i].a];
    const startKey = segments[i].ka;
    let curKey = segments[i].kb;
    let guard = segments.length + 1;
    while (curKey !== startKey && guard-- > 0) {
      const candidates = nextByStart.get(curKey);
      const nextIdx = candidates?.find(idx => !used[idx]);
      if (nextIdx === undefined) break;
      used[nextIdx] = 1;
      loop.push(segments[nextIdx].a);
      curKey = segments[nextIdx].kb;
    }
    if (curKey !== startKey || loop.length < 3) continue;

    const signed = polygonArea(loop);
    const absArea = Math.abs(signed);
    // Note: `polygonArea` in geom.ts computes `(x_j + x_i) * (y_j - y_i) / 2`, which is negative for CCW outer loops.
    if (signed < 0) {
      if (absArea < 4) continue;
      const ring = prepareSimpleRing(loop, bordersAt, spacing, maxRingVertices, smoothPasses);
      if (ring) rawOuters.push({ ring, area: Math.abs(polygonArea(ring)) });
    } else if (absArea >= minIslandArea) {
      const reversed = loop.slice().reverse();
      const ring = prepareSimpleRing(reversed, bordersAt, spacing, maxRingVertices, smoothPasses);
      if (ring && Math.abs(polygonArea(ring)) >= minIslandArea) {
        rawHoles.push({ ring, area: Math.abs(polygonArea(ring)) });
      }
    }
  }

  const cellPoint = (idx: number): Point => {
    const c = idx % cols;
    const r = (idx - c) / cols;
    return [minX + c * spacing, minY + r * spacing];
  };
  const outerToComp = new Int32Array(rawOuters.length).fill(-1);
  for (let oi = 0; oi < rawOuters.length; oi++) {
    const outer = rawOuters[oi].ring;
    let xs0 = Infinity,
      ys0 = Infinity,
      xs1 = -Infinity,
      ys1 = -Infinity;
    for (const [x, y] of outer) {
      if (x < xs0) xs0 = x;
      if (y < ys0) ys0 = y;
      if (x > xs1) xs1 = x;
      if (y > ys1) ys1 = y;
    }
    const c0 = clamp(Math.floor((xs0 - minX) / spacing), 0, cols - 1);
    const c1 = clamp(Math.ceil((xs1 - minX) / spacing), 0, cols - 1);
    const r0 = clamp(Math.floor((ys0 - minY) / spacing), 0, rows - 1);
    const r1 = clamp(Math.ceil((ys1 - minY) / spacing), 0, rows - 1);
    let matched = -1;
    for (let r = r0; r <= r1 && matched < 0; r++) {
      for (let c = c0; c <= c1; c++) {
        const idx = r * cols + c;
        if (compId[idx] >= 0 && pointInPolygon(cellPoint(idx), outer)) {
          matched = compId[idx];
          break;
        }
      }
    }
    outerToComp[oi] = matched;
  }

  const outerPolygons: VectorPolygon[] = rawOuters.map(o => ({ outer: o.ring, holes: [] }));
  const sortedOuterIndices = rawOuters.map((_, i) => i).sort((a, b) => rawOuters[a].area - rawOuters[b].area);
  for (const hole of rawHoles) {
    const hostIdx = sortedOuterIndices.find(oi => {
      const outer = outerPolygons[oi].outer;
      return hole.ring.every(p => pointInPolygon(p, outer)) && !ringsTouchOrIntersect(outer, hole.ring);
    });
    if (hostIdx === undefined) continue;
    const host = outerPolygons[hostIdx];
    if (host.holes.length >= 64) continue;
    const overlapsExisting = host.holes.some(
      existing =>
        ringsTouchOrIntersect(existing, hole.ring) ||
        pointInPolygon(hole.ring[0], existing) ||
        pointInPolygon(existing[0], hole.ring)
    );
    if (!overlapsExisting) host.holes.push(hole.ring);
  }

  const polygonsByComp: VectorPolygon[][] = Array.from({ length: compCount }, () => []);
  const areasByComp = new Array<number>(compCount).fill(0);
  for (let oi = 0; oi < outerPolygons.length; oi++) {
    const cid = outerToComp[oi];
    if (cid >= 0 && cid < compCount) {
      polygonsByComp[cid].push(outerPolygons[oi]);
      areasByComp[cid] += rawOuters[oi].area;
    }
  }
  return { polygonsByComp, areasByComp };
}

function labelWetComponents(
  cols: number,
  rows: number,
  isWet: (idx: number) => boolean
): { compId: Int32Array; components: { touchesBorder: boolean; cells: number[] }[] } {
  const compId = new Int32Array(cols * rows).fill(-1);
  const components: { touchesBorder: boolean; cells: number[] }[] = [];
  const queue: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const startIdx = r * cols + c;
      if (compId[startIdx] >= 0 || !isWet(startIdx)) continue;
      const cid = components.length;
      let touchesBorder = false;
      const cells: number[] = [];
      compId[startIdx] = cid;
      queue.length = 0;
      queue.push(startIdx);
      for (let q = 0; q < queue.length; q++) {
        const idx = queue[q];
        cells.push(idx);
        const cc = idx % cols;
        const rr = (idx - cc) / cols;
        if (cc === 0 || cc === cols - 1 || rr === 0 || rr === rows - 1) touchesBorder = true;
        for (let k = 0; k < 4; k++) {
          const nc = cc + DC4[k];
          const nr = rr + DR4[k];
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const nb = nr * cols + nc;
          if (compId[nb] >= 0 || !isWet(nb)) continue;
          compId[nb] = cid;
          queue.push(nb);
        }
      }
      components.push({ touchesBorder, cells });
    }
  }
  return { compId, components };
}

/**
 * Extract closed sea and lake polygons from a heightmap grid at `waterLevelMeters` using padded Marching Squares.
 * When `minDepressionDepthMeters` is provided, also extracts elevated closed depression lakes at their spillway level.
 * Outer shorelines and island holes are guaranteed to pass `simpleContour` and stay within `maxRingVertices` (<= 512).
 */
export function extractStandingWaterBodies(
  grid: HeightmapGrid,
  options: StandingWaterExtractionOptions
): ExtractedWaterBody[] {
  const level = options.waterLevelMeters;
  const minLakeArea = options.minLakeAreaMeters2 ?? 1200;
  const minIslandArea = options.minIslandAreaMeters2 ?? 300;
  const maxRingVertices = Math.min(500, Math.max(16, options.maxRingVertices ?? 400));
  const smoothPasses = Math.max(0, Math.round(options.smoothPasses ?? 1));
  const cols = grid.columns;
  const rows = grid.rows;

  const seaPolygons: VectorPolygon[] = [];
  const seaCells: number[] = [];
  const lakes: { area: number; level: number; polygons: VectorPolygon[]; cells: number[] }[] = [];
  const occupiedMask = new Uint8Array(cols * rows);

  // 1) Base water bodies at or below `waterLevelMeters`.
  const base = labelWetComponents(cols, rows, idx => grid.elevations[idx] <= level);
  if (base.components.length) {
    const { polygonsByComp, areasByComp } = contourPolygonsForField(
      grid,
      level,
      base.compId,
      base.components.length,
      minIslandArea,
      maxRingVertices,
      smoothPasses,
      idx => grid.elevations[idx]
    );
    for (let cid = 0; cid < base.components.length; cid++) {
      const comp = base.components[cid];
      const polys = polygonsByComp[cid];
      if (!polys.length) continue;
      if (comp.touchesBorder) {
        seaPolygons.push(...polys);
        seaCells.push(...comp.cells);
        for (const idx of comp.cells) occupiedMask[idx] = 1;
      } else if (areasByComp[cid] >= minLakeArea) {
        lakes.push({ area: areasByComp[cid], level, polygons: polys, cells: comp.cells });
        for (const idx of comp.cells) occupiedMask[idx] = 1;
      }
    }
  }

  // 2) Optional elevated depression lakes detected via Priority-Flood spillway height.
  const minDepDepth = options.minDepressionDepthMeters;
  if (minDepDepth !== undefined && minDepDepth > 0) {
    const flow = computePriorityFloodFlow(grid, occupiedMask);
    const dep = labelWetComponents(
      cols,
      rows,
      idx => occupiedMask[idx] === 0 && flow.filled[idx] - grid.elevations[idx] >= 0.35
    );
    for (const comp of dep.components) {
      if (comp.touchesBorder || comp.cells.length < 4) continue;
      let maxDepth = 0;
      let maxFilled = -Infinity;
      for (const idx of comp.cells) {
        const d = flow.filled[idx] - grid.elevations[idx];
        if (d > maxDepth) maxDepth = d;
        if (flow.filled[idx] > maxFilled) maxFilled = flow.filled[idx];
      }
      if (maxDepth < minDepDepth) continue;
      const lakeLevel = round2(maxFilled - 0.15);
      const compSet = new Uint8Array(cols * rows);
      for (const idx of comp.cells) compSet[idx] = 1;
      const sub = labelWetComponents(cols, rows, idx => compSet[idx] === 1 && grid.elevations[idx] <= lakeLevel);
      if (!sub.components.length) continue;
      const { polygonsByComp, areasByComp } = contourPolygonsForField(
        grid,
        lakeLevel,
        sub.compId,
        sub.components.length,
        minIslandArea,
        maxRingVertices,
        smoothPasses,
        idx => (compSet[idx] === 1 ? grid.elevations[idx] : lakeLevel + 50)
      );
      for (let scid = 0; scid < sub.components.length; scid++) {
        const sComp = sub.components[scid];
        const polys = polygonsByComp[scid];
        if (!sComp.touchesBorder && polys.length && areasByComp[scid] >= minLakeArea) {
          lakes.push({ area: areasByComp[scid], level: lakeLevel, polygons: polys, cells: sComp.cells });
        }
      }
    }
  }

  const bodies: ExtractedWaterBody[] = [];
  if (seaPolygons.length) {
    let seaArea = 0;
    for (const g of seaPolygons) seaArea += Math.abs(polygonArea(g.outer));
    bodies.push({
      id: "terrain-sea:0",
      kind: "sea",
      waterLevelMeters: level,
      areaMeters2: seaArea,
      polygons: seaPolygons.slice(0, 100),
      cellIndices: seaCells
    });
  }
  lakes.sort((a, b) => b.area - a.area);
  lakes.forEach((lake, index) => {
    bodies.push({
      id: `terrain-lake:${index}`,
      kind: "lake",
      waterLevelMeters: lake.level,
      areaMeters2: lake.area,
      polygons: lake.polygons.slice(0, 100),
      cellIndices: lake.cells
    });
  });

  return bodies;
}

/**
 * Priority-Flood depression filling and D8 flow accumulation on a `HeightmapGrid`.
 * Border cells and `sinkMask` cells (sea/lakes) act as drainage outlets.
 */
export function computePriorityFloodFlow(grid: HeightmapGrid, sinkMask?: Uint8Array): PriorityFloodResult {
  const cols = grid.columns;
  const rows = grid.rows;
  const count = cols * rows;
  const invSpacing = 1 / Math.max(1, grid.spacingMeters);
  const elev = grid.elevations;
  const filled = new Float32Array(elev);
  const visited = new Uint8Array(count);
  const popOrder = new Int32Array(count);
  const heap = new Heap();

  for (let r = 0; r < rows; r++) {
    const rowOff = r * cols;
    const isRowBorder = r === 0 || r === rows - 1;
    for (let c = 0; c < cols; c++) {
      const idx = rowOff + c;
      if (isRowBorder || c === 0 || c === cols - 1 || sinkMask?.[idx] === 1) {
        visited[idx] = 1;
        heap.push(idx, filled[idx]);
      }
    }
  }

  let popCount = 0;
  for (;;) {
    const idx = heap.pop();
    if (idx === undefined) break;
    popOrder[popCount++] = idx;
    const c = idx % cols;
    const r = (idx - c) / cols;
    const curLevel = filled[idx];
    for (let k = 0; k < 8; k++) {
      const nc = c + DC8[k];
      const nr = r + DR8[k];
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nb = nr * cols + nc;
      if (visited[nb]) continue;
      visited[nb] = 1;
      const raised = Math.max(elev[nb], curLevel + 1e-4);
      filled[nb] = raised;
      heap.push(nb, raised);
    }
  }

  const flowDir = new Int32Array(count).fill(-1);
  const flowAcc = new Float32Array(count).fill(1);

  for (let r = 1; r < rows - 1; r++) {
    const rowOff = r * cols;
    for (let c = 1; c < cols - 1; c++) {
      const idx = rowOff + c;
      if (sinkMask?.[idx] === 1) continue;
      const h = filled[idx];
      let bestNb = -1;
      let bestSlope = 0;
      for (let k = 0; k < 8; k++) {
        const nb = (r + DR8[k]) * cols + (c + DC8[k]);
        const slope = ((h - filled[nb]) * invSpacing) / STEP8[k];
        if (slope > bestSlope) {
          bestSlope = slope;
          bestNb = nb;
        }
      }
      flowDir[idx] = bestNb;
    }
  }

  for (let i = popCount - 1; i >= 0; i--) {
    const idx = popOrder[i];
    const next = flowDir[idx];
    if (next >= 0) flowAcc[next] += flowAcc[idx];
  }

  return { filled, flowDir, flowAcc, order: popOrder };
}

function buildWaterSinkMask(grid: HeightmapGrid, waterBodies?: readonly ExtractedWaterBody[]): Uint8Array | undefined {
  if (!waterBodies?.length) return undefined;
  const mask = new Uint8Array(grid.columns * grid.rows);
  for (const body of waterBodies) {
    for (const idx of body.cellIndices) {
      if (idx >= 0 && idx < mask.length) mask[idx] = 1;
    }
  }
  return mask;
}

function cellWorldPoint(grid: HeightmapGrid, idx: number): Point {
  const c = idx % grid.columns;
  const r = (idx - c) / grid.columns;
  return [grid.origin[0] + c * grid.spacingMeters, grid.origin[1] + r * grid.spacingMeters];
}

function polylineLength(pts: readonly Point[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  return len;
}

function resamplePolyline(pts: readonly Point[], stepMeters: number): Point[] {
  if (pts.length < 2) return pts.map(p => [p[0], p[1]]);
  const total = polylineLength(pts);
  if (total < 1e-3) return pts.map(p => [p[0], p[1]]);
  const segments = Math.max(2, Math.round(total / Math.max(2, stepMeters)));
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const out: Point[] = [];
  let seg = 0;
  for (let s = 0; s <= segments; s++) {
    const target = (total * s) / segments;
    while (seg < cum.length - 2 && cum[seg + 1] < target) seg++;
    const span = cum[seg + 1] - cum[seg];
    const t = span > 1e-9 ? clamp((target - cum[seg]) / span, 0, 1) : 0;
    out.push([pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * t, pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * t]);
  }
  return out;
}

/** Trace upstream from `outletIdx` by always stepping to the tributary with largest `flowAcc`. */
function traceUpstreamDrainage(
  grid: HeightmapGrid,
  flow: PriorityFloodResult,
  outletIdx: number,
  sinkMask?: Uint8Array,
  blockedCells?: Uint8Array,
  minAcc = 3
): number[] {
  const cols = grid.columns;
  const rows = grid.rows;
  const revPath: number[] = [outletIdx];
  const seen = new Uint8Array(cols * rows);
  seen[outletIdx] = 1;
  let cur = outletIdx;

  for (;;) {
    const c = cur % cols;
    const r = (cur - c) / cols;
    let bestIn = -1;
    let bestAcc = 0;
    for (let k = 0; k < 8; k++) {
      const nc = c + DC8[k];
      const nr = r + DR8[k];
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nb = nr * cols + nc;
      if (seen[nb] || sinkMask?.[nb] === 1 || blockedCells?.[nb] === 1) continue;
      if (flow.flowDir[nb] !== cur) continue;
      if (flow.flowAcc[nb] > bestAcc) {
        bestAcc = flow.flowAcc[nb];
        bestIn = nb;
      }
    }
    if (bestIn < 0 || (revPath.length > 6 && bestAcc < minAcc)) break;
    seen[bestIn] = 1;
    revPath.push(bestIn);
    cur = bestIn;
  }
  return revPath.reverse();
}

/** Extend a cell-index river path into an adjacent water cell if its downstream end touches standing water. */
function drainageCellsToPoints(
  grid: HeightmapGrid,
  cellIndices: readonly number[],
  sinkMask?: Uint8Array,
  extendIntoWater = true
): Point[] {
  const pts = cellIndices.map(idx => cellWorldPoint(grid, idx));
  if (!extendIntoWater || !sinkMask || cellIndices.length < 2) return pts;
  const lastIdx = cellIndices[cellIndices.length - 1];
  const cols = grid.columns;
  const rows = grid.rows;
  const c = lastIdx % cols;
  const r = (lastIdx - c) / cols;
  let bestWater = -1;
  let bestLow = Infinity;
  for (let k = 0; k < 8; k++) {
    const nc = c + DC8[k];
    const nr = r + DR8[k];
    if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
    const nb = nr * cols + nc;
    if (sinkMask[nb] === 1 && grid.elevations[nb] < bestLow) {
      bestLow = grid.elevations[nb];
      bestWater = nb;
    }
  }
  if (bestWater >= 0) pts.push(cellWorldPoint(grid, bestWater));
  return pts;
}

/**
 * Guided thalweg tracing using dynamic programming across lateral transects of `guide`.
 * Ensures the extracted river stays strictly in the true post-erosion valley bottom.
 */
function traceGuidedThalweg(
  sampleAt: (p: Point) => number,
  guide: readonly Point[],
  spacingMeters: number,
  halfWidthMeters: number
): Point[] {
  if (guide.length < 2) return [];
  const stations = resamplePolyline(guide, Math.max(8, spacingMeters * 0.85));
  if (stations.length < 2) return [];

  // Orient guide from upstream (higher elevation) to downstream (lower elevation).
  const startSample = (sampleAt(stations[0]) + sampleAt(stations[Math.min(2, stations.length - 1)])) * 0.5;
  const endSample =
    (sampleAt(stations[stations.length - 1]) + sampleAt(stations[Math.max(0, stations.length - 3)])) * 0.5;
  if (endSample > startSample) stations.reverse();

  const kCount = 15;
  const mCount = stations.length;
  const candPts: Point[][] = new Array(mCount);
  const candH: number[][] = new Array(mCount);
  const offsets: number[] = new Array(kCount);
  for (let k = 0; k < kCount; k++) {
    offsets[k] = ((k / (kCount - 1)) * 2 - 1) * halfWidthMeters;
  }

  for (let i = 0; i < mCount; i++) {
    const prev = stations[Math.max(0, i - 1)];
    const next = stations[Math.min(mCount - 1, i + 1)];
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;
    const rowPts: Point[] = new Array(kCount);
    const rowH: number[] = new Array(kCount);
    for (let k = 0; k < kCount; k++) {
      const p: Point = [stations[i][0] + nx * offsets[k], stations[i][1] + ny * offsets[k]];
      rowPts[k] = p;
      rowH[k] = sampleAt(p);
    }
    candPts[i] = rowPts;
    candH[i] = rowH;
  }

  const dp = new Float64Array(mCount * kCount).fill(Infinity);
  const back = new Int32Array(mCount * kCount).fill(-1);
  for (let k = 0; k < kCount; k++) {
    const normOff = offsets[k] / Math.max(1, halfWidthMeters);
    dp[k] = candH[0][k] + 0.6 * normOff * normOff;
  }

  const lateralStepScale = halfWidthMeters / Math.max(1, (kCount - 1) * 0.5);
  for (let i = 1; i < mCount; i++) {
    for (let k = 0; k < kCount; k++) {
      const curH = candH[i][k];
      const normOff = offsets[k] / Math.max(1, halfWidthMeters);
      const stateCost = curH + 0.6 * normOff * normOff;
      let bestCost = Infinity;
      let bestPrev = 0;
      const minPrev = Math.max(0, k - 4);
      const maxPrev = Math.min(kCount - 1, k + 4);
      for (let p = minPrev; p <= maxPrev; p++) {
        const diff = (k - p) * lateralStepScale;
        const climb = Math.max(0, curH - candH[i - 1][p]);
        const cost = dp[(i - 1) * kCount + p] + stateCost + 0.015 * diff * diff + 1.5 * climb;
        if (cost < bestCost) {
          bestCost = cost;
          bestPrev = p;
        }
      }
      dp[i * kCount + k] = bestCost;
      back[i * kCount + k] = bestPrev;
    }
  }

  let bestK = 0;
  let bestEndCost = Infinity;
  for (let k = 0; k < kCount; k++) {
    const c = dp[(mCount - 1) * kCount + k];
    if (c < bestEndCost) {
      bestEndCost = c;
      bestK = k;
    }
  }

  const result: Point[] = new Array(mCount);
  let curK = bestK;
  for (let i = mCount - 1; i >= 0; i--) {
    result[i] = candPts[i][curK];
    curK = back[i * kCount + curK];
  }
  return result;
}

/** Sub-cell valley snapping, elevation-guarded smoothing, and spike removal for river centerlines. */
function refineRiverCenterline(
  rawPoints: readonly Point[],
  sampleAt: (p: Point) => number,
  spacingMeters: number
): Point[] {
  if (rawPoints.length < 2) return [];
  const resampled = resamplePolyline(rawPoints, Math.max(10, spacingMeters * 1.1));
  if (resampled.length < 2) return [];

  // 1) Sub-cell lateral thalweg snap for interior vertices.
  const snapped: Point[] = resampled.map(p => [p[0], p[1]]);
  const snapHalf = spacingMeters * 0.45;
  for (let i = 1; i < snapped.length - 1; i++) {
    const prev = snapped[i - 1];
    const next = snapped[i + 1];
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    let bestPt = snapped[i];
    let bestH = sampleAt(bestPt);
    for (const s of [-1, -0.5, 0.5, 1]) {
      const cand: Point = [snapped[i][0] + nx * snapHalf * s, snapped[i][1] + ny * snapHalf * s];
      const h = sampleAt(cand);
      if (h < bestH - 0.05) {
        bestH = h;
        bestPt = cand;
      }
    }
    snapped[i] = bestPt;
  }

  // 2) Elevation-preserving smoothing (3 passes) so smoothed channel never climbs onto valley walls.
  let cur = snapped;
  for (let pass = 0; pass < 3; pass++) {
    const next: Point[] = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      const avg: Point = [
        cur[i][0] * 0.65 + (cur[i - 1][0] + cur[i + 1][0]) * 0.175,
        cur[i][1] * 0.65 + (cur[i - 1][1] + cur[i + 1][1]) * 0.175
      ];
      const hBefore = sampleAt(cur[i]);
      const hAfter = sampleAt(avg);
      if (hAfter <= hBefore + 0.5) {
        next.push(avg);
      } else {
        const blend = clamp(0.5 / Math.max(0.5, hAfter - hBefore), 0, 0.4);
        next.push([cur[i][0] + (avg[0] - cur[i][0]) * blend, cur[i][1] + (avg[1] - cur[i][1]) * blend]);
      }
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }

  // 3) Remove reversals / sharp spikes (> 115 deg turn) and closely spaced points (< 8 m).
  const minTurnCos = Math.cos((115 * Math.PI) / 180);
  let filtered = dedupeConsecutivePoints(cur, false, 4);
  for (let pass = 0; pass < 3 && filtered.length > 2; pass++) {
    const next: Point[] = [filtered[0]];
    for (let i = 1; i < filtered.length - 1; i++) {
      const a = next[next.length - 1];
      const b = filtered[i];
      const c = filtered[i + 1];
      const d1 = dist(a, b);
      const d2 = dist(b, c);
      if (d1 < 6) continue;
      const dot = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / Math.max(1e-9, d1 * d2);
      if (dot < minTurnCos) continue;
      next.push(b);
    }
    next.push(filtered[filtered.length - 1]);
    filtered = dedupeConsecutivePoints(next, false, 4);
  }

  // Coarsen gently (target ~16-24 m spacing) so cubic handles have clean curvature room.
  const out: Point[] = [];
  for (let i = 0; i < filtered.length; i++) {
    if (i === 0 || i === filtered.length - 1 || dist(filtered[i], out[out.length - 1]) >= 14) {
      out.push([round2(filtered[i][0]), round2(filtered[i][1])]);
    }
  }
  if (out.length >= 2 && dist(out[out.length - 1], out[out.length - 2]) < 4 && out.length > 2) {
    out.splice(out.length - 2, 1);
  }
  return out;
}

/** Build a smooth cubic-Bezier `VectorPath` that is guaranteed to pass `pathSurface(path)`. */
function buildValidatedRiverPath(
  id: string,
  points: readonly Point[],
  upstreamHalfWidth: number,
  downstreamHalfWidth: number
): { path: VectorPath; widthsMeters: number[] } | null {
  if (points.length < 2) return null;

  const makeCubicPath = (
    pts: readonly Point[],
    wStart: number,
    wEnd: number
  ): { path: VectorPath; widths: number[] } => {
    const n = pts.length;
    const cum: number[] = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
    const totalLen = Math.max(1e-3, cum[n - 1]);
    const pointWidths = cum.map(d => round2(wStart + (wEnd - wStart) * (d / totalLen)));

    const tangents: Point[] = new Array(n);
    for (let i = 0; i < n; i++) {
      if (i === 0) tangents[i] = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]];
      else if (i === n - 1) tangents[i] = [pts[n - 1][0] - pts[n - 2][0], pts[n - 1][1] - pts[n - 2][1]];
      else tangents[i] = [(pts[i + 1][0] - pts[i - 1][0]) * 0.5, (pts[i + 1][1] - pts[i - 1][1]) * 0.5];
    }

    const segments: VectorSegment[] = [];
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const segLen = Math.max(1e-3, dist(p0, p1));
      const t0Len = Math.hypot(tangents[i][0], tangents[i][1]) || 1;
      const t1Len = Math.hypot(tangents[i + 1][0], tangents[i + 1][1]) || 1;
      const handleLen0 = Math.min(segLen * 0.33, t0Len * 0.33);
      const handleLen1 = Math.min(segLen * 0.33, t1Len * 0.33);
      segments.push({
        id: `segment:${i}`,
        kind: "cubic",
        from: [p0[0], p0[1]],
        control1: [
          round2(p0[0] + (tangents[i][0] / t0Len) * handleLen0),
          round2(p0[1] + (tangents[i][1] / t0Len) * handleLen0)
        ],
        control2: [
          round2(p1[0] - (tangents[i + 1][0] / t1Len) * handleLen1),
          round2(p1[1] - (tangents[i + 1][1] / t1Len) * handleLen1)
        ],
        to: [p1[0], p1[1]],
        startMode: i === 0 ? "corner" : "aligned"
      });
    }

    const stations: WidthStation[] = segments.map((seg, i) => ({
      anchor: { pathId: id, segmentId: seg.id, t: 0 },
      leftMeters: pointWidths[i],
      rightMeters: pointWidths[i]
    }));
    stations.push({
      anchor: { pathId: id, segmentId: segments[segments.length - 1].id, t: 1 },
      leftMeters: pointWidths[n - 1],
      rightMeters: pointWidths[n - 1]
    });

    return {
      path: {
        id,
        revision: 0,
        role: "river",
        origin: "automatic",
        editPolicy: "editable",
        source: { kind: "curve", closed: false, segments },
        width: {
          leftMeters: pointWidths[0],
          rightMeters: pointWidths[0],
          stations,
          interpolation: "linear"
        }
      },
      widths: pointWidths.map(w => w * 2)
    };
  };

  const maxRiverSurfaceVertices = 9000;
  let curPts = points.map(p => [p[0], p[1]] as Point);
  let widthScale = 1;
  let bestOverBudget: { path: VectorPath; widthsMeters: number[]; verts: number } | null = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = makeCubicPath(
      curPts,
      Math.max(1, upstreamHalfWidth * widthScale),
      Math.max(1.2, downstreamHalfWidth * widthScale)
    );
    let tooDense = false;
    try {
      const surface = pathSurface(candidate.path);
      if (surface.outer.length <= maxRiverSurfaceVertices) {
        return { path: candidate.path, widthsMeters: candidate.widths };
      }
      if (surface.outer.length <= 15000 && (!bestOverBudget || surface.outer.length < bestOverBudget.verts)) {
        bestOverBudget = { path: candidate.path, widthsMeters: candidate.widths, verts: surface.outer.length };
      }
      tooDense = true;
    } catch {
      // Fall through to smoothing/decimation.
    }
    // Smooth interior corners (and thin overly dense knots when the precision ribbon exceeds `maxRiverSurfaceVertices`).
    if (curPts.length > 4) {
      const next: Point[] = [curPts[0]];
      for (let i = 1; i < curPts.length - 1; i++) {
        next.push([
          round2(curPts[i][0] * 0.5 + (curPts[i - 1][0] + curPts[i + 1][0]) * 0.25),
          round2(curPts[i][1] * 0.5 + (curPts[i - 1][1] + curPts[i + 1][1]) * 0.25)
        ]);
      }
      next.push(curPts[curPts.length - 1]);
      curPts = dedupeConsecutivePoints(next, false, tooDense ? Math.min(36, 18 + attempt * 4) : 3);
    }
    if (!tooDense) widthScale *= 0.85;
  }
  return bestOverBudget ? { path: bestOverBudget.path, widthsMeters: bestOverBudget.widthsMeters } : null;
}

function measureSingleRiverThalweg(
  centerline: readonly Point[],
  sampleAt: (p: Point) => number
): { mean: number; max: number } {
  if (centerline.length < 2) return { mean: 0, max: 0 };
  const probes = resamplePolyline(centerline, 10);
  let sum = 0;
  let max = 0;
  let count = 0;
  for (let i = 0; i < probes.length; i++) {
    const prev = probes[Math.max(0, i - 1)];
    const next = probes[Math.min(probes.length - 1, i + 1)];
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const centerH = sampleAt(probes[i]);
    let minCrossH = centerH;
    for (let d = -30; d <= 30; d += 3) {
      if (d === 0) continue;
      minCrossH = Math.min(minCrossH, sampleAt([probes[i][0] + nx * d, probes[i][1] + ny * d]));
    }
    const offset = Math.max(0, centerH - minCrossH);
    sum += offset;
    if (offset > max) max = offset;
    count++;
  }
  return { mean: count > 0 ? sum / count : 0, max };
}

/**
 * Derive smoothed river `VectorPath`s directly from a `HeightmapGrid` in one of three modes:
 * - `"drainage"`: natural flow accumulation basins and major tributary confluence
 * - `"guided"`: dynamic-programming thalweg snapping around guide lines
 * - `"lake-connected"`: inlet and outlet rivers connected across an extracted lake and its sill
 */
export function extractHeightmapRivers(grid: HeightmapGrid, options: RiverExtractionOptions): ExtractedRiver[] {
  const lattice = options.lattice ?? gridToLatticePart(grid);
  const sampleAt = (p: Point) => sampleLatticeHeight(lattice, p);
  const widthScale = clamp(options.widthScale ?? 1.0, 0.3, 3.0);
  const upHalf = (options.upstreamHalfWidthMeters ?? 3.0) * widthScale;
  const downHalf = (options.downstreamHalfWidthMeters ?? 8.5) * widthScale;
  const minLength = options.minLengthMeters ?? 160;
  const idPrefix = options.idPrefix ?? "terrain-river";
  const sinkMask = buildWaterSinkMask(grid, options.waterBodies);
  const spacing = grid.spacingMeters;

  const finalize = (
    rawPts: readonly Point[],
    index: number,
    role: ExtractedRiver["role"],
    localUpHalf = upHalf,
    localDownHalf = downHalf
  ): ExtractedRiver | null => {
    if (rawPts.length < 2 || polylineLength(rawPts) < minLength * (role.startsWith("lake-") ? 0.55 : 1)) {
      return null;
    }
    const refined = refineRiverCenterline(rawPts, sampleAt, spacing);
    if (refined.length < 2 || polylineLength(refined) < minLength * 0.5) return null;
    const built = buildValidatedRiverPath(`${idPrefix}:${index}`, refined, localUpHalf, localDownHalf);
    if (!built) return null;
    const thalweg = measureSingleRiverThalweg(refined, sampleAt);
    return {
      path: built.path,
      centerline: refined,
      widthsMeters: built.widthsMeters,
      role,
      meanThalwegOffsetMeters: thalweg.mean,
      maxThalwegOffsetMeters: thalweg.max
    };
  };

  const results: ExtractedRiver[] = [];

  if (options.mode === "guided") {
    const guides = options.guideLines ?? [];
    const halfSearch = Math.max(18, options.guideSearchHalfWidthMeters ?? 48);
    guides.forEach((guide, i) => {
      const thalweg = traceGuidedThalweg(sampleAt, guide, spacing, halfSearch);
      const river = finalize(thalweg, results.length, i === 0 ? "main" : "tributary");
      if (river) results.push(river);
    });
    return results;
  }

  const flow = computePriorityFloodFlow(grid, sinkMask);
  const cols = grid.columns;
  const rows = grid.rows;

  if (options.mode === "lake-connected") {
    const lakes = (options.waterBodies ?? [])
      .filter(b => b.kind === "lake")
      .sort((a, b) => b.areaMeters2 - a.areaMeters2);
    if (lakes.length > 0) {
      const lake = lakes[0];
      const lakeMask = new Uint8Array(cols * rows);
      for (const idx of lake.cellIndices) lakeMask[idx] = 1;

      // Gather shoreline land cells adjacent to the target lake.
      const shoreSet = new Set<number>();
      for (const idx of lake.cellIndices) {
        const c = idx % cols;
        const r = (idx - c) / cols;
        for (let k = 0; k < 8; k++) {
          const nc = c + DC8[k];
          const nr = r + DR8[k];
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const nb = nr * cols + nc;
          if (!lakeMask[nb] && sinkMask?.[nb] !== 1) shoreSet.add(nb);
        }
      }

      // 1) Inlet river: highest flow accumulation entering the lake shore.
      let bestInlet = -1;
      let bestInletAcc = 0;
      for (const idx of shoreSet) {
        if (flow.flowAcc[idx] > bestInletAcc) {
          bestInletAcc = flow.flowAcc[idx];
          bestInlet = idx;
        }
      }
      if (bestInlet >= 0) {
        const cells = traceUpstreamDrainage(grid, flow, bestInlet, sinkMask, undefined, 2);
        const pts = drainageCellsToPoints(grid, cells, lakeMask, true);
        const inlet = finalize(pts, results.length, "lake-inlet", upHalf, (upHalf + downHalf) * 0.55);
        if (inlet) results.push(inlet);
      }

      // 2) Outlet river: find the true spillway sill on the lake shore by blocking re-entry into the lake.
      const nonLakeSinkMask = new Uint8Array(cols * rows);
      if (sinkMask) {
        for (let i = 0; i < nonLakeSinkMask.length; i++) {
          if (sinkMask[i] && !lakeMask[i]) nonLakeSinkMask[i] = 1;
        }
      }
      const outletElev = new Float32Array(grid.elevations);
      for (let i = 0; i < outletElev.length; i++) {
        if (lakeMask[i]) outletElev[i] = 1e6;
      }
      const outletFlow = computePriorityFloodFlow({ ...grid, elevations: outletElev }, nonLakeSinkMask);

      let bestSill = -1;
      let bestSillFilled = Infinity;
      for (const idx of shoreSet) {
        if (idx === bestInlet) continue;
        if (outletFlow.flowDir[idx] < 0) continue;
        if (outletFlow.filled[idx] < bestSillFilled) {
          bestSillFilled = outletFlow.filled[idx];
          bestSill = idx;
        }
      }
      if (bestSill >= 0) {
        const downCells: number[] = [];
        let cur = bestSill;
        const seen = new Uint8Array(cols * rows);
        while (cur >= 0 && !seen[cur]) {
          seen[cur] = 1;
          downCells.push(cur);
          if (nonLakeSinkMask[cur] === 1) break;
          cur = outletFlow.flowDir[cur];
        }
        const pts = drainageCellsToPoints(grid, downCells, nonLakeSinkMask, true);
        const outlet = finalize(pts, results.length, "lake-outlet", (upHalf + downHalf) * 0.5, downHalf);
        if (outlet) results.push(outlet);
      }
      return results;
    }
    // Fall through to drainage when no lake exists.
  }

  // Natural drainage mode ("drainage").
  const targetCount = clamp(Math.round(options.riverCount ?? 1), 1, 2);
  const candidateOutlets: { idx: number; acc: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (sinkMask?.[idx] === 1) continue;
      const isBorder = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
      let touchesWater = false;
      if (!isBorder && sinkMask) {
        for (let k = 0; k < 8; k++) {
          const nb = (r + DR8[k]) * cols + (c + DC8[k]);
          if (sinkMask[nb] === 1) {
            touchesWater = true;
            break;
          }
        }
      }
      if (isBorder || touchesWater) {
        candidateOutlets.push({ idx, acc: flow.flowAcc[idx] });
      }
    }
  }
  candidateOutlets.sort((a, b) => b.acc - a.acc);
  if (!candidateOutlets.length) return results;

  const mainCells = traceUpstreamDrainage(grid, flow, candidateOutlets[0].idx, sinkMask);
  const mainPts = drainageCellsToPoints(grid, mainCells, sinkMask, true);
  const mainRiver = finalize(mainPts, results.length, "main");
  if (mainRiver) results.push(mainRiver);

  if (targetCount >= 2 && mainCells.length >= 6) {
    const mainMask = new Uint8Array(cols * rows);
    const bufferMask = new Uint8Array(cols * rows);
    for (const idx of mainCells) {
      mainMask[idx] = 1;
      const mc = idx % cols;
      const mr = (idx - mc) / cols;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const nc = mc + dc;
          const nr = mr + dr;
          if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) bufferMask[nr * cols + nc] = 1;
        }
      }
    }

    // Search for the largest tributary draining directly into the main stem (outside the immediate headwaters).
    let bestTribJoin = -1;
    let bestTribFrom = -1;
    let bestTribAcc = 0;
    for (let k = 2; k < mainCells.length - 2; k++) {
      const joinIdx = mainCells[k];
      const jc = joinIdx % cols;
      const jr = (joinIdx - jc) / cols;
      for (let k8 = 0; k8 < 8; k8++) {
        const nc = jc + DC8[k8];
        const nr = jr + DR8[k8];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nb = nr * cols + nc;
        if (mainMask[nb] || sinkMask?.[nb] === 1 || flow.flowDir[nb] !== joinIdx) continue;
        if (flow.flowAcc[nb] > bestTribAcc) {
          bestTribAcc = flow.flowAcc[nb];
          bestTribFrom = nb;
          bestTribJoin = joinIdx;
        }
      }
    }

    let tribAdded = false;
    if (bestTribFrom >= 0 && bestTribAcc >= 8) {
      const tribCells = traceUpstreamDrainage(grid, flow, bestTribFrom, sinkMask, mainMask);
      const tribPts = drainageCellsToPoints(grid, tribCells, sinkMask, false);
      if (mainRiver && mainRiver.centerline.length >= 2) {
        const joinPt = cellWorldPoint(grid, bestTribJoin);
        let bestMainPt = joinPt;
        let bestDistSq = Infinity;
        for (const mp of mainRiver.centerline) {
          const dx = mp[0] - joinPt[0];
          const dy = mp[1] - joinPt[1];
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestMainPt = mp;
          }
        }
        tribPts.push([bestMainPt[0], bestMainPt[1]]);
      } else {
        tribPts.push(cellWorldPoint(grid, bestTribJoin));
      }
      const trib = finalize(tribPts, results.length, "tributary", upHalf * 0.85, (upHalf + downHalf) * 0.5);
      if (trib) {
        results.push(trib);
        tribAdded = true;
      }
    }

    // If no substantial tributary feeds the main stem, pick the second-largest independent drainage basin.
    if (!tribAdded) {
      for (const cand of candidateOutlets.slice(1)) {
        if (bufferMask[cand.idx]) continue;
        const altCells = traceUpstreamDrainage(grid, flow, cand.idx, sinkMask, bufferMask);
        const altPts = drainageCellsToPoints(grid, altCells, sinkMask, true);
        const alt = finalize(altPts, results.length, "tributary", upHalf * 0.9, downHalf * 0.85);
        if (alt) {
          results.push(alt);
          break;
        }
      }
    }
  }

  return results;
}

/** Measure thalweg alignment and downstream elevation monotonicity across derived rivers. */
export function measureRiverHydrologyMetrics(
  grid: HeightmapGrid,
  rivers: readonly ExtractedRiver[],
  precomputedLattice?: VectorReliefLatticePart
): RiverHydrologyMetrics {
  if (!rivers.length) {
    return { riverCount: 0, monotonicDownstream: true, meanThalwegOffsetMeters: 0, maxThalwegOffsetMeters: 0 };
  }
  const lattice = precomputedLattice ?? gridToLatticePart(grid);
  const sampleAt = (p: Point) => sampleLatticeHeight(lattice, p);
  let meanSum = 0;
  let maxOffset = 0;
  let monotonic = true;

  for (const r of rivers) {
    meanSum += r.meanThalwegOffsetMeters;
    if (r.maxThalwegOffsetMeters > maxOffset) maxOffset = r.maxThalwegOffsetMeters;
    const pts = r.centerline;
    if (pts.length >= 2) {
      const startH = sampleAt(pts[0]);
      const endH = sampleAt(pts[pts.length - 1]);
      if (endH > startH + 0.5) monotonic = false;
      // Check smoothed downstream bed profile matches `follow-heightmap` descending bed.
      let prior = Infinity;
      for (const p of pts) {
        const bed = Math.min(prior, sampleAt(p) - 2);
        if (bed > prior + 1e-6) monotonic = false;
        prior = bed;
      }
    }
  }

  return {
    riverCount: rivers.length,
    monotonicDownstream: monotonic,
    meanThalwegOffsetMeters: meanSum / rivers.length,
    maxThalwegOffsetMeters: maxOffset
  };
}

/** Convenience entry combining standing water extraction, river derivation, and quality metrics. */
export function deriveHeightmapHydrology(
  grid: HeightmapGrid,
  options: {
    standingWater?: StandingWaterExtractionOptions;
    river?: Omit<RiverExtractionOptions, "waterBodies">;
  }
): HeightmapHydrologyResult {
  const waterBodies = options.standingWater ? extractStandingWaterBodies(grid, options.standingWater) : [];
  const waterLevels: Record<string, number> = {};
  for (const body of waterBodies) waterLevels[body.id] = body.waterLevelMeters;
  const lattice = gridToLatticePart(grid);
  const rivers = options.river ? extractHeightmapRivers(grid, { ...options.river, waterBodies, lattice }) : [];
  const metrics = measureRiverHydrologyMetrics(grid, rivers, lattice);
  return { waterBodies, waterLevels, rivers, metrics, lattice };
}

/**
 * Extracts closed contour polygons from a scalar grid field where `values[idx] >= threshold`.
 * Used both for steep-slope exclusion zones and terrain-mode woodland patches.
 */
export function extractThresholdPolygons(
  grid: HeightmapGrid,
  values: Float32Array,
  threshold: number,
  minAreaMeters2 = 400,
  maxRingVertices = 160,
  smoothPasses = 1
): VectorPolygon[] {
  const { columns, rows } = grid;
  const { compId, components } = labelWetComponents(columns, rows, idx => values[idx] >= threshold);
  if (!components.length) return [];
  const { polygonsByComp, areasByComp } = contourPolygonsForField(
    grid,
    -threshold,
    compId,
    components.length,
    minAreaMeters2 * 0.25,
    maxRingVertices,
    smoothPasses,
    idx => -values[idx]
  );
  const result: VectorPolygon[] = [];
  for (let i = 0; i < components.length; i++) {
    if (areasByComp[i] < minAreaMeters2) continue;
    for (const poly of polygonsByComp[i]) {
      result.push(poly);
    }
  }
  return result;
}

/**
 * Extracts polygons covering steep terrain cells (`|grad h| >= minSlope`)
 * so countryside woodland masks can exclude cliffs and vertical escarpments.
 */
export function extractSteepSlopePolygons(grid: HeightmapGrid, minSlope = 0.7, minAreaMeters2 = 600): VectorPolygon[] {
  const { columns, rows, spacingMeters, elevations } = grid;
  const slopes = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    const r0 = Math.max(0, row - 1);
    const r1 = Math.min(rows - 1, row + 1);
    const ySpan = (r1 - r0) * spacingMeters || 1;
    for (let col = 0; col < columns; col++) {
      const c0 = Math.max(0, col - 1);
      const c1 = Math.min(columns - 1, col + 1);
      const xSpan = (c1 - c0) * spacingMeters || 1;
      const gx = (elevations[row * columns + c1] - elevations[row * columns + c0]) / xSpan;
      const gy = (elevations[r1 * columns + col] - elevations[r0 * columns + col]) / ySpan;
      slopes[row * columns + col] = Math.hypot(gx, gy);
    }
  }
  return extractThresholdPolygons(grid, slopes, minSlope, minAreaMeters2, 180, 1);
}

/** Extracts Marching Squares water polygons and total area directly from a binary wet cell mask. */
export function extractWaterPolygonsFromCellMask(
  grid: HeightmapGrid,
  cellMask: Uint8Array,
  waterLevelMeters: number,
  options?: {
    minAreaMeters2?: number;
    minIslandAreaMeters2?: number;
    maxRingVertices?: number;
    smoothPasses?: number;
  }
): { polygons: VectorPolygon[]; areaMeters2: number; cellIndices: number[] } | null {
  const minArea = options?.minAreaMeters2 ?? 400;
  const minIslandArea = options?.minIslandAreaMeters2 ?? 200;
  const maxRingVertices = Math.min(500, Math.max(16, options?.maxRingVertices ?? 400));
  const smoothPasses = Math.max(0, Math.round(options?.smoothPasses ?? 1));
  const { compId, components } = labelWetComponents(grid.columns, grid.rows, idx => cellMask[idx] === 1);
  if (!components.length) return null;

  const { polygonsByComp, areasByComp } = contourPolygonsForField(
    grid,
    waterLevelMeters,
    compId,
    components.length,
    minIslandArea,
    maxRingVertices,
    smoothPasses,
    idx =>
      cellMask[idx] === 1
        ? Math.min(grid.elevations[idx], waterLevelMeters - 0.05)
        : Math.max(grid.elevations[idx], waterLevelMeters + 0.25)
  );

  const polygons: VectorPolygon[] = [];
  const cellIndices: number[] = [];
  let areaMeters2 = 0;
  for (let cid = 0; cid < components.length; cid++) {
    if (areasByComp[cid] < minArea || !polygonsByComp[cid].length) continue;
    polygons.push(...polygonsByComp[cid]);
    cellIndices.push(...components[cid].cells);
    areaMeters2 += areasByComp[cid];
  }
  return polygons.length ? { polygons, areaMeters2, cellIndices } : null;
}

/** Builds a validated, thalweg-refined cubic-Bezier river `ExtractedRiver` from a raw centerline polyline. */
export function buildRiverFromCenterline(
  id: string,
  rawPts: readonly Point[],
  lattice: VectorReliefLatticePart,
  spacingMeters: number,
  options?: {
    upstreamHalfWidthMeters?: number;
    downstreamHalfWidthMeters?: number;
    role?: ExtractedRiver["role"];
    minLengthMeters?: number;
  }
): ExtractedRiver | null {
  const minLength = options?.minLengthMeters ?? 45;
  if (rawPts.length < 2 || polylineLength(rawPts) < minLength) return null;
  const sampleAt = (p: Point) => sampleLatticeHeight(lattice, p);
  const refined = refineRiverCenterline(rawPts, sampleAt, spacingMeters);
  if (refined.length < 2 || polylineLength(refined) < minLength * 0.5) return null;
  const upHalf = clamp(options?.upstreamHalfWidthMeters ?? 2.5, 1, 22);
  const downHalf = clamp(options?.downstreamHalfWidthMeters ?? 6.5, upHalf, 24);
  const built = buildValidatedRiverPath(id, refined, upHalf, downHalf);
  if (!built) return null;
  const thalweg = measureSingleRiverThalweg(refined, sampleAt);
  return {
    path: built.path,
    centerline: refined,
    widthsMeters: built.widthsMeters,
    role: options?.role ?? "main",
    meanThalwegOffsetMeters: thalweg.mean,
    maxThalwegOffsetMeters: thalweg.max
  };
}
