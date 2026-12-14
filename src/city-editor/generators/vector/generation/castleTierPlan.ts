/**
 * The stepped castle's spine, tiers and the placing of its buildings on them (docs/plan/ce-meshless-fort-stepped-
 * castle.md §3.2, §4.3, §6.1, stage P2): pure functions of the summit, the spine and the ground.
 */
import { pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { FortReliefClass } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import {
  CASTLE_GATE_WARD_TIER_MAX,
  CASTLE_INNER_CLIMB_MAX_METERS,
  CASTLE_WARD_TIER_MAX,
  type CastleTier,
  type CastleTierRole,
  castleTierId,
  TIER_CORRIDOR_RISE_METERS,
  TIER_MIN_AREA_M2,
  TIER_STEP_METERS,
  tierBed,
  tierFloor,
  tierStepKind
} from "./castleTiers";

/** How many tiers a castle of each class stands on (§4.1, §11). */
export const CASTLE_TIER_COUNT: Record<FortReliefClass, readonly [number, number]> = {
  hill: [1, 2],
  upland: [2, 5],
  mountain: [3, 7]
};
/** A tier's stretch of the spine: at least, and at most (§4.3; one tier holds no more of a long ramp). */
const BAND_MIN_METERS = 8;
const BAND_MAX_METERS = 60;
/** On ground too gentle to step a tier down within `BAND_MAX_METERS`, a tier reaches on to this. */
const BAND_GENTLE_MAX_METERS = 160;
/** Half the width of a tier across the spine: at least (a gate ward's passage and its walls), and at most. */
const HALF_WIDTH_MIN_METERS = 5;
const HALF_WIDTH_MAX_METERS = 30;
/** The spine and the ground are read this finely. */
const SPINE_STEP_METERS = 2;
const GROUND_STEP_METERS = 3;
/** A corridor between tiers apart leaves at least this much of the spine between them. */
const CORRIDOR_GAP_METERS = 4;
/** The first tier's strip reaches this far back into the summit's ward along the spine. */
const SUMMIT_OVERLAP_METERS = 6;

export interface CastleTierPlanInput {
  /** The summit's ward: its outline and floor (tier 0). */
  summit: { outline: Point[]; levelMeters: number };
  /** From the summit down to the gate plateau (§3.2). */
  spine: Point[];
  /** The ground before the castle's own earthworks. */
  ground: (p: Point) => number;
  /** Ground a tier may not cover (water). */
  blocked?: (p: Point) => boolean;
  reliefClass: FortReliefClass;
  /** Rock takes the deeper cut (§5.2): every tier of a castle on a rock mass. */
  on: "rock" | "soft";
  /** The curtain's target area (`fortTargetCurtainArea`): tiers are added to reach it, past the class's least count. */
  targetAreaM2: number;
}

export interface CastleTierLink {
  /** The upper tier's `n`; the lower is the next. */
  upper: number;
  stepMeters: number;
  /** Tiers side by side meet at a retaining wall; tiers apart are joined by a corridor (§4.2, §7). */
  touching: boolean;
  kind: ReturnType<typeof tierStepKind>;
}

export interface CastleTierPlan {
  tiers: CastleTier[];
  links: CastleTierLink[];
  spine: Point[];
  /** Why the tiers stopped where they did. */
  stop: "count" | "climb" | "area" | "spine" | "ground";
}

/** Distance along `line` to each of its points. */
function stations(line: readonly Point[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++)
    out.push(out[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return out;
}

interface Spine {
  line: Point[];
  at: number[];
  length: number;
}

function spineOf(line: readonly Point[]): Spine {
  const clean = line.filter(
    (p, i) => i === 0 || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-6
  ) as Point[];
  const at = stations(clean);
  return { line: clean, at, length: at.at(-1) ?? 0 };
}

/** The segment `s` lies on: the first whose end is at or past it. */
function segmentAt(spine: Spine, s: number): number {
  for (let i = 1; i < spine.line.length; i++) if (spine.at[i] >= s - 1e-9) return i - 1;
  return Math.max(0, spine.line.length - 2);
}

function pointAt(spine: Spine, s: number): Point {
  const i = segmentAt(spine, s),
    a = spine.line[i],
    b = spine.line[i + 1] ?? a,
    span = spine.at[i + 1] - spine.at[i] || 1,
    t = Math.min(1, Math.max(0, (s - spine.at[i]) / span));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function segmentNormal(spine: Spine, i: number): Point {
  const a = spine.line[i],
    b = spine.line[i + 1] ?? a,
    d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
}

/** The left-hand normal at `s`: the segment's, or the mean of the two at a vertex, so tiers meeting there share it. */
function normalAt(spine: Spine, s: number): Point {
  const vertex = spine.at.findIndex(v => Math.abs(v - s) < 1e-6);
  if (vertex > 0 && vertex < spine.line.length - 1) {
    const a = segmentNormal(spine, vertex - 1),
      b = segmentNormal(spine, vertex),
      m: Point = [a[0] + b[0], a[1] + b[1]],
      d = Math.hypot(m[0], m[1]);
    return d > 1e-6 ? [m[0] / d, m[1] / d] : a;
  }
  return segmentNormal(spine, segmentAt(spine, s));
}

/** The strip `half` either side of the spine from `from` to `to`, or nothing where it folds over itself. */
function strip(spine: Spine, from: number, to: number, half: number): Point[] | undefined {
  const stops = [from, ...spine.at.filter(v => v > from + 1e-6 && v < to - 1e-6), to];
  const left: Point[] = [],
    right: Point[] = [];
  for (const s of stops) {
    const p = pointAt(spine, s),
      n = normalAt(spine, s);
    left.push([p[0] + n[0] * half, p[1] + n[1] * half]);
    right.push([p[0] - n[0] * half, p[1] - n[1] * half]);
  }
  const ring = [...left, ...right.reverse()];
  return simpleContour(ring, true) ? ring : undefined;
}

/** Points of `ring`, along its edges and on a lattice inside it, where the ground is read. */
function groundSamples(ring: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / GROUND_STEP_METERS));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]);
  const first = (v: number) => Math.ceil(v / GROUND_STEP_METERS) * GROUND_STEP_METERS;
  for (let y = first(Math.min(...ys)); y < Math.max(...ys); y += GROUND_STEP_METERS)
    for (let x = first(Math.min(...xs)); x < Math.max(...xs); x += GROUND_STEP_METERS)
      if (pointInPolygon([x, y], ring as Point[])) out.push([x, y]);
  return out;
}

