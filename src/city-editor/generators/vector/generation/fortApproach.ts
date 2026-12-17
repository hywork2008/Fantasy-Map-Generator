import { nearestOnPolyline, pointInPolygon, segmentSegmentHit, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type {
  CastleSiteTerrain,
  FortApproachMode,
  ResolvedCastleSiteTerrain,
  ResolvedFortApproachMode
} from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import { resolveBridgeSkewLimit } from "@/utils/bridgeSkewPolicy";

export const APPROACH_RESERVE_DEPTH_RANGE = { min: 25, max: 55 } as const;
export const APPROACH_RESERVE_WIDTH_RANGE = { min: 16, max: 24 } as const;
export const VIADUCT_PIER_PENETRATION_METERS = 2.5;
export const WALL_SKIRT_MIN_PENETRATION_METERS = 2.0;
export const WALL_SKIRT_MAX_METERS = 36;
/** The road keeps straight this far beyond a barbican's outer passage before it turns (fort approach consistency B4). */
export const BARBICAN_EXIT_STRAIGHT_METERS = 6;
/** The shallowest barbican worth raising: shallower, none is laid (B8). */
export const BARBICAN_MIN_DEPTH_METERS = 6;
/** A barbican keeps this far from any other road's centre line: half a road's width and a margin (B5). */
const BARBICAN_ROAD_CLEAR_METERS = 3.0;
/** How far apart a curtain stretch's ground is read for its skirt. */
const SEGMENT_SKIRT_STEP_METERS = 4;

export interface FortApproachSpec {
  reserveDepthMeters: number;
  reserveWidthMeters: number;
  ditchWidthMeters: number;
  ditchDepthMeters: number;
  bridgeLengthMeters: number;
  bridgeWidthMeters: number;
  drawbridgeLengthMeters: number;
  hasOuterBarbican: boolean;
}

export const FORT_APPROACH_SPECS: Readonly<Record<ResolvedFortApproachMode, FortApproachSpec>> = {
  "crag-viaduct": {
    reserveDepthMeters: 46,
    reserveWidthMeters: 22,
    ditchWidthMeters: 22,
    ditchDepthMeters: 12,
    bridgeLengthMeters: 28,
    bridgeWidthMeters: 4.2,
    drawbridgeLengthMeters: 5.0,
    hasOuterBarbican: true
  },
  "drawbridge-moat": {
    reserveDepthMeters: 34,
    reserveWidthMeters: 20,
    ditchWidthMeters: 13,
    ditchDepthMeters: 4.5,
    bridgeLengthMeters: 18,
    bridgeWidthMeters: 4.0,
    drawbridgeLengthMeters: 5.0,
    hasOuterBarbican: false
  },
  "stone-bridge-moat": {
    reserveDepthMeters: 32,
    reserveWidthMeters: 18,
    ditchWidthMeters: 13,
    ditchDepthMeters: 4.5,
    bridgeLengthMeters: 18,
    bridgeWidthMeters: 4.2,
    drawbridgeLengthMeters: 0,
    hasOuterBarbican: false
  },
  "barbican-moat": {
    reserveDepthMeters: 46,
    reserveWidthMeters: 22,
    ditchWidthMeters: 13,
    ditchDepthMeters: 4.5,
    bridgeLengthMeters: 18,
    bridgeWidthMeters: 4.2,
    drawbridgeLengthMeters: 4.5,
    hasOuterBarbican: true
  },
  "barbican-flat": {
    reserveDepthMeters: 30,
    reserveWidthMeters: 20,
    ditchWidthMeters: 0,
    ditchDepthMeters: 0,
    bridgeLengthMeters: 0,
    bridgeWidthMeters: 4.2,
    drawbridgeLengthMeters: 0,
    hasOuterBarbican: true
  },
  "graded-ramp": {
    reserveDepthMeters: 36,
    reserveWidthMeters: 18,
    ditchWidthMeters: 0,
    ditchDepthMeters: 0,
    bridgeLengthMeters: 0,
    bridgeWidthMeters: 4.0,
    drawbridgeLengthMeters: 0,
    hasOuterBarbican: false
  }
};

/**
 * The ground a stronghold's way up leaves its rock on (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §9): a
 * saddle at the neck, a broad tail or back, or a narrow ridge falling away on both sides.
 */
export type StrongholdAccessKind = "neck" | "tail" | "ridge";

export interface ResolveFortApproachInput {
  explicit?: FortApproachMode;
  terrain: Exclude<CastleSiteTerrain, "auto">;
  isFort: boolean;
  isMotte: boolean;
  hasMoat: boolean;
  seed: string;
  /** A stronghold's way up: where given, it decides the automatic approach in place of the site terrain. */
  strongholdAccess?: StrongholdAccessKind;
}

function drawWeighted<T extends string>(rng: ReturnType<typeof makeRng>, weights: Record<T, number>): T {
  const entries = (Object.entries(weights) as [T, number][]).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  if (total <= 0) return entries[0]?.[0] ?? (Object.keys(weights)[0] as T);
  let pick = rng() * total;
  for (const [key, weight] of entries) {
    pick -= weight;
    if (pick <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

/**
 * The approach modes each site terrain cannot carry (docs/plan/ce-meshless-fort-approach-consistency.md §5.1): no
 * facing height for a viaduct and nothing to climb on the plain; no level ground for a forecourt on a steep hill or a
 * crag. `barbican-flat` is out with a wet moat on any terrain.
 */
const INCOMPATIBLE: Readonly<Record<ResolvedCastleSiteTerrain, readonly ResolvedFortApproachMode[]>> = {
  natural: ["crag-viaduct", "graded-ramp"],
  "low-hill": [],
  "steep-hill": ["barbican-flat"],
  "cliff-crag": ["barbican-flat"]
};

/** Whether `mode` stands on `terrain` (§5.1). */
export function fortApproachCompatible(
  terrain: ResolvedCastleSiteTerrain,
  mode: ResolvedFortApproachMode,
  hasWetMoat = false
): boolean {
  if (mode === "barbican-flat" && hasWetMoat) return false;
  return !INCOMPATIBLE[terrain].includes(mode);
}

/** The modes tried in turn where one cannot stand (§5.3): the end of each list is no approach of its own. */
const FALLBACK: Readonly<Record<ResolvedFortApproachMode, readonly ResolvedFortApproachMode[]>> = {
  "crag-viaduct": ["barbican-moat", "drawbridge-moat", "graded-ramp"],
  "barbican-moat": ["drawbridge-moat", "stone-bridge-moat", "barbican-flat"],
  "drawbridge-moat": ["stone-bridge-moat", "barbican-flat"],
  "stone-bridge-moat": ["drawbridge-moat", "barbican-flat"],
  "barbican-flat": [],
  "graded-ramp": []
};

/**
 * The mode a castle on `terrain` takes for the `asked` one (§5.2, §5.3): itself where it stands, else the first of its
 * fallbacks that does; none (the style's gatehouse and barbican alone) where none does. The terrain is kept: it is the
 * larger choice (§12 decision 1).
 */
export function compatibleFortApproachMode(
  terrain: ResolvedCastleSiteTerrain,
  asked: ResolvedFortApproachMode,
  hasWetMoat = false
): ResolvedFortApproachMode | undefined {
  return [asked, ...FALLBACK[asked]].find(mode => fortApproachCompatible(terrain, mode, hasWetMoat));
}

/**
 * Full measurement fallback sequence (§5.3) starting from `mode` for `terrain` and `hasWetMoat`,
 * ending with `undefined` (gatehouse-only without approach works).
 */
export function approachFallbackChain(
  mode: ResolvedFortApproachMode,
  terrain: ResolvedCastleSiteTerrain,
  hasWetMoat = false
): (ResolvedFortApproachMode | undefined)[] {
  const seen = new Set<ResolvedFortApproachMode>();
  const chain: (ResolvedFortApproachMode | undefined)[] = [];
  for (const candidate of [mode, ...FALLBACK[mode]]) {
    if (seen.has(candidate) || !fortApproachCompatible(terrain, candidate, hasWetMoat)) continue;
    seen.add(candidate);
    chain.push(candidate);
  }
  chain.push(undefined);
  return chain;
}

/**
 * Resolve the gate approach mode for forts and terrain-sited castles (design doc 1 §4.1). An explicit mode is kept
 * where its site terrain carries it, and otherwise replaced in the order of §5.3 (the generation says so:
 * `castle-approach-incompatible`); an automatic one is drawn among those the terrain carries.
 */
export function resolveFortApproachMode(input: ResolveFortApproachInput): ResolvedFortApproachMode | undefined {
  if (input.explicit && input.explicit !== "auto") {
    return compatibleFortApproachMode(input.terrain, input.explicit, input.hasMoat);
  }
  if (!input.isFort || input.isMotte) return undefined;

  const rng = makeRng(`${input.seed}:fort:approachMode`);
  // A stronghold's way up (§9): a neck is cut by a ditch, bridged or guarded by a barbican; a tail or back is climbed
  // by a ramp; a narrow ridge is crossed on a viaduct.
  if (input.strongholdAccess === "neck")
    return drawWeighted(rng, { "crag-viaduct": 45, "barbican-moat": 40, "graded-ramp": 15 });
  if (input.strongholdAccess === "tail") return drawWeighted(rng, { "graded-ramp": 70, "barbican-moat": 30 });
  if (input.strongholdAccess === "ridge") return drawWeighted(rng, { "crag-viaduct": 75, "graded-ramp": 25 });
  if (input.terrain === "cliff-crag") {
    return drawWeighted(rng, { "crag-viaduct": 65, "graded-ramp": 20, "barbican-moat": 15 });
  }
  if (input.terrain === "steep-hill") {
    return drawWeighted(rng, { "crag-viaduct": 35, "graded-ramp": 40, "barbican-moat": 25 });
  }
  if (input.terrain === "low-hill") {
    return drawWeighted(rng, {
      "graded-ramp": 30,
      "drawbridge-moat": 20,
      "stone-bridge-moat": 20,
      "barbican-moat": 15,
      "barbican-flat": input.hasMoat ? 0 : 15
    });
  }
  return drawWeighted(rng, {
    "drawbridge-moat": 30,
    "stone-bridge-moat": 30,
    "barbican-moat": 20,
    "barbican-flat": input.hasMoat ? 0 : 20
  });
}

/** Target initial straight approach distance (m) leaving the gate so bridges/barbicans clear turns cleanly. */
export function desiredApproachStraightMeters(mode: ResolvedFortApproachMode | undefined): number {
  switch (mode) {
    case "crag-viaduct":
      return 34;
    case "barbican-moat":
      // The lip of a ditch up to 16 m wide, a 9 m barbican on it and the road's straight run beyond (B4, B8).
      return 36;
    case "drawbridge-moat":
    case "stone-bridge-moat":
      return 22;
    case "barbican-flat":
      return 18;
    case "graded-ramp":
      return 14;
    default:
      return 0;
  }
}

export interface FortApproachDitch {
  line: Point[];
  widthMeters: number;
  floorWidthMeters: number;
  floorMeters: number;
  depthMeters: number;
  footprint: VectorPolygon;
}

export interface FortApproachViaduct {
  kind: "viaduct" | "stone-arch";
  stoneFrom: Point;
  stoneTo: Point;
  drawbridgeFrom?: Point;
  drawbridgeTo?: Point;
  fromMeters: number;
  toMeters: number;
  widthMeters: number;
  pierFloorMeters: number;
  cutout: VectorPolygon;
}

export interface FortApproachOuterBarbican {
  kind: "barbican-gate" | "forecourt";
  outline: Point[];
  passages: [Point, Point];
  widthMeters: number;
  baseMeters: number;
  skirtMeters: number;
}

/** A structure the approach mode calls for (design doc 1 §4.1): the ditch or gorge, its bridge, the outer barbican. */
export type FortApproachPart = "ditch" | "bridge" | "barbican";

export interface FortApproachPlan {
  mode: ResolvedFortApproachMode;
  /** The structures the mode calls for that could not be laid (the generation says so: `castle-approach-*-unplaced`). */
  missing: FortApproachPart[];
  gatePoint: Point;
  outward: Point;
  outerAbutment: Point;
  reserve: VectorPolygon;
  ditch?: FortApproachDitch;
  viaduct?: FortApproachViaduct;
  outerBarbican?: FortApproachOuterBarbican;
}

export interface BuildFortApproachPlanInput {
  mode: ResolvedFortApproachMode;
  gatePoint: Point;
  outward: Point;
  straightMeters: number;
  totalApproachMeters: number;
  gateLevelMeters: number;
  curtainHalfSpanMeters: number;
  groundAt: (point: Point) => number;
  hasWetMoat?: boolean;
  waterPolygons?: readonly VectorPolygon[];
  otherRoadLines?: readonly Point[][];
  /** The castle's own approach road from the gate outward: its course beyond the bridge must not run into the ditch. */
  approachLine?: readonly Point[];
  riverLines?: readonly Point[][];
  historicalPeriod?: string;
  seed: string;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function orientedRect(origin: Point, along: Point, s0: number, s1: number, halfWidth: number): Point[] {
  const across: Point = [-along[1], along[0]];
  const pt = (s: number, t: number): Point => [
    origin[0] + along[0] * s + across[0] * t,
    origin[1] + along[1] * s + across[1] * t
  ];
  return [pt(s0, -halfWidth), pt(s1, -halfWidth), pt(s1, halfWidth), pt(s0, halfWidth)];
}

/**
 * Skew angle (0° = perpendicular crossing) between the bridge span `[from, to]` and any intersected river segment.
 */
export function approachRiverSkewDegrees(from: Point, to: Point, riverLines: readonly Point[][]): number | undefined {
  const bx = to[0] - from[0];
  const by = to[1] - from[1];
  const bLen = Math.hypot(bx, by);
  if (bLen < 1e-6) return undefined;
  let worstSkew: number | undefined;
  for (const line of riverLines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      if (!segmentsIntersect(from, to, a, b)) continue;
      const rx = b[0] - a[0];
      const ry = b[1] - a[1];
      const rLen = Math.hypot(rx, ry);
      if (rLen < 1e-6) continue;
      const nx = -ry / rLen;
      const ny = rx / rLen;
      const cosSkew = Math.min(1, Math.abs((bx * nx + by * ny) / bLen));
      const skew = (Math.acos(cosSkew) * 180) / Math.PI;
      worstSkew = worstSkew === undefined ? skew : Math.max(worstSkew, skew);
    }
  }
  return worstSkew;
}

/**
 * Sample lowest terrain around curtain/tower vertices and outer offsets, returning a masonry skirt depth so walls
 * and towers stay firmly grounded below steep slopes and cliff lips (design doc 1 §4.3).
 */
export function computeFoundationSkirtDepth(
  points: readonly Point[],
  baseMeters: number,
  groundAt: (point: Point) => number,
  outwardOffsetMeters = 3.0
): number {
  if (!points.length) return WALL_SKIRT_MIN_PENETRATION_METERS;
  let minGround = Infinity;
  const sample = (pt: Point) => {
    const h = groundAt(pt);
    if (Number.isFinite(h)) minGround = Math.min(minGround, h);
  };

  if (points.length === 1) {
    const center = points[0];
    sample(center);
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4;
      sample([center[0] + Math.cos(ang) * outwardOffsetMeters, center[1] + Math.sin(ang) * outwardOffsetMeters]);
    }
  } else {
    let cx = 0;
    let cy = 0;
    for (const p of points) {
      cx += p[0];
      cy += p[1];
      sample(p);
    }
    cx /= points.length;
    cy /= points.length;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      sample(mid);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) {
        let nx = -dy / len;
        let ny = dx / len;
        if (nx * (mid[0] - cx) + ny * (mid[1] - cy) < 0) {
          nx = -nx;
          ny = -ny;
        }
        sample([mid[0] + nx * outwardOffsetMeters, mid[1] + ny * outwardOffsetMeters]);
      }
    }
  }

  if (!Number.isFinite(minGround)) return WALL_SKIRT_MIN_PENETRATION_METERS;
  const depth = Math.max(WALL_SKIRT_MIN_PENETRATION_METERS, baseMeters - minGround + 2.5);
  return Math.min(WALL_SKIRT_MAX_METERS, depth);
}

/**
 * The masonry skirt under one stretch of curtain, `a` to `b`: the lowest ground along it and `outwardOffsetMeters`
 * beyond its outer face, sampled every few metres, so each stretch goes as deep as its own foot falls (design doc 1
 * §4.3). `outward` is the unit normal away from the court.
 */
export function computeSegmentSkirtDepth(
  a: Point,
  b: Point,
  outward: Point,
  baseMeters: number,
  groundAt: (point: Point) => number,
  outwardOffsetMeters = 3.0
): number {
  const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SEGMENT_SKIRT_STEP_METERS));
  let minGround = Infinity;
  for (let k = 0; k <= steps; k++) {
    const p: Point = [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps];
    for (const h of [
      groundAt(p),
      groundAt([p[0] + outward[0] * outwardOffsetMeters, p[1] + outward[1] * outwardOffsetMeters])
    ])
      if (Number.isFinite(h)) minGround = Math.min(minGround, h);
  }
  if (!Number.isFinite(minGround)) return WALL_SKIRT_MIN_PENETRATION_METERS;
  return Math.min(WALL_SKIRT_MAX_METERS, Math.max(WALL_SKIRT_MIN_PENETRATION_METERS, baseMeters - minGround + 2.5));
}

