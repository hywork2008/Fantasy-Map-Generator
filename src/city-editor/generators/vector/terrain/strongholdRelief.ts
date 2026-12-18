// The ground a stronghold blueprint asks for (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §7.4): a soft
// massif in the two-tier lattices under the castle, a valley at the foot hub, ranges behind, then the rock mass of
// the blueprint taken over it by `max`. No total-relief clamp and no damping of the relief multiplier (§5.3).

import { makeRng } from "@/city-editor/generators/prng";
import { partHeightAt } from "@/city-editor/generators/terrainField/parts";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import type { FortReliefClass, FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { PointTerrainPart } from "@/city-editor/types/terrain";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRelief, VectorReliefPart, VectorReliefRockMassPart } from "@/city-editor/types/vector/relief";
import { buildTwoTierFortLattices, type FortHeightGrid, type FortTerrainOp, sampleLatticeHeight } from "./fortTerrain";
import {
  buildStrongholdBlueprint,
  CLIFF_TALUS_SHARE,
  FORT_RELIEF_CLASS_SPECS,
  resolveFortReliefClass,
  STRONGHOLD_ROCK_ID,
  type StrongholdBlueprint
} from "./strongholdBlueprint";

/** Level of the lowest land the massif is shifted to, as the T design's lattices. */
const LAND_DATUM_METERS = 2;
/** Width of the ground each way up keeps. */
const ACCESS_WIDTH_METERS = 10;
/** Landforms whose mount stands steeper than its class: a lone crag, a tower of rock, a table among cliffs. */
const COMPACT_MOUNT: Partial<Record<FortTerrainArchetype, number>> = { pinnacle: 0.5, "summit-crag": 0.6, mesa: 0.6 };
/** Heights of the ranges behind the castle and across the valley, as shares of the rise. */
const RANGE_SHARES: Record<FortReliefClass, [[number, number], [number, number]]> = {
  hill: [
    [0.4, 0.7],
    [0.2, 0.4]
  ],
  upland: [
    [0.6, 0.85],
    [0.3, 0.5]
  ],
  mountain: [
    [0.6, 0.85],
    [0.3, 0.5]
  ]
};
/** How far the soft ground under the brow may stand over the cliff's foot before the massif is rebuilt lower. */
const MASSIF_TOLERANCE_METERS = 3;
/** Width a soft range takes per metre of its height: its flanks stay near 30°, leaving the steep ground to the rock. */
const RANGE_WIDTH_PER_METER = 1.2;

export interface StrongholdReliefInput {
  seed: string;
  archetype: FortTerrainArchetype;
  /** `fortRelief`; unset or `auto` draws by the landform (§5.1). */
  reliefClass?: FortReliefClass | "auto";
  hub: Point;
  townExtentMeters: number;
  rangeExtentMeters: number;
  castleRadiusMeters: number;
  multiWard?: boolean;
  elevationRelief?: number;
  seaPolygons?: readonly VectorPolygon[];
  riverLines?: readonly Point[][];
  /** The rivers' water surfaces (`StrongholdBlueprintInput.riverPolygons`). */
  riverPolygons?: readonly VectorPolygon[];
  /** The roads already laid, which the castle keeps clear of (`StrongholdBlueprintInput.roadLines`). */
  roadLines?: readonly Point[][];
  /**
   * Parts the stronghold stands on, kept first in the relief: an `elevationPreset`'s macro form, or an FMG city's
   * 17x17 lattice (§10.2). Their height is read by `baseHeightAt` (this module cannot import the relief composer).
   */
  baseParts?: readonly VectorReliefPart[];
  baseHeightAt?: (p: Point) => number;
  /**
   * Over an FMG city's own heights (§10.2): the massif is a zero-mean residual in the fine lattice alone, tapered to
   * nothing at its edge, so the map's heights stay the band the town lies in.
   */
  overlay?: boolean;
}

export interface StrongholdReliefResult {
  relief: VectorRelief;
  blueprint: StrongholdBlueprint;
  /** Ground at the hub, and so the level every blueprint rise is measured from. */
  hubMeters: number;
  summitMeters: number;
  computeMs: number;
  totalJsonChars: number;
}

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

const at = (p: Point, bearing: number, d: number): Point => [
  p[0] + Math.cos(bearing) * d,
  p[1] + Math.sin(bearing) * d
];

/** Height over the hub the soft ground may reach under the brow: the summit less the cliff and its talus. */
function massifTarget(b: StrongholdBlueprint): number {
  return Math.max(0, b.summitRise - b.cliffMeters / (1 - CLIFF_TALUS_SHARE) - 5);
}

/**
 * The massif under the blueprint: the castle's mount (`mountMeters` high), the tail's shoulder, ranges behind and
 * across the valley.
 */