const largestPiece = (pieces: { outer: Point[] }[]) =>
  pieces.reduce<{ outer: Point[] } | undefined>(
    (best, p) => (!best || Math.abs(polygonArea(p.outer)) > Math.abs(polygonArea(best.outer)) ? p : best),
    undefined
  );

/**
 * The roles of `count` tiers down the spine (§4.1): the summit, the wards below it (upper first), and past the wards'
 * four the gate wards; the lowest of three or more is the gate ward.
 */
export function castleTierRoles(count: number): CastleTierRole[] {
  if (count <= 1) return ["summit"];
  if (count === 2) return ["summit", "lower-ward"];
  const middle = count - 2,
    wards = Math.min(middle, CASTLE_WARD_TIER_MAX - 1),
    gates = Math.min(CASTLE_GATE_WARD_TIER_MAX, count - 1 - wards),
    upper = Math.ceil(wards / 2);
  return [
    "summit",
    ...Array.from({ length: wards }, (_, i): CastleTierRole => (i < upper ? "upper-ward" : "lower-ward")),
    ...Array.from({ length: gates }, (): CastleTierRole => "gate-ward")
  ];
}

/**
 * The castle's tiers down its spine (§4.3): from where the spine leaves the summit, each tier takes the longest stretch
 * whose ground one floor holds (§5.2) a retaining wall's step below the tier above it (§4.2), then widens across the
 * spine while its floor still holds. Where no floor holds, the spine is a corridor to the next tier (up to 40 m). The
 * tiers stop at the class's most, its climb (§4.2), or once they hold the curtain's target area past its least count.
 */
