import type { Point } from "@/city-editor/types/primitives";
import { isSimplePolygon, polygonArea, polygonCentroid } from "./geom";
import { clipHalfPlane } from "./lotGeometry";
import type { Rng } from "./prng";

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const area = (p: Point[]) => Math.abs(polygonArea(p));
const unit = (v: Point): Point => {
  const l = Math.hypot(v[0], v[1]);
  return l > 1e-7 ? [v[0] / l, v[1] / l] : [1, 0];
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const perimeterOf = (ring: Point[]) => ring.reduce((sum, p, i) => sum + distance(p, ring[(i + 1) % ring.length]), 0);
const meanWidth = (ring: Point[]) => {
  const p = perimeterOf(ring);
  return p > 1e-6 ? (2 * area(ring)) / p : 0;
};

/** Remove duplicate or nearly collinear vertices after half-plane clipping. */
function cleanPoly(raw: Point[]): Point[] {
  const dedup: Point[] = [];
  for (const p of raw) {
    if (!dedup.length || distance(dedup[dedup.length - 1], p) > 1e-3) dedup.push(p);
  }
  if (dedup.length > 1 && distance(dedup[0], dedup[dedup.length - 1]) <= 1e-3) dedup.pop();
  if (dedup.length < 3) return [];
  const out: Point[] = [];
  for (let i = 0; i < dedup.length; i++) {
    const prev = dedup[(i + dedup.length - 1) % dedup.length];
    const curr = dedup[i];
    const next = dedup[(i + 1) % dedup.length];
    const u = sub(curr, prev);
    const v = sub(next, curr);
    const lu = Math.hypot(u[0], u[1]);
    const lv = Math.hypot(v[0], v[1]);
    if (lu < 1e-3 || lv < 1e-3) continue;
    const cross = Math.abs((u[0] * v[1] - u[1] * v[0]) / (lu * lv));
    if (cross < 1e-3 && dot(u, v) > 0) continue;
    out.push(curr);
  }
  return out.length >= 3 ? out : [];
}

interface OrientedFrame {
  longDir: Point;
  shortDir: Point;
  longSpan: number;
  shortSpan: number;
  longLo: number;
  longHi: number;
  shortLo: number;
  shortHi: number;
}

/** Minimum-area oriented bounding box aligned with one of the polygon's edges. */
function orientedFrame(poly: Point[]): OrientedFrame {
  let bestArea = Infinity;
  let best: OrientedFrame | undefined;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = distance(a, b);
    if (len < 0.2) continue;
    const u: Point = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const v: Point = [-u[1], u[0]];
    let uLo = Infinity;
    let uHi = -Infinity;
    let vLo = Infinity;
    let vHi = -Infinity;
    for (const p of poly) {
      const pu = dot(p, u);
      const pv = dot(p, v);
      if (pu < uLo) uLo = pu;
      if (pu > uHi) uHi = pu;
      if (pv < vLo) vLo = pv;
      if (pv > vHi) vHi = pv;
    }
    const spanU = uHi - uLo;
    const spanV = vHi - vLo;
    const boxArea = spanU * spanV;
    if (boxArea < bestArea - 1e-4) {
      bestArea = boxArea;
      best =
        spanU >= spanV
          ? {
              longDir: u,
              shortDir: v,
              longSpan: spanU,
              shortSpan: spanV,
              longLo: uLo,
              longHi: uHi,
              shortLo: vLo,
              shortHi: vHi
            }
          : {
              longDir: v,
              shortDir: u,
              longSpan: spanV,
              shortSpan: spanU,
              longLo: vLo,
              longHi: vHi,
              shortLo: uLo,
              shortHi: uHi
            };
    }
  }
  if (best) return best;
  return {
    longDir: [1, 0],
    shortDir: [0, 1],
    longSpan: 0,
    shortSpan: 0,
    longLo: 0,
    longHi: 0,
    shortLo: 0,
    shortHi: 0
  };
}

/**
 * Average direction of the two longest opposing edges roughly aligned with `longDir`.
 * On trapezoidal or tapering medieval blocks, cutting parallel to this midline keeps both rows balanced.
 */
