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
  CASTLE_TIER_MAX_COUNT,
  CASTLE_WARD_TIER_MAX,
  type CastleTier,
  type CastleTierBranch,
  type CastleTierRole,
  castleTierId,
  TIER_CORRIDOR_RISE_METERS,
  TIER_MIN_AREA_M2,
  TIER_STEP_METERS,
  tierBed,
  tierFloor,
  tierStepKind
} from "./castleTiers";

/** How many tiers one spine of a castle of each class stands on (§4.1, §11). */
export const CASTLE_TIER_COUNT: Record<FortReliefClass, readonly [number, number]> = {
  hill: [1, 2],
  upland: [2, 5],
  mountain: [3, 7]
};
/** A tier's stretch of the spine: at least, and at most (§4.3; kept compact so tiers follow the mountain's slope). */
const BAND_MIN_METERS = 8;
const BAND_MAX_METERS = 32;
/** On ground too gentle to step a tier down within `BAND_MAX_METERS`, a tier reaches on to this. */
const BAND_GENTLE_MAX_METERS = 100;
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
  /** From the summit down the way up, toward the foot hub: the lowest tier on it is the gate ward (§3.2). */
  spine: Point[];
  /** Optional secondary spines down opposite/flank mountain slopes (§3.2, P4b: 0–2 branches). */
  flankSpines?: Point[][];
  /** The ground before the castle's own earthworks. */
  ground: (p: Point) => number;
  /** Ground a tier may not cover (water). */
  blocked?: (p: Point) => boolean;
  reliefClass: FortReliefClass;
  /** Rock takes the deeper cut (§5.2): every tier of a castle on a rock mass. */
  on: "rock" | "soft";
  /** The curtain's target area (`fortTargetCurtainArea`): tiers are added to reach it, past the class's least count. */
  targetAreaM2: number;
  /** Whether tiers apart may be joined by a corridor (default); without, the tiers stop where no floor holds. */
  corridors?: boolean;
  /** The narrowest a tier may be either side of the spine (default 5 m): room for the curtain's inset and a court. */
  minHalfWidthMeters?: number;
  /**
   * How far past a tier's edge its ground is read too (default none): the towers on its curtain stand out over the
   * slope by about their radius, on the floor's footing.
   */
  edgeMarginMeters?: number;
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
    summitRing = input.summit.outline,
    minHalf = Math.max(HALF_WIDTH_MIN_METERS, input.minHalfWidthMeters ?? 0);
  const summitGround = groundSamples(summitRing).map(ground),
    tiers: Omit<CastleTier, "id" | "role">[] = [
      {
        n: 0,
        branch: "main",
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

  /** Walk one spine from the summit, appending tiers to `tiers` / `taken` / `links`. */
  const growAlong = (
    sp: Spine,
    branch: CastleTierBranch,
    maxNew: number,
    allowCorridors: boolean,
    stopAtArea: boolean
  ): CastleTierPlan["stop"] => {
    let start = 0;
    while (start < sp.length && pointInPolygon(pointAt(sp, start), summitRing)) start += SPINE_STEP_METERS;
    start = Math.max(0, start - SUMMIT_OVERLAP_METERS);
    let touching = true,
      parentIdx = 0,
      added = 0,
      branchStop: CastleTierPlan["stop"] = "spine";

    const floorOf = (from: number, to: number, half: number, above: number, joined: boolean) => {
      const band = strip(sp, from, to, half);
      if (!band) return undefined;
      const reaches = groundSamples(band).some(p =>
        taken.some(t => pointInPolygon(p, t.outer) && distanceToRing(p, t.outer) > 0.05)
      );
      let piece: { outer: Point[] } | undefined = { outer: band };
      if (reaches)
        try {
          piece = largestPiece(regionBoolean([{ outer: band, holes: [] }], taken, "difference"));
        } catch {
          return undefined;
        }
      if (!piece || piece.outer.length < 3) return undefined;
      const ring = piece.outer,
        margin = input.edgeMarginMeters ?? 0,
        wide = margin > 0 ? strip(sp, from, to, half + margin) : undefined,
        points = [
          ...groundSamples(ring),
          ...(wide ? groundSamples(wide).filter(p => !taken.some(t => pointInPolygon(p, t.outer))) : [])
        ];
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
      const parent = tiers[parentIdx]!;
      if (added >= maxNew || tiers.length >= CASTLE_TIER_MAX_COUNT) {
        branchStop = "count";
        break;
      }
      if (input.summit.levelMeters - parent.levelMeters >= climbLimit - TIER_STEP_METERS.min) {
        branchStop = "climb";
        break;
      }
      if (stopAtArea && tiers.length >= leastCount && area >= input.targetAreaM2) {
        branchStop = "area";
        break;
      }
      if (start + BAND_MIN_METERS > sp.length) {
        branchStop = "spine";
        break;
      }
      let band: { to: number; floor: Exclude<ReturnType<typeof floorOf>, "gentle" | undefined> } | undefined;
      for (let to = start + BAND_MIN_METERS; to <= sp.length; to += SPINE_STEP_METERS) {
        const f = floorOf(start, to, minHalf, parent.levelMeters, touching);
        if (f && f !== "gentle") band = { to, floor: f };
        else if (band) break;
        if (to >= start + (f === "gentle" ? BAND_GENTLE_MAX_METERS : BAND_MAX_METERS)) break;
      }
      if (!band) {
        const next = start + CORRIDOR_GAP_METERS;
        if (
          !allowCorridors ||
          next >= sp.length ||
          parent.levelMeters - ground(pointAt(sp, next)) > TIER_CORRIDOR_RISE_METERS
        ) {
          branchStop = next >= sp.length ? "spine" : "ground";
          break;
        }
        start = next;
        touching = false;
        continue;
      }
      let best = band.floor;
      for (let half = minHalf + 1; half <= Math.max(minHalf, HALF_WIDTH_MAX_METERS); half++) {
        const f = floorOf(start, band.to, half, parent.levelMeters, touching);
        if (!f || f === "gentle") break;
        best = f;
      }
      const n = tiers.length,
        piece = { outer: best.ring },
        minFloor = branch === "main" ? TIER_MIN_AREA_M2["gate-ward"] : TIER_MIN_AREA_M2["lower-ward"];
      if (Math.abs(polygonArea(piece.outer)) < minFloor) {
        start = band.to;
        touching = false;
        continue;
      }
      tiers.push({
        n,
        branch,
        parentN: parent.n,
        outline: piece.outer,
        levelMeters: best.floor.levelMeters,
        bed: best.floor.bed
      });
      links.push({
        upper: parent.n,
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
      parentIdx = n;
      added++;
      start = band.to;
      touching = true;
    }
    return branchStop;
  };

  stop = growAlong(spine, "main", mostCount - 1, input.corridors !== false, true);

  // Secondary spines down opposite / flank slopes (§3.2, §4.1, P4b): up to 3 flank tiers total across 0–2 branches.
  const flankBranches: readonly CastleTierBranch[] = ["flank-1", "flank-2"];
  let flankBudget = Math.min(3, CASTLE_TIER_MAX_COUNT - tiers.length);
  for (const [bi, rawFlank] of (input.flankSpines ?? []).slice(0, 2).entries()) {
    if (flankBudget <= 0 || rawFlank.length < 2) break;
    const before = tiers.length;
    growAlong(spineOf(rawFlank), flankBranches[bi]!, Math.min(2, flankBudget), false, false);
    flankBudget -= tiers.length - before;
  }

  // Assign roles per branch, then order `n` by role rank (`summit` -> `upper-ward` -> `lower-ward` -> `gate-ward`)
  // so saved earthworks keep monotonic role ranks (§5.4) even with multiple branches.
  const mainTiers = tiers.filter(t => (t.branch ?? "main") === "main"),
    hasFlanks = tiers.length > mainTiers.length,
    mainRoles = castleTierRoles(mainTiers.length);
  if (hasFlanks && mainTiers.length >= 2) mainRoles[mainRoles.length - 1] = "gate-ward";
  const mainRoleByN = new Map(mainTiers.map((t, i) => [t.n, mainRoles[i]!]));
  const flankIndex = new Map<CastleTierBranch, number>();
  const roleRank = (r: CastleTierRole) => (r === "summit" ? 0 : r === "upper-ward" ? 1 : r === "lower-ward" ? 2 : 3);
  const withRoles = tiers.map(t => {
    const branch = t.branch ?? "main";
    let role: CastleTierRole;
    if (branch === "main") role = mainRoleByN.get(t.n) ?? "lower-ward";
    else {
      const idx = flankIndex.get(branch) ?? 0;
      flankIndex.set(branch, idx + 1);
      role = idx === 0 ? "upper-ward" : "lower-ward";
    }
    return { ...t, role };
  });
  const ordered = [...withRoles].sort(
      (a, b) => roleRank(a.role) - roleRank(b.role) || b.levelMeters - a.levelMeters || a.n - b.n
    ),
    remap = new Map(ordered.map((t, i) => [t.n, i]));
  const named: CastleTier[] = ordered.map((t, i) => ({
    ...t,
    n: i,
    id: castleTierId(i, t.role),
    ...(t.parentN !== undefined ? { parentN: remap.get(t.parentN) } : {})
  }));
  const remappedLinks = links.map(l => ({ ...l, upper: remap.get(l.upper) ?? l.upper }));
  return {
    tiers: named,
    links: remappedLinks,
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

/** The tiers a component is tried on, in order: its roles' (balancing load across branches), then the rest. */
function tierOrder(kind: string, tiers: readonly CastleTier[], load: ReadonlyMap<number, number>): number[] {
  const roles = PREFERRED.find(p => p.match(kind))?.roles ?? ["upper-ward", "lower-ward"],
    byLoad = (list: readonly CastleTier[]) =>
      [...list].sort((a, b) => (load.get(a.n) ?? 0) - (load.get(b.n) ?? 0) || a.n - b.n).map(t => t.n),
    first = roles.flatMap(r => byLoad(tiers.filter(t => t.role === r))),
    from = first.length ? Math.min(...first) : tiers.length - 1;
  return [
    ...new Set([
      ...first,
      ...byLoad(tiers.filter(t => t.n >= from)),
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
  options: {
    insetMeters: number;
    gapMeters: number;
    spine: readonly Point[];
    /** The court inside the curtain: a building keeps `insetMeters` within it too. */
    court?: readonly Point[];
    /** The lattice candidates are tried on (default 2 m). */
    stepMeters?: number;
    /** Convex ground no building may take (a flight of steps, the gate's passage). */
    keepClear?: readonly Point[][];
  }
): { placed: PlacedCastleComponent[]; unplaced: string[] } {
  const floors = new Map(tiers.map(t => [t.n, t.outline])),
    court = options.court,
    step = options.stepMeters ?? 2;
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
  // Each floor's lattice once, nearest the walls first: a building takes the first point it fits on, against them.
  const lattices = new Map<number, { p: Point; d: number }[]>();
  const latticeOf = (n: number, floor: Point[]) => {
    let lattice = lattices.get(n);
    if (lattice) return lattice;
    const xs = floor.map(p => p[0]),
      ys = floor.map(p => p[1]);
    lattice = [];
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step)
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
        const p: Point = [x, y];
        if (!pointInPolygon(p, floor) || (court && !pointInPolygon(p, court as Point[]))) continue;
        lattice.push({ p, d: Math.min(distanceToRing(p, floor), court ? distanceToRing(p, court) : Infinity) });
      }
    lattice.sort((a, b) => a.d - b.d);
    lattices.set(n, lattice);
    return lattice;
  };
  const placed: PlacedCastleComponent[] = [],
    clear: Point[][] = [...(options.keepClear ?? [])],
    unplaced: string[] = [],
    tierLoad = new Map<number, number>();
  const tierAngle = (n: number, floor: Point[]) => {
    const tier = tiers.find(t => t.n === n),
      parent = tier ? castleTierParent(tiers, tier) : undefined;
    if (parent) {
      const a = polygonCentroid(parent.outline),
        b = polygonCentroid(floor);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1) return Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
    return alongSpine(polygonCentroid(floor));
  };
  const order = [...components].sort((a, b) => b.widthMeters * b.depthMeters - a.widthMeters * a.depthMeters);
  for (const c of order) {
    let done: PlacedCastleComponent | undefined;
    for (const n of tierOrder(c.kind, tiers, tierLoad)) {
      const floor = floors.get(n);
      if (!floor) continue;
      const angle = tierAngle(n, floor),
        reach = options.insetMeters + Math.min(c.widthMeters, c.depthMeters) / 2;
      for (const { p, d } of latticeOf(n, floor)) {
        if (d < reach) continue;
        for (const turn of [0, Math.PI / 2]) {
          const footprint = rect(p, angle + turn, c.widthMeters, c.depthMeters),
            padded = rect(
              p,
              angle + turn,
              c.widthMeters + options.gapMeters * 2,
              c.depthMeters + 2 * options.gapMeters
            );
          if (clear.some(o => convexOverlap(padded, o))) continue;
          if (!within(footprint, floor, options.insetMeters)) continue;
          if (court && !within(footprint, court, options.insetMeters)) continue;
          done = { id: c.id, tier: n, footprint };
          break;
        }
        if (done) break;
      }
      if (done) break;
    }
    if (done) {
      placed.push(done);
      clear.push(done.footprint);
      tierLoad.set(done.tier, (tierLoad.get(done.tier) ?? 0) + 1);
    } else unplaced.push(c.id);
  }
  return { placed, unplaced };
}

/** The tiers' total floor, m². */
export const castleTierArea = (tiers: readonly CastleTier[]) =>
  tiers.reduce((n, t) => n + regionArea({ outer: t.outline, holes: [] }), 0);

/** The floor's level at `p`: the tier it stands on, else the nearest. */
export function castleTierLevelAt(tiers: readonly CastleTier[], p: Point): number {
  const on = tiers.find(t => pointInPolygon(p, t.outline));
  if (on) return on.levelMeters;
  let best = tiers[0];
  let distance = Infinity;
  for (const t of tiers) {
    const d = distanceToRing(p, t.outline);
    if (d < distance) {
      distance = d;
      best = t;
    }
  }
  return best?.levelMeters ?? 0;
}

/**
 * Where two touching tiers meet (§6.3, §7): the longest run of the lower tier's outline that lies on the upper's,
 * or nothing for tiers apart.
 */
export function castleTierBoundary(upper: CastleTier, lower: CastleTier): Point[] | undefined {
  const ring = lower.outline,
    on = ring.map(p => distanceToRing(p, upper.outline) < 0.05);
  if (!on.some(Boolean) || on.every(Boolean)) return undefined;
  // Runs of shared vertices, read round the ring from a vertex off the boundary.
  const startAt = on.indexOf(false),
    runs: Point[][] = [];
  let run: Point[] = [];
  for (let k = 1; k <= ring.length; k++) {
    const i = (startAt + k) % ring.length;
    if (on[i]) run.push(ring[i]);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  const length = (line: Point[]) =>
    line.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);
  const best = runs.filter(r => r.length >= 2).sort((a, b) => length(b) - length(a))[0];
  return best && length(best) > 1 ? best : undefined;
}

/** A breastwork along a stepped castle's tier edge, and the flight of steps up to it (§7). */
export const TIER_BREASTWORK = { heightMeters: 3, thicknessMeters: 1.2 };
export const TIER_STAIR = { widthMeters: 3, grade: 0.7, openingMeters: 5 };

export interface CastleTierWorks {
  /** Along each upper tier's edge over the lower, within the curtain, open where the steps come up. */
  breastworks: { line: Point[]; levelMeters: number }[];
  /** From the lower tier's floor (`from`) up to the upper's edge (`to`). */
  stairs: { from: Point; to: Point; fromMeters: number; toMeters: number }[];
}

/** The upper tier `lower` connects to: explicit `parentN`, else the touching higher tier (highest first). */
export function castleTierParent(tiers: readonly CastleTier[], lower: CastleTier): CastleTier | undefined {
  if (lower.n === 0) return undefined;
  if (lower.parentN !== undefined) return tiers.find(t => t.n === lower.parentN);
  const higher = tiers
    .filter(t => t.n !== lower.n && t.levelMeters > lower.levelMeters)
    .sort((a, b) => a.levelMeters - b.levelMeters);
  return higher.find(t => castleTierBoundary(t, lower) !== undefined) ?? tiers.find(t => t.n === lower.n - 1);
}

/** Whether `tiers` spreads across multiple slopes from the summit (two+ branches meeting the summit, §3.2, §11). */
export function isMultiBranchCastleTiers(tiers: readonly CastleTier[]): boolean {
  if (tiers.length < 3) return false;
  const summit = tiers[0];
  if (tiers.some(t => t.branch && t.branch !== "main")) return true;
  const summitChildren = tiers.slice(1).filter(t => castleTierBoundary(summit, t) !== undefined);
  if (summitChildren.length >= 2) return true;
  const origin = polygonCentroid(summit.outline),
    bearings = tiers.slice(1).map(t => {
      const c = polygonCentroid(t.outline);
      return Math.atan2(c[1] - origin[1], c[0] - origin[0]);
    });
  for (let i = 0; i < bearings.length; i++)
    for (let j = i + 1; j < bearings.length; j++) {
      const diff = Math.abs(Math.atan2(Math.sin(bearings[i] - bearings[j]), Math.cos(bearings[i] - bearings[j])));
      if (diff >= (100 * Math.PI) / 180) return true;
    }
  return false;
}

/**
 * Where touching tiers meet within the curtain `ring` (§6.3, §7): a breastwork on the upper tier's edge either side
 * of a stairhead at its middle, and a flight of steps from there down into the lower tier toward its middle at
 * `TIER_STAIR.grade`. Levels are absolute.
 */
export function castleTierWorks(tiers: readonly CastleTier[], ring: readonly Point[]): CastleTierWorks {
  const works: CastleTierWorks = { breastworks: [], stairs: [] };
  for (const lower of tiers.slice(1)) {
    const upper = castleTierParent(tiers, lower),
      edge = upper && castleTierBoundary(upper, lower);
    if (!upper || !edge) continue;
    const inner = edge.filter(p => pointInPolygon(p, ring as Point[]) || distanceToRing(p, ring) < 1.5);
    if (inner.length < 2) continue;
    const lengths = inner.map((p, i) => (i ? Math.hypot(p[0] - inner[i - 1][0], p[1] - inner[i - 1][1]) : 0)),
      total = lengths.reduce((n, d) => n + d, 0);
    if (total < TIER_STAIR.widthMeters + 0.5) continue;
    const along = (d: number): Point => {
      let walked = 0;
      for (let i = 1; i < inner.length; i++) {
        if (walked + lengths[i] >= d) {
          const t = (d - walked) / (lengths[i] || 1);
          return [
            inner[i - 1][0] + (inner[i][0] - inner[i - 1][0]) * t,
            inner[i - 1][1] + (inner[i][1] - inner[i - 1][1]) * t
          ];
        }
        walked += lengths[i];
      }
      return inner.at(-1)!;
    };
    const slice = (from: number, to: number): Point[] => {
      const out: Point[] = [along(from)];
      let walked = 0;
      for (let i = 1; i < inner.length; i++) {
        walked += lengths[i];
        if (walked > from && walked < to) out.push(inner[i]);
      }
      out.push(along(to));
      return out;
    };
    const head = along(total / 2),
      half = Math.min(TIER_STAIR.openingMeters / 2, total / 2);
    if (total >= TIER_STAIR.openingMeters + 2)
      for (const part of [slice(0, total / 2 - half), slice(total / 2 + half, total)])
        if (part.length >= 2 && Math.hypot(part[0][0] - part.at(-1)![0], part[0][1] - part.at(-1)![1]) > 1)
          works.breastworks.push({ line: part, levelMeters: upper.levelMeters });
    const centre = polygonCentroid(lower.outline),
      dx = centre[0] - head[0],
      dy = centre[1] - head[1],
      d = Math.hypot(dx, dy) || 1,
      run = Math.abs(upper.levelMeters - lower.levelMeters) / TIER_STAIR.grade + 1;
    works.stairs.push({
      from: [head[0] + (dx / d) * run, head[1] + (dy / d) * run],
      to: head,
      fromMeters: lower.levelMeters,
      toMeters: upper.levelMeters
    });
  }
  return works;
}

/** The ground a flight of steps takes, its width and a landing at either end: kept clear of buildings. */
export function tierStairFootprint(stair: { from: Point; to: Point }): Point[] {
  const dx = stair.to[0] - stair.from[0],
    dy = stair.to[1] - stair.from[1],
    d = Math.hypot(dx, dy) || 1,
    u: Point = [dx / d, dy / d],
    n: Point = [-u[1], u[0]],
    w = TIER_STAIR.widthMeters / 2 + 0.5,
    a: Point = [stair.from[0] - u[0] * 1.5, stair.from[1] - u[1] * 1.5],
    b: Point = [stair.to[0] + u[0] * 1.5, stair.to[1] + u[1] * 1.5];
  return [
    [a[0] - n[0] * w, a[1] - n[1] * w],
    [b[0] - n[0] * w, b[1] - n[1] * w],
    [b[0] + n[0] * w, b[1] + n[1] * w],
    [a[0] + n[0] * w, a[1] + n[1] * w]
  ];
}
