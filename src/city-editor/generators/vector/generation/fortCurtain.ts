import { pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { ResolvedCastleSiteTerrain } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { HistoricalPeriod } from "@/types/historicalPeriod";

export type FortCurtainMode = "terrain-hugging" | "polygonal" | "multi-ward";

export type FortCurtainShapeKind =
  | "ridge"
  | "crag-spur"
  | "contour"
  | "castrum-rect"
  | "trapezoid"
  | "pentagon"
  | "hexagon"
  | "heptagon"
  | "octagon"
  | "irregular-poly";

export interface FortCurtainPlan {
  mode: FortCurtainMode;
  shapeKind: FortCurtainShapeKind;
  /** Target area enclosed by the curtain wall (m²). */
  targetCurtainAreaM2: number;
  /** Target precinct area including curtain inset / moat margin (m²). */
  targetPrecinctAreaM2: number;
  /** Curtain inset from precinct boundary (m). */
  insetMeters: number;
}

const DEFAULT_INSET_METERS = 8;
const MOAT_INSET_METERS = 14;
const BASTION_INSET_SHARE = 0.15;
const BASTION_CURTAIN_RATIO = 0.7;
const MAX_CURTAIN_AREA_M2 = 42000;
const MAX_PRECINCT_AREA_M2 = 48000;
const MIN_FALLBACK_PRECINCT_AREA_M2 = 1800;

/**
 * Continuous target area inside the fort's curtain wall (docs/plan/ce-meshless-fort-structure-and-relief.md §3.2):
 * - <= 80 garrison: 2,000–4,500 m²
 * - 80–350 garrison: 4,500–14,000 m²
 * - 350–1,000 garrison: 14,000–32,000 m²
 * - > 1,000 garrison: 32,000–42,000 m²
 */
export function fortTargetCurtainArea(garrison: number): number {
  const g = Math.max(0, garrison);
  if (g <= 80) return 2000 + (g / 80) * 2500;
  if (g <= 350) return 4500 + ((g - 80) / 270) * 9500;
  if (g <= 1000) return 14000 + ((g - 350) / 650) * 18000;
  return Math.min(MAX_CURTAIN_AREA_M2, 32000 + ((g - 1000) / 1000) * 10000);
}

/**
 * Precinct area required around a fort's curtain of `curtainAreaM2` to leave room for the curtain inset, moat,
 * or bastion traces.
 */
export function fortPrecinctAreaForCurtain(
  curtainAreaM2: number,
  options: { moat?: boolean; bastioned?: boolean } = {}
): number {
  const baseInset = options.moat ? MOAT_INSET_METERS : DEFAULT_INSET_METERS;
  const s = Math.sqrt(Math.max(100, curtainAreaM2));
  const sPrecinct = options.bastioned ? Math.max(s + 2 * baseInset, s / BASTION_CURTAIN_RATIO) : s + 2 * baseInset;
  return Math.min(MAX_PRECINCT_AREA_M2, sPrecinct * sPrecinct);
}

/** Target precinct area for a fort of `garrison` soldiers. */
export function fortTargetPrecinctArea(
  garrison: number,
  options: { moat?: boolean; bastioned?: boolean } = {}
): number {
  return fortPrecinctAreaForCurtain(fortTargetCurtainArea(garrison), options);
}

/** Descending fallback area sequence when terrain, water, or map boundaries constrain the fort's full target area. */
export function fortAreaFallbackSequence(
  targetPrecinctAreaM2: number,
  minAreaM2 = MIN_FALLBACK_PRECINCT_AREA_M2
): number[] {
  const scales = [1.0, 0.82, 0.65, 0.5, 0.35, 0.22];
  const out: number[] = [];
  for (const k of scales) {
    const area = Math.round(targetPrecinctAreaM2 * k);
    if (area < minAreaM2) continue;
    if (!out.length || out[out.length - 1] - area > 50) out.push(area);
  }
  if (targetPrecinctAreaM2 >= minAreaM2 && (!out.length || out[out.length - 1] > minAreaM2 + 50)) {
    out.push(minAreaM2);
  }
  return out.length ? out : [Math.max(targetPrecinctAreaM2, 1200)];
}

export interface FortCurtainPlanOptions {
  seed: string;
  garrison: number;
  terrain: ResolvedCastleSiteTerrain;
  historicalPeriod?: HistoricalPeriod;
  castleStyle: string;
  moat?: boolean;
  hasExistingRelief?: boolean;
  explicitPrecinctAreaM2?: number;
}

/** Choose the fort's freeform curtain mode, polygon shape kind, and continuous target area (Phase F1). */
export function resolveFortCurtainPlan(options: FortCurtainPlanOptions): FortCurtainPlan {
  const rng = makeRng(`${options.seed}:fort:curtain`);
  const bastioned = options.castleStyle === "bastion-citadel";
  const motte = options.castleStyle === "motte-bailey";
  const baseInset = options.moat ? MOAT_INSET_METERS : DEFAULT_INSET_METERS;
  const targetCurtainAreaM2 = fortTargetCurtainArea(options.garrison);
  const targetPrecinctAreaM2 =
    options.explicitPrecinctAreaM2 ??
    fortPrecinctAreaForCurtain(targetCurtainAreaM2, { moat: options.moat, bastioned });
  const insetMeters = bastioned
    ? Math.max(baseInset, Math.sqrt(targetPrecinctAreaM2) * BASTION_INSET_SHARE)
    : baseInset;

  let mode: FortCurtainMode;
  let shapeKind: FortCurtainShapeKind;

  if (bastioned) {
    mode = "polygonal";
    if (options.garrison < 150) shapeKind = "pentagon";
    else if (options.garrison < 500) shapeKind = rng() < 0.6 ? "pentagon" : "hexagon";
    else shapeKind = rng() < 0.55 ? "hexagon" : "heptagon";
  } else if (motte) {
    mode = options.terrain === "steep-hill" || options.terrain === "cliff-crag" ? "terrain-hugging" : "polygonal";
    shapeKind = rng() < 0.5 ? "irregular-poly" : "trapezoid";
  } else if (options.terrain === "steep-hill" || options.terrain === "cliff-crag") {
    mode = "terrain-hugging";
    if (options.hasExistingRelief && rng() < 0.35) shapeKind = "contour";
    else shapeKind = rng() < 0.48 ? "ridge" : "crag-spur";
  } else if (
    options.historicalPeriod === "classicalAntiquity" ||
    options.historicalPeriod === "lateAntiquity" ||
    options.castleStyle === "ancient-castra" ||
    options.castleStyle === "late-roman-walled-town"
  ) {
    mode = "polygonal";
    const r = rng();
    shapeKind = r < 0.72 ? "castrum-rect" : r < 0.86 ? "trapezoid" : "irregular-poly";
  } else {
    mode = "polygonal";
    const r = rng();
    if (r < 0.38) shapeKind = "irregular-poly";
    else if (r < 0.56) shapeKind = options.garrison >= 300 ? "hexagon" : "pentagon";
    else if (r < 0.74) shapeKind = "trapezoid";
    else if (r < 0.88) shapeKind = "castrum-rect";
    else shapeKind = options.garrison >= 350 ? "octagon" : "heptagon";
  }

  return {
    mode,
    shapeKind,
    targetCurtainAreaM2,
    targetPrecinctAreaM2,
    insetMeters
  };
}

function ensureCcw(ring: Point[]): Point[] {
  // `polygonArea` returns negative for counter-clockwise rings in plan coordinates.
  return polygonArea(ring) > 0 ? [...ring].reverse() : ring;
}

function normalizePolygon(local: Point[], center: Point, targetAreaM2: number, angle: number): Point[] {
  const rawArea = Math.abs(regionArea({ outer: local, holes: [] }));
  const scale = rawArea > 1e-3 ? Math.sqrt(targetAreaM2 / rawArea) : 1;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return ensureCcw(
    local.map(([x, y]) => [center[0] + (x * c - y * s) * scale, center[1] + (x * s + y * c) * scale] as Point)
  );
}

/** Verify that the precinct ring and its inset curtain + inner court satisfy all geometry invariants. */
function isValidFortPrecinct(outer: Point[], insetMeters: number): boolean {
  if (outer.length < 4 || !simpleContour(outer, true)) return false;
  let curtain: Point[];
  try {
    curtain = offsetRing(outer, -insetMeters);
  } catch {
    return false;
  }
  if (curtain.length < 4 || !simpleContour(curtain, true)) return false;
  if (Math.abs(regionArea({ outer: curtain, holes: [] })) < 120) return false;
  if (!curtain.every(p => pointInPolygon(p, outer))) return false;
  for (let i = 0; i < curtain.length; i++) {
    if (distance(curtain[i], curtain[(i + 1) % curtain.length]) < 8) return false;
  }
  try {
    const court = offsetRing(curtain, -4.5);
    if (court.length < 3 || !simpleContour(court, true)) return false;
    if (Math.abs(regionArea({ outer: court, holes: [] })) <= 40) return false;
  } catch {
    return false;
  }
  return true;
}

function regularNgons(n: number, baseRadius: number, aspect = 1): Point[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i * Math.PI * 2) / n;
    return [Math.cos(a) * baseRadius * Math.sqrt(aspect), (Math.sin(a) * baseRadius) / Math.sqrt(aspect)] as Point;
  });
}

