// The stronghold blueprint (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §5, §7.3): where the castle stands,
// how high over its foot hub, which sides fall as cliffs and where the way up comes in, all decided before the ground
// is built so the ground can be made to fit them.

import { segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type { FortReliefClass, FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRockFace } from "@/city-editor/types/vector/relief";

/** Id of the rock mass a stronghold's castle stands on (`buildStrongholdRelief`). */
export const STRONGHOLD_ROCK_ID = "fort:stronghold-rock";
/** Grade of the ramp from the summit's brow down onto the lower ward (a flight of steps). */
const WARD_RAMP_GRADE = 0.35;
/** Length of a switchback's leg (§8.2). */
const SWITCHBACK_LEG_METERS = 100;
/** The most a switchback's leg turns from the way's bearing. */
const SWITCHBACK_MAX_DEGREES = 75;
/** How far short of the town's square's edge a way up keeps. */
const SWITCHBACK_EDGE_METERS = 30;
/**
 * Between two legs a switchback runs this far straight down the bearing: a landing that keeps the legs apart at the
 * turn, so the cut of one leg does not undercut the other (the two would meet at a sharp hairpin, a step of the
 * grade times twice the distance from the apex).
 */
const SWITCHBACK_LANDING_METERS = 30;
/** Room between the castle's precinct and a road: the gate's approach ground and the road's half width. */
const ROAD_CLEARANCE_METERS = 50;
/** Height a cart road climbs from the foot hub to the castle's lowest gate at most (§8.3). */
export const CART_LEG_MAX_RISE_METERS = 160;
/** Height pack tracks and stairs climb from the castle's lowest gate to its summit at most (§8.3). */
export const FOOT_LEG_MAX_RISE_METERS = 160;
/** The rise no relief multiplier may take a stronghold past (§5.2). */
export const STRONGHOLD_MAX_RISE_METERS = 400;
/** Clearance of the brow from non-river water (the CS wall-water rule with a margin). */
const WATER_CLEARANCE_METERS = 6;
/** The brow stands this far outside the castle's radius: room for the curtain's footing (§7.3). */
const BROW_MARGIN_METERS = 6;
/** Stepped castle's summit brow margin (stepped castle §9.1). */
const STEPPED_BROW_MARGIN_METERS = 4;
/** Stepped castle's summit share of the full curtain area (stepped castle §6.2, §9.1: 10–25%). */
const STEPPED_SUMMIT_AREA_SHARE = 0.22;
/** Minimum radius of a stepped castle's summit precinct before its brow margin (at least 250 m² court + walls). */
const STEPPED_SUMMIT_MIN_RADIUS_METERS = 15;
/** Minimum clearance of the stepped castle's lowest gate site from the town square's edge (stepped castle §8.2). */
const GATE_EDGE_MARGIN_METERS = 60;
const BROW_POINTS = 40;
/** A hill's sides within this of the way up's bearing fall by a bank rather than a cliff. */
const HILL_BANK_DEGREES = 100;
/** Share of a steep side's drop that is scree below its rock pitch on an upland or mountain mass. */
const STEEP_SIDE_TALUS_SHARE = 0.5;
/**
 * Rock bands of a stepped stronghold's cliffs (stepped castle §9.1): the tallest single pitch per class and the ledge
 * below each, so a tall crag stands as bands and ledges (Hochosterwitz) rather than one wall from summit to scree.
 */
const CLIFF_BAND_METERS: Readonly<Record<FortReliefClass, number>> = { hill: 14, upland: 26, mountain: 38 };
const CLIFF_LEDGE_RUN_METERS: Readonly<Record<FortReliefClass, number>> = { hill: 6, upland: 9, mountain: 12 };
/** A stepped stronghold's rounded crown: its share of the rise, its bounds, and the slope it steepens to. */
const CROWN_RISE_SHARE = 0.1;
const CROWN_MIN_METERS = 3;
const CROWN_MAX_METERS = 24;
const CROWN_END_DEGREES = 32;
/** Past a cliff the crown is only this wide, so the cliff starts just outside the brow (castle scarp §6.1). */
const CROWN_CLIFF_RUN_METERS = 6;
/**
 * Natural spurs down the way up and the opposite side (`StrongholdBlueprint.spurs`): the crest's fall per class, the
 * width its top is rounded over, and the most its sides' faces are steepened to so the spur, not a cone of the face,
 * carries the slope. Spurs leave a side whose face is already this steep (a mesa's) alone.
 */
const SPUR_CREST_DEGREES: Readonly<Record<FortReliefClass, number>> = { hill: 12, upland: 16, mountain: 20 };
const SPUR_CREST_WIDTH_METERS: Readonly<Record<FortReliefClass, number>> = { hill: 10, upland: 14, mountain: 18 };
const SPUR_SIDE_MAX_DEGREES = 45;
/** The spur's root stands this far inside the brow, so nothing is left between the summit and the crest. */
const SPUR_ROOT_INSET_METERS = 2;
/** The spur's start stands this far under the summit (or the lower ward), under the crown's first fall. */
const SPUR_START_DROP_METERS = 2;
/** The spur down the way up meets the ground this far short of the foot hub (its plan warp included). */
const SPUR_HUB_MARGIN_METERS = 90;
/** Share of a spur's length each of its inner points wanders aside by at most, and how many there are. */
const SPUR_BEND_SHARE = 0.07;
const SPUR_BENDS = 3;
/** Share of a cliff's drop its talus takes (`talusDropShare`). */
export const CLIFF_TALUS_SHARE = 0.2;

export interface FortReliefClassSpec {
  /** `castleRiseMeters` at relief ×1. */
  rise: [number, number];
  /** The tallest cliff at relief ×1. */
  cliff: [number, number];
  /** The cliff's share of the rise, drawn and then held inside `cliff`: what the rock carries, the massif the rest. */
  cliffShare: [number, number];
  /** Distance from the foot hub to the castle. */
  distance: [number, number];
  /** Fall of the way up (the tail the roads wind up in H4), as a fraction. */
  tailGrade: number;
  /**
   * How far below the summit the castle's lowest gate (its gate ward) is expected; 0 keeps it by the summit. Only sizes
   * the run the castle's tiers take down the way up; no terrace is built there (redesign N2).
   */
  gateDrop: [number, number];
  /** A cliff's batter. */
  batterDegrees: number;
  /** Flanks of the spur the way up runs down (`sideDegrees` of the rock mass's access). */
  spurFlankDegrees: number;
  /** Radius the castle's soft mount takes per metre of its height: smaller is steeper. */
  massifRadiusPerMeter: number;
  /** Highest span the soft massif may take (§5.1). */
  massifMax: number;
}

export const FORT_RELIEF_CLASS_SPECS: Readonly<Record<FortReliefClass, FortReliefClassSpec>> = {
  hill: {
    rise: [25, 70],
    cliff: [8, 30],
    cliffShare: [0.3, 0.6],
    distance: [120, 250],
    // A cart road climbs a hill's ramp; a mule track an upland's; a mountain's is a walk with flights of stairs (§8.1).
    tailGrade: 0.1,
    gateDrop: [0, 0],
    batterDegrees: 70,
    spurFlankDegrees: 44,
    massifRadiusPerMeter: 2.2,
    massifMax: 160
  },
  upland: {
    rise: [70, 160],
    cliff: [30, 100],
    cliffShare: [0.35, 0.65],
    distance: [200, 400],
    tailGrade: 0.18,
    gateDrop: [10, 30],
    batterDegrees: 78,
    spurFlankDegrees: 33,
    massifRadiusPerMeter: 2,
    massifMax: 320
  },
  mountain: {
    rise: [150, 320],
    cliff: [80, 220],
    cliffShare: [0.4, 0.65],
    distance: [280, 500],
    tailGrade: 0.28,
    gateDrop: [20, 60],
    batterDegrees: 83,
    spurFlankDegrees: 36,
    massifRadiusPerMeter: 1.5,
    massifMax: 600
  }
};

/** Default relief class weights per landform (§7.2): hill / upland / mountain. */
const CLASS_WEIGHTS: Readonly<Record<FortTerrainArchetype, [number, number, number]>> = {
  "spur-fort": [20, 55, 25],
  "summit-crag": [10, 45, 45],
  "ridge-crest": [10, 50, 40],
  "mountain-pass": [0, 50, 50],
  "river-bend": [30, 55, 15],
  "escarpment-edge": [25, 50, 25],
  "coastal-headland": [25, 50, 25],
  "lowland-moated": [100, 0, 0],
  "crag-and-tail": [20, 60, 20],
  "cuesta-crest": [0, 40, 60],
  mesa: [20, 60, 20],
  pinnacle: [0, 30, 70]
};

/** The relief class a landform takes: the one asked for, else drawn by the landform's weights. */
export function resolveFortReliefClass(
  seed: string,
  archetype: FortTerrainArchetype,
  asked?: FortReliefClass | "auto"
): FortReliefClass {
  if (archetype === "lowland-moated") return "hill";
  if (asked && asked !== "auto") return asked;
  const weights = CLASS_WEIGHTS[archetype];
  let pick = makeRng(`${seed}:fort-relief-class:${archetype}`)() * (weights[0] + weights[1] + weights[2]);
  for (const [i, cls] of (["hill", "upland", "mountain"] as const).entries()) {
    pick -= weights[i];
    if (pick <= 0) return cls;
  }
  return "upland";
}

export interface StrongholdTerrace {
  role: "lower-ward";
  brow: Point[];
  levelMeters: number;
  /** How it falls where the summit's faces do not cover it; unset falls as the spur's flanks. */
  face?: VectorRockFace;
}

/** A natural spur the rock mass carries down from its brow (`VectorReliefRockMassPart.spurs`). */
export interface StrongholdSpur {
  line: Point[];
  /** Level relative to the hub at the line's first point. */
  startRise: number;
  gradePercent: number;
  crestWidthMeters: number;
  flankDegrees: number;
}

export interface StrongholdAccessLine {
  line: Point[];
  /** Level relative to the hub at the line's first point. */
  startRise: number;
  gradePercent: number;
}

/**
 * Where and how the stronghold stands, every level relative to the foot hub's ground (`summitRise`, terraces'
 * `levelMeters`, access `startRise`): the ground is built under it in `buildStrongholdRelief`.
 */
export interface StrongholdBlueprint {
  archetype: FortTerrainArchetype;
  reliefClass: FortReliefClass;
  hub: Point;
  castlePoint: Point;
  castleRadiusMeters: number;
  /** Summit over the hub (`castleRiseMeters`). */
  summitRise: number;
  /** The tallest cliff asked of the rock; the soft massif carries the rest of the rise. */
  cliffMeters: number;
  /** True when the relief multiplier asked for more rise than the caps allow (`fort-relief-capped`). */
  capped: boolean;
  /** The rise the class and the relief multiplier asked for, before the caps (`summitRise` where not capped). */
  askedRise: number;
  brow: Point[];
  faces: { from: number; to: number; face: VectorRockFace }[];
  terraces: StrongholdTerrace[];
  access: StrongholdAccessLine[];
  /** Ridges down the way up and the opposite side, where the brow does not fall by cliffs. */
  spurs: StrongholdSpur[];
  accessBearing: number;
  /** The rounded crown past the summit's brow (stepped castle §9.1); absent on a mesa or a lowland mound. */
  crown?: { dropMeters: number; runMeters: number; cliffRunMeters?: number };
  /** Whether every placement rule held; false when the best placement found still broke one. */
  feasible: boolean;
}

export interface StrongholdBlueprintInput {
  seed: string;
  archetype: FortTerrainArchetype;
  reliefClass: FortReliefClass;
  hub: Point;
  townExtentMeters: number;
  rangeExtentMeters: number;
  castleRadiusMeters: number;
  multiWard?: boolean;
  /** `elevationRelief` (1–8). */
  elevationRelief?: number;
  seaPolygons?: readonly VectorPolygon[];
  riverLines?: readonly Point[][];
  /** The rivers' water surfaces, which the castle keeps clear of as it does of their lines (an FMG river is wide). */
  riverPolygons?: readonly VectorPolygon[];
  /** The roads already laid: the castle keeps its precinct and its gate's approach ground off them. */
  roadLines?: readonly Point[][];
  /** Optional upper bound on how far the foothill hub may stand from the castle (m). */
  maxFoothillDistanceMeters?: number;
}

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const at = (p: Point, bearing: number, d: number): Point => [
  p[0] + Math.cos(bearing) * d,
  p[1] + Math.sin(bearing) * d
];

/** Elongation of the brow along its axis, and the axis relative to the way up. */
function browShape(archetype: FortTerrainArchetype): { stretch: number; axis: number; scale: number } {
  switch (archetype) {
    case "ridge-crest":
      return { stretch: 1.0, axis: 0, scale: 1 };
    case "spur-fort":
      return { stretch: 0.6, axis: 0, scale: 1 };
    case "crag-and-tail":
      return { stretch: 0.4, axis: 0, scale: 1 };
    case "cuesta-crest":
      return { stretch: 0.5, axis: Math.PI / 2, scale: 1 };
    case "mesa":
      // The castle fills the mesa's top: no wide table round it (castle scarp §6.4).
      return { stretch: 0.3, axis: Math.PI / 2, scale: 1 };
    case "pinnacle":
      return { stretch: 0, axis: 0, scale: 1 };
    default:
      return { stretch: 0.25, axis: Math.PI / 2, scale: 1 };
  }
}

/**
 * The face of the brow seen at bearing `theta` from the castle: by the way up (`access`), the hub and the water the
 * landform turns its cliffs to (§7.2), while keeping natural slopes (20–38°) on the approach and opposite/flank faces
 * where stepped tiers descend the mountain (stepped castle §9.1).
 */
function faceAt(
  archetype: FortTerrainArchetype,
  theta: number,
  access: number,
  hub: number,
  water: number | undefined,
  cliff: VectorRockFace,
  tailRun: number,
  /** The sheer wall a landform's defining scarp keeps (a scarp, a sea or river cliff, a mesa, a needle). */
  sheer: VectorRockFace = cliff
): VectorRockFace {
  const a = angleDiff(theta, access),
    h = angleDiff(theta, hub),
    w = water === undefined ? h : angleDiff(theta, water);
  const steep = (deg: number): VectorRockFace => ({ kind: "steep", slopeDegrees: deg });
  switch (archetype) {
    case "spur-fort":
      return a <= 45 * DEG || a >= 150 * DEG ? steep(32) : cliff;
    case "summit-crag":
      return a <= 35 * DEG || a >= 145 * DEG ? steep(32) : cliff;
    case "ridge-crest":
      return a <= 40 * DEG || a >= 140 * DEG ? steep(30) : cliff;
    case "mountain-pass":
      return h <= 75 * DEG ? cliff : a <= 40 * DEG || a >= 140 * DEG ? steep(30) : steep(45);
    case "river-bend":
      return w <= 90 * DEG ? sheer : a <= 40 * DEG || a >= 145 * DEG ? steep(32) : steep(50);
    case "escarpment-edge":
      return h <= 90 * DEG ? sheer : a <= 50 * DEG ? { kind: "slope", runMeters: tailRun } : steep(36);
    case "coastal-headland":
      return w <= 120 * DEG ? sheer : a <= 40 * DEG ? steep(32) : steep(50);
    case "crag-and-tail":
      return a <= 50 * DEG ? { kind: "slope", runMeters: tailRun } : a >= 150 * DEG ? steep(34) : cliff;
    case "cuesta-crest":
      return a >= 110 * DEG ? sheer : a <= 60 * DEG ? { kind: "slope", runMeters: tailRun } : steep(36);
    case "mesa":
      return a <= 15 * DEG ? steep(50) : sheer;
    case "pinnacle":
      return a <= 25 * DEG ? steep(36) : sheer;
    case "lowland-moated":
      return { kind: "slope", runMeters: 40 };
  }
}

function rect(center: Point, bearing: number, length: number, width: number): Point[] {
  const ux = Math.cos(bearing),
    uy = Math.sin(bearing),
    hl = length / 2,
    hw = width / 2;
  return [
    [center[0] - ux * hl + uy * hw, center[1] - uy * hl - ux * hw],
    [center[0] + ux * hl + uy * hw, center[1] + uy * hl - ux * hw],
    [center[0] + ux * hl - uy * hw, center[1] + uy * hl + ux * hw],
    [center[0] - ux * hl - uy * hw, center[1] - uy * hl + ux * hw]
  ];
}

function nearWater(p: Point, clearance: number, sea: readonly VectorPolygon[], rivers: readonly Point[][]): boolean {
  if (sea.length && containsRegion(sea as VectorPolygon[], p)) return true;
  for (const poly of sea)
    for (const ring of [poly.outer, ...poly.holes])
      for (let i = 0; i < ring.length; i++)
        if (pointSegmentDistance(p, ring[i], ring[(i + 1) % ring.length]) < clearance) return true;
  for (const line of rivers)
    for (let i = 1; i < line.length; i++) if (pointSegmentDistance(p, line[i - 1], line[i]) < clearance) return true;
  return false;
}

/** How far a way may run from `p` along `bearing` and stay on the town's square, a margin short of its edge. */
function roomAlong(p: Point, bearing: number, townHalf: number): number {
  const edge = townHalf - SWITCHBACK_EDGE_METERS,
    c = Math.cos(bearing),
    s = Math.sin(bearing);
  let room = Infinity;
  if (Math.abs(c) > 1e-9) room = Math.min(room, ((c > 0 ? edge : -edge) - p[0]) / c);
  if (Math.abs(s) > 1e-9) room = Math.min(room, ((s > 0 ? edge : -edge) - p[1]) / s);
  return Math.max(0, room);
}

/**
 * A way of `run` metres from `start` down `bearing`: straight where `room` holds it, else legs of
 * `SWITCHBACK_LEG_METERS` turned to either side of the bearing alternately, as far as makes their progress down it
 * the room there is (at most `SWITCHBACK_MAX_DEGREES`). The first leg is half as long, so the legs swing about the axis;
 * a landing down the bearing joins each leg to the next.
 */
export function switchbackLine(start: Point, bearing: number, run: number, room: number): Point[] {
  if (run <= room + 1e-6) return [start, at(start, bearing, run)];
  const turn = Math.min(SWITCHBACK_MAX_DEGREES * DEG, Math.acos(Math.max(0, room) / run)),
    line: Point[] = [start];
  let left = run,
    leg = SWITCHBACK_LEG_METERS / 2,
    side = 1,
    p = start;
  while (left > 1e-6) {
    const length = Math.min(leg, left);
    p = at(p, bearing + side * turn, length);
    line.push(p);
    left -= length;
    side = -side;
    leg = SWITCHBACK_LEG_METERS;
    if (left > 1e-6) {
      const landing = Math.min(SWITCHBACK_LANDING_METERS, left);
      p = at(p, bearing, landing);
      line.push(p);
      left -= landing;
    }
  }
  return line;
}

function crossesRiver(a: Point, b: Point, rivers: readonly Point[][]): boolean {
  return rivers.some(line => line.some((p, i) => i > 0 && segmentsIntersect(a, b, line[i - 1], p)));
}

function crossesWaterPolygons(a: Point, b: Point, water: readonly VectorPolygon[]): boolean {
  return water.some(poly =>
    [poly.outer, ...poly.holes].some(ring =>
      ring.some((p, i) => segmentsIntersect(a, b, p, ring[(i + 1) % ring.length]))
    )
  );
}

/** The bearing from `from` toward the nearest point of the water, if there is any. */
function waterBearing(from: Point, sea: readonly VectorPolygon[], rivers: readonly Point[][]): number | undefined {
  let best = Infinity,
    bearing: number | undefined;
  const consider = (a: Point, b: Point) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      len2 = dx * dx + dy * dy,
      t = len2 ? Math.max(0, Math.min(1, ((from[0] - a[0]) * dx + (from[1] - a[1]) * dy) / len2)) : 0,
      q: Point = [a[0] + dx * t, a[1] + dy * t],
      d = Math.hypot(q[0] - from[0], q[1] - from[1]);
    if (d < best) {
      best = d;
      bearing = Math.atan2(q[1] - from[1], q[0] - from[0]);
    }
  };
  for (const poly of sea)
    for (let i = 0; i < poly.outer.length; i++) consider(poly.outer[i], poly.outer[(i + 1) % poly.outer.length]);
  for (const line of rivers) for (let i = 1; i < line.length; i++) consider(line[i - 1], line[i]);
  return bearing;
}

