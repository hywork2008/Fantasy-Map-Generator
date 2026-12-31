import { nearestOnPolyline, pointInPolygon, polygonArea, simplifyPolyline } from "@/city-editor/generators/geom";
import { makeRng, type Rng } from "@/city-editor/generators/prng";
import type {
  BurgagePlot,
  RoadsideArm,
  RoadsideBlock,
  RoadsideLane,
  RoadsideVillagePlan
} from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/geometry";
import { drawIn, fillLength, LANE_CLEARANCE_METERS } from "./frame";
import { VILLAGE_PERCH_METERS, VILLAGE_TOFT_PROFILE, type VillageToftProfile } from "./profiles";

/**
 * A village laid along its roads (docs/plan/ce-meshless-roadside-burgage-village.md §5.3–§5.6): rectangular blocks
 * of tofts fronting each arm out of the centre, a cross lane before every block, a back lane behind each row, and a
 * second row of blocks on the back lanes. Every place a plot could go is laid out first, centre outward; the plots
 * the village needs are then taken nearest the centre first by road distance, weighted by kind (§5.6): a first
 * reach of the roads, the roads beyond it, splitting tofts near the centre, and the second row.
 */
export interface RoadsideVillageInput {
  seed: string;
  /** Roads out of the centre, from the centre outward. */
  arms: readonly RoadsideArm[];
  /** Dwellings the village needs; plots when `dwellingsOf` is absent. */
  need: number;
  /** Dwellings a plot of this frontage holds (one when absent). A split that holds no more is never taken. */
  dwellingsOf?: (frontageMeters: number) => number;
  /** Ground no block may touch: water, reserved sites, the village centre. */
  obstacles?: readonly Point[][];
  /** Blocks keep within this distance of the centre on either axis (the map's edge). */
  halfExtentMeters?: number;
  /** A street green (plan §5.2, V-R11): the road widens to this width between the plot fronts along the first
   * `lengthMeters` of one arm; the tofts face the green across it. */
  green?: { armId: string; widthMeters: number; lengthMeters: number };
  /** Half the road's own width: the green's lawns start this far from its centre line. */
  roadHalfWidthMeters?: number;
  profile?: VillageToftProfile;
  /** A hamlet's one row of tofts along its roads (docs/plan/ce-meshless-burg-group-generation.md §5.2.5): no second
   * row behind it and no back lane. */
  singleRow?: boolean;
}

type Side = "left" | "right";

/** `s` along a chord of an arm, `t` away from the road on one side of it. */
export interface Frame {
  origin: Point;
  u: Point;
  v: Point;
}

interface Chord {
  frame: Record<Side, Frame>;
  length: number;
  /** Road distance from the centre at the chord's start. */
  along: number;
}

interface Potential {
  id: string;
  armId: string;
  side: Side;
  tier: 1 | 2;
  frame: Frame;
  along: number;
  s0: number;
  /** Front offset from the chord. */
  t0: number;
  depth: number;
  /** Tier 1: the back lane behind it and the cross lane before it. */
  backLane: number;
  crossLane: number;
  widths: number[];
  parent?: Potential;
  /** Tier 1 on a green: its lawn runs from the road's edge to its front. */
  green?: { from: number; to: number };
}

interface Candidate {
  /** On a village's own lane: taken after every plot on the roads. */
  lane: boolean;
  cost: number;
  order: number;
  gain: number;
  potential: Potential;
  plot: number;
  kind: "plot" | "split" | "split2";
}

const EPS = 1e-6;
const ASIDE_METERS = 0.1;
/** A green's lawn keeps this far off the road's edge; a path runs along the plot fronts across it, as tracks ran
 * along the homesteads on a green (Thorpe 1949: each homestead was entered directly off the green). */