function lineClearOfObstacles(
  line: readonly Point[],
  halfBufferMeters: number,
  otherRoadLines: readonly Point[][],
  waterPolygons: readonly VectorPolygon[]
): boolean {
  const [a, b] = line;
  if (!a || !b) return false;
  for (const road of otherRoadLines) {
    for (let i = 1; i < road.length; i++) {
      const r0 = road[i - 1];
      const r1 = road[i];
      if (segmentsIntersect(a, b, r0, r1)) return false;
      if (
        pointSegmentDistance(a, r0, r1) < halfBufferMeters ||
        pointSegmentDistance(b, r0, r1) < halfBufferMeters ||
        pointSegmentDistance(r0, a, b) < halfBufferMeters ||
        pointSegmentDistance(r1, a, b) < halfBufferMeters
      ) {
        return false;
      }
    }
  }
  if (waterPolygons.length) {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const pt: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (waterPolygons.some(w => pointInPolygon(pt, w.outer))) return false;
    }
  }
  return true;
}

function polygonClearOfObstacles(
  outline: Point[],
  otherRoadLines: readonly Point[][],
  waterPolygons: readonly VectorPolygon[]
): boolean {
  const poly: VectorPolygon = { outer: outline, holes: [] };
  if (waterPolygons.length && regionsOverlap([poly], [...waterPolygons], 0.25)) return false;
  for (const road of otherRoadLines) {
    for (let i = 1; i < road.length; i++) {
      const r0 = road[i - 1];
      const r1 = road[i];
      if (pointInPolygon(r0, outline) || pointInPolygon(r1, outline)) return false;
      for (let k = 0; k < outline.length; k++) {
        if (segmentsIntersect(r0, r1, outline[k], outline[(k + 1) % outline.length])) return false;
      }
    }
  }
  return true;
}