function massifOps(
  b: StrongholdBlueprint,
  seed: string,
  riverLines: readonly Point[][],
  mountMeters: number
): FortTerrainOp[] {
  const rng = makeRng(`${seed}:stronghold-massif`),
    spec = FORT_RELIEF_CLASS_SPECS[b.reliefClass],
    distance = Math.hypot(b.castlePoint[0] - b.hub[0], b.castlePoint[1] - b.hub[1]),
    away = Math.atan2(b.castlePoint[1] - b.hub[1], b.castlePoint[0] - b.hub[0]),
    base = Math.min(spec.massifMax, massifTarget(b)),
    ops: FortTerrainOp[] = [];
  if (mountMeters > 0.5)
    ops.push({
      kind: "hill",
      center: b.castlePoint,
      heightMeters: mountMeters,
      // The class sets how steep its flanks are; the cliffs are the rock's.
      radiusMeters: Math.max(
        60,
        Math.max(distance * 0.45, base * spec.massifRadiusPerMeter) * (COMPACT_MOUNT[b.archetype] ?? 1)
      ),
      jitter: 0.25
    });
  // Natural approach spur along `accessBearing` (redesign §4.3): a gentle ridge shoulder instead of a pre-carved ramp.
  if (base > 2) {
    const spurReach = Math.min(Math.max(distance * 0.85, 160), Math.max(140, b.summitRise * 1.8));
    ops.push({
      kind: "range",
      from: b.castlePoint,
      to: at(b.castlePoint, b.accessBearing, spurReach),
      heightMeters: Math.min(base * 0.65, b.summitRise * 0.38),
      widthMeters: 85,
      meander: 0.12,
      prominences: false
    });
  }
  {
    // Ranges behind the castle, and lower ones across the valley, so the foot hub lies in a valley among heights; a
    // lowland moat's plain only rolls. A way up that leaves away from the hub runs where the range behind would
    // stand, so that range is left out.
    const lowland = b.archetype === "lowland-moated",
      [behindShare, acrossShare] = RANGE_SHARES[b.reliefClass],
      behind = at(b.castlePoint, away, distance * 0.8),
      across = at(b.hub, away + Math.PI, distance * 1.3),
      side = away + Math.PI / 2,
      tailAway = Math.abs(Math.atan2(Math.sin(b.accessBearing - away), Math.cos(b.accessBearing - away))) < Math.PI / 2,
      behindHeight = lowland
        ? rng.range(6, 14)
        : Math.min(spec.massifMax, b.summitRise * rng.range(behindShare[0], behindShare[1])),
      acrossHeight = lowland
        ? rng.range(4, 10)
        : Math.min(spec.massifMax, b.summitRise * rng.range(acrossShare[0], acrossShare[1]));
    if (!tailAway)
      ops.push({
        kind: "range",
        from: at(behind, side, distance * 1.2),
        to: at(behind, side + Math.PI, distance * 1.2),
        heightMeters: behindHeight,
        widthMeters: Math.max(90, behindHeight * RANGE_WIDTH_PER_METER),
        meander: 0.22
      });
    ops.push({
      kind: "range",
      from: at(across, side, distance * 1.4),
      to: at(across, side + Math.PI, distance * 1.4),
      heightMeters: acrossHeight,
      widthMeters: Math.max(90, acrossHeight * RANGE_WIDTH_PER_METER),
      meander: 0.22
    });
  }
  // The rivers' troughs come after the smoothing, which would lift their beds again where a range crosses them.
  ops.push({ kind: "smooth", iterations: 1, weight: 0.3 });
  for (const line of riverLines)
    if (line.length >= 2)
      ops.push({
        kind: "trough",
        from: line[0],
        to: line[line.length - 1],
        points: [...line],
        depthMeters: 12,
        widthMeters: 80,
        monotonicDownstream: true
      });
  return ops;
}

function shiftGridMin(grid: FortHeightGrid, target: number): void {
  let low = Infinity;
  for (const e of grid.elevations) low = Math.min(low, e);
  if (Number.isFinite(low)) for (let i = 0; i < grid.elevations.length; i++) grid.elevations[i] += target - low;
}

function clampSea(grid: FortHeightGrid, sea: VectorPolygon[]): void {
  if (!sea.length) return;
  for (let r = 0; r < grid.rows; r++)
    for (let c = 0; c < grid.columns; c++) {
      const p: Point = [grid.origin[0] + c * grid.spacingMeters, grid.origin[1] + r * grid.spacingMeters];
      const i = r * grid.columns + c;
      if (containsRegion(sea, p)) grid.elevations[i] = Math.min(0, grid.elevations[i]);
    }
}