function rectLocal(baseRadius: number, aspect: number): Point[] {
  const rx = baseRadius * Math.sqrt(aspect);
  const ry = baseRadius / Math.sqrt(aspect);
  return [
    [-rx, -ry],
    [rx, -ry],
    [rx, ry],
    [-rx, ry]
  ];
}

export interface FortCurtainPolygonOptions {
  insetMeters?: number;
  bastioned?: boolean;
  height?: (p: Point) => number;
}

/**
 * Generate a freeform (non-square) fort precinct polygon of `targetAreaM2` around `center`, oriented by `angle`.
 * Validates that `offsetRing` produces a clean curtain and inner court, falling back to a hexagon or rectangle if needed.
 */
export function buildFortCurtainPolygon(
  center: Point,
  targetAreaM2: number,
  angle: number,
  seed: string,
  kind: FortCurtainShapeKind,
  options: FortCurtainPolygonOptions = {}
): VectorPolygon {
  const rng = makeRng(`${seed}:fort:poly:${kind}`);
  const inset = options.insetMeters ?? DEFAULT_INSET_METERS;
  const baseRadius = Math.sqrt(targetAreaM2 / Math.PI);
  const maxAspect = Math.max(1.25, targetAreaM2 / (inset * 2 + 26) ** 2);

  let effectiveKind = kind;
  if (effectiveKind === "contour" && !options.height) {
    effectiveKind = "crag-spur";
  }

  let local: Point[];
  switch (effectiveKind) {
    case "castrum-rect": {
      const aspect = Math.min(maxAspect, 1.35 + rng() * 0.3);
      local = rectLocal(baseRadius, aspect);
      break;
    }
    case "trapezoid": {
      const aspect = Math.min(maxAspect, 1.2 + rng() * 0.3);
      const rx = baseRadius * Math.sqrt(aspect);
      const ry = baseRadius / Math.sqrt(aspect);
      const topRatio = 0.62 + rng() * 0.18;
      const shear = (rng() - 0.5) * 0.12 * rx;
      local = [
        [-rx, -ry],
        [rx, -ry],
        [rx * topRatio + shear, ry],
        [-rx * topRatio + shear, ry]
      ];
      break;
    }
    case "pentagon":
    case "hexagon":
    case "heptagon":
    case "octagon": {
      const n =
        effectiveKind === "pentagon" ? 5 : effectiveKind === "hexagon" ? 6 : effectiveKind === "heptagon" ? 7 : 8;
      if (options.bastioned) {
        local = regularNgons(n, baseRadius);
      } else {
        const aspect = Math.min(maxAspect, 1.08 + rng() * 0.16);
        const sx = Math.sqrt(aspect);
        const sy = 1 / sx;
        local = Array.from({ length: n }, (_, i) => {
          const a = (i * Math.PI * 2) / n + (rng() - 0.5) * 0.12;
          const r = baseRadius * (0.94 + rng() * 0.12);
          return [Math.cos(a) * r * sx, Math.sin(a) * r * sy] as Point;
        });
      }
      break;
    }
    case "irregular-poly": {
      const n = 5 + Math.floor(rng() * 3);
      const aspect = Math.min(maxAspect, 1.12 + rng() * 0.28);
      const sx = Math.sqrt(aspect);
      const sy = 1 / sx;
      local = Array.from({ length: n }, (_, i) => {
        const a = (i * Math.PI * 2) / n + (rng() - 0.5) * 0.24;
        const r = baseRadius * (0.85 + rng() * 0.3);
        return [Math.cos(a) * r * sx, Math.sin(a) * r * sy] as Point;
      });
      break;
    }
    case "ridge": {
      const aspect = Math.min(maxAspect, 1.55 + rng() * 0.55);
      const rx = baseRadius * Math.sqrt(aspect);
      const ry = baseRadius / Math.sqrt(aspect);
      const jitter = () => 0.92 + rng() * 0.16;
      const bend = (rng() - 0.5) * 0.16 * ry;
      if (rng() < 0.5) {
        local = [
          [rx * jitter(), 0],
          [rx * 0.45 * jitter(), ry * 0.95 * jitter() + bend],
          [-rx * 0.45 * jitter(), ry * 0.92 * jitter() + bend * 0.6],
          [-rx * jitter(), 0],
          [-rx * 0.45 * jitter(), -ry * 0.92 * jitter() + bend * 0.6],
          [rx * 0.45 * jitter(), -ry * 0.95 * jitter() + bend]
        ];
      } else {
        local = [
          [rx * jitter(), 0],
          [rx * 0.62 * jitter(), ry * 0.78 * jitter() + bend * 0.7],
          [0, ry * jitter() + bend],
          [-rx * 0.62 * jitter(), ry * 0.78 * jitter() + bend * 0.7],
          [-rx * jitter(), 0],
          [-rx * 0.62 * jitter(), -ry * 0.78 * jitter() + bend * 0.5],
          [0, -ry * jitter() + bend * 0.8],
          [rx * 0.62 * jitter(), -ry * 0.78 * jitter() + bend * 0.5]
        ];
      }
      break;
    }
    case "crag-spur": {
      const n = 6 + Math.floor(rng() * 4);
      const aspect = Math.min(maxAspect, 1.2 + rng() * 0.45);
      const sx = Math.sqrt(aspect);
      const sy = 1 / sx;
      local = Array.from({ length: n }, (_, i) => {
        const a = (i * Math.PI * 2) / n + (rng() - 0.5) * 0.18;
        // Narrower toward the approach (+X) and broader toward the cliff flank (-X).
        const taper = 1 - 0.16 * Math.cos(a);
        const r = baseRadius * taper * (0.84 + rng() * 0.32);
        return [Math.cos(a) * r * sx, Math.sin(a) * r * sy] as Point;
      });
      break;
    }
    case "contour": {
      const height = options.height!;
      const n = 7 + (rng() < 0.5 ? 1 : 0);
      const summit = height(center);
      const drop = 4.5;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const radii = Array.from({ length: n }, (_, i) => {
        const a = (i * Math.PI * 2) / n;
        let r = baseRadius * 0.7;
        for (let probe = baseRadius * 0.7; probe <= baseRadius * 1.35; probe += 5) {
          const lx = Math.cos(a) * probe;
          const ly = Math.sin(a) * probe;
          const wx = center[0] + (lx * c - ly * s);
          const wy = center[1] + (lx * s + ly * c);
          if (summit - height([wx, wy]) > drop) break;
          r = probe;
        }
        return Math.max(baseRadius * 0.68, Math.min(baseRadius * 1.32, r));
      });
      local = radii.map((r, i) => {
        const a = (i * Math.PI * 2) / n;
        return [Math.cos(a) * r, Math.sin(a) * r] as Point;
      });
      break;
    }
  }

  const candidate = normalizePolygon(local, center, targetAreaM2, angle);
  if (isValidFortPrecinct(candidate, inset)) return { outer: candidate, holes: [] };

  const hex = normalizePolygon(regularNgons(6, baseRadius), center, targetAreaM2, angle);
  if (isValidFortPrecinct(hex, inset)) return { outer: hex, holes: [] };

  return {
    outer: normalizePolygon(rectLocal(baseRadius, Math.min(maxAspect, 1.4)), center, targetAreaM2, angle),
    holes: []
  };
}
