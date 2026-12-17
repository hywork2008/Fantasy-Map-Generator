/**
 * The scattered castle's outposts along its way up (docs/plan/ce-meshless-fort-scattered-castle.md §2–§4, §6): gates
 * across the road, small wards round it and watch towers beside it, below the main castle's curtain, and their saved
 * form, a `platform` earthwork each (`feature:castle:outpost:<k>:<kind>`). Pure functions of the way up and the ground;
 * no random draws, so the castle, its tiers and its way up stay as they were. A leaf module: the castle's generator, the
 * document's check and the audits read it.
 */
import { pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { FortReliefClass } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorEarthwork, VectorEarthworkFace } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { castleTierFace, isCastleTierId, TIER_MAX_CUT_METERS, TIER_MAX_FILL_METERS, tierBed } from "./castleTiers";

export type CastleOutpostKind = "gate" | "ward" | "tower";

/** One outpost of the scattered castle (§2.2): its floor, saved as a `platform`; its walls and gates are laid anew. */
export interface CastleOutpost {
  /** `feature:castle:outpost:<k>:<kind>`. */
  id: string;
  /** 0 nearest the main castle's gate along the way up, then down it. */
  k: number;
  kind: CastleOutpostKind;
  /** The floor's outline: under a gate's tower, a ward's court, a watch tower's base. */
  outline: Point[];
  levelMeters: number;
  /** Along the way up from the main castle's gate to the road's point nearest the floor; not saved (§2.2). */
  atMeters: number;
  /** The floor's edge (§5.1): rock where it is cut, masonry where it is built up, earth where levelled. */
  face: VectorEarthworkFace;
}

/** How many outposts each class takes, and how far apart along the way up (§3.3). Hills take none. */
export const CASTLE_OUTPOST_LIMITS: Record<
  FortReliefClass,
  { passes: number; wards: number; towers: number; climbGapMeters: number; runGapMeters: number }
> = {
  hill: { passes: 0, wards: 0, towers: 0, climbGapMeters: 0, runGapMeters: 0 },
  upland: { passes: 2, wards: 1, towers: 1, climbGapMeters: 8, runGapMeters: 25 },
  mountain: { passes: 4, wards: 2, towers: 2, climbGapMeters: 10, runGapMeters: 30 }
};
/** The steepest the road may fall between neighbouring floors, the main castle's gate's included (§5.2): stairs. */
export const CASTLE_OUTPOST_MAX_FALL_BETWEEN = 0.55;
/** The most outposts of any kind on one castle (§3.3). */
export const CASTLE_OUTPOST_MAX_COUNT = 6;

/** The way up's guarded stretch (§3.2): past the gate's own works by this much, down to this share of its climb. */
export const CASTLE_OUTPOST_STRETCH = { pastWorksMeters: 20, footShare: 0.35, maxMeters: 450 };
/** The way up is read this finely. */
const STATION_STEP_METERS = 2;

/** A gate (§4.1): its floor along and across the road, its cut and fill, the road's grade over it. */
export const CASTLE_OUTPOST_GATE = {
  alongMeters: 8,
  acrossMeters: 6,
  /** A gate stands on a landing of the way's stone steps at the steepest (N4-0: 25% left most rock forts without). */
  maxCutMeters: 4,
  maxFillMeters: 4,
  maxRoadGrade: 0.55,
  /** Its wing walls reach out to this, until the ground stands this far above or below the road. */
  wingMaxMeters: 12,
  wingRiseMeters: 4,
  wingFallMeters: 6,
  /** Past `wingMaxMeters` without either, ground this steep across the road cannot be walked round. */
  bypassSlope: 0.35,
  /** Before a bend this near ahead, a gate scores more. */
  bendAheadMeters: 10,
  bendRadians: Math.PI / 4,
  bendScore: 2
} as const;

/** A small ward (§4.2): its stretch of road, its half width, its floor's least area and the road's rise through it. */
export const CASTLE_OUTPOST_WARD = {
  lengthsMeters: [30, 24, 20, 16],
  halfWidthsMeters: [10, 8, 6],
  minAreaM2: 150,
  maxRoadRiseMeters: 1.5,
  clearMeters: 2.5,
  startStepMeters: 4
} as const;

/** A watch tower (§4.3): between outposts further apart than this, uphill of the road. */
const TOWER = {
  gapMeters: 80,
  fromRoadMeters: 8,
  toRoadMeters: 25,
  radiusMeters: 4,
  clearMeters: 3,
  maxCutMeters: 3,
  maxFillMeters: 3
} as const;

/** Clearance of an outpost's works from another road's centre line: its half width and a metre. */
const ROAD_CLEAR_METERS = 3;