/** Whether `outline` keeps `BARBICAN_ROAD_CLEAR_METERS` from every road's centre line: no road's strip lies on it. */
function polygonClearOfRoads(outline: Point[], roads: readonly Point[][]): boolean {
  for (const road of roads)
    for (let i = 1; i < road.length; i++) {
      const r0 = road[i - 1],
        r1 = road[i];
      for (let k = 0; k < outline.length; k++) {
        const a = outline[k],
          b = outline[(k + 1) % outline.length];
        if (
          pointSegmentDistance(r0, a, b) < BARBICAN_ROAD_CLEAR_METERS ||
          pointSegmentDistance(r1, a, b) < BARBICAN_ROAD_CLEAR_METERS ||
          pointSegmentDistance(a, r0, r1) < BARBICAN_ROAD_CLEAR_METERS
        )
          return false;
      }
    }
  return true;
}

/**
 * Build the geometric plan for the fort's gate approach corridor, ditch/ravine, viaduct + drawbridge, and outer
 * barbican (design doc 1 §4.1.1, §4.2, §8 (3)).
 */
export function buildFortApproachPlan(input: BuildFortApproachPlanInput): FortApproachPlan {
  const spec = FORT_APPROACH_SPECS[input.mode];
  const rng = makeRng(`${input.seed}:fort:approachPlan:${input.mode}`);
  const len = Math.hypot(input.outward[0], input.outward[1]) || 1;
  const outward: Point = [input.outward[0] / len, input.outward[1] / len];
  const across: Point = [-outward[1], outward[0]];

  const reserveDepth = clamp(
    spec.reserveDepthMeters,
    APPROACH_RESERVE_DEPTH_RANGE.min,
    APPROACH_RESERVE_DEPTH_RANGE.max
  );
  const reserveHalfWidth =
    clamp(spec.reserveWidthMeters, APPROACH_RESERVE_WIDTH_RANGE.min, APPROACH_RESERVE_WIDTH_RANGE.max) / 2;
  const reserve: VectorPolygon = {
    outer: orientedRect(input.gatePoint, outward, 0, reserveDepth, reserveHalfWidth),
    holes: []
  };

  const waterPolys = input.waterPolygons ?? [];
  const otherRoads = input.otherRoadLines ?? [];
  const bridgeMode =
    input.mode === "crag-viaduct" ||
    input.mode === "drawbridge-moat" ||
    input.mode === "stone-bridge-moat" ||
    input.mode === "barbican-moat";

  let ditchWidth = 0;
  let bridgeLen = 0;
  if (bridgeMode) {
    if (input.mode === "crag-viaduct") {
      const targetSpan = clamp(24 + rng() * 12, 20, 36);
      // A bridgehead barbican and the road's straight run beyond it take their share of the straight leg (B4, B8).
      const reserve = spec.hasOuterBarbican ? BARBICAN_MIN_DEPTH_METERS + BARBICAN_EXIT_STRAIGHT_METERS : 0;
      const avail =
        input.straightMeters >= 20
          ? Math.max(18, input.straightMeters - 2 - reserve)
          : Math.max(10, Math.min(input.totalApproachMeters - 1, input.straightMeters));
      bridgeLen = clamp(Math.min(targetSpan, avail), 10, 45);
      ditchWidth = clamp(bridgeLen - 5.0, Math.min(18, Math.max(6, bridgeLen - 4.0)), 40);
    } else {
      // The road may turn at the straight leg's end: the ditch's far lip stays some 6 m short of it, so a road turning
      // there along the counterscarp still clears the ditch (`clipSide`).
      const targetWidth = clamp(11 + rng() * 4, 10, 16);
      const maxWidth =
        input.straightMeters >= targetWidth + 6
          ? targetWidth
          : Math.max(6, Math.min(targetWidth, Math.min(input.totalApproachMeters - 1, input.straightMeters) - 6));
      ditchWidth = clamp(maxWidth, 6, 16);
      bridgeLen = ditchWidth + 5.0;
    }
  }

  const lipMargin = 2.5;
  let outerAbutment: Point =
    bridgeLen >= 10
      ? [
          input.gatePoint[0] + outward[0] * (lipMargin + ditchWidth + lipMargin),
          input.gatePoint[1] + outward[1] * (lipMargin + ditchWidth + lipMargin)
        ]
      : [
          input.gatePoint[0] + outward[0] * Math.min(12, Math.max(4, input.straightMeters)),
          input.gatePoint[1] + outward[1] * Math.min(12, Math.max(4, input.straightMeters))
        ];

  // A bridge whose crossing of a river is more skewed than the period allows is not built (src/utils/bridgeSkewPolicy.ts):
  // then neither is the ditch it would span, so the road never runs into a ditch without a bridge.
  let skipForSkew = false;
  if (bridgeMode && bridgeLen >= 10 && input.riverLines?.length) {
    const skew = approachRiverSkewDegrees(outerAbutment, input.gatePoint, input.riverLines);
    const limit = resolveBridgeSkewLimit(input.historicalPeriod, undefined, "stone");
    if (skew !== undefined && skew > limit) skipForSkew = true;
  }

  // The approach road's course beyond the bridge's outer end: the ditch stops short of it as of any other road.
  const bridgeReach = distance(input.gatePoint, outerAbutment);
  const approachBeyond = (() => {
    const line = input.approachLine ?? [];
    if (line.length < 2) return [];
    const fromGate =
      distance(line[0], input.gatePoint) <= distance(line[line.length - 1], input.gatePoint)
        ? line
        : [...line].reverse();
    let walked = 0;
    for (let i = 1; i < fromGate.length; i++) {
      walked += distance(fromGate[i - 1], fromGate[i]);
      if (walked > bridgeReach + 1) return fromGate.slice(i);
    }
    return [];
  })();
  const ditchObstacles = approachBeyond.length >= 2 ? [...otherRoads, approachBeyond] : otherRoads;

  let ditch: FortApproachDitch | undefined;
  if (bridgeMode && !skipForSkew && !input.hasWetMoat && bridgeLen >= 10) {
    const ditchCenter: Point = [
      input.gatePoint[0] + outward[0] * (lipMargin + ditchWidth / 2),
      input.gatePoint[1] + outward[1] * (lipMargin + ditchWidth / 2)
    ];
    const targetHalfLen = clamp(input.curtainHalfSpanMeters * 0.85, 16, 36);
    const clipSide = (dirSign: 1 | -1) => {
      for (let h = targetHalfLen; h >= 6; h -= 2) {
        const end: Point = [ditchCenter[0] + across[0] * dirSign * h, ditchCenter[1] + across[1] * dirSign * h];
        if (lineClearOfObstacles([ditchCenter, end], ditchWidth / 2 + 1.5, ditchObstacles, waterPolys)) return h;
      }
      return 0;
    };
    const halfNeg = clipSide(-1);
    const halfPos = clipSide(1);
    if (halfNeg >= 6 && halfPos >= 6) {
      const p0: Point = [ditchCenter[0] - across[0] * halfNeg, ditchCenter[1] - across[1] * halfNeg];
      const p1: Point = [ditchCenter[0] + across[0] * halfPos, ditchCenter[1] + across[1] * halfPos];
      const depthMeters = input.mode === "crag-viaduct" ? clamp(10 + rng() * 6, 8, 18) : clamp(4 + rng() * 2, 3.5, 6);
      const rimLevel = Math.min(input.gateLevelMeters, input.groundAt(ditchCenter));
      const floorMeters = rimLevel - depthMeters;
      const floorWidthMeters = Math.min(ditchWidth - 1, Math.max(2, ditchWidth * 0.48));
      const footprint: VectorPolygon = {
        outer: orientedRect(ditchCenter, across, -halfNeg - 2, halfPos + 2, ditchWidth / 2 + 2),
        holes: []
      };
      ditch = {
        line: [p0, p1],
        widthMeters: ditchWidth,
        floorWidthMeters,
        floorMeters,
        depthMeters,
        footprint
      };
    }
  }

  // The outer barbican (fort approach consistency §8): its depth is what the straight leg leaves short of the road's
  // straight run beyond its outer passage (B4, B8). A bridgehead stands on the ditch's far lip, so the bridge lands in
  // it and no way runs round it to the bridge (B1, B2); a forecourt stands against the gate.
  const straightEnd = input.straightMeters - BARBICAN_EXIT_STRAIGHT_METERS;
  // The approach road's course beyond `reach` from the gate: a barbican keeps off it as off any other road, or a road
  // winding back past the gate would run across its walls (B3, B5).
  const approachFrom = (reach: number): Point[][] => {
    const line = input.approachLine ?? [];
    if (line.length < 2) return [];
    const fromGate =
      distance(line[0], input.gatePoint) <= distance(line[line.length - 1], input.gatePoint)
        ? line
        : [...line].reverse();
    let walked = 0;
    for (let i = 1; i < fromGate.length; i++) {
      walked += distance(fromGate[i - 1], fromGate[i]);
      if (walked > reach) return [fromGate.slice(i)].filter(l => l.length >= 2);
    }
    return [];
  };
  let bridgeOuter = outerAbutment;
  let barbicanSite: { kind: FortApproachOuterBarbican["kind"]; outline: Point[]; start: Point; end: Point } | undefined;
  if (input.mode === "barbican-flat") {
    const depth = Math.min(12, straightEnd);
    if (depth >= BARBICAN_MIN_DEPTH_METERS) {
      const end: Point = [input.gatePoint[0] + outward[0] * depth, input.gatePoint[1] + outward[1] * depth];
      const outline = orientedRect(input.gatePoint, outward, 0, depth, 6.0);
      if (
        polygonClearOfObstacles(outline, otherRoads, waterPolys) &&
        polygonClearOfRoads(outline, [...otherRoads, ...approachFrom(depth + BARBICAN_ROAD_CLEAR_METERS + 1)])
      )
        barbicanSite = { kind: "forecourt", outline, start: input.gatePoint, end };
    }
  } else if (spec.hasOuterBarbican && (!bridgeMode || !!ditch || !!input.hasWetMoat)) {
    // A bridgehead stands on a ditch's lip: with no ditch dug it would stand alone in the field (B1).
    const startDist =
      ditch && bridgeMode && bridgeLen >= 10 && !skipForSkew
        ? lipMargin + ditchWidth
        : distance(input.gatePoint, outerAbutment);
    const depth = Math.min(input.mode === "barbican-moat" ? 9 : 6, straightEnd - startDist);
    const halfW = input.mode === "barbican-moat" ? 6.0 : 4.8;
    if (depth >= BARBICAN_MIN_DEPTH_METERS) {
      const start: Point = [input.gatePoint[0] + outward[0] * startDist, input.gatePoint[1] + outward[1] * startDist];
      const end: Point = [start[0] + outward[0] * depth, start[1] + outward[1] * depth];
      const outline = orientedRect(start, outward, 0, depth, halfW);
      if (
        polygonClearOfObstacles(outline, otherRoads, waterPolys) &&
        polygonClearOfRoads(outline, [
          ...otherRoads,
          ...approachFrom(startDist + depth + BARBICAN_ROAD_CLEAR_METERS + 1)
        ])
      ) {
        barbicanSite = { kind: "barbican-gate", outline, start, end };
        bridgeOuter = start;
      }
    }
  }

  let viaduct: FortApproachViaduct | undefined;
  if (bridgeMode && bridgeLen >= 10) {
    const drawbridgeLen =
      spec.drawbridgeLengthMeters > 0
        ? Math.min(clamp(spec.drawbridgeLengthMeters, 4, 6), Math.max(3, bridgeLen - 3.5))
        : 0;
    const drawbridgeFrom: Point | undefined =
      drawbridgeLen > 0
        ? [input.gatePoint[0] + outward[0] * drawbridgeLen, input.gatePoint[1] + outward[1] * drawbridgeLen]
        : undefined;
    const drawbridgeTo: Point | undefined = drawbridgeLen > 0 ? input.gatePoint : undefined;
    const stoneFrom = bridgeOuter;
    const stoneTo = drawbridgeFrom ?? input.gatePoint;

    const stoneRun = distance(stoneFrom, stoneTo);
    const toMeters = input.gateLevelMeters;
    const outerGround = input.groundAt(bridgeOuter);
    const fromMeters = Math.max(
      input.gateLevelMeters - Math.min(2.5, stoneRun * 0.08),
      Math.min(input.gateLevelMeters, outerGround)
    );

    let minGround = ditch ? ditch.floorMeters : Infinity;
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const sample: Point = [
        input.gatePoint[0] + (bridgeOuter[0] - input.gatePoint[0]) * t,
        input.gatePoint[1] + (bridgeOuter[1] - input.gatePoint[1]) * t
      ];
      const h = input.groundAt(sample);
      if (Number.isFinite(h)) minGround = Math.min(minGround, h);
    }
    const pierFloorMeters = (Number.isFinite(minGround) ? minGround : toMeters) - VIADUCT_PIER_PENETRATION_METERS;
    const spanLen = distance(input.gatePoint, bridgeOuter);
    const cutStart = Math.min(0.8, spanLen * 0.1);
    const cutEnd = Math.max(cutStart + 1, spanLen - 0.8);
    const cutout: VectorPolygon = {
      outer: orientedRect(input.gatePoint, outward, cutStart, cutEnd, (spec.bridgeWidthMeters + 3.0) / 2),
      holes: []
    };

    if (!skipForSkew) {
      viaduct = {
        kind: input.mode === "stone-bridge-moat" ? "stone-arch" : "viaduct",
        stoneFrom,
        stoneTo,
        ...(drawbridgeFrom && drawbridgeTo ? { drawbridgeFrom, drawbridgeTo } : {}),
        fromMeters,
        toMeters,
        widthMeters: spec.bridgeWidthMeters,
        pierFloorMeters,
        cutout
      };
    }
  }

  let outerBarbican: FortApproachOuterBarbican | undefined;
  if (barbicanSite) {
    // A forecourt's floor is the gate's sill; a bridgehead's the bridge's outer end, or its own ground with no bridge.
    const baseMeters =
      barbicanSite.kind === "forecourt"
        ? input.gateLevelMeters
        : viaduct && bridgeOuter === barbicanSite.start
          ? viaduct.fromMeters
          : input.groundAt(barbicanSite.start);
    outerBarbican = {
      kind: barbicanSite.kind,
      outline: barbicanSite.outline,
      passages: [barbicanSite.start, barbicanSite.end],
      widthMeters: 4.5,
      baseMeters,
      skirtMeters: computeFoundationSkirtDepth(barbicanSite.outline, baseMeters, input.groundAt, 2.5)
    };
    outerAbutment = barbicanSite.end;
  }

  const missing: FortApproachPart[] = [];
  if (bridgeMode && !input.hasWetMoat && !ditch) missing.push("ditch");
  if (bridgeMode && !viaduct) missing.push("bridge");
  if ((spec.hasOuterBarbican || input.mode === "barbican-flat") && !outerBarbican) missing.push("barbican");

  return {
    mode: input.mode,
    missing,
    gatePoint: input.gatePoint,
    outward,
    outerAbutment,
    reserve,
    ...(ditch ? { ditch } : {}),
    ...(viaduct ? { viaduct } : {}),
    ...(outerBarbican ? { outerBarbican } : {})
  };
}

