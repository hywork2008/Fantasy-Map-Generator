/**
 * The stepped castle's spine, tiers and the placing of its buildings on them (docs/plan/ce-meshless-fort-stepped-
 * castle.md §3.2, §4.3, §6.1, stage P2): pure functions of the summit, the spine and the ground.
 */
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { type CastleTier, type CastleTierRole, TIER_APART_METERS } from "./castleTiers";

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

export function rect(c: Point, angle: number, width: number, depth: number): Point[] {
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
export function convexOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  // Boxes apart: apart (two convex shapes a box apart have an edge's normal between them too). Most pairs end here.
  const ba = ringBox(a),
    bb = ringBox(b);
  if (ba.maxX <= bb.minX || bb.maxX <= ba.minX || ba.maxY <= bb.minY || bb.maxY <= ba.minY) return false;
  const span = (r: readonly Point[], ax: number, ay: number) => {
    let lo = Infinity,
      hi = -Infinity;
    for (const x of r) {
      const v = x[0] * ax + x[1] * ay;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return [lo, hi] as const;
  };
  for (const ring of [a, b])
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        q = ring[(i + 1) % ring.length],
        ax = -(q[1] - p[1]),
        ay = q[0] - p[0],
        [loA, hiA] = span(a, ax, ay),
        [loB, hiB] = span(b, ax, ay);
      if (hiA <= loB || hiB <= loA) return false;
    }
  return true;
}

/** Whether `footprint` lies inside `ring`, its outline everywhere at least `inset` from the ring's. */
export function within(footprint: readonly Point[], ring: readonly Point[], inset: number): boolean {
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

export const distanceToRing = (p: Point, ring: readonly Point[]) => {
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

/** The floor's level at `p`: the tier it stands on, else the nearest. */
export function castleTierLevelAt(tiers: readonly CastleTier[], p: Point): number {
  const on = tiers.find(t => pointInPolygon(p, t.outline));
  if (on) return on.levelMeters;
  // Between tiers apart, the corridor's stepped floor (§7).
  for (const corridor of castleTierCorridors(tiers)) {
    const level = corridorLevelAt(corridor, p);
    if (level !== undefined) return level;
  }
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
  let byLower = BOUNDARIES.get(upper.outline);
  if (!byLower) {
    byLower = new WeakMap();
    BOUNDARIES.set(upper.outline, byLower);
  }
  const known = byLower.get(lower.outline);
  if (known) return known.edge;
  const edge = sharedEdge(upper.outline, lower.outline);
  byLower.set(lower.outline, { edge });
  return edge;
}

/** Shared edges already read, by the two outlines (a tier's outline is not changed once laid). */
const BOUNDARIES = new WeakMap<readonly Point[], WeakMap<readonly Point[], { edge: Point[] | undefined }>>();

function ringBox(ring: readonly Point[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

/** The longest run of `ring` (the lower tier's outline) that lies on `upperRing`, or nothing. */
function sharedEdge(upperRing: readonly Point[], ring: readonly Point[]): Point[] | undefined {
  const box = ringBox(upperRing),
    other = ringBox(ring),
    tol = BOUNDARY_TOLERANCE_METERS;
  if (
    box.minX > other.maxX + tol ||
    other.minX > box.maxX + tol ||
    box.minY > other.maxY + tol ||
    other.minY > box.maxY + tol
  )
    return undefined;
  // The lower tier's outline read every half metre, its own corners kept: a shared run may start or end mid-edge, where
  // the lower tier was cut from the band by the upper's floor without a corner of its own there.
  const samples: { p: Point; corner: boolean }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / BOUNDARY_STEP_METERS));
    for (let k = 0; k < n; k++)
      samples.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], corner: k === 0 });
  }
  const on = samples.map(
    ({ p }) =>
      p[0] >= box.minX - tol &&
      p[0] <= box.maxX + tol &&
      p[1] >= box.minY - tol &&
      p[1] <= box.maxY + tol &&
      distanceToRing(p, upperRing) < tol
  );
  if (!on.some(Boolean) || on.every(Boolean)) return undefined;
  const startAt = on.indexOf(false),
    runs: Point[][] = [];
  let run: Point[] = [];
  for (let k = 1; k <= samples.length; k++) {
    const i = (startAt + k) % samples.length,
      next = (i + 1) % samples.length;
    if (!on[i]) {
      if (run.length) runs.push(run);
      run = [];
      continue;
    }
    // A run keeps its ends and the corners between them.
    if (!run.length || samples[i].corner || !on[next]) run.push(samples[i].p);
  }
  if (run.length) runs.push(run);
  const best = runs.filter(r => r.length >= 2).sort((a, b) => lineLength(b) - lineLength(a))[0];
  return best && lineLength(best) > 1 ? best : undefined;
}
/** Step the lower tier's outline is read at, and how near the upper's it lies on it, for their shared edge. */
const BOUNDARY_STEP_METERS = 0.5;
const BOUNDARY_TOLERANCE_METERS = 0.05;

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
  return touchingOrNearestParent(tiers, lower) ?? tiers.find(t => t.n === lower.n - 1);
}

