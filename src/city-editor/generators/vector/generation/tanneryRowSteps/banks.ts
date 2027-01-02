import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { riverFlowsFromDescriptor } from "@/city-editor/generators/riverFlow";
import { vectorWorksHalf } from "@/city-editor/generators/vector/generation/townExtent";
import { regionProbe } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** How far beside a drawn centreline its surveyed water may lie, and the widest water crossed to a bank. */
const BANK_SEARCH_METERS = 40;
const BANK_WATER_MAX_METERS = 600;
/** Bank centreline step. */
const BANK_STEP_METERS = 2;
/** A row breaks where the bank jumps by more than this between steps (a tributary mouth, a quay). */
const BANK_JUMP_METERS = 3;
/** Minimum downstream clearance from the town wall / core before the tanners' row begins, when the river reach allows. */
const TANNERY_TOWN_CLEARANCE_METERS = 70;
/** Land of an unwalled town's core this near the river's middle fronts it. */
const CORE_BANK_METERS = 60;

type PointTest = (p: Point) => boolean;

/** A stretch of one bank, ordered downstream. */
export interface BankRun {
  bank: Point[];
  /** The side the land lies on. */
  landSide: 1 | -1;
  /** Distance of its start from the town's end of the reach. */
  startMeters: number;
  /** Above the town, taken only after every run below it. */
  upstream: boolean;
}

/** A river's course, ordered downstream, and the half of its width. */
export interface RiverCourse {
  points: Point[];
  halfMeters: number;
}

/** A river's centreline every BANK_STEP_METERS in the order of its flow, with the distance of each point. */
interface StationedCourse {
  line: Point[];
  s: number[];
}

/**
 * Each river's course, ordered downstream. An FMG town's rivers come from its descriptor, oriented downhill
 * (`riverFlowsFromDescriptor`): a surveyed river's own path is only a short witness of its crossing, its water the
 * surveyed banks. Other rivers are their drawn paths, already drawn downstream. Leats and moats are not rivers here.
 */
function riverCourses(doc: VectorCityDocument): RiverCourse[] {
  const descriptor = doc.site?.descriptor,
    flows = descriptor ? riverFlowsFromDescriptor(descriptor) : [];
  const drawn = Object.values(doc.paths)
      .filter(p => p.role === "river" && !p.id.includes("moat") && !p.id.startsWith("urban-tanners-leat:"))
      .map(p => {
        const points = samplePath(p).map(q => q.point);
        // An FMG river's witness runs the way its descriptor river flows, where the fall decided it.
        const flow = flows.find(f => f.basis !== "descriptor" && p.id.startsWith(`fmg-river:${f.riverId}:`));
        if (flow && points.length > 1) {
          const d: Point = [points.at(-1)![0] - points[0][0], points.at(-1)![1] - points[0][1]],
            f: Point = [flow.points.at(-1)![0] - flow.points[0][0], flow.points.at(-1)![1] - flow.points[0][1]];
          if (d[0] * f[0] + d[1] * f[1] < 0) points.reverse();
        }
        return { points, halfMeters: Math.max(p.width.leftMeters, p.width.rightMeters) };
      }),
    widths = new Map((descriptor?.rivers ?? []).map(r => [r.riverId, r.widthMeters]));
  // The descriptor's own course too: a witness covers only the crossing, and may stop short of the town's lower bank.
  return [...drawn, ...flows.map(f => ({ points: f.points, halfMeters: (widths.get(f.riverId) ?? 0) / 2 }))].filter(
    c => c.points.length > 1
  );
}

function stationed(raw: Point[]): StationedCourse {
  const line: Point[] = [raw[0]],
    s = [0];
  for (let i = 1, walked = 0, next = BANK_STEP_METERS; i < raw.length; i++) {
    const a = raw[i - 1],
      b = raw[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (l > 0 && next <= walked + l) {
      const t = (next - walked) / l;
      line.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      s.push(next);
      next += BANK_STEP_METERS;
    }
    walked += l;
  }
  return { line, s };
}

/** Whether a point lies in one of the polygons. The bank walk tests tens of thousands of points against the same water:
 * each polygon's outline is indexed once. */
function withinAny(polygons: VectorPolygon[]): PointTest {
  const probes = polygons.map(w => {
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const [x, y] of w.outer) {
      box.minX = Math.min(box.minX, x);
      box.minY = Math.min(box.minY, y);
      box.maxX = Math.max(box.maxX, x);
      box.maxY = Math.max(box.maxY, y);
    }
    return { box, probe: regionProbe(w) };
  });
  return (p: Point) =>
    probes.some(
      ({ box, probe }) =>
        p[0] >= box.minX && p[0] <= box.maxX && p[1] >= box.minY && p[1] <= box.maxY && probe.contains(p)
    );
}