function balancedLongDirection(poly: Point[], frame: OrientedFrame): Point {
  const center = polygonCentroid(poly);
  let posBestLen = 0;
  let posDir: Point | undefined;
  let negBestLen = 0;
  let negDir: Point | undefined;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = distance(a, b);
    if (len < 1.0) continue;
    let dir: Point = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const align = dot(dir, frame.longDir);
    if (Math.abs(align) < 0.72) continue;
    if (align < 0) dir = [-dir[0], -dir[1]];
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const side = dot(sub(mid, center), frame.shortDir);
    if (side >= 0) {
      if (len > posBestLen) {
        posBestLen = len;
        posDir = dir;
      }
    } else if (len > negBestLen) {
      negBestLen = len;
      negDir = dir;
    }
  }
  if (posDir && negDir) return unit([posDir[0] + negDir[0], posDir[1] + negDir[1]]);
  return posDir ?? negDir ?? frame.longDir;
}

function minEdgeLength(poly: Point[]): number {
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const l = distance(poly[i], poly[(i + 1) % poly.length]);
    if (l < m) m = l;
  }
  return m;
}

function vertexCountScore(n: number): number {
  if (n === 4) return 3.0;
  if (n === 5) return 1.1;
  if (n === 3) return -0.8;
  return -1.5;
}

export interface SubdividedBlockOptions {
  hub: Point;
  reach: number;
  lotArea: number;
  rowDepth: number;
}

export interface SubdividedBuilding {
  polygon: Point[];
  draw: number;
}

const MIN_BUILDING_AREA_M2 = 18;
const MIN_BUILDING_WIDTH_M = 2.3;
const MAX_ASPECT_RATIO = 4.5;
const MAX_RECURSION_DEPTH = 14;

/**
 * Partition a convex street-block buildable polygon completely by straight lines into gapless
 * quad-dominant building footprints (experimental 2D prototype for dense medieval European fabric).
 */