export interface BuildFortApproachPlatformInput {
  id: string;
  ownerId: string;
  gatePoint: Point;
  outward: Point;
  gateLevelMeters: number;
  plan?: FortApproachPlan;
  styleOutworkReachMeters?: number;
  styleOutworkHalfWidthMeters?: number;
  otherRoadLines?: readonly Point[][];
  waterPolygons?: readonly VectorPolygon[];
  /**
   * The ground the platform would stand on. Given, a plain gate front (no viaduct, no barbican) is not raised more than
   * `APPROACH_PLATFORM_MAX_FILL_METERS` over it: shortened toward the gate, else left out.
   */
  groundAt?: (p: Point) => number;
}

/**
 * The most a plain gate-front platform is raised over the ground. On a natural slope below the gate (no gate plateau,
 * redesign N2) a platform at the gate's level would stand as a tall bank its short edge run drops off.
 */
export const APPROACH_PLATFORM_MAX_FILL_METERS = 3;

/** How far a platform at `level` stands over the lowest ground along its outline (its corners and side midpoints). */
function platformFillMeters(outline: readonly Point[], level: number, groundAt: (p: Point) => number): number {
  let low = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length];
    low = Math.min(low, groundAt(a), groundAt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]));
  }
  return level - low;
}

function minOutlineClearance(
  outline: Point[],
  otherRoadLines: readonly Point[][],
  waterPolygons: readonly VectorPolygon[]
): { clearMeters: number; overlapsWater: boolean } {
  const poly: VectorPolygon = { outer: outline, holes: [] };
  const overlapsWater = waterPolygons.length > 0 && regionsOverlap([poly], [...waterPolygons], 0.25);
  let clearMeters = Infinity;
  for (const road of otherRoadLines) {
    for (let i = 1; i < road.length; i++) {
      const r0 = road[i - 1];
      const r1 = road[i];
      if (pointInPolygon(r0, outline) || pointInPolygon(r1, outline)) {
        clearMeters = Math.min(clearMeters, -2.5);
        continue;
      }
      for (let k = 0; k < outline.length; k++) {
        const a = outline[k];
        const b = outline[(k + 1) % outline.length];
        if (segmentsIntersect(r0, r1, a, b)) {
          clearMeters = Math.min(clearMeters, -2.5);
          continue;
        }
        const d = Math.min(
          pointSegmentDistance(r0, a, b),
          pointSegmentDistance(r1, a, b),
          pointSegmentDistance(a, r0, r1),
          pointSegmentDistance(b, r0, r1)
        );
        clearMeters = Math.min(clearMeters, d - 2.5);
      }
    }
  }
  for (const w of waterPolygons) {
    for (const ring of [w.outer, ...w.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const r0 = ring[i];
        const r1 = ring[(i + 1) % ring.length];
        for (let k = 0; k < outline.length; k++) {
          const a = outline[k];
          const b = outline[(k + 1) % outline.length];
          if (segmentsIntersect(r0, r1, a, b)) {
            clearMeters = Math.min(clearMeters, 0);
            continue;
          }
          const d = Math.min(
            pointSegmentDistance(r0, a, b),
            pointSegmentDistance(r1, a, b),
            pointSegmentDistance(a, r0, r1),
            pointSegmentDistance(b, r0, r1)
          );
          clearMeters = Math.min(clearMeters, d);
        }
      }
    }
  }
  return { clearMeters, overlapsWater };
}

