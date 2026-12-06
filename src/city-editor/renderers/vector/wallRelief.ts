import type { StructureMassing } from "@/city-editor/types/contracts/structureMassing";
import type { Point } from "@/city-editor/types/primitives";

/**
 * Town walls on natural relief (docs/plan/ce-meshless-natural-relief.md §5.4): the curtain's footing follows the
 * ground, its wall-walk runs level or at no more than WALK_MAX_GRADE between towers, and towers and gates stand
 * on level floors with their foundations taken down to the lowest ground under them.
 */

/** Steepest wall-walk (§5.4). */
export const WALK_MAX_GRADE = 0.12;
/** The most a walk may stand above the curtain's own height before the run is broken by a buttress. */
const WALK_EXCESS_METERS = 1.5;
/** No buttress closer than this to a tower or another buttress. */
const MIN_STRETCH_METERS = 8;
/** Ground samples along a run. */
const SAMPLE_METERS = 4;
/** Foundations thinner than this are left out. */
const FOUNDATION_MIN_METERS = 0.05;

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The polyline's vertices with extra points so no segment is longer than `step`. */
function densified(points: readonly Point[], step: number): Point[] {
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push(lerp(a, b, k / n));
  }
  return out;
}

const arcLengths = (points: readonly Point[]) => {
  const s = [0];
  for (let i = 1; i < points.length; i++)
    s.push(s[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return s;
};

/** Where `p` falls along the polyline, and how far off it. */
function stationOf(p: Point, points: readonly Point[], s: readonly number[]): { at: number; dist: number } {
  let best = { at: 0, dist: Infinity };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    const dist = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
    if (dist < best.dist) best = { at: s[i - 1] + (s[i] - s[i - 1]) * t, dist };
  }
  return best;
}

/** The walk over one stretch: a line no steeper than WALK_MAX_GRADE that never drops below the curtain's height. */
function walkLine(at: readonly number[], need: readonly number[]): { from: number; grade: number; excess: number } {
  const n = at.length,
    length = at[n - 1] - at[0];
  const grade = length > 0 ? Math.max(-WALK_MAX_GRADE, Math.min(WALK_MAX_GRADE, (need[n - 1] - need[0]) / length)) : 0;
  let from = -Infinity;
  for (let i = 0; i < n; i++) from = Math.max(from, need[i] - grade * (at[i] - at[0]));
  let excess = 0;
  for (let i = 0; i < n; i++) excess = Math.max(excess, from + grade * (at[i] - at[0]) - need[i]);
  return { from, grade, excess };
}

export interface SteppedRun {
  /** The curtain broken into stretches, each with its footing and walk levels. */
  parts: StructureMassing[];
  /** Points between stretches that stand at no tower: a buttress takes the step there. */
  buttresses: { point: Point; tangent: Point; top: number; id: string }[];
}

/**
 * One curtain run on relief. It is broken where a tower stands on it (`towers`, plan points) and, where a walk held
 * to WALK_MAX_GRADE would climb more than WALK_EXCESS_METERS above the curtain's height, at buttresses between.
 */
export function steppedWallRun(
  part: StructureMassing,
  towers: readonly Point[],
  groundAt: (point: Point) => number
): SteppedRun {
  const points = densified(part.centerline!, SAMPLE_METERS),
    s = arcLengths(points),
    total = s[s.length - 1],
    reach = (part.widthMeters ?? 2) * 3;
  const breaks = [
    0,
    ...towers
      .map(t => stationOf(t, points, s))
      .filter(hit => hit.dist <= reach && hit.at > 1 && hit.at < total - 1)
      .map(hit => hit.at),
    total
  ].sort((a, b) => a - b);
  // Splits [from, to] until each stretch's walk keeps within WALK_EXCESS_METERS of the curtain's height.
  const ground = (at: number) => groundAt(pointAt(at));
  const pointAt = (at: number): Point => {
    let k = 1;
    while (k < s.length - 1 && s[k] < at) k++;
    const t = s[k] > s[k - 1] ? Math.max(0, Math.min(1, (at - s[k - 1]) / (s[k] - s[k - 1]))) : 0;
    return lerp(points[k - 1], points[k], t);
  };
  const stationsIn = (from: number, to: number) => [from, ...s.filter(v => v > from + 1e-6 && v < to - 1e-6), to];
  const stretches: { from: number; to: number; buttress: boolean }[] = [];
  for (let b = 1; b < breaks.length; b++) {
    const from = breaks[b - 1],
      to = breaks[b];
    if (to - from < 1e-6) continue;
    const at = stationsIn(from, to),
      { excess } = walkLine(
        at,
        at.map(v => ground(v) + part.heightMeters)
      );
    const pieces = Math.max(
      1,
      Math.min(Math.floor((to - from) / MIN_STRETCH_METERS), Math.ceil(excess / WALK_EXCESS_METERS))
    );
    for (let k = 0; k < pieces; k++)
      stretches.push({
        from: from + ((to - from) * k) / pieces,
        to: from + ((to - from) * (k + 1)) / pieces,
        buttress: k > 0
      });
  }
  const parts: StructureMassing[] = [],
    buttresses: SteppedRun["buttresses"] = [];
  let previousTop: number | undefined;
  stretches.forEach((stretch, k) => {
    const at = stationsIn(stretch.from, stretch.to),
      line = at.map(pointAt),
      base = line.map(p => groundAt(p) + part.baseElevationMeters),
      need = base.map(b => b + part.heightMeters),
      walk = walkLine(at, need),
      top = at.map(v => walk.from + walk.grade * (v - at[0]));
    if (stretch.buttress && previousTop !== undefined) {
      const a = pointAt(Math.max(0, stretch.from - 0.5)),
        b = pointAt(Math.min(total, stretch.from + 0.5)),
        len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      buttresses.push({
        point: line[0],
        tangent: [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
        top: Math.max(previousTop, top[0]),
        id: `${part.id}~b${k}`
      });
    }
    previousTop = top[top.length - 1];
    parts.push({
      ...part,
      id: k ? `${part.id}~s${k}` : part.id,
      centerline: line,
      baseElevationsMeters: base,
      topElevationsMeters: top
    });
  });
  return { parts, buttresses };
}

/** The lowest and highest ground under a footprint, its vertices and centre. */
export function footprintGround(
  ring: readonly Point[],
  groundAt: (point: Point) => number
): { low: number; high: number } {
  const centre: Point = [
    ring.reduce((sum, p) => sum + p[0], 0) / ring.length,
    ring.reduce((sum, p) => sum + p[1], 0) / ring.length
  ];
  const heights = [...ring, centre].map(groundAt);
  return { low: Math.min(...heights), high: Math.max(...heights) };
}

/** A masonry foundation under a footprint part, from `low` up to its floor; undefined where there is none to show. */
export function foundationUnder(part: StructureMassing, low: number): StructureMassing | undefined {
  const depth = part.baseElevationMeters - low;
  if (!part.footprint || depth < FOUNDATION_MIN_METERS) return undefined;
  return {
    id: `${part.id}:foundation`,
    kind: part.kind,
    material: part.material,
    footprint: part.footprint,
    heightMeters: depth,
    baseElevationMeters: low,
    roof: "none",
    parapet: "none",
    parapetMeters: 0,
    parapetWidthMeters: 0,
    spire: false
  };
}