/**
 * The tier above `lower` it climbs to, read from the tiers alone (saved tiers keep no `parentN`): the touching higher
 * tier (lowest first), else the nearest higher one a corridor reaches (§7).
 */
function touchingOrNearestParent(tiers: readonly CastleTier[], lower: CastleTier): CastleTier | undefined {
  const higher = tiers
    .filter(t => t.n !== lower.n && t.levelMeters > lower.levelMeters)
    .sort((a, b) => a.levelMeters - b.levelMeters);
  // Of the touching tiers, the lowest whose shared edge takes a flight of steps; else the lowest at all.
  const touching = higher.flatMap(t => {
    const edge = castleTierBoundary(t, lower);
    return edge ? [{ t, length: lineLength(edge) }] : [];
  });
  const roomy = touching.find(e => e.length >= TIER_STAIR.widthMeters + 0.5) ?? touching[0];
  if (roomy) return roomy.t;
  let best: CastleTier | undefined,
    bestGap = Infinity;
  for (const t of higher) {
    const gap = closestPair(t.outline, lower.outline).gap;
    if (gap < bestGap - 1e-6) {
      best = t;
      bestGap = gap;
    }
  }
  return best && bestGap <= TIER_CORRIDOR_MAX_RUN_METERS ? best : undefined;
}

const lineLength = (line: readonly Point[]) =>
  line.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);

/** The nearest points of two rings: `a`'s, `b`'s and the gap between them. */
export function closestPair(a: readonly Point[], b: readonly Point[]): { onA: Point; onB: Point; gap: number } {
  let best = { onA: a[0], onB: b[0], gap: Infinity };
  const nearestOn = (p: Point, ring: readonly Point[]): Point => {
    let out = ring[0],
      d = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const s = ring[i],
        e = ring[(i + 1) % ring.length],
        dx = e[0] - s[0],
        dy = e[1] - s[1],
        l = dx * dx + dy * dy,
        t = l ? Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l)) : 0,
        q: Point = [s[0] + dx * t, s[1] + dy * t],
        dq = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (dq < d) {
        d = dq;
        out = q;
      }
    }
    return out;
  };
  for (const p of a) {
    const q = nearestOn(p, b),
      gap = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (gap < best.gap) best = { onA: p, onB: q, gap };
  }
  for (const q of b) {
    const p = nearestOn(q, a),
      gap = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (gap < best.gap) best = { onA: p, onB: q, gap };
  }
  return best;
}

/**
 * The walled corridor between tiers apart (§4.2, §7): a flight of steps `TIER_STAIR.widthMeters` wide between wing
 * walls, at most `maxGrade` steep, its wing walls stepping down it every `wallStepMeters`.
 */
export const TIER_CORRIDOR = { halfWidthMeters: 3, maxGrade: 0.7, overlapMeters: 1.5, wallStepMeters: 3 } as const;
/** The longest corridor: its most climb at its grade, with room for its landings. */
const TIER_CORRIDOR_MAX_RUN_METERS = 60;