/**
 * Build a local gate-front `platform` earthwork grading out the approach landing and outer barbican
 * footprint on broad stronghold relief (ce-meshless-fort-stronghold-terrain.md §5.5-2).
 */
export function buildFortApproachPlatform(
  input: BuildFortApproachPlatformInput
): Extract<VectorEarthwork, { kind: "platform" }> | undefined {
  const len = Math.hypot(input.outward[0], input.outward[1]) || 1;
  const outward: Point = [input.outward[0] / len, input.outward[1] / len];
  const across: Point = [-outward[1], outward[0]];
  const otherRoads = input.otherRoadLines ?? [];
  const waterPolys = input.waterPolygons ?? [];

  let baseEnd = 2.0;
  let baseHalfW = 4.0;
  let defaultPad = 3.5;
  let tightPad = 2.6;
  if (input.plan?.outerBarbican) {
    baseEnd = Math.max(
      ...input.plan.outerBarbican.outline.map(
        p => (p[0] - input.gatePoint[0]) * outward[0] + (p[1] - input.gatePoint[1]) * outward[1]
      )
    );
    baseHalfW = Math.max(
      ...input.plan.outerBarbican.outline.map(p =>
        Math.abs((p[0] - input.gatePoint[0]) * across[0] + (p[1] - input.gatePoint[1]) * across[1])
      )
    );
  } else if (input.plan?.viaduct) {
    const sf = input.plan.viaduct.stoneFrom;
    baseEnd = (sf[0] - input.gatePoint[0]) * outward[0] + (sf[1] - input.gatePoint[1]) * outward[1];
    baseHalfW = Math.max(input.plan.viaduct.widthMeters / 2 + 1.5, 4.0);
    defaultPad = 4.0;
    tightPad = 1.5;
  } else {
    baseEnd = Math.max(input.styleOutworkReachMeters ?? 0, 1.0);
    baseHalfW = Math.max(input.styleOutworkHalfWidthMeters ?? 0, 3.0);
    tightPad = 1.8;
  }

  const capFill = input.groundAt && !input.plan?.viaduct && !input.plan?.outerBarbican ? input.groundAt : undefined;
  for (const pad of [defaultPad, tightPad]) {
    let s1 = baseEnd + pad;
    const halfW = baseHalfW + pad;
    let outline = orientedRect(input.gatePoint, outward, -2.5, s1, halfW);
    if (capFill) {
      while (
        s1 > 1 &&
        platformFillMeters(outline, input.gateLevelMeters, capFill) > APPROACH_PLATFORM_MAX_FILL_METERS
      ) {
        s1 -= 1;
        outline = orientedRect(input.gatePoint, outward, -2.5, s1, halfW);
      }
      if (platformFillMeters(outline, input.gateLevelMeters, capFill) > APPROACH_PLATFORM_MAX_FILL_METERS) continue;
    }
    const { clearMeters, overlapsWater } = minOutlineClearance(outline, otherRoads, waterPolys);
    if (!overlapsWater && clearMeters >= 0.5) {
      return {
        kind: "platform",
        id: input.id,
        ownerId: input.ownerId,
        outline,
        levelMeters: input.gateLevelMeters,
        edge: "slope",
        runMeters: clamp(Number.isFinite(clearMeters) ? clearMeters - 1.5 : 8, 4, 14)
      };
    }
  }
  return undefined;
}

