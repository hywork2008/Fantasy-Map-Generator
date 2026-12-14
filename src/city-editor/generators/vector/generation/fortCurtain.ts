import { pointInPolygon, polygonArea, polygonCentroid, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { STAIR_GRADE } from "@/city-editor/generators/roadGrading";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { ResolvedCastleSiteTerrain } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { HistoricalPeriod } from "@/types/historicalPeriod";

/**
 * How the fort's outer curtain takes its shape (docs/plan/ce-meshless-fort-structure-and-relief.md §3.1):
 * - `terrain-hugging`: a hill or crag fort's wall follows the ground it stands on (`buildFortCurtainPolygon`'s
 *   `hugTerrain`): turned along a ridge and drawn in to its brow where relief is already laid; where none is, the
 *   castle's hill is raised to the wall's shape afterwards (`castle-landform`'s `summitPolygon`).
 * - `polygonal`: a geometric plan (rectangle, trapezoid, regular or irregular polygon, bastioned trace) on any ground.
 * A multi-ward fort (§3.1's third row) is either, with an inner ward inside its outer curtain (`supportsFortMultiWard`).
 */
export type FortCurtainMode = "terrain-hugging" | "polygonal";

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

export const MULTI_WARD_MIN_GARRISON = 300;
const SINGLE_WARD_ONLY_STYLES = new Set([
  "ancient-castra",
  "late-roman-walled-town",
  "motte-bailey",
  "bastion-citadel"
]);

/** Whether a fort of `castleStyle` and `garrison` uses a multi-ward (inner + outer ward) layout (Phase F2). */
export function supportsFortMultiWard(castleStyle: string, garrison: number): boolean {
  return garrison >= MULTI_WARD_MIN_GARRISON && !SINGLE_WARD_ONLY_STYLES.has(castleStyle);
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
  /** A `terrain-hugging` curtain: with `height`, the shape is turned along the ground's ridge and drawn to its brow. */
  hugTerrain?: boolean;
  /** Optional custom terrain drop (m) from center to mark the brow when hugging terrain (default `BROW_DROP_METERS`). */
  browDropMeters?: number;
}

/** How far below the fort's centre the ground must fall to mark the brow its wall keeps to (as `contour`'s). */
const BROW_DROP_METERS = 4.5;
/** Least fall across the site for the ground to set the wall's lie: below it the site reads as flat. */
const MIN_RELIEF_METERS = 1.5;
const READING_DIRECTIONS = 16;

/**
 * The lie of the ground about `center` within `radius`: the bearing of its ridge (the axis it falls least along, both
 * ways), pointed to the end that falls further, a spur's tip. Undefined where the ground is too flat to read.
 */
export function fortRidgeBearing(center: Point, radius: number, height: (p: Point) => number): number | undefined {
  const top = height(center);
  const drops = Array.from({ length: READING_DIRECTIONS }, (_, i) => {
    const a = (i * Math.PI * 2) / READING_DIRECTIONS;
    // The nearer ring catches a brow inside the site; the farther its fall beyond.
    return Math.max(
      top - height([center[0] + Math.cos(a) * radius * 0.6, center[1] + Math.sin(a) * radius * 0.6]),
      top - height([center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius])
    );
  });
  if (Math.max(...drops) - Math.min(...drops) < MIN_RELIEF_METERS) return undefined;
  const half = READING_DIRECTIONS / 2;
  let best = 0;
  for (let i = 1; i < half; i++) if (drops[i] + drops[i + half] < drops[best] + drops[best + half]) best = i;
  const end = drops[best + half] > drops[best] ? best + half : best;
  return (end * Math.PI * 2) / READING_DIRECTIONS;
}

/**
 * Draw each vertex of a local (unrotated) outline toward the brow where the ground falls `BROW_DROP_METERS` below the
 * centre along its bearing: halfway, within 0.7–1.3 of its own reach, so the template's character stays. A bearing
 * with no brow in reach keeps its vertex.
 */
function drawToBrow(
  local: Point[],
  center: Point,
  angle: number,
  height: (p: Point) => number,
  dropMeters = BROW_DROP_METERS
): Point[] {
  const top = height(center),
    c = Math.cos(angle),
    s = Math.sin(angle);
  return local.map(([x, y]) => {
    const r = Math.hypot(x, y);
    if (r < 1e-6) return [x, y] as Point;
    const ux = x / r,
      uy = y / r,
      wx = ux * c - uy * s,
      wy = ux * s + uy * c,
      step = Math.max(2, r * 0.05);
    let brow: number | undefined;
    for (let probe = r * 0.6; probe <= r * 1.4 + 1e-6; probe += step) {
      if (top - height([center[0] + wx * probe, center[1] + wy * probe]) > dropMeters) {
        brow = probe;
        break;
      }
    }
    if (brow === undefined) return [x, y] as Point;
    const reach = Math.max(r * 0.7, Math.min(r * 1.3, (r + brow) / 2));
    return [ux * reach, uy * reach] as Point;
  });
}

/**
 * Generate a freeform (non-square) fort precinct polygon of `targetAreaM2` around `center`, oriented by `angle`.
 * Validates that `offsetRing` produces a clean curtain and inner court, falling back to a hexagon or rectangle if needed.
 */
export function buildFortCurtainPolygon(
  center: Point,
  targetAreaM2: number,
  bearing: number,
  seed: string,
  kind: FortCurtainShapeKind,
  options: FortCurtainPolygonOptions = {}
): VectorPolygon {
  const rng = makeRng(`${seed}:fort:poly:${kind}`);
  let angle = bearing;
  const inset = options.insetMeters ?? DEFAULT_INSET_METERS;
  const baseRadius = Math.sqrt(targetAreaM2 / Math.PI);
  const maxAspect = Math.max(1.25, targetAreaM2 / (inset * 2 + 26) ** 2);

  let effectiveKind = kind;
  if (effectiveKind === "contour" && !options.height) {
    effectiveKind = "crag-spur";
  }
  // A terrain-hugging wall lies along the ground's ridge, its narrow end (a spur's, +X) toward the end that falls away.
  const hug = options.hugTerrain && options.height ? options.height : undefined;
  if (hug && effectiveKind !== "contour") angle = fortRidgeBearing(center, baseRadius, hug) ?? angle;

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
        // Narrower toward the spur's tip (+X, away from the approach's side) and broader toward its neck (-X).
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
      const drop = options.browDropMeters ?? BROW_DROP_METERS;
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

  if (hug && effectiveKind !== "contour") {
    const hugging = normalizePolygon(
      drawToBrow(local, center, angle, hug, options.browDropMeters ?? BROW_DROP_METERS),
      center,
      targetAreaM2,
      angle
    );
    if (isValidFortPrecinct(hugging, inset)) return { outer: hugging, holes: [] };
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

/** How far inside a stronghold's brow the curtain's outer face stands: room for its footing on the rock (§9). */
export const BROW_CURTAIN_SETBACK_METERS = 3;
/** Shortest side a brow-following curtain keeps: its towers stand at the corners. */
const BROW_CURTAIN_MIN_SIDE_METERS = 10;
/** Largest precinct a brow-following curtain may take, per square metre the castle asked for: a broad rock (a mesa)
 * holds a castle on part of it, not a curtain round the whole. */
const BROW_CURTAIN_MAX_AREA_SHARE = 1.8;

/**
 * A precinct whose curtain keeps to a stronghold's brow (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §9):
 * its outer face `BROW_CURTAIN_SETBACK_METERS` inside the cliff's top, its corners thinned to sides of at least
 * `BROW_CURTAIN_MIN_SIDE_METERS`. Undefined where the brow would take too large a precinct or none valid.
 */
export function buildBrowCurtainPolygon(
  brow: Point[],
  targetAreaM2: number,
  insetMeters: number,
  wallMeters: number,
  /** The gate's side: there the curtain stands back from the brow by `depthMeters`, leaving the summit before the
   * gate to its approach (a neck's ditch, a barbican, a viaduct's abutment). */
  front?: { bearing: number; depthMeters: number }
): VectorPolygon | undefined {
  const centre = polygonCentroid(brow),
    ring = ensureCcw(
      front
        ? brow.map(p => {
            const dx = p[0] - centre[0],
              dy = p[1] - centre[1],
              r = Math.hypot(dx, dy) || 1,
              facing = Math.cos(Math.atan2(dy, dx) - front.bearing);
            // Back along the gate's side, most at its middle, none beyond 60° of it.
            const back = facing > 0.5 ? front.depthMeters * ((facing - 0.5) / 0.5) : 0,
              keep = Math.max(r * 0.35, r - back) / r;
            return [centre[0] + dx * keep, centre[1] + dy * keep] as Point;
          })
        : brow
    );
  let outer: Point[];
  try {
    // The curtain's centre line stands `insetMeters` inside the precinct's edge, its outer face half a wall nearer.
    outer = offsetRing(ring, insetMeters - wallMeters / 2 - BROW_CURTAIN_SETBACK_METERS);
  } catch {
    return undefined;
  }
  const kept: Point[] = [];
  for (const p of outer)
    if (!kept.length || distance(p, kept[kept.length - 1]) >= BROW_CURTAIN_MIN_SIDE_METERS) kept.push(p);
  while (kept.length > 3 && distance(kept[0], kept[kept.length - 1]) < BROW_CURTAIN_MIN_SIDE_METERS) kept.pop();
  const area = Math.abs(regionArea({ outer: kept, holes: [] }));
  if (area > targetAreaM2 * BROW_CURTAIN_MAX_AREA_SHARE || area < targetAreaM2 * 0.6) return undefined;
  const candidate = ensureCcw(kept);
  return isValidFortPrecinct(candidate, insetMeters) ? { outer: candidate, holes: [] } : undefined;
}

export interface FortMultiWardPlan {
  layout: "concentric" | "bailey-and-keep";
  /** Closed curtain centerline ring of the inner ward (CCW). */
  innerRing: Point[];
  /** Elevation rise of the inner ward above the outer ward floor (3.0–8.0 m). */
  innerWardRiseMeters: number;
  /** Gate point on the inner ward curtain facing the outer gate. */
  innerGate: Point;
  /** Connecting ramp or flight of steps from the outer ward floor up to the inner gate. */
  innerRamp: FortInnerRamp;
}

/**
 * The way up from the outer ward to the inner ward's gate (§3.3): a ramp at a grade a horse or a pushed cart climbs, or
 * past that a flight of steps; square to the gate, or along the inner curtain's foot to a landing before the gate.
 */
export interface FortInnerRamp {
  /** Foot of the climb, on the outer ward's floor. */
  from: Point;
  /** Head of the climb, at the inner ward's level. */
  to: Point;
  /** Where the level landing from `to` meets the inner gate: `to` itself for a climb square to the gate. */
  gate: Point;
  widthMeters: number;
  /** The climb's footprint (the landing's is `landing`). */
  polygon: Point[];
  /** The landing's footprint between the climb's head and the gate, for a climb along the curtain. */
  landing?: Point[];
  /** A ramp (at most `INNER_RAMP_MAX_GRADE`) or a flight of steps (at most `STAIR_GRADE`). */
  kind: "ramp" | "stair";
  /** Rise over run of the climb. */
  grade: number;
}

/** The gentlest an inner ward's ramp is laid where the outer ward has room: a loaded cart behind oxen. */
const INNER_RAMP_EASY_GRADE = 0.15;
/** The steepest an inner ward's ramp is laid: a lightly loaded cart, pushed. Past it the way up is a flight of steps. */
export const INNER_RAMP_MAX_GRADE = 0.2;
/** The least rise between the wards (§3.3): a ward whose way up cannot climb it even by steps is no ward apart. */
const MIN_INNER_RISE_METERS = 3;
const INNER_RAMP_WIDTH_METERS = 4.5;
/**
 * The ground kept between the way up and the outer curtain, past its whole length (design doc 1 §5.2): first a cart's
 * way round it, then a foot and pack way; with neither, the way up is laid as before.
 */
const INNER_RAMP_PASS_METERS = [7.5, 6, 0] as const;

/** A rectangle of `width` along `a`–`b`, lengthened `pad` at both ends and widened `pad` either side. */
function stripRect(a: Point, b: Point, width: number, pad = 0): Point[] {
  const len = distance(a, b) || 1,
    u: Point = [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
    n: Point = [-u[1] * (width / 2 + pad), u[0] * (width / 2 + pad)],
    p: Point = [a[0] - u[0] * pad, a[1] - u[1] * pad],
    q: Point = [b[0] + u[0] * pad, b[1] + u[1] * pad];
  return [
    [p[0] + n[0], p[1] + n[1]],
    [q[0] + n[0], q[1] + n[1]],
    [q[0] - n[0], q[1] - n[1]],
    [p[0] - n[0], p[1] - n[1]]
  ];
}

/** The ground an inner ward's way up takes, its climb and its landing, each widened and lengthened by `pad`. */
export function fortInnerRampFootprints(ramp: FortInnerRamp, pad = 0): Point[][] {
  return [
    stripRect(ramp.from, ramp.to, ramp.widthMeters, pad),
    ...(distance(ramp.to, ramp.gate) > 0.5 ? [stripRect(ramp.to, ramp.gate, ramp.widthMeters, pad)] : [])
  ];
}

/**
 * Build a two-tier multi-ward layout (inner ward + outer ward with an elevation step of 3–8 m and a connecting stone
 * stair/ramp) inside `outerRing` (docs/plan/ce-meshless-fort-structure-and-relief.md §3.3, Phase F2).
 */
export function buildFortMultiWardPlan(
  outerRing: Point[],
  outerGate: Point,
  options: {
    seed: string;
    terrain: ResolvedCastleSiteTerrain;
    castleStyle: string;
    wallWidthMeters?: number;
    /** Optional natural terrain elevation function to seat the inner ward on the highest natural lobe. */
    heightAt?: (p: Point) => number;
  }
): FortMultiWardPlan | undefined {
  const outerArea = Math.abs(regionArea({ outer: outerRing, holes: [] }));
  const outerSide = Math.sqrt(outerArea);
  if (outerArea < 4000 || outerSide < 60) return undefined;

  const rng = makeRng(`${options.seed}:fort:multiWard`);
  const wallWidth = options.wallWidthMeters ?? 4.2;
  const rawRise =
    options.terrain === "steep-hill" || options.terrain === "cliff-crag"
      ? 5.0 + rng() * 3.0
      : options.terrain === "low-hill"
        ? 4.0 + rng() * 2.0
        : 3.0 + rng() * 2.0;
  let innerWardRiseMeters = Math.round(rawRise * 10) / 10;

  let safeOuter: Point[] | undefined;
  for (const band of [Math.max(10, Math.min(18, outerSide * 0.14)), 10]) {
    try {
      const candidate = offsetRing(outerRing, -band);
      if (candidate.length >= 4 && simpleContour(candidate, true)) {
        safeOuter = candidate;
        break;
      }
    } catch {
      // try smaller band
    }
  }
  if (!safeOuter) return undefined;

  const insideRing = (candidate: Point[], container: Point[]) => {
    if (!candidate.every(p => pointInPolygon(p, container))) return false;
    for (let i = 0; i < candidate.length; i++) {
      const a = candidate[i];
      const b = candidate[(i + 1) % candidate.length];
      for (let j = 0; j < container.length; j++) {
        if (segmentsIntersect(a, b, container[j], container[(j + 1) % container.length])) return false;
      }
    }
    return true;
  };

  let layout: FortMultiWardPlan["layout"] = "bailey-and-keep";
  let innerRaw: Point[] | undefined;
  if (options.castleStyle === "concentric") {
    layout = "concentric";
    const wardBand = Math.min(24, Math.max(12, outerSide * 0.17));
    try {
      const candidate = offsetRing(outerRing, -wardBand);
      if (candidate.length >= 4 && simpleContour(candidate, true)) innerRaw = candidate;
    } catch {
      innerRaw = undefined;
    }
    innerRaw ??= safeOuter;
  } else {
    const center = polygonCentroid(outerRing);
    const baseAngle = Math.atan2(center[1] - outerGate[1], center[0] - outerGate[0]);
    const scale = 0.54 + rng() * 0.08;
    const angleOffsetsDeg = options.heightAt ? [0, -30, 30, -60, 60] : [0];
    let bestElevation = -Infinity;
    for (const deg of angleOffsetsDeg) {
      const ang = baseAngle + (deg * Math.PI) / 180;
      const dir: Point = [Math.cos(ang), Math.sin(ang)];
      for (let shift = outerSide * 0.35; shift >= 0; shift -= 2) {
        const shifted = outerRing.map(
          p =>
            [
              center[0] + dir[0] * shift + (p[0] - center[0]) * scale,
              center[1] + dir[1] * shift + (p[1] - center[1]) * scale
            ] as Point
        );
        if (insideRing(shifted, safeOuter)) {
          if (options.heightAt) {
            const elev = options.heightAt(polygonCentroid(shifted));
            if (elev > bestElevation + 1e-6) {
              bestElevation = elev;
              innerRaw = shifted;
            }
          } else {
            innerRaw = shifted;
          }
          break;
        }
      }
      if (innerRaw && !options.heightAt) break;
    }
    if (!innerRaw) {
      const wardBand = Math.min(24, Math.max(12, outerSide * 0.18));
      try {
        const candidate = offsetRing(outerRing, -wardBand);
        if (candidate.length >= 4 && simpleContour(candidate, true)) innerRaw = candidate;
      } catch {
        innerRaw = undefined;
      }
      innerRaw ??= safeOuter;
    }
  }

  const innerRing = ensureCcw(innerRaw);
  if (innerRing.length < 4 || !simpleContour(innerRing, true)) return undefined;
  if (Math.abs(regionArea({ outer: innerRing, holes: [] })) < 600) return undefined;

  let innerCourt: Point[];
  try {
    innerCourt = offsetRing(innerRing, -(wallWidth / 2 + 2));
  } catch {
    return undefined;
  }
  if (innerCourt.length < 3 || !simpleContour(innerCourt, true)) return undefined;
  if (Math.abs(regionArea({ outer: innerCourt, holes: [] })) < 250) return undefined;

  for (const p of innerRing) {
    let minDist = Infinity;
    for (let i = 0; i < outerRing.length; i++) {
      minDist = Math.min(minDist, pointSegmentDistance(p, outerRing[i], outerRing[(i + 1) % outerRing.length]));
    }
    if (minDist < 8) return undefined;
  }

  const edges = innerRing.map((a, i) => {
    const b = innerRing[(i + 1) % innerRing.length];
    return { a, b, len: distance(a, b) };
  });
  const candidateEdges = edges.some(e => e.len >= 12) ? edges.filter(e => e.len >= 12) : edges;
  let bestGate: { point: Point; a: Point; b: Point; dist: number } | undefined;
  for (const { a, b, len } of candidateEdges) {
    if (len < 1e-6) continue;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const tRaw = ((outerGate[0] - a[0]) * dx + (outerGate[1] - a[1]) * dy) / (len * len);
    const t = Math.max(0.3, Math.min(0.7, tRaw));
    const point: Point = [a[0] + dx * t, a[1] + dy * t];
    const d = distance(point, outerGate);
    if (!bestGate || d < bestGate.dist) bestGate = { point, a, b, dist: d };
  }
  if (!bestGate) return undefined;

  const innerGate = bestGate.point;
  const edgeLen = distance(bestGate.a, bestGate.b) || 1;
  const along: Point = [(bestGate.b[0] - bestGate.a[0]) / edgeLen, (bestGate.b[1] - bestGate.a[1]) / edgeLen];
  const innerCenter = polygonCentroid(innerRing);
  let outward: Point = [-along[1], along[0]];
  if ((innerGate[0] - innerCenter[0]) * outward[0] + (innerGate[1] - innerCenter[1]) * outward[1] < 0) {
    outward = [-outward[0], -outward[1]];
  }

  // The way up: square out from the gate, or along the inner curtain's foot either way to a landing before the gate.
  // Each is laid as long as the outer ward lets it, clear of both curtains, up to the run an easy ramp needs; the
  // longest makes the gentlest climb.
  const halfW = INNER_RAMP_WIDTH_METERS / 2,
    innerClear = wallWidth / 2 + halfW + 0.5,
    landingAt: Point = [innerGate[0] + outward[0] * innerClear, innerGate[1] + outward[1] * innerClear],
    wantedRun = innerWardRiseMeters / INNER_RAMP_EASY_GRADE,
    ringDistance = (p: Point, ring: Point[]) => {
      let d = Infinity;
      for (let i = 0; i < ring.length; i++)
        d = Math.min(d, pointSegmentDistance(p, ring[i], ring[(i + 1) % ring.length]));
      return d;
    };
  /** The climbs that leave `pass` metres of the outer ward open between them and the outer curtain. */
  const climbsKeeping = (pass: number) => {
    const outerClear = wallWidth / 2 + halfW + 1.5 + pass,
      clearAt = (p: Point, fromInner: number) =>
        pointInPolygon(p, outerRing) &&
        !pointInPolygon(p, innerRing) &&
        ringDistance(p, outerRing) >= outerClear &&
        ringDistance(p, innerRing) >= fromInner,
      /** How far a climb from `head` reaches along `dir` before it meets a curtain, in whole metres up to `wantedRun`. */
      reach = (head: Point, dir: Point, fromInner: (t: number) => number) => {
        let run = 0;
        for (let t = 1; t <= wantedRun; t++) {
          if (!clearAt([head[0] + dir[0] * t, head[1] + dir[1] * t], fromInner(t))) break;
          run = t;
        }
        return run;
      };
    const climbs: { from: Point; to: Point; run: number }[] = [];
    // Square to the gate: it leaves the curtain, so only its foot need stand clear of it.
    const square = reach(innerGate, outward, t => Math.min(innerClear, t));
    climbs.push({
      to: innerGate,
      from: [innerGate[0] + outward[0] * square, innerGate[1] + outward[1] * square],
      run: square
    });
    if (clearAt(landingAt, innerClear - 0.5))
      for (const sign of [1, -1]) {
        const dir: Point = [along[0] * sign, along[1] * sign],
          run = reach(landingAt, dir, () => innerClear - 0.5);
        climbs.push({ to: landingAt, from: [landingAt[0] + dir[0] * run, landingAt[1] + dir[1] * run], run });
      }
    return climbs.reduce((a, b) => (b.run > a.run + 0.5 ? b : a));
  };
  // A way up whose foot stands against the outer curtain cuts the outer ward in two, and its foot is reached from
  // one side only: the widest pass that still leaves a climb a ward's rise is kept.
  let best: { from: Point; to: Point; run: number } | undefined;
  for (const pass of INNER_RAMP_PASS_METERS) {
    const climb = climbsKeeping(pass);
    if (climb.run >= 5 && Math.floor(climb.run * STAIR_GRADE * 10) / 10 >= MIN_INNER_RISE_METERS) {
      best = climb;
      break;
    }
  }
  if (!best) return undefined;
  // A climb steeper than a flight of steps lowers the inner ward to what its steps climb, while it stays a ward apart.
  const rise = Math.min(innerWardRiseMeters, Math.floor(best.run * STAIR_GRADE * 10) / 10);
  if (rise < MIN_INNER_RISE_METERS) return undefined;
  innerWardRiseMeters = rise;
  const grade = rise / best.run,
    innerRamp: FortInnerRamp = {
      from: best.from,
      to: best.to,
      gate: innerGate,
      widthMeters: INNER_RAMP_WIDTH_METERS,
      polygon: stripRect(best.from, best.to, INNER_RAMP_WIDTH_METERS),
      ...(distance(best.to, innerGate) > 0.5
        ? { landing: stripRect(best.to, innerGate, INNER_RAMP_WIDTH_METERS) }
        : {}),
      kind: grade <= INNER_RAMP_MAX_GRADE + 1e-9 ? "ramp" : "stair",
      grade
    };

  return {
    layout,
    innerRing,
    innerWardRiseMeters,
    innerGate,
    innerRamp
  };
}