export interface CastleOutpostSearchInput {
  /** The way up from the main castle's gate down to the foot. */
  route: Point[];
  /**
   * The ground with the way up's roadbed graded (`gradeCastleApproach`): the road's level as it will be (N4-0: on the
   * ground before grading, the drops the roadbed's bank fills below a gate ward hid most places).
   */
  ground: (p: Point) => number;
  /** Water an outpost may not stand on or reach over: rivers and still water alike. */
  blocked: (p: Point) => boolean;
  /** Areas an outpost keeps out of: the main castle's precinct, its gate's works. */
  obstacles: Point[][];
  /** Other roads' centre lines. */
  roads: Point[][];
  /** How far down the way up the gate's own works reach (§3.2), along it from the gate. */
  worksEndMeters: number;
  /** Other thresholds than the design's, for measuring them (N4-0). */
  tuning?: {
    gate?: Partial<GateSpec>;
    ward?: Partial<WardSpec>;
    stretch?: Partial<typeof CASTLE_OUTPOST_STRETCH>;
    /** Wards before gates (the design's, N4-0), or by score alone. */
    order?: "wards-first" | "score";
  };
}

type GateSpec = { -readonly [K in keyof typeof CASTLE_OUTPOST_GATE]: number };
type WardSpec = {
  lengthsMeters: readonly number[];
  halfWidthsMeters: readonly number[];
  minAreaM2: number;
  maxRoadRiseMeters: number;
  clearMeters: number;
  startStepMeters: number;
};

export type CastleOutpostRejection =
  | "road-grade"
  | "floor"
  | "bypass"
  | "water"
  | "obstacle"
  | "road"
  | "ward-rise"
  | "ward-shape"
  | "ward-area";

export interface CastleOutpostCandidate {
  kind: CastleOutpostKind;
  /** Along the way up from the gate: where it starts and ends (a gate's and a tower's are one point). */
  fromMeters: number;
  toMeters: number;
  levelMeters: number;
  outline: Point[];
  score: number;
  /** A gate's wing walls: from the road's edge out to where each ends. */
  wings?: [Point[], Point[]];
}

export interface CastleOutpostSearch {
  /** The guarded stretch along the way up, and the road's height at either end. */
  stretch: { fromMeters: number; toMeters: number; topMeters: number; climbMeters: number };
  gates: CastleOutpostCandidate[];
  wards: CastleOutpostCandidate[];
  rejected: Partial<Record<CastleOutpostRejection, number>>;
}

interface Station {
  at: number;
  point: Point;
  /** The road's direction here, read over a few metres either side. */
  along: Point;
}

function stationsOf(route: readonly Point[]): Station[] {
  const points: { at: number; point: Point }[] = [];
  let walked = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-9) continue;
    for (
      let t = points.length ? Math.ceil(walked / STATION_STEP_METERS) * STATION_STEP_METERS - walked : 0;
      t < length;
      t += STATION_STEP_METERS
    )
      points.push({
        at: walked + t,
        point: [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length]
      });
    walked += length;
  }
  if (route.length) points.push({ at: walked, point: route.at(-1)! });
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 2)].point,
      b = points[Math.min(points.length - 1, i + 2)].point,
      d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { ...p, along: [(b[0] - a[0]) / d, (b[1] - a[1]) / d] };
  });
}

const turnBetween = (u: Point, v: Point) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));

const offset = (p: Point, u: Point, d: number): Point => [p[0] + u[0] * d, p[1] + u[1] * d];

function nearLine(p: Point, line: readonly Point[], within: number): boolean {
  for (let i = 1; i < line.length; i++) if (pointSegmentDistance(p, line[i - 1], line[i]) < within) return true;
  return false;
}

/** The strip `half` either side of `stations`, or nothing where it folds over itself. */
function stripAlong(stations: readonly Station[], half: number): Point[] | undefined {
  const left = stations.map(s => offset(s.point, [-s.along[1], s.along[0]], half)),
    right = stations.map(s => offset(s.point, [s.along[1], -s.along[0]], half)),
    ring = [...left, ...right.reverse()];
  return ring.length >= 4 && simpleContour(ring, true) ? ring : undefined;
}

/**
 * Points over the strip `half` either side of `stations`: across the road at each station, from one edge to the other
 * `step` apart (the edges included). Candidates over the same stretch share them, and the ground read at them.
 */
function stripPoints(stations: readonly Station[], half: number, step: number): Point[] {
  const out: Point[] = [],
    count = Math.ceil((2 * half) / step - 1e-9);
  for (const s of stations) {
    const n: Point = [-s.along[1], s.along[0]];
    for (let k = 0; k <= count; k++) out.push(offset(s.point, n, Math.min(half, -half + k * step)));
  }
  return out;
}

function lattice(ring: readonly Point[], step: number): Point[] {
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    out: Point[] = [...ring];
  for (let y = Math.ceil(Math.min(...ys) / step) * step; y < Math.max(...ys); y += step)
    for (let x = Math.ceil(Math.min(...xs) / step) * step; x < Math.max(...xs); x += step)
      if (pointInPolygon([x, y], ring as Point[])) out.push([x, y]);
  return out;
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };
const boxOf = (points: readonly Point[], margin = 0): Box => {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
};
const boxesMeet = (a: Box, b: Box) => a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
/** The farthest any outpost's works reach from the way up: a tower's base, its clearance and a margin. */
const REACH_METERS = 40;