const GREEN_PATH_METERS = 2;
const GREEN_ROAD_MARGIN_METERS = 0.5;
const GREEN_FRONT_MARGIN_METERS = GREEN_PATH_METERS + 2 * LANE_CLEARANCE_METERS;
/** Steps a blocked block takes: shallower first, then further out. */
const DEPTH_STEP_METERS = 2.5;
const ADVANCE_STEP_METERS = 4;

export const at = (f: Frame, s: number, t: number): Point => [
  f.origin[0] + f.u[0] * s + f.v[0] * t,
  f.origin[1] + f.u[1] * s + f.v[1] * t
];

export const quad = (f: Frame, s0: number, s1: number, t0: number, t1: number): Point[] => {
  const ring = [at(f, s0, t0), at(f, s1, t0), at(f, s1, t1), at(f, s0, t1)];
  return polygonArea(ring) < 0 ? ring.reverse() : ring;
};

/** A plot whose back corners lie `left` and `right` off square. */
const skewed = (f: Frame, s0: number, s1: number, t0: number, t1: number, left: number, right: number): Point[] => {
  const ring = [at(f, s0, t0), at(f, s1, t0), at(f, s1 + right, t1), at(f, s0 + left, t1)];
  return polygonArea(ring) < 0 ? ring.reverse() : ring;
};

/** Uneven widths within bounds that fill `length` exactly, `wanted` of them where the bounds allow it; undefined where no
 * number of plots does. */
export function unevenWidths(length: number, [min, max]: readonly [number, number], rng: Rng, wanted?: number) {
  const fewest = Math.max(1, Math.ceil(length / max - EPS)),
    most = Math.floor(length / min + EPS);
  if (fewest > most) return undefined;
  const count = wanted === undefined ? rng.int(fewest, most + 1) : Math.min(most, Math.max(fewest, wanted)),
    widths: { width: number }[] = [];
  // Each is drawn between what the bounds allow it and what they leave to those after it.
  for (let i = 0, left = length; i < count; i++) {
    const after = count - 1 - i,
      width = after ? rng.range(Math.max(min, left - after * max), Math.min(max, left - after * min)) : left;
    widths.push({ width });
    left -= width;
  }
  return widths;
}

function chordsOf(arm: RoadsideArm, profile: VillageToftProfile): Chord[] {
  const line = simplifyPolyline(arm.points as Point[], profile.easeToleranceMeters),
    chords: Chord[] = [];
  let along = arm.from ?? 0;
  for (let i = 1; i < line.length && along < profile.armMeters.max; i++) {
    const a = line[i - 1],
      b = line[i],
      full = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (full < EPS) continue;
    const u: Point = [(b[0] - a[0]) / full, (b[1] - a[1]) / full];
    chords.push({
      frame: { left: { origin: a, u, v: [-u[1], u[0]] }, right: { origin: a, u, v: [u[1], -u[0]] } },
      length: Math.min(full, profile.armMeters.max - along),
      along
    });
    along += full;
  }
  return chords;
}

/** Strict crossing of two segments: touching ends do not count. */
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = side(c, d, a),
    d2 = side(c, d, b),
    d3 = side(a, b, c),
    d4 = side(a, b, d);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

function pointSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l2 = dx * dx + dy * dy,
    k = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy);
}

/**
 * Where the road crosses the frame's line `s = at`, nearest the front: a cross lane runs square to its block from
 * there, so it neither cuts a corner of a plot nor stops short of the road. The nearest point of the road when the
 * line misses it, or meets only a leg of a winding road further than `farthest` from the front.
 */
