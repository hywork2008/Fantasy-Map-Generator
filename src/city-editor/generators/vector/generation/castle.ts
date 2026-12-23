import type { CastleKitInput } from "@/buildings/fortresses/castleKit";
import { layoutCastleOnRing } from "@/city-editor/generators/castleLayout";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { CASTLE_STYLE_PROFILES, resolveCastleStyle } from "@/city-editor/generators/castlePatterns";
import { pointInPolygon, polygonArea, polygonCentroid, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { buildVectorFeature, plainDefensePieces } from "@/city-editor/generators/vector/featureBuild";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsExceed,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { invalidateVectorTerrain, vectorGroundNow, vectorTerrain } from "@/city-editor/generators/vector/terrain";
import {
  evaluateFortStrongholdSite,
  FORT_STRONGHOLD_WATER_CLEARANCE_METERS,
  type FortStrongholdCandidate,
  hasFortStrongholdRelief,
  strongholdRock
} from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { resolveFortTerrainArchetype } from "@/city-editor/generators/vector/terrain/fortTerrainArchetypes";
import type {
  ResolvedCastlePlacementMode,
  ResolvedCastleSiteTerrain,
  ResolvedFortApproachMode
} from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorReliefCastleLandformPart, VectorReliefRockMassPart } from "@/city-editor/types/vector/relief";
import {
  type CastleAssemblyOptions,
  castleAssemblyInput,
  type FortGateWorks,
  MOTTE_BRIDGE_METERS,
  MOTTE_SUMMIT_SHARE,
  motteBridge,
  resolveFortGateWorks
} from "./castleAssembly";
import { fitVectorCastlePlan } from "./castleCourt";
import { CASTLE_COURT_ID, castleCourtEarthwork, facilitiesOnGround, footWall } from "./castleFooting";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castleIds";
import {
  CASTLE_OUTPOST_LIMITS,
  type CastleOutpostSearchInput,
  castleOutpostFloorHolds,
  isCastleOutpostId,
  planCastleOutposts,
  renumberCastleOutposts,
  withCastleOutpostEarthworks
} from "./castleOutposts";
import { resolveCastleSiteTerrain } from "./castlePlacementMode";
import { approachFromGate, layCastleScarp, layWallFootScarp } from "./castleScarp";
import {
  castleTierBoundary,
  castleTierCorridors,
  castleTierLevelAt,
  castleTierParent,
  castleTierRoles,
  castleTierWorks,
  isMultiBranchCastleTiers,
  placeCastleComponents,
  planCastleTiers,
  tierStairFootprint
} from "./castleTierPlan";
import {
  type CastleTier,
  castleTierId,
  castleTiersFromEarthworks,
  isCastleTierId,
  withCastleTierEarthworks
} from "./castleTiers";
import {
  approachFallbackChain,
  buildFortApproachPlan,
  buildFortApproachPlatform,
  computeFoundationSkirtDepth,
  computeSegmentSkirtDepth,
  desiredApproachStraightMeters,
  evaluateFortApproachFeasibility,
  type FeasibilityBarbicanInput,
  FORT_APPROACH_SPECS,
  type FortApproachPlan,
  resolveFortApproachMode,
  type StrongholdAccessKind
} from "./fortApproach";
import {
  buildBrowCurtainPolygon,
  buildFortCurtainPolygon,
  buildFortMultiWardPlan,
  type FortMultiWardPlan,
  fortAreaFallbackSequence,
  fortTargetCurtainArea,
  resolveFortCurtainPlan,
  supportsFortMultiWard
} from "./fortCurtain";
import {
  buildFortWardInputs,
  FORT_FACILITY_CATALOG,
  type FortFacilityLayoutResult,
  layoutFortFacilities
} from "./fortFacilities";
import { CART_GRADE, gradedRoute, roundCorners, segmentCrossingIndex } from "./reliefRoutes";
import { vectorTownExtent } from "./townExtent";

export { CASTLE_FEATURE_ID, CASTLE_SITE_ID };

/** The mesh editor's castle moat (`circuits.ts`: 8 m). */
/** A stronghold blueprint's site outranks every site the terrain search rates. */
const BLUEPRINT_SITE_SCORE = 1e6;
const CASTLE_MOAT_METERS = 8;
export type CastleSize = "tiny" | "small" | "standard" | "large";
/** The mesh editor's target precinct per size (`castlePlacement.ts`). */
const TARGET_AREA: Record<CastleSize, number> = { tiny: 1800, small: 4000, standard: 9000, large: 18000 };
/** Largest first: a castle that does not fit steps down. */
const CASTLE_SIZES: CastleSize[] = ["large", "standard", "small", "tiny"];
/**
 * The castle a fort's core people ask for (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 2): its
 * garrison is every person its castle and camp are to house. A castle that does not fit steps down (`castleSiting`).
 */
export function garrisonCastleSize(garrison: number): CastleSize {
  return garrison <= 60 ? "tiny" : garrison <= 150 ? "small" : garrison <= 350 ? "standard" : "large";
}
/** The people a castle of each size is expected to quarter, to size a fort's site before its castle is laid out (plan
 * §5.2.1 (b), step 3: tiny 20–40, small 60–120, standard 150–300, large 300–600). */
export const EXPECTED_CASTLE_QUARTERS: Readonly<Record<CastleSize, number>> = {
  tiny: 30,
  small: 90,
  standard: 225,
  large: 450
};
/** The precinct a castle of `size` reserves. */
export const castleSizeArea = (size: CastleSize) => TARGET_AREA[size];

const square = (center: Point, side: number, angle: number): VectorPolygon => {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    outer: [
      [-side / 2, -side / 2],
      [side / 2, -side / 2],
      [side / 2, side / 2],
      [-side / 2, side / 2]
    ].map(([x, y]) => [center[0] + x * c - y * s, center[1] + x * s + y * c] as Point),
    holes: []
  };
};

/**
 * Irregular cliff-top or ridge-hugging castle precinct (Guaita / Hohenwerfen / Hohenzollern / Bamburgh style):
 * - `ridge`: elongated 6-sided rocky spur/ridge polygon.
 * - `crown`: irregular 5-to-7-sided hilltop crown polygon.
 * - `contour`: 7-sided polygon sampled along an existing natural hill's contour.
 * Scaled so its area matches `targetArea` and kept convex/simple so `offsetRing` and `fitVectorCastlePlan` fit cleanly.
 */
function terrainCastlePolygon(
  center: Point,
  targetArea: number,
  angle: number,
  seed: string,
  kind: "ridge" | "crown" | "contour",
  height?: (p: Point) => number
): VectorPolygon {
  const rng = makeRng(`${seed}:castle:shape`);
  const baseRadius = Math.sqrt(targetArea / Math.PI);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  let local: Point[];
  if (kind === "ridge") {
    const aspect = 1.55 + rng() * 0.45;
    const rx = baseRadius * Math.sqrt(aspect),
      ry = baseRadius / Math.sqrt(aspect);
    const jitter = () => 0.92 + rng() * 0.16;
    // 6-sided spindle/spur outline: long flanks along the ridge, tapered prow and stern.
    local = [
      [rx * jitter(), 0],
      [rx * 0.45 * jitter(), ry * 0.95 * jitter()],
      [-rx * 0.45 * jitter(), ry * 0.92 * jitter()],
      [-rx * jitter(), 0],
      [-rx * 0.45 * jitter(), -ry * 0.92 * jitter()],
      [rx * 0.45 * jitter(), -ry * 0.95 * jitter()]
    ];
  } else if (kind === "contour" && height) {
    const n = 7;
    const summit = height(center);
    const drop = 4.5;
    local = Array.from({ length: n }, (_, i) => {
      const a = (i * Math.PI * 2) / n;
      let r = baseRadius * 0.7;
      for (let probe = baseRadius * 0.7; probe <= baseRadius * 1.45; probe += 5) {
        const wx = center[0] + Math.cos(angle + a) * probe,
          wy = center[1] + Math.sin(angle + a) * probe;
        if (summit - height([wx, wy]) > drop) break;
        r = probe;
      }
      return [Math.cos(a) * r, Math.sin(a) * r] as Point;
    });
  } else {
    const n = 5 + Math.floor(rng() * 3); // 5, 6, or 7 sides
    local = Array.from({ length: n }, (_, i) => {
      const a = (i * Math.PI * 2) / n + (rng() - 0.5) * 0.16;
      const r = baseRadius * (0.86 + rng() * 0.28);
      return [Math.cos(a) * r, Math.sin(a) * r] as Point;
    });
  }
  const rawArea = Math.abs(regionArea({ outer: local, holes: [] }));
  const scale = rawArea > 1e-3 ? Math.sqrt(targetArea / rawArea) : 1;
  const outer = local.map(
    ([x, y]) => [center[0] + (x * c - y * s) * scale, center[1] + (x * s + y * c) * scale] as Point
  );
  return { outer, holes: [] };
}

/** How far beyond its own half side a castle beside a settlement's centre stands from the centre, at most. */
const BESIDE_REACH_METERS = 100;

/**
 * The castle site's terrain as it was laid: its landform's variant, or `natural` where none was raised. The landform is
 * resolved and raised once, before the castle (`applyCastleSiteLandform`); asking `resolveCastleSiteTerrain` again
 * afterwards could draw another answer (the castle's own ditches give a flat site a relief), so the approach mode and
 * the inner ward's rise would differ between the generation and the 3D view.
 */
const CASTLE_PLATFORM_ID = `${CASTLE_FEATURE_ID}:platform`;
const APPROACH_PLATFORM_ID = `${CASTLE_FEATURE_ID}:approach-platform`;
const APPROACH_DITCH_ID = `${CASTLE_FEATURE_ID}:approach-ditch`;

/**
 * The castle site's terrain as it was laid: its landform's variant, measured stronghold relief tier, or
 * `natural` on flat ground. Kept exported so `validation/fortApproach.ts` reads the exact same tier.
 */
export function laidCastleSiteTerrain(
  doc: VectorCityDocument,
  settingsOverride?: Pick<VectorGenerationSettings, "castle">
): ResolvedCastleSiteTerrain {
  const part = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  if (part?.kind === "castle-landform") return part.variant;
  if (!hasFortStrongholdRelief(doc) || !doc.environment?.relief) return "natural";

  const explicit = (settingsOverride ?? doc.generation?.settings)?.castle?.siteTerrain;
  if (explicit === "natural") return "natural";

  const ring = doc.environment.features[CASTLE_FEATURE_ID]?.boundary.outer ?? doc.regions[CASTLE_SITE_ID]?.outer;
  if (!ring?.length) return "natural";

  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const natural = naturalHeightFunction(doc.environment.relief);
  const hCenter = natural([cx, cy]);

  let outerSum = 0;
  let outerCount = 0;
  let maxDrop = 0;
  let maxSlope = 0;
  for (let d = 0; d < 16; d++) {
    const a = (d * Math.PI * 2) / 16;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    for (const dist of [45, 80, 120]) {
      const h = natural([cx + ux * dist, cy + uy * dist]);
      const drop = hCenter - h;
      if (drop > maxDrop) maxDrop = drop;
      const slope = drop / dist;
      if (slope > maxSlope) maxSlope = slope;
      if (dist >= 80) {
        outerSum += h;
        outerCount++;
      }
    }
  }
  const prominence = outerCount > 0 ? hCenter - outerSum / outerCount : 0;

  if (explicit && explicit !== "auto" && (maxDrop >= 5 || prominence >= 2.5)) {
    return explicit;
  }
  if (maxDrop < 6 && prominence < 3) return "natural";
  if (prominence >= 15 || maxDrop >= 22 || maxSlope >= 0.32) return "cliff-crag";
  if (prominence >= 8 || maxDrop >= 13 || maxSlope >= 0.22) return "steep-hill";
  return "low-hill";
}

/** Outward offset of `ring` by `radius` with rounded convex corners so the outer contour stays smooth and simple. */
function roundedOffsetRing(ring: Point[], radius: number): Point[] {
  if (ring.length < 3) return [];
  const sign = polygonArea(ring) < 0 ? 1 : -1;
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length],
      p = ring[i],
      b = ring[(i + 1) % ring.length],
      u: Point = [p[0] - a[0], p[1] - a[1]],
      v: Point = [b[0] - p[0], b[1] - p[1]],
      ul = Math.hypot(u[0], u[1]),
      vl = Math.hypot(v[0], v[1]);
    if (ul < 1e-9 || vl < 1e-9) continue;
    const ux = u[0] / ul,
      uy = u[1] / ul,
      vx = v[0] / vl,
      vy = v[1] / vl,
      n: Point = [sign * uy, -sign * ux],
      m: Point = [sign * vy, -sign * vx],
      cross = n[0] * m[1] - n[1] * m[0],
      dot = Math.max(-1, Math.min(1, n[0] * m[0] + n[1] * m[1]));
    if (sign * cross > 1e-6) {
      const theta = Math.acos(dot),
        steps = Math.max(1, Math.ceil(theta / (Math.PI / 6))),
        arcRadius = radius / Math.cos(theta / (2 * steps)),
        start = Math.atan2(n[1], n[0]);
      for (let k = 0; k <= steps; k++) {
        const ang = start + (sign * theta * k) / steps;
        out.push([p[0] + Math.cos(ang) * arcRadius, p[1] + Math.sin(ang) * arcRadius]);
      }
    } else {
      const den = 1 + dot;
      out.push(
        den >= 1e-5
          ? [p[0] + ((n[0] + m[0]) * radius) / den, p[1] + ((n[1] + m[1]) * radius) / den]
          : [p[0] + n[0] * radius, p[1] + n[1] * radius]
      );
    }
  }
  return out.filter((pt, i, arr) => i === 0 || distance(pt, arr[i - 1]) > 1e-4);
}

/** Outer foot footprint of a `castle-landform` part (including an optional safety margin), matching `castleLandformHeight`. */
export function castleLandformFootprint(landform: VectorReliefCastleLandformPart, marginMeters = 4): VectorPolygon {
  const footSpan = Math.max(0, landform.baseRadiusMeters - landform.summitRadiusMeters) + marginMeters;
  if (landform.summitPolygon && landform.summitPolygon.length >= 3) {
    const rounded = roundedOffsetRing(landform.summitPolygon, footSpan);
    if (rounded.length >= 3 && simpleContour(rounded, true)) return { outer: rounded, holes: [] };
    try {
      const mitered = offsetRing(landform.summitPolygon, footSpan);
      if (mitered.length >= 3 && simpleContour(mitered, true)) return { outer: mitered, holes: [] };
    } catch {
      // fall back to radial circle below
    }
  }
  const r = (landform.baseRadiusMeters + marginMeters) / Math.cos(Math.PI / 24);
  return {
    outer: Array.from(
      { length: 24 },
      (_, i) =>
        [
          landform.center[0] + Math.cos((i * Math.PI * 2) / 24) * r,
          landform.center[1] + Math.sin((i * Math.PI * 2) / 24) * r
        ] as Point
    ),
    holes: []
  };
}

/**
 * Reserve the castle precinct before the streets are routed, by the mesh editor's siting rules on the site
 * instead of its cells: size by the town radius (small at 120 m or less, else standard, stepping down when it
 * does not fit), position on the edge in 85% of towns and central otherwise, backed away from the approach roads
 * (the land front), inside the town wall and clear of water, roads, walls and the civic precinct. A detached
 * castle outside the town is not sited: the meshless site holds the town alone.
 */
/**
 * The castle's tiers saved as its platforms (stepped castle §5.4), or taken away where it has none: the relief is
 * replaced, not changed in place, as an earlier pass's document may share it.
 */
function setCastleTiers(doc: VectorCityDocument, tiers: CastleTier[] | undefined) {
  const relief = doc.environment?.relief;
  if (!relief || (!tiers?.length && !relief.earthworks.some(w => isCastleTierId(w.id)))) return;
  doc.environment = {
    ...doc.environment!,
    relief: { ...relief, earthworks: withCastleTierEarthworks(relief.earthworks, tiers ?? []) }
  };
  invalidateVectorTerrain(doc);
}

/**
 * A fort's precinct stepped down its rock's way up (stepped castle §3.2, §4.3, P3): the summit's floor is `site`'s court
 * (the precinct inset by the curtain's), and the tiers `planCastleTiers` lays below it along the rock's access lines
 * meet it. The curtain runs round the floors' outline (`steppedCastleCurtain`), the precinct the curtain's inset beyond
 * it. The most tiers first, then fewer, for the caller to try in turn. Tiers apart are joined by a walled corridor
 * (§7, `castleTierCorridors`), which the curtain takes in. None where the summit alone is all the class asks for.
 */
/** Bend the lower part of `spine` toward `hub` by at most 90° (stepped castle §8.3 step 2). */
function bentSpineTowardHub(spine: readonly Point[], hub: Point): Point[] | undefined {
  if (spine.length < 2) return undefined;
  const pivotIdx = Math.min(spine.length - 1, Math.max(1, Math.floor(spine.length / 2))),
    pivot = spine[pivotIdx],
    prev = spine[pivotIdx - 1],
    inBearing = Math.atan2(pivot[1] - prev[1], pivot[0] - prev[0]),
    toHub = Math.atan2(hub[1] - pivot[1], hub[0] - pivot[0]),
    diff = Math.atan2(Math.sin(toHub - inBearing), Math.cos(toHub - inBearing));
  if (Math.abs(diff) < Math.PI / 12) return undefined;
  const clamped = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, diff)),
    bentBearing = inBearing + clamped,
    tailLen = Math.min(180, Math.max(60, distance(pivot, hub) * 0.65));
  return [
    ...spine.slice(0, pivotIdx + 1),
    [pivot[0] + Math.cos(bentBearing) * tailLen, pivot[1] + Math.sin(bentBearing) * tailLen]
  ];
}

/**
 * Find up to two secondary spines descending opposite / flank mountain slopes from the summit (stepped castle §3.2,
 * P4b): picks bearings whose ground drops smoothly at 12–42° without touching water.
 */
function flankSpinesForRock(
  summit: readonly Point[],
  mainSpine: readonly Point[],
  court: ReturnType<typeof vectorTerrain>,
  archetype?: string
): Point[][] {
  if (archetype === "mesa" || archetype === "lowland-moated" || archetype === "pinnacle") return [];
  if (mainSpine.length < 2) return [];
  const centre = polygonCentroid(summit as Point[]),
    summitH = court.heightAt(centre),
    summitR = Math.max(...summit.map(p => distance(p, centre))),
    mainBearing = Math.atan2(mainSpine[1][1] - centre[1], mainSpine[1][0] - centre[0]);
  const probeBearing = (bearing: number): number | undefined => {
    const ux = Math.cos(bearing),
      uy = Math.sin(bearing);
    let prevH = summitH,
      maxGrade = 0,
      drops = 0,
      samples = 0;
    const startR = summitR + 6;
    for (let r = startR; r <= startR + 70; r += 10) {
      const p: Point = [centre[0] + ux * r, centre[1] + uy * r];
      if (court.waterAt(p) !== null) return undefined;
      const h = court.heightAt(p);
      if (r > startR) {
        const grade = (prevH - h) / 10;
        if (grade > 0.92) return undefined; // steeper than ~42.5°
        maxGrade = Math.max(maxGrade, grade);
        if (grade > 0.08) drops++;
        samples++;
      }
      prevH = h;
    }
    const avgGrade = (summitH - prevH) / (startR + 70);
    if (samples < 3 || drops < 2 || avgGrade < 0.08 || avgGrade > 0.85) return undefined;
    // Prefer steady natural mountain slopes near 25–35° (~0.5–0.7 grade).
    return Math.abs(avgGrade - 0.5) + maxGrade * 0.25;
  };
  const pickBest = (candidates: number[]) => {
    let best: { bearing: number; score: number } | undefined;
    for (const b of candidates) {
      const score = probeBearing(b);
      if (score !== undefined && (!best || score < best.score)) best = { bearing: b, score };
    }
    return best?.bearing;
  };
  const out: Point[][] = [],
    toLine = (b: number): Point[] => [centre, [centre[0] + Math.cos(b) * 110, centre[1] + Math.sin(b) * 110]];
  const opp = pickBest([
    mainBearing + Math.PI,
    mainBearing + Math.PI + Math.PI / 6,
    mainBearing + Math.PI - Math.PI / 6
  ]);
  if (opp !== undefined) out.push(toLine(opp));
  const side = pickBest([mainBearing + Math.PI / 2, mainBearing - Math.PI / 2]);
  if (side !== undefined) out.push(toLine(side));
  return out;
}

/** Renumber a subset of tiers (ordered by role rank so saved earthworks keep monotonic roles, §5.4). */
function renumberTierSubset(subset: readonly CastleTier[]): CastleTier[] {
  const main = subset.filter(t => (t.branch ?? "main") === "main"),
    hasFlanks = subset.length > main.length,
    mainRoles = castleTierRoles(main.length);
  if (hasFlanks && main.length >= 2) mainRoles[mainRoles.length - 1] = "gate-ward";
  const mainRoleByOldN = new Map(main.map((t, i) => [t.n, mainRoles[i]!])),
    flankCount = new Map<string, number>(),
    roleRank = (r: CastleTier["role"]) => (r === "summit" ? 0 : r === "upper-ward" ? 1 : r === "lower-ward" ? 2 : 3);
  const withRoles = subset.map(t => {
    const branch = t.branch ?? "main";
    let role = t.role;
    if (branch === "main") role = mainRoleByOldN.get(t.n) ?? "lower-ward";
    else {
      const k = flankCount.get(branch) ?? 0;
      flankCount.set(branch, k + 1);
      role = k === 0 ? "upper-ward" : "lower-ward";
    }
    return { ...t, role };
  });
  const ordered = [...withRoles].sort(
      (a, b) => roleRank(a.role) - roleRank(b.role) || b.levelMeters - a.levelMeters || a.n - b.n
    ),
    indexMap = new Map(ordered.map((t, i) => [t.n, i]));
  return ordered.map((t, i) => {
    const parentN = t.parentN !== undefined ? indexMap.get(t.parentN) : undefined;
    return {
      ...t,
      n: i,
      id: castleTierId(i, t.role),
      ...(parentN !== undefined ? { parentN } : {})
    };
  });
}

/** Bearing (radians from +X) down a stronghold rock's approach spur (redesign R1). */
function strongholdAccessBearing(rock: VectorReliefRockMassPart, hub?: Point): number {
  if (rock.accessBearing !== undefined) return rock.accessBearing;
  const summit = polygonCentroid(rock.brow),
    exit = rock.access?.[0]?.line[0];
  if (exit) return Math.atan2(exit[1] - summit[1], exit[0] - summit[0]);
  if (hub) return Math.atan2(hub[1] - summit[1], hub[0] - summit[0]);
  return 0;
}

/** Point where the ray from `summit` along `bearing` exits `brow`. */
function browExitPoint(brow: readonly Point[], summit: Point, bearing: number): Point {
  const dx = Math.cos(bearing),
    dy = Math.sin(bearing);
  let bestT = Infinity,
    bestPt: Point | undefined;
  for (let i = 0; i < brow.length; i++) {
    const a = brow[i],
      b = brow[(i + 1) % brow.length],
      ex = b[0] - a[0],
      ey = b[1] - a[1],
      denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const wx = a[0] - summit[0],
      wy = a[1] - summit[1],
      t = (wx * ey - wy * ex) / denom,
      s = (wx * dy - wy * dx) / denom;
    if (t > 1e-6 && s >= -1e-6 && s <= 1 + 1e-6 && t < bestT) {
      bestT = t;
      bestPt = [summit[0] + dx * t, summit[1] + dy * t];
    }
  }
  if (bestPt) return bestPt;
  return brow.reduce((best, p) =>
    (p[0] - summit[0]) * dx + (p[1] - summit[1]) * dy > (best[0] - summit[0]) * dx + (best[1] - summit[1]) * dy
      ? p
      : best
  );
}

/** Main stepped-castle spine down a stronghold rock: legacy `rock.access` if present, else natural spur along `accessBearing` (redesign §5). */
function strongholdSpineLine(rock: VectorReliefRockMassPart, summitCenter: Point, mapHalf?: number): Point[] {
  if (rock.access?.length) return [summitCenter, ...rock.access.flatMap(a => a.line)];
  const bearing = strongholdAccessBearing(rock),
    ux = Math.cos(bearing),
    uy = Math.sin(bearing),
    limit = mapHalf !== undefined ? mapHalf - 20 : Infinity,
    terraces = (rock.terraces ?? [])
      .map(t => polygonCentroid(t.brow))
      .sort((a, b) => distance(a, summitCenter) - distance(b, summitCenter)),
    pts: Point[] = [summitCenter, ...terraces],
    anchor = pts[pts.length - 1];
  for (let d = 25; d <= 300; d += 25) {
    const p: Point = [anchor[0] + ux * d, anchor[1] + uy * d];
    if (Math.abs(p[0]) > limit || Math.abs(p[1]) > limit) break;
    pts.push(p);
  }
  return pts.filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 0.5);
}