/** Why an outpost's works could not stand at a point: water, an obstacle or another road (§4.1–§4.3). */
function clashOf(
  input: Pick<CastleOutpostSearchInput, "route" | "blocked" | "obstacles" | "roads">
): (p: Point) => CastleOutpostRejection | undefined {
  // Only what lies near the way up is looked at, and its edges through a grid: the clash is read at every point of
  // every candidate.
  const near = boxOf(input.route, REACH_METERS),
    obstacles = input.obstacles
      .filter(o => o.length >= 3 && boxesMeet(boxOf(o), near))
      .map(o => ({ ring: o, box: boxOf(o) })),
    obstacleEdges = segmentGrid(obstacles.map(o => [...o.ring, o.ring[0]])),
    roadEdges = segmentGrid(input.roads.filter(r => r.length >= 2 && boxesMeet(boxOf(r), near))),
    inside = (p: Point, b: Box) => p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minY && p[1] <= b.maxY;
  return p => {
    if (input.blocked(p)) return "water";
    if (obstacleEdges(p, 1) || obstacles.some(o => inside(p, o.box) && pointInPolygon(p, o.ring))) return "obstacle";
    if (roadEdges(p, ROAD_CLEAR_METERS)) return "road";
    return undefined;
  };
}

const GRID_CELL_METERS = 8;

/** Whether a point lies within a distance of any segment of `lines`, read through a grid of their segments. */
function segmentGrid(lines: readonly (readonly Point[])[]): (p: Point, within: number) => boolean {
  const cells = new Map<string, [Point, Point][]>(),
    cell = (v: number) => Math.floor(v / GRID_CELL_METERS);
  for (const line of lines)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i];
      for (let x = cell(Math.min(a[0], b[0])); x <= cell(Math.max(a[0], b[0])); x++)
        for (let y = cell(Math.min(a[1], b[1])); y <= cell(Math.max(a[1], b[1])); y++) {
          const key = `${x},${y}`;
          const list = cells.get(key);
          if (list) list.push([a, b]);
          else cells.set(key, [[a, b]]);
        }
    }
  return (p, within) => {
    for (let x = cell(p[0] - within); x <= cell(p[0] + within); x++)
      for (let y = cell(p[1] - within); y <= cell(p[1] + within); y++)
        for (const [a, b] of cells.get(`${x},${y}`) ?? []) if (pointSegmentDistance(p, a, b) < within) return true;
    return false;
  };
}

/**
 * A gate's wing walls at `point` across the road (§4.1): out from the road's edge on either side of `across` until the
 * ground stands `wingRiseMeters` above the road or `wingFallMeters` below it, or past `wingMaxMeters` on ground too
 * steep to walk round. Its score is the two ends' height from the road; or why it cannot stand.
 */
function gateWings(
  point: Point,
  across: Point,
  road: number,
  ground: (p: Point) => number,
  clash: (p: Point) => CastleOutpostRejection | undefined,
  GATE: GateSpec
): { wings: [Point[], Point[]]; score: number } | { why: CastleOutpostRejection } {
  const wings: Point[][] = [];
  let score = 0;
  for (const side of [1, -1]) {
    const dir: Point = [across[0] * side, across[1] * side],
      line: Point[] = [offset(point, dir, GATE.acrossMeters / 2)];
    let reached: number | undefined;
    for (let d = GATE.acrossMeters / 2 + 1; d <= GATE.wingMaxMeters; d++) {
      const p = offset(point, dir, d),
        why = clash(p);
      if (why) return { why };
      line.push(p);
      const dh = ground(p) - road;
      if (dh >= GATE.wingRiseMeters || dh <= -GATE.wingFallMeters) {
        reached = Math.abs(dh);
        break;
      }
    }
    if (reached === undefined) {
      const dh = ground(line.at(-1)!) - road;
      if (Math.abs(dh) / GATE.wingMaxMeters < GATE.bypassSlope) return { why: "bypass" };
      reached = Math.abs(dh);
    }
    wings.push(line);
    score += reached;
  }
  return { wings: [wings[0], wings[1]], score };
}