/** Decide the stronghold before its ground (§7.3). */
export function buildStrongholdBlueprint(input: StrongholdBlueprintInput): StrongholdBlueprint {
  const { archetype, reliefClass, hub } = input,
    spec = FORT_RELIEF_CLASS_SPECS[reliefClass],
    rng = makeRng(`${input.seed}:stronghold-blueprint:${archetype}:${reliefClass}`),
    scale = Math.min(8, Math.max(1, input.elevationRelief ?? 1)),
    lowland = archetype === "lowland-moated",
    sea = input.seaPolygons ?? [],
    rivers = input.riverLines ?? [],
    roads = input.roadLines ?? [],
    riverWater = input.riverPolygons ?? [];

  // Rise: the class's draw times the relief multiplier, held under the cap and the climb the ways up allow (§5.2, §8.3).
  const asked = lowland ? rng.range(2, 8) * scale : rng.range(spec.rise[0], spec.rise[1]) * scale,
    limit = Math.min(STRONGHOLD_MAX_RISE_METERS, CART_LEG_MAX_RISE_METERS + FOOT_LEG_MAX_RISE_METERS),
    summitRise = Math.min(asked, limit),
    capped = asked > limit + 1e-6,
    cliffMeters = lowland
      ? 0
      : Math.min(
          summitRise * 0.9,
          Math.max(spec.cliff[0] * scale, Math.min(spec.cliff[1] * scale, summitRise * rng.range(...spec.cliffShare)))
        );

  const shape = browShape(archetype),
    // Non-mesa stepped strongholds size the summit brow for the keep's small summit ward rather than the whole castle,
    // leaving natural slopes around the peak for the lower tiers (stepped castle §6.2, §9.1).
    steppedBrow = !lowland && archetype !== "mesa",
    summitRadius = steppedBrow
      ? Math.max(STEPPED_SUMMIT_MIN_RADIUS_METERS, input.castleRadiusMeters * Math.sqrt(STEPPED_SUMMIT_AREA_SHARE))
      : input.castleRadiusMeters,
    baseRadius = (summitRadius + (steppedBrow ? STEPPED_BROW_MARGIN_METERS : BROW_MARGIN_METERS)) * shape.scale,
    phase1 = rng.range(0, TAU),
    phase2 = rng.range(0, TAU),
    browRadius = (theta: number, axis: number) =>
      baseRadius *
      (1 + shape.stretch * Math.cos(theta - axis) ** 2) *
      (1 + 0.08 * Math.sin(3 * theta + phase1) + 0.05 * Math.sin(5 * theta + phase2));
  // Farthest the brow reaches from the castle (its radius already carries the stretch).
  const reach = Math.max(...Array.from({ length: 72 }, (_, i) => browRadius((i / 72) * TAU, 0)));

  // The lowest gate below the summit: the class's drop, deeper where the cart leg could not climb the rest (§8.2–8.3).
  const gateDrop =
    spec.gateDrop[1] <= 0
      ? 0
      : Math.min(
          summitRise - 5,
          Math.max(rng.range(spec.gateDrop[0], spec.gateDrop[1]), summitRise - CART_LEG_MAX_RISE_METERS)
        );
  const wardDrop = input.multiWard ? (reliefClass === "hill" ? 5 : reliefClass === "upland" ? 10 : 15) : 0;
  const tailGrade = archetype === "crag-and-tail" ? spec.tailGrade * 0.75 : spec.tailGrade,
    // The lower ward is reached from the summit's brow by its own ramp, as steep as a flight of steps (§9).
    wardLength = input.multiWard ? Math.max(30, wardDrop / WARD_RAMP_GRADE + 8) : 0,
    gateLength = gateDrop > 0 ? 70 : 0,
    tailLength = (summitRise - wardDrop) / tailGrade + wardLength + gateLength;

  const townHalf = input.townExtentMeters / 2;
  const inTown = (p: Point, margin = reach + 20) =>
    Math.abs(p[0]) <= townHalf - margin && Math.abs(p[1]) <= townHalf - margin;

  // Castle-centred layout (redesign §4.2): anchor the summit at the map origin (`input.hub`), shifting outward only
  // when needed to clear water (or existing FMG roads). Then pick the best of 16 bearings for the descent
  // (`accessBearing`) and foothill hub (`foothillHub`) where external roads converge.
  const start = rng.range(0, TAU),
    origin = hub,
    waterPolys = [...sea, ...riverWater],
    castlePenalty = (castle: Point): number =>
      (nearWater(castle, reach + WATER_CLEARANCE_METERS, waterPolys, rivers) ? 4 : 0) +
      (nearWater(castle, summitRadius + ROAD_CLEARANCE_METERS, [], roads) ? 1 : 0);

  // Build candidate castle centres starting at `origin` (0 m offset), expanding radially only if `origin` has conflicts.
  const castleCandidates: { point: Point; offset: number; broken: number }[] = [];
  const originBroken = castlePenalty(origin);
  if (inTown(origin)) castleCandidates.push({ point: origin, offset: 0, broken: originBroken });
  if (originBroken > 0 || !castleCandidates.length) {
    for (const r of [35, 65, 95, 130, 175, 225, 280]) {
      let foundClean = false;
      for (let k = 0; k < 16; k++) {
        const bearing = start + (k * TAU) / 16,
          p = at(origin, bearing, r);
        if (!inTown(p)) continue;
        const broken = castlePenalty(p);
        castleCandidates.push({ point: p, offset: r, broken });
        if (broken === 0) foundClean = true;
      }
      if (foundClean) break;
    }
  }
  if (!castleCandidates.length) castleCandidates.push({ point: origin, offset: 0, broken: originBroken });

  const gateRun = gateDrop > 0 ? Math.max(0, gateDrop - wardDrop) / tailGrade : 0,
    minFootDist = Math.max(reach + 85, Math.min(spec.distance[0], townHalf - 70)),
    maxFootCap = Math.min(townHalf - 55, input.maxFoothillDistanceMeters ?? townHalf - 55),
    maxFootDist = Math.max(minFootDist, Math.min(maxFootCap, spec.distance[1])),
    // Prefer the outer foothill distance first so the hub sits cleanly outside the rock mass's lower slope.
    footDistances = [...new Set([maxFootDist, (minFootDist + maxFootDist) / 2, minFootDist].map(d => Math.round(d)))];

  // Coarse gate-reachability check (stepped castle §8.2): the expected lowest gate lies at least 60 m inside the
  // town square, stays clear of non-river water and rivers, and leaves enough run toward the foothill hub.
  const gateReachable = (castle: Point, access: number, foot: Point) => {
    const head = at(castle, access, reach),
      spineLen = Math.min(tailLength, wardLength + (gateDrop > 0 ? gateRun + gateLength * 0.5 : 30)),
      room = roomAlong(head, access, townHalf),
      gateDist = Math.min(spineLen, Math.max(0, room - (GATE_EDGE_MARGIN_METERS - SWITCHBACK_EDGE_METERS))),
      gate = at(castle, access, reach + gateDist),
      gateEdge = townHalf - GATE_EDGE_MARGIN_METERS;
    if (Math.abs(gate[0]) > gateEdge || Math.abs(gate[1]) > gateEdge) return false;
    if (nearWater(gate, WATER_CLEARANCE_METERS, waterPolys, rivers)) return false;
    if (crossesRiver(head, gate, rivers)) return false;
    const gateRise = Math.max(0, summitRise - (gateDrop > 0 ? gateDrop : wardDrop));
    const roomToFoot = Math.hypot(foot[0] - gate[0], foot[1] - gate[1]);
    if (roomToFoot < 15 && gateRise > 30) return false;
    return true;
  };

  const nearestRoadDist = (p: Point): number => {
    if (!roads.length) return 0;
    let best = Infinity;
    for (const line of roads)
      for (let i = 1; i < line.length; i++) best = Math.min(best, pointSegmentDistance(p, line[i - 1], line[i]));
    return Number.isFinite(best) ? best : 0;
  };

  let best: { castle: Point; foot: Point; access: number; broken: number; rank: number } | undefined;
  for (const cand of castleCandidates) {
    const castle = cand.point;
    for (let k = 0; k < 16; k++) {
      const access = start + (k * TAU) / 16;
      for (const [di, footDist] of footDistances.entries()) {
        const foot = at(castle, access, footDist),
          head = at(castle, access, reach);
        const footBroken =
          (inTown(foot, 50) ? 0 : 2) +
          (nearWater(foot, WATER_CLEARANCE_METERS + 12, waterPolys, rivers) ? 4 : 0) +
          (crossesRiver(castle, foot, rivers) ? 3 : 0) +
          (crossesWaterPolygons(castle, foot, riverWater) ? 3 : crossesWaterPolygons(castle, foot, sea) ? 2 : 0) +
          (gateReachable(castle, access, foot) ? 0 : 2) +
          (sea.length &&
          [0.33, 0.66, 1].some(t =>
            containsRegion(sea as VectorPolygon[], at(castle, access, reach + (footDist - reach) * t))
          )
            ? 1
            : 0) +
          (crossesRiver(head, foot, rivers) ? 1 : 0);
        const broken = cand.broken + footBroken;
        const roadScore = roads.length ? Math.min(200, nearestRoadDist(foot) * 0.25) : 0;
        const rank = broken * 10000 + cand.offset * 12 + di * 15 + roadScore;
        if (!best || rank < best.rank) best = { castle, foot, access, broken, rank };
      }
    }
  }
  const castlePoint = best?.castle ?? origin,
    accessBearing = best?.access ?? start,
    foothillHub = best?.foot ?? at(castlePoint, accessBearing, minFootDist),
    hubBearing = Math.atan2(foothillHub[1] - castlePoint[1], foothillHub[0] - castlePoint[0]),
    water = sea.length || rivers.length ? waterBearing(castlePoint, sea, rivers) : undefined;

  // The brow: the castle's ring and its margin, stretched along the landform's axis, counter-clockwise.
  // A stepped castle's tiers run down the spine (the way up): its brow stretches along it (castle scarp §6.2).
  const axis = accessBearing + (steppedBrow ? 0 : shape.axis),
    brow: Point[] = Array.from({ length: BROW_POINTS }, (_, i) => {
      const theta = (i / BROW_POINTS) * TAU;
      return at(castlePoint, theta, browRadius(theta, axis));
    });
  // A stepped stronghold's cliffs stand as rock bands over ledges (§9.1); a landform's defining scarp (`sheer`) and a
  // mesa keep one sheer wall.
  const bands = steppedBrow
    ? { bandMeters: CLIFF_BAND_METERS[reliefClass], ledgeRunMeters: CLIFF_LEDGE_RUN_METERS[reliefClass] }
    : {};
  const sheer: VectorRockFace = {
      kind: "cliff",
      batterDegrees: spec.batterDegrees,
      // Scree lies near 35°: its run is long enough that only its top is steeper than 45°.
      talusRunMeters: Math.round(cliffMeters * 0.6 + 10),
      talusDropShare: CLIFF_TALUS_SHARE
    },
    cliff: VectorRockFace = { ...sheer, ...bands },
    footDistActual = Math.hypot(foothillHub[0] - castlePoint[0], foothillHub[1] - castlePoint[1]),
    // Ensure the rock mass's approach slope reaches natural ground before `foothillHub` so the hub stays off the rock.
    browClearRun = Math.max(40, footDistActual - browRadius(accessBearing, axis) - 18),
    tailRun = Math.min(browClearRun, Math.min(400, Math.max(40, cliffMeters / (tailGrade * 1.5)))),
    minAccessSlopeDeg = Math.min(52, Math.ceil((Math.atan2(summitRise, browClearRun) / DEG) * 1.05));
  const faceOfEdge = brow.map((_, i) => {
    const theta = ((i + 0.5) / BROW_POINTS) * TAU,
      rawFace = faceAt(archetype, theta, accessBearing, hubBearing, water, cliff, tailRun, sheer),
      face =
        !lowland && rawFace.kind === "steep" && angleDiff(theta, accessBearing) <= 50 * DEG
          ? { kind: "steep" as const, slopeDegrees: Math.max(rawFace.slopeDegrees, minAccessSlopeDeg) }
          : rawFace;
    // A hill keeps its cliffs to the far side: the half toward the way up falls by a walkable bank.
    if (reliefClass === "hill" && face.kind === "cliff" && angleDiff(theta, accessBearing) <= HILL_BANK_DEGREES * DEG)
      return { kind: "steep" as const, slopeDegrees: 40 };
    // On a tall mass a steep pitch (>= 42°) becomes a rock cliff over a long scree; gentler natural slopes (20–38°)
    // stay smooth slopes so stepped tiers can descend them (stepped castle §9.1).
    if (reliefClass !== "hill" && face.kind === "steep" && face.slopeDegrees >= 42)
      return {
        kind: "cliff" as const,
        batterDegrees: face.slopeDegrees,
        talusRunMeters: Math.round(summitRise * 0.9),
        talusDropShare: STEEP_SIDE_TALUS_SHARE,
        ...bands
      };
    return face;
  });
  // The sides toward the way up and away from it fall by natural slopes. Left to the faces they would stand as half
  // cones round the brow; a spur down each carries them instead, and their faces steepen to its flanks so the spur
  // shows as the ridge it is.
  const n = faceOfEdge.length,
    edgeAt = (bearing: number) => Math.floor((((bearing % TAU) + TAU) % TAU) / (TAU / n)) % n,
    spurSide = (face: VectorRockFace) =>
      !lowland && (face.kind === "slope" || (face.kind === "steep" && face.slopeDegrees < SPUR_SIDE_MAX_DEGREES)),
    spurBearings: number[] = [],
    steepened = new Set<number>(),
    sideDegrees = Math.min(SPUR_SIDE_MAX_DEGREES, spec.spurFlankDegrees + 4);
  const sheerKey = JSON.stringify(sheer);
  for (const bearing of [accessBearing, accessBearing + Math.PI]) {
    const first = edgeAt(bearing),
      face = faceOfEdge[first];
    // A spur's apron runs on round behind it: facing a landform's defining scarp it would bury that wall.
    if (steepened.has(first) || !spurSide(face) || JSON.stringify(faceOfEdge[edgeAt(bearing + Math.PI)]) === sheerKey)
      continue;
    spurBearings.push(bearing);
    const key = JSON.stringify(face),
      run = [first];
    for (let i = (first + 1) % n; i !== first && JSON.stringify(faceOfEdge[i]) === key; i = (i + 1) % n) run.push(i);
    for (let i = (first - 1 + n) % n; i !== first && JSON.stringify(faceOfEdge[i]) === key; i = (i - 1 + n) % n)
      run.push(i);
    const side: VectorRockFace = {
      kind: "steep",
      slopeDegrees: face.kind === "steep" ? Math.max(face.slopeDegrees, sideDegrees) : sideDegrees
    };
    for (const i of run) {
      faceOfEdge[i] = side;
      steepened.add(i);
    }
  }
  const faces: StrongholdBlueprint["faces"] = [];
  for (let i = 0; i < faceOfEdge.length; i++) {
    const last = faces.at(-1);
    if (last && JSON.stringify(last.face) === JSON.stringify(faceOfEdge[i])) last.to = i;
    else faces.push({ from: i, to: i, face: faceOfEdge[i] });
  }

  // Terraces along the access bearing: the optional lower ward only. Pre-carved switchback ramps in `rock-mass.access`
  // are omitted (redesign §4.3), and so is the gate plateau (N2): the castle's lowest tier is its gate ward, and the
  // approach road is graded only along its confirmed line (`road-grade`).
  const exit = browRadius(accessBearing, axis),
    terraces: StrongholdTerrace[] = [],
    access: StrongholdAccessLine[] = [];
  if (wardDrop > 0) {
    terraces.push({
      role: "lower-ward",
      brow: rect(
        at(castlePoint, accessBearing, exit + wardLength / 2 - 4),
        accessBearing,
        wardLength + 8,
        baseRadius * 1.2
      ),
      levelMeters: summitRise - wardDrop,
      // A lower ward is a ledge under the summit's cliffs: it falls as they do, not as a skirt down to the valley.
      ...(lowland ? {} : { face: cliff })
    });
  }
  // Each spur starts at the brow (past the lower ward down the way up), its crest falling at the class's grade; the
  // one down the way up falls at least fast enough to meet the ground short of the foot hub.
  const spurRng = makeRng(`${input.seed}:stronghold-spur:${archetype}:${reliefClass}`),
    spurs: StrongholdSpur[] = spurBearings.map(bearing => {
      const front = angleDiff(bearing, accessBearing) < 1e-6,
        ward = front && wardDrop > 0,
        rootDist = ward
          ? exit + wardLength - SPUR_ROOT_INSET_METERS
          : browRadius(bearing, axis) - SPUR_ROOT_INSET_METERS,
        startRise = Math.max(1, (ward ? summitRise - wardDrop : summitRise) - SPUR_START_DROP_METERS),
        room = footDistActual - rootDist - SPUR_HUB_MARGIN_METERS;
      let grade = Math.tan(SPUR_CREST_DEGREES[reliefClass] * DEG);
      if (front && room > 1) grade = Math.max(grade, startRise / room);
      const length = startRise / grade + 30,
        line: Point[] = [at(castlePoint, bearing, rootDist)];
      // The crest wanders aside as it goes, more the further from the brow, and comes back to the bearing at its end.
      let aside = 0;
      for (let k = 1; k <= SPUR_BENDS; k++) {
        aside += spurRng.range(-SPUR_BEND_SHARE, SPUR_BEND_SHARE) * length;
        line.push(
          at(at(castlePoint, bearing, rootDist + (length * k) / (SPUR_BENDS + 1)), bearing + Math.PI / 2, aside)
        );
      }
      line.push(at(at(castlePoint, bearing, rootDist + length), bearing + Math.PI / 2, aside));
      return {
        line,
        startRise,
        gradePercent: Math.min(100, grade * 100),
        crestWidthMeters: SPUR_CREST_WIDTH_METERS[reliefClass],
        flankDegrees: spec.spurFlankDegrees
      };
    });
  const crownDrop = Math.min(CROWN_MAX_METERS, Math.max(CROWN_MIN_METERS, summitRise * CROWN_RISE_SHARE)),
    crown =
      steppedBrow && archetype !== "pinnacle"
        ? {
            dropMeters: crownDrop,
            runMeters: Math.round((2 * crownDrop) / Math.tan(CROWN_END_DEGREES * DEG)),
            cliffRunMeters: CROWN_CLIFF_RUN_METERS
          }
        : undefined;

  return {
    archetype,
    reliefClass,
    hub: foothillHub,
    ...(crown ? { crown } : {}),
    castlePoint,
    castleRadiusMeters: input.castleRadiusMeters,
    summitRise,
    cliffMeters,
    capped,
    askedRise: asked,
    brow,
    faces,
    terraces,
    access,
    spurs,
    accessBearing,
    feasible: (best?.broken ?? 1) === 0
  };
}