/** How far along the course the town ends: past its centre, its walls, and the core of an unwalled town. */
function townEnd(doc: VectorCityDocument, { line, s }: StationedCourse): number {
  const hit = nearestOnPolyline(doc.site!.center, line);
  let below = s[hit.segIndex] + hit.t * BANK_STEP_METERS;
  // When a river skirts outside the town wall, projecting only the center places tanneries alongside the wall;
  // advance the downstream boundary to the wall's farthest downstream projection so the row starts below the town.
  for (const wall of Object.values(doc.paths)) {
    if (wall.role !== "wall") continue;
    for (const sample of samplePath(wall)) {
      const wh = nearestOnPolyline(sample.point, line),
        ws = s[wh.segIndex] + wh.t * BANK_STEP_METERS;
      if (ws > below) below = ws;
    }
  }
  // So does the core of an unwalled town in uneven blocks, where it fronts the river.
  for (const land of doc.context.townPlan?.core ?? [])
    for (const p of land.outer) {
      const ch = nearestOnPolyline(p, line);
      if (ch.dist <= CORE_BANK_METERS) below = Math.max(below, s[ch.segIndex] + ch.t * BANK_STEP_METERS);
    }
  return below;
}

/** The course of each river from the town's end down: the tanners' bank. */
export const reachesBelowTown = (doc: VectorCityDocument): RiverCourse[] =>
  riverCourses(doc).flatMap(({ points, halfMeters }) => {
    const course = stationed(points),
      below = townEnd(doc, course),
      reach = course.line.filter((_, k) => course.s[k] >= below);
    return reach.length > 1 ? [{ points: reach, halfMeters }] : [];
  });

/**
 * The banks of the town's rivers, both sides of every course, every `stepMeters` along it: where the water ends, and
 * the way out from it over the land. From the water itself, a surveyed river's drawn line being only a witness of its
 * crossing. `near`: the stretch of the courses asked for.
 */
export function riverBankPlaces(
  doc: VectorCityDocument,
  stepMeters: number,
  near: (p: Point, halfMeters: number) => boolean
): { at: Point; along: Point; out: Point; widthMeters: number }[] {
  const courses = riverCourses(doc);
  if (!courses.length) return [];
  const wet = withinAny(allVectorWater(doc)),
    atSea = withinAny((doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons)),
    step = Math.max(1, Math.round(stepMeters / BANK_STEP_METERS)),
    places: { at: Point; along: Point; out: Point; widthMeters: number }[] = [];
  for (const { points, halfMeters } of courses) {
    const { line } = stationed(points);
    for (let k = 1; k + 1 < line.length; k += step) {
      if (!near(line[k], halfMeters) || atSea(line[k])) continue;
      const banks = ([1, -1] as const).map(side => bankAt(line, k, side, wet)),
        widthMeters =
          banks[0] && banks[1] ? Math.hypot(banks[0][0] - banks[1][0], banks[0][1] - banks[1][1]) : 2 * halfMeters;
      for (const [i, side] of ([1, -1] as const).entries()) {
        const at = banks[i],
          // The bank's own run, which the course does not always follow.
          next = bankAt(line, k + 1, side, wet);
        if (!at || !next) continue;
        const l = Math.hypot(next[0] - at[0], next[1] - at[1]);
        if (l < 1e-3 || l > BANK_STEP_METERS + BANK_JUMP_METERS) continue;
        const along: Point = [(next[0] - at[0]) / l, (next[1] - at[1]) / l];
        places.push({ at, along, out: [-along[1] * side, along[0] * side], widthMeters });
      }
    }
  }
  return places;
}

/** The downstream start of the row. The stinking tanners' row is kept clear of the town centre / wall when the
 * downstream reach has room for the yards. */
function rowStart(
  doc: VectorCityDocument,
  { line, s }: StationedCourse,
  half: number,
  atSea: PointTest,
  neededMeters: number
): number {
  const below = townEnd(doc, { line, s });
  let maxDownstreamS = below;
  for (let k = 0; k < line.length; k++) {
    if (s[k] < below) continue;
    if (Math.abs(line[k][0]) > half || Math.abs(line[k][1]) > half || atSea(line[k])) break;
    maxDownstreamS = s[k];
  }
  const available = maxDownstreamS - below;
  return below + Math.min(TANNERY_TOWN_CLEARANCE_METERS, Math.max(0, available - neededMeters));
}