function steppedFortSites(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  site: VectorPolygon,
  rock: VectorReliefRockMassPart,
  court: ReturnType<typeof vectorTerrain>,
  hub?: Point
): { site: VectorPolygon; tiers: CastleTier[] }[] {
  const reliefClass = doc.context.fortStronghold?.reliefClass,
    archetype = doc.context.fortStronghold?.archetype;
  if (!reliefClass || (!rock.access?.length && rock.accessBearing === undefined) || site.holes.length) return [];
  const inset = castleCurtainInset(doc, settings, false, site.outer);
  let summit: Point[];
  let range: { low: number; high: number };
  try {
    summit = offsetRing(site.outer, -inset);
    range = court.groundRange(summit);
  } catch {
    return [];
  }
  const mapHalf = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2,
    baseSpine: Point[] = strongholdSpineLine(rock, polygonCentroid(summit), mapHalf),
    bentSpine = hub ? bentSpineTowardHub(baseSpine, hub) : undefined,
    spines = bentSpine ? [baseSpine, bentSpine] : [baseSpine],
    flankSpines = flankSpinesForRock(summit, baseSpine, court, archetype);
  const out: { site: VectorPolygon; tiers: CastleTier[]; multiBranch: boolean }[] = [],
    seen = new Set<string>();
  const pushSubset = (subset: readonly CastleTier[]) => {
    if (subset.length < 2) return;
    const named = renumberTierSubset(subset),
      curtain = steppedCastleCurtain(named);
    if (!curtain) return;
    let precinct: VectorPolygon[] = [site];
    try {
      for (const t of named.slice(1)) {
        const rounded = roundedOffsetRing(t.outline, inset),
          reach = rounded.length >= 3 && simpleContour(rounded, true) ? rounded : offsetRing(t.outline, inset);
        precinct = regionBoolean(precinct, [{ outer: reach, holes: [] }], "union");
      }
      for (const c of castleTierCorridors(named))
        precinct = regionBoolean(precinct, [{ outer: offsetRing(c.outline, inset), holes: [] }], "union");
    } catch {
      return;
    }
    if (precinct.length !== 1 || precinct[0].holes.length) return;
    const outer = precinct[0].outer.filter((p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 0.05);
    if (outer.length < 3 || !simpleContour(outer, true)) return;
    if (outer.length > 512 || !curtain.every(p => pointInPolygon(p, outer))) return;
    const multiBranch = isMultiBranchCastleTiers(named),
      key = `${named.length}:${multiBranch ? 1 : 0}:${Math.round(outer[0][0])},${Math.round(outer[0][1])}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ site: { outer, holes: [] }, tiers: named, multiBranch });
  };

  for (const spine of spines) {
    let tiers: CastleTier[];
    try {
      tiers = planCastleTiers({
        summit: {
          outline: summit,
          levelMeters: Math.max((range.low + range.high) / 2, range.high - CASTLE_MAX_CUT_METERS)
        },
        spine,
        flankSpines,
        ground: court.heightAt,
        blocked: p => court.waterAt(p) !== null,
        reliefClass,
        on: "rock",
        targetAreaM2: fortTargetCurtainArea(settings.castle?.garrison ?? 100),
        minHalfWidthMeters: CASTLE_WALL_METERS / 2 + STEPPED_COURT_HALF_METERS,
        edgeMarginMeters: STEPPED_TOWER_REACH_METERS
      }).tiers;
    } catch {
      continue;
    }
    const mainTiers = tiers.filter(t => (t.branch ?? "main") === "main"),
      flankTiers = tiers.filter(t => (t.branch ?? "main") !== "main");
    // Try multi-branch configurations first (main + flanks, dropping flanks one by one), then main spine alone.
    for (let f = flankTiers.length; f >= 1; f--)
      for (let m = mainTiers.length; m >= 2; m--) pushSubset([...mainTiers.slice(0, m), ...flankTiers.slice(0, f)]);
    for (let m = mainTiers.length; m >= 2; m--) pushSubset(mainTiers.slice(0, m));
  }
  return out
    .sort((a, b) => Number(b.multiBranch) - Number(a.multiBranch) || b.tiers.length - a.tiers.length)
    .map(({ site: s, tiers }) => ({ site: s, tiers }));
}

/**
 * A stepped castle's curtain (stepped castle §6.3): the outline of its tiers' floors, one simple ring; nothing where
 * they do not make one.
 */
export function steppedCastleCurtain(tiers: readonly CastleTier[]): Point[] | undefined {
  // One tier at a time: the clipper merges the shapes of two operands, not those within one. Where two tiers meet, a
  // seam a few centimetres wide over their shared edge joins them: the edge's points are only nearly on both.
  const seams = tiers.slice(1).flatMap(lower => {
    const upper = castleTierParent(tiers, lower),
      edge = upper && castleTierBoundary(upper, lower);
    return edge ? edge.slice(1).map((b, i) => seam(edge[i], b)) : [];
  });
  // Tiers apart are joined by their walled corridors (§7): the curtain's runs along them are the wing walls. A corridor
  // that would cross a third tier's floor leaves the tiers without one ring.
  const corridors = castleTierCorridors(tiers);
  let union: VectorPolygon[] = [];
  try {
    for (const c of corridors)
      for (const t of tiers)
        if (
          t.id !== c.upper.id &&
          t.id !== c.lower.id &&
          regionBoolean([{ outer: c.outline, holes: [] }], [{ outer: t.outline, holes: [] }], "intersection").reduce(
            (n, piece) => n + Math.abs(regionArea(piece)),
            0
          ) > 0.5
        )
          return undefined;
    for (const t of tiers) union = regionBoolean(union, [{ outer: t.outline, holes: [] }], "union");
    for (const ring of seams) if (ring) union = regionBoolean(union, [{ outer: ring, holes: [] }], "union");
    for (const c of corridors) union = regionBoolean(union, [{ outer: c.outline, holes: [] }], "union");
  } catch {
    return undefined;
  }
  if (union.length !== 1 || union[0].holes.length) return undefined;
  const ring = curtainCourse(union[0].outer);
  return ring.length >= 3 && ring.length <= 512 && simpleContour(ring, true) ? ring : undefined;
}

/**
 * A ring a wall's band can follow (`buildPathSurface`): no stretch shorter than `CURTAIN_MIN_EDGE_METERS`, no corner
 * sharper than `CURTAIN_SHARPEST_RADIANS`, no point on a straight line; the tiers' seams leave such.
 */
function curtainCourse(ring: Point[]): Point[] {
  const out = ring.slice();
  for (let changed = true; changed && out.length > 3; ) {
    changed = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const a = out[(i + out.length - 1) % out.length],
        p = out[i],
        b = out[(i + 1) % out.length],
        u: Point = [p[0] - a[0], p[1] - a[1]],
        v: Point = [b[0] - p[0], b[1] - p[1]],
        lu = Math.hypot(u[0], u[1]),
        lv = Math.hypot(v[0], v[1]),
        turn = lu && lv ? Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) : Math.PI,
        off = lu + lv > 0 ? pointSegmentDistance(p, a, b) : 0;
      if (lu < CURTAIN_MIN_EDGE_METERS || turn > CURTAIN_SHARPEST_RADIANS || off < 0.15) {
        out.splice(i, 1);
        changed = true;
        i--;
      }
    }
  }
  return out;
}
const CURTAIN_MIN_EDGE_METERS = 2.2;
const CURTAIN_SHARPEST_RADIANS = (145 * Math.PI) / 180;

/** A strip `TIER_SEAM_METERS` either side of `a`–`b`, past its ends as far. */
function seam(a: Point, b: Point): Point[] | undefined {
  const d = distance(a, b);
  if (d < 1e-6) return undefined;
  const u: Point = [((b[0] - a[0]) / d) * TIER_SEAM_METERS, ((b[1] - a[1]) / d) * TIER_SEAM_METERS],
    n: Point = [-u[1], u[0]];
  return [
    [a[0] - u[0] - n[0], a[1] - u[1] - n[1]],
    [b[0] + u[0] - n[0], b[1] + u[1] - n[1]],
    [b[0] + u[0] + n[0], b[1] + u[1] + n[1]],
    [a[0] - u[0] + n[0], a[1] - u[1] + n[1]]
  ];
}
const TIER_SEAM_METERS = 0.05;

/** Site score a stepped castle gains for tiers down more than one slope: more than the summit brow's own (0.5). */
const MULTI_BRANCH_BONUS = 0.75;

/** How far a tower on a stepped castle's curtain stands out past its tier's edge. */
const STEPPED_TOWER_REACH_METERS = 5;

/** Half a stepped castle's narrowest court, between its walls' inner faces. */
const STEPPED_COURT_HALF_METERS = 6;

export function reserveVectorCastle(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  /** Sites an earlier pass found cutting an approach off from the centre (`generateVectorSkeleton`). */
  avoid: VectorPolygon[] = [],
  /** `dryRun` only rates the best site on relief (`score`), reserving nothing: a castle apart is weighed against it. */
  options: {
    dryRun?: boolean;
    score?: (score: number) => void;
    why?: (reason: string) => void;
    preferInterior?: boolean;
    /** Receives the ground round a fort's precinct the streets laid later keep off: its gate's approach reserve. */
    approachKeepOut?: (keepOut: VectorPolygon) => void;
  } = {}
): boolean {
  const castle = settings.castle;
  if (!castle || !doc.site) return false;
  const sited = castleSiting(doc, settings),
    { hub, radius, sizes, angles } = sited,
    positions = options.preferInterior ? ["central", "edge"] : sited.positions;
  const roads = Object.values(doc.paths).filter(p => p.role === "road"),
    walls = Object.values(doc.paths).filter(p => p.role === "wall"),
    outerWall = walls
      .map(w => samplePath(w).map(s => s.point))
      .sort((a, b) => Math.abs(regionArea({ outer: b, holes: [] })) - Math.abs(regionArea({ outer: a, holes: [] })))[0],
    blocked = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...walls.map(pathSurface),
      ...roads.map(pathSurface),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ];
  const fits = (site: VectorPolygon) =>
    !site.outer.some(p => !containsRegion(doc.site!.domain, p)) &&
    !(outerWall && site.outer.some(p => !pointInPolygon(p, outerWall))) &&
    !regionsOverlap([site], blocked, 1e-5) &&
    !regionsOverlap([site], avoid, 1e-5);
  const candidates = (position: string, sz: CastleSize) => {
    const side = Math.sqrt(TARGET_AREA[sz]),
      reaches =
        position === "edge"
          ? Array.from({ length: 12 }, (_, i) => radius - side * 0.75 - i * radius * 0.04)
          : Array.from({ length: 6 }, (_, i) => side * 0.6 + i * radius * 0.04);
    return reaches.flatMap(reach =>
      reach < side * 0.5
        ? []
        : angles.map(angle => ({
            side,
            site: square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle)
          }))
    );
  };
  const fitsLandform = (site: VectorPolygon, footClearance: number) => {
    let footRing = roundedOffsetRing(site.outer, footClearance);
    if (footRing.length < 3 || !simpleContour(footRing, true)) {
      try {
        footRing = offsetRing(site.outer, footClearance);
      } catch {
        return false;
      }
    }
    const footPoly: VectorPolygon = { outer: footRing, holes: [] };
    if (regionsOverlap([footPoly], blocked, 1e-5) || regionsOverlap([footPoly], avoid, 1e-5)) return false;
    const hubMargin = footClearance + settings.roadWidthMeters / 2 + settings.clearanceMeters + 4;
    let hubRing = roundedOffsetRing(site.outer, hubMargin);
    if (hubRing.length < 3 || !simpleContour(hubRing, true)) {
      try {
        hubRing = offsetRing(site.outer, hubMargin);
      } catch {
        return false;
      }
    }
    return !pointInPolygon(hub, hubRing);
  };
  const hasStronghold = settings.settlement === "fort" && hasFortStrongholdRelief(doc);
  const plannedTerrain = resolveCastleSiteTerrain(doc, settings, "interior", {
    isMotte: castleStyleOf(castle.style, doc).style === "motte-bailey",
    hasExistingProminentHill: hasStronghold
  });
  const water = allVectorWater(doc);
  const hasBridges = Object.keys(doc.connections.bridges).length > 0;
  const sameBankAsHub = (pt: Point) => {
    if (!water.length || hasBridges) return true;
    if (containsRegion(water, pt)) return false;
    return !water.some(w =>
      [w.outer, ...w.holes].some(r => r.some((a, i) => segmentsIntersect(hub, pt, a, r[(i + 1) % r.length])))
    );
  };
  if (settings.settlement === "fort") {
    const castleStyle = vectorCastleProfile(doc, settings, false).profile.style;
    const motte = castleStyle === "motte-bailey";
    const nonRiverWater = (doc.site.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons);
    const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined;
    const targetAreas =
      castle.size !== "auto"
        ? [TARGET_AREA[castle.size]]
        : fortAreaFallbackSequence(
            resolveFortCurtainPlan({
              seed: settings.seed,
              garrison: castle.garrison ?? 100,
              terrain: plannedTerrain,
              historicalPeriod: doc.context.historicalPeriod,
              castleStyle,
              moat: !!castle.moat,
              hasExistingRelief: !!doc.environment?.relief
            }).targetPrecinctAreaM2
          );
    const riverLines =
      hasStronghold && height
        ? Object.values(doc.paths)
            .filter(p => p.role === "river")
            .map(p => samplePath(p).map(s => s.point))
            .filter(pts => pts.length >= 2)
        : [];
    const townExtentMeters = hasStronghold ? vectorTownExtent(doc) : doc.frame.extentMeters;
    const strongholdEval =
      hasStronghold && height
        ? evaluateFortStrongholdSite({
            heightAt: height,
            center: hub,
            townExtentMeters,
            fortRadiusMeters: Math.sqrt(targetAreas[0] / Math.PI),
            isMultiWard: supportsFortMultiWard(castleStyle, castle.garrison ?? 100),
            isMotte: motte,
            seaPolygons: nonRiverWater,
            riverLines,
            mustKeepSameBank: water.length > 0 && !hasBridges,
            minHubDistanceMeters: Math.sqrt(targetAreas[0]) * 0.42,
            frameHalfMeters: townExtentMeters / 2 - 20
          })
        : undefined;
    const curtainTerrain =
      strongholdEval?.best &&
      !motte &&
      castleStyle !== "bastion-citadel" &&
      (strongholdEval.best.prominenceMeters >= 6 || strongholdEval.best.defensibleArcShare >= 0.45)
        ? strongholdEval.best.prominenceMeters >= 14
          ? "cliff-crag"
          : "steep-hill"
        : plannedTerrain;
    const fortPlan = resolveFortCurtainPlan({
      seed: settings.seed,
      garrison: castle.garrison ?? 100,
      terrain: curtainTerrain,
      historicalPeriod: doc.context.historicalPeriod,
      castleStyle,
      moat: !!castle.moat,
      hasExistingRelief: !!doc.environment?.relief,
      explicitPrecinctAreaM2: castle.size !== "auto" ? TARGET_AREA[castle.size] : undefined
    });
    const clearOfNonRiverWater = (site: VectorPolygon, clearanceMeters = 2) => {
      if (!nonRiverWater.length) return true;
      const expanded = roundedOffsetRing(site.outer, clearanceMeters);
      const ring = expanded.length >= 3 && simpleContour(expanded, true) ? expanded : site.outer;
      return !regionsOverlap([{ outer: ring, holes: [] }], nonRiverWater, 1e-5);
    };
    const makeFortSite = (center: Point, areaM2: number, angle: number) =>
      buildFortCurtainPolygon(center, areaM2, angle, settings.seed, fortPlan.shapeKind, {
        insetMeters: castleCurtainInset(doc, settings, false, square(center, Math.sqrt(areaM2), angle).outer),
        bastioned: castleStyle === "bastion-citadel",
        height,
        hugTerrain: fortPlan.mode === "terrain-hugging"
      });
    const hubClearOf = (site: VectorPolygon, margin: number) => {
      let ring = roundedOffsetRing(site.outer, margin);
      if (ring.length < 3 || !simpleContour(ring, true)) {
        try {
          ring = offsetRing(site.outer, margin);
        } catch {
          return !pointInPolygon(hub, site.outer);
        }
      }
      return !pointInPolygon(hub, ring);
    };
    const commitFort = (
      site: VectorPolygon,
      scoreValue: number | undefined,
      roadGap: number,
      /** A stepped castle's tiers (stepped castle §4, P3): saved as the castle's platforms, the summit's included. */
      tiers?: CastleTier[]
    ) => {
      if (!options.dryRun) {
        doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
        setCastleTiers(doc, tiers);
        // The streets laid after the castle keep off its approach ground too, as the roads it was sited by do.
        const keepOut = roadGap > 0 ? keepOutRing(site, roadGap - 1) : undefined;
        if (keepOut) options.approachKeepOut?.({ outer: keepOut, holes: [] });
      }
      if (scoreValue !== undefined) options.score?.(scoreValue);
      return true;
    };
    /** The best of the sites found, each rated once. */
    const bestScored = (matches: { side: number; site: VectorPolygon }[], at: (p: Point) => number) =>
      matches
        .map(m => ({ site: m.site, score: siteScore(m.site.outer, m.side, at, motte, at(hub)) }))
        .reduce((a, b) => (b.score > a.score ? b : a));
    // The gate's approach takes its own ground before the gate (design doc 1 §4.1.1): the roads keep off the precinct
    // by the approach reserve's depth, so the ditch, bridge and barbican its mode calls for find room. A fort's site has
    // room to spare; only where no site keeps that far is the reserve given up.
    const plannedApproach = resolveFortApproachMode({
      explicit: castle.approachMode,
      terrain: plannedTerrain,
      isFort: true,
      isMotte: motte,
      hasMoat: !!castle.moat,
      seed: settings.seed
    });
    const approachGap = plannedApproach ? FORT_APPROACH_SPECS[plannedApproach].reserveDepthMeters + 2 : 0;
    const roadGaps = approachGap > 0 ? [approachGap, 0] : [0];
    const roadSegments = roads.flatMap(road => {
      const pts = samplePath(road).map(q => q.point),
        halfWidth = Math.max(road.width.leftMeters, road.width.rightMeters);
      return pts.slice(1).map((b, k) => ({ a: pts[k], b, halfWidth }));
    });
    const keepOutRing = (site: VectorPolygon, meters: number) => {
      const rounded = roundedOffsetRing(site.outer, meters);
      if (rounded.length >= 3 && simpleContour(rounded, true)) return rounded;
      try {
        return offsetRing(site.outer, meters);
      } catch {
        return undefined;
      }
    };
    const roadGapOk = (site: VectorPolygon, gap: number) => {
      if (gap <= 0) return true;
      // The meeting of the roads stays outside the approach ground, or the streets could not reach it.
      const hubRing = keepOutRing(site, gap + settings.roadWidthMeters / 2 + settings.clearanceMeters);
      if (!hubRing || pointInPolygon(hub, hubRing)) return false;
      const ring = site.outer,
        xs = ring.map(p => p[0]),
        ys = ring.map(p => p[1]),
        x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys),
        y1 = Math.max(...ys);
      for (const { a, b, halfWidth } of roadSegments) {
        const reach = gap + halfWidth;
        if (
          Math.max(a[0], b[0]) < x0 - reach ||
          Math.min(a[0], b[0]) > x1 + reach ||
          Math.max(a[1], b[1]) < y0 - reach ||
          Math.min(a[1], b[1]) > y1 + reach
        )
          continue;
        if (pointInPolygon(a, ring) || ring.some(p => pointSegmentDistance(p, a, b) < reach)) return false;
        for (let i = 0; i < ring.length; i++) {
          const c = ring[i],
            d = ring[(i + 1) % ring.length];
          if (
            segmentsIntersect(a, b, c, d) ||
            pointSegmentDistance(a, c, d) < reach ||
            pointSegmentDistance(b, c, d) < reach
          )
            return false;
        }
      }
      return true;
    };

    const hubMargin = settings.roadWidthMeters / 2 + settings.clearanceMeters + 2;
    const townHalf = townExtentMeters / 2 - 20;
    const waterClearances = hasStronghold && nonRiverWater.length ? [FORT_STRONGHOLD_WATER_CLEARANCE_METERS, 2] : [2];
    // The stronghold's blueprint stood its rock where the castle goes (docs/plan/ce-meshless-fort-steep-stronghold-relief.md
    // §7.1): its summit is tried first, the curtain turned to the way up, before any site the search finds.
    const rock = hasStronghold ? strongholdRock(doc) : undefined;
    // The ground the tiers are laid on: the castle's own earthworks (an earlier pass's tiers) left out.
    const court =
      rock && doc.environment?.relief
        ? vectorTerrain({
            ...doc,
            environment: {
              ...doc.environment,
              relief: {
                ...doc.environment.relief,
                earthworks: doc.environment.relief.earthworks.filter(w => w.ownerId !== CASTLE_FEATURE_ID)
              }
            }
          })
        : undefined;
    const stepped = new Map<string, { site: VectorPolygon; tiers: CastleTier[] }[]>(),
      steppedSites = (site: VectorPolygon) => {
        const key = JSON.stringify(site.outer);
        let found = stepped.get(key);
        if (!found) {
          found = rock && court ? steppedFortSites(doc, settings, site, rock, court, hub) : [];
          stepped.set(key, found);
        }
        return found;
      };
    const rockCandidate: FortStrongholdCandidate[] = [];
    if (rock && height) {
      const point = polygonCentroid(rock.brow),
        bearing = strongholdAccessBearing(rock, hub);
      rockCandidate.push({
        point,
        elevationMeters: rock.summitMeters,
        prominenceMeters: rock.summitMeters - height(hub),
        internalRangeMeters: 0,
        defensibleArcShare: 1,
        bestApproachAngle: bearing,
        ridgeBearing: bearing,
        commandScore: 0,
        score: BLUEPRINT_SITE_SCORE
      });
    }
    const otherStronghold =
        hasStronghold && strongholdEval?.candidates.length ? strongholdEval.candidates.slice(0, 28) : [],
      strongholdPasses = [
        ...(rockCandidate.length ? [rockCandidate] : []),
        ...(otherStronghold.length ? [otherStronghold] : [])
      ];

    // Try the blueprint rock across every road-gap and water-clearance relaxation before considering off-rock sites
    // (stepped castle §8.3), and try full target area before ever shrinking `areaM2`.
    for (const strongholdBatch of strongholdPasses) {
      for (const areaM2 of targetAreas) {
        for (const minRoadGap of roadGaps) {
          if (strongholdBatch.length && height) {
            for (const waterClear of waterClearances) {
              let bestStronghold: { site: VectorPolygon; score: number; tiers?: CastleTier[] } | undefined;
              for (const cand of strongholdBatch) {
                const candAngles = [cand.ridgeBearing ?? cand.bestApproachAngle, cand.bestApproachAngle + Math.PI / 2];
                const isBlueprint = rock && cand.score === BLUEPRINT_SITE_SCORE,
                  archetype = doc.context.fortStronghold?.archetype,
                  steppedBrow = !!isBlueprint && archetype !== "mesa" && archetype !== "lowland-moated",
                  // Non-mesa stepped strongholds size the summit ward to 18% of the target curtain area (min 250 m²),
                  // matching the compact summit brow (stepped castle §6.2, §9.1).
                  baseInset = isBlueprint ? castleCurtainInset(doc, settings, false, rock.brow) : 0,
                  summitCourtM2 = Math.max(250, fortTargetCurtainArea(castle.garrison ?? 100) * 0.18),
                  summitAreaM2 = steppedBrow ? (Math.sqrt(summitCourtM2) + 2 * baseInset) ** 2 : areaM2;
                const makeBrow = (targetM2: number, withFront: boolean) =>
                  isBlueprint && (steppedBrow || !supportsFortMultiWard(castleStyle, castle.garrison ?? 100))
                    ? buildBrowCurtainPolygon(
                        rock.brow,
                        targetM2,
                        baseInset,
                        CASTLE_WALL_METERS,
                        withFront && plannedApproach
                          ? {
                              bearing: cand.bestApproachAngle,
                              depthMeters: FORT_APPROACH_SPECS[plannedApproach].reserveDepthMeters
                            }
                          : undefined
                      )
                    : undefined;
                const summitBrow = makeBrow(summitAreaM2, !steppedBrow),
                  summitPlain: { site: VectorPolygon; bonus: number; tiers?: CastleTier[] }[] = [
                    ...(summitBrow ? [{ site: summitBrow, bonus: 0.5 }] : []),
                    ...candAngles.map(angle => ({ site: makeFortSite(cand.point, summitAreaM2, angle), bonus: 0 }))
                  ],
                  fullBrow = steppedBrow ? makeBrow(areaM2, true) : summitBrow,
                  fullPlain: { site: VectorPolygon; bonus: number; tiers?: CastleTier[] }[] = steppedBrow
                    ? [
                        ...(fullBrow ? [{ site: fullBrow, bonus: 0.25 }] : []),
                        ...candAngles.map(angle => ({ site: makeFortSite(cand.point, areaM2, angle), bonus: 0 }))
                      ]
                    : summitPlain,
                  // On the blueprint's rock the castle steps down its way up (stepped castle §3.2, §4.3): the compact
                  // summit with its tiers first, the most that fit, then the summit alone.
                  shapes =
                    isBlueprint && court
                      ? [
                          ...summitPlain.flatMap(shape =>
                            steppedSites(shape.site).map(v => ({
                              site: v.site,
                              // Tiers down more than one slope of the peak come before a single ribbon (§3.2).
                              bonus: shape.bonus + 1.0 + (isMultiBranchCastleTiers(v.tiers) ? MULTI_BRANCH_BONUS : 0),
                              tiers: v.tiers
                            }))
                          ),
                          ...summitPlain.map(shape => ({ ...shape, bonus: shape.bonus + 0.1 })),
                          ...(steppedBrow ? fullPlain : [])
                        ]
                      : fullPlain;
                for (const { site, bonus, tiers } of shapes) {
                  const blueprint = cand.score === BLUEPRINT_SITE_SCORE;
                  const inDomain = fits(site);
                  const inTownHalf =
                    !walls.length &&
                    !site.outer.some(p => Math.abs(p[0]) > townHalf || Math.abs(p[1]) > townHalf) &&
                    (blueprint || sameBankAsHub(cand.point)) &&
                    !regionsOverlap([site], blocked, 1e-5) &&
                    !regionsOverlap([site], avoid, 1e-5);
                  // A blueprint's site may stand off an FMG city's land, as the outer sweep's may: the ground was
                  // built for it there.
                  if (!inDomain && (!inTownHalf || (doc.site.kind === "fmg" && !blueprint))) continue;
                  if (!clearOfNonRiverWater(site, waterClear)) continue;
                  // A stepped castle's lowest tier stands on its way up, nearer the roads below: its gate's approach is
                  // laid along that way, so the roads only keep off the precinct itself.
                  const gap = tiers ? 0 : minRoadGap;
                  if (!hubClearOf(site, hubMargin) || !roadGapOk(site, gap)) continue;
                  // The fort's provisional domain runs along the way up only (redesign §4.1): a stepped castle's tiers
                  // down the peak's other slopes leave it by design, so every stepped site rates as in it. Rated by the
                  // domain alone, an unstepped site in it outranked a single-spine stepped one (redesign N3).
                  const candScore = cand.score + (inDomain || tiers ? 1.5 : 0) + bonus;
                  if (!bestStronghold || candScore > bestStronghold.score) {
                    bestStronghold = { site, score: candScore, ...(tiers ? { tiers } : {}) };
                  }
                }
              }
              if (bestStronghold) {
                return commitFort(bestStronghold.site, bestStronghold.score, minRoadGap, bestStronghold.tiers);
              }
            }
          }
        }
      }
    }

    // Try full target area across radial domain/outer sweep before shrinking `areaM2`.
    for (const areaM2 of targetAreas) {
      const side = Math.sqrt(areaM2);
      for (const minRoadGap of roadGaps) {
        if (plannedTerrain !== "natural") {
          for (const footClearance of [30, 22, 14]) {
            const minR = side * 0.5 + footClearance + 8;
            const maxR = radius - side * 0.45;
            if (maxR >= minR) {
              const domainMatches: { side: number; site: VectorPolygon }[] = [];
              for (let reach = minR; reach <= maxR + 1e-6; reach += 12) {
                for (const angle of angles) {
                  const site = makeFortSite(
                    [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
                    areaM2,
                    angle
                  );
                  if (
                    fits(site) &&
                    clearOfNonRiverWater(site) &&
                    fitsLandform(site, footClearance) &&
                    roadGapOk(site, minRoadGap)
                  ) {
                    if (!height) return commitFort(site, undefined, minRoadGap);
                    domainMatches.push({ side, site });
                  }
                }
              }
              if (domainMatches.length && height) {
                const best = bestScored(domainMatches, height);
                return commitFort(best.site, best.score, minRoadGap);
              }
            }

            if (!walls.length) {
              const mapHalf =
                (hasStronghold ? townExtentMeters : (doc.frame.mapExtentMeters ?? doc.frame.extentMeters)) / 2 -
                footClearance -
                16;
              const outerMinReach = side * 0.5 + footClearance + 10;
              const outerMaxReach = Math.min(mapHalf - side * 0.6, Math.max(radius, side) + footClearance + 140);
              if (outerMaxReach >= outerMinReach) {
                let bestOuter: { site: VectorPolygon; score: number } | undefined;
                for (let reach = outerMinReach; reach <= outerMaxReach + 1e-6; reach += 12) {
                  for (const angle of angles) {
                    const center: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
                    const site = makeFortSite(center, areaM2, angle);
                    if (site.outer.some(p => Math.abs(p[0]) > mapHalf || Math.abs(p[1]) > mapHalf)) continue;
                    if (!sameBankAsHub(center) || !clearOfNonRiverWater(site)) continue;
                    if (!fitsLandform(site, footClearance) || !roadGapOk(site, minRoadGap)) continue;
                    if (!height) return commitFort(site, undefined, minRoadGap);
                    const score =
                      siteScore(site.outer, side, height, motte, height(hub)) - (reach - outerMinReach) * 0.05;
                    if (!bestOuter || score > bestOuter.score) bestOuter = { site, score };
                  }
                }
                if (bestOuter) return commitFort(bestOuter.site, bestOuter.score, minRoadGap);
              }
            }
          }
        } else {
          const reaches = [
            ...Array.from({ length: 12 }, (_, i) => radius - side * 0.75 - i * radius * 0.04),
            ...Array.from({ length: 6 }, (_, i) => side * 0.6 + i * radius * 0.04)
          ].filter((r, i, arr) => r >= side * 0.5 && arr.indexOf(r) === i);
          const domainMatches: { side: number; site: VectorPolygon }[] = [];
          for (const reach of reaches) {
            for (const angle of angles) {
              const site = makeFortSite(
                [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
                areaM2,
                angle
              );
              if (
                fits(site) &&
                clearOfNonRiverWater(site) &&
                hubClearOf(site, hubMargin) &&
                roadGapOk(site, minRoadGap)
              ) {
                if (!height) return commitFort(site, undefined, minRoadGap);
                domainMatches.push({ side, site });
              }
            }
          }
          if (domainMatches.length && height) {
            const best = bestScored(domainMatches, height);
            return commitFort(best.site, best.score, minRoadGap);
          }

          if (!walls.length) {
            const mapHalf =
              (hasStronghold ? townExtentMeters : (doc.frame.mapExtentMeters ?? doc.frame.extentMeters)) / 2 - 20;
            const minReach = side * 0.55;
            const maxReach = Math.min(mapHalf - side * 0.6, Math.max(radius, side) + 140);
            if (maxReach >= minReach) {
              let bestOuter: { site: VectorPolygon; score: number } | undefined;
              for (let reach = minReach; reach <= maxReach + 1e-6; reach += 12) {
                for (const angle of angles) {
                  const center: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
                  const site = makeFortSite(center, areaM2, angle);
                  if (site.outer.some(p => Math.abs(p[0]) > mapHalf || Math.abs(p[1]) > mapHalf)) continue;
                  if (!sameBankAsHub(center) || !clearOfNonRiverWater(site) || !hubClearOf(site, hubMargin)) continue;
                  if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
                  if (!roadGapOk(site, minRoadGap)) continue;
                  if (!height) return commitFort(site, undefined, minRoadGap);
                  const score = siteScore(site.outer, side, height, motte, height(hub)) - (reach - minReach) * 0.05;
                  if (!bestOuter || score > bestOuter.score) bestOuter = { site, score };
                }
              }
              if (bestOuter) return commitFort(bestOuter.site, bestOuter.score, minRoadGap);
            }
          }
        }
      }
    }
  }
  if (plannedTerrain !== "natural") {
    const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined;
    const motte = castleStyleOf(castle.style, doc).style === "motte-bailey";
    for (const footClearance of [30, 22, 14]) {
      // Try inside the site domain first, with enough clearance from hub and approach roads for the hill foot.
      const domainPositions = !walls.length ? ["edge", "central"] : [...new Set(positions)];
      for (const sz of sizes) {
        const side = Math.sqrt(TARGET_AREA[sz]);
        const domainCandidates: { side: number; site: VectorPolygon }[] = [];
        for (const position of domainPositions) {
          domainCandidates.push(...candidates(position, sz));
          if (!walls.length) {
            const minR = side * 0.5 + footClearance + 8;
            const maxR = Math.max(radius - side * 0.55, minR);
            for (let reach = minR; reach <= maxR + 1e-6; reach += 12) {
              for (const angle of angles) {
                domainCandidates.push({
                  side,
                  site: square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle)
                });
              }
            }
          }
        }
        const matching = domainCandidates.filter(c => fits(c.site) && fitsLandform(c.site, footClearance));
        if (matching.length) {
          const picked = height
            ? matching.sort(
                (a, b) =>
                  siteScore(b.site.outer, b.side, height, motte, height(hub)) -
                  siteScore(a.site.outer, a.side, height, motte, height(hub))
              )[0]
            : matching[0];
          if (!options.dryRun)
            doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...picked.site };
          if (height) options.score?.(siteScore(picked.site.outer, picked.side, height, motte, height(hub)));
          return true;
        }
      }
      // For unwalled settlements (e.g. small forts where the site disc is smaller than hill + camp),
      // place the castle + hill foot on clear open land outside the site centre within the map frame.
      if (!walls.length) {
        const mapHalf = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - footClearance - 16;
        for (const sz of sizes) {
          const side = Math.sqrt(TARGET_AREA[sz]);
          const minReach = side * 0.5 + footClearance + 10;
          const maxReach = Math.min(mapHalf - side * 0.6, Math.max(radius, side) + footClearance + 140);
          if (maxReach < minReach) continue;
          let bestOuter: { site: VectorPolygon; score: number } | undefined;
          for (let reach = minReach; reach <= maxReach + 1e-6; reach += 12) {
            for (const angle of angles) {
              const center: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
              const site = square(center, side, angle);
              if (site.outer.some(p => Math.abs(p[0]) > mapHalf || Math.abs(p[1]) > mapHalf)) continue;
              if (!sameBankAsHub(center)) continue;
              if (!fitsLandform(site, footClearance)) continue;
              if (!height) {
                if (!options.dryRun) doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
                return true;
              }
              const score = siteScore(site.outer, side, height, motte, height(hub)) - (reach - minReach) * 0.05;
              if (!bestOuter || score > bestOuter.score) bestOuter = { site, score };
            }
          }
          if (bestOuter) {
            if (!options.dryRun)
              doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...bestOuter.site };
            options.score?.(bestOuter.score);
            return true;
          }
        }
      }
    }
  }
  const bestReliefSite = () => {
    const height = vectorTerrain(doc).heightAt,
      motte = castleStyleOf(castle.style, doc).style === "motte-bailey";
    for (const sz of sizes) {
      const scored = [...new Set(positions)]
        .flatMap(position => candidates(position, sz))
        .map(c => ({ ...c, score: siteScore(c.site.outer, c.side, height, motte, height(hub)) }))
        .sort((a, b) => b.score - a.score);
      const best = scored.find(c => fits(c.site));
      if (best) return best;
    }
    return undefined;
  };
  // On natural relief the castle reads the ground (docs/plan/ce-meshless-natural-relief.md §6.4): a stone castle
  // takes the most prominent site, a motte the low ground; both keep off ground too steep to build its court on.
  /**
   * An unwalled settlement whose own land holds no castle (a roadside village whose roads cross its small centre:
   * docs/analytics/ce-meshless-fmg-20261205.md E, 2026-12-05): the castle stands beside its centre on the open
   * ground between the roads, the land front last, touching the settlement's land, which grows to take it. The
   * smallest castle first, as a village holds; a walled town's castle stays inside its wall.
   */
  const besideSite = () => {
    if (walls.length) return undefined;
    const half = doc.frame.extentMeters / 2;
    for (const sz of [...sizes].reverse()) {
      const side = Math.sqrt(TARGET_AREA[sz]);
      for (let reach = side * 0.6; reach <= side * 0.6 + BESIDE_REACH_METERS; reach += 4)
        for (const angle of angles) {
          const site = square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle);
          if (site.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10)) continue;
          if (!regionsOverlap([site], doc.site!.domain, 1)) continue;
          if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
          return site;
        }
    }
    return undefined;
  };
  const standBeside = () => {
    const site = besideSite();
    if (!site) return false;
    doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
    doc.site = { ...doc.site!, domain: regionBoolean(doc.site!.domain, [site], "union") };
    return true;
  };
  if (doc.environment?.relief) {
    const best = bestReliefSite();
    if (!best) {
      if (!options.dryRun && standBeside()) return true;
      options.why?.(misfitReason());
      return false;
    }
    if (!options.dryRun) doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...best.site };
    options.score?.(best.score);
    return true;
  }
  for (const position of positions)
    for (const sz of sizes)
      for (const { site } of candidates(position, sz)) {
        if (!fits(site)) continue;
        doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
        return true;
      }
  if (standBeside()) return true;
  options.why?.(misfitReason());
  return false;

  /**
   * Why no site fitted (docs/analytics/ce-meshless-fmg-20261205.md E): the check that refused the most candidates, each
   * taken in the order `fits` makes them. Run only when none fitted.
   */
  function misfitReason(): string {
    const kinds: [string, VectorPolygon[]][] = [
        ["water", allVectorWater(doc)],
        [
          "reserved",
          [
            ...featureReservations(doc),
            ...vectorOccupiedSites(doc, "reserved"),
            ...Object.values(doc.regions).filter(r => r.kind === "reservation")
          ]
        ],
        ["wall", walls.map(pathSurface)],
        ["road", roads.map(pathSurface)],
        ["avoid", avoid]
      ],
      tally = new Map<string, number>();
    for (const position of [...new Set(positions)])
      for (const sz of sizes)
        for (const { site } of candidates(position, sz)) {
          const reason = site.outer.some(p => !containsRegion(doc.site!.domain, p))
            ? "outside-site"
            : outerWall && site.outer.some(p => !pointInPolygon(p, outerWall))
              ? "outside-wall"
              : (kinds.find(([, regions]) => regionsOverlap([site], regions, 1e-5))?.[0] ?? "other");
          tally.set(reason, (tally.get(reason) ?? 0) + 1);
        }
    return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "no-candidate";
  }
}

/**
 * The siting the castle's rules share (P4e): the castle's position (edge in 85% of towns when left to the generator),
 * its sizes by the site's radius (stepping down when one does not fit), and the bearings from the centre, those
 * away from the approach roads (the land front) first.
 */
function castleSiting(doc: VectorCityDocument, settings: VectorGenerationSettings) {
  const castle = settings.castle!,
    hub = doc.site!.center,
    radius = Math.max(...doc.site!.domain.flatMap(d => d.outer.map(p => distance(p, hub)))),
    rng = makeRng(`${settings.seed}:castle:placement`),
    // A castle asked for on the town wall stands on its edge (the mesh editor: never central and integrated).
    drawn = rng() < 0.85 ? "edge" : "central",
    preferred = castle.position !== "auto" ? castle.position : castle.relationship === "integrated" ? "edge" : drawn,
    positions = castle.position === "auto" ? [preferred, preferred === "edge" ? "central" : "edge"] : [preferred],
    size: CastleSize =
      castle.size !== "auto"
        ? castle.size
        : castle.garrison !== undefined
          ? garrisonCastleSize(castle.garrison)
          : radius <= 120
            ? "small"
            : "standard",
    sizes: CastleSize[] = castle.size !== "auto" ? [size] : CASTLE_SIZES.slice(CASTLE_SIZES.indexOf(size));
  // The land front: the mean bearing of the approach roads' outer ends.
  const front = Object.values(doc.paths)
    .filter(p => p.role === "road")
    .reduce<Point>(
      (sum, road) => {
        const points = samplePath(road).map(s => s.point),
          far = distance(points[0], hub) > distance(points.at(-1)!, hub) ? points[0] : points.at(-1)!,
          d = distance(far, hub) || 1;
        return [sum[0] + (far[0] - hub[0]) / d, sum[1] + (far[1] - hub[1]) / d];
      },
      [0, 0]
    );
  const angles = Array.from({ length: 32 }, (_, i) => (i * Math.PI) / 16).sort(
    (a, b) => Math.cos(a) * front[0] + Math.sin(a) * front[1] - (Math.cos(b) * front[0] + Math.sin(b) * front[1])
  );
  return { hub, radius, preferred, positions, sizes, angles };
}

/** A castle's curtain stands this far inside its precinct (`buildVectorFeature`, a castle without a moat). */
const CASTLE_CURTAIN_INSET_METERS = 8;
/** A bastioned citadel's curtain stands this share of its precinct's side in, so its bastions, whose faces are 2/7 of
 * the curtain (`castleLayoutBuilder`), stand within the precinct (castle overhaul C4). */
const BASTIONED_CURTAIN_INSET_SHARE = 0.15;

/** How far the castle's curtain stands inside its precinct `site`: further for a bastioned citadel (§5.2). */
export function castleCurtainInset(
  doc: VectorCityDocument,
  settings: Pick<VectorGenerationSettings, "castle" | "settlement">,
  integrated: boolean,
  site: Point[]
): number {
  const works =
    vectorCastleProfile(doc, settings, integrated).profile.style === "bastion-citadel"
      ? Math.max(
          CASTLE_CURTAIN_INSET_METERS,
          Math.sqrt(Math.abs(regionArea({ outer: site, holes: [] }))) * BASTIONED_CURTAIN_INSET_SHARE
        )
      : CASTLE_CURTAIN_INSET_METERS;
  // A moat runs between the curtain and the precinct's edge (`buildVectorFeature`: its width and 6 m).
  return settings.castle?.moat ? Math.max(works, CASTLE_MOAT_METERS + 6) : works;
}
/** At most this share of the walled town is castle (castle overhaul §4.5, C0). */
const CASTLE_TOWN_SHARE = 0.25;
/** Protrusion shares for straddling (3) and outer-wall (2) integrated castle placements. */
const STRADDLING_PROTRUSIONS = [0.45, 0.35, 0.55];
const OUTER_WALL_PROTRUSIONS = [0.88, 0.82, 0.92];
/** Minimum outward step (m) for inner-wall castles so the wall junction segment exceeds wall thickness and avoids width-fold. */
const INNER_WALL_STEP_METERS = 5.5;
/** Minimum segment length (m) on the merged town wall around an integrated castle to prevent width-fold errors. */
const MIN_INTEGRATED_WALL_SEGMENT_METERS = 4.6;
/** Within this the castle's curtain and the town wall are one line. */
const SHARED_WALL_METERS = 0.05;

/**
 * A castle integrated with the town wall (ce-meshless-castle-placement-variants.md §4.2):
 * - `inner-wall` (4): wholly inside the wall circuit with its field-side curtain flush on the wall line.
 * - `outer-wall` (2): projecting outside the wall circuit with its town-side curtain flush on the wall line.
 * - `straddling` (3): astride the wall line, half inside and half outside.
 */
export function integratedVectorCastleSite(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  ring: Point[],
  avoid: VectorPolygon[] = [],
  /** The wall's line round the castle as the town takes it (a sea town's opened on the waterfront), or nothing when
   * the town cannot take that site. */
  accept: (ring: Point[]) => { wall: Point[]; closed: boolean } | undefined = ring => ({ wall: ring, closed: true }),
  mode: "inner-wall" | "outer-wall" | "straddling" = "straddling"
): { site: VectorPolygon; wall: Point[]; closed: boolean } | undefined {
  if (!settings.castle || !doc.site) return undefined;
  const { hub, sizes, angles } = castleSiting(doc, settings);
  const town = { outer: ring, holes: [] },
    townArea = Math.abs(regionArea(town)),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    // Each approach runs on from its inner end to the centre: the castle keeps off that way in too.
    probes = roads.flatMap(road => {
      const end = samplePath(road)
        .map(s => s.point)
        .sort((a, b) => distance(a, hub) - distance(b, hub))[0];
      return distance(end, hub) > 1
        ? [pathSurface({ ...road, id: `${road.id}:probe`, source: curveSource([end, hub], "polyline", false) })]
        : [];
    }),
    waters = allVectorWater(doc),
    nonRiverWaters = (doc.site.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons),
    blocked = [
      ...waters,
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...roads.map(pathSurface),
      ...probes,
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ];
  // Where the ray from the centre along `angle` meets the wall ring, with the outward normal of that wall edge.
  const hitAlong = (angle: number): { reach: number; point: Point; normalAngle: number } | undefined => {
    const d: Point = [Math.cos(angle), Math.sin(angle)];
    let best: { reach: number; point: Point; normalAngle: number } | undefined;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        e: Point = [b[0] - a[0], b[1] - a[1]],
        den = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(den) < 1e-12) continue;
      const w: Point = [a[0] - hub[0], a[1] - hub[1]],
        t = (w[0] * e[1] - w[1] * e[0]) / den,
        u = (w[0] * d[1] - w[1] * d[0]) / den;
      if (t > 0 && u >= 0 && u <= 1 && (!best || t > best.reach)) {
        const len = Math.hypot(e[0], e[1]) || 1;
        // Pick the edge normal pointing outward along the ray `d`.
        let nx = e[1] / len,
          ny = -e[0] / len;
        if (nx * d[0] + ny * d[1] < 0) {
          nx = -nx;
          ny = -ny;
        }
        best = {
          reach: t,
          point: [hub[0] + d[0] * t, hub[1] + d[1] * t],
          normalAngle: Math.atan2(ny, nx)
        };
      }
    }
    return best;
  };
  const halfFrame = doc.frame.extentMeters / 2;
  const candidate = (side: number, param: number, angle: number) => {
    const hit = hitAlong(angle);
    if (!hit) return undefined;
    const inset = castleCurtainInset(doc, settings, true, square([0, 0], side, 0).outer),
      curtainSide = side - 2 * inset;
    if (curtainSide < 12) return undefined;
    let center: Point;
    let orientation: number;
    if (mode === "inner-wall") {
      // Align field-side curtain inside the wall edge, stepping just past wall thickness so the union never width-folds.
      orientation = hit.normalAngle;
      const nx = Math.cos(orientation),
        ny = Math.sin(orientation),
        tx = -ny,
        ty = nx,
        depth = curtainSide / 2 - INNER_WALL_STEP_METERS;
      center = [hit.point[0] - nx * depth + tx * param * side, hit.point[1] - ny * depth + ty * param * side];
      if (distance(center, hub) < side * 0.45) return undefined;
    } else if (mode === "outer-wall") {
      // Align town-side curtain just inside the wall edge so the castle projects cleanly outside.
      orientation = hit.normalAngle;
      const nx = Math.cos(orientation),
        ny = Math.sin(orientation),
        shift = curtainSide * (param - 0.5);
      center = [hit.point[0] + nx * shift, hit.point[1] + ny * shift];
      if (distance(center, hub) < side * 0.6) return undefined;
    } else {
      // Straddling: centre near the wall line along the radial bearing.
      orientation = angle;
      const reach = hit.reach + side * (param - 0.5);
      if (reach < side * 0.6) return undefined;
      center = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
    }
    const site = square(center, side, orientation);
    if (site.outer.some(p => Math.abs(p[0]) > halfFrame - 10 || Math.abs(p[1]) > halfFrame - 10)) return undefined;
    let curtain: Point[];
    try {
      curtain = offsetRing(site.outer, -inset);
    } catch {
      return undefined;
    }
    const curtainPoly: VectorPolygon = { outer: curtain, holes: [] };
    // For inner-wall, the field-side margin of `site` outside the wall has no moat; test `curtain` + interior of `site`.
    const testFootprint =
      mode === "inner-wall" ? [curtainPoly, ...regionBoolean([site], [town], "intersection")] : [site];
    if (regionsOverlap(testFootprint, blocked, 1e-5) || regionsOverlap(testFootprint, avoid, 1e-5)) return undefined;
    // The curtain stands partly out of the town so `townSideCurtain` can split field side vs town side cleanly.
    const out = curtain.filter(p => !pointInPolygon(p, ring)).length;
    if (out === 0 || out === curtain.length) return undefined;
    const curtainArea = Math.abs(regionArea(curtainPoly));
    const insideArea = regionBoolean([curtainPoly], [town], "intersection").reduce(
      (sum, p) => sum + Math.abs(regionArea(p)),
      0
    );
    const insideShare = curtainArea > 1e-6 ? insideArea / curtainArea : 0;
    if (mode === "inner-wall" && insideShare < 0.78) return undefined;
    if (mode === "outer-wall" && insideShare > 0.35) return undefined;
    const union = regionBoolean([town], [curtainPoly], "union");
    if (union.length !== 1 || union[0].holes.length || !simpleContour(union[0].outer, true)) return undefined;
    // Ensure the resulting wall never projects into non-river water (sea/lake).
    if (nonRiverWaters.length && regionsOverlap([{ outer: union[0].outer, holes: [] }], nonRiverWaters, 1e-5)) {
      const outsideTown = regionBoolean([{ outer: union[0].outer, holes: [] }], [town], "difference");
      if (regionsOverlap(outsideTown, nonRiverWaters, 1e-5)) return undefined;
    }
    // The wall is carried round the curtain's field side: each corner standing out of the town stays on its line.
    const taken = accept(union[0].outer),
      line = taken && [...taken.wall, ...(taken.closed ? [taken.wall[0]] : [])];
    if (
      !line ||
      line.some((a, i) => i > 0 && distance(a, line[i - 1]) < MIN_INTEGRATED_WALL_SEGMENT_METERS) ||
      curtain.some(
        p =>
          !pointInPolygon(p, ring) &&
          !line.some((a, i) => i > 0 && pointSegmentDistance(p, line[i - 1], a) < SHARED_WALL_METERS)
      )
    )
      return undefined;
    if (!townSideCurtain(curtain, taken!.wall)) return undefined;
    return { site, ...taken! };
  };
  // On natural relief the castle reads the ground, as inside the town (`reserveVectorCastle`): of the sites on the
  // wall line, a stone castle takes the most prominent, a motte the low ground.
  const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined,
    motte = castleStyleOf(settings.castle.style, doc).style === "motte-bailey",
    params =
      mode === "inner-wall"
        ? [0, -0.15, 0.15]
        : mode === "outer-wall"
          ? OUTER_WALL_PROTRUSIONS
          : STRADDLING_PROTRUSIONS;
  for (const sz of sizes) {
    if (TARGET_AREA[sz] > townArea * CASTLE_TOWN_SHARE) continue;
    const side = Math.sqrt(TARGET_AREA[sz]);
    let best: (NonNullable<ReturnType<typeof candidate>> & { score: number }) | undefined;
    for (const param of params)
      for (const angle of angles) {
        const found = candidate(side, param, angle);
        if (!found) continue;
        if (!height) return found;
        const score = siteScore(found.site.outer, side, height, motte, height(hub));
        if (!best || score > best.score) best = { ...found, score };
      }
    if (best) return { site: best.site, wall: best.wall, closed: best.closed };
  }
  return undefined;
}

/**
 * The town side of an integrated castle's curtain (castle overhaul §4.2): the open line of the curtain inside the
 * town, from where the town wall leaves the curtain to where it meets it again. Undefined when the castle stands
 * clear of the town wall.
 */
export function townSideCurtain(curtain: Point[], wall: Point[]): Point[] | undefined {
  const onWall = (p: Point) =>
    wall.some((a, i) => pointSegmentDistance(p, a, wall[(i + 1) % wall.length]) < SHARED_WALL_METERS);
  const shared = curtain.map(onWall);
  if (!shared.some(Boolean) || shared.every(Boolean)) return undefined;
  const n = curtain.length,
    // The first curtain corner on the town side after a shared one.
    start = shared.findIndex((s, i) => !s && shared[(i + n - 1) % n]),
    run: Point[] = [];
  for (let k = 0; k < n && !shared[(start + k) % n]; k++) run.push(curtain[(start + k) % n]);
  // Where the wall leaves the curtain: its vertex on the curtain's side between a shared corner and the run.
  const junction = (a: Point, b: Point) =>
    wall
      .filter(p => pointSegmentDistance(p, a, b) < SHARED_WALL_METERS && distance(p, b) > SHARED_WALL_METERS)
      .sort((p, q) => distance(p, b) - distance(q, b))[0];
  const before = junction(curtain[(start + n - 1) % n], run[0]),
    after = junction(curtain[(start + run.length) % n], run.at(-1)!);
  if (!before || !after || shared.filter(s => !s).length !== run.length) return undefined;
  return [before, ...run, after];
}

/** A town-side moat ends this far short of the town wall's line, past its half thickness. */
const MOAT_END_CLEARANCE_METERS = 4;

/**
 * The moat of a castle on the town wall (castle overhaul, 2026-11-27): the stretch of the moat ring (between the curtain
 * and the precinct's edge, `buildVectorFeature`) beside the town-side curtain, from where the town wall meets the curtain
 * to where it leaves it, each end drawn back from the town wall. The field side has the town's own ditch, if any.
 */
function townSideMoat(site: Point[], curtain: Point[], townSide: Point[], wall: Point[]): Point[] | undefined {
  let ring: Point[];
  try {
    ring = offsetRing(site, -(2 + CASTLE_MOAT_METERS / 2));
  } catch {
    return undefined;
  }
  if (ring.length !== curtain.length) return undefined;
  const n = curtain.length,
    index = (p: Point) => curtain.findIndex(q => distance(p, q) < 1e-6),
    // The moat point beside a point on the curtain's side from corner i to corner i + 1.
    beside = (p: Point): Point | undefined => {
      for (let i = 0; i < n; i++) {
        const a = curtain[i],
          b = curtain[(i + 1) % n],
          length = distance(a, b);
        if (pointSegmentDistance(p, a, b) > 0.05 || length < 1e-6) continue;
        const t = distance(a, p) / length,
          c = ring[i],
          d = ring[(i + 1) % n];
        return [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t];
      }
      return undefined;
    };
  const corners = townSide.slice(1, -1).map(index);
  if (corners.some(i => i < 0)) return undefined;
  const first = beside(townSide[0]),
    last = beside(townSide.at(-1)!);
  if (!first || !last) return undefined;
  // Each end is drawn back along the moat until its water keeps its clearance from the town wall's line.
  const clear = (p: Point) =>
      Math.min(...wall.map((a, i) => pointSegmentDistance(p, a, wall[(i + 1) % wall.length]))) >=
      MOAT_END_CLEARANCE_METERS + CASTLE_MOAT_METERS / 2,
    line = densifyLine([first, ...corners.map(i => ring[i]), last], 1),
    from = line.findIndex(clear),
    to = line.length - 1 - [...line].reverse().findIndex(clear);
  if (from < 0 || to - from < 2) return undefined;
  return line
    .slice(from, to + 1)
    .filter((p, i, a) => i === 0 || i === a.length - 1 || corners.some(k => distance(ring[k], p) < 1e-6));
}

function densifyLine(line: Point[], step: number): Point[] {
  const out: Point[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      n = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** A height apart from the town takes the castle when it stands this much over the ground about it (§4.3, C7). */
const DETACHED_MIN_PROMINENCE_METERS = 10;
/** ...and this much over the town's centre. */
const DETACHED_MIN_RISE_METERS = 5;
/** Without a hill of its own, a height this much over the town's centre (a valley side, the upper slope) commands it. */
const DETACHED_COMMANDING_RISE_METERS = 30;
/** The farthest a castle apart from its town stands, in town radii from its centre. */
const DETACHED_MAX_REACH = 2.5;
const DETACHED_RING_STEP_METERS = 20;
/** How much better (in the score's metres) a height apart must rate than the best site in the town. */
const DETACHED_ADVANTAGE = 5;

/**
 * A castle apart from its town on a height (castle overhaul §4.3, C7): on natural relief, a stone castle takes a hill
 * top or a spur's end outside the town when one stands well over the ground about it and over the town, as castles
 * held the heights over the towns at their feet. Candidates ring the town out to 2.5 of its radius, clear of water,
 * roads, walls and reserved ground, wholly outside the town; the most prominent wins. A motte keeps to the low ground
 * and a fort is its castle, so neither stands apart.
 */
export function detachedVectorCastleSite(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  avoid: VectorPolygon[] = [],
  options: { allowAnyLand?: boolean; onExistingHill?: (existing: boolean) => void } = {}
): VectorPolygon | undefined {
  const castle = settings.castle;
  if (!castle || !doc.site || settings.settlement === "fort") return undefined;
  const isMotte = castleStyleOf(castle.style, doc).style === "motte-bailey";
  const isBastioned = vectorCastleProfile(doc, settings, true).profile.style === "bastion-citadel";
  const allowTerrainShape = !isMotte && !isBastioned;
  const { hub, sizes, angles } = castleSiting(doc, settings),
    wall = doc.paths["auto-wall"],
    town = wall
      ? [{ outer: samplePath(wall).map(s => s.point), holes: [] }]
      : doc.site.domain.map(d => ({ outer: d.outer, holes: d.holes })),
    townRadius = Math.max(...town.flatMap(t => t.outer.map(p => distance(p, hub)))),
    half = doc.frame.extentMeters / 2,
    blocked = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...Object.values(doc.paths)
        .filter(p => p.role === "road" || p.role === "wall")
        .map(pathSurface),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ];

  // Pass 1: natural prominent hill on existing relief (castle overhaul §4.3, C7).
  if (doc.environment?.relief && !isMotte && castle.position !== "central") {
    const height = vectorTerrain(doc).heightAt;
    let inTown = -Infinity;
    reserveVectorCastle(doc, settings, avoid, { dryRun: true, score: v => (inTown = v) });
    let best: { site: VectorPolygon; score: number } | undefined;
    for (const sz of sizes) {
      const side = Math.sqrt(TARGET_AREA[sz]);
      for (
        let reach = townRadius + side * 0.8;
        reach <= townRadius * DETACHED_MAX_REACH;
        reach += DETACHED_RING_STEP_METERS
      )
        for (const angle of angles) {
          const site = square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle);
          if (site.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10)) continue;
          if (site.outer.some(p => containsRegion(town, p)) || containsRegion([site], hub)) continue;
          const inside = site.outer.map(height),
            centre: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
            around = Array.from({ length: 16 }, (_, k) => {
              const a = (k * Math.PI) / 8,
                r = side * 0.7 + 40;
              return height([centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r]);
            }),
            mean = (v: number[]) => v.reduce((n, x) => n + x, 0) / v.length,
            top = mean([...inside, height(centre)]),
            prominence = top - mean(around),
            fall = (Math.max(...inside) - Math.min(...inside)) / (side * 1.41);
          const rise = top - height(hub);
          if (
            rise < DETACHED_MIN_RISE_METERS ||
            (prominence < DETACHED_MIN_PROMINENCE_METERS && (rise < DETACHED_COMMANDING_RISE_METERS || prominence < 2))
          )
            continue;
          if (fall > CASTLE_SITE_FALL * 2) continue;
          const score =
            prominence + rise * 0.5 - Math.max(0, fall - CASTLE_SITE_FALL) * 100 - (reach - townRadius) * 0.02;
          if (best && score <= best.score) continue;
          if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
          best = { site, score };
        }
      if (best && best.score >= inTown + DETACHED_ADVANTAGE) {
        options.onExistingHill?.(true);
        if (allowTerrainShape) {
          const c: Point = [
            best.site.outer.reduce((s, p) => s + p[0], 0) / best.site.outer.length,
            best.site.outer.reduce((s, p) => s + p[1], 0) / best.site.outer.length
          ];
          const area = Math.abs(regionArea(best.site));
          const shaped = terrainCastlePolygon(
            c,
            area,
            Math.atan2(c[1] - hub[1], c[0] - hub[0]),
            settings.seed,
            "contour",
            height
          );
          if (
            simpleContour(shaped.outer, true) &&
            !shaped.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10) &&
            !shaped.outer.some(p => containsRegion(town, p)) &&
            !regionsOverlap([shaped], blocked, 1e-5) &&
            !regionsOverlap([shaped], avoid, 1e-5)
          )
            return shaped;
        }
        return best.site;
      }
    }
  }

  if (!options.allowAnyLand) return undefined;

  // Pass 2: detached castle on clear open land outside the town (ce-meshless-castle-placement-variants.md §4.2, §6).
  // Keep clear of suburban approach roads so the castle's hill/cliff landform never swallows them, while still
  // staying on a side with an unobstructed line to an outside road for the castle's own ascent road.
  const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined;
  const wallRing = wall && samplePath(wall).map(s => s.point);
  const outsideRoads = Object.values(doc.paths)
    .filter(p => p.role === "road" && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`))
    .map(p => samplePath(p).map(s => s.point));
  const outsideRoadPts = outsideRoads.flat().filter(q => !wallRing || !pointInPolygon(q, wallRing));
  const crossesWall = (a: Point, b: Point) =>
    !!wallRing && wallRing.some((p, i) => segmentsIntersect(a, b, p, wallRing[(i + 1) % wallRing.length]));
  const distToRoads = (pt: Point) => {
    let best = Infinity;
    for (const line of outsideRoads)
      for (let i = 1; i < line.length; i++) best = Math.min(best, pointSegmentDistance(pt, line[i - 1], line[i]));
    return best;
  };
  const plannedTerrain = resolveCastleSiteTerrain(doc, settings, "detached", {
    isMotte,
    hasExistingProminentHill: false
  });
  const minRoadMargin = plannedTerrain === "natural" ? 20 : 52;
  for (const sz of sizes) {
    const side = Math.sqrt(TARGET_AREA[sz]);
    const minReach = townRadius + Math.max(55, side * 1.15),
      maxReach = Math.min(half - side * 0.65 - 10, townRadius * DETACHED_MAX_REACH);
    if (maxReach < minReach) continue;
    let best: { site: VectorPolygon; score: number } | undefined;
    for (let reach = minReach; reach <= maxReach; reach += DETACHED_RING_STEP_METERS)
      for (const angle of angles) {
        const centre: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
          site = square(centre, side, angle);
        if (site.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10)) continue;
        if (site.outer.some(p => containsRegion(town, p)) || containsRegion([site], hub)) continue;
        if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
        const roadGap = Math.min(...site.outer.map(distToRoads), distToRoads(centre) - side * 0.5);
        const nearRoad = outsideRoadPts
          .map(q => ({ q, d: distance(centre, q), clear: !crossesWall(centre, q) }))
          .sort((a, b) => (a.clear === b.clear ? a.d - b.d : a.clear ? -1 : 1))[0];
        // Strongly prefer sites far enough from suburban roads to fit the hill/cliff foot clear of them.
        const clearanceScore = roadGap >= minRoadMargin ? 80 : -200 + roadGap * 2;
        const idealDist = side * 0.6 + minRoadMargin + 30;
        const roadScore = nearRoad ? (nearRoad.clear ? 40 : -50) - Math.abs(nearRoad.d - idealDist) * 0.05 : 0;
        const reliefScore = height ? siteScore(site.outer, side, height, isMotte, height(hub)) : 0;
        const score = reliefScore + clearanceScore + roadScore - (reach - minReach) * 0.03;
        if (!best || score > best.score) best = { site, score };
      }
    if (best) {
      options.onExistingHill?.(false);
      if (allowTerrainShape) {
        const shapeRng = makeRng(`${settings.seed}:castle:shapeKind`);
        const kind: "ridge" | "crown" | undefined =
          plannedTerrain === "steep-hill" || plannedTerrain === "cliff-crag"
            ? shapeRng() < 0.55
              ? "ridge"
              : "crown"
            : plannedTerrain === "low-hill" && shapeRng() < 0.5
              ? "crown"
              : undefined;
        if (kind) {
          const c: Point = [
            best.site.outer.reduce((s, p) => s + p[0], 0) / best.site.outer.length,
            best.site.outer.reduce((s, p) => s + p[1], 0) / best.site.outer.length
          ];
          const area = Math.abs(regionArea(best.site));
          // Align ridge perpendicular or oblique to the town bearing so its long curtain commands the valley.
          const baseAngle = Math.atan2(c[1] - hub[1], c[0] - hub[0]) + (kind === "ridge" ? Math.PI / 2 : 0);
          const shaped = terrainCastlePolygon(c, area, baseAngle, settings.seed, kind);
          if (
            simpleContour(shaped.outer, true) &&
            !shaped.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10) &&
            !shaped.outer.some(p => containsRegion(town, p)) &&
            !regionsOverlap([shaped], blocked, 1e-5) &&
            !regionsOverlap([shaped], avoid, 1e-5) &&
            Math.min(...shaped.outer.map(distToRoads)) >= Math.min(minRoadMargin * 0.65, 24)
          )
            return shaped;
        }
      }
      return best.site;
    }
  }
  return undefined;
}