export interface CastleTierCorridor {
  upper: CastleTier;
  lower: CastleTier;
  /** On the lower tier's edge, where the steps start. */
  from: Point;
  /** On the upper tier's edge, where they arrive. */
  to: Point;
  /** The floor between the wing walls' inner faces, reaching `overlapMeters` into either tier. */
  outline: Point[];
}

/** The corridor from `lower` up to `upper` (§7), or nothing where they touch or stand too close to need one. */
export function castleTierCorridor(upper: CastleTier, lower: CastleTier): CastleTierCorridor | undefined {
  if (castleTierBoundary(upper, lower)) return undefined;
  const { onA: to, onB: from, gap } = closestPair(upper.outline, lower.outline);
  if (gap < TIER_APART_METERS || gap > TIER_CORRIDOR_MAX_RUN_METERS) return undefined;
  const ux = (to[0] - from[0]) / gap,
    uy = (to[1] - from[1]) / gap,
    nx = -uy * TIER_CORRIDOR.halfWidthMeters,
    ny = ux * TIER_CORRIDOR.halfWidthMeters,
    o = TIER_CORRIDOR.overlapMeters,
    a: Point = [from[0] - ux * o, from[1] - uy * o],
    b: Point = [to[0] + ux * o, to[1] + uy * o];
  return {
    upper,
    lower,
    from,
    to,
    outline: [
      [a[0] - nx, a[1] - ny],
      [b[0] - nx, b[1] - ny],
      [b[0] + nx, b[1] + ny],
      [a[0] + nx, a[1] + ny]
    ]
  };
}

const CORRIDORS = new WeakMap<readonly CastleTier[], CastleTierCorridor[]>(),
  /** By the tiers' ids, levels and outlines: the saved tiers are read anew (`castleTiersFromEarthworks`) for each use. */
  CORRIDORS_BY_KEY = new Map<string, CastleTierCorridor[]>(),
  CORRIDORS_KEPT = 64;

/** Every corridor of a stepped castle (§7), read from its tiers alone: the same for planned and saved tiers. */
export function castleTierCorridors(tiers: readonly CastleTier[]): CastleTierCorridor[] {
  let out = CORRIDORS.get(tiers);
  if (out) return out;
  const key = tiers.map(t => `${t.id}@${t.levelMeters}:${t.outline.flat().join(",")}`).join("|");
  out = CORRIDORS_BY_KEY.get(key);
  if (!out) {
    out = tiers.slice(1).flatMap(lower => {
      const upper = touchingOrNearestParent(tiers, lower),
        corridor = upper && castleTierCorridor(upper, lower);
      return corridor ? [corridor] : [];
    });
    if (CORRIDORS_BY_KEY.size >= CORRIDORS_KEPT) CORRIDORS_BY_KEY.delete(CORRIDORS_BY_KEY.keys().next().value!);
    CORRIDORS_BY_KEY.set(key, out);
  }
  CORRIDORS.set(tiers, out);
  return out;
}

/** The level of a corridor's floor at `p` (its wing walls' foot), stepped every `wallStepMeters`; nothing off it. */
function corridorLevelAt(corridor: CastleTierCorridor, p: Point): number | undefined {
  const { from, to, upper, lower } = corridor,
    dx = to[0] - from[0],
    dy = to[1] - from[1],
    l = Math.hypot(dx, dy) || 1,
    t = ((p[0] - from[0]) * dx + (p[1] - from[1]) * dy) / (l * l),
    side = Math.abs((p[0] - from[0]) * dy - (p[1] - from[1]) * dx) / l;
  if (t <= 0 || t >= 1 || side > TIER_CORRIDOR.halfWidthMeters + 0.5) return undefined;
  const rise = upper.levelMeters - lower.levelMeters,
    steps = Math.max(1, Math.round(rise / TIER_CORRIDOR.wallStepMeters));
  return lower.levelMeters + (rise * Math.min(steps, Math.max(0, Math.round(t * steps)))) / steps;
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
  // Tiers apart: a flight of steps up their corridor, between its wing walls (the curtain's run along it).
  for (const c of castleTierCorridors(tiers))
    works.stairs.push({ from: c.from, to: c.to, fromMeters: c.lower.levelMeters, toMeters: c.upper.levelMeters });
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