export function planCastleTiers(input: CastleTierPlanInput): CastleTierPlan {
  const spine = spineOf(input.spine),
    cache = new Map<string, number>(),
    ground = (p: Point) => {
      const key = `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
      let h = cache.get(key);
      if (h === undefined) {
        h = input.ground(p);
        cache.set(key, h);
      }
      return h;
    },
    [leastCount, mostCount] = CASTLE_TIER_COUNT[input.reliefClass],
    climbLimit = CASTLE_INNER_CLIMB_MAX_METERS[input.reliefClass],
    summitRing = input.summit.outline;
  const summitGround = groundSamples(summitRing).map(ground),
    tiers: Omit<CastleTier, "id" | "role">[] = [
      {
        n: 0,
        outline: summitRing,
        levelMeters: input.summit.levelMeters,
        bed: tierBed(
          input.summit.levelMeters,
          { low: Math.min(...summitGround), high: Math.max(...summitGround) },
          input.on
        )
      }
    ],
    links: CastleTierLink[] = [];
  let taken = [{ outer: summitRing, holes: [] as Point[][] }],
    area = Math.abs(polygonArea(summitRing)),
    stop: CastleTierPlan["stop"] = "spine";
  // Where the spine leaves the summit's ward: the first tier's strip starts a little inside it, so the floor left once
  // the summit is taken from it meets the summit's outline without a gap.
  let start = 0;
  while (start < spine.length && pointInPolygon(pointAt(spine, start), summitRing)) start += SPINE_STEP_METERS;
  start = Math.max(0, start - SUMMIT_OVERLAP_METERS);
  let touching = true;

  /**
   * The floor of the strip from `from` to `to`, `half` wide, less what the tiers above have taken, if it holds and
   * steps rightly below `above`.
   */
  const floorOf = (from: number, to: number, half: number, above: number, joined: boolean) => {
    const band = strip(spine, from, to, half);
    if (!band) return undefined;
    let piece: { outer: Point[] } | undefined;
    try {
      piece = largestPiece(regionBoolean([{ outer: band, holes: [] }], taken, "difference"));
    } catch {
      return undefined;
    }
    if (!piece || piece.outer.length < 3) return undefined;
    const ring = piece.outer,
      points = groundSamples(ring);
    if (input.blocked && points.some(input.blocked)) return undefined;
    const heights = points.map(ground),
      floor = tierFloor({ low: Math.min(...heights), high: Math.max(...heights) }, input.on);
    if (!floor) return undefined;
    const step = above - floor.levelMeters;
    if (step < TIER_STEP_METERS.min) return "gentle" as const;
    if (step > (joined ? TIER_STEP_METERS.max : TIER_CORRIDOR_RISE_METERS)) return undefined;
    return { ring, floor, step };
  };

  while (true) {
    const last = tiers.at(-1)!;
    if (tiers.length >= mostCount) {
      stop = "count";
      break;
    }
    if (input.summit.levelMeters - last.levelMeters >= climbLimit - TIER_STEP_METERS.min) {
      stop = "climb";
      break;
    }
    if (tiers.length >= leastCount && area >= input.targetAreaM2) {
      stop = "area";
      break;
    }
    if (start + BAND_MIN_METERS > spine.length) {
      stop = "spine";
      break;
    }
    // The longest stretch that holds one floor a step below the last.
    // On gentle ground the stretch reaches on until it falls a step, rather than leave a corridor.
    let band: { to: number; floor: Exclude<ReturnType<typeof floorOf>, "gentle" | undefined> } | undefined;
    for (let to = start + BAND_MIN_METERS; to <= spine.length; to += SPINE_STEP_METERS) {
      const f = floorOf(start, to, HALF_WIDTH_MIN_METERS, last.levelMeters, touching);
      if (f && f !== "gentle") band = { to, floor: f };
      else if (band) break;
      if (to >= start + (f === "gentle" ? BAND_GENTLE_MAX_METERS : BAND_MAX_METERS)) break;
    }
    if (!band) {
      // No floor here: the spine runs on as a corridor, while the tier above is no more than a corridor's climb up.
      const next = start + CORRIDOR_GAP_METERS;
      if (next >= spine.length || last.levelMeters - ground(pointAt(spine, next)) > TIER_CORRIDOR_RISE_METERS) {
        stop = next >= spine.length ? "spine" : "ground";
        break;
      }
      start = next;
      touching = false;
      continue;
    }
    // Widen across the spine while the floor holds.
    let best = band.floor;
    for (let half = HALF_WIDTH_MIN_METERS + 1; half <= HALF_WIDTH_MAX_METERS; half++) {
      const f = floorOf(start, band.to, half, last.levelMeters, touching);
      if (!f || f === "gentle") break;
      best = f;
    }
    const n = tiers.length,
      piece = { outer: best.ring };
    // Roles are known once the count is: every tier is first asked for a gate ward's least floor.
    if (Math.abs(polygonArea(piece.outer)) < TIER_MIN_AREA_M2["gate-ward"]) {
      start = band.to;
      touching = false;
      continue;
    }
    tiers.push({ n, outline: piece.outer, levelMeters: best.floor.levelMeters, bed: best.floor.bed });
    links.push({
      upper: n - 1,
      stepMeters: best.step,
      touching,
      kind: touching ? tierStepKind(best.step) : "corridor"
    });
    area += Math.abs(polygonArea(piece.outer));
    try {
      taken = regionBoolean(taken, [{ outer: piece.outer, holes: [] }], "union");
    } catch {
      taken = [...taken, { outer: piece.outer, holes: [] }];
    }
    start = band.to;
    touching = true;
  }
  const roles = castleTierRoles(tiers.length);
  return {
    tiers: tiers.map((t, i) => ({ ...t, role: roles[i], id: castleTierId(t.n, roles[i]) })),
    links,
    spine: spine.line,
    stop
  };
}

/** Where a building of the castle belongs (§6.1): its tier's role first, the others after it. */
const PREFERRED: { match: (id: string) => boolean; roles: CastleTierRole[] }[] = [
  { match: id => id.startsWith("fort.keep-tower."), roles: ["summit", "upper-ward"] },
  { match: id => id === "fort.officers-hall" || id === "fort.chapel", roles: ["summit", "upper-ward"] },
  {
    match: id =>
      id.startsWith("fort.barracks.") ||
      id === "fort.curtain-barracks.module" ||
      id === "fort.armory-smithy" ||
      id === "fort.infirmary",
    roles: ["upper-ward", "lower-ward"]
  },
  {
    match: id => id === "fort.stables" || id === "fort.granary" || id === "fort.well-cistern",
    roles: ["lower-ward", "upper-ward"]
  },
  {
    match: id => id.startsWith("fort.gatehouse.") || id === "fort.guard-post" || id === "fort.barbican-gate",
    roles: ["gate-ward", "lower-ward"]
  }
];

export interface CastleComponent {
  id: string;
  /** The fort facility catalogue's id (`fortFacilityId`), which says where it belongs. */
  kind: string;
  widthMeters: number;
  depthMeters: number;
}

export interface PlacedCastleComponent {
  id: string;
  tier: number;
  footprint: Point[];
}

/** The tiers a component is tried on, in order: its roles', then down the spine, then up it. */
function tierOrder(kind: string, tiers: readonly CastleTier[]): number[] {
  const roles = PREFERRED.find(p => p.match(kind))?.roles ?? ["upper-ward", "lower-ward"],
    first = roles.flatMap(r => tiers.filter(t => t.role === r).map(t => t.n)),
    // A summit-bound building with no ward of its role goes on the summit; the rest go down from their first tier.
    from = first.length ? Math.min(...first) : tiers.length - 1;
  return [
    ...new Set([
      ...first,
      ...tiers.filter(t => t.n >= from).map(t => t.n),
      ...tiers
        .filter(t => t.n < from)
        .map(t => t.n)
        .reverse()
    ])
  ];
}

function rect(c: Point, angle: number, width: number, depth: number): Point[] {
  const u: Point = [Math.cos(angle), Math.sin(angle)],
    v: Point = [-u[1], u[0]],
    w = width / 2,
    d = depth / 2;
  return [
    [c[0] - u[0] * w - v[0] * d, c[1] - u[1] * w - v[1] * d],
    [c[0] + u[0] * w - v[0] * d, c[1] + u[1] * w - v[1] * d],
    [c[0] + u[0] * w + v[0] * d, c[1] + u[1] * w + v[1] * d],
    [c[0] - u[0] * w + v[0] * d, c[1] - u[1] * w + v[1] * d]
  ];
}

/** Whether two convex rings overlap (separating axes). */
function convexOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  for (const ring of [a, b])
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        q = ring[(i + 1) % ring.length],
        axis: Point = [-(q[1] - p[1]), q[0] - p[0]];
      const project = (r: readonly Point[]) => r.map(x => x[0] * axis[0] + x[1] * axis[1]);
      const pa = project(a),
        pb = project(b);
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
    }
  return true;
}

/** Whether `footprint` lies inside `ring`, its outline everywhere at least `inset` from the ring's. */
function within(footprint: readonly Point[], ring: readonly Point[], inset: number): boolean {
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i],
      b = footprint[(i + 1) % footprint.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let k = 0; k < n; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (!pointInPolygon(p, ring as Point[]) || distanceToRing(p, ring) < inset) return false;
    }
  }
  // A notch of the ring reaching into the footprint.
  return !ring.some(p => pointInPolygon(p, footprint as Point[]));
}

const distanceToRing = (p: Point, ring: readonly Point[]) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = dx * dx + dy * dy,
      t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  }
  return best;
};

/**
 * The castle's buildings on its tiers (§6.1): each on the first tier of its order (`PREFERRED`) where it fits inside
 * the floor `insetMeters` within the tier's outline (the curtain and the walk at its foot), clear of the others by
 * `gapMeters`; along the spine or across it, against the walls before the middle. The largest go first. What no
 * tier holds is left out (`unplaced`).
 */
export function placeCastleComponents(
  tiers: readonly CastleTier[],
  components: readonly CastleComponent[],
  options: { insetMeters: number; gapMeters: number; spine: readonly Point[] }
): { placed: PlacedCastleComponent[]; unplaced: string[] } {
  const floors = new Map(tiers.map(t => [t.n, t.outline]));
  const spine = spineOf(options.spine as Point[]),
    alongSpine = (c: Point) => {
      let best = { d: Infinity, angle: 0 };
      for (let i = 1; i < spine.line.length; i++) {
        const a = spine.line[i - 1],
          b = spine.line[i],
          m: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          d = Math.hypot(c[0] - m[0], c[1] - m[1]);
        if (d < best.d) best = { d, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
      }
      return best.angle;
    };
  const placed: PlacedCastleComponent[] = [],
    clear: Point[][] = [],
    unplaced: string[] = [];
  const order = [...components].sort((a, b) => b.widthMeters * b.depthMeters - a.widthMeters * a.depthMeters);
  for (const c of order) {
    let done: PlacedCastleComponent | undefined;
    for (const n of tierOrder(c.kind, tiers)) {
      const floor = floors.get(n);
      if (!floor) continue;
      const centre = polygonCentroid(floor),
        angle = alongSpine(centre),
        xs = floor.map(p => p[0]),
        ys = floor.map(p => p[1]);
      let best: { footprint: Point[]; score: number } | undefined;
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += 2)
        for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) {
          const p: Point = [x, y];
          if (
            !pointInPolygon(p, floor) ||
            distanceToRing(p, floor) < options.insetMeters + Math.min(c.widthMeters, c.depthMeters) / 2
          )
            continue;
          for (const turn of [0, Math.PI / 2]) {
            const footprint = rect(p, angle + turn, c.widthMeters, c.depthMeters);
            if (!within(footprint, floor, options.insetMeters)) continue;
            const padded = rect(
              p,
              angle + turn,
              c.widthMeters + options.gapMeters * 2,
              c.depthMeters + 2 * options.gapMeters
            );
            if (clear.some(o => convexOverlap(padded, o))) continue;
            // Against the walls: the nearer its side to the floor's edge, the better.
            const score = distanceToRing(p, floor) - Math.min(c.widthMeters, c.depthMeters) / 2;
            if (!best || score < best.score) best = { footprint, score };
          }
        }
      if (best) {
        done = { id: c.id, tier: n, footprint: best.footprint };
        break;
      }
    }
    if (done) {
      placed.push(done);
      clear.push(done.footprint);
    } else unplaced.push(c.id);
  }
  return { placed, unplaced };
}

/** The tiers' total floor, m². */
export const castleTierArea = (tiers: readonly CastleTier[]) =>
  tiers.reduce((n, t) => n + regionArea({ outer: t.outline, holes: [] }), 0);