/** The guarded stretch of the way up and every gate and small ward that would stand on it (§3.2, §4.1, §4.2). */
export function searchCastleOutposts(input: CastleOutpostSearchInput): CastleOutpostSearch {
  const GATE: GateSpec = { ...CASTLE_OUTPOST_GATE, ...input.tuning?.gate },
    WARD: WardSpec = { ...CASTLE_OUTPOST_WARD, ...input.tuning?.ward },
    stretchSpec = { ...CASTLE_OUTPOST_STRETCH, ...input.tuning?.stretch },
    cache = new Map<number, number>(),
    ground = (p: Point) => {
      const key = Math.round(p[0] * 2) * 1e6 + Math.round(p[1] * 2);
      let h = cache.get(key);
      if (h === undefined) {
        h = input.ground(p);
        cache.set(key, h);
      }
      return h;
    },
    stations = stationsOf(input.route),
    rejected: CastleOutpostSearch["rejected"] = {},
    reject = (why: CastleOutpostRejection) => {
      rejected[why] = (rejected[why] ?? 0) + 1;
    },
    empty = (from = 0, to = 0): CastleOutpostSearch => ({
      stretch: { fromMeters: from, toMeters: to, topMeters: 0, climbMeters: 0 },
      gates: [],
      wards: [],
      rejected
    });
  if (stations.length < 2) return empty();
  const gateHeight = ground(stations[0].point),
    footHeight = ground(stations.at(-1)!.point),
    floorHeight = footHeight + stretchSpec.footShare * (gateHeight - footHeight),
    from = input.worksEndMeters + stretchSpec.pastWorksMeters;
  let to = Math.min(stretchSpec.maxMeters, stations.at(-1)!.at);
  for (const s of stations)
    if (s.at >= from && ground(s.point) <= floorHeight) {
      to = Math.min(to, s.at);
      break;
    }
  if (to <= from) return empty(from, from);
  const guarded = stations.filter(s => s.at >= from && s.at <= to),
    stretch = {
      fromMeters: from,
      toMeters: to,
      topMeters: ground(guarded[0].point),
      climbMeters: Math.max(0, ground(guarded[0].point) - ground(guarded.at(-1)!.point))
    };
  const clash = clashOf(input);
  const stationAt = (at: number) =>
    stations.reduce((best, s) => (Math.abs(s.at - at) < Math.abs(best.at - at) ? s : best));

  // Gates (§4.1).
  const gates: CastleOutpostCandidate[] = [];
  for (const s of guarded) {
    const u = s.along,
      n: Point = [-u[1], u[0]],
      road = ground(s.point),
      half = GATE.alongMeters / 2;
    if (
      Math.abs(ground(offset(s.point, u, half)) - ground(offset(s.point, u, -half))) / GATE.alongMeters >
      GATE.maxRoadGrade
    ) {
      reject("road-grade");
      continue;
    }
    const outline: Point[] = [
      offset(offset(s.point, u, -half), n, -GATE.acrossMeters / 2),
      offset(offset(s.point, u, half), n, -GATE.acrossMeters / 2),
      offset(offset(s.point, u, half), n, GATE.acrossMeters / 2),
      offset(offset(s.point, u, -half), n, GATE.acrossMeters / 2)
    ];
    const under = lattice(outline, 1).map(ground);
    if (Math.max(...under) - road > GATE.maxCutMeters || road - Math.min(...under) > GATE.maxFillMeters) {
      reject("floor");
      continue;
    }
    const reach = gateWings(s.point, n, road, ground, clash, GATE);
    let why = "why" in reach ? reach.why : undefined;
    if (!why) why = outline.map(clash).find(Boolean);
    if (why) {
      reject(why);
      continue;
    }
    if ("why" in reach) continue;
    const wings = reach.wings;
    let score = reach.score;
    const ahead = stationAt(s.at + GATE.bendAheadMeters);
    if (turnBetween(u, ahead.along) >= GATE.bendRadians) score += GATE.bendScore;
    gates.push({
      kind: "gate",
      fromMeters: s.at,
      toMeters: s.at,
      levelMeters: road,
      outline,
      score,
      wings: [wings[0], wings[1]]
    });
  }

  // Small wards (§4.2).
  const wards: CastleOutpostCandidate[] = [];
  for (let start = from; start <= to; start += WARD.startStepMeters) {
    let best: CastleOutpostCandidate | undefined, why: CastleOutpostRejection | undefined;
    for (const length of WARD.lengthsMeters) {
      if (start + length > to) continue;
      const run = stations.filter(s => s.at >= start - 1e-6 && s.at <= start + length + 1e-6);
      if (run.length < 3) continue;
      const roadHeights = run.map(s => ground(s.point)),
        level = roadHeights[Math.floor(roadHeights.length / 2)];
      if (roadHeights.some(h => Math.abs(h - level) > WARD.maxRoadRiseMeters)) {
        why ??= "ward-rise";
        continue;
      }
      for (const half of WARD.halfWidthsMeters) {
        const ring = stripAlong(run, half);
        if (!ring) {
          why ??= "ward-shape";
          continue;
        }
        if (Math.abs(polygonArea(ring)) < WARD.minAreaM2) {
          why ??= "ward-area";
          continue;
        }
        const heights = stripPoints(run, half, 2).map(ground);
        if (
          Math.max(...heights) - level > TIER_MAX_CUT_METERS.rock ||
          level - Math.min(...heights) > TIER_MAX_FILL_METERS["retaining-wall"]
        ) {
          why ??= "floor";
          continue;
        }
        const clashWhy = stripPoints(run, half + WARD.clearMeters, 3)
          .map(clash)
          .find(Boolean);
        if (clashWhy) {
          why ??= clashWhy;
          continue;
        }
        const turn = turnBetween(run[0].along, run.at(-1)!.along),
          score = turn * 4 + length / 10 + half / 10;
        if (!best || score > best.score)
          best = {
            kind: "ward",
            fromMeters: run[0].at,
            toMeters: run.at(-1)!.at,
            levelMeters: level,
            outline: ring,
            score
          };
        break;
      }
    }
    if (best) wards.push(best);
    else reject(why ?? "ward-rise");
  }
  return { stretch, gates, wards, rejected };
}