/**
 * Add a local natural landform (`low-hill`, `steep-hill`, or `cliff-crag`) under the reserved castle precinct when
 * `siteTerrain` resolves to a landform (ce-meshless-castle-placement-variants.md §6.4).
 * Clamps the landform's foot radius clear of water and (for detached castles) the town wall so neither is distorted.
 */
export function applyCastleSiteLandform(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  site: VectorPolygon,
  mode: ResolvedCastlePlacementMode,
  existingHill: boolean
): void {
  if (!settings.castle || !doc.site) return;
  const isFort = settings.settlement === "fort";
  const stronghold = isFort && hasFortStrongholdRelief(doc);
  const isMotte = castleStyleOf(settings.castle.style, doc).style === "motte-bailey";
  const explicitSite = settings.castle.siteTerrain;
  let variant: ResolvedCastleSiteTerrain;
  if (stronghold) {
    // A stronghold's rock is the castle's landform (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §19).
    if (strongholdRock(doc)) return;
    if (isMotte || explicitSite === "natural") return;
    if (explicitSite && explicitSite !== "auto") {
      variant = explicitSite;
    } else {
      const askedApproach = settings.castle.approachMode;
      if (
        settings.castle.moat ||
        askedApproach === "barbican-moat" ||
        askedApproach === "drawbridge-moat" ||
        askedApproach === "stone-bridge-moat" ||
        askedApproach === "barbican-flat"
      ) {
        return;
      }
      if (askedApproach === "crag-viaduct") {
        variant = "cliff-crag";
      } else {
        const hasRivers = Object.values(doc.paths).some(p => p.role === "river");
        const hasCoast = (doc.site.water ?? []).some(w => !w.riverPathId && w.polygons.length > 0);
        const archetype = resolveFortTerrainArchetype({
          seed: settings.seed,
          fortTerrain: settings.fortTerrain,
          hasRivers,
          hasCoast,
          castleStyle: settings.castle.style,
          siteTerrain: explicitSite,
          approachMode: askedApproach
        });
        if (!archetype || archetype === "lowland-moated") return;
        if (
          archetype === "summit-crag" ||
          archetype === "escarpment-edge" ||
          archetype === "coastal-headland" ||
          archetype === "mesa" ||
          archetype === "pinnacle"
        ) {
          variant = "cliff-crag";
        } else if (
          archetype === "spur-fort" ||
          archetype === "ridge-crest" ||
          archetype === "mountain-pass" ||
          archetype === "crag-and-tail" ||
          archetype === "cuesta-crest"
        ) {
          variant = makeRng(`${settings.seed}:castle:stronghold-crown`)() < 0.65 ? "cliff-crag" : "steep-hill";
        } else if (archetype === "river-bend") {
          variant = "steep-hill";
        } else {
          return;
        }
      }
    }
  } else {
    variant = resolveCastleSiteTerrain(doc, settings, mode, {
      isMotte,
      hasExistingProminentHill: existingHill
    });
  }
  if (variant === "natural") return;

  const center: Point = [
    site.outer.reduce((s, p) => s + p[0], 0) / site.outer.length,
    site.outer.reduce((s, p) => s + p[1], 0) / site.outer.length
  ];
  const side = Math.sqrt(Math.abs(regionArea(site)));
  const rng = makeRng(`${settings.seed}:castle:landform`);

  // Match the hill/cliff summit plateau to the castle's outer curtain polygon (for irregular ridge/crown castles too).
  const inset = castleCurtainInset(doc, settings, true, site.outer);
  const summitPolygon = (() => {
    try {
      const shoulder = variant === "low-hill" ? 4 : variant === "steep-hill" ? 2.5 : 1.8;
      const poly = offsetRing(site.outer, -Math.max(0.5, inset - CASTLE_WALL_METERS / 2 - shoulder));
      return poly.length >= 3 && simpleContour(poly, true) ? poly : undefined;
    } catch {
      return undefined;
    }
  })();

  // Summit plateau covers the castle's curtain and court cleanly without eating all foot-slope room.
  const summitRadiusMeters = side * (variant === "low-hill" ? 0.58 : variant === "steep-hill" ? 0.54 : 0.52);
  let footWidth =
    variant === "low-hill" ? 50 + rng() * 20 : variant === "steep-hill" ? 45 + rng() * 15 : 60 + rng() * 20;

  // Measure clearance from the actual summit edge (polygon or radius) so foot slopes never lift water, walls, or roads.
  const summitEdgeDist = (pt: Point) => {
    if (summitPolygon) {
      if (pointInPolygon(pt, summitPolygon)) return 0;
      let best = Infinity;
      for (let i = 0; i < summitPolygon.length; i++)
        best = Math.min(
          best,
          pointSegmentDistance(pt, summitPolygon[i], summitPolygon[(i + 1) % summitPolygon.length])
        );
      return best;
    }
    return Math.max(0, distance(pt, center) - summitRadiusMeters);
  };
  const clearanceToPolys = (polys: readonly VectorPolygon[]) => {
    let best = Infinity;
    for (const poly of polys) {
      const ring = poly.outer;
      for (const p of ring) best = Math.min(best, summitEdgeDist(p));
      if (summitPolygon)
        for (const s of summitPolygon)
          for (let i = 0; i < ring.length; i++)
            best = Math.min(best, pointSegmentDistance(s, ring[i], ring[(i + 1) % ring.length]));
    }
    return best;
  };
  const waterClear = clearanceToPolys(allVectorWater(doc));
  if (Number.isFinite(waterClear)) footWidth = Math.min(footWidth, waterClear - 4);

  // A fort's hill is sized against its surroundings (docs/plan/ce-meshless-fort-structure-and-relief.md §4.3, F0); a
  // town's castle keeps its own rules: only a detached castle keeps roads off its foot, and one in or on the town wall
  // keeps a gentle 16–32 m foot.
  // Keep non-castle roads (suburban approaches and town streets) strictly outside the castle's hill/cliff foot.
  let roadClear = Infinity;
  if (isFort || mode === "detached")
    for (const road of Object.values(doc.paths)) {
      if (road.role !== "road" || road.id.startsWith(`${CASTLE_FEATURE_ID}:`)) continue;
      const halfWidth = Math.max(road.width.leftMeters, road.width.rightMeters);
      const pts = samplePath(road).map(s => s.point);
      for (const p of pts) roadClear = Math.min(roadClear, summitEdgeDist(p) - halfWidth);
      if (summitPolygon) {
        for (let i = 1; i < pts.length; i++) {
          for (let k = 0; k < summitPolygon.length; k++) {
            const sa = summitPolygon[k],
              sb = summitPolygon[(k + 1) % summitPolygon.length];
            if (segmentsIntersect(pts[i - 1], pts[i], sa, sb)) roadClear = Math.min(roadClear, -halfWidth);
          }
          for (const s of summitPolygon)
            roadClear = Math.min(roadClear, pointSegmentDistance(s, pts[i - 1], pts[i]) - halfWidth);
        }
      } else {
        for (let i = 1; i < pts.length; i++)
          roadClear = Math.min(
            roadClear,
            pointSegmentDistance(center, pts[i - 1], pts[i]) - summitRadiusMeters - halfWidth
          );
      }
    }
  if (Number.isFinite(roadClear)) footWidth = Math.min(footWidth, roadClear - 4);

  if (isFort) {
    const otherFeatures = Object.values(doc.environment?.features ?? {})
      .filter(f => f.id !== CASTLE_FEATURE_ID)
      .map(f => f.boundary);
    const featureClear = clearanceToPolys(otherFeatures);
    if (Number.isFinite(featureClear)) footWidth = Math.min(footWidth, featureClear - 4);
  }

  if (mode === "detached") {
    const wall = doc.paths["auto-wall"];
    const townPolys: VectorPolygon[] = wall
      ? [{ outer: samplePath(wall).map(s => s.point), holes: [] }]
      : doc.site.domain;
    const townClear = clearanceToPolys(townPolys);
    if (Number.isFinite(townClear)) footWidth = Math.min(footWidth, townClear - 4);
  } else if (isFort && mode === "interior") {
    // A fort's hill stands clear of the meeting of its roads.
    const centerClear = summitEdgeDist(doc.site.center);
    const hubMargin = settings.roadWidthMeters / 2 + settings.clearanceMeters + 6;
    if (Number.isFinite(centerClear)) footWidth = Math.min(footWidth, centerClear - hubMargin);
  } else if (isFort) {
    footWidth = Math.min(footWidth, 32);
  } else {
    // A town castle's low hill in or on the town wall stays gentle so the wall junction does not shear.
    footWidth = Math.max(16, Math.min(footWidth, 32));
  }
  if (footWidth <= 8) return;
  const baseRadiusMeters = summitRadiusMeters + footWidth;

  let riseMeters: number;
  const isWallIntegrated = mode === "inner-wall" || mode === "outer-wall" || mode === "straddling";
  if (stronghold) {
    // Broad stronghold lattices already provide macro hills/valleys; add a sharp local crag/cliff crown beneath the
    // curtain so mountain/cliff forts drop steeply right outside the wall and explicit `cliff-crag` is honored.
    const isExplicit = !!explicitSite && explicitSite !== "auto";
    if (variant === "low-hill") {
      riseMeters = Math.min(7 + rng() * 4, footWidth * 0.3);
    } else if (variant === "steep-hill") {
      riseMeters = Math.min((isExplicit ? 13 : 10) + rng() * 6, footWidth * 0.48);
    } else {
      riseMeters = Math.min((isExplicit ? 18 : 14) + rng() * 8, footWidth * 0.65);
    }
  } else if ((isFort ? isWallIntegrated : mode !== "detached") && variant === "low-hill") {
    // A fort's gentle hill is a wall-integrated one only; a town castle's is any not detached (as before forts).
    riseMeters = 5 + rng() * 3;
    if (isFort) riseMeters = Math.min(riseMeters, footWidth * 0.3);
  } else if (variant === "low-hill") {
    riseMeters = Math.min(9 + rng() * 5, footWidth * 0.3);
  } else if (variant === "steep-hill") {
    riseMeters = Math.min(15 + rng() * 6, footWidth * 0.45);
  } else {
    riseMeters = Math.min(18 + rng() * 8, footWidth * 0.55);
  }
  if (riseMeters < 4) return;

  // Aim the approach ridge toward the nearest road point outside the town wall so the ascent route climbs the ridge.
  const hub = doc.site.center;
  const wall = doc.paths["auto-wall"];
  const wallRing = wall && samplePath(wall).map(s => s.point);
  const nearestRoadPoint = Object.values(doc.paths)
    .filter(p => p.role === "road")
    .flatMap(p => samplePath(p).map(s => s.point))
    .filter(q => !wallRing || !pointInPolygon(q, wallRing))
    .sort((a, b) => distance(a, center) - distance(b, center))[0];
  const approachTarget = nearestRoadPoint ?? hub;
  // A fort's gate opens on the precinct side facing that road (`raiseVectorCastle`): its ridge or level ground runs out
  // square from that side, so the gate faces the way up (fort approach consistency §6).
  const gateSide = isFort && !isWallIntegrated ? precinctSideFacing(site.outer, approachTarget) : undefined;
  const approachRadians = gateSide
    ? Math.atan2(gateSide.normal[1], gateSide.normal[0])
    : Math.atan2(approachTarget[1] - center[1], approachTarget[0] - center[0]);
  // The level ground the gate approach's ditch, bridge and barbican stand on (§6): as long as the road's straight leg
  // from the gate, leaving the rest of the foot to fall to the plain.
  const frontMode = gateSide
    ? resolveFortApproachMode({
        explicit: settings.castle.approachMode,
        terrain: variant,
        isFort,
        isMotte,
        hasMoat: !!settings.castle.moat,
        seed: settings.seed
      })
    : undefined;
  // A ramp climbs the landform's own ridge (§6): its gate takes only the ground its gatehouse's barbican stands on,
  // not a level neck out from the hill, which stood out of the slope as a block the winding road never used.
  const front = !frontMode
    ? undefined
    : frontMode === "graded-ramp"
      ? { ...RAMP_FRONT, origin: gateSide!.mid }
      : {
          lengthMeters: Math.min(
            desiredApproachStraightMeters(frontMode) - FRONT_EXIT_ON_SLOPE_METERS,
            footWidth * FRONT_MAX_FOOT_SHARE
          ),
          halfWidthMeters: FORT_APPROACH_SPECS[frontMode].reserveWidthMeters / 2 + 4,
          origin: gateSide!.mid
        };

  const part = {
    kind: "castle-landform" as const,
    variant,
    center,
    summitRadiusMeters,
    baseRadiusMeters,
    riseMeters,
    approachRadians,
    ...(summitPolygon ? { summitPolygon } : {}),
    ...(front && front.lengthMeters > 4 ? { front } : {})
  };

  if (!doc.environment) doc.environment = { features: {}, hidden: [] };
  if (!doc.environment.relief) {
    let seed = 2166136261;
    for (const ch of `${settings.seed}:castle:relief`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
    doc.environment.relief = {
      version: 1,
      source: doc.site.kind === "fmg" ? "fmg" : "settings",
      seed: seed >>> 0,
      parts: [{ kind: "offset", meters: 2 }, part],
      earthworks: []
    };
  } else {
    doc.environment.relief = {
      ...doc.environment.relief,
      parts: [...doc.environment.relief.parts.filter(p => p.kind !== "castle-landform"), part]
    };
  }
}

/** How far an ascent road's centre line keeps from the curtain's outer face: half a road and a margin. Within it the
 * road ran along the curtain's foot, under the wall in 3D and across it in 2D (fort approach consistency §19). */
const ASCENT_CURTAIN_CLEAR_METERS = 4;

/**
 * A cart road up to a castle apart from its town (§4.3, C7): from its gate to the road it is reached from, by the
 * natural relief's grade-costed search (`gradedRoute`), winding up the hill in hairpins where it must. The straight
 * line where no such way exists.
 */
function ascentRoute(
  doc: VectorCityDocument,
  start: Point,
  target: Point,
  /** The castle's precinct: the road leaves its gate square to the side it opens on. */
  precinct: Point[],
  curtainInsetMeters: number,
  outMeters = curtainInsetMeters + 6,
  /** Search a window around the castle and its road (a fort) instead of the whole map (a town's detached castle). */
  localWindow = false,
  /** The approach crosses a ditch dug square before the gate (`planFortApproach`): the road winding on from the
   * straight leg's end must not turn back into its strip, or the ditch has no length left to dig beside the bridge. */
  ditchBefore = false,
  /** How far inside the precinct its curtain stands, where it is not `curtainInsetMeters` (a fort's approach passes the
   * curtain's inset and a margin there, for the straight leg's reach). */
  curtainMeters = curtainInsetMeters
): Point[] {
  const height = vectorGroundNow(doc),
    water = allVectorWater(doc),
    walls = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(pathSurface),
    // Keep the ascent road clear of the castle's own curtain and foundation so it winds around to the gate
    // rather than cutting across the castle or burying under its terrace.
    castleBody = (() => {
      try {
        return offsetRing(
          precinct,
          -Math.max(0.5, curtainMeters - CASTLE_WALL_METERS / 2 - ASCENT_CURTAIN_CLEAR_METERS)
        );
      } catch {
        return precinct;
      }
    })();
  // The road leaves the gate square to the curtain, out across the castle's precinct, before it winds (a gate's road
  // runs straight through its passage).
  const centre: Point = [
      precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
      precinct.reduce((n, p) => n + p[1], 0) / precinct.length
    ],
    side = precinct
      .map((a, i) => ({ a, b: precinct[(i + 1) % precinct.length] }))
      .sort((p, q) => pointSegmentDistance(start, p.a, p.b) - pointSegmentDistance(start, q.a, q.b))[0],
    length = distance(side.a, side.b) || 1;
  let normal: Point = [-(side.b[1] - side.a[1]) / length, (side.b[0] - side.a[0]) / length];
  if (normal[0] * (start[0] - centre[0]) + normal[1] * (start[1] - centre[1]) < 0) normal = [-normal[0], -normal[1]];

  const half = doc.frame.extentMeters / 2;
  const maxExt = Math.max(outMeters, curtainInsetMeters + 6);
  const probeOut: Point = [start[0] + normal[0] * maxExt, start[1] + normal[1] * maxExt];
  const pts = [start, target, probeOut, ...precinct];
  const pad = Math.max(90, Math.min(220, distance(probeOut, target) * 0.9 + 60));
  const bounds: [number, number, number, number] = localWindow
    ? [
        Math.max(-half, Math.min(...pts.map(p => p[0])) - pad),
        Math.max(-half, Math.min(...pts.map(p => p[1])) - pad),
        Math.min(half, Math.max(...pts.map(p => p[0])) + pad),
        Math.min(half, Math.max(...pts.map(p => p[1])) + pad)
      ]
    : [-half, -half, half, half];
  const inBounds = (pts2: readonly Point[]) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const p of pts2) {
      if (p[0] < x0) x0 = p[0];
      if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[1] > y1) y1 = p[1];
    }
    return x1 >= bounds[0] && x0 <= bounds[2] && y1 >= bounds[1] && y0 <= bounds[3];
  };

  const outerLines = Object.values(doc.paths)
      .filter(p => p.role === "river" || p.role === "wall")
      .map(p => samplePath(p).map(s => s.point))
      .filter(inBounds),
    localLines = [...outerLines, [...castleBody, castleBody[0]]].filter(inBounds),
    crosses = segmentCrossingIndex(localLines),
    // The straight leg leaves the gate through the castle's own ground: it crosses the body's edge by design.
    crossesLeg = segmentCrossingIndex(outerLines);
  const localWater = water.filter(w => inBounds(w.outer));
  const localWalls = walls.filter(w => inBounds(w.outer));
  const otherFeatures = Object.values(doc.environment?.features ?? {})
    .filter(f => f.id !== CASTLE_FEATURE_ID && inBounds(f.boundary.outer))
    .map(f => f.boundary);
  const baseBlocked = (p: Point) =>
    containsRegion(localWater, p) ||
    containsRegion(localWalls, p) ||
    containsRegion(otherFeatures, p) ||
    pointInPolygon(p, castleBody);
  // The strip before the gate where the ditch is dug: as deep as the straight leg, as wide as the ditch's longest run
  // (`planFortApproach`'s `targetHalfLen`) and a little more.
  const ditchHalfSpan = Math.min(36, Math.max(16, (Math.sqrt(Math.abs(polygonArea(precinct))) / 2) * 0.85)) + 4,
    inDitchStrip = (p: Point) => {
      const dx = p[0] - start[0],
        dy = p[1] - start[1],
        along = dx * normal[0] + dy * normal[1];
      return along > 0 && along < stripDepth && Math.abs(-dx * normal[1] + dy * normal[0]) < ditchHalfSpan;
    };
  let stripDepth = 0;
  let keepOffDitch = ditchBefore;
  const blocked = (p: Point) => baseBlocked(p) || (keepOffDitch && inDitchStrip(p)),
    // A lattice step (up to two cells) may jump the strip between two open cells: it is sampled every few metres.
    crossesRoute = (a: Point, b: Point) => {
      if (crosses(a, b)) return true;
      if (!keepOffDitch) return false;
      const steps = Math.ceil(distance(a, b) / 3);
      for (let i = 1; i < steps; i++)
        if (inDitchStrip([a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps])) return true;
      return false;
    };
  const minOut = Math.max(4, curtainInsetMeters + 2);
  let out: Point = [start[0] + normal[0] * outMeters, start[1] + normal[1] * outMeters];
  if (outMeters > minOut) {
    for (let d = outMeters; d >= minOut; d = Math.max(minOut, d - 4)) {
      const candidate: Point = [start[0] + normal[0] * d, start[1] + normal[1] * d];
      if (!baseBlocked(candidate) && !crossesLeg(start, candidate)) {
        out = candidate;
        break;
      }
      if (d === minOut) {
        out = candidate;
        break;
      }
    }
  }
  // Bound expansions so unwalkable cliff passes fail fast to steeper/fallback passes while still finding hairpins.
  const routeOpts = { bounds, maxExpansions: localWindow ? 8_000 : 20_000 };
  stripDepth = distance(start, out) - 1;
  // A gentle cart grade first; where none winds around, a steeper stepped ascent (up to 35%) that still avoids the
  // castle. The ditch the approach mode is chosen for outranks the gentler grade by a step: a road keeping off its strip
  // at 22% comes before a cart road across it, and a road crosses the strip (the ditch then dug shorter) only where none
  // at that grade keeps off it.
  const CART = { grade: CART_GRADE, cells: [8, 12] },
    STEPPED = { grade: 0.22, cells: [10] },
    STEEP = { grade: 0.35, cells: [10] },
    passes = ditchBefore
      ? [
          { ...CART, offDitch: true },
          { ...STEPPED, offDitch: true },
          { ...CART, offDitch: false },
          { ...STEPPED, offDitch: false },
          { ...STEEP, offDitch: true },
          { ...STEEP, offDitch: false }
        ]
      : [CART, STEPPED, STEEP].map(p => ({ ...p, offDitch: false }));
  for (const { grade, cells, offDitch } of passes) {
    keepOffDitch = offDitch;
    for (const cell of cells) {
      const route = gradedRoute(out, target, height, blocked, crossesRoute, half, grade, cell, [], routeOpts);
      if (route && route.length >= 2)
        return [start, ...roundCorners(simplifyFreehand(route, grade === CART_GRADE ? cell * 0.6 : 6), cell)];
    }
  }
  return [start, out, target];
}