export interface FeasibilityBarbicanInput {
  source: "plan" | "style";
  outline: Point[];
  passages: [Point, Point];
  widthMeters: number;
  baseMeters: number;
  skirtMeters: number;
}

export interface EvaluateFortApproachFeasibilityInput {
  plan?: FortApproachPlan;
  styleOutworks?: readonly FeasibilityBarbicanInput[];
  moatObstacle?: { line: Point[]; halfWidthMeters: number };
  gatePoint: Point;
  outward: Point;
  gateLevelMeters: number;
  groundAt: (point: Point) => number;
  curtain: { line: Point[]; halfWidthMeters: number };
  approachLine: readonly Point[];
  approachWidthMeters: number;
  otherRoads?: readonly { line: Point[]; widthMeters: number }[];
}

function closedPolyline(ring: readonly Point[]): Point[] {
  if (!ring.length) return [];
  const first = ring[0];
  const last = ring[ring.length - 1];
  return Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-9 ? [...ring, first] : [...ring];
}

function angleDeg(a: Point, b: Point): number {
  const la = Math.hypot(a[0], a[1]) || 1;
  const lb = Math.hypot(b[0], b[1]) || 1;
  const dot = Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (la * lb)));
  return (Math.acos(dot) * 180) / Math.PI;
}

function linePolyDist(ring: Point[], line: Point[]): number {
  const edges = closedPolyline(ring);
  if (line.some(p => pointInPolygon(p, ring))) return 0;
  for (let i = 1; i < line.length; i++) {
    for (let j = 1; j < edges.length; j++) {
      if (segmentsIntersect(line[i - 1], line[i], edges[j - 1], edges[j])) return 0;
    }
  }
  let best = Infinity;
  for (const p of line) best = Math.min(best, nearestOnPolyline(p, edges).dist);
  for (const p of edges) best = Math.min(best, nearestOnPolyline(p, line).dist);
  return best;
}