export interface CastleOutpostChoice {
  outposts: CastleOutpostCandidate[];
  /** Gates the way up passes through: each gate's, a ward's two, and the main castle's own (§2.1). */
  gatesPassed: number;
  /** From the lowest gate or ward up to the main castle's gate, over the guarded stretch's climb (§8). */
  climbShare: number;
  /** The steepest the road falls between neighbouring outposts' floors (§5.2). */
  steepestBetween: number;
}

const overlaps = (a: CastleOutpostCandidate, b: CastleOutpostCandidate) =>
  a.outline.some(p => pointInPolygon(p, b.outline)) || b.outline.some(p => pointInPolygon(p, a.outline));

/**
 * The outposts a castle of `reliefClass` takes from `search` (§3.3, §4.3, §4.4): the best scored first while the
 * class's counts and gaps allow, numbered from the gate down, then the watch towers between outposts far apart.
 */
export function chooseCastleOutposts(
  search: CastleOutpostSearch,
  input: Pick<CastleOutpostSearchInput, "route" | "ground" | "blocked" | "obstacles" | "roads" | "tuning">,
  reliefClass: FortReliefClass
): CastleOutpostChoice {
  const limits = CASTLE_OUTPOST_LIMITS[reliefClass],
    chosen: CastleOutpostCandidate[] = [];
  const apart = (a: CastleOutpostCandidate, b: CastleOutpostCandidate) => {
    const run = Math.max(a.fromMeters - b.toMeters, b.fromMeters - a.toMeters);
    return (
      run >= limits.runGapMeters &&
      Math.abs(a.levelMeters - b.levelMeters) >= limits.climbGapMeters &&
      Math.abs(a.levelMeters - b.levelMeters) <= run * CASTLE_OUTPOST_MAX_FALL_BETWEEN &&
      !overlaps(a, b)
    );
  };
  const gateLevel = input.ground(input.route[0]),
    belowGate = (c: CastleOutpostCandidate) =>
      Math.abs(gateLevel - c.levelMeters) <= c.fromMeters * CASTLE_OUTPOST_MAX_FALL_BETWEEN;
  // A ward's score is not a gate's: wards are taken first (N4-0: by score alone gates took their places).
  const byScore = (a: CastleOutpostCandidate, b: CastleOutpostCandidate) =>
      b.score - a.score || a.fromMeters - b.fromMeters,
    order =
      input.tuning?.order === "score"
        ? [...search.gates, ...search.wards].sort(byScore)
        : [...[...search.wards].sort(byScore), ...[...search.gates].sort(byScore)];
  for (const c of order) {
    if (chosen.length >= Math.min(limits.passes, CASTLE_OUTPOST_MAX_COUNT)) break;
    if (c.kind === "ward" && chosen.filter(o => o.kind === "ward").length >= limits.wards) continue;
    if (belowGate(c) && chosen.every(o => apart(o, c))) chosen.push(c);
  }
  chosen.sort((a, b) => a.fromMeters - b.fromMeters);

  // Watch towers (§4.3) between outposts (and the guarded stretch's ends) further apart than `TOWER.gapMeters`.
  const towers: CastleOutpostCandidate[] = [],
    stations = stationsOf(input.route),
    marks = [search.stretch.fromMeters, ...chosen.flatMap(o => [o.fromMeters, o.toMeters]), search.stretch.toMeters];
  for (let i = 0; i + 1 < marks.length && towers.length < limits.towers; i += i === 0 ? 1 : 2) {
    const a = marks[i],
      b = marks[i + 1];
    if (b - a <= TOWER.gapMeters) continue;
    let best: CastleOutpostCandidate | undefined;
    for (const s of stations.filter(q => q.at > a + 20 && q.at < b - 20)) {
      const n: Point = [-s.along[1], s.along[0]],
        uphill = input.ground(offset(s.point, n, 10)) >= input.ground(offset(s.point, n, -10)) ? 1 : -1;
      for (let d = TOWER.fromRoadMeters; d <= TOWER.toRoadMeters; d += 2) {
        const c = offset(s.point, n, d * uphill),
          level = input.ground(c);
        if (best && level <= best.levelMeters) continue;
        const ring = Array.from(
          { length: 8 },
          (_, k): Point => offset(c, [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)], TOWER.radiusMeters)
        );
        const heights = lattice(ring, 1).map(input.ground);
        if (Math.max(...heights) - level > TOWER.maxCutMeters || level - Math.min(...heights) > TOWER.maxFillMeters)
          continue;
        const reach = TOWER.radiusMeters + TOWER.clearMeters;
        if (
          nearLine(c, input.route, reach + 2) ||
          input.blocked(c) ||
          ring.some(input.blocked) ||
          input.obstacles.some(o => pointInPolygon(c, o) || nearLine(c, [...o, o[0]], reach)) ||
          input.roads.some(r => nearLine(c, r, reach)) ||
          chosen.some(o => pointInPolygon(c, o.outline) || nearLine(c, [...o.outline, o.outline[0]], reach))
        )
          continue;
        best = { kind: "tower", fromMeters: s.at, toMeters: s.at, levelMeters: level, outline: ring, score: level };
      }
    }
    if (best && chosen.length + towers.length < CASTLE_OUTPOST_MAX_COUNT) towers.push(best);
  }

  const passes = chosen.filter(o => o.kind !== "tower"),
    lowest = passes.reduce<CastleOutpostCandidate | undefined>(
      (a, o) => (!a || o.levelMeters < a.levelMeters ? o : a),
      undefined
    ),
    climbShare =
      lowest && search.stretch.climbMeters > 0
        ? Math.max(0, Math.min(1, (search.stretch.topMeters - lowest.levelMeters) / search.stretch.climbMeters))
        : 0;
  let steepestBetween = 0;
  const floors = [
    { at: 0, level: gateLevel },
    ...passes.map(o => ({ at: (o.fromMeters + o.toMeters) / 2, level: o.levelMeters }))
  ];
  for (let i = 1; i < floors.length; i++)
    steepestBetween = Math.max(
      steepestBetween,
      Math.abs(floors[i - 1].level - floors[i].level) / Math.max(1, floors[i].at - floors[i - 1].at)
    );
  return {
    outposts: [...chosen, ...towers].sort((a, b) => a.fromMeters - b.fromMeters),
    gatesPassed: 1 + passes.reduce((n, o) => n + (o.kind === "ward" ? 2 : 1), 0),
    climbShare,
    steepestBetween
  };
}

