import { elevationReliefScale } from "@/city-editor/generators/elevationPreset";
import { makeRng } from "@/city-editor/generators/prng";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import type { CastleSiteTerrain, FortApproachMode } from "@/city-editor/types/castle";
import type { ElevationPreset, FortTerrainArchetype, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { TerrainTemplateId } from "@/city-editor/types/terrain";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorReliefPart } from "@/city-editor/types/vector/relief";
import {
  buildTwoTierFortLattices,
  type FortHeightGrid,
  type FortTerrainErosionOptions,
  type FortTerrainOp,
  type TwoTierFortTerrainResult
} from "./fortTerrain";

/** Maximum total terrain relief across the local stronghold lattice (keeps 10% cart-grade approaches feasible). */
export const FORT_STRONGHOLD_MAX_TOTAL_RELIEF_METERS = 110;
/** Effective relief budget between fort gate and foot/valley junction (docs/plan §4.6, §8-2). */
export const FORT_STRONGHOLD_MAX_GATE_RELIEF_METERS = 80;

const BASE_LAND_DATUM_METERS = 2;

export interface FortArchetypeResolveInput {
  seed: string;
  fortTerrain?: FortTerrainSetting;
  hasRivers?: boolean;
  hasCoast?: boolean;
  castleStyle?: string;
  siteTerrain?: CastleSiteTerrain;
  approachMode?: FortApproachMode;
  elevationPreset?: ElevationPreset;
  terrainTemplate?: TerrainTemplateId;
}

const ARCHETYPE_WEIGHTS_INLAND: Partial<Record<FortTerrainArchetype, number>> = {
  "spur-fort": 25,
  "summit-crag": 21,
  "ridge-crest": 18,
  "mountain-pass": 14,
  "escarpment-edge": 12,
  "lowland-moated": 10
};

const ARCHETYPE_WEIGHTS_RIVER: Partial<Record<FortTerrainArchetype, number>> = {
  "river-bend": 27,
  "mountain-pass": 21,
  "spur-fort": 18,
  "escarpment-edge": 14,
  "summit-crag": 10,
  "lowland-moated": 10
};

const ARCHETYPE_WEIGHTS_COAST: Partial<Record<FortTerrainArchetype, number>> = {
  "coastal-headland": 38,
  "escarpment-edge": 22,
  "spur-fort": 18,
  "summit-crag": 12,
  "lowland-moated": 10
};

const ARCHETYPE_WEIGHTS_RIVER_COAST: Partial<Record<FortTerrainArchetype, number>> = {
  "coastal-headland": 30,
  "river-bend": 25,
  "escarpment-edge": 18,
  "spur-fort": 12,
  "summit-crag": 5,
  "lowland-moated": 10
};