/** Open ground before a castle's precinct where no house stands (2026-11-27): a medieval castle's ditch-side ground,
 * some 20 m from its curtain with the precinct's own 8 m; a bastioned citadel's esplanade, wider with its size. */
const CASTLE_GLACIS_METERS = 12;
const ESPLANADE = { share: 0.5, min: 30, max: 100 };

/** How wide the open ground before a castle's precinct is: a bastioned citadel's esplanade grows with its size. */
export function castleGlacisWidth(side: number, bastioned: boolean): number {
  return bastioned ? Math.min(ESPLANADE.max, Math.max(ESPLANADE.min, side * ESPLANADE.share)) : CASTLE_GLACIS_METERS;
}

/**
 * The open ground about the castle's precinct (castle overhaul, 2026-11-27), for the urban stage to keep its blocks,
 * lots and houses off: the streets laid before it still cross it.
 */
export function vectorCastleGlacis(doc: VectorCityDocument): VectorPolygon[] {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    settings = doc.generation?.settings;
  if (!feature || !settings?.castle) return [];
  const site = feature.boundary.outer,
    side = Math.sqrt(Math.abs(regionArea({ outer: site, holes: [] }))),
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
    apart = (!!curtain && !pathIsClosed(curtain)) || settings.castle.placement === "detached",
    width = castleGlacisWidth(side, vectorCastleProfile(doc, settings, apart).profile.style === "bastion-citadel");
  const outerPolys: VectorPolygon[] = [];
  try {
    outerPolys.push({ outer: offsetRing(site, width), holes: [] });
  } catch {
    // ignore invalid offset
  }
  // For any castle with its own hill/cliff landform (detached castles, forts, etc.), keep all urban blocks, lanes,
  // camp buildings and suburbs outside the entire foot of the landform so they never climb onto the castle's slopes.
  const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  if (landform?.kind === "castle-landform") {
    outerPolys.push(castleLandformFootprint(landform, 4));
  }
  const approachPlan = vectorFortApproachPlan(doc);
  if (approachPlan) {
    outerPolys.push(approachPlan.reserve);
    if (approachPlan.ditch) outerPolys.push(approachPlan.ditch.footprint);
  }
  if (!outerPolys.length) return [];
  try {
    const combined = outerPolys.length > 1 ? regionBoolean([outerPolys[0]], outerPolys.slice(1), "union") : outerPolys;
    return regionBoolean(combined, [{ outer: site, holes: [] }], "difference");
  } catch {
    return [];
  }
}

/** Minimum curtain side length for an open town-side curtain so a gate and barbican clear the town-wall junctions. */
const MIN_OPEN_GATE_SIDE_METERS = 24;

/**
 * Start a fort's level ground before its gate at the gate's curtain, not the precinct's edge (§6, H5): the precinct's
 * margin before the gate would otherwise fall away from the summit under the gate's barbican. Its far end stays where
 * it was laid. Before the road is laid, so it is routed on that ground.
 */
function settleCastleFront(part: VectorReliefCastleLandformPart, curtainInsetMeters: number) {
  const side = part.front?.origin;
  if (!part.front || !side) return;
  part.front = {
    ...part.front,
    lengthMeters: part.front.lengthMeters + curtainInsetMeters,
    origin: [
      side[0] - Math.cos(part.approachRadians) * curtainInsetMeters,
      side[1] - Math.sin(part.approachRadians) * curtainInsetMeters
    ]
  };
}

/** A ramp's gate's level ground beyond the precinct's edge (`graded-ramp`, §6): the curtain's inset and this hold the
 * style's barbican before the gate. */
const RAMP_FRONT = { lengthMeters: 10, halfWidthMeters: 8 };
/** The share of a landform's foot its level ground before the gate may take; the rest falls to the plain. */
const FRONT_MAX_FOOT_SHARE = 0.6;
/** How much of the road's straight leg from the gate already runs down the slope beyond the level ground: the last
 * metres of the exit straight beyond a barbican (B8) need no level ground, and the descent gains that length. */
const FRONT_EXIT_ON_SLOPE_METERS = 4;

/**
 * The side of a closed precinct `facingSide` opens a gate on towards `towards`, with its outward normal: a fort's
 * landform runs its level ground out square from it (fort approach consistency §6).
 */
function precinctSideFacing(precinct: Point[], towards: Point): { mid: Point; normal: Point } {
  const mid = facingSide(precinct, towards),
    centre: Point = [
      precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
      precinct.reduce((n, p) => n + p[1], 0) / precinct.length
    ],
    i = precinct.findIndex(
      (a, k) =>
        distance(mid, [
          (a[0] + precinct[(k + 1) % precinct.length][0]) / 2,
          (a[1] + precinct[(k + 1) % precinct.length][1]) / 2
        ]) < 1e-9
    ),
    a = precinct[i],
    b = precinct[(i + 1) % precinct.length],
    length = distance(a, b) || 1;
  let normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  if (normal[0] * (mid[0] - centre[0]) + normal[1] * (mid[1] - centre[1]) < 0) normal = [-normal[0], -normal[1]];
  return { mid, normal };
}

/** The precinct side whose outward normal is nearest `radians`: where a fort's landform faces its gate (§6). */
/** The way up a stronghold's rock (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §8): the course of its ramps. */
interface StrongholdWayUp {
  /** The ramps' course from where the first leaves the summit to where the road leaves them. */
  course: Point[];
  /** Where the road leaves the ramps: where they have sunk into the slope about them, at the map's edge, or at their
   * foot. */
  leave: Point;
  /** Bearing of the first ramp, the one the gate faces. */
  bearing: number;
  /** How far along `course` the tail to the foot may first be left: past its head and its first stretch. */
  tailLeaveFrom: number;
  /** True when the rock has no pre-carved `access` ramps and the ascent routes directly over the natural slope (R1). */
  natural?: boolean;
}

/** Room the ascent's road keeps from the edge of the map the town is cut to. */
const STRONGHOLD_MAP_MARGIN_METERS = 20;
/** How far to either side of a ramp's axis its flanks are read. */
const RAMP_FLANK_METERS = 30;
/** A ramp whose flanks lie no lower than this under it has sunk into the slope: a road may wind on from there. */
const RAMP_SUNK_METERS = 4;
/** Step at which a lattice step of the ascent's cart road reads the ground between its ends. */
const STEP_PROBE_METERS = 4;
/** The steepest a stretch of that cart road may climb between its lattice points: a flight of steps. */
const STEP_PROBE_GRADE = 0.6;
/** Step the ramps' course is read at. */
const RAMP_STEP_METERS = 8;

function strongholdWayUp(
  rock: VectorReliefRockMassPart,
  height: (p: Point) => number,
  /** Half the side of the map the town is cut to: the ascent's road stays on it, or the cut takes the castle away. */
  mapHalf: number
): StrongholdWayUp | undefined {
  // The ramps in order, each from its own first point: the gaps between them are the terraces they cross. Only the
  // last, the tail to the foot, may sink into the slope: the others run between the summit's and terraces' cliffs.
  const access = rock.access ?? [],
    full = access.flatMap(a => a.line).filter((p, i, a) => i === 0 || distance(p, a[i - 1]) > 0.5),
    tailHead = access.at(-1)?.line[0];
  if (full.length < 2 || !tailHead) {
    if (rock.accessBearing === undefined) return undefined;
    const summit = polygonCentroid(rock.brow),
      bearing = rock.accessBearing,
      exit = browExitPoint(rock.brow, summit, bearing),
      clampCoord = (v: number) => Math.max(-mapHalf, Math.min(mapHalf, v)),
      terraces = (rock.terraces ?? [])
        .map(t => polygonCentroid(t.brow))
        .filter(p => Math.abs(p[0]) <= mapHalf && Math.abs(p[1]) <= mapHalf)
        .sort((a, b) => distance(a, summit) - distance(b, summit)),
      last = terraces[terraces.length - 1] ?? exit,
      foot: Point = [clampCoord(last[0] + Math.cos(bearing) * 140), clampCoord(last[1] + Math.sin(bearing) * 140)],
      course = [exit, ...terraces, foot].filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 0.5);
    return {
      course: course.length >= 2 ? course : [exit, foot],
      leave: course[course.length - 1] ?? foot,
      bearing,
      tailLeaveFrom: 0,
      natural: true
    };
  }
  let onTail = false,
    courseLength = 0,
    tailLeaveFrom = Infinity;
  // The way up leaves the summit where its first ramp starts: its own first leg may be a switchback's, turned aside.
  const summit = polygonCentroid(rock.brow),
    bearing = Math.atan2(full[0][1] - summit[1], full[0][0] - summit[0]),
    course: Point[] = [full[0]];
  let walked = 0;
  for (let i = 1; i < full.length; i++) {
    if (!onTail && distance(full[i - 1], tailHead) < 0.5) {
      onTail = true;
      tailLeaveFrom = courseLength + 40;
    }
    const a = full[i - 1],
      b = full[i],
      length = distance(a, b),
      ux = (b[0] - a[0]) / length,
      uy = (b[1] - a[1]) / length;
    for (let t = RAMP_STEP_METERS; t < length + RAMP_STEP_METERS; t += RAMP_STEP_METERS) {
      const d = Math.min(t, length),
        p: Point = [a[0] + ux * d, a[1] + uy * d];
      if (Math.abs(p[0]) > mapHalf || Math.abs(p[1]) > mapHalf)
        return { course, leave: course[course.length - 1], bearing, tailLeaveFrom };
      if (onTail) walked += Math.min(RAMP_STEP_METERS, d - (t - RAMP_STEP_METERS));
      const top = height(p),
        flank = Math.min(
          height([p[0] - uy * RAMP_FLANK_METERS, p[1] + ux * RAMP_FLANK_METERS]),
          height([p[0] + uy * RAMP_FLANK_METERS, p[1] - ux * RAMP_FLANK_METERS])
        );
      if (walked > 40 && flank >= top - RAMP_SUNK_METERS) {
        course.push(p);
        return { course, leave: p, bearing, tailLeaveFrom };
      }
      if (d >= length) break;
    }
    course.push(b);
    courseLength += length;
  }
  return { course, leave: course[course.length - 1], bearing, tailLeaveFrom };
}

/** How far out from the brow, and to either side of the way up, its ground is read. */
const ACCESS_PROBE_ALONG_METERS = 40;
const ACCESS_PROBE_SIDE_METERS = 30;

/**
 * The ground the way up leaves the summit's brow on (§9), read beside the first ramp a little below the brow: a
 * ridge where both sides fall far below the ramp, a tail where the ground beside it stands near its level, a neck
 * between.
 */
function strongholdAccessKind(rock: VectorReliefRockMassPart, height: (p: Point) => number): StrongholdAccessKind {
  const line = rock.access?.[0]?.line;
  let a: Point, ux: number, uy: number, along: number;
  if (line && line.length >= 2) {
    const [p0, p1] = line,
      length = distance(p0, p1) || 1;
    a = p0;
    ux = (p1[0] - p0[0]) / length;
    uy = (p1[1] - p0[1]) / length;
    along = Math.min(ACCESS_PROBE_ALONG_METERS, length);
  } else if (rock.accessBearing !== undefined) {
    const summit = polygonCentroid(rock.brow);
    a = browExitPoint(rock.brow, summit, rock.accessBearing);
    ux = Math.cos(rock.accessBearing);
    uy = Math.sin(rock.accessBearing);
    along = ACCESS_PROBE_ALONG_METERS;
  } else {
    return "neck";
  }
  const p: Point = [a[0] + ux * along, a[1] + uy * along],
    top = height(p),
    drops = [1, -1].map(
      side => top - height([p[0] - uy * ACCESS_PROBE_SIDE_METERS * side, p[1] + ux * ACCESS_PROBE_SIDE_METERS * side])
    );
  if (Math.min(...drops) > ACCESS_PROBE_SIDE_METERS * 0.6) return "ridge";
  if (Math.max(...drops) < ACCESS_PROBE_SIDE_METERS * 0.2) return "tail";
  return "neck";
}

/** Points along the ramps' course every `step` metres from `from` on, with how far along it each lies. */
/**
 * The ground a castle that blocked the town's streets leaves for the next pass (`CastleBlockedError`): its precinct,
 * or for a stepped castle its tiers below the summit alone (stepped castle §3.2), so the next pass may still stand
 * the castle on its rock's summit, flat.
 */
export function castleSiteToAvoid(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  site: VectorPolygon
): VectorPolygon {
  const tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []);
  if (tiers.length < 2) return site;
  try {
    const summit = roundedOffsetRing(tiers[0].outline, castleCurtainInset(doc, settings, false, tiers[0].outline) + 2),
      below = regionBoolean(
        [site],
        [{ outer: summit.length >= 3 ? summit : tiers[0].outline, holes: [] }],
        "difference"
      );
    return below.reduce((a, b) => (regionArea(b) > regionArea(a) ? b : a), below[0] ?? site);
  } catch {
    return site;
  }
}

/** The point of the main spine's lowest gate tier farthest from the summit: where its gate opens, down the way up. */
function lowestTierEnd(tiers: CastleTier[]): Point | undefined {
  if (tiers.length < 2) return undefined;
  const summit = polygonCentroid(tiers[0].outline),
    gateWards = tiers.filter(t => t.role === "gate-ward"),
    pool = gateWards.length ? gateWards : tiers.slice(1),
    lowest = pool.reduce((a, b) => (b.levelMeters < a.levelMeters ? b : a));
  return lowest.outline.reduce((a, b) => (distance(b, summit) > distance(a, summit) ? b : a));
}

/** The way up from where it leaves `precinct` (a stepped castle's tiers stand on its head), or as it is. */
function wayUpBeyond(way: StrongholdWayUp, precinct: Point[]): StrongholdWayUp {
  let walked = 0;
  for (let i = 1; i < way.course.length; i++) {
    const a = way.course[i - 1],
      b = way.course[i],
      length = distance(a, b);
    for (let t = 0; t <= length; t += 2) {
      const p: Point = [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length];
      if (pointInPolygon(p, precinct) || ringDistance(p, precinct) < WAY_BEYOND_PRECINCT_METERS) continue;
      const course = [p, ...way.course.slice(i)].filter((q, k, all) => k === 0 || distance(q, all[k - 1]) > 0.5);
      if (course.length < 2) return way;
      return { ...way, course, tailLeaveFrom: Math.max(0, way.tailLeaveFrom - walked - t) };
    }
    walked += length;
  }
  return way;
}

/** How far past a stepped castle's precinct its way up is taken up again. */
const WAY_BEYOND_PRECINCT_METERS = 6;

const ringDistance = (p: Point, ring: readonly Point[]) =>
  Math.min(...ring.map((a, i) => pointSegmentDistance(p, a, ring[(i + 1) % ring.length])));

function courseSamples(course: Point[], from: number, step: number): { point: Point; at: number; index: number }[] {
  const out: { point: Point; at: number; index: number }[] = [];
  let walked = 0;
  for (let i = 1; i < course.length; i++) {
    const a = course[i - 1],
      b = course[i],
      length = distance(a, b);
    for (let t = Math.max(0, from - walked); t <= length; t += step)
      out.push({
        point: [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length],
        at: walked + t,
        index: i
      });
    walked += length;
  }
  const last = course[course.length - 1];
  if (!out.length || distance(out[out.length - 1].point, last) > 0.5)
    out.push({ point: last, at: walked, index: course.length - 1 });
  return out;
}