const KINDS: readonly CastleOutpostKind[] = ["gate", "ward", "tower"];
export const CASTLE_OUTPOST_ID_PREFIX = `${CASTLE_FEATURE_ID}:outpost:`;

export function castleOutpostId(k: number, kind: CastleOutpostKind): string {
  return `${CASTLE_OUTPOST_ID_PREFIX}${k}:${kind}`;
}

/** The order and kind an outpost's id holds (§6.1), or nothing when `id` is not a well formed outpost's. */
export function parseCastleOutpostId(id: string): { k: number; kind: CastleOutpostKind } | undefined {
  if (!id.startsWith(CASTLE_OUTPOST_ID_PREFIX)) return undefined;
  const [count, kind, ...rest] = id.slice(CASTLE_OUTPOST_ID_PREFIX.length).split(":");
  if (rest.length || !/^\d$/.test(count ?? "") || !KINDS.includes(kind as CastleOutpostKind)) return undefined;
  return { k: Number(count), kind: kind as CastleOutpostKind };
}

export const isCastleOutpostId = (id: string) => id.startsWith(CASTLE_OUTPOST_ID_PREFIX);

/** Along `route` from its start to its point nearest `p`. */
function alongRoute(route: readonly Point[], p: Point): number {
  let best = Infinity,
    at = 0,
    walked = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = Math.hypot(dx, dy);
    if (length < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (length * length))),
      d = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
    if (d < best - 1e-9) {
      best = d;
      at = walked + t * length;
    }
    walked += length;
  }
  return at;
}

/**
 * The outposts `choice` took, numbered from the main castle's gate down the way up (§4.4), each floor's face read from
 * the ground under it (§5.1): `ground` as the outposts were chosen on.
 */
export function castleOutpostsFromChoice(choice: CastleOutpostChoice, ground: (p: Point) => number): CastleOutpost[] {
  return [...choice.outposts]
    .sort((a, b) => a.fromMeters - b.fromMeters)
    .map((c, k) => {
      const heights = lattice(c.outline, 2).map(ground),
        bed = tierBed(c.levelMeters, { low: Math.min(...heights), high: Math.max(...heights) }, "rock");
      return {
        id: castleOutpostId(k, c.kind),
        k,
        kind: c.kind,
        outline: c.outline.map(p => [p[0], p[1]] as Point),
        levelMeters: c.levelMeters,
        atMeters: (c.fromMeters + c.toMeters) / 2,
        face: castleTierFace(bed)
      };
    });
}

/**
 * The outposts a castle of `reliefClass` takes on its way up (§4): searched, chosen and numbered. The same way up and
 * ground give the same outposts, so a castle laid anew (`layVectorCastleWorks`) gets back those it had (§6).
 */
export function planCastleOutposts(input: CastleOutpostSearchInput, reliefClass: FortReliefClass): CastleOutpost[] {
  if (!CASTLE_OUTPOST_LIMITS[reliefClass].passes) return [];
  return castleOutpostsFromChoice(chooseCastleOutposts(searchCastleOutposts(input), input, reliefClass), input.ground);
}