function roadAcross(f: Frame, at: number, front: number, road: readonly Point[], farthest = Infinity): Point {
  const local = road.map(p => {
    const x = p[0] - f.origin[0],
      y = p[1] - f.origin[1];
    return [x * f.u[0] + y * f.u[1], x * f.v[0] + y * f.v[1]] as const;
  });
  let best: number | undefined;
  for (let i = 1; i < local.length; i++) {
    const [s0, t0] = local[i - 1],
      [s1, t1] = local[i];
    if ((s0 - at) * (s1 - at) > 0 || s0 === s1) continue;
    const t = t0 + ((t1 - t0) * (at - s0)) / (s1 - s0);
    if (best === undefined || Math.abs(front - t) < Math.abs(front - best)) best = t;
  }
  return best === undefined || Math.abs(front - best) > farthest
    ? nearestOnPolyline(
        [f.origin[0] + f.u[0] * at + f.v[0] * front, f.origin[1] + f.u[1] * at + f.v[1] * front],
        road as Point[]
      ).point
    : [f.origin[0] + f.u[0] * at + f.v[0] * best, f.origin[1] + f.u[1] * at + f.v[1] * best];
}

/** A cross lane from the road `from` to the back lane `to`. One that joins the road aside of its own line first runs
 * before the plots' fronts to `corner`, not through them, where the profile asks it. */
function crossLanePoints(from: Point, corner: Point, to: Point, f: Frame, around: boolean): Point[] {
  const aside = Math.abs((from[0] - corner[0]) * f.u[0] + (from[1] - corner[1]) * f.u[1]);
  return around && aside > ASIDE_METERS ? [from, corner, to] : [from, to];
}

/**
 * How far the road runs to the frame's side of its chord (`t`, never below 0) between `s = from` and `s = to`. A
 * leg crossing the stretch counts where it enters and leaves it, not only at its vertices: a leg off the chord by a
 * few centimetres with no vertex in the stretch (a straight road with a gate point near the centre) still puts the
 * road that far into the block's front.
 */
export function roadStray(f: Frame, road: readonly Point[], from: number, to: number): number {
  const local = road.map(p => {
    const x = p[0] - f.origin[0],
      y = p[1] - f.origin[1];
    return [x * f.u[0] + y * f.u[1], x * f.v[0] + y * f.v[1]] as const;
  });
  const lo = from - EPS,
    hi = to + EPS;
  let stray = 0;
  const inside = (s: number) => s >= lo && s <= hi;
  for (const [s, t] of local) if (inside(s)) stray = Math.max(stray, t);
  for (let i = 1; i < local.length; i++) {
    const [s0, t0] = local[i - 1],
      [s1, t1] = local[i];
    if (s0 === s1) continue;
    for (const s of [lo, hi])
      if ((s0 - s) * (s1 - s) < 0) stray = Math.max(stray, t0 + ((t1 - t0) * (s - s0)) / (s1 - s0));
  }
  return stray;
}

const edges = (ring: Point[]) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as const);