/** Whether a polyline crosses itself (its neighbouring segments meet at their shared point alone). */
function selfCrossing(line: Point[]): boolean {
  for (let i = 1; i < line.length; i++)
    for (let j = i + 2; j < line.length; j++)
      if (segmentsIntersect(line[i - 1], line[i], line[j - 1], line[j])) return true;
  return false;
}

/** Radius the ascent's road turns on: small, so it keeps to a ramp's top round a switchback. */
const ASCENT_TURN_METERS = 6;
/** How far past the curtain a gate's road runs straight before it may turn along the slope. */
const ASCENT_GATE_CLEAR_METERS = 4;
/** The steepest fall a gate's straight leg may take down a natural slope before it is cut to the curtain's clearance. */
const ASCENT_STRAIGHT_MAX_FALL = 0.25;
/** Half the width of a castle's approach road (`buildVectorFeature`). */
const APPROACH_HALF_WIDTH_METERS = 2;

/**
 * Whether a road along `line` would fold its band over itself (`width-fold`, `self-intersection`): a turn sharper than
 * its segments are long, or two stretches that touch.
 */
function approachFolds(line: Point[]): boolean {
  if (selfCrossing(line)) return true;
  try {
    pathSurface({
      id: "approach:probe",
      revision: 0,
      role: "road",
      origin: "manual",
      editPolicy: "editable",
      source: curveSource(line, "polyline", false),
      width: { leftMeters: APPROACH_HALF_WIDTH_METERS, rightMeters: APPROACH_HALF_WIDTH_METERS, stations: [] }
    });
    return false;
  } catch {
    return true;
  }
}

/**
 * The ascent up a stronghold's rock (§8.1–8.2, §8.4): out of the gate across the rock's top to the ramps it was built
 * with, down them (the lower ward's and, in documents saved before redesign N2, the gate plateau's and the switchbacks
 * to the foot), leaving the tail where a cart road (`gradedRoute`, which picks the place) reaches the town's road best;
 * steeper where none winds there, straight where none at all.
 */