/** An outpost as its saved `platform` (§2.2, §5.1): a level floor with a hard edge, as a tier's. */
export function castleOutpostEarthwork(outpost: CastleOutpost): Extract<VectorEarthwork, { kind: "platform" }> {
  return {
    kind: "platform",
    id: castleOutpostId(outpost.k, outpost.kind),
    ownerId: CASTLE_FEATURE_ID,
    outline: outpost.outline.map(p => [p[0], p[1]] as Point),
    levelMeters: outpost.levelMeters,
    edge: "cliff",
    runMeters: 0,
    face: outpost.face
  };
}

/**
 * `earthworks` with the castle's outposts in place of any it held (§5.1): right after the tiers' floors, so where one
 * meets a tier the tier is not lowered by it, and before the earthworks laid after them.
 */
export function withCastleOutpostEarthworks(
  earthworks: readonly VectorEarthwork[],
  outposts: readonly CastleOutpost[]
): VectorEarthwork[] {
  const kept = earthworks.filter(w => !isCastleOutpostId(w.id)),
    after = kept.reduce((last, w, i) => (isCastleTierId(w.id) ? i + 1 : last), kept.length);
  return [
    ...kept.slice(0, after),
    ...[...outposts].sort((a, b) => a.k - b.k).map(castleOutpostEarthwork),
    ...kept.slice(after)
  ];
}

/**
 * The castle's outposts as its saved platforms hold them (§2.2), in order from its gate; each one's place along the way
 * up read again from `route` (the way up from the main castle's gate). None for a castle saved without.
 */
export function castleOutpostsFromEarthworks(
  earthworks: readonly VectorEarthwork[],
  route: readonly Point[]
): CastleOutpost[] {
  const outposts: CastleOutpost[] = [];
  for (const w of earthworks) {
    if (w.kind !== "platform") continue;
    const parsed = parseCastleOutpostId(w.id);
    if (!parsed) continue;
    const outline = w.outline.map(p => [p[0], p[1]] as Point);
    outposts.push({
      id: w.id,
      ...parsed,
      outline,
      levelMeters: w.levelMeters,
      atMeters: alongRoute(route, polygonCentroid(outline)),
      face: w.face ?? "earth"
    });
  }
  return outposts.sort((a, b) => a.k - b.k);
}

/** Overlap of an outpost's floor with another floor or with still water past this many m² is an error (§6.1). */
const OUTPOST_OVERLAP_M2 = 0.5;

/**
 * What is wrong with the castle's saved outposts (§6.1), as codes; none when they hold or there are none.
 * `overlaps(a, b)` says whether two floors overlap by more than `minArea` m², `inStillWater(outline)` whether a floor
 * stands on the sea or a lake (rivers aside, AGENTS.md's waterside rule) — the region booleans the caller has.
 */
export function castleOutpostProblems(
  earthworks: readonly VectorEarthwork[],
  check: {
    overlaps: (a: Point[], b: Point[], minArea: number) => boolean;
    inStillWater?: (outline: Point[], minArea: number) => boolean;
  }
): string[] {
  const problems: string[] = [],
    seen = new Set<number>(),
    floors: Point[][] = [];
  for (const w of earthworks) {
    if (!isCastleOutpostId(w.id)) continue;
    const parsed = parseCastleOutpostId(w.id);
    if (!parsed || w.kind !== "platform" || w.ownerId !== CASTLE_FEATURE_ID || seen.has(parsed.k)) {
      problems.push("outpost-id");
      continue;
    }
    seen.add(parsed.k);
    if (!simpleContour(w.outline, true) || Math.abs(polygonArea(w.outline)) < 1) {
      problems.push("outpost-shape");
      continue;
    }
    floors.push(w.outline);
  }
  if (seen.size > CASTLE_OUTPOST_MAX_COUNT) problems.push("outpost-count");
  if (!floors.length) return [...new Set(problems)];
  const tiers = earthworks.flatMap(w => (w.kind === "platform" && isCastleTierId(w.id) ? [w.outline] : []));
  for (let i = 0; i < floors.length; i++) {
    if (
      tiers.some(t => check.overlaps(floors[i], t, OUTPOST_OVERLAP_M2)) ||
      floors.slice(i + 1).some(o => check.overlaps(floors[i], o, OUTPOST_OVERLAP_M2))
    )
      problems.push("outpost-overlap");
    if (check.inStillWater?.(floors[i], OUTPOST_OVERLAP_M2)) problems.push("outpost-water");
  }
  return [...new Set(problems)];
}

/**
 * The way up's station at an outpost (§4): its point on the road nearest `atMeters` and the road's direction there, down
 * the way up from the main castle's gate. Nothing for a way up too short to read.
 */
export function castleOutpostStation(
  outpost: Pick<CastleOutpost, "atMeters">,
  route: readonly Point[]
): { point: Point; along: Point } | undefined {
  const stations = stationsOf(route);
  if (stations.length < 2) return undefined;
  const s = stations.reduce((best, q) =>
    Math.abs(q.at - outpost.atMeters) < Math.abs(best.at - outpost.atMeters) ? q : best
  );
  return { point: s.point, along: s.along };
}