/** Distance from a segment to a convex ring: zero when it enters the ring. */
export function segmentRingDistance(a: Point, b: Point, ring: Point[]): number {
  if (pointInPolygon(a, ring) || pointInPolygon(b, ring)) return 0;
  let best = Infinity;
  for (const [c, d] of edges(ring)) {
    if (crosses(a, b, c, d)) return 0;
    best = Math.min(best, pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
  }
  return best;
}

/** Overlap of two convex rings with area in common; shared edges and corners do not count. */
function convexOverlap(a: Point[], b: Point[]): boolean {
  for (const ring of [a, b])
    for (const [p, q] of edges(ring)) {
      const n: Point = [q[1] - p[1], p[0] - q[0]],
        project = (r: Point[]) => r.map(x => x[0] * n[0] + x[1] * n[1]),
        pa = project(a),
        pb = project(b),
        scale = Math.hypot(...n) * 1e-6;
      if (Math.max(...pa) <= Math.min(...pb) + scale || Math.max(...pb) <= Math.min(...pa) + scale) return false;
    }
  return true;
}

/** Overlap of a convex ring and any simple polygon. */
export function polygonOverlap(convex: Point[], other: readonly Point[]): boolean {
  const ring = other as Point[];
  if (ring.some(p => pointInPolygon(p, convex)) || convex.some(p => pointInPolygon(p, ring))) return true;
  return edges(convex).some(([a, b]) => edges(ring).some(([c, d]) => crosses(a, b, c, d)));
}

export function planRoadsideBlocks(input: RoadsideVillageInput): RoadsideVillagePlan {
  const profile = input.profile ?? VILLAGE_TOFT_PROFILE,
    perches = profile.toftPerches.map(n => n * VILLAGE_PERCH_METERS),
    uneven = profile.frontageMeters,
    shortestToft = uneven ? uneven[0] : Math.min(...perches),
    arms = input.arms.filter(a => a.points.length >= 2),
    half = new Map(
      arms.map(a => [a.id, drawIn(makeRng(`${input.seed}:roadside:${a.id}:street`), profile.streetMeters) / 2])
    ),
    claims: Point[][] = [],
    box = (ring: readonly Point[]) => {
      const xs = ring.map(p => p[0]),
        ys = ring.map(p => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
    },
    apart = (a: readonly number[], b: readonly number[]) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1],
    obstacles = (input.obstacles ?? []).map(ring => ({ ring, box: box(ring) })),
    bound = input.halfExtentMeters ?? Infinity,
    centre = arms[0]?.points[0] ?? [0, 0],
    dwellingsOf = input.dwellingsOf ?? (() => 1),
    roadHalf = input.roadHalfWidthMeters ?? 2.5;

  const free = (ring: Point[]) => {
    const b = box(ring);
    return (
      b[0] >= centre[0] - bound &&
      b[2] <= centre[0] + bound &&
      b[1] >= centre[1] - bound &&
      b[3] <= centre[1] + bound &&
      !claims.some(c => convexOverlap(ring, c)) &&
      !obstacles.some(o => !apart(b, o.box) && polygonOverlap(ring, o.ring)) &&
      arms.every(arm => {
        const h = half.get(arm.id)! - EPS;
        return arm.points.slice(1).every((p, i) => segmentRingDistance(arm.points[i], p, ring) >= h);
      })
    );
  };

  // Tier 1, laid round robin over the arm sides by road distance, so the centre's corners go to the nearest blocks.
  interface Cursor {
    arm: RoadsideArm;
    side: Side;
    chords: Chord[];
    chord: number;
    s: number;
    depth?: number;
    chordDepth?: number;
    rng: Rng;
    /** One back lane width along the whole side, so the lanes behind its blocks join. */
    lane: number;
    blocks: number;
  }
  const cursors: Cursor[] = arms.flatMap(arm =>
    (["left", "right"] as const).map(side => {
      const rng = makeRng(`${input.seed}:roadside:${arm.id}:${side}`);
      return {
        arm,
        side,
        chords: chordsOf(arm, profile),
        chord: 0,
        s: 0,
        rng,
        lane: drawIn(rng, profile.backLaneMeters),
        blocks: 0
      };
    })
  );
  const tier1: Potential[] = [];
  const step = (c: Cursor): boolean => {
    const chord = c.chords[c.chord];
    if (!chord) return false;
    const f = chord.frame[c.side],
      [dMin, dMax] = profile.depthMeters.tier1;
    if (c.chordDepth === undefined) {
      const prev = c.depth;
      c.chordDepth = drawIn(
        c.rng,
        prev === undefined
          ? [dMin, dMax]
          : [Math.max(dMin, prev * (1 - profile.rowDepthStep)), Math.min(dMax, prev * (1 + profile.rowDepthStep))]
      );
    }
    const next = () => {
      c.chord++;
      c.s = 0;
      c.chordDepth = undefined;
      return true;
    };
    // The lanes' strips keep the plots a hair off their surfaces, as a burgage block's do (`LANE_CLEARANCE_METERS`).
    const cross = drawIn(c.rng, profile.crossLane.widthMeters) + 2 * LANE_CLEARANCE_METERS,
      lane = input.singleRow ? 0 : c.lane + 2 * LANE_CLEARANCE_METERS,
      length = drawIn(c.rng, profile.crossLane.spacingMeters);
    for (let s0 = c.s + cross; s0 + shortestToft <= chord.length; s0 += ADVANCE_STEP_METERS) {
      let s1 = Math.min(chord.length, s0 + length);
      // A tail too short for a toft joins the block.
      if (chord.length - s1 < shortestToft + cross) s1 = chord.length;
      // The road strays up to the ease tolerance from its chord: the front keeps the road's half width off it. The
      // stretch reaches a half width past the block's ends: a road at a slant to its chord comes nearer the front's
      // corner from beyond it than square across, and was turned away by a hair at every place along the chord.
      const reach = half.get(c.arm.id)!,
        stray = roadStray(f, c.arm.points as Point[], s0 - cross - reach, s1 + reach);
      const onGreen = input.green?.armId === c.arm.id && chord.along + s0 < input.green.lengthMeters,
        t0 = Math.max(half.get(c.arm.id)! + stray, onGreen ? input.green!.widthMeters / 2 : 0);
      // Where a winding road leaves its eased line, a cross lane would run past other blocks to reach it.
      const joinsWithin = profile.crossLane.reachMeters;
      if (joinsWithin && nearestOnPolyline(at(f, s0 - cross / 2, t0), c.arm.points as Point[]).dist > joinsWithin)
        continue;
      for (
        let depth = c.chordDepth;
        depth >= Math.max(dMin, c.chordDepth * (1 - profile.rowDepthStep)) - EPS;
        depth -= DEPTH_STEP_METERS
      ) {
        const claim = quad(f, s0 - cross, s1, t0, t0 + depth + lane);
        if (!free(claim)) continue;
        const widths = uneven
          ? unevenWidths(s1 - s0, uneven, c.rng)
          : fillLength(s1 - s0, () => ({ width: perches[c.rng.int(0, perches.length)] }), shortestToft * 0.8);
        if (!widths) break;
        claims.push(claim);
        tier1.push({
          id: `${c.arm.id}:${c.side}:t1:${c.blocks++}`,
          armId: c.arm.id,
          side: c.side,
          tier: 1,
          frame: f,
          along: chord.along,
          s0,
          t0,
          depth,
          backLane: lane,
          crossLane: cross,
          widths: widths.map(w => w.width),
          ...(onGreen
            ? { green: { from: roadHalf + stray + GREEN_ROAD_MARGIN_METERS, to: t0 - GREEN_FRONT_MARGIN_METERS } }
            : {})
        });
        c.depth = depth;
        c.s = s1;
        return s1 >= chord.length - EPS ? next() : true;
      }
    }
    return next();
  };
  const layTier1 = (open: Set<Cursor>) => {
    while (open.size) {
      const c = [...open].reduce((best, x) => {
        const da = (x.chords[x.chord]?.along ?? Infinity) + x.s,
          db = (best.chords[best.chord]?.along ?? Infinity) + best.s;
        return da < db ? x : best;
      });
      if (!step(c)) open.delete(c);
    }
  };

  // Tier 2 on the back lanes, behind each tier-1 block, shallower and less regular (§5.5).
  const tier2: Potential[] = [];
  const layTier2 = (row: readonly Potential[]) => {
    for (const p of row) {
      const rng = makeRng(`${input.seed}:roadside:${p.id}:t2`),
        [dMin, dMax] = profile.depthMeters.tier2,
        front = p.t0 + p.depth + p.backLane,
        length = p.widths.reduce((n, w) => n + w, 0);
      for (let depth = drawIn(rng, [dMin, dMax]); depth >= dMin - EPS; depth -= DEPTH_STEP_METERS) {
        const claim = quad(p.frame, p.s0, p.s0 + length, front, front + depth);
        if (!free(claim)) continue;
        const widths = uneven
          ? unevenWidths(length, uneven, rng)
          : fillLength(
              length,
              () => ({ width: drawIn(rng, profile.tier2FrontageMeters) }),
              profile.tier2FrontageMeters[0] * 0.8
            );
        if (!widths) break;
        claims.push(claim);
        tier2.push({
          ...p,
          id: p.id.replace(":t1:", ":t2:"),
          tier: 2,
          t0: front,
          depth,
          backLane: 0,
          crossLane: 0,
          widths: widths.map(w => w.width),
          parent: p
        });
        break;
      }
    }
  };
  // The roads' blocks first, both rows; then a village's lanes, on the ground the roads leave.
  const laneArms = new Set(arms.filter(a => a.lane).map(a => a.id));
  layTier1(new Set(cursors.filter(c => !laneArms.has(c.arm.id))));
  if (!input.singleRow) layTier2(tier1);
  const roadBlocks = tier1.length;
  layTier1(new Set(cursors.filter(c => laneArms.has(c.arm.id))));
  if (!input.singleRow) layTier2(tier1.slice(roadBlocks));

  // Take the plots by weighted road distance (§5.6).
  const candidates: Candidate[] = [],
    cost = (kind: keyof VillageToftProfile["cost"], along: number) =>
      profile.cost[kind].weight * along + profile.cost[kind].base;
  let order = 0;
  for (const p of [...tier1, ...tier2]) {
    const lane = laneArms.has(p.armId);
    let s = p.s0;
    p.widths.forEach((w, k) => {
      const along = p.along + s + w / 2;
      s += w;
      if (p.tier === 2) {
        candidates.push({
          lane,
          cost: cost("tier2", along + p.parent!.depth),
          order: order++,
          gain: dwellingsOf(w),
          potential: p,
          plot: k,
          kind: "plot"
        });
        return;
      }
      candidates.push({
        lane,
        cost: cost(along <= profile.armMeters.first ? "first" : "beyond", along),
        order: order++,
        gain: dwellingsOf(w),
        potential: p,
        plot: k,
        kind: "plot"
      });
      const halves = 2 * dwellingsOf(w / 2) - dwellingsOf(w),
        quarters = 4 * dwellingsOf(w / 4) - 2 * dwellingsOf(w / 2);
      if (w / 2 >= profile.minFrontageMeters && halves > 0)
        candidates.push({
          lane,
          cost: cost("split", along),
          order: order++,
          gain: halves,
          potential: p,
          plot: k,
          kind: "split"
        });
      if (w / 4 >= profile.minFrontageMeters && halves > 0 && quarters > 0)
        candidates.push({
          lane,
          cost: cost("secondSplit", along),
          order: order++,
          gain: quarters,
          potential: p,
          plot: k,
          kind: "split2"
        });
    });
  }
  candidates.sort(
    (a, b) => (profile.laneSpacingMeters ? 0 : Number(a.lane) - Number(b.lane)) || a.cost - b.cost || a.order - b.order
  );
  /** Plots taken from the front of each potential, and each tier-1 plot's pieces. */
  const taken = new Map<Potential, number>(),
    pieces = new Map<string, number>();
  const extent = (p: Potential) => p.s0 + p.widths.slice(0, taken.get(p) ?? 0).reduce((n, w) => n + w, 0);
  let placed = 0;
  for (const c of candidates) {
    if (placed >= input.need) break;
    const p = c.potential,
      key = `${p.id}:${c.plot}`,
      count = taken.get(p) ?? 0;
    if (c.kind === "plot") {
      if (count !== c.plot) continue;
      if (p.parent) {
        const end = p.s0 + p.widths.slice(0, c.plot + 1).reduce((n, w) => n + w, 0);
        if (end > extent(p.parent) + EPS) continue;
      }
      taken.set(p, count + 1);
      pieces.set(key, 1);
    } else if (c.kind === "split") {
      if (pieces.get(key) !== 1) continue;
      pieces.set(key, 2);
    } else {
      if (pieces.get(key) !== 2) continue;
      pieces.set(key, 4);
    }
    placed += c.gain;
  }

  const greens: Point[][] = [],
    blocks: RoadsideBlock[] = [],
    lanes: RoadsideLane[] = [];
  for (const p of [...tier1, ...tier2]) {
    const count = taken.get(p) ?? 0;
    if (!count) continue;
    const s1 = extent(p),
      f = p.frame,
      plots: BurgagePlot[] = [],
      skewRng = makeRng(`${input.seed}:roadside:${p.id}:skew`),
      skew = profile.backSkewMeters ?? 0;
    let s = p.s0,
      left = 0;
    for (let k = 0; k < count; k++) {
      const id = `${p.id}:p${k}`,
        n = pieces.get(`${p.id}:${k}`) ?? 1,
        w = p.widths[k] / n;
      for (let i = 0; i < n; i++, s += w) {
        // The block's own ends stay square to its lanes; the corners between plots move.
        const last = k === count - 1 && i === n - 1,
          right = skew && !last ? skewRng.range(-skew, skew) : 0;
        plots.push({
          id: n === 1 ? id : `${id}:${i}`,
          ring: skew ? skewed(f, s, s + w, p.t0, p.t0 + p.depth, left, right) : quad(f, s, s + w, p.t0, p.t0 + p.depth),
          front: [at(f, s, p.t0), at(f, s + w, p.t0)],
          frontageMeters: w,
          depthMeters: p.depth,
          kind: "plot",
          parent: id,
          undivided: n === 1
        });
        left = right;
      }
    }
    if (p.green) {
      if (p.green.to > p.green.from + 1) greens.push(quad(f, p.s0 - p.crossLane, s1, p.green.from, p.green.to));
      const path = p.t0 - LANE_CLEARANCE_METERS - GREEN_PATH_METERS / 2;
      lanes.push({
        id: `${p.id}:front`,
        armId: p.armId,
        side: p.side,
        kind: "front",
        widthMeters: GREEN_PATH_METERS,
        points: [at(f, p.s0 - p.crossLane, path), at(f, s1, path)]
      });
    }
    blocks.push({
      id: p.id,
      armId: p.armId,
      side: p.side,
      tier: p.tier,
      ring: quad(f, p.s0, s1, p.t0, p.t0 + p.depth),
      front: [at(f, p.s0, p.t0), at(f, s1, p.t0)],
      depthMeters: p.depth,
      plots
    });
    if (p.tier === 1) {
      const back = p.t0 + p.depth + p.backLane / 2,
        crossAt = p.s0 - p.crossLane / 2,
        armRoad = arms.find(a => a.id === p.armId)!.points as Point[];
      lanes.push({
        id: `${p.id}:cross`,
        armId: p.armId,
        side: p.side,
        kind: "cross",
        widthMeters: p.crossLane - 2 * LANE_CLEARANCE_METERS,
        // From the road's centre line, where it joins the road, to the back lane's far side.
        points: crossLanePoints(
          roadAcross(f, crossAt, p.t0, armRoad, profile.crossLane.reachMeters),
          at(f, crossAt, p.t0 - p.crossLane / 2),
          at(f, crossAt, p.t0 + p.depth + p.backLane),
          f,
          !!profile.crossLane.reachMeters
        )
      });
      // Behind the block and its cross lane: the back lanes of a row meet end to end. A hamlet's row has none.
      if (p.backLane > 0)
        lanes.push({
          id: `${p.id}:back`,
          armId: p.armId,
          side: p.side,
          kind: "back",
          widthMeters: p.backLane - 2 * LANE_CLEARANCE_METERS,
          points: [at(f, p.s0 - p.crossLane, back), at(f, s1, back)]
        });
    }
  }
  const shortfall = Math.max(0, input.need - placed);
  return {
    blocks,
    lanes,
    plots: blocks.reduce((n, b) => n + b.plots.length, 0),
    dwellings: placed,
    shortfall,
    reasons: shortfall ? ["village-capacity"] : [],
    greens
  };
}