/** Build the stronghold's ground from its blueprint (§7.1 steps 3–6). */
export function buildStrongholdRelief(input: StrongholdReliefInput): StrongholdReliefResult {
  const started = performance.now(),
    reliefClass = resolveFortReliefClass(input.seed, input.archetype, input.reliefClass),
    sea = [...(input.seaPolygons ?? [])],
    rivers = input.riverLines ?? [],
    blueprint = buildStrongholdBlueprint({ ...input, reliefClass });
  const seed = hashSeed(`stronghold-relief:${input.seed}`),
    noise: VectorReliefPart = {
      kind: "noise",
      amplitudeMeters: 1.4,
      wavelengthMeters: 48,
      octaves: 2,
      seed: seed + 101
    };
  const build = (mountMeters: number) => {
    const lattices = buildTwoTierFortLattices({
      seed: `${input.seed}:stronghold:${input.archetype}`,
      center: blueprint.castlePoint,
      rangeExtentMeters: input.rangeExtentMeters,
      townExtentMeters: input.townExtentMeters,
      ops: massifOps(blueprint, input.seed, rivers, mountMeters),
      erosion: {
        hydroIterations: 2,
        hydroStrength: 0.45,
        maxIncisionPerIterMeters: 2,
        thermalIterations: 1,
        talusSlope: 1.2,
        thermalTransfer: 0.3
      },
      ...(input.overlay ? { fineOnly: true, zeroMeanFine: true } : {}),
      postErode: grid => {
        if (!input.overlay) shiftGridMin(grid, LAND_DATUM_METERS);
        clampSea(grid, sea);
      }
    });
    const own: VectorReliefPart[] = [...lattices.parts, noise],
      soft: VectorReliefPart[] = [...(input.baseParts ?? []), ...own],
      ground = (p: Point) => (input.baseHeightAt?.(p) ?? 0) + own.reduce((sum, part) => sum + softHeight(part, p), 0),
      hub = ground(blueprint.hub);
    return { soft, hub, overBrow: Math.max(...blueprint.brow.map(p => ground(p) - hub)) };
  };
  // The other ops (the tail's shoulder, ranges, erosion) add to the mount under the brow; where they lift it past the
  // cliff's foot, build once more with the mount lowered by the excess.
  const target = massifTarget(blueprint),
    mount = Math.min(FORT_RELIEF_CLASS_SPECS[blueprint.reliefClass].massifMax, target);
  let built = build(mount);
  const excess = built.overBrow - target;
  if (excess > MASSIF_TOLERANCE_METERS && mount > 0.5) built = build(Math.max(0, mount - excess * 1.1));
  const { soft } = built,
    hubMeters = built.hub,
    summitMeters = hubMeters + blueprint.summitRise;
  const rock: VectorReliefRockMassPart = {
    kind: "rock-mass",
    id: STRONGHOLD_ROCK_ID,
    brow: blueprint.brow,
    summitMeters,
    ...(blueprint.terraces.length
      ? {
          terraces: blueprint.terraces.map(t => ({
            brow: t.brow,
            levelMeters: hubMeters + t.levelMeters,
            ...(t.face ? { face: t.face } : {})
          }))
        }
      : {}),
    faces: blueprint.faces,
    // Only the terraces fall by the default face: as the flanks of the spur the way up runs down.
    defaultFace: { kind: "steep", slopeDegrees: FORT_RELIEF_CLASS_SPECS[blueprint.reliefClass].spurFlankDegrees },
    accessBearing: blueprint.accessBearing,
    ...(blueprint.spurs.length
      ? {
          spurs: blueprint.spurs.map(sp => ({
            line: sp.line,
            startMeters: hubMeters + sp.startRise,
            gradePercent: sp.gradePercent,
            crestWidthMeters: sp.crestWidthMeters,
            flankDegrees: sp.flankDegrees
          }))
        }
      : {}),
    ...(blueprint.crown ? { crown: blueprint.crown } : {}),
    ...(blueprint.access.length
      ? {
          access: blueprint.access.map(a => ({
            line: a.line,
            widthMeters: ACCESS_WIDTH_METERS,
            gradePercent: a.gradePercent,
            startMeters: hubMeters + a.startRise,
            sideDegrees: FORT_RELIEF_CLASS_SPECS[blueprint.reliefClass].spurFlankDegrees
          }))
        }
      : {}),
    ...(blueprint.archetype === "lowland-moated"
      ? {}
      : {
          roughness: {
            browMeters: blueprint.reliefClass === "hill" ? 1.5 : 2.5,
            faceMeters: blueprint.reliefClass === "mountain" ? 4 : 2.5,
            seed: seed + 7
          }
        })
  };
  const relief: VectorRelief = { version: 1, source: "settings", seed, parts: [...soft, rock], earthworks: [] };
  return {
    relief,
    blueprint,
    hubMeters,
    summitMeters,
    computeMs: performance.now() - started,
    totalJsonChars: JSON.stringify(relief).length
  };
}

/** Additive height of the soft parts (lattices and noise), read as `relief.ts` reads them. */
function softHeight(part: VectorReliefPart, p: Point): number {
  return part.kind === "lattice" ? sampleLatticeHeight(part, p) : partHeightAt(part as PointTerrainPart, p);
}