/**
 * Pure feasibility check matching the §7 (H1–H5), §8 (B1–B7), and R1 thresholds in
 * `validation/fortApproach.ts` to drive `castle-approach-fallback` (§5.3 / Phase T4).
 */
export function evaluateFortApproachFeasibility(input: EvaluateFortApproachFeasibilityInput): string[] {
  const failed = new Set<string>();
  const { plan, gatePoint, gateLevelMeters, groundAt } = input;

  let approach = [...input.approachLine];
  if (approach.length > 1 && distance(approach[approach.length - 1], gatePoint) < distance(approach[0], gatePoint)) {
    approach = [...approach].reverse();
  }
  const halfApproach = input.approachWidthMeters / 2;

  const barbicans: FeasibilityBarbicanInput[] = [];
  if (plan?.outerBarbican) {
    const ob = plan.outerBarbican;
    barbicans.push({
      source: "plan",
      outline: ob.outline,
      passages: ob.passages,
      widthMeters: ob.widthMeters,
      baseMeters: ob.baseMeters,
      skirtMeters: ob.skirtMeters
    });
  } else if (input.styleOutworks?.length) {
    barbicans.push(...input.styleOutworks);
  }

  const obstacle = plan?.ditch
    ? { line: plan.ditch.line, halfWidthMeters: plan.ditch.widthMeters / 2 }
    : input.moatObstacle;

  if (plan?.viaduct) {
    const v = plan.viaduct;
    if (Math.abs(v.toMeters - gateLevelMeters) > 0.1) failed.add("H1");
    const planBarbican = barbicans.find(b => b.source === "plan");
    const landing = !!planBarbican && distance(planBarbican.passages[0], v.stoneFrom) <= 0.5;
    const outerGround = landing ? planBarbican!.baseMeters : groundAt(v.stoneFrom);
    if (Math.abs(v.fromMeters - outerGround) > 0.5) failed.add("H2");
    const run = distance(v.stoneFrom, gatePoint);
    const grade = run > 1e-6 ? Math.abs(v.toMeters - v.fromMeters) / run : 0;
    if (grade > 0.08) failed.add("H3");
    let lowest = Infinity;
    for (let k = 0; k <= 12; k++) {
      const pt: Point = [
        v.stoneFrom[0] + ((gatePoint[0] - v.stoneFrom[0]) * k) / 12,
        v.stoneFrom[1] + ((gatePoint[1] - v.stoneFrom[1]) * k) / 12
      ];
      const h = groundAt(pt);
      if (Number.isFinite(h)) lowest = Math.min(lowest, h);
    }
    if (lowest - v.pierFloorMeters < 1.95) failed.add("H4");
  } else if (!barbicans.length) {
    const outLen = Math.hypot(input.outward[0], input.outward[1]) || 1;
    const out1: Point = [
      gatePoint[0] + (input.outward[0] / outLen) * 1.5,
      gatePoint[1] + (input.outward[1] / outLen) * 1.5
    ];
    if (Math.abs(groundAt(out1) - gateLevelMeters) > 0.5) failed.add("H5");
  }

  const stationOf = (line: Point[], p: Point) => {
    const hit = nearestOnPolyline(p, line);
    let s = 0;
    for (let i = 1; i <= hit.segIndex; i++) s += distance(line[i - 1], line[i]);
    return s + distance(line[hit.segIndex], line[hit.segIndex + 1] ?? line[hit.segIndex]) * hit.t;
  };
  const segsBetween = (line: Point[], fromS: number, toS: number) => {
    const out: { a: Point; b: Point; s: number }[] = [];
    let s = 0;
    for (let i = 1; i < line.length; i++) {
      const l = distance(line[i - 1], line[i]);
      if (l > 1e-6 && s + l > fromS + 0.05 && s < toS - 0.05) out.push({ a: line[i - 1], b: line[i], s });
      s += l;
    }
    return out;
  };

  for (const bar of barbicans) {
    const [inner, outer] = bar.passages;
    const axis: Point = [outer[0] - inner[0], outer[1] - inner[1]];
    const bridgehead = bar.source === "plan" && !!plan?.viaduct && !!obstacle;
    const target = bridgehead ? obstacle! : input.curtain;
    if (Math.max(0, linePolyDist(bar.outline, target.line) - target.halfWidthMeters) > 0.3) {
      failed.add("B1");
    }

    if (bridgehead && plan?.viaduct) {
      const hit = nearestOnPolyline(plan.viaduct.stoneFrom, target.line);
      const t0 = target.line[hit.segIndex];
      const t1 = target.line[hit.segIndex + 1] ?? hit.point;
      const tLen = distance(t0, t1) || 1;
      const tangent: Point = [(t1[0] - t0[0]) / tLen, (t1[1] - t0[1]) / tLen];
      const normal: Point = [-tangent[1], tangent[0]];
      const side =
        Math.sign(
          (plan.viaduct.stoneFrom[0] - hit.point[0]) * normal[0] +
            (plan.viaduct.stoneFrom[1] - hit.point[1]) * normal[1]
        ) || 1;
      const lip: Point = [
        hit.point[0] + normal[0] * side * target.halfWidthMeters,
        hit.point[1] + normal[1] * side * target.halfWidthMeters
      ];
      const reach = plan.viaduct.widthMeters / 2 + 2;
      const edges = closedPolyline(bar.outline);
      for (const sgn of [1, -1]) {
        const probe: Point = [lip[0] + tangent[0] * sgn * reach, lip[1] + tangent[1] * sgn * reach];
        const distOpen = pointInPolygon(probe, bar.outline) ? 0 : nearestOnPolyline(probe, edges).dist;
        if (distOpen > 0.3) failed.add("B2");
      }
    }

    if (approach.length >= 2) {
      const misses = bar.passages.map(p => nearestOnPolyline(p, approach).dist);
      const edges = closedPolyline(bar.outline);
      let strayCrossing = false;
      for (let k = 1; k < approach.length && !strayCrossing; k++) {
        for (let j = 1; j < edges.length; j++) {
          const hit = segmentSegmentHit(approach[k - 1], approach[k], edges[j - 1], edges[j]);
          if (hit && Math.min(...bar.passages.map(p => distance(hit.point, p))) > bar.widthMeters / 2 + 0.5) {
            strayCrossing = true;
            break;
          }
        }
      }
      if (Math.max(...misses) > 0.5 || strayCrossing) failed.add("B3");

      const sOuter = stationOf(approach, outer);
      const ahead = segsBetween(approach, sOuter, sOuter + 6);
      const lineLength = segsBetween(approach, 0, Infinity).reduce((m, s) => m + distance(s.a, s.b), 0);
      const worst = ahead.reduce((m, s) => Math.max(m, angleDeg([s.b[0] - s.a[0], s.b[1] - s.a[1]], axis)), 0);
      if (worst > 15 || lineLength - sOuter < 5.5) failed.add("B4");

      const sInner = stationOf(approach, inner);
      let overlap = false;
      for (const s of segsBetween(approach, 0, Infinity)) {
        const segEnd = s.s + distance(s.a, s.b);
        if (segEnd > sInner - 0.5 && s.s < sOuter + halfApproach + 0.5) continue;
        if (linePolyDist(bar.outline, [s.a, s.b]) < halfApproach - 0.25) overlap = true;
      }
      for (const road of input.otherRoads ?? []) {
        if (overlap) break;
        for (let k = 1; k < road.line.length && !overlap; k++) {
          if (linePolyDist(bar.outline, [road.line[k - 1], road.line[k]]) < road.widthMeters / 2 - 0.25) {
            overlap = true;
          }
        }
      }
      if (overlap) failed.add("B5");

      const through = segsBetween(approach, Math.min(sInner, sOuter), Math.max(sInner, sOuter));
      const skew = through.reduce(
        (m, s) =>
          Math.max(
            m,
            Math.min(
              angleDeg([s.b[0] - s.a[0], s.b[1] - s.a[1]], axis),
              angleDeg([s.a[0] - s.b[0], s.a[1] - s.b[1]], axis)
            )
          ),
        0
      );
      if (skew > 10) failed.add("B7");
    }

    const xs = bar.outline.map(p => p[0]);
    const ys = bar.outline.map(p => p[1]);
    const pts: Point[] = [...bar.outline];
    for (let y = Math.min(...ys) + 0.5; y < Math.max(...ys); y += 1) {
      for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1) {
        if (pointInPolygon([x, y], bar.outline)) pts.push([x, y]);
      }
    }
    const hs = pts.map(groundAt).filter(Number.isFinite);
    const range = hs.length ? Math.max(...hs) - Math.min(...hs) : 0;
    if (range > 1.5 || bar.skirtMeters > 2.5 + 1e-6) failed.add("B6");
    if (Math.abs(bar.baseMeters - groundAt(outer)) > 0.5) failed.add("H5");
  }

  if (approach.length >= 2) {
    const curtainClosed = closedPolyline(input.curtain.line);
    const reach = input.curtain.halfWidthMeters + halfApproach + 0.5;
    let station = 0;
    let along = 0;
    for (let i = 1; i < approach.length; i++) {
      const a = approach[i - 1];
      const b = approach[i];
      const l = distance(a, b);
      const steps = Math.max(1, Math.ceil(l));
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (station + l * t > 8 && nearestOnPolyline(p, curtainClosed).dist < reach) {
          along += l / steps;
        }
      }
      station += l;
    }
    if (along > 1) failed.add("R1");
  }

  return [...failed];
}