/** The bank on one side of station `k` of the course: the first dry ground out across its water. */
function bankAt(line: Point[], k: number, side: 1 | -1, wet: PointTest): Point | undefined {
  const a = line[Math.max(0, k - 1)],
    b = line[Math.min(line.length - 1, k + 1)],
    l = Math.hypot(b[0] - a[0], b[1] - a[1]),
    dir: Point = [(-(b[1] - a[1]) / l) * side, ((b[0] - a[0]) / l) * side];
  // The water under the centreline, or beside it where the river's surveyed water lies off its drawn line.
  let from0: Point | undefined = wet(line[k]) ? line[k] : undefined;
  for (let d = 0.5; !from0 && d <= BANK_SEARCH_METERS; d += 0.5)
    for (const q of [
      [line[k][0] + dir[0] * d, line[k][1] + dir[1] * d],
      [line[k][0] - dir[0] * d, line[k][1] - dir[1] * d]
    ] as Point[])
      if (wet(q)) {
        from0 = q;
        break;
      }
  if (!from0) return undefined;
  // Out across the water to the first dry ground: a coarse walk (a wide estuary), then a fine one.
  let d = 0;
  while (d <= BANK_WATER_MAX_METERS && wet([from0[0] + dir[0] * d, from0[1] + dir[1] * d])) d += 2;
  if (d > BANK_WATER_MAX_METERS) return undefined;
  let lo = Math.max(0, d - 2);
  while (d - lo > 0.1) {
    const mid = (lo + d) / 2;
    if (wet([from0[0] + dir[0] * mid, from0[1] + dir[1] * mid])) lo = mid;
    else d = mid;
  }
  return [from0[0] + dir[0] * (d + 0.1), from0[1] + dir[1] * (d + 0.1)];
}

/**
 * Bank lines below the town (above it too where the course meets the sea). `framed`: a bank runs on past the map's
 * frame, where the row goes on unseen.
 */
export function bankRuns(
  doc: VectorCityDocument,
  core: PointTest,
  maxMeters: number,
  neededMeters = 0
): { runs: BankRun[]; framed: boolean } {
  const half = vectorWorksHalf(doc),
    wet = withinAny(allVectorWater(doc)),
    // Standing water that is no river's (the sea, a lake): a river's course into it has left its banks.
    atSea = withinAny((doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons)),
    runs: BankRun[] = [];
  let framed = false;
  for (const { points } of riverCourses(doc)) {
    const { line, s } = stationed(points);
    if (line.length < 3) continue;
    const below = rowStart(doc, { line, s }, half, atSea, neededMeters);
    // Below the town first; above it too, but only where the course reaches the sea below the town: a short course
    // to the sea leaves too little bank below (the upstream runs are taken only after every run below,
    // `reserveTanneryRow`). A bank below that runs on past the frame keeps the rest of the row unplaced instead: the
    // tanneries stand downstream of the town, never above it.
    let mouth = false;
    for (const upstream of [false, true])
      for (const side of [1, -1] as const) {
        if (upstream && !mouth) break;
        let current: Point[] = [],
          start = 0;
        const flush = () => {
          // A run above the town was walked upstream; its bank is kept in the river's order all the same.
          if (current.length > 1)
            runs.push({ bank: upstream ? current.reverse() : current, landSide: side, startMeters: start, upstream });
          current = [];
        };
        for (let j = 0; j < line.length; j++) {
          const k = upstream ? line.length - 1 - j : j,
            from = upstream ? below - s[k] : s[k] - below;
          if (from < 0) continue;
          // Only the drawn frame, and only as far along the river as the row can use. The bank beyond the frame goes
          // on unseen: the town's map is not widened for its tanneries.
          if (Math.abs(line[k][0]) > half || Math.abs(line[k][1]) > half) {
            framed = true;
            break;
          }
          if (from > maxMeters) break;
          // The river ends at its mouth: the tanners want its running fresh water, not the sea's shore beyond it.
          if (atSea(line[k])) {
            if (upstream) continue;
            mouth = true;
            break;
          }
          const p = bankAt(line, k, side, wet);
          // The bank jumps (a creek mouth, a quay) where it moves much farther than the centreline did.
          const last = current.at(-1);
          if (
            !p ||
            core(p) ||
            (last && Math.hypot(p[0] - last[0], p[1] - last[1]) > BANK_STEP_METERS + BANK_JUMP_METERS)
          ) {
            flush();
            if (!p || core(p)) continue;
          }
          if (!current.length) start = from;
          current.push(p);
        }
        flush();
      }
  }
  return { runs, framed };
}