export function subdivideBlockIntoBuildings(
  ring: Point[],
  options: SubdividedBlockOptions,
  rng: Rng
): SubdividedBuilding[] {
  const cleanRoot = cleanPoly(ring);
  if (cleanRoot.length < 3 || !isSimplePolygon(cleanRoot) || area(cleanRoot) < MIN_BUILDING_AREA_M2) return [];

  const center = polygonCentroid(cleanRoot);
  const r = clamp(distance(center, options.hub) / Math.max(1, options.reach), 0, 1);

  // Denser, narrower frontages near the centre; slightly broader footprints toward the wall/outskirts.
  const targetFrontage = lerp(5.0, 6.6, r);
  const targetDepth = clamp(options.rowDepth * lerp(1.02, 0.86, r), 7.5, 11.2);
  const maxDepth = targetDepth * 1.28;
  const maxFrontage = targetFrontage * 1.55;
  const targetArea = clamp(options.lotArea * lerp(0.75, 1.05, r), 42, 84);

  const results: SubdividedBuilding[] = [];

  const trySplitAlong = (
    poly: Point[],
    cutNormal: Point,
    targetT: number,
    parentAspect: number
  ): { a: Point[]; b: Point[] } | undefined => {
    let lo = Infinity;
    let hi = -Infinity;
    const projections: number[] = [];
    for (const p of poly) {
      const v = dot(p, cutNormal);
      projections.push(v);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = hi - lo;
    if (span < 4.0) return undefined;

    const candidateTs = [targetT, targetT + 0.04, targetT - 0.04, targetT + 0.08, targetT - 0.08];
    // Also consider snapping directly to a nearby existing vertex to avoid tiny bevel edges.
    for (const v of projections) {
      const vt = (v - lo) / span;
      if (vt > 0.2 && vt < 0.8 && Math.abs(vt - targetT) <= 0.1) candidateTs.push(vt);
    }

    const aspectCeiling = Math.max(MAX_ASPECT_RATIO, parentAspect * 1.05);
    let bestScore = -Infinity;
    let bestPair: { a: Point[]; b: Point[] } | undefined;

    for (const t of candidateTs) {
      if (t <= 0.15 || t >= 0.85) continue;
      const offset = lo + span * t;
      const a = cleanPoly(clipHalfPlane(poly, cutNormal, offset));
      const b = cleanPoly(clipHalfPlane(poly, [-cutNormal[0], -cutNormal[1]], -offset));
      if (a.length < 3 || b.length < 3) continue;
      if (!isSimplePolygon(a) || !isSimplePolygon(b)) continue;
      const areaA = area(a);
      const areaB = area(b);
      if (areaA < MIN_BUILDING_AREA_M2 || areaB < MIN_BUILDING_AREA_M2) continue;
      if (meanWidth(a) < MIN_BUILDING_WIDTH_M || meanWidth(b) < MIN_BUILDING_WIDTH_M) continue;

      const frameA = orientedFrame(a);
      const frameB = orientedFrame(b);
      const aspectA = frameA.shortSpan > 1e-3 ? frameA.longSpan / frameA.shortSpan : Infinity;
      const aspectB = frameB.shortSpan > 1e-3 ? frameB.longSpan / frameB.shortSpan : Infinity;
      if (aspectA > aspectCeiling || aspectB > aspectCeiling) continue;

      const minEdgeA = minEdgeLength(a);
      const minEdgeB = minEdgeLength(b);
      const edgePenalty =
        (minEdgeA < 0.8 ? -3.0 : minEdgeA < 1.5 ? -1.0 : 0) + (minEdgeB < 0.8 ? -3.0 : minEdgeB < 1.5 ? -1.0 : 0);
      const ratioPenalty = -Math.abs(t - targetT) * 5.0;
      const aspectPenalty = -Math.max(0, aspectA - 2.6) * 0.4 - Math.max(0, aspectB - 2.6) * 0.4;
      const score =
        vertexCountScore(a.length) + vertexCountScore(b.length) + edgePenalty + ratioPenalty + aspectPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestPair = { a, b };
      }
    }
    return bestPair;
  };

  const splitRecursive = (poly: Point[], depth: number): void => {
    const polyArea = area(poly);
    const frame = orientedFrame(poly);
    const parentAspect = frame.shortSpan > 1e-3 ? frame.longSpan / frame.shortSpan : 1;

    const tooDeep = frame.shortSpan > maxDepth;
    const tooLong = frame.longSpan > maxFrontage;
    const tooLarge = polyArea > targetArea * 1.45;

    if (depth >= MAX_RECURSION_DEPTH || polyArea < MIN_BUILDING_AREA_M2 * 2.1 || (!tooDeep && !tooLong && !tooLarge)) {
      results.push({ polygon: poly, draw: rng() });
      return;
    }

    const longDir = balancedLongDirection(poly, frame);
    const spineNormal: Point = [-longDir[1], longDir[0]];

    // If the piece is still thicker than one house depth, split lengthwise (back-to-back spine) first;
    // otherwise slice transversely perpendicular to the street direction into individual lots.
    const spineT = rng.range(0.45, 0.55);
    const slices = Math.max(2, Math.round(frame.longSpan / targetFrontage));
    const leftCount = Math.floor(slices / 2);
    const jitter = Math.min(0.06, 0.22 / slices);
    const sliceT = clamp(leftCount / slices + rng.range(-jitter, jitter), 0.25, 0.75);

    const primary = tooDeep
      ? trySplitAlong(poly, spineNormal, spineT, parentAspect)
      : trySplitAlong(poly, longDir, sliceT, parentAspect);
    const split =
      primary ??
      (tooDeep
        ? trySplitAlong(poly, longDir, sliceT, parentAspect)
        : frame.shortSpan > targetDepth * 0.95
          ? trySplitAlong(poly, spineNormal, spineT, parentAspect)
          : undefined);

    if (!split) {
      results.push({ polygon: poly, draw: rng() });
      return;
    }
    splitRecursive(split.a, depth + 1);
    splitRecursive(split.b, depth + 1);
  };

  splitRecursive(cleanRoot, 0);
  return results;
}