/**
 * A saved gate's wing walls laid again (§2.2, §8 `outpostBypassable`): at the road's point nearest its floor, out to
 * where the ground stops a man walking round it. Nothing for a ward or a tower; `reason` where the gate no longer stands
 * (its wings reach water, another road, the castle, or ground that can be walked round).
 */
export function castleOutpostGateWings(
  outpost: CastleOutpost,
  input: Pick<CastleOutpostSearchInput, "route" | "ground" | "blocked" | "obstacles" | "roads">
): { wings: [Point[], Point[]] } | { reason: CastleOutpostRejection } | undefined {
  if (outpost.kind !== "gate") return undefined;
  const s = castleOutpostStation(outpost, input.route);
  if (!s) return { reason: "floor" };
  const reach = gateWings(s.point, [-s.along[1], s.along[0]], outpost.levelMeters, input.ground, clashOf(input), {
    ...CASTLE_OUTPOST_GATE
  });
  return "why" in reach ? { reason: reach.why } : { wings: reach.wings };
}

/** Beyond an outpost's walls the ground is kept this far (§5.3): their thickness and 3 m. */
const OUTPOST_RESERVE_METERS = 5;
const reserveCache = new WeakMap<readonly VectorEarthwork[], { key: string; value: VectorPolygon[] }>();

/**
 * The ground the castle's outposts keep (§5.3): each floor, a gate's wings' reach across the road either side, and the
 * walls' outside beyond them. Everything laid after the castle keeps off it (`featureReservations`): the forest, a
 * fort's camp and its streets.
 */
export function castleOutpostReserve(doc: VectorCityDocument): VectorPolygon[] {
  const earthworks = doc.environment?.relief?.earthworks;
  if (!earthworks?.some(w => isCastleOutpostId(w.id))) return [];
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    key = `${earthworks.length}|${approach?.revision ?? ""}|${earthworks
      .filter(w => isCastleOutpostId(w.id))
      .map(w => (w.kind === "platform" ? `${w.id}@${w.outline[0]}` : w.id))
      .join(",")}`,
    hit = reserveCache.get(earthworks);
  if (hit?.key === key) return hit.value;
  const route = approach ? samplePath(approach).map(q => q.point) : [];
  const value = castleOutpostsFromEarthworks(earthworks, route).flatMap((o): VectorPolygon[] => {
    let ring = o.outline;
    if (o.kind === "gate" && route.length >= 2) {
      const c = polygonCentroid(o.outline);
      let best = Infinity,
        u: Point = [1, 0];
      for (let i = 1; i < route.length; i++) {
        const a = route[i - 1],
          b = route[i],
          l = Math.hypot(b[0] - a[0], b[1] - a[1]),
          d = pointSegmentDistance(c, a, b);
        if (l > 1e-6 && d < best) {
          best = d;
          u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        }
      }
      const n: Point = [-u[1], u[0]],
        along = CASTLE_OUTPOST_GATE.alongMeters / 2,
        across = CASTLE_OUTPOST_GATE.wingMaxMeters,
        at = (s: number, t: number): Point => [
          c[0] + u[0] * s * along + n[0] * t * across,
          c[1] + u[1] * s * along + n[1] * t * across
        ];
      ring = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    }
    try {
      return [{ outer: offsetRing(ring, OUTPOST_RESERVE_METERS), holes: [] }];
    } catch {
      return [{ outer: ring, holes: [] }];
    }
  });
  reserveCache.set(earthworks, { key, value });
  return value;
}

/** The road over an outpost's floor may stand off its level by no more than this (§8 `outpostFloorMismatch`). */
export const CASTLE_OUTPOST_FLOOR_TOLERANCE_METERS = 0.3;

/**
 * Whether the finished ground keeps an outpost's floor level (§5.2, §8): along the way up across a gate's or a ward's
 * floor, every half metre, or at a tower's centre. Ground shaped after the earthworks (a coast's) can lower it.
 */
export function castleOutpostFloorHolds(
  outpost: CastleOutpost,
  route: readonly Point[],
  ground: (p: Point) => number
): boolean {
  const off = (p: Point) => Math.abs(ground(p) - outpost.levelMeters) > CASTLE_OUTPOST_FLOOR_TOLERANCE_METERS;
  if (outpost.kind === "tower") return !off(polygonCentroid(outpost.outline));
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2));
    for (let k = 0; k <= n; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (pointInPolygon(p, outpost.outline) && off(p)) return false;
    }
  }
  return true;
}

/** `outposts` numbered again from the gate down (§4.4), after some were dropped. */
export function renumberCastleOutposts(outposts: readonly CastleOutpost[]): CastleOutpost[] {
  return [...outposts].sort((a, b) => a.k - b.k).map((o, k) => ({ ...o, k, id: castleOutpostId(k, o.kind) }));
}