function drawWeightedArchetype(
  rng: () => number,
  weights: Partial<Record<FortTerrainArchetype, number>>
): FortTerrainArchetype {
  const entries = (Object.entries(weights) as [FortTerrainArchetype, number][]).filter(([, w]) => w > 0);
  if (!entries.length) return "spur-fort";
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let pick = rng() * total;
  for (const [k, w] of entries) {
    pick -= w;
    if (pick <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

function retainOnly(
  weights: Partial<Record<FortTerrainArchetype, number>>,
  allowed: ReadonlySet<FortTerrainArchetype>
): Partial<Record<FortTerrainArchetype, number>> {
  const filtered: Partial<Record<FortTerrainArchetype, number>> = {};
  for (const [k, w] of Object.entries(weights) as [FortTerrainArchetype, number][]) {
    if (allowed.has(k) && w > 0) filtered[k] = w;
  }
  if (Object.keys(filtered).length > 0) return filtered;
  const fallback: Partial<Record<FortTerrainArchetype, number>> = {};
  for (const k of allowed) fallback[k] = 10;
  return fallback;
}

/**
 * Resolve the effective `FortTerrainArchetype` from user settings, geography, style, and compatibility rules
 * (docs/plan/ce-meshless-fort-stronghold-terrain.md §3.2, §6.1).
 */
export function resolveFortTerrainArchetype(input: FortArchetypeResolveInput): FortTerrainArchetype | undefined {
  const explicit = input.fortTerrain;
  if (explicit === "off") return undefined;
  if (explicit && explicit !== "auto") return explicit;

  // Explicit mesh-editor terrainField templates (non-"cells") win over auto stronghold terrain (§6.1).
  if (input.terrainTemplate && input.terrainTemplate !== "cells") return undefined;

  const hasRivers = !!input.hasRivers;
  const hasCoast = !!input.hasCoast;

  let weights: Partial<Record<FortTerrainArchetype, number>>;
  if (input.castleStyle === "motte-bailey") {
    weights = { "lowland-moated": 75, ...(hasRivers ? { "river-bend": 25 } : { "escarpment-edge": 25 }) };
  } else if (input.castleStyle === "bastion-citadel") {
    weights = {
      "escarpment-edge": 30,
      "lowland-moated": 30,
      "spur-fort": 25,
      ...(hasCoast ? { "coastal-headland": 15 } : { "river-bend": 15 })
    };
  } else if (hasRivers && hasCoast) {
    weights = { ...ARCHETYPE_WEIGHTS_RIVER_COAST };
  } else if (hasCoast) {
    weights = { ...ARCHETYPE_WEIGHTS_COAST };
  } else if (hasRivers) {
    weights = { ...ARCHETYPE_WEIGHTS_RIVER };
  } else {
    weights = { ...ARCHETYPE_WEIGHTS_INLAND };
  }

  // Filter by explicit ElevationPreset compatibility (§6.1).
  if (input.elevationPreset === "valley") {
    weights = retainOnly(weights, new Set(["mountain-pass", "river-bend", "spur-fort"]));
  } else if (input.elevationPreset === "slope") {
    weights = retainOnly(weights, new Set(["escarpment-edge", "spur-fort", "coastal-headland"]));
  } else if (input.elevationPreset === "dome") {
    weights = retainOnly(weights, new Set(["summit-crag", "ridge-crest", "spur-fort"]));
  } else if (input.elevationPreset === "basin") {
    weights = retainOnly(weights, new Set(["lowland-moated", "summit-crag"]));
  }

  // Narrow by explicit CastleSiteTerrain (§3.2 / §6.1).
  if (input.siteTerrain === "steep-hill" || input.siteTerrain === "cliff-crag") {
    delete weights["lowland-moated"];
  } else if (input.siteTerrain === "low-hill") {
    weights = retainOnly(weights, new Set(["spur-fort", "escarpment-edge", "river-bend", "lowland-moated"]));
  } else if (input.siteTerrain === "natural") {
    weights = retainOnly(weights, new Set(["lowland-moated", "escarpment-edge", "river-bend"]));
  }

  // Narrow by explicit FortApproachMode (§3.2 / §6.1, matches resolveCastleSiteTerrain).
  if (input.approachMode === "crag-viaduct") {
    weights = retainOnly(
      weights,
      new Set(["spur-fort", "ridge-crest", "summit-crag", "escarpment-edge", "coastal-headland"])
    );
  } else if (input.approachMode === "graded-ramp") {
    delete weights["lowland-moated"];
  } else if (
    input.approachMode === "barbican-moat" ||
    input.approachMode === "drawbridge-moat" ||
    input.approachMode === "stone-bridge-moat" ||
    input.approachMode === "barbican-flat"
  ) {
    weights = retainOnly(weights, new Set(["lowland-moated", "river-bend", "escarpment-edge"]));
  }

  const rng = makeRng(`${input.seed}:fort-terrain:archetype`);
  return drawWeightedArchetype(rng, weights);
}

export interface FortArchetypePlanInput {
  archetype: FortTerrainArchetype;
  seed: string;
  center: Point;
  townSpanMeters: number;
  /** Full map generation range (m) so macro ranges and valleys span the entire CE map without ending in flat edges. */
  rangeExtentMeters?: number;
  riverLines?: readonly Point[][];
  seaAzimuthRadians?: number;
  riverAzimuthRadians?: number;
  /** Combined height multiplier from `elevationRelief` and FMG biome band. */
  heightScale?: number;
}

export interface FortArchetypePlan {
  ops: FortTerrainOp[];
  erosion: FortTerrainErosionOptions;
  seedOffset: number;
}

function makeTransform(center: Point, angleRad: number, mirrorX: number, scale: number) {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const pt = (lx: number, ly: number): Point => {
    const sx = lx * mirrorX * scale;
    const sy = ly * scale;
    return [center[0] + sx * cos - sy * sin, center[1] + sx * sin + sy * cos];
  };
  const dir = (dx: number, dy: number): Point => {
    const sx = dx * mirrorX;
    const sy = dy;
    const len = Math.hypot(sx, sy) || 1;
    return [(sx * cos - sy * sin) / len, (sx * sin + sy * cos) / len];
  };
  return { pt, dir };
}

function buildSynthesizedRiverCourse(pt: (lx: number, ly: number) => Point, rng: ReturnType<typeof makeRng>): Point[] {
  const bow = rng.range(0.08, 0.14);
  return [pt(-0.55, 0.24), pt(-0.24, 0.17), pt(0, -bow), pt(0.24, 0.17), pt(0.55, 0.22)];
}

/**
 * The T-design plan a steep landform (steep-stronghold-relief §7.2) borrows until the stronghold blueprint replaces
 * this builder in the generation flow (H3).
 */
function legacyPlanArchetype(archetype: FortTerrainArchetype): FortTerrainArchetype {
  if (archetype === "cuesta-crest") return "escarpment-edge";
  if (archetype === "crag-and-tail" || archetype === "mesa" || archetype === "pinnacle") return "summit-crag";
  return archetype;
}

/**
 * Construct the procedural `FortTerrainOp[]` recipe and erosion settings for one of the 8 archetypes (§4.4),
 * calibrated to match standard relief bounds at `heightScale = 1` and incorporate river valleys.
 */
export function buildFortArchetypePlan(input: FortArchetypePlanInput): FortArchetypePlan {
  const rng = makeRng(`${input.seed}:fort-terrain:plan:${input.archetype}`);
  const hScale = input.heightScale ?? 1;
  const span = Math.max(800, input.townSpanMeters);
  const macroSpan = Math.max(span, Math.min(input.rangeExtentMeters ?? span, 3400));
  const mirrorX = rng() < 0.5 ? 1 : -1;
  const defaultAz = input.seaAzimuthRadians ?? input.riverAzimuthRadians ?? rng.range(0, Math.PI * 2);
  const orientation =
    input.archetype === "coastal-headland"
      ? defaultAz + rng.range(-0.25, 0.25)
      : input.archetype === "river-bend" && input.riverAzimuthRadians !== undefined
        ? input.riverAzimuthRadians + rng.range(-0.2, 0.2)
        : rng.range(0, Math.PI * 2);
  const { pt, dir } = makeTransform(input.center, orientation, mirrorX, span);
  const { pt: ptMacro } = makeTransform(input.center, orientation, mirrorX, macroSpan);
  const m = (v: number) => v * span;
  const mMacro = (v: number) => v * macroSpan;
  const z = (v: number) => v * hScale;

  const ops: FortTerrainOp[] = [];
  let erosion: FortTerrainErosionOptions = {
    hydroIterations: 3,
    hydroStrength: 0.55,
    maxIncisionPerIterMeters: Math.min(2.4, 1.5 * Math.max(1, hScale)),
    thermalIterations: 1,
    talusSlope: 1.45,
    thermalTransfer: 0.3
  };

  switch (legacyPlanArchetype(input.archetype)) {
    case "spur-fort": {
      const massifH = z(rng.range(36, 46));
      const spurH = z(rng.range(32, 42));
      ops.push(
        // Broad macro mountain massif across the full map behind the spur.
        {
          kind: "range",
          from: ptMacro(-0.52, -0.32),
          to: ptMacro(0.52, -0.24),
          heightMeters: massifH,
          widthMeters: mMacro(0.16),
          meander: 0.2
        },
        // Distant opposing hills across the valley so the outer map stays mountainous.
        {
          kind: "range",
          from: ptMacro(-0.5, 0.4),
          to: ptMacro(0.5, 0.36),
          heightMeters: massifH * 0.58,
          widthMeters: mMacro(0.15),
          meander: 0.22
        },
        // Prominent fortified spur jutting out into the valley.
        {
          kind: "range",
          from: pt(0, -0.35),
          to: pt(0.03, 0.14),
          heightMeters: spurH * 0.85,
          widthMeters: m(0.115),
          meander: 0.12,
          prominences: false
        },
        { kind: "hill", center: pt(0.02, 0.08), heightMeters: z(16), radiusMeters: m(0.1), jitter: 0.2 },
        // Deep flanking valleys carving the spur sides out to the outer map.
        {
          kind: "trough",
          from: ptMacro(-0.22, -0.14),
          to: ptMacro(-0.18, 0.52),
          depthMeters: z(22),
          widthMeters: m(0.11),
          meander: 0.16
        },
        {
          kind: "trough",
          from: ptMacro(0.22, -0.14),
          to: ptMacro(0.18, 0.52),
          depthMeters: z(22),
          widthMeters: m(0.11),
          meander: 0.16
        },
        {
          kind: "gorge",
          from: pt(-0.14, -0.16),
          to: pt(0.14, -0.16),
          depthMeters: z(13),
          widthMeters: m(0.055),
          wallSteepness: 1.8
        },
        { kind: "ridgeSharpen", exponent: 1.5, valleyFlatten: 0.28, thresholdRatio: 0.4 }
      );
      break;
    }
    case "summit-crag": {
      const peakH = z(rng.range(42, 54));
      const a0 = rng.range(0, (Math.PI * 2) / 3);
      const radPt = (a: number, r: number): Point => ptMacro(Math.cos(a) * r, Math.sin(a) * r);
      ops.push(
        // Outer mountain ring spanning the full map.
        {
          kind: "range",
          from: ptMacro(-0.52, -0.38),
          to: ptMacro(0.48, -0.32),
          heightMeters: z(28),
          widthMeters: mMacro(0.15),
          meander: 0.22
        },
        {
          kind: "range",
          from: ptMacro(-0.48, 0.36),
          to: ptMacro(0.52, 0.42),
          heightMeters: z(26),
          widthMeters: mMacro(0.15),
          meander: 0.22
        },
        // Central isolated crag summit and broad radiating buttresses.
        { kind: "hill", center: pt(0.02, -0.02), heightMeters: peakH, radiusMeters: m(0.13), jitter: 0.22 },
        {
          kind: "range",
          from: pt(0, 0),
          to: radPt(a0, 0.48),
          heightMeters: z(18),
          widthMeters: m(0.11),
          meander: 0.18,
          prominences: false
        },
        {
          kind: "range",
          from: pt(0, 0),
          to: radPt(a0 + 2.1, 0.48),
          heightMeters: z(16),
          widthMeters: m(0.105),
          meander: 0.18,
          prominences: false
        },
        {
          kind: "range",
          from: pt(0, 0),
          to: radPt(a0 + 4.2, 0.48),
          heightMeters: z(15),
          widthMeters: m(0.1),
          meander: 0.18,
          prominences: false
        },
        {
          kind: "trough",
          from: ptMacro(-0.5, 0.22),
          to: ptMacro(0.5, 0.24),
          depthMeters: z(20),
          widthMeters: m(0.11),
          meander: 0.18
        },
        {
          kind: "trough",
          from: ptMacro(-0.5, -0.24),
          to: ptMacro(0.5, -0.2),
          depthMeters: z(18),
          widthMeters: m(0.11),
          meander: 0.18
        },
        { kind: "ridgeSharpen", exponent: 1.6, valleyFlatten: 0.32, thresholdRatio: 0.38 }
      );
      erosion = { ...erosion, hydroIterations: 3, hydroStrength: 0.55, talusSlope: 1.55 };
      break;
    }
    case "ridge-crest": {
      const mainH = z(rng.range(40, 52));
      ops.push(
        // Sweeping main mountain spine across the entire map.
        {
          kind: "range",
          from: ptMacro(-0.54, -0.14),
          to: ptMacro(0.54, 0.1),
          heightMeters: mainH,
          widthMeters: m(0.13),
          meander: 0.2,
          prominenceIntervalMeters: mMacro(0.16)
        },
        // Secondary cross-ridge connecting into the distant uplands.
        {
          kind: "range",
          from: ptMacro(-0.36, 0.44),
          to: ptMacro(0.36, -0.42),
          heightMeters: mainH * 0.62,
          widthMeters: m(0.12),
          meander: 0.18,
          prominences: false
        },
        { kind: "hill", center: pt(-0.06, -0.01), heightMeters: z(14), radiusMeters: m(0.095), jitter: 0.2 },
        // Broad parallel valleys on both sides of the spine.
        {
          kind: "trough",
          from: ptMacro(-0.52, -0.26),
          to: ptMacro(0.52, -0.2),
          depthMeters: z(22),
          widthMeters: m(0.115),
          meander: 0.16
        },
        {
          kind: "trough",
          from: ptMacro(-0.52, 0.26),
          to: ptMacro(0.52, 0.22),
          depthMeters: z(22),
          widthMeters: m(0.115),
          meander: 0.16
        },
        {
          kind: "gorge",
          from: pt(0.14, -0.12),
          to: pt(0.14, 0.14),
          depthMeters: z(11),
          widthMeters: m(0.052),
          wallSteepness: 1.8
        },
        { kind: "ridgeSharpen", exponent: 1.55, valleyFlatten: 0.3, thresholdRatio: 0.4 }
      );
      erosion = { ...erosion, talusSlope: 1.55 };
      break;
    }
    case "mountain-pass": {
      const wallH = z(rng.range(46, 58));
      ops.push(
        // Twin full-map mountain walls flanking the pass.
        {
          kind: "range",
          from: ptMacro(-0.54, -0.28),
          to: ptMacro(0.54, -0.24),
          heightMeters: wallH,
          widthMeters: mMacro(0.15),
          meander: 0.18
        },
        {
          kind: "range",
          from: ptMacro(-0.54, 0.28),
          to: ptMacro(0.54, 0.26),
          heightMeters: wallH * 0.92,
          widthMeters: mMacro(0.15),
          meander: 0.18
        },
        // Central pass gorge cutting through the entire map.
        {
          kind: "gorge",
          from: ptMacro(-0.55, 0),
          to: ptMacro(0.55, 0.03),
          depthMeters: z(26),
          widthMeters: m(0.08),
          wallSteepness: 1.9,
          meander: 0.14
        },
        // Commanding mid-slope rock shelf overlooking the pass.
        { kind: "hill", center: pt(0, -0.11), heightMeters: z(26), radiusMeters: m(0.105), jitter: 0.2 },
        {
          kind: "trough",
          from: ptMacro(0.04, 0.5),
          to: pt(0.02, 0.04),
          depthMeters: z(14),
          widthMeters: m(0.095),
          meander: 0.14
        },
        { kind: "ridgeSharpen", exponent: 1.5, valleyFlatten: 0.28, thresholdRatio: 0.42 }
      );
      break;
    }
    case "river-bend": {
      const bluffH = z(rng.range(30, 40));
      const outerH = z(rng.range(34, 44));
      ops.push(
        // Outer canyon wall across the full map opposite the fort bank.
        {
          kind: "range",
          from: ptMacro(-0.54, 0.34),
          to: ptMacro(0.54, 0.28),
          heightMeters: outerH,
          widthMeters: mMacro(0.15),
          meander: 0.18
        },
        // Backland upland range behind the river-bend bluff.
        {
          kind: "range",
          from: ptMacro(-0.52, -0.36),
          to: ptMacro(0.52, -0.32),
          heightMeters: outerH * 0.72,
          widthMeters: mMacro(0.15),
          meander: 0.2
        },
        // Inner meander bluff commanding the river crossing.
        { kind: "hill", center: pt(0, -0.16), heightMeters: bluffH, radiusMeters: m(0.13), jitter: 0.22 },
        {
          kind: "trough",
          from: ptMacro(-0.24, -0.5),
          to: pt(-0.08, -0.02),
          depthMeters: z(13),
          widthMeters: m(0.09),
          meander: 0.16
        },
        {
          kind: "trough",
          from: ptMacro(0.26, -0.48),
          to: pt(0.1, 0),
          depthMeters: z(13),
          widthMeters: m(0.09),
          meander: 0.16
        }
      );
      if (!input.riverLines?.length) {
        const course = buildSynthesizedRiverCourse(ptMacro, rng);
        ops.push({
          kind: "trough",
          from: course[0],
          to: course[course.length - 1],
          points: course,
          depthMeters: z(20),
          widthMeters: m(0.1),
          monotonicDownstream: true
        });
      }
      ops.push({ kind: "ridgeSharpen", exponent: 1.4, valleyFlatten: 0.3, thresholdRatio: 0.44 });
      erosion = { ...erosion, talusSlope: 1.35 };
      break;
    }
    case "escarpment-edge": {
      const scarpH = z(rng.range(36, 48));
      const downhill = dir(1, 0);
      ops.push(
        // Full-map cuesta / fault escarpment dropping from the upland plateau to the lowland plain.
        {
          kind: "escarpment",
          origin: pt(0.06, 0),
          downhill,
          heightMeters: scarpH,
          cliffRunMeters: Math.max(22, m(0.026)),
          gentleRunMeters: mMacro(0.38),
          wobbleMeters: m(0.03)
        },
        // Rolling upland ridges behind the cliff rim across the full map.
        {
          kind: "range",
          from: ptMacro(-0.46, -0.46),
          to: ptMacro(-0.22, 0.46),
          heightMeters: z(20),
          widthMeters: mMacro(0.16),
          meander: 0.2
        },
        { kind: "hill", center: pt(-0.02, 0), heightMeters: z(14), radiusMeters: m(0.105), jitter: 0.2 },
        {
          kind: "trough",
          from: ptMacro(-0.34, -0.1),
          to: ptMacro(0.32, -0.14),
          depthMeters: z(17),
          widthMeters: m(0.085),
          meander: 0.14
        },
        {
          kind: "trough",
          from: ptMacro(-0.34, 0.1),
          to: ptMacro(0.32, 0.14),
          depthMeters: z(17),
          widthMeters: m(0.085),
          meander: 0.14
        }
      );
      erosion = { ...erosion, talusSlope: 1.55 };
      break;
    }
    case "coastal-headland": {
      const capeH = z(rng.range(34, 46));
      const seaward = dir(1, 0);
      ops.push(
        // Coastal headland ridge extending from the inland massif out to the sea cliff.
        {
          kind: "range",
          from: ptMacro(-0.52, 0),
          to: pt(0.18, 0.02),
          heightMeters: capeH,
          widthMeters: m(0.135),
          meander: 0.15
        },
        { kind: "hill", center: pt(0.06, 0), heightMeters: z(16), radiusMeters: m(0.11), jitter: 0.2 },
        {
          kind: "escarpment",
          origin: pt(0.18, 0),
          downhill: seaward,
          heightMeters: z(28),
          cliffRunMeters: Math.max(20, m(0.024)),
          gentleRunMeters: mMacro(0.32),
          wobbleMeters: m(0.026)
        },
        {
          kind: "gorge",
          from: pt(-0.14, -0.2),
          to: pt(-0.14, 0.2),
          depthMeters: z(15),
          widthMeters: m(0.058),
          wallSteepness: 1.8
        },
        {
          kind: "trough",
          from: ptMacro(-0.28, -0.38),
          to: ptMacro(0.34, -0.22),
          depthMeters: z(18),
          widthMeters: m(0.105),
          meander: 0.15
        },
        {
          kind: "trough",
          from: ptMacro(-0.28, 0.38),
          to: ptMacro(0.34, 0.22),
          depthMeters: z(18),
          widthMeters: m(0.105),
          meander: 0.15
        },
        { kind: "ridgeSharpen", exponent: 1.45, valleyFlatten: 0.28, thresholdRatio: 0.42 }
      );
      erosion = { ...erosion, talusSlope: 1.5 };
      break;
    }
    case "lowland-moated": {
      const ringH = z(rng.range(14, 22));
      const ringR = 0.42;
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + rng.range(-0.2, 0.2);
        const r = ringR + rng.range(-0.04, 0.04);
        ops.push({
          kind: "hill",
          center: ptMacro(Math.cos(a) * r, Math.sin(a) * r),
          heightMeters: ringH * rng.range(0.75, 1.15),
          radiusMeters: mMacro(0.16),
          jitter: 0.3
        });
      }
      ops.push(
        { kind: "hill", center: pt(0, 0), heightMeters: z(4), radiusMeters: m(0.12), jitter: 0.15 },
        {
          kind: "trough",
          from: ptMacro(-0.5, 0.14),
          to: ptMacro(0.5, -0.12),
          depthMeters: z(7),
          widthMeters: m(0.11),
          meander: 0.24
        },
        { kind: "smooth", iterations: 1, weight: 0.35 }
      );
      erosion = { ...erosion, hydroIterations: 2, hydroStrength: 0.35, thermalIterations: 2, talusSlope: 0.95 };
      break;
    }
  }

  // Carve valley troughs along actual document rivers with monotonic downstream floor (§4.5-1).
  if (input.riverLines?.length) {
    for (const line of input.riverLines) {
      if (line.length < 2) continue;
      ops.push({
        kind: "trough",
        from: line[0],
        to: line[line.length - 1],
        points: [...line],
        depthMeters: z(14),
        widthMeters: Math.max(70, m(0.08)),
        monotonicDownstream: true
      });
    }
  }

  return {
    ops,
    erosion,
    seedOffset: Math.floor(rng() * 0xffff)
  };
}

export interface FortStrongholdLatticesInput {
  seed: string;
  archetype: FortTerrainArchetype;
  center: Point;
  rangeExtentMeters: number;
  townExtentMeters: number;
  elevationRelief?: number;
  fmgScaleFactor?: number;
  riverLines?: readonly Point[][];
  seaPolygons?: readonly VectorPolygon[];
  seaAzimuthRadians?: number;
  riverAzimuthRadians?: number;
  /** True when overlaying onto existing FMG 17x17 low-frequency relief (§4.5-3). */
  fmgOverlay?: boolean;
  /** Extra coarse lattice span padding (m) for inland lattice origin shifts. */
  coarsePadMeters?: number;
}

export interface FortStrongholdLatticesOutput {
  archetype: FortTerrainArchetype;
  lattices: TwoTierFortTerrainResult;
  noiseParts: VectorReliefPart[];
  heightScale: number;
}

function clampGridTotalRelief(grid: FortHeightGrid, maxSpanMeters: number): void {
  const elev = grid.elevations;
  let minE = Infinity;
  let maxE = -Infinity;
  for (let i = 0; i < elev.length; i++) {
    if (elev[i] < minE) minE = elev[i];
    if (elev[i] > maxE) maxE = elev[i];
  }
  const span = maxE - minE;
  if (span > maxSpanMeters && span > 1e-6) {
    const k = maxSpanMeters / span;
    for (let i = 0; i < elev.length; i++) elev[i] = minE + (elev[i] - minE) * k;
  }
}

function shiftGridMin(grid: FortHeightGrid, targetMinMeters: number): void {
  const elev = grid.elevations;
  let minE = Infinity;
  for (let i = 0; i < elev.length; i++) {
    if (elev[i] < minE) minE = elev[i];
  }
  const shift = targetMinMeters - minE;
  if (Math.abs(shift) > 1e-6) {
    for (let i = 0; i < elev.length; i++) elev[i] += shift;
  }
}

function clampGridSeaPolygons(grid: FortHeightGrid, seaPolygons: VectorPolygon[]): void {
  if (!seaPolygons.length) return;
  for (let r = 0; r < grid.rows; r++) {
    const y = grid.origin[1] + r * grid.spacingMeters;
    for (let c = 0; c < grid.columns; c++) {
      const x = grid.origin[0] + c * grid.spacingMeters;
      if (containsRegion(seaPolygons, [x, y])) {
        const idx = r * grid.columns + c;
        if (grid.elevations[idx] > 0) grid.elevations[idx] = 0;
        else grid.elevations[idx] = Math.min(0, grid.elevations[idx]);
      }
    }
  }
}

/**
 * Generate the two-tier stronghold lattice parts and compliant high-frequency noise for an archetype,
 * applying `elevationRelief` scaling, `110 m` max relief clamp, river carving, and sea polygon clamping.
 */
export function buildFortStrongholdLattices(input: FortStrongholdLatticesInput): FortStrongholdLatticesOutput {
  const townSpanMeters = Math.min(input.rangeExtentMeters, Math.max(1200, input.townExtentMeters * 1.5));
  const reliefMult = 1 + (elevationReliefScale(input.elevationRelief) - 1) * 0.65;
  const heightScale = reliefMult * (input.fmgScaleFactor ?? 1);

  const plan = buildFortArchetypePlan({
    archetype: input.archetype,
    seed: input.seed,
    center: input.center,
    townSpanMeters,
    rangeExtentMeters: input.rangeExtentMeters,
    riverLines: input.riverLines,
    seaAzimuthRadians: input.seaAzimuthRadians,
    riverAzimuthRadians: input.riverAzimuthRadians,
    heightScale
  });

  const seaList = input.seaPolygons ? [...input.seaPolygons] : [];
  const lattices = buildTwoTierFortLattices({
    seed: `${input.seed}:${input.archetype}`,
    center: input.center,
    rangeExtentMeters: input.rangeExtentMeters,
    townExtentMeters: input.townExtentMeters,
    ops: plan.ops,
    erosion: plan.erosion,
    fineOnly: !!input.fmgOverlay,
    zeroMeanFine: !!input.fmgOverlay,
    coarsePadMeters: input.coarsePadMeters,
    postErode: grid => {
      clampGridTotalRelief(grid, FORT_STRONGHOLD_MAX_TOTAL_RELIEF_METERS);
      if (!input.fmgOverlay) shiftGridMin(grid, BASE_LAND_DATUM_METERS);
      if (seaList.length) clampGridSeaPolygons(grid, seaList);
    }
  });

  // High-frequency surface micro-detail kept strictly within terrainGeometry budgets (§4.6 / §8-1).
  const noiseParts: VectorReliefPart[] = [
    {
      kind: "noise",
      amplitudeMeters: input.archetype === "lowland-moated" ? 1.1 : 1.7,
      wavelengthMeters: 48,
      octaves: 2,
      seed: plan.seedOffset + 101
    }
  ];

  return {
    archetype: input.archetype,
    lattices,
    noiseParts,
    heightScale
  };
}