function strongholdAscentRoute(
  doc: VectorCityDocument,
  start: Point,
  target: Point,
  precinct: Point[],
  way: StrongholdWayUp,
  brow: Point[],
  straightMeters: number,
  /** Ground already read on this document, by quarter-metre key (`probe`). */
  probed = new Map<number, number>()
): Point[] {
  // The road leaves the gate square to the curtain (a gate's road runs straight through its passage), then crosses the
  // rock's top to the head of the ramps.
  const centre = polygonCentroid(precinct),
    side = precinct
      .map((a, i) => ({ a, b: precinct[(i + 1) % precinct.length] }))
      .sort((p, q) => pointSegmentDistance(start, p.a, p.b) - pointSegmentDistance(start, q.a, q.b))[0],
    sideLength = distance(side.a, side.b) || 1;
  let normal: Point = [-(side.b[1] - side.a[1]) / sideLength, (side.b[0] - side.a[0]) / sideLength];
  if (normal[0] * (start[0] - centre[0]) + normal[1] * (start[1] - centre[1]) < 0) normal = [-normal[0], -normal[1]];
  const height = vectorGroundNow(doc),
    head = way.natural ? target : way.course[0],
    along = (m: number): Point => [start[0] + normal[0] * m, start[1] + normal[1] * m],
    full = Math.min(straightMeters, Math.max(4, distance(start, head) - 4)),
    // Down a natural slope (no gate plateau below the gate, redesign N2) a straight leg as long as the gate's works ask
    // would run down the fall line and leave the road a drop: past the curtain the road turns along the slope instead,
    // where the search winds it.
    clear = (pointInPolygon(start, precinct) ? ringDistance(start, precinct) : 0) + ASCENT_GATE_CLEAR_METERS,
    leg =
      way.natural && full > clear && (height(start) - height(along(full))) / full > ASCENT_STRAIGHT_MAX_FALL
        ? clear
        : full,
    out = along(leg),
    downTo = (at: { point: Point; index: number }) =>
      way.natural
        ? [out]
        : [out, ...way.course.slice(0, at.index), at.point].filter(
            (p, i, all) => i === 0 || distance(p, all[i - 1]) > 0.5
          ),
    // One rounding over the whole way, the turn where the road leaves the ramps included.
    compose = (ramp: Point[], cart: Point[]) => [
      start,
      ...roundCorners([...ramp, ...(cart.length > 1 ? cart.slice(1) : [])], ASCENT_TURN_METERS)
    ];
  const samples = way.natural
      ? [{ point: out, at: 0, index: 0 }]
      : courseSamples(way.course, way.tailLeaveFrom, RAMP_STEP_METERS),
    nearest = samples.reduce((a, b) => (distance(b.point, target) < distance(a.point, target) ? b : a));
  if (distance(nearest.point, target) < 4) return compose([...downTo(nearest).slice(0, -1), target], []);

  const half = doc.frame.extentMeters / 2,
    // The road winds on the map the town is cut to (`cropVectorCityToMap`).
    mapHalf = Math.min(
      half,
      (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - STRONGHOLD_MAP_MARGIN_METERS / 2
    ),
    pts = [...samples.map(q => q.point), target],
    // Room to wind in: a road leaving the ramps high above the town needs it to lose its height at a mule's grade.
    pad = way.natural
      ? Math.min(450, Math.max(120, Math.abs(height(out) - height(target)) / 0.18 / 3))
      : Math.min(400, Math.max(90, (Math.max(...samples.map(q => height(q.point))) - height(target)) / 0.18 / 4)),
    bounds: [number, number, number, number] = [
      Math.max(-mapHalf, Math.min(...pts.map(p => p[0])) - pad),
      Math.max(-mapHalf, Math.min(...pts.map(p => p[1])) - pad),
      Math.min(mapHalf, Math.max(...pts.map(p => p[0])) + pad),
      Math.min(mapHalf, Math.max(...pts.map(p => p[1])) + pad)
    ],
    water = allVectorWater(doc),
    walls = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(pathSurface),
    lines = [
      ...Object.values(doc.paths)
        .filter(p => p.role === "river" || p.role === "wall")
        .map(p => samplePath(p).map(q => q.point)),
      // Keep the ascent off other roads (except right at `target` where it joins) so it never crosses a road and doubles back.
      ...Object.values(doc.paths)
        .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
        .flatMap(p => {
          const pts = samplePath(p).map(q => q.point),
            segs: Point[][] = [];
          for (let i = 1; i < pts.length; i++)
            if (distance(pts[i - 1], target) > 14 && distance(pts[i], target) > 14) segs.push([pts[i - 1], pts[i]]);
          return segs;
        })
    ],
    // Above where the tail may be left the road keeps off the ramps it came down; it crosses none of them, nor the gate's
    // leg, nor the precinct.
    above = downTo(samples[0]),
    nearAbove = (p: Point) =>
      !way.natural && above.some((a, i) => i > 0 && pointSegmentDistance(p, above[i - 1], a) < 8),
    crossesLine = segmentCrossingIndex([
      ...lines,
      [...precinct, precinct[0]],
      [start, ...above],
      ...(way.natural ? [] : [way.course])
    ]),
    // The probes of a step are read again by the step back, by the next grade's search on the same lattice and by the
    // next road tried from the gate: each point's ground is read once (to a quarter metre).
    probe = (p: Point) => {
      const key = (Math.round(p[0] * 4) + 2 ** 20) * 2 ** 21 + Math.round(p[1] * 4) + 2 ** 20;
      let h = probed.get(key);
      if (h === undefined) {
        h = height(p);
        probed.set(key, h);
      }
      return h;
    },
    // A lattice step reads the ground at its ends alone: one over a ramp's flank, a terrace's edge or the scree under
    // a cliff is read between them too, and not taken where any stretch of it is steeper than a flight of steps.
    tooSteep = (a: Point, b: Point) => {
      const steps = Math.ceil(distance(a, b) / STEP_PROBE_METERS);
      let last = probe(a);
      for (let k = 1; k <= steps; k++) {
        const h = probe([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
        if (Math.abs(h - last) > (distance(a, b) / steps) * STEP_PROBE_GRADE) return true;
        last = h;
      }
      return false;
    },
    crosses = (a: Point, b: Point) => crossesLine(a, b) || tooSteep(a, b),
    blocked = (p: Point) =>
      containsRegion(water, p) ||
      containsRegion(walls, p) ||
      pointInPolygon(p, precinct) ||
      ((!way.natural || distance(p, out) > 16) && pointInPolygon(p, brow)) ||
      Math.abs(p[0]) > mapHalf ||
      Math.abs(p[1]) > mapHalf ||
      nearAbove(p),
    // Leaving the tail further down costs the ramp's own length.
    starts = samples.slice(1).map(q => ({ point: q.point, cost: q.at - samples[0].at }));
  // A cart road, else a mule track, else a walk, else steep stone stairs (§8.1, stepped castle §8.3 step 3).
  for (const grade of [CART_GRADE, 0.18, 0.35, 0.55])
    for (const cell of grade < 0.3 ? [12, 8] : [8]) {
      const route = gradedRoute(samples[0].point, target, probe, blocked, crosses, half, grade, cell, starts, {
        bounds,
        maxExpansions: 40_000
      });
      if (!route || route.length < 2) continue;
      const from = samples.find(q => distance(q.point, route[0]) < 0.01) ?? samples[0];
      // Straightening the lattice's steps may cut a corner over a cliff the lattice went round: less, then not at all.
      for (const tolerance of [grade === CART_GRADE ? cell * 0.6 : 6, 2, 0]) {
        const cart = tolerance > 0 ? simplifyFreehand(route, tolerance) : route;
        if (cart.some((p, i) => i > 0 && tooSteep(cart[i - 1], p))) continue;
        const line = compose(downTo(from), cart);
        if (!approachFolds(line)) return line;
      }
    }
  // Fallback (stepped castle §8.3): pick a non-self-intersecting line from the ramp to the target rather than folding
  // back and forcing the castle off its rock.
  for (const cand of [...samples].sort((a, b) => distance(a.point, target) - distance(b.point, target))) {
    const line = compose([...downTo(cand).slice(0, -1), cand.point], [cand.point, target]);
    if (!approachFolds(line)) return line;
  }
  return compose([out], [out, target]);
}

function precinctSideToward(precinct: Point[], radians: number): Point {
  const centre: Point = [
    precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
    precinct.reduce((n, p) => n + p[1], 0) / precinct.length
  ];
  // Outward by the ring's winding, not by the centre: a side set back in a bay of the ring still faces out of it.
  const outward = polygonArea(precinct) < 0 ? 1 : -1;
  let best: { mid: Point; score: number } | undefined;
  for (let i = 0; i < precinct.length; i++) {
    const a = precinct[i],
      b = precinct[(i + 1) % precinct.length],
      length = distance(a, b);
    if (length < 1e-6) continue;
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      normal: Point = [((b[1] - a[1]) / length) * outward, (-(b[0] - a[0]) / length) * outward],
      out = distance(mid, centre) || 1;
    // Square to the bearing, and on its side of the precinct.
    const score =
      normal[0] * Math.cos(radians) +
      normal[1] * Math.sin(radians) +
      0.5 * (((mid[0] - centre[0]) * Math.cos(radians) + (mid[1] - centre[1]) * Math.sin(radians)) / out) +
      length * 1e-6;
    if (!best || score > best.score) best = { mid, score };
  }
  return best?.mid ?? centre;
}

/** The middle of the side of `precinct` (or an open curtain line) that faces `towards`: a gate there opens square to its side. */
function facingSide(precinct: Point[], towards: Point, open = false): Point {
  const centre: Point = [
      precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
      precinct.reduce((n, p) => n + p[1], 0) / precinct.length
    ],
    count = open ? Math.max(0, precinct.length - 1) : precinct.length,
    sides = Array.from({ length: count }, (_, i) => {
      const a = precinct[i],
        b = precinct[(i + 1) % precinct.length];
      return {
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point,
        length: distance(a, b)
      };
    }),
    pool =
      open && sides.some(s => s.length >= MIN_OPEN_GATE_SIDE_METERS)
        ? sides.filter(s => s.length >= MIN_OPEN_GATE_SIDE_METERS)
        : sides;
  return pool.sort(
    (p, q) =>
      (q.mid[0] - centre[0]) * (towards[0] - centre[0]) +
      (q.mid[1] - centre[1]) * (towards[1] - centre[1]) -
      ((p.mid[0] - centre[0]) * (towards[0] - centre[0]) + (p.mid[1] - centre[1]) * (towards[1] - centre[1]))
  )[0].mid;
}

/** Above this fall across its court, a castle site is penalised: its bailey or ward would stand on a slope. */
const CASTLE_SITE_FALL = 0.15;
/**
 * A castle site on relief (§6.4): its prominence over the ground about it (positive for a hill top or a spur's end),
 * for a stone castle, or its lowness for a motte; less for a court on steep ground.
 */
function siteScore(
  ring: Point[],
  side: number,
  height: (p: Point) => number,
  motte: boolean,
  /** The town centre's ground: on an even slope, where no site stands out, a stone castle takes the upper end. */
  town: number
): number {
  const center: Point = [
      ring.reduce((n, p) => n + p[0], 0) / ring.length,
      ring.reduce((n, p) => n + p[1], 0) / ring.length
    ],
    xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    inside: number[] = [height(center)];
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4; j++) {
      const p: Point = [minX + ((maxX - minX) * i) / 4, minY + ((maxY - minY) * j) / 4];
      if (pointInPolygon(p, ring)) inside.push(height(p));
    }
  const around = Array.from({ length: 16 }, (_, k) => {
      const angle = (k * Math.PI) / 8,
        reach = side * 0.7 + 40;
      return height([center[0] + Math.cos(angle) * reach, center[1] + Math.sin(angle) * reach]);
    }),
    mean = (values: number[]) => values.reduce((n, v) => n + v, 0) / values.length,
    prominence = mean(inside) - mean(around),
    fall = (Math.max(...inside) - Math.min(...inside)) / (side * 0.9),
    steep = Math.max(0, fall - CASTLE_SITE_FALL) * 100;
  return (motte ? -prominence : prominence + (mean(inside) - town) * 0.5) - steep;
}

/** A tower's height over its foot: a bastion is a low earthen gun platform with its parapet (4 to 6 m, §5.2), a gun
 * tower is cut down to the curtain (§5.3). Others stand 14 m. */
const TOWER_HEIGHT: Partial<Record<string, number>> = { wood_watchtower: 10, star_bastion: 6, gun_tower: 9 };
/** The style builders' curtain thickness (`castleLayoutBuilder`'s base wall). */
const CASTLE_WALL_METERS = 4.2;
const BUILDING_HEIGHT: Record<string, number> = {
  main_keep: 24,
  small_keep: 16,
  great_hall: 12,
  palace_wing: 11,
  chapel: 14,
  barracks: 8,
  service: 7,
  watari_yagura: 9,
  tamon_yagura: 9
};

/** A castle's curtain, gate and way as natural ground gave them (`findNaturalFortSite`). */
export interface NaturalCastleCourse {
  ring: Point[];
  gate: Point;
  /** From the gate to the road it joins. */
  way: Point[];
}

/** Whether the castle stands on the ground as it lies (`castle.footing`). */
const standsOnGround = (settings: Pick<VectorGenerationSettings, "castle"> | undefined) =>
  settings?.castle?.footing === "ground";

/**
 * The precinct round a curtain laid on natural ground: as far outside it as its style or moat wants (the reverse of
 * `castleCurtainInset`).
 */
export function precinctAroundCurtain(
  doc: VectorCityDocument,
  settings: Pick<VectorGenerationSettings, "castle" | "settlement">,
  ring: Point[]
): { precinct: Point[] | undefined; meters: number } {
  const bastioned = vectorCastleProfile(doc, settings, false).profile.style === "bastion-citadel",
    side = Math.sqrt(Math.abs(polygonArea(ring))),
    works = bastioned
      ? Math.max(
          CASTLE_CURTAIN_INSET_METERS,
          (side * BASTIONED_CURTAIN_INSET_SHARE) / (1 - 2 * BASTIONED_CURTAIN_INSET_SHARE)
        )
      : CASTLE_CURTAIN_INSET_METERS,
    meters = settings.castle?.moat ? Math.max(works, CASTLE_MOAT_METERS + 6) : works,
    outer = roundedOffsetRing(ring, meters);
  return { precinct: outer.length >= 3 && simpleContour(outer, true) ? outer : undefined, meters };
}

/** The ground a castle's parts are footed on: as it lies, with the castle's court levelled and none of its other works. */
function footingGround(doc: VectorCityDocument): (p: Point) => number {
  const relief = doc.environment?.relief;
  if (!relief) return () => 0;
  return vectorTerrain({
    ...doc,
    environment: {
      ...doc.environment!,
      relief: {
        ...relief,
        earthworks: relief.earthworks.filter(w => w.ownerId !== CASTLE_FEATURE_ID || w.id === CASTLE_COURT_ID)
      }
    }
  }).heightAt;
}

/** The levelled court inside the gate of a castle on natural ground. */
function castleCourt(doc: VectorCityDocument) {
  const court = doc.environment?.relief?.earthworks.find(w => w.id === CASTLE_COURT_ID);
  return court?.kind === "platform" ? court : undefined;
}

/**
 * Raise the castle on its reserved precinct once the streets exist (P4e): the curtain, gate, approach and moat
 * by the castle feature, and the works inside by the mesh editor's style builder on that curtain ring
 * (`buildFortressPlanOnRing`, style by period and culture as `resolveCastleStyle`). Its paths stay generated.
 */
export function raiseVectorCastle(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  /** Receives `castle-bastion-inner` when a bastioned citadel gives way inside the town (§5.1). */
  diagnostics: { code: string; entityId: string; severity: "warning" | "error"; reason?: string }[] = [],
  /** Optional callback receiving the resolved approach when `castle-approach-fallback` overrides the initial mode. */
  onResolvedApproach?: (mode: ResolvedFortApproachMode | "none") => void,
  /** The curtain, gate and way where natural ground gave them (`castle.footing: "ground"`). */
  natural?: NaturalCastleCourse
): VectorCityDocument {
  const site = doc.regions[CASTLE_SITE_ID];
  if (!site || !settings.castle) return doc;
  const boundary: VectorPolygon = { outer: site.outer, holes: site.holes },
    center: Point = [
      site.outer.reduce((n, p) => n + p[0], 0) / site.outer.length,
      site.outer.reduce((n, p) => n + p[1], 0) / site.outer.length
    ],
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({ p, d: Math.min(...samplePath(p).map(s => distance(s.point, center))) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
  // A castle on the town wall (§4.2): the wall runs round its curtain on the field side, so its own curtain is the
  // town side alone, and its moat runs along that side, stopping short of the town wall at both ends.
  // A stepped castle's curtain runs round its tiers' floors (stepped castle §6.3), not its precinct's inset.
  const steppedCurtain = natural
      ? natural.ring
      : settings.settlement === "fort"
        ? steppedCastleCurtain(castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []))
        : undefined,
    fullCurtain = steppedCurtain ?? offsetRing(site.outer, -castleCurtainInset(doc, settings, true, site.outer)),
    // A stepped castle's gate opens from its lowest tier, at its far end down the way up (stepped castle §3.2).
    steppedGate = natural
      ? natural.gate
      : steppedCurtain
        ? lowestTierEnd(castleTiersFromEarthworks(doc.environment!.relief!.earthworks))
        : undefined,
    townWall = doc.paths["auto-wall"],
    townSide =
      townWall &&
      townSideCurtain(
        fullCurtain,
        samplePath(townWall).map(s => s.point)
      ),
    moat =
      townSide && settings.castle.moat
        ? townSideMoat(
            site.outer,
            fullCurtain,
            townSide,
            samplePath(townWall).map(q => q.point)
          )
        : undefined,
    integrated = townSide ? { curtain: townSide, sharedWallId: townWall.id, ...(moat ? { moat } : {}) } : undefined;
  // A castle apart on a height (C7), or a fort on a hill/crag, is reached by a winding ascent road.
  const detached = settings.castle.placement === "detached";
  const landformPart = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  const hasCastleLandform = landformPart?.kind === "castle-landform";
  const useAscent = detached || (settings.settlement === "fort" && (hasCastleLandform || hasFortStrongholdRelief(doc)));
  // The bearing a fort's landform faces its gate on (§6), where it was raised for the gate approach.
  const landformFront =
    settings.settlement === "fort" && landformPart?.kind === "castle-landform" && landformPart.front
      ? landformPart.approachRadians
      : undefined;
  const baseInset = castleCurtainInset(doc, settings, !!integrated || detached, site.outer);
  if (landformFront !== undefined && !integrated)
    settleCastleFront(landformPart as VectorReliefCastleLandformPart, baseInset);
  const plannedTerrain = laidCastleSiteTerrain(doc, settings);
  delete doc.regions[CASTLE_SITE_ID];
  const plannedStyle = vectorCastleProfile(doc, settings, !!integrated || detached).profile.style;
  const hasWetMoat = !!settings.castle.moat;
  const initialApproachMode = !integrated
    ? settings.castle.resolvedApproach === "none"
      ? undefined
      : (settings.castle.resolvedApproach ??
        resolveFortApproachMode({
          explicit: settings.castle.approachMode,
          terrain: plannedTerrain,
          isFort: settings.settlement === "fort",
          isMotte: plannedStyle === "motte-bailey",
          hasMoat: hasWetMoat,
          seed: settings.seed,
          ...(settings.settlement === "fort" && strongholdRock(doc)
            ? { strongholdAccess: strongholdAccessKind(strongholdRock(doc)!, vectorGroundNow(doc)) }
            : {})
        }))
    : undefined;
  const straightExitRoute = (start: Point, target: Point, outDist: number): Point[] => {
    const centre: Point = [
      site.outer.reduce((n, q) => n + q[0], 0) / site.outer.length,
      site.outer.reduce((n, q) => n + q[1], 0) / site.outer.length
    ];
    const side = site.outer
      .map((a, i) => ({ a, b: site.outer[(i + 1) % site.outer.length] }))
      .sort((a, b) => pointSegmentDistance(start, a.a, a.b) - pointSegmentDistance(start, b.a, b.b))[0];
    const slen = distance(side.a, side.b) || 1;
    let normal: Point = [-(side.b[1] - side.a[1]) / slen, (side.b[0] - side.a[0]) / slen];
    if (normal[0] * (start[0] - centre[0]) + normal[1] * (start[1] - centre[1]) < 0) normal = [-normal[0], -normal[1]];
    const total = distance(start, target);
    const leg = Math.min(outDist, Math.max(baseInset + 4, total * 0.72));
    if (total <= leg + 2) return [start, target];
    return [start, [start[0] + normal[0] * leg, start[1] + normal[1] * leg], target];
  };
  const townRing = townWall && samplePath(townWall).map(s => s.point),
    // A stronghold's ascent leaves its rock at the ramp's foot: the road it joins is the one nearest there.
    rock = !integrated && settings.settlement === "fort" ? strongholdRock(doc) : undefined,
    mapHalf = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - STRONGHOLD_MAP_MARGIN_METERS,
    fullWayUp = rock ? strongholdWayUp(rock, vectorGroundNow(doc), mapHalf) : undefined,
    // A stepped castle stands on its way up's head (stepped castle §3.3): the road climbs to its lowest gate alone.
    wayUp =
      fullWayUp && castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []).length
        ? wayUpBeyond(fullWayUp, site.outer)
        : fullWayUp,
    reachedFrom = wayUp?.leave ?? center,
    // Distance from a road point to the ramp course (preferring roads met earlier along the way up rather than crossing
    // a nearby road to reach a distant one).
    courseProximity = (q: Point) => {
      if (!wayUp || wayUp.course.length < 2) return distance(q, reachedFrom);
      let best = Infinity;
      for (let i = 1; i < wayUp.course.length; i++)
        best = Math.min(best, pointSegmentDistance(q, wayUp.course[i - 1], wayUp.course[i]));
      return Math.min(best, distance(q, reachedFrom));
    },
    outsideNear = (road: VectorPath): Point | undefined =>
      natural
        ? natural.way.at(-1)
        : samplePath(road)
            .map(s => s.point)
            .filter(q => !townRing || !pointInPolygon(q, townRing))
            .filter(q => !wayUp || (Math.abs(q[0]) <= mapHalf && Math.abs(q[1]) <= mapHalf))
            .sort((a, b) => courseProximity(a) - courseProximity(b))[0],
    tries = useAscent
      ? Object.values(doc.paths)
          .filter(p => p.role === "road")
          .map(p => ({ p, near: outsideNear(p) }))
          .filter(t => t.near)
          .sort((a, b) => courseProximity(a.near!) - courseProximity(b.near!))
          .slice(0, 4)
      : roads.map(({ p }) => ({ p, near: undefined as Point | undefined }));

  // The ascent from a gate to a road is the same for every approach mode and every road tried from that gate: each mode
  // builds on a clone of the same document. Found once (the search over a tall rock takes a second or more).
  const ascents = new Map<string, Point[]>(),
    groundProbes = new WeakMap<VectorCityDocument, Map<number, number>>();
  const buildForMode = (
    baseDoc: VectorCityDocument,
    modeSettings: VectorGenerationSettings,
    modeForRun: ResolvedFortApproachMode | undefined,
    allowFallbackGate = false
  ): VectorCityDocument | undefined => {
    const origins = new Map(Object.values(baseDoc.paths).map(p => [p.id, p.origin]));
    const desiredStraight = desiredApproachStraightMeters(modeForRun);
    const civic = Object.values(baseDoc.environment?.features ?? {})
        .filter(f => f.id.startsWith("feature:civic-"))
        .map(f => f.boundary),
      crossesCivic = (candidate: VectorCityDocument) => {
        const approach = candidate.paths[`${CASTLE_FEATURE_ID}:approach`];
        return !!approach && civic.length > 0 && regionsOverlap([pathSurface(approach)], civic, 0.5);
      };
    const needCustomApproach = !!natural || (!allowFallbackGate && (useAscent || desiredStraight > baseInset + 6));
    const candidateTries = allowFallbackGate
      ? Object.values(baseDoc.paths)
          .filter(p => p.role === "road")
          .map(p => ({ p, near: outsideNear(p) }))
          .filter(t => t.near)
          .sort((a, b) => distance(a.near!, reachedFrom) - distance(b.near!, reachedFrom))
      : tries;
    let built: VectorCityDocument | undefined;
    let fallback: VectorCityDocument | undefined;
    for (const { p, near, midGate, straightAscent } of allowFallbackGate
      ? [
          ...candidateTries.map(t => ({ ...t, midGate: true, straightAscent: true })),
          ...candidateTries.map(t => ({ ...t, midGate: false, straightAscent: true }))
        ]
      : [
          ...candidateTries.map(t => ({ ...t, midGate: true, straightAscent: false })),
          ...(needCustomApproach ? candidateTries.map(t => ({ ...t, midGate: true, straightAscent: true })) : []),
          ...(useAscent ? [] : candidateTries.map(t => ({ ...t, midGate: false, straightAscent: false })))
        ]) {
      if (built) break;
      try {
        built = buildVectorFeature(
          baseDoc,
          {
            kind: "castle",
            boundary,
            roadId: p.id,
            density: 0,
            heightMeters: BUILDING_HEIGHT.main_keep,
            activity: "closed",
            culture: modeSettings.wallMaterial === "wood" ? "timber" : "stone",
            moatWidthMeters:
              modeSettings.castle!.moat && (!integrated || integrated.moat) && !detached ? CASTLE_MOAT_METERS : 0,
            ...(near ? { accessNear: near } : {}),
            ...(midGate
              ? {
                  gateNear: steppedGate
                    ? steppedGate
                    : wayUp
                      ? precinctSideToward(site.outer, wayUp.bearing)
                      : landformFront && !integrated
                        ? precinctSideToward(site.outer, landformFront)
                        : facingSide(
                            integrated ? integrated.curtain : site.outer,
                            near ?? evaluateAnchor(p, nearestRoadAnchor(p, center)),
                            !!integrated
                          )
                }
              : {}),
            ...(needCustomApproach && !straightAscent
              ? {
                  approachVia: (start: Point, target: Point) => {
                    if (natural) return [start, ...natural.way.slice(1, -1), target];
                    const fullInset = castleCurtainInset(baseDoc, modeSettings, true, site.outer);
                    if (useAscent && wayUp) {
                      const straight = Math.max(fullInset + 6, desiredStraight),
                        key = [...start, ...target, straight].map(v => v.toFixed(3)).join(",");
                      let ascent = ascents.get(key);
                      if (!ascent) {
                        const probed = groundProbes.get(baseDoc) ?? new Map<number, number>();
                        groundProbes.set(baseDoc, probed);
                        ascent = strongholdAscentRoute(
                          baseDoc,
                          start,
                          target,
                          site.outer,
                          wayUp,
                          rock!.brow,
                          straight,
                          probed
                        );
                        ascents.set(key, ascent);
                      }
                      return ascent.map(p => [p[0], p[1]] as Point);
                    }
                    if (useAscent) {
                      const outDist = Math.max(
                        fullInset + 6,
                        Math.min(
                          desiredStraight || fullInset + 6,
                          Math.max(fullInset + 6, distance(start, target) * 0.72)
                        )
                      );
                      return ascentRoute(
                        baseDoc,
                        start,
                        target,
                        site.outer,
                        fullInset + 6,
                        outDist,
                        modeSettings.settlement === "fort",
                        !!modeForRun && FORT_APPROACH_SPECS[modeForRun].ditchWidthMeters > 0,
                        fullInset
                      );
                    }
                    return straightExitRoute(start, target, desiredStraight);
                  }
                }
              : {}),
            curtainInsetMeters: baseInset,
            ...(steppedCurtain && !integrated ? { curtainRing: steppedCurtain } : {}),
            ...(integrated ? { integrated } : {})
          },
          CASTLE_FEATURE_ID
        );
        if (built && crossesCivic(built)) {
          fallback ??= built;
          built = undefined;
        }
      } catch {
        // the next road
      }
    }
    built ??= fallback;
    if (!built) return undefined;
    for (const path of Object.values(built.paths))
      if (path.id.startsWith(`${CASTLE_FEATURE_ID}:`)) path.origin = "automatic";
      else if (origins.has(path.id)) path.origin = origins.get(path.id)!;
    return built;
  };

  // An approach mode asked for that the site terrain cannot carry gave way to another, or to none (fort approach
  // consistency §5.3): said, with the terrain, the mode asked for and the one laid (`none` for the style's gate alone).
  const askedApproach = settings.castle.approachMode ?? "auto";
  if (!integrated && askedApproach !== "auto" && askedApproach !== initialApproachMode)
    diagnostics.push({
      code: "castle-approach-incompatible",
      entityId: `${CASTLE_FEATURE_ID}:approach`,
      severity: "warning",
      reason: `${plannedTerrain}/${askedApproach}/${initialApproachMode ?? "none"}`
    });

  let finalBuilt: VectorCityDocument | undefined;
  let finalMode = initialApproachMode;
  let finalSettings = settings;

  const tryFallbackLoop =
    !integrated &&
    settings.settlement === "fort" &&
    hasFortStrongholdRelief(doc) &&
    initialApproachMode !== undefined &&
    (!settings.castle.resolvedApproach || !!natural);

  if (tryFallbackLoop && initialApproachMode) {
    const chain = approachFallbackChain(initialApproachMode, plannedTerrain, hasWetMoat);
    let firstFailedRules: string[] = [];
    for (let idx = 0; idx < chain.length; idx++) {
      const candidateMode = chain[idx];
      const candidateSettings: VectorGenerationSettings =
        candidateMode === initialApproachMode
          ? settings
          : {
              ...settings,
              castle: { ...settings.castle, resolvedApproach: candidateMode ?? "none" }
            };
      const candidateBase = structuredClone(doc);
      const candidateBuilt = buildForMode(candidateBase, candidateSettings, candidateMode);
      if (!candidateBuilt) {
        if (!firstFailedRules.length) firstFailedRules = ["unbuilt"];
        continue;
      }
      const candidateDiagnostics: { code: string; entityId: string; severity: "warning" | "error"; reason?: string }[] =
        [];
      layVectorCastleWorks(candidateBuilt, candidateSettings, undefined, detached, candidateDiagnostics);

      const approachPlan = candidateMode ? vectorFortApproachPlan(candidateBuilt, candidateSettings) : undefined;
      const curtainPath = candidateBuilt.paths[`${CASTLE_FEATURE_ID}:curtain`];
      const approachPath = candidateBuilt.paths[`${CASTLE_FEATURE_ID}:approach`];
      const gate = Object.values(candidateBuilt.connections.gates).find(g => g.wallPathId === curtainPath?.id);

      let failedRules: string[] = [];
      if (curtainPath && approachPath && gate) {
        const sampledCurtain = samplePath(curtainPath).map(s => s.point);
        const cleanRing = (
          distance(sampledCurtain[0], sampledCurtain.at(-1)!) < 1e-6 ? sampledCurtain.slice(0, -1) : sampledCurtain
        ).filter((p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6);
        const gatePoint = evaluateAnchor(curtainPath, gate.anchor);
        const leg = castleApproachLeg(approachPath, gatePoint);
        const outward: Point = leg ? [leg.towards[0] - gatePoint[0], leg.towards[1] - gatePoint[1]] : [1, 0];
        const gateLevelMeters = castleCurtainBaseLevel(candidateBuilt, candidateSettings, cleanRing, gatePoint);
        const moatPath = candidateBuilt.paths[`${CASTLE_FEATURE_ID}:moat`];
        const moatObstacle = moatPath
          ? {
              line: samplePath(moatPath).map(s => s.point),
              halfWidthMeters: (moatPath.width.leftMeters + moatPath.width.rightMeters) / 2
            }
          : undefined;
        let styleOutworks: FeasibilityBarbicanInput[] | undefined;
        if (!approachPlan?.viaduct && !approachPlan?.outerBarbican) {
          const styled = vectorCastleProfile(candidateBuilt, candidateSettings, detached);
          const styledPlan = buildFortressPlanOnRing(cleanRing, gatePoint, styled.profile);
          const gw = resolveFortGateWorks(styledPlan, cleanRing, gatePoint, {
            ...(leg ? { approachTowards: leg.towards, approachStraightMeters: leg.straightMeters } : {}),
            approachLine: castleApproachLineFromGate(approachPath, gatePoint),
            precinct: boundary.outer
          });
          styleOutworks = gw.outworks
            .filter(w => w.source === "style")
            .map(w => ({
              source: "style" as const,
              outline: w.outline,
              passages: [w.passages[0], w.passages[1] ?? w.passages[0]] as [Point, Point],
              widthMeters: w.widthMeters,
              baseMeters: gateLevelMeters,
              skirtMeters: 0
            }));
        }
        const evalTerrain = vectorTerrain(candidateBuilt);
        failedRules = evaluateFortApproachFeasibility({
          plan: approachPlan,
          styleOutworks,
          moatObstacle,
          gatePoint,
          outward,
          gateLevelMeters,
          groundAt: evalTerrain.heightAt,
          curtain: {
            line: pathIsClosed(curtainPath) ? [...sampledCurtain, sampledCurtain[0]] : sampledCurtain,
            halfWidthMeters: (curtainPath.width.leftMeters + curtainPath.width.rightMeters) / 2
          },
          approachLine: samplePath(approachPath).map(s => s.point),
          approachWidthMeters: approachPath.width.leftMeters + approachPath.width.rightMeters,
          otherRoads: Object.values(candidateBuilt.paths)
            .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
            .map(p => ({
              line: samplePath(p).map(s => s.point),
              widthMeters: p.width.leftMeters + p.width.rightMeters
            }))
        });
      }

      if (failedRules.length === 0 || idx === chain.length - 1) {
        finalBuilt = candidateBuilt;
        finalMode = candidateMode;
        finalSettings = candidateSettings;
        diagnostics.push(...candidateDiagnostics);
        if (candidateMode !== initialApproachMode) {
          const failedTag = (firstFailedRules.length ? firstFailedRules.join(".") : "unfeasible").replace(
            /[^A-Za-z0-9:._/-]/g,
            "_"
          );
          const reason = `${initialApproachMode}/${candidateMode ?? "none"}/${failedTag}`.slice(0, 128);
          onResolvedApproach?.(candidateMode ?? "none");
          diagnostics.push({
            code: "castle-approach-fallback",
            entityId: `${CASTLE_FEATURE_ID}:approach`,
            severity: "warning",
            reason
          });
        }
        break;
      }
      if (!firstFailedRules.length) firstFailedRules = failedRules;
    }
  } else {
    const built = buildForMode(doc, settings, initialApproachMode);
    if (!built) return doc;
    layVectorCastleWorks(built, settings, integrated ? fullCurtain : undefined, detached, diagnostics);
    finalBuilt = built;
  }

  // Stepped castle §8.3: if no normal ascent reaches the gate on a stronghold rock, keep the castle on its rock with
  // a direct non-self-intersecting approach and emit `fort-castle-unreachable` rather than moving the castle off rock.
  if (!finalBuilt && rock) {
    const fallbackSettings: VectorGenerationSettings = {
      ...settings,
      castle: { ...settings.castle, resolvedApproach: "none" }
    };
    const fallbackBuilt = buildForMode(structuredClone(doc), fallbackSettings, undefined, true);
    if (fallbackBuilt) {
      layVectorCastleWorks(fallbackBuilt, fallbackSettings, undefined, detached, diagnostics);
      finalBuilt = fallbackBuilt;
      finalMode = undefined;
      finalSettings = fallbackSettings;
      onResolvedApproach?.("none");
      diagnostics.push({
        code: "fort-castle-unreachable",
        entityId: `${CASTLE_FEATURE_ID}:approach`,
        severity: "warning"
      });
    }
  }

  if (!finalBuilt) return doc;
  // The outposts along the way up (scattered castle §4): once, on the castle the approach's fallbacks settled on.
  layCastleOutposts(finalBuilt, finalSettings);

  // The gate approach the mode calls for (design doc 1 §4.1): a structure that could not be laid is said, not dropped
  // silently. A castle on the town wall takes no approach of its own: a mode asked for there is said too.
  if (finalMode || (integrated && (settings.castle.approachMode ?? "auto") !== "auto")) {
    const approachPlan = vectorFortApproachPlan(finalBuilt, finalSettings),
      entityId = `${CASTLE_FEATURE_ID}:approach`;
    if (!approachPlan) diagnostics.push({ code: "castle-approach-unavailable", entityId, severity: "warning" });
    else
      for (const part of approachPlan.missing)
        diagnostics.push({ code: `castle-approach-${part}-unplaced`, entityId, severity: "warning" });
  }
  return finalBuilt;
}

/**
 * The style's works inside the castle's curtain (P4e, castle overhaul C4): the mesh editor's style builder on the
 * curtain ring, fitted to its court, as the castle's pieces, with the motte and ditches its style digs. `fullCurtain`
 * is the whole ring of a castle on the town wall, whose own curtain is its town side alone. The pieces and the castle's
 * earthworks are laid anew, so a restyle (P9h-1) calls this on the castle as it stands.
 */
function layVectorCastleWorks(
  built: VectorCityDocument,
  settings: VectorGenerationSettings,
  fullCurtain: Point[] | undefined,
  detached: boolean,
  diagnostics: { code: string; entityId: string; severity: "warning" | "error" }[],
  /** The castle feature's plain keep and corner towers, where its pieces are already the style's (a restyle). */
  plain?: VectorFeature["pieces"]
) {
  if (!settings.castle) return;
  const feature = built.environment!.features[CASTLE_FEATURE_ID],
    curtain = built.paths[`${CASTLE_FEATURE_ID}:curtain`],
    gate = Object.values(built.connections.gates).find(g => g.wallPathId === curtain?.id);
  const styled = vectorCastleProfile(built, settings, !!fullCurtain || detached);
  if (curtain && gate && styled.replaced)
    diagnostics.push({ code: "castle-bastion-inner", entityId: CASTLE_FEATURE_ID, severity: "warning" });
  if (!curtain || !gate) return;
  // The style's works stand on the whole curtain, the town wall's stretch of it included, fitted to its court (C4).
  const sampled = fullCurtain ?? samplePath(curtain).map(s => s.point),
    ring = (distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled).filter(
      (p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6
    ),
    gatePoint = evaluateAnchor(curtain, gate.anchor);
  // The castle's earthworks are laid anew: its platform first, which the motte and the ditches then stand on and cut.
  const relief = built.environment?.relief;
  // A stepped castle's tiers are its ground, not its works (stepped castle §5.4): they stay through a restyle, and the
  // castle stands on them rather than on a platform of its own. Its outposts along the way up are works (scattered
  // castle §6): they go with the rest and are laid again from the way up.
  if (relief)
    relief.earthworks = relief.earthworks.filter(w => w.ownerId !== CASTLE_FEATURE_ID || isCastleTierId(w.id));
  const onGround = standsOnGround(settings) && !!relief;
  if (onGround) {
    // Natural ground is levelled for the court alone and cleared at the wall's foot (natural fort terrain §5.2, §5.3).
    invalidateVectorTerrain(built);
    relief.earthworks.push(castleCourtEarthwork(ring, gatePoint, Math.abs(polygonArea(ring)), footingGround(built)));
    invalidateVectorTerrain(built);
    layWallFootScarp(built, {
      ring,
      wallHalfMeters: CASTLE_WALL_METERS / 2,
      approach: approachFromGate(built, gatePoint),
      keep: approachReserves(vectorFortApproachPlan(built, settings)).map(p => p.outer)
    });
  } else if (!relief?.earthworks.some(w => isCastleTierId(w.id))) raiseCastlePlatform(built, settings);
  else rampCastleGateTier(built, gatePoint);
  // A fort on its rock: the ground outside the curtain is cut away below its floors (castle scarp §7.8), before the
  // way up is graded across it and its outposts are laid on it.
  if (settings.settlement === "fort" && strongholdRock(built))
    layCastleScarp(
      built,
      {
        ring,
        wallHalfMeters: CASTLE_WALL_METERS / 2,
        approach: approachFromGate(built, gatePoint),
        keep: castleApproachExclusion(built).map(p => p.outer)
      },
      diagnostics
    );
  gradeCastleApproach(built);
  const { plan, multiWard, fortFacilities } = vectorCastlePlan(
      built,
      settings,
      ring,
      gatePoint,
      !!fullCurtain || detached,
      settings.castle.moat ? undefined : motteSeat(built, ring, gatePoint, !!fullCurtain)
    ),
    // Wholly within: a stepped castle's precinct has bays a piece's corners alone do not tell.
    inside = (polygon: Point[]) =>
      polygon.every(p => containsRegion([feature.boundary], p)) &&
      !regionsExceed([{ outer: polygon, holes: [] }], [feature.boundary], 1e-5);
  const pieces: VectorFeature["pieces"] = [];
  const piece = (role: VectorFeature["pieces"][number]["role"], polygon: Point[], height: number, color: string) => {
    const ring = polygon.filter((p, i) => distance(p, polygon[(i + polygon.length - 1) % polygon.length]) > 1e-3);
    // Only simple footprints within the precinct are kept, as the document requires of every piece.
    if (ring.length >= 3 && ring.length <= 512 && simpleContour(ring, true) && inside(ring))
      pieces.push({
        id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}`,
        role,
        polygon: { outer: ring, holes: [] },
        heightMeters: height,
        color
      });
  };
  for (const c of plan.courtyards) piece("ground", c.polygon, 0.05, "#cfc3a8");
  if (multiWard) {
    piece("ground", multiWard.innerRing, multiWard.innerWardRiseMeters, "#dfd5bc");
    piece("structure", multiWard.innerRamp.polygon, Math.max(1, multiWard.innerWardRiseMeters * 0.5), "#b8ae96");
    if (multiWard.innerRamp.landing)
      piece("structure", multiWard.innerRamp.landing, multiWard.innerWardRiseMeters, "#b8ae96");
    const inner = multiWard.innerRing;
    const gateHalf = 2.25;
    for (let i = 0; i < inner.length; i++) {
      const a = inner[i];
      const b = inner[(i + 1) % inner.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      if (pointSegmentDistance(multiWard.innerGate, a, b) < 0.5) {
        const s = ((multiWard.innerGate[0] - a[0]) * dx + (multiWard.innerGate[1] - a[1]) * dy) / len;
        const ux = dx / len;
        const uy = dy / len;
        for (const [s0, s1] of [
          [0, s - gateHalf],
          [s + gateHalf, len]
        ]) {
          if (s1 - s0 >= 0.5) {
            piece(
              "structure",
              strip([a[0] + ux * s0, a[1] + uy * s0], [a[0] + ux * s1, a[1] + uy * s1], 3.0),
              12 + multiWard.innerWardRiseMeters,
              "#777167"
            );
          }
        }
      } else {
        piece("structure", strip(a, b, 3.0), 12 + multiWard.innerWardRiseMeters, "#777167");
      }
    }
  }
  let keepKept = false;
  if (fortFacilities) {
    // The ways kept through the wards and the training yard: beaten ground no building stands on.
    for (const way of fortFacilities.circulation)
      for (const strip of way.strips)
        piece("ground", strip, way.wardId === "inner" && multiWard ? multiWard.innerWardRiseMeters : 0.06, "#c9b994");
    if (fortFacilities.trainingYard) piece("ground", fortFacilities.trainingYard, 0.06, "#c4b48c");
    const motteSlope = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
    const motteCentre = motteSlope && polygonCentroid(motteSlope);
    for (const f of fortFacilities.facilities) {
      const before = pieces.length;
      const isMotteKeep =
        plan.style === "motte-bailey" &&
        f.fortFacilityId === "fort.keep-tower.small" &&
        !!motteCentre &&
        distance(f.center, motteCentre) < 4;
      const height = Math.max(0, Math.min(100, isMotteKeep ? 12 : f.heightMeters + (onGround ? 0 : f.elevationMeters)));
      piece("structure", f.footprint, height, isMotteKeep ? "#7a5f43" : f.bodyColor);
      if (f.fortFacilityId.startsWith("fort.keep-tower.") && pieces.length > before) keepKept = true;
    }
  } else {
    for (const b of plan.buildings) {
      const before = pieces.length;
      // A motte's keep is a timber tower on the mound, not a stone great tower.
      const height = plan.style === "motte-bailey" && b.kind === "main_keep" ? 12 : (BUILDING_HEIGHT[b.kind] ?? 9);
      piece("structure", b.polygon, height, plan.style === "motte-bailey" ? "#7a5f43" : "#8e887e");
      if (b.kind === "main_keep" && pieces.length > before) keepKept = true;
    }
  }
  const beforeTowers = pieces.length;
  for (const t of plan.towers)
    piece(
      "structure",
      t.polygon ??
        Array.from({ length: 10 }, (_, i) => {
          const a = (i * Math.PI * 2) / 10,
            r = t.radius ?? 3;
          return [t.point[0] + Math.cos(a) * r, t.point[1] + Math.sin(a) * r] as Point;
        }),
      TOWER_HEIGHT[t.kind] ?? 14,
      t.kind === "wood_watchtower" ? "#6f5538" : t.kind === "star_bastion" ? "#8c8670" : "#7f796f"
    );
  const towersKept = pieces.length - beforeTowers;
  // The works before the gate are not pieces: they may stand beyond the precinct, over the ditch, and the 2D view
  // draws them from the same `resolveFortGateWorks` as the 3D kit (`vectorCastleAssembly`'s `gateWorks`).
  // The timber bridge from the bailey up to the motte's summit (natural relief §2.2, P9h-2).
  const bridge = motteBridge(plan);
  if (bridge) piece("structure", strip(bridge.from, bridge.to, MOTTE_BRIDGE_METERS), 1, "#7a5f43");
  // The feature's corner towers stand where the style draws none; its plain keep gives way to the style's.
  const [plainKeep, ...corners] = (plain ?? feature.pieces).filter(p => p.role === "structure");
  if (!towersKept)
    for (const c of corners) pieces.push({ ...c, id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}` });
  // A style with buildings but no keep (a concentric castle's hall and chapel) keeps its court open (C4).
  if (!keepKept && plainKeep && !plan.buildings.length)
    pieces.push({ ...plainKeep, id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}` });
  if (pieces.some(p => p.role === "structure")) feature.pieces = pieces;
  raiseMotte(built, plan.ramparts);
  raiseCastleDitches(built, plan.style, detached, !!settings.castle.moat, settings);
}

/**
 * The castle's plan on its curtain ring (C4): the style builder's works fitted to its court. A classic castle lays the
 * mesh editor's classic buildings instead (P9h-2): a keep and bailey or a range round a court, by the castle's form.
 * `motteAt` seats a motte-and-bailey's motte (`motteSeat`, or where the generation seated it).
 */
function vectorCastlePlan(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  ring: Point[],
  gatePoint: Point,
  apart: boolean,
  motteAt?: (motte: { centre: Point; radius: number }) => Point | undefined
) {
  const styled = vectorCastleProfile(doc, settings, apart),
    styledPlan = buildFortressPlanOnRing(ring, gatePoint, styled.profile),
    // A stepped castle's tiers are its wards (stepped castle §9.2): no inner ward is raised within them.
    tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []),
    onGround = standsOnGround(settings) && !!doc.environment?.relief;
  if (onGround) {
    // A hill is mound enough: a timber castle on natural ground is a ringwork, without a motte raised in it.
    const motte = styledPlan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
    if (motte) {
      styledPlan.ramparts = styledPlan.ramparts.filter(r => !r.kind.startsWith("motte"));
      styledPlan.towers = styledPlan.towers.filter(t => !pointInPolygon(t.point, motte));
      styledPlan.defensiveGates = styledPlan.defensiveGates.filter(d => d.kind !== "timber_ramp");
    }
  }
  let multiWard: FortMultiWardPlan | undefined;
  if (
    settings.settlement === "fort" &&
    !tiers.length &&
    !onGround &&
    supportsFortMultiWard(styled.profile.style, settings.castle?.garrison ?? 0)
  ) {
    const terrain = laidCastleSiteTerrain(doc, settings);
    multiWard = buildFortMultiWardPlan(ring, gatePoint, {
      seed: settings.seed,
      terrain,
      castleStyle: styled.profile.style,
      wallWidthMeters: styledPlan.wallWidthMeters ?? CASTLE_WALL_METERS,
      ...(doc.environment?.relief ? { heightAt: naturalHeightFunction(doc.environment.relief) } : {})
    });
  }
  const plan = fitVectorCastlePlan(styledPlan, ring, gatePoint, {
    wallWidthMeters: styledPlan.wallWidthMeters ?? CASTLE_WALL_METERS,
    artillery: styled.replaced,
    ...(motteAt ? { motteAt } : {}),
    ...(multiWard ? { fortMultiWard: multiWard } : {})
  });
  let fortFacilities: FortFacilityLayoutResult | undefined;
  if (settings.settlement === "fort") {
    const wallWidthMeters = styledPlan.wallWidthMeters ?? CASTLE_WALL_METERS;
    const motteSlope = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
    const motteCentre = motteSlope && polygonCentroid(motteSlope);
    const motteRadius =
      motteSlope && motteCentre ? Math.max(...motteSlope.map(p => distance(p, motteCentre))) * MOTTE_SUMMIT_SHARE : 0;
    const wards = buildFortWardInputs({
      outerRing: ring,
      outerGate: gatePoint,
      wallWidthMeters,
      ...(multiWard ? { multiWard } : {}),
      ...(motteSlope ? { mottePolygon: motteSlope } : {})
    });
    const featureBoundary = doc.environment?.features[CASTLE_FEATURE_ID]?.boundary.outer;
    fortFacilities = layoutFortFacilities({
      wards,
      targetCapacity: settings.castle?.garrison ?? 0,
      seed: settings.seed,
      hasInnerGate: !!multiWard || !!plan.defensiveGates.some(d => d.kind === "simple_gate" && d.innerGate),
      ...(motteCentre
        ? { motteSummitKeep: { center: motteCentre, elevationMeters: 0, radiusMeters: motteRadius } }
        : {}),
      ...(featureBoundary ? { outerBoundary: featureBoundary } : {})
    });
    if (onGround)
      fortFacilities = facilitiesOnGround(
        fortFacilities,
        plan.ramparts.find(r => r.kind === "inner_wall")?.polygon ?? ring,
        plan.defensiveGates.find(d => d.kind === "simple_gate" && d.innerGate)?.innerGate ?? gatePoint,
        castleCourt(doc)?.outline,
        castleCurtainBaseLevel(doc, settings, ring, gatePoint),
        footingGround(doc),
        CASTLE_WALL_METERS / 2 + 0.8
      );
    else if (tiers.length) fortFacilities = facilitiesOnTiers(fortFacilities, tiers, ring, gatePoint);
    plan.buildings = fortFacilities.facilities.map(f => ({
      id: f.id,
      kind: FORT_FACILITY_CATALOG[f.fortFacilityId].legacyKind,
      polygon: f.footprint,
      roofStyle: f.roof === "lean-to" ? "lean_to" : "gable"
    }));
  } else if (styled.profile.style === "classic") {
    const form =
        settings.castle?.form ?? (makeRng(`${settings.seed}:castle:shape`)() < 0.6 ? "keep-bailey" : "courtyard"),
      layout = layoutCastleOnRing(ring, gatePoint, { id: CASTLE_FEATURE_ID, form, parts: [] }, 8);
    if (layout) {
      plan.style = "classic";
      plan.buildings = layout.parts.map(part => ({
        id: `classic-${part.role}`,
        kind: CLASSIC_PART_KIND[part.role],
        polygon: part.footprint,
        roofStyle: part.role === "keep" ? "pyramid" : "gable"
      }));
      plan.courtyards = [{ polygon: layout.court, texture: "earth" }];
    }
  }
  return { plan, styled, multiWard, fortFacilities };
}

/**
 * A stepped castle's buildings (stepped castle §6.1, P3): the facilities the ward layout chose, each set again on its
 * tier's floor within the curtain (`placeCastleComponents`), standing at its tier's level over the gate's. What no tier
 * holds is left out; the ward's ways and training yard, laid for one floor, are not kept.
 */
function facilitiesOnTiers(
  layout: FortFacilityLayoutResult,
  tiers: CastleTier[],
  ring: Point[],
  gatePoint: Point
): FortFacilityLayoutResult {
  const base = castleTierLevelAt(tiers, gatePoint),
    inside = layout.facilities.filter(f => FORT_FACILITY_CATALOG[f.fortFacilityId].category !== "approach"),
    spine = tiers.map(t => polygonCentroid(t.outline)),
    { placed } = placeCastleComponents(
      tiers,
      inside.map(f => ({ id: f.id, kind: f.fortFacilityId, widthMeters: f.widthMeters, depthMeters: f.depthMeters })),
      {
        insetMeters: CASTLE_WALL_METERS / 2 + 0.8,
        gapMeters: 1.0,
        spine: spine.length > 1 ? spine : [spine[0], gatePoint],
        court: ring,
        stepMeters: 2.5,
        // The flights of steps between the tiers, and the passage in from the gate.
        keepClear: [
          ...castleTierWorks(tiers, ring).stairs.map(tierStairFootprint),
          square(gatePoint, GATE_PASSAGE_CLEAR_METERS, 0).outer
        ]
      }
    );
  const facilities = layout.facilities.flatMap(f => {
    if (!inside.includes(f)) return [f];
    const at = placed.find(p => p.id === f.id);
    if (!at) return [];
    const [a, b] = at.footprint,
      centre = polygonCentroid(at.footprint),
      // Its roof rises to the curtain nearest it.
      highSide =
        f.highSide &&
        ring
          .map((p, i) => nearestPointOnSegment(centre, p, ring[(i + 1) % ring.length]))
          .reduce((best, p) => (distance(p, centre) < distance(best, centre) ? p : best));
    return [
      {
        ...f,
        center: centre,
        facingRadians: Math.atan2(b[1] - a[1], b[0] - a[0]),
        footprint: at.footprint,
        elevationMeters: (tiers.find(t => t.n === at.tier)?.levelMeters ?? base) - base,
        ...(highSide ? { highSide } : {})
      }
    ];
  });
  const dropped = inside.filter(f => !placed.some(p => p.id === f.id)),
    unplacedOnTiers = dropped.map(f => f.fortFacilityId),
    // The garrison the dropped buildings would have housed goes to the camp outside (design doc 1 §6.2).
    lost = dropped.reduce((n, f) => n + f.capacity, 0),
    result: FortFacilityLayoutResult = {
      ...layout,
      facilities,
      castleHoused: layout.castleHoused - lost,
      overflowPopulation: layout.overflowPopulation + lost,
      circulation: [],
      ...(unplacedOnTiers.length ? { unplacedOnTiers } : {})
    };
  delete result.trainingYard;
  return result;
}

const nearestPointOnSegment = (p: Point, a: Point, b: Point): Point => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l = dx * dx + dy * dy,
    t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return [a[0] + dx * t, a[1] + dy * t];
};

/** The style builders' building kinds for the classic castle's parts (the mesh editor's keep is 16 m, its wings 7 m). */
const CLASSIC_PART_KIND = {
  keep: "small_keep",
  range: "palace_wing",
  hall: "great_hall",
  service: "service",
  chapel: "chapel"
} as const;

/** The motte's own ditch: its lip this far beyond the mound's foot (`raiseMotte`). */
const MOTTE_DITCH_LIP_METERS = 6;

/**
 * Where a motte-and-bailey's motte is seated (natural relief §2.2, P9h-2): at the bailey's edge, the side away from
 * the gate, its centre on the curtain or as near it as the ground beyond allows, so its own ditch and the bailey's
 * join in a figure of eight. Its ditch stays within the castle's open ground and clear of the roads, rivers, works
 * and houses beyond the precinct; its summit, where the keep stands, within the precinct. Where nothing fits it stays
 * where the court fitting put it.
 */
function motteSeat(doc: VectorCityDocument, ring: Point[], gatePoint: Point, integrated: boolean) {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  if (!feature) return undefined;
  const site = feature.boundary.outer;
  let reach: Point[], own: Point[];
  try {
    reach = offsetRing(site, CASTLE_GLACIS_METERS);
    // The precinct and the wall along its edge (a castle on the town wall) are the castle's own.
    own = offsetRing(site, 3);
  } catch {
    return undefined;
  }
  const approach = `${CASTLE_FEATURE_ID}:approach`,
    blocked = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...Object.values(doc.paths)
        .filter(p => p.id !== approach && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`) && p.role !== "wall")
        .map(pathSurface),
      ...(integrated
        ? []
        : Object.values(doc.paths)
            .filter(p => p.role === "wall" && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`))
            .map(pathSurface))
    ];
  return ({ centre, radius }: { centre: Point; radius: number }): Point | undefined => {
    const away = distance(centre, gatePoint) || 1,
      u: Point = [(centre[0] - gatePoint[0]) / away, (centre[1] - gatePoint[1]) / away],
      exit = rayExit(ring, centre, u);
    if (exit === undefined) return undefined;
    for (let depth = 0; depth < exit; depth += 2) {
      const at: Point = [centre[0] + u[0] * (exit - depth), centre[1] + u[1] * (exit - depth)],
        lip = disc(at, radius + MOTTE_DITCH_LIP_METERS, 24);
      if (!disc(at, radius * 0.6, 12).every(p => containsRegion([feature.boundary], p))) continue;
      if (!lip.every(p => pointInPolygon(p, reach))) continue;
      let beyond: VectorPolygon[];
      try {
        beyond = regionBoolean([{ outer: lip, holes: [] }], [{ outer: own, holes: [] }], "difference");
      } catch {
        continue;
      }
      if (beyond.length && regionsOverlap(beyond, blocked, 1e-5)) continue;
      return at;
    }
    return undefined;
  };
}

/** How far from `from` along `u` the ray leaves the ring; undefined if it does not. */
function rayExit(ring: Point[], from: Point, u: Point): number | undefined {
  let best: number | undefined;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      e: Point = [b[0] - a[0], b[1] - a[1]],
      denom = u[0] * e[1] - u[1] * e[0];
    if (Math.abs(denom) < 1e-9) continue;
    const w: Point = [a[0] - from[0], a[1] - from[1]],
      t = (w[0] * e[1] - w[1] * e[0]) / denom,
      s = (w[0] * u[1] - w[1] * u[0]) / denom;
    if (t > 1e-6 && s >= 0 && s <= 1 && (best === undefined || t < best)) best = t;
  }
  return best;
}

function disc(centre: Point, radius: number, n: number): Point[] {
  return Array.from({ length: n }, (_, i): Point => {
    const a = (i * Math.PI * 2) / n;
    return [centre[0] + Math.cos(a) * radius, centre[1] + Math.sin(a) * radius];
  });
}

/** The longest stretch of the ring, sampled every 2 m, outside the circle; undefined where the ring keeps out of it. */
function ringOutside(ring: Point[], centre: Point, radius: number): Point[] | undefined {
  const dense = densifyLine([...ring, ring[0]], 2).slice(0, -1),
    out = dense.map(p => distance(p, centre) >= radius);
  if (out.every(Boolean) || !out.some(Boolean)) return undefined;
  // Start just after a point inside, so each stretch outside runs unbroken.
  const start = out.findIndex((o, i) => o && !out[(i + out.length - 1) % out.length]);
  let best: Point[] = [],
    run: Point[] = [];
  for (let k = 0; k < dense.length; k++) {
    const i = (start + k) % dense.length;
    if (out[i]) run.push(dense[i]);
    else {
      if (run.length > best.length) best = run;
      run = [];
    }
  }
  if (run.length > best.length) best = run;
  return best.length >= 2 ? best : undefined;
}

function strip(a: Point, b: Point, width: number): Point[] {
  const d = distance(a, b) || 1,
    n: Point = [(-(b[1] - a[1]) / d) * (width / 2), ((b[0] - a[0]) / d) * (width / 2)];
  return [
    [a[0] + n[0], a[1] + n[1]],
    [b[0] + n[0], b[1] + n[1]],
    [b[0] - n[0], b[1] - n[1]],
    [a[0] - n[0], a[1] - n[1]]
  ];
}

/** The mesh editor's castle platform rise on a level site (`DEFAULT_CASTLE_RISE_METERS`); on relief it is none. */
const CASTLE_RISE_METERS = 12;

/**
 * The castle's ground (the mesh editor's castle ground, P9h-2): a level platform over the precinct's highest ground
 * and the rise asked for, its edge a cliff (a stone face) or an earth slope of 1.5 times the rise and at least 10 m. The
 * castle's road climbs to its gate on an earth ramp at the cart grade, or as steep as the road's length needs. The
 * mesh editor levels the castle's highest cell the same way; on a level site it raises it 12 m.
 */
/**
 * A stepped castle's road up to its gate (stepped castle §7): the tier the gate opens from falls along the approach to
 * the ground before it, an earth ramp, as a flat castle's platform does (`raiseCastlePlatform`).
 */
/** Maximum length of the earth ramp easing a stepped castle's gate tier down to the natural ground before its gate. */
const MAX_STEPPED_GATE_RAMP_METERS = 20;

function rampCastleGateTier(doc: VectorCityDocument, gatePoint: Point) {
  const relief = doc.environment?.relief,
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (!relief || !approach) return;
  const tiers = castleTiersFromEarthworks(relief.earthworks),
    level = castleTierLevelAt(tiers, gatePoint),
    gateTier = tiers.find(t => pointInPolygon(gatePoint, t.outline)) ?? tiers.find(t => t.levelMeters === level);
  if (!gateTier) return;
  const line = samplePath(approach).map(q => q.point),
    ground = vectorTerrain(doc).heightAt,
    length = line.slice(1).reduce((n, p, i) => n + distance(line[i], p), 0);
  // Only ease the immediate threshold in front of the gate onto the natural slope: carrying a platform ramp down a
  // long switchback road would raise a vertical wall-like embankment across the mountain.
  const localPts: Point[] = [line[0]];
  for (let i = 1, walked = 0; i < line.length && walked < MAX_STEPPED_GATE_RAMP_METERS; i++) {
    walked += distance(line[i - 1], line[i]);
    localPts.push(line[i]);
  }
  const localClimb = Math.max(0, level - Math.min(...localPts.map(ground), level));
  if (localClimb < 0.3) return;
  const run = Math.max(
    8,
    Math.min(MAX_STEPPED_GATE_RAMP_METERS, localClimb / CART_GRADE, length - CASTLE_CURTAIN_INSET_METERS)
  );
  const ramp: Point[] = [line[0]];
  for (let i = 1, walked = 0; i < line.length && walked < run + RAMP_LINE_SPARE_METERS; i++) {
    walked += distance(line[i - 1], line[i]);
    ramp.push(line[i]);
  }
  const coarse = simplifyFreehand(ramp, 1);
  relief.earthworks = relief.earthworks.map(w =>
    w.kind === "platform" && w.id === gateTier.id
      ? { ...w, ramp: coarse.length >= 2 ? coarse : ramp, rampRunMeters: run }
      : w
  );
  invalidateVectorTerrain(doc);
}

/** Maximum number of centreline vertices stored on a `road-grade` earthwork. */
const APPROACH_GRADE_MAX_POINTS = 256;
/** Target spacing (m) between vertices of a `road-grade` earthwork along the confirmed approach road. */
const APPROACH_GRADE_STEP_METERS = 8;
/** Full roadbed width (m) and lateral slope blend width (m) of the post-route approach earthwork (redesign §4.3). */
const APPROACH_GRADE_WIDTH_METERS = 5.5;
const APPROACH_GRADE_BANK_METERS = 6;
/**
 * The road below a castle's gate comes down from its floor at this grade, steeper only where the road below falls so
 * much faster that its bank would pass `APPROACH_GATE_MAX_FILL_METERS`.
 */
const APPROACH_GATE_DESCENT_GRADE = 0.3;
/** How far below the gate the roadbed's line is read finely: where its bank stands. */
const APPROACH_GATE_DESCENT_FINE_METERS = 60;
const APPROACH_GATE_DESCENT_STEP_METERS = 2;
/** The most that road is raised over the slope: a tier's retaining wall's height (`TIER_MAX_FILL_METERS`). */
const APPROACH_GATE_MAX_FILL_METERS = 10;

/**
 * Apply minimal cut/fill roadbed grading along the confirmed `feature:castle:approach` polyline alone (redesign §4.3).
 * Never runs on unconfirmed candidate routes, so unused cuts cannot remain on the mountainside.
 */
function gradeCastleApproach(
  doc: VectorCityDocument,
  /** Outposts' floors the road crosses (scattered castle §5.2): its roadbed is held at their level over them. */
  pins: readonly { outline: Point[]; levelMeters: number }[] = []
): void {
  const relief = doc.environment?.relief,
    feature = doc.environment?.features[CASTLE_FEATURE_ID],
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (!relief || !feature || !approach || !strongholdRock(doc)) return;
  const raw = samplePath(approach);
  if (raw.length < 2) return;
  // Start just outside the castle precinct so the roadbed never disturbs the levelled castle court.
  let startIdx = 0;
  while (startIdx < raw.length - 1 && containsRegion([feature.boundary], raw[startIdx].point)) startIdx++;
  const outside = raw.slice(startIdx);
  if (outside.length < 2) return;
  const totalLen = outside[outside.length - 1].distance - outside[0].distance;
  if (totalLen < 4) return;
  const step = Math.max(APPROACH_GRADE_STEP_METERS, totalLen / (APPROACH_GRADE_MAX_POINTS - 1));
  let course: { point: Point; at: number }[] = [{ point: outside[0].point, at: outside[0].distance }];
  let lastDist = outside[0].distance;
  for (let i = 1; i < outside.length - 1; i++) {
    // Finer over the gate's descent, where the roadbed stands on a bank: a chord cut across a bend there would leave
    // the road's edge off its bank.
    const gateDescent = outside[i].distance - raw[0].distance <= APPROACH_GATE_DESCENT_FINE_METERS;
    if (outside[i].distance - lastDist >= (gateDescent ? APPROACH_GATE_DESCENT_STEP_METERS : step)) {
      course.push({ point: outside[i].point, at: outside[i].distance });
      lastDist = outside[i].distance;
    }
  }
  const end = outside[outside.length - 1];
  if (distance(course[course.length - 1].point, end.point) > 0.5) course.push({ point: end.point, at: end.distance });
  if (course.length < 2) return;
  // Over an outpost's floor and a little beyond it the roadbed is read every metre (scattered castle §5.2), so the road
  // stands level on the floor from one end of it to the other rather than across a chord of it.
  // Held within a metre beyond the floor too: the chord from the floor's last point to the next stays on its level.
  const pinOf = (p: Point) =>
    pins.find(f => pointInPolygon(p, f.outline) || ringDistance(p, f.outline) <= PIN_HOLD_BEYOND_METERS);
  if (pins.length) {
    const pointAt = (at: number): Point => {
        let i = 1;
        while (i < outside.length - 1 && outside[i].distance < at) i++;
        const a = outside[i - 1],
          b = outside[i],
          t = b.distance > a.distance ? Math.max(0, Math.min(1, (at - a.distance) / (b.distance - a.distance))) : 0;
        return [a.point[0] + (b.point[0] - a.point[0]) * t, a.point[1] + (b.point[1] - a.point[1]) * t];
      },
      ranges: [number, number][] = [];
    for (let at = course[0].at, lo = NaN, hi = NaN; at <= end.distance + 1e-6; at += 1) {
      const on = !!pinOf(pointAt(at));
      if (on) {
        if (Number.isNaN(lo)) lo = at;
        hi = at;
      }
      if ((!on || at + 1 > end.distance) && !Number.isNaN(lo)) {
        ranges.push([lo - PIN_MARGIN_METERS, hi + PIN_MARGIN_METERS]);
        lo = hi = NaN;
      }
    }
    const within = (at: number) => ranges.some(([a, b]) => at >= a && at <= b);
    course = [
      ...course.filter((c, i) => i === 0 || i === course.length - 1 || !within(c.at)),
      ...ranges.flatMap(([a, b]) => {
        const out: { point: Point; at: number }[] = [];
        for (let at = Math.max(a, course[0].at + 0.5); at <= Math.min(b, end.distance - 0.5); at += 1)
          out.push({ point: pointAt(at), at });
        return out;
      })
    ].sort((a, b) => a.at - b.at);
  }
  const pts = course.map(c => c.point);

  const ground = vectorTerrain(doc).heightAt,
    rawHeights = pts.map(p => ground(p)),
    // Below the gate the road comes down from the gate's floor no steeper than a walk: where the slope falls away
    // faster (a gate ward on its retaining wall, no gate plateau below it, redesign N2) the roadbed is raised on a bank.
    gateLevel = ground(raw[0].point),
    stations = course.map(c => c.at - raw[0].distance),
    // Steeper where the road itself falls faster: the one grade that keeps the bank under its most everywhere.
    descentGrade = Math.max(
      APPROACH_GATE_DESCENT_GRADE,
      ...stations.map((s, i) =>
        s > 0 ? (gateLevel - rawHeights[i] - APPROACH_GATE_MAX_FILL_METERS) / s : APPROACH_GATE_DESCENT_GRADE
      )
    ),
    floor = stations.map((s, i) =>
      Math.min(rawHeights[i] + APPROACH_GATE_MAX_FILL_METERS, gateLevel - descentGrade * s)
    );
  const held = pts.map(p => pinOf(p)?.levelMeters);
  let heights = rawHeights.map((h, i) => held[i] ?? Math.max(h, floor[i]));
  // Gently smooth local terrain bumps along the roadbed while pinning the ends and clamping deviation from the
  // natural surface to ±1.2 m (over the gate's descent, up to it) so smoothing never carves a deep trench across a
  // ridge or slope.
  for (let pass = 0; pass < 2; pass++) {
    const next = heights.slice();
    for (let i = 1; i < heights.length - 1; i++) {
      const smoothed = 0.25 * heights[i - 1] + 0.5 * heights[i] + 0.25 * heights[i + 1];
      next[i] = held[i] ?? Math.max(rawHeights[i] - 1.2, floor[i], Math.min(rawHeights[i] + 1.2, smoothed));
    }
    heights = next;
  }
  const fill = Math.max(0, ...heights.map((h, i) => h - rawHeights[i])),
    r2 = (v: number) => Math.round(v * 100) / 100;
  relief.earthworks.push({
    kind: "road-grade",
    id: `${CASTLE_FEATURE_ID}:approach-grade`,
    ownerId: CASTLE_FEATURE_ID,
    line: pts,
    elevationsMeters: heights.map(r2),
    widthMeters: APPROACH_GRADE_WIDTH_METERS,
    bankWidthMeters: APPROACH_GRADE_BANK_METERS,
    ...(fill > 1.5 ? { maxFillMeters: Math.ceil(fill * 10) / 10 } : {})
  });
  invalidateVectorTerrain(doc);
}

/**
 * The outpost search's input for the castle as it stands (scattered castle §3, §4): its way up from the gate, the
 * ground as it now is (the roadbed graded), the water, what an outpost keeps off and how far the gate's own works reach
 * down the road. Nothing for a castle without a way up or a gate.
 */
export function castleOutpostSearchInput(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings | undefined = doc.generation?.settings
): CastleOutpostSearchInput | undefined {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
    gate = curtain ? Object.values(doc.connections.gates).find(g => g.wallPathId === curtain.id) : undefined;
  if (!feature || !approach || !curtain || !gate) return undefined;
  const route = castleApproachLineFromGate(approach, evaluateAnchor(curtain, gate.anchor));
  if (!route || route.length < 2) return undefined;
  const terrain = vectorTerrain(doc),
    plan = vectorFortApproachPlan(doc, settings),
    works = [
      feature.boundary.outer,
      ...(plan ? [plan.reserve.outer, ...(plan.ditch ? [plan.ditch.footprint.outer] : [])] : [])
    ];
  // The gate's own works reach down the way up as far as its last point within them, near the gate.
  let worksEndMeters = 0,
    walked = 0;
  for (let i = 1; i < route.length && walked <= OUTPOST_WORKS_SEARCH_METERS; i++) {
    walked += distance(route[i - 1], route[i]);
    if (works.some(o => pointInPolygon(route[i], o))) worksEndMeters = walked;
  }
  return {
    route,
    ground: terrain.heightAt,
    blocked: p => terrain.waterAt(p) !== null,
    // What stands when the castle is raised: other features and placements. What is laid after it (the forest, the
    // camp, monasteries) keeps off the outposts (`castleOutpostReserve`), so a castle laid anew gets the same ones.
    obstacles: [
      ...works,
      ...Object.values(doc.environment?.features ?? {})
        .filter(f => f.id !== CASTLE_FEATURE_ID)
        .map(f => f.boundary.outer),
      ...Object.values(doc.placements).map(p => p.site.outer)
    ],
    roads: Object.values(doc.paths)
      .filter(p => p.role === "road" && p.id !== approach.id)
      .map(p => samplePath(p).map(q => q.point)),
    worksEndMeters
  };
}

/** How far down the way up the gate's works are looked for (scattered castle §3.2). */
const OUTPOST_WORKS_SEARCH_METERS = 200;

/**
 * The scattered castle's outposts laid along its way up (scattered castle §3–§5): a fort's stepped castle on its rock,
 * upland or mountain, whose way up comes down the rock's own slope. They are planned on the graded roadbed, their floors
 * raised, and the roadbed graded again to stand level over them. A castle that takes none is left as it was.
 */
function layCastleOutposts(doc: VectorCityDocument, settings: VectorGenerationSettings): void {
  const relief = doc.environment?.relief,
    rock = strongholdRock(doc),
    reliefClass = doc.context.fortStronghold?.reliefClass;
  if (
    !relief ||
    !rock ||
    rock.access?.length ||
    !reliefClass ||
    !CASTLE_OUTPOST_LIMITS[reliefClass].passes ||
    !relief.earthworks.some(w => isCastleTierId(w.id))
  )
    return;
  const input = castleOutpostSearchInput(doc, settings);
  if (!input) return;
  let outposts = planCastleOutposts(input, reliefClass);
  // Laid, the roadbed graded to their floors, and those the finished ground does not keep level (near a coast, which
  // shapes the ground after the earthworks) taken away and the rest laid again.
  for (let pass = 0; pass < OUTPOST_LAY_PASSES && outposts.length; pass++) {
    relief.earthworks = withCastleOutpostEarthworks(
      relief.earthworks.filter(w => w.id !== `${CASTLE_FEATURE_ID}:approach-grade`),
      outposts
    );
    invalidateVectorTerrain(doc);
    gradeCastleApproach(
      doc,
      outposts.filter(o => o.kind !== "tower")
    );
    const ground = vectorTerrain(doc).heightAt,
      kept = outposts.filter(o => castleOutpostFloorHolds(o, input.route, ground));
    if (kept.length === outposts.length) return;
    outposts = renumberCastleOutposts(kept);
  }
  // None kept, or none settled: the roadbed as it was before them.
  relief.earthworks = withCastleOutpostEarthworks(
    relief.earthworks.filter(w => w.id !== `${CASTLE_FEATURE_ID}:approach-grade`),
    []
  );
  invalidateVectorTerrain(doc);
  gradeCastleApproach(doc);
}

/** Outposts laid and checked against the finished ground at most this many times (scattered castle §5.2). */
const OUTPOST_LAY_PASSES = 3;

/** Beyond an outpost's floor the roadbed is read as finely as over it, this far (scattered castle §5.2). */
const PIN_MARGIN_METERS = 2;
/** Beyond an outpost's floor the roadbed is still held at its level this far: a point of the fine reading's step. */
const PIN_HOLD_BEYOND_METERS = 1;

/** The ground kept open inside a stepped castle's gate, a square this wide. */
const GATE_PASSAGE_CLEAR_METERS = 10;

/** How far past its run a ramp's line is kept. */
const RAMP_LINE_SPARE_METERS = 10;

function raiseCastlePlatform(doc: VectorCityDocument, settings: VectorGenerationSettings) {
  const ground = settings.castle?.ground,
    feature = doc.environment?.features[CASTLE_FEATURE_ID];
  if (!ground || !feature) return;
  const onRelief = !!doc.environment?.relief?.parts.length,
    rise = settings.castle!.groundRiseMeters ?? (onRelief ? 0 : CASTLE_RISE_METERS);
  if (!(rise > 0) && !onRelief) return;
  const site = feature.boundary.outer,
    top = vectorTerrain(doc).groundRange(site).high;
  let outline: Point[];
  try {
    // A cliff stands just inside the precinct, so its stone face is the precinct's edge.
    outline = offsetRing(site, ground === "cliff" ? -0.5 : 0.5);
  } catch {
    outline = site;
  }
  const run = Math.max(10, rise * 1.5),
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    ramp = approach ? samplePath(approach).map(q => q.point) : undefined,
    climb = top + rise - Math.min(...(ramp ?? []).map(vectorTerrain(doc).heightAt), top + rise),
    length = ramp ? ramp.slice(1).reduce((n, p, i) => n + distance(ramp[i], p), 0) : 0;
  doc.environment!.relief ??= { version: 1, source: "settings", seed: 0, parts: [], earthworks: [] };
  doc.environment!.relief.earthworks.push({
    kind: "platform",
    id: `${CASTLE_FEATURE_ID}:platform`,
    ownerId: CASTLE_FEATURE_ID,
    outline,
    levelMeters: top + rise,
    edge: ground,
    runMeters: run,
    ...(ramp && ramp.length >= 2
      ? { ramp, rampRunMeters: Math.max(run, Math.min(climb / CART_GRADE, length - CASTLE_CURTAIN_INSET_METERS)) }
      : {})
  });
}

/**
 * How far the castle's curtain stands inside its precinct, as it was laid: the inset depends on the style that laid
 * it (a bastioned citadel's is deeper), so it is read from the curtain rather than from the current style.
 */
function recordedCurtainInset(site: Point[], curtain: VectorPath): number {
  const gaps = samplePath(curtain)
    .map(q => Math.min(...site.map((a, i) => pointSegmentDistance(q.point, a, site[(i + 1) % site.length]))))
    .sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? CASTLE_CURTAIN_INSET_METERS;
}

/**
 * Restyle the generated castle in place (P9h-1), as the mesh editor's castle style applies at once to its procedural
 * castles: the precinct, curtain, gate, approach and moat stay as they stand, and the works inside, the motte and the
 * castle's ditches are laid again in `style` (`auto` by period and culture). The generation's settings keep the style,
 * so the 3D view and a later generation follow it. A castle whose curtain was edited by hand is not the generation's
 * own and keeps its works; then nothing is returned.
 */
export function restyleVectorCastle(doc: VectorCityDocument, style: string): VectorCityDocument | undefined {
  const settings = doc.generation?.settings,
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  if (!settings?.castle || !doc.environment?.features[CASTLE_FEATURE_ID] || curtain?.origin !== "automatic")
    return undefined;
  const next = structuredClone(doc),
    castle = { ...settings.castle };
  if (style === "auto") delete castle.style;
  else castle.style = style;
  const restyled = { ...settings, castle };
  next.generation!.settings = restyled;
  const site = next.environment!.features[CASTLE_FEATURE_ID].boundary.outer,
    integrated = !pathIsClosed(curtain);
  // A motte raised on a level site made the relief for it; without the motte it goes again.
  const relief = next.environment!.relief,
    madeForMotte = !!relief && !relief.parts.length && relief.earthworks.every(w => w.ownerId === CASTLE_FEATURE_ID);
  // A stepped castle's precinct has bays an inset can split (`offset-split`): its curtain is then read on the precinct.
  let inner: Point[];
  try {
    inner = offsetRing(site, -recordedCurtainInset(site, curtain));
  } catch {
    inner = site;
  }
  const feature = next.environment!.features[CASTLE_FEATURE_ID],
    plain = plainDefensePieces(
      feature.boundary,
      inner,
      "castle",
      feature.settings.heightMeters,
      feature.settings.culture
    )
      .filter(p => !regionsExceed([p.polygon], [feature.boundary], 1e-5))
      .map((p, i) => ({ id: `${CASTLE_FEATURE_ID}:plain:${i}`, role: "structure" as const, ...p }));
  next.generation!.diagnostics = next.generation!.diagnostics.filter(d => d.code !== "castle-bastion-inner");
  layVectorCastleWorks(
    next,
    restyled,
    integrated ? inner : undefined,
    castle.placement === "detached",
    next.generation!.diagnostics,
    plain
  );
  // Its outposts are works: laid again from the way up, the same from the same way up and ground (scattered castle §6).
  layCastleOutposts(next, restyled);
  if (madeForMotte && !next.environment!.relief!.earthworks.length) delete next.environment!.relief;
  return next;
}

function computeLaidCastlePlan(doc: VectorCityDocument) {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    settings = doc.generation?.settings,
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  if (!feature || !settings?.castle || !curtain || curtain.origin !== "automatic") return undefined;
  const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === curtain.id);
  if (!gate) return undefined;
  const integrated = !pathIsClosed(curtain),
    site = feature.boundary.outer,
    sampled = integrated
      ? offsetRing(site, -recordedCurtainInset(site, curtain))
      : samplePath(curtain).map(s => s.point),
    ring = (distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled).filter(
      (p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6
    ),
    gatePoint = evaluateAnchor(curtain, gate.anchor),
    earthworks = doc.environment?.relief?.earthworks ?? [],
    mound = earthworks.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID),
    platform = earthworks.find(w => w.kind === "platform" && w.id === CASTLE_PLATFORM_ID),
    // The motte stands where the generation seated it: its mound's centre.
    { plan, multiWard, fortFacilities } = vectorCastlePlan(
      doc,
      settings,
      ring,
      gatePoint,
      integrated || settings.castle.placement === "detached",
      mound?.kind === "mound" ? () => mound.center : undefined
    );
  return { plan, site, ring, gatePoint, integrated, curtain, mound, platform, multiWard, fortFacilities };
}

type LaidCastlePlanResult = ReturnType<typeof computeLaidCastlePlan>;
type LaidPlan = NonNullable<LaidCastlePlanResult>["plan"];
const laidCastlePlanCache = new WeakMap<VectorCityDocument, { key: string; value: LaidCastlePlanResult }>();

function laidCastlePlanCacheKey(doc: VectorCityDocument): string {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  const settings = doc.generation?.settings;
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const gate = curtain ? Object.values(doc.connections.gates).find(g => g.wallPathId === curtain.id) : undefined;
  const relief = doc.environment?.relief;
  const earthworks = relief?.earthworks ?? [];
  const mound = earthworks.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID);
  const platform = earthworks.find(w => w.kind === "platform" && w.id === CASTLE_PLATFORM_ID);
  const landform = relief?.parts.find(p => p.kind === "castle-landform");
  return [
    doc.revision,
    curtain?.id ?? "",
    curtain?.revision ?? "",
    curtain?.origin ?? "",
    gate?.id ?? "",
    gate?.anchor.segmentId ?? "",
    gate?.anchor.t ?? "",
    feature?.boundary.outer.length ?? 0,
    settings?.seed ?? "",
    settings?.settlement ?? "",
    settings?.castle?.style ?? "",
    settings?.castle?.garrison ?? "",
    settings?.castle?.placement ?? "",
    settings?.castle?.siteTerrain ?? "",
    settings?.castle?.resolvedApproach ?? "",
    settings?.castle?.moat ?? "",
    settings?.castle?.form ?? "",
    landform?.kind === "castle-landform" ? landform.variant : "",
    relief?.parts.length ?? 0,
    earthworks.length,
    mound?.kind === "mound" ? mound.center.join(",") : "",
    platform?.kind === "platform" ? platform.levelMeters : "",
    settings?.castle?.footing ?? "",
    castleCourt(doc)?.levelMeters ?? "",
    // A stepped castle's tiers (stepped castle §5.4): a tier raised or lowered lays the castle out anew.
    earthworks
      .filter(w => w.kind === "platform" && isCastleTierId(w.id))
      .map(w => `${w.id}@${w.kind === "platform" ? w.levelMeters : ""}`)
      .join(","),
    // The scattered castle's outposts (scattered castle §6): one added, taken away or raised lays the castle anew.
    earthworks
      .filter(w => w.kind === "platform" && isCastleOutpostId(w.id))
      .map(w => `${w.id}@${w.kind === "platform" ? w.levelMeters : ""}`)
      .join(",")
  ].join("|");
}

/** The castle's plan laid out again from the document as `raiseVectorCastle` laid it (C6): the same curtain, gate,
 * style and fitting, not saved. Absent when the castle is not the generation's own (its curtain edited by hand) or its
 * gate is gone. */
function laidCastlePlan(doc: VectorCityDocument): LaidCastlePlanResult {
  const key = laidCastlePlanCacheKey(doc);
  const hit = laidCastlePlanCache.get(doc);
  if (hit && hit.key === key) return hit.value;
  const value = computeLaidCastlePlan(doc);
  laidCastlePlanCache.set(doc, { key, value });
  return value;
}

/** Planned fort interior facilities layout for housing capacity, 2D plan, and 3D assembly (Phase F4). */
export function vectorFortFacilityLayout(doc: VectorCityDocument): FortFacilityLayoutResult | undefined {
  return laidCastlePlan(doc)?.fortFacilities;
}

/** The buildings of a castle its people sleep in: barracks, service ranges, halls and palace wings, a Japanese
 * castle's long turret too (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 3). */
const QUARTERS_KINDS = new Set(["barracks", "service", "great_hall", "palace_wing", "tamon_yagura"]);

/**
 * The floor a castle quarters its people on (plan §5.2.1 (b), step 3): the footprints of its quarters as laid out
 * (`laidCastlePlan`), and their storeys — one in a motte-and-bailey's timber halls, two in a stone castle's ranges and a
 * bastioned citadel's barracks. Undefined for a document without the generation's own castle.
 */
export function vectorCastleQuarters(doc: VectorCityDocument): { areaM2: number; storeys: number } | undefined {
  const laid = laidCastlePlan(doc);
  if (!laid) return undefined;
  const site = laid.site,
    areaM2 = laid.plan.buildings
      .filter(b => QUARTERS_KINDS.has(b.kind) && b.polygon.length >= 3)
      // Only the precinct's own ground: a building the fitting left over the curtain counts within it.
      .reduce(
        (n, b) =>
          n +
          regionBoolean([{ outer: b.polygon, holes: [] }], [{ outer: site, holes: [] }], "intersection").reduce(
            (m, p) => m + regionArea(p),
            0
          ),
        0
      );
  return { areaM2, storeys: laid.plan.style === "motte-bailey" ? 1 : 2 };
}

/** Maximum cut depth into the uphill slope beneath a castle's court: deeper cuts sink the curtain below the ground
 * outside and weaken its defense. */
const CASTLE_MAX_CUT_METERS = 1.2;

/** Direction and straight reach of the castle's approach road leaving `gatePoint`, so the barbican aligns with the
 * road's initial leg and ends before the road turns. */
function castleApproachLeg(
  approach: VectorPath | undefined,
  gatePoint: Point
): { towards: Point; straightMeters: number } | undefined {
  if (!approach) return undefined;
  if (approach.source.kind === "curve" && approach.source.segments.length > 0) {
    const segs = approach.source.segments;
    const first = segs[0],
      last = segs[segs.length - 1];
    const fromStart = distance(first.from, gatePoint) <= distance(last.to, gatePoint);
    const ordered = fromStart
      ? segs.map(s => ({ kind: s.kind, from: s.from, to: s.to }))
      : [...segs].reverse().map(s => ({ kind: s.kind, from: s.to, to: s.from }));
    if (ordered[0].kind === "line") {
      const dx = ordered[0].to[0] - ordered[0].from[0],
        dy = ordered[0].to[1] - ordered[0].from[1],
        len0 = Math.hypot(dx, dy);
      if (len0 > 1e-6) {
        const ux = dx / len0,
          uy = dy / len0;
        let straightMeters = len0;
        for (let i = 1; i < ordered.length && ordered[i].kind === "line"; i++) {
          const sx = ordered[i].to[0] - ordered[i].from[0],
            sy = ordered[i].to[1] - ordered[i].from[1],
            sl = Math.hypot(sx, sy);
          if (sl <= 1e-6) continue;
          if ((sx * ux + sy * uy) / sl < 0.995) break;
          // Straight as the sampled course below counts it: within 0.25 m of the first segment's line, so a barbican
          // laid square along it still has the road through both its passages (B3).
          const across = (q: Point) => Math.abs((q[0] - ordered[0].from[0]) * -uy + (q[1] - ordered[0].from[1]) * ux),
            a0 = across(ordered[i].from),
            a1 = across(ordered[i].to);
          if (a1 > 0.25) {
            if (a1 > a0) straightMeters += (sl * Math.max(0, 0.25 - a0)) / (a1 - a0);
            break;
          }
          straightMeters += sl;
        }
        return { towards: [gatePoint[0] + ux * 10, gatePoint[1] + uy * 10], straightMeters };
      }
    }
  }
  const pts = samplePath(approach).map(s => s.point);
  if (pts.length < 2) return undefined;
  if (distance(pts[pts.length - 1], gatePoint) < distance(pts[0], gatePoint)) pts.reverse();
  const first = pts.find(p => distance(p, gatePoint) >= 0.5);
  if (!first) return undefined;
  const dx = first[0] - gatePoint[0],
    dy = first[1] - gatePoint[1],
    l = Math.hypot(dx, dy);
  if (l <= 1e-6) return undefined;
  const ux = dx / l,
    uy = dy / l;
  let straightMeters = l;
  for (const p of pts) {
    const px = p[0] - gatePoint[0],
      py = p[1] - gatePoint[1],
      along = px * ux + py * uy,
      across = Math.abs(px * -uy + py * ux);
    if (along < 0) continue;
    if (across > 0.25) break;
    if (along > straightMeters) straightMeters = along;
  }
  return { towards: [gatePoint[0] + ux * 10, gatePoint[1] + uy * 10], straightMeters };
}

/** The castle's approach road as points from its gate outward. */
function castleApproachLineFromGate(approach: VectorPath | undefined, gatePoint: Point): Point[] | undefined {
  if (!approach) return undefined;
  const points = samplePath(approach).map(s => s.point);
  return points.length > 1 && distance(points.at(-1)!, gatePoint) < distance(points[0], gatePoint)
    ? points.reverse()
    : points;
}

/** Compute the castle court / gate sill elevation excluding approach earthworks so H1 stays exact. */
function castleCurtainBaseLevel(
  doc: VectorCityDocument,
  _settings: VectorGenerationSettings | undefined,
  ring: Point[],
  /** A stepped castle's gate: its level is the floor of the tier it opens from (stepped castle §3.4). */
  gatePoint?: Point
): number {
  const tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []);
  if (tiers.length) return gatePoint ? castleTierLevelAt(tiers, gatePoint) : Math.min(...tiers.map(t => t.levelMeters));
  const court = castleCourt(doc);
  if (court) return court.levelMeters;
  let curtainBase = ring;
  try {
    curtainBase = offsetRing(ring, CASTLE_WALL_METERS / 2);
  } catch {
    // Keep ring if offset fails.
  }
  const relief = doc.environment?.relief;
  if (!relief) return 0;
  const baseRelief = {
    ...relief,
    earthworks: relief.earthworks.filter(w => w.id !== APPROACH_DITCH_ID && w.id !== APPROACH_PLATFORM_ID)
  };
  const baseTerrain = vectorTerrain({ ...doc, environment: { ...doc.environment!, relief: baseRelief } });
  const earthworks = baseRelief.earthworks;
  const platform = earthworks.find(w => w.kind === "platform" && w.id === CASTLE_PLATFORM_ID);
  const mound = earthworks.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID);
  if (platform?.kind === "platform") return platform.levelMeters;
  if (!baseTerrain.relief) return 0;
  if (mound) {
    const natural = naturalHeightFunction(baseRelief);
    const heights = curtainBase.map(natural);
    const low = Math.min(...heights);
    const high = Math.max(...heights);
    return Math.max((low + high) / 2, high - CASTLE_MAX_CUT_METERS);
  }
  const range = baseTerrain.groundRange(curtainBase);
  return Math.max((range.low + range.high) / 2, range.high - CASTLE_MAX_CUT_METERS);
}

/**
 * Plan the fort/castle gate approach corridor, gorge/moat ditch, Corvin-style viaduct + drawbridge, and outer
 * barbican consistently across generation, glacis reservation, road rendering, forest clearing, and 3D assembly
 * (Phase F3, design doc 1 §4.1–§4.3).
 */
export function vectorFortApproachPlan(
  doc: VectorCityDocument,
  settingsOverride?: VectorGenerationSettings
): FortApproachPlan | undefined {
  const settings = settingsOverride ?? doc.generation?.settings;
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === curtain?.id);
  if (!settings?.castle || !feature || !curtain || curtain.origin !== "automatic" || !gate || !approach) {
    return undefined;
  }
  const integrated = !pathIsClosed(curtain);
  if (integrated) return undefined;

  const styled = vectorCastleProfile(doc, settings, integrated || settings.castle.placement === "detached");
  const isMotte = styled.profile.style === "motte-bailey";
  const terrain = laidCastleSiteTerrain(doc, settings);
  const hasWetMoat = !!settings.castle.moat || !!doc.paths[`${CASTLE_FEATURE_ID}:moat`];
  const resolved = settings.castle.resolvedApproach;
  if (resolved === "none") return undefined;
  const mode =
    resolved ??
    resolveFortApproachMode({
      explicit: settings.castle.approachMode,
      terrain,
      isFort: settings.settlement === "fort",
      isMotte,
      hasMoat: hasWetMoat,
      seed: settings.seed
    });
  if (!mode) return undefined;

  const gatePoint = evaluateAnchor(curtain, gate.anchor);
  const approachLeg = castleApproachLeg(approach, gatePoint);
  if (!approachLeg) return undefined;
  const outward: Point = [approachLeg.towards[0] - gatePoint[0], approachLeg.towards[1] - gatePoint[1]];
  const approachSamples = samplePath(approach);
  const totalApproachMeters = approachSamples.at(-1)?.distance ?? approachLeg.straightMeters;

  const sampled = samplePath(curtain).map(s => s.point);
  const ring = (distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled).filter(
    (p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6
  );
  if (ring.length < 3) return undefined;

  // Keep approach-platform in `baseRelief` so `groundAt` reads the leveled approach ground, while reading
  // `gateLevelMeters` without approach earthworks so H1 matches `vectorCastleAssembly.baseMeters`.
  const relief = doc.environment?.relief;
  const baseRelief = relief
    ? {
        ...relief,
        earthworks: relief.earthworks.filter(w => w.id !== APPROACH_DITCH_ID)
      }
    : undefined;
  const baseDoc: VectorCityDocument = baseRelief
    ? { ...doc, environment: { ...doc.environment!, relief: baseRelief } }
    : doc;
  const baseTerrain = vectorTerrain(baseDoc);
  const gateLevelMeters = castleCurtainBaseLevel(doc, settings, ring, gatePoint);

  const curtainHalfSpanMeters = Math.sqrt(Math.abs(polygonArea(ring))) / 2 || 25;
  const otherRoadLines = Object.values(doc.paths)
    .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
    .map(p => samplePath(p).map(s => s.point));
  const riverLines = Object.values(doc.paths)
    .filter(p => p.role === "river")
    .map(p => samplePath(p).map(s => s.point));

  return buildFortApproachPlan({
    mode,
    gatePoint,
    outward,
    straightMeters: approachLeg.straightMeters,
    totalApproachMeters,
    gateLevelMeters,
    curtainHalfSpanMeters,
    groundAt: baseTerrain.heightAt,
    hasWetMoat,
    waterPolygons: allVectorWater(doc),
    otherRoadLines,
    approachLine: approachSamples.map(s => s.point),
    riverLines,
    historicalPeriod: doc.context.historicalPeriod,
    seed: settings.seed
  });
}

/** Polygons reserved by the fort gate approach (corridor + gorge/ditch) excluded from forest and settlement. */
export function castleApproachExclusion(doc: VectorCityDocument): VectorPolygon[] {
  return approachReserves(vectorFortApproachPlan(doc));
}

const approachReserves = (plan: FortApproachPlan | undefined): VectorPolygon[] =>
  plan ? [plan.reserve, ...(plan.ditch ? [plan.ditch.footprint] : [])] : [];

/** Gorge/moat bridge span polygon excluded from ground-draped road ribbons in 3D rendering. */
export function castleApproachBridgeCutout(doc: VectorCityDocument): VectorPolygon | undefined {
  return vectorFortApproachPlan(doc)?.viaduct?.cutout;
}

/**
 * The generated castle as the castle kit's parts (castle overhaul C6, §7.2), for the 3D view: its plan is laid out again
 * from the document as `raiseVectorCastle` laid it (the same curtain, gate, style and fitting), not saved. Absent when
 * the castle is not the generation's own (its curtain edited by hand) or its gate is gone. `baseMeters` is the level of
 * its court; a motte's summit stands on the raised ground, so the mound itself is not drawn.
 */
export function vectorCastleAssembly(doc: VectorCityDocument):
  | {
      input: CastleKitInput;
      baseMeters: number;
      terrace?: Point[];
      innerTerrace?: { ring: Point[]; topMeters: number };
      /** The works before the gate in plan coordinates, as the kit raises them (fort approach consistency §9). */
      gateWorks: FortGateWorks;
      /**
       * The style's outworks as documents saved before 2026-12-13 hold them among the castle's pieces: the 2D view
       * leaves those pieces out and draws `gateWorks` instead.
       */
      legacyOutworkOutlines: Point[][];
    }
  | undefined {
  const laid = laidCastlePlan(doc);
  if (!laid) return undefined;
  const { plan, site, ring, gatePoint, integrated, curtain, mound, platform, multiWard, fortFacilities } = laid;
  const terrain = vectorTerrain(doc),
    courtRelief = doc.environment?.relief
      ? {
          ...doc.environment.relief,
          earthworks: doc.environment.relief.earthworks.filter(
            w => w.id !== APPROACH_DITCH_ID && w.id !== APPROACH_PLATFORM_ID
          )
        }
      : undefined,
    courtTerrain = courtRelief
      ? vectorTerrain({ ...doc, environment: { ...doc.environment!, relief: courtRelief } })
      : terrain,
    // Keep the foundation terrace strictly under the castle's outer curtain wall so surrounding ascent roads
    // never clip or bury under an oversized precinct plinth.
    curtainBase = (() => {
      try {
        return offsetRing(ring, CASTLE_WALL_METERS / 2);
      } catch {
        return ring;
      }
    })(),
    range = courtTerrain.relief ? courtTerrain.groundRange(curtainBase) : undefined;
  // A stepped castle stands on its tiers (stepped castle §10.1): its base is the gate's tier, each part at its own.
  const tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []);
  const court = castleCourt(doc),
    footing = court && groundFooting(doc, plan, ring, gatePoint, court.levelMeters);
  let baseMeters = 0;
  if (court) baseMeters = court.levelMeters;
  else if (tiers.length) baseMeters = castleTierLevelAt(tiers, gatePoint);
  else if (platform?.kind === "platform") baseMeters = platform.levelMeters;
  else if (range) {
    if (mound && courtRelief) {
      // A motte's mound rises 5–9 m inside the site: sample the natural ground before earthworks so the bailey stands
      // on its own land rather than floating at the motte's summit.
      const natural = naturalHeightFunction(courtRelief),
        heights = curtainBase.map(natural),
        low = Math.min(...heights),
        high = Math.max(...heights);
      baseMeters = Math.max((low + high) / 2, high - CASTLE_MAX_CUT_METERS);
    } else baseMeters = Math.max((range.low + range.high) / 2, range.high - CASTLE_MAX_CUT_METERS);
  }
  const approachPlan = vectorFortApproachPlan(doc);
  const reliefNow = doc.environment?.relief;
  const hasActiveRelief = !!reliefNow && (reliefNow.parts.length > 0 || reliefNow.earthworks.length > 0);
  const needSkirt = hasActiveRelief || !!approachPlan;
  // Each stretch of curtain reads its own foot and the ground beyond its outer face (design doc 1 §4.3): a ditch dug
  // before one side deepens that side's skirt only.
  const wallSkirtMeters = footing
    ? (a: Point, b: Point) => footing.wallSkirt(a, b, terrain.heightAt)
    : needSkirt
      ? (a: Point, b: Point) => {
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 1e-6) return undefined;
          const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            normal: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len],
            outward: Point = pointInPolygon([mid[0] + normal[0], mid[1] + normal[1]], ring)
              ? [-normal[0], -normal[1]]
              : normal;
          return computeSegmentSkirtDepth(
            a,
            b,
            outward,
            tiers.length ? castleTierLevelAt(tiers, mid) : baseMeters,
            terrain.heightAt,
            CASTLE_WALL_METERS / 2 + 3
          );
        }
      : undefined;
  const towerSkirtMeters = needSkirt
    ? (point: Point) =>
        computeFoundationSkirtDepth(
          [point],
          footing ? footing.towerLevelAt(point) : tiers.length ? castleTierLevelAt(tiers, point) : baseMeters,
          terrain.heightAt,
          4.0
        )
    : undefined;
  // The road leaving the gate: its outwork lies along the road's initial straight leg and ends before it turns.
  const approachLeg = castleApproachLeg(doc.paths[`${CASTLE_FEATURE_ID}:approach`], gatePoint);
  // A motte at the bailey's edge: the bailey's palisade ends at the motte's ditch, which closes the bailey there.
  const curtainLine =
    mound?.kind === "mound" && plan.style === "motte-bailey"
      ? ringOutside(ring, mound.center, mound.baseRadiusMeters + MOTTE_DITCH_METERS)
      : undefined;
  // Where the town wall meets an integrated castle's outer curtain: the open town-side curtain's two ends.
  const curtainPoints = integrated ? samplePath(curtain).map(s => s.point) : [],
    wallJunctions =
      integrated && curtainPoints.length >= 2 ? [curtainPoints[0], curtainPoints[curtainPoints.length - 1]] : undefined,
    townWallWidthMeters = wallJunctions ? townWallWidthNear(doc, wallJunctions[0]) : undefined;
  const innerTerraceRing = multiWard
    ? (() => {
        try {
          return offsetRing(multiWard.innerRing, CASTLE_WALL_METERS / 2);
        } catch {
          return multiWard.innerRing;
        }
      })()
    : undefined;
  const approachOptions = approachLeg
      ? { approachTowards: approachLeg.towards, approachStraightMeters: approachLeg.straightMeters }
      : {},
    approachLine = castleApproachLineFromGate(doc.paths[`${CASTLE_FEATURE_ID}:approach`], gatePoint),
    gateWorks = resolveFortGateWorks(plan, ring, gatePoint, {
      ...approachOptions,
      ...(approachLine ? { approachLine } : {}),
      precinct: site,
      ...(approachPlan ? { approachPlan } : {})
    }),
    legacyOutworkOutlines = resolveFortGateWorks(plan, ring, gatePoint, {
      ...approachOptions,
      precinct: site
    }).outworks.map(o => o.outline);
  return {
    baseMeters,
    gateWorks,
    legacyOutworkOutlines,
    // A cliff-edged platform stands on its stone face; a court on a slope on its terrace (under the outer curtain only).
    // A stepped castle's tiers are the ground's own platforms.
    ...(tiers.length || footing
      ? {}
      : platform?.kind === "platform"
        ? platform.edge === "cliff"
          ? { terrace: curtainBase }
          : {}
        : range && !mound && range.high - range.low > 0.1
          ? { terrace: curtainBase }
          : {}),
    ...(multiWard && innerTerraceRing
      ? { innerTerrace: { ring: innerTerraceRing, topMeters: baseMeters + multiWard.innerWardRiseMeters } }
      : {}),
    input: castleAssemblyInput(plan, ring, gatePoint, {
      id: CASTLE_FEATURE_ID,
      toGround: ([x, y]) => [x, -y],
      baseMeters,
      ...(wallSkirtMeters ? { wallSkirtMeters } : {}),
      ...(towerSkirtMeters ? { towerSkirtMeters } : {}),
      ...(approachPlan ? { approachPlan } : {}),
      ...(fortFacilities ? { fortFacilities } : {}),
      ...(footing
        ? { tiers: footing.kitTiers(terrain.heightAt) }
        : tiers.length
          ? { tiers: castleKitTiers(tiers, ring, baseMeters) }
          : {}),
      ...(mound?.kind === "mound" ? { motteSummitMeters: Math.max(0, mound.summitMeters - baseMeters) } : {}),
      ...(curtainLine ? { curtainLine } : {}),
      ...approachOptions,
      ...(approachLine ? { approachLine } : {}),
      ...(wallJunctions ? { wallJunctions } : {}),
      ...(townWallWidthMeters ? { townWallWidthMeters } : {}),
      ...(multiWard
        ? {
            innerWardRiseMeters: multiWard.innerWardRiseMeters,
            innerRamp: {
              from: multiWard.innerRamp.from,
              to: multiWard.innerRamp.to,
              gate: multiWard.innerRamp.gate,
              kind: multiWard.innerRamp.kind,
              widthMeters: multiWard.innerRamp.widthMeters
            }
          }
        : {}),
      // A castle on the town wall draws its whole curtain: the town wall's stretch along its field side gives way to
      // it in the 3D view (`vectorStructures`), so the field side is the castle's own wall, not a second one.
      precinct: site
    })
  };
}

/**
 * Where the parts of a castle on natural ground stand (natural fort terrain §5.2, 3): its curtain, and an inner one
 * where its style has it, stepping down the slope in stretches; towers and bastions on the highest ground they touch.
 */
function groundFooting(doc: VectorCityDocument, plan: LaidPlan, ring: Point[], gatePoint: Point, baseMeters: number) {
  const ground = footingGround(doc),
    outer = footWall(ring, [{ point: gatePoint, level: baseMeters }], ground),
    innerRing = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon,
    innerGate = plan.defensiveGates.find(d => d.kind === "simple_gate" && d.innerGate)?.innerGate,
    inner = innerRing && footWall(innerRing, innerGate ? [{ point: innerGate }] : [], ground),
    // The curtain a point stands on: the inner one where it is nearer.
    wallOf = (p: Point) =>
      inner && innerRing && ringDistance(p, innerRing) < ringDistance(p, ring)
        ? { footing: inner, line: innerRing }
        : { footing: outer, line: ring },
    towerLevelAt = (p: Point) => wallOf(p).footing.towerLevelAt(p);
  return {
    towerLevelAt,
    wallSkirt: (a: Point, b: Point, heightAt: (p: Point) => number) => {
      const len = distance(a, b);
      if (len < 1e-6) return undefined;
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        { footing, line } = wallOf(mid),
        normal: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len],
        outward: Point = pointInPolygon([mid[0] + normal[0], mid[1] + normal[1]], line)
          ? [-normal[0], -normal[1]]
          : normal;
      return computeSegmentSkirtDepth(a, b, outward, footing.levelAt(mid), heightAt, CASTLE_WALL_METERS / 2 + 3);
    },
    kitTiers: (heightAt: (p: Point) => number): NonNullable<CastleAssemblyOptions["tiers"]> => ({
      levelAt: p => outer.levelAt(p) - baseMeters,
      footing: {
        towerLevelAt: p => towerLevelAt(p) - baseMeters,
        ...(inner ? { innerLevelAt: (p: Point) => inner.levelAt(p) - baseMeters } : {}),
        bastion: outline => {
          const level = Math.max(...outline.map(ground), towerLevelAt(polygonCentroid(outline)));
          return {
            baseMeters: level - baseMeters,
            skirtMeters: computeFoundationSkirtDepth(outline, level, heightAt)
          };
        }
      },
      works: { breastworks: [], stairs: [] }
    })
  };
}

/** A stepped castle's tiers for its kit (stepped castle §6.3, §7): each floor over the base, and where they meet. */
function castleKitTiers(
  tiers: CastleTier[],
  ring: Point[],
  baseMeters: number
): NonNullable<CastleAssemblyOptions["tiers"]> {
  const works = castleTierWorks(tiers, ring);
  return {
    levelAt: p => castleTierLevelAt(tiers, p) - baseMeters,
    works: {
      breastworks: works.breastworks.map(b => ({ ...b, levelMeters: b.levelMeters - baseMeters })),
      stairs: works.stairs.map(st => ({
        ...st,
        fromMeters: st.fromMeters - baseMeters,
        toMeters: st.toMeters - baseMeters
      }))
    }
  };
}

/** The thickness of the town wall that passes nearest `point` (the castle's own paths apart). */
function townWallWidthNear(doc: VectorCityDocument, point: Point): number | undefined {
  let best = Infinity,
    width: number | undefined;
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "wall" || path.id.startsWith(`${CASTLE_FEATURE_ID}:`)) continue;
    for (const s of samplePath(path)) {
      const d = distance(s.point, point);
      if (d < best) {
        best = d;
        width = path.width.leftMeters + path.width.rightMeters;
      }
    }
  }
  return width;
}

/**
 * The motte of a motte-and-bailey castle as earthworks (docs/plan/ce-meshless-natural-relief.md §2.2, §6.4): a mound
 * with a level summit where the castle plan sets its slope, and its own ditch round its foot. Mottes were mostly under
 * 5 m and rarely over 10 m; this one rises with its size, 5 to 9 m, at the upper end so it reads as a mound. On level ground the relief is made for it.
 */
function raiseMotte(doc: VectorCityDocument, ramparts: { kind: string; polygon: Point[] }[]) {
  const slope = ramparts.find(r => r.kind === "motte_slope");
  if (!slope || slope.polygon.length < 3) return;
  const center: Point = [
      slope.polygon.reduce((n, p) => n + p[0], 0) / slope.polygon.length,
      slope.polygon.reduce((n, p) => n + p[1], 0) / slope.polygon.length
    ],
    base = Math.min(...slope.polygon.map(p => distance(p, center))),
    summit = base * MOTTE_SUMMIT_SHARE,
    ground = vectorGroundNow(doc),
    ring = (r: number, n: number) =>
      Array.from({ length: n }, (_, i): Point => {
        const a = (i * Math.PI * 2) / n;
        return [center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r];
      }),
    foot = ring(base, 16).map(ground),
    rise = Math.min(MOTTE_MAX_METERS, Math.max(MOTTE_MIN_METERS, base * 0.5)),
    ditchRadius = base + MOTTE_DITCH_METERS / 2;
  doc.environment ??= { features: {}, hidden: [] };
  doc.environment.relief ??= { version: 1, source: "settings", seed: 0, parts: [], earthworks: [] };
  const relief = doc.environment.relief;
  relief.earthworks = relief.earthworks.filter(w => w.ownerId !== CASTLE_FEATURE_ID);
  relief.earthworks.push(
    {
      kind: "mound",
      id: `${CASTLE_FEATURE_ID}:motte`,
      ownerId: CASTLE_FEATURE_ID,
      center,
      summitRadiusMeters: summit,
      baseRadiusMeters: base,
      summitMeters: Math.max(...foot) + rise
    },
    {
      kind: "ditch",
      id: `${CASTLE_FEATURE_ID}:motte-ditch`,
      ownerId: CASTLE_FEATURE_ID,
      line: ring(ditchRadius, 24),
      closed: true,
      widthMeters: MOTTE_DITCH_METERS,
      floorWidthMeters: 2,
      floorMeters: Math.min(...ring(ditchRadius, 16).map(ground)) - MOTTE_DITCH_DEPTH_METERS
    }
  );
}
/** The stretches of a line left when the points `cut` picks are taken out. */
function splitRun(run: Point[], cut: (p: Point) => boolean): Point[][] {
  const runs: Point[][] = [];
  let current: Point[] = [];
  for (const p of run)
    if (cut(p)) {
      if (current.length >= 2) runs.push(current);
      current = [];
    } else current.push(p);
  if (current.length >= 2) runs.push(current);
  return runs;
}

/** A bailey's ditch: its line this far inside the precinct's edge, outside the palisade (castle overhaul, 2026-11-27). */
const BAILEY_DITCH = { inset: 4, width: 5, floorWidth: 1.5, depth: 2 };
/** A neck ditch cut across the ridge a castle on a spur is joined by, just outside its precinct. */
const NECK_DITCH = { out: 5, overrun: 6, width: 8, floorWidth: 2, depth: 4 };
/** The approach crosses a ditch on a causeway this wide: the ditch is not dug there. */
const CAUSEWAY_METERS = 5;

/**
 * Ditches cut into the ground about a castle (castle overhaul, 2026-11-27; natural relief §6.4): a motte-and-bailey's
 * bailey ditch outside its palisade, joined to the motte's own; and the neck ditch that cuts a castle apart on a spur
 * from the ridge it stands at the end of, on the side where the ground runs on level or higher. Each leaves a causeway
 * where the castle's road crosses it; a neck ditch that another road would cross is not dug.
 */
function raiseCastleDitches(
  doc: VectorCityDocument,
  style: string,
  detached: boolean,
  moat: boolean,
  settings?: VectorGenerationSettings
) {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  if (!feature) return;
  let approachPlan = vectorFortApproachPlan(doc, settings);
  if (!doc.environment?.relief && !approachPlan?.ditch) return;
  if (approachPlan?.ditch && !doc.environment?.relief) {
    doc.environment ??= { features: {}, hidden: [] };
    doc.environment.relief = { version: 1, source: "settings", seed: 0, parts: [], earthworks: [] };
  }
  const relief = doc.environment?.relief;
  if (!relief) return;
  const works = relief.earthworks;
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === curtain?.id);
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];

  // Add gate-front grading platform on broad stronghold relief (even when combined with a local crag crown,
  // since the underlying broad lattice is sloped beneath `castle-landform.front`).
  if (
    settings?.settlement === "fort" &&
    curtain &&
    pathIsClosed(curtain) &&
    gate &&
    approach &&
    (!relief.parts.some(p => p.kind === "castle-landform") || hasFortStrongholdRelief(doc)) &&
    relief.parts.length > 0
  ) {
    const gatePoint = evaluateAnchor(curtain, gate.anchor);
    const leg = castleApproachLeg(approach, gatePoint);
    if (leg) {
      const outwardRaw: Point = [leg.towards[0] - gatePoint[0], leg.towards[1] - gatePoint[1]];
      const oLen = Math.hypot(outwardRaw[0], outwardRaw[1]) || 1;
      const outward: Point = [outwardRaw[0] / oLen, outwardRaw[1] / oLen];
      const across: Point = [-outward[1], outward[0]];
      const sampledCurtain = samplePath(curtain).map(s => s.point);
      const ring = (
        distance(sampledCurtain[0], sampledCurtain.at(-1)!) < 1e-6 ? sampledCurtain.slice(0, -1) : sampledCurtain
      ).filter((p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6);
      const gateLevelMeters = castleCurtainBaseLevel(doc, settings, ring, gatePoint);

      let styleReach = 0;
      let styleHalfW = 0;
      if (!approachPlan?.viaduct && !approachPlan?.outerBarbican) {
        const styled = vectorCastleProfile(doc, settings, detached);
        const styledPlan = buildFortressPlanOnRing(ring, gatePoint, styled.profile);
        const gw = resolveFortGateWorks(styledPlan, ring, gatePoint, {
          approachTowards: leg.towards,
          approachStraightMeters: leg.straightMeters,
          approachLine: castleApproachLineFromGate(approach, gatePoint),
          precinct: feature.boundary.outer
        });
        const sw = gw.outworks.find(w => w.source === "style");
        if (sw) {
          styleReach = Math.max(
            ...sw.outline.map(p => (p[0] - gatePoint[0]) * outward[0] + (p[1] - gatePoint[1]) * outward[1])
          );
          styleHalfW = Math.max(
            ...sw.outline.map(p => Math.abs((p[0] - gatePoint[0]) * across[0] + (p[1] - gatePoint[1]) * across[1]))
          );
        }
      }
      const otherRoadLines = Object.values(doc.paths)
        .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
        .map(p => samplePath(p).map(s => s.point));
      // A castle on natural ground has its court carried out through the gate: only works beyond it want a floor.
      const wantsFloor =
        !castleCourt(doc) || !!approachPlan?.viaduct || !!approachPlan?.outerBarbican || styleReach > 0;
      const appPlatform =
        wantsFloor &&
        buildFortApproachPlatform({
          id: APPROACH_PLATFORM_ID,
          ownerId: CASTLE_FEATURE_ID,
          gatePoint,
          outward,
          gateLevelMeters,
          plan: approachPlan,
          styleOutworkReachMeters: styleReach,
          styleOutworkHalfWidthMeters: styleHalfW,
          otherRoadLines,
          waterPolygons: allVectorWater(doc),
          groundAt: vectorGroundNow(doc)
        });
      if (appPlatform) {
        works.push(appPlatform);
        invalidateVectorTerrain(doc);
        approachPlan = vectorFortApproachPlan(doc, settings);
      }
    }
  }

  const site = feature.boundary.outer,
    ground = vectorGroundNow(doc),
    course = approach ? samplePath(approach).map(q => q.point) : [],
    /** The line with a causeway left where the castle's road crosses it. */
    causeway = (line: Point[], closed: boolean): Point[][] => {
      const dense = densifyLine(closed ? [...line, line[0]] : line, 2),
        cut = dense.map(p => course.slice(1).some((b, i) => pointSegmentDistance(p, course[i], b) < CAUSEWAY_METERS));
      const runs: Point[][] = [];
      let run: Point[] = [];
      for (let i = 0; i < dense.length; i++) {
        if (cut[i]) {
          if (run.length >= 2) runs.push(run);
          run = [];
        } else run.push(dense[i]);
      }
      if (run.length >= 2) runs.push(run);
      // A closed ring cut once runs on through its seam.
      if (closed && runs.length >= 2 && !cut[0] && !cut.at(-1)) runs[0] = [...runs.pop()!, ...runs[0].slice(1)];
      return runs;
    };
  if (approachPlan?.ditch) {
    works.push({
      kind: "ditch",
      id: APPROACH_DITCH_ID,
      ownerId: CASTLE_FEATURE_ID,
      line: approachPlan.ditch.line,
      closed: false,
      widthMeters: approachPlan.ditch.widthMeters,
      floorWidthMeters: approachPlan.ditch.floorWidthMeters,
      floorMeters: approachPlan.ditch.floorMeters
    });
    invalidateVectorTerrain(doc);
  }
  // A bailey ditch keeps one floor along its run: round a castle on a slope it would be a trench down the hill.
  if (style === "motte-bailey" && !moat && !castleCourt(doc)) {
    let line: Point[];
    try {
      line = offsetRing(site, -BAILEY_DITCH.inset);
    } catch {
      return;
    }
    // A motte at the bailey's edge: its own ditch closes the bailey's there, the two joined in a figure of eight.
    const mound = works.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID),
      motteDitch = mound?.kind === "mound" ? mound.baseRadiusMeters + MOTTE_DITCH_METERS / 2 : 0,
      outsideMotte = (run: Point[]) =>
        mound?.kind === "mound" ? splitRun(run, p => distance(p, mound.center) < motteDitch) : [run];
    causeway(line, true)
      .flatMap(outsideMotte)
      .forEach((run, k) => {
        works.push({
          kind: "ditch",
          id: `${CASTLE_FEATURE_ID}:bailey-ditch:${k}`,
          ownerId: CASTLE_FEATURE_ID,
          line: run,
          closed: false,
          widthMeters: BAILEY_DITCH.width,
          floorWidthMeters: BAILEY_DITCH.floorWidth,
          floorMeters: Math.min(...run.map(ground)) - BAILEY_DITCH.depth
        });
      });
  }
  if (detached && style !== "motte-bailey") {
    const centre: Point = [
        site.reduce((n, p) => n + p[0], 0) / site.length,
        site.reduce((n, p) => n + p[1], 0) / site.length
      ],
      castleGround = Math.max(...site.map(ground)),
      sides = site.map((a, i) => {
        const b = site[(i + 1) % site.length],
          mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          d = distance(mid, centre) || 1,
          out: Point = [(mid[0] - centre[0]) / d, (mid[1] - centre[1]) / d];
        return { a, b, out, beyond: ground([mid[0] + out[0] * 25, mid[1] + out[1] * 25]) };
      }),
      neck = sides.reduce((x, y) => (y.beyond > x.beyond ? y : x));
    // An isolated hill falls away on every side: nothing to cut it from.
    if (neck.beyond < castleGround - 3) return;
    if (approachPlan?.ditch && neck.out[0] * approachPlan.outward[0] + neck.out[1] * approachPlan.outward[1] > 0.5) {
      return;
    }
    const along: Point = [neck.b[0] - neck.a[0], neck.b[1] - neck.a[1]],
      length = Math.hypot(...along) || 1,
      u: Point = [along[0] / length, along[1] / length],
      at = (p: Point, s: number): Point => [
        p[0] + neck.out[0] * NECK_DITCH.out + u[0] * s,
        p[1] + neck.out[1] * NECK_DITCH.out + u[1] * s
      ],
      line = [at(neck.a, -NECK_DITCH.overrun), at(neck.b, NECK_DITCH.overrun)],
      others = Object.values(doc.paths)
        .filter(p => p.role === "road" && p.id !== approach?.id)
        .map(p => samplePath(p).map(q => q.point));
    if (others.some(r => r.slice(1).some((q, i) => segmentsIntersect(line[0], line[1], r[i], q)))) return;
    causeway(line, false).forEach((run, k) => {
      works.push({
        kind: "ditch",
        id: `${CASTLE_FEATURE_ID}:neck-ditch:${k}`,
        ownerId: CASTLE_FEATURE_ID,
        line: run,
        closed: false,
        widthMeters: NECK_DITCH.width,
        floorWidthMeters: NECK_DITCH.floorWidth,
        floorMeters: Math.min(...run.map(ground)) - NECK_DITCH.depth
      });
    });
  }
}

const MOTTE_MIN_METERS = 5;
const MOTTE_MAX_METERS = 9;
const MOTTE_DITCH_METERS = 6;
const MOTTE_DITCH_DEPTH_METERS = 2.5;

/** What stands in a bastioned citadel's place inside a town (§2.4, §5.1) until `artillery-castle` exists (C4): the late
 * medieval castle, whose towers an artillery age cut down and filled with guns. */
const INNER_CASTLE_STYLE = "concentric";

/**
 * The castle's style by its era and culture (`resolveCastleStyle`), then by where it stands (castle overhaul §2.4,
 * §5.1): a bastioned citadel must face the field with its bastions, so it stands on the town's wall line or as a fort
 * of its own. Inside a town (in its middle, within its wall, or in an unwalled town that is not a fort) it gives way to
 * a late medieval castle, its chosen style too. `replaced` says so.
 */
export function vectorCastleProfile(
  doc: VectorCityDocument,
  settings: Pick<VectorGenerationSettings, "castle" | "settlement">,
  integrated: boolean
): { profile: ReturnType<typeof resolveCastleStyle>; replaced: boolean } {
  const profile = castle(settings.castle?.style, doc);
  if (profile.style !== "bastion-citadel" || integrated || settings.settlement === "fort")
    return { profile, replaced: false };
  return { profile: CASTLE_STYLE_PROFILES[INNER_CASTLE_STYLE], replaced: true };
}

/**
 * Whether a town's castle will stand as a bastioned citadel with its esplanade, told before the town is laid out (to
 * size its wall for it): by its style for the era and culture (`resolveCastleStyle`), on the wall's edge where
 * `castleSiting` would draw it, or apart. In the town's middle it gives way to a medieval castle (`vectorCastleProfile`).
 */
export function expectedBastionedCastle(
  settings: Pick<VectorGenerationSettings, "castle" | "settlement" | "seed">,
  historicalPeriod: Parameters<typeof resolveCastleStyle>[0]["historicalPeriod"],
  civilization: Parameters<typeof resolveCastleStyle>[0]["civilization"]
): boolean {
  const castle = settings.castle;
  if (!castle) return false;
  const style = resolveCastleStyle(
    { historicalPeriod, civilization, burialProfile: undefined },
    castle.style ? ({ castleStyle: castle.style } as never) : null
  ).style;
  if (style !== "bastion-citadel") return false;
  if (settings.settlement === "fort" || castle.placement === "detached") return true;
  if (castle.placementMode && castle.placementMode !== "auto") return castle.placementMode !== "interior";
  const drawn = makeRng(`${settings.seed}:castle:placement`)() < 0.85;
  return castle.position !== "auto" ? castle.position === "edge" : castle.relationship === "integrated" || drawn;
}

function castleStyleOf(style: string | undefined, doc: VectorCityDocument) {
  return castle(style, doc);
}

function castle(style: string | undefined, doc: VectorCityDocument) {
  const civilization = doc.site?.descriptor?.civilization;
  return resolveCastleStyle(
    { historicalPeriod: doc.context.historicalPeriod, civilization, burialProfile: undefined },
    style ? ({ castleStyle: style } as never) : null
  );
}
