/**
 * A Japanese hill castle (yamajiro) laid along a ridge (docs/plan/ce-meshless-japanese-hill-castles.md §4): level wards
 * (kuruwa) strung along its crest, scarps between them, and ditches (horikiri) cut across it. The measures are those of
 * the twelve castles among the references (`scripts/measureHillCastles.mts`). Pure functions of the ground.
 */
import { makeRng } from "@/city-editor/generators/prng";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";
import {
  type CastleTier,
  type CastleTierRole,
  castleTierEarthwork,
  castleTierId,
  TIER_MIN_AREA_M2
} from "./castleTiers";

type HeightAt = (p: Point) => number;

/** The wards' scarps stand at this angle: earth cut by hand, or faced with dry stone (§3, 41° and 48°). */
const SCARP_GRADE = { earth: Math.tan((43 * Math.PI) / 180), stone: Math.tan((62 * Math.PI) / 180) };
/** A ward is cut into the crest and built out over its flanks no more than this. */
const MAX_CUT_METERS = 4.5;
const MAX_FILL_METERS = 3.5;
/** A ward's half width: what the ridge gives, within these. */
const HALF_WIDTH_METERS = { least: 7, ward: 14, hall: 19 } as const;
/** Lengths along the ridge tried for a ward (§3: 21 to 41 m, a hall's ward up to 87 m). */
const WARD_LENGTHS = [46, 40, 34, 28, 22, 17];
const HALL_LENGTHS = [72, 62, 54, 46, 38, 30, 22];
const MAIN_LENGTHS = [44, 38, 32, 26, 20];
const STATION_METERS = 4;
/** The gaps between neighbouring wards (§3: a scarp's 3 to 24 m), a ditch's share of them wider. */
const LONGEST_GAP_METERS = 40;
const LEAST_GAP_METERS = 4;
/** Wards this near one level are parted by a ditch, not a scarp. */
const LEAST_STEP_METERS = 2.5;
const MOST_STEP_METERS = 24;
const DITCH = { width: [13, 19], depth: [4.5, 7.5], floor: 2, flankDrop: 13, flankMeters: 34 } as const;
/** The crest is followed in steps of this, turning no faster than this each time. */
const TRACE_STEP_METERS = 8;
const TRACE_TURN = (35 * Math.PI) / 180;
const TRACE_MOST_METERS = 300;
/** Ground that falls or climbs along the crest faster than this ends the castle. */
const TRACE_STEEPEST = 0.62;
/** The crest stands over the ground this far to either side by at least this: it is a ridge. */
const RIDGE_REACH_METERS = 42;
const RIDGE_DROP_METERS = 2.5;
const MOST_TIERS = 8;

export interface HillCastleInput {
  heightAt: HeightAt;
  /** Whether a castle may stand at a point: dry, and inside the frame. */
  allowed: (p: Point) => boolean;
  seed: string;
  /** The floor wanted on all the wards together. */
  areaM2: number;
  /** Faced with dry stone: after 1600. */
  stone: boolean;
}

/** A ditch across the ridge, its floor's level at each point of its line. */
export interface HillDitch {
  line: Point[];
  widthMeters: number;
  floorsMeters: number[];
}

export interface HillCastlePlan {
  tiers: CastleTier[];
  ditches: HillDitch[];
  /** The line round all the wards, counter-clockwise: the castle's curtain in the document. */
  ring: Point[];
  /** The wards a road may come in by, the likeliest first (their `n`). */
  gateTiers: number[];
  areaM2: number;
}

interface Station {
  point: Point;
  along: Point;
  /** Out from the main ward's middle along the crest. */
  at: number;
}

const HILL_DITCH_PREFIX = `${CASTLE_FEATURE_ID}:horikiri:`;
export const isHillDitchId = (id: string) => id.startsWith(HILL_DITCH_PREFIX);

const across = (s: Station, d: number): Point => [s.point[0] - s.along[1] * d, s.point[1] + s.along[0] * d];
const turned = ([x, y]: Point, a: number): Point => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a)
];

/** The crest from `from` toward `heading`, as far as it stays a ridge a castle can hold. */
function traceCrest(input: HillCastleInput, from: Point, heading: Point): Point[] {
  const { heightAt } = input,
    line = [from];
  let along = heading,
    at = from;
  for (let walked = 0; walked < TRACE_MOST_METERS; walked += TRACE_STEP_METERS) {
    let best = -Infinity,
      next: Point | undefined,
      toward = along;
    for (let k = -4; k <= 4; k++) {
      const u = turned(along, (k / 4) * TRACE_TURN),
        ahead = (d: number): Point => [at[0] + u[0] * d, at[1] + u[1] * d],
        worth = heightAt(ahead(8)) + heightAt(ahead(16)) + 0.7 * heightAt(ahead(26)) - 0.25 * Math.abs(k);
      if (worth <= best) continue;
      best = worth;
      toward = u;
      next = ahead(TRACE_STEP_METERS);
    }
    if (!next) break;
    // Back onto the crest's top, a few metres to either side.
    const side: Point = [-toward[1], toward[0]];
    let top = heightAt(next),
      shift = 0;
    for (const d of [-4, -2, 2, 4]) {
      const h = heightAt([next[0] + side[0] * d, next[1] + side[1] * d]);
      if (h > top + 0.15) {
        top = h;
        shift = d;
      }
    }
    next = [next[0] + side[0] * shift * 0.5, next[1] + side[1] * shift * 0.5];
    const run = Math.hypot(next[0] - at[0], next[1] - at[1]),
      flank = (d: number) => heightAt([next![0] + side[0] * d, next![1] + side[1] * d]);
    if (
      !input.allowed(next) ||
      Math.abs(heightAt(next) - heightAt(at)) / run > TRACE_STEEPEST ||
      Math.max(flank(RIDGE_REACH_METERS), flank(-RIDGE_REACH_METERS)) > heightAt(next) - RIDGE_DROP_METERS
    )
      break;
    along = [(next[0] - at[0]) / run, (next[1] - at[1]) / run];
    at = next;
    line.push(at);
  }
  return line;
}

/** A crest through the castle's middle, read every metre, its bends eased. */
function stationsAlong(back: readonly Point[], front: readonly Point[]): Station[] {
  let line = [...[...back].reverse().slice(0, -1), ...front];
  for (let pass = 0; pass < 3; pass++)
    line = line.map((p, i) => {
      const a = line[i - 1],
        b = line[i + 1];
      return a && b ? [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] : p;
    });
  const middle = back.length - 1,
    out: Station[] = [];
  let walked = 0,
    zero = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (i - 1 === middle) zero = walked;
    for (let d = Math.ceil(walked) - walked; d < length; d++)
      out.push({
        point: [a[0] + ((b[0] - a[0]) * d) / length, a[1] + ((b[1] - a[1]) * d) / length],
        along: [1, 0],
        at: walked + d
      });
    walked += length;
  }
  // The crest's bearing over a ward's width, so wards lie square to the ridge and not to its wriggles.
  return out.map((s, i) => {
    const a = out[Math.max(0, i - 12)].point,
      b = out[Math.min(out.length - 1, i + 12)].point,
      d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { ...s, at: s.at - zero, along: [(b[0] - a[0]) / d, (b[1] - a[1]) / d] };
  });
}

interface Ward {
  from: number;
  to: number;
  levelMeters: number;
  outline: Point[];
  /** Its half widths, left and right of the crest, at its two ends. */
  ends: { from: [number, number]; to: [number, number] };
  areaM2: number;
  rock: number;
}

const ringArea = (ring: readonly Point[]) =>
  Math.abs(
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0)
  ) / 2;

/** The ward on the crest between two stations, as wide as the ridge lets it be, or nothing where it cannot stand. */
function wardAt(
  input: HillCastleInput,
  stations: readonly Station[],
  from: number,
  to: number,
  widest: number
): Ward | undefined {
  if (from < 0 || to >= stations.length || to - from < 12) return undefined;
  const { heightAt } = input,
    crest: number[] = [];
  for (let i = from; i <= to; i += 2) crest.push(heightAt(stations[i].point));
  const high = Math.max(...crest),
    low = Math.min(...crest);
  if (high - low > MAX_CUT_METERS + MAX_FILL_METERS - 1) return undefined;
  const levelMeters =
      Math.round(
        Math.max(high - MAX_CUT_METERS, Math.min(low + MAX_FILL_METERS, high - 0.45 * (high - low) - 0.8)) * 10
      ) / 10,
    reach = (s: Station, side: 1 | -1) => {
      let d = HALF_WIDTH_METERS.least - 2;
      for (; d < widest; d++) {
        const p = across(s, side * (d + 1)),
          h = heightAt(p);
        if (h < levelMeters - MAX_FILL_METERS || h > levelMeters + MAX_CUT_METERS + 1 || !input.allowed(p)) break;
      }
      return d;
    },
    count = Math.max(2, Math.round((to - from) / (2 * STATION_METERS))),
    marks = Array.from({ length: count + 1 }, (_, k) => stations[Math.round(from + ((to - from) * k) / count)]),
    eased = (raw: number[]) => raw.map((v, i) => Math.min((v + (raw[i - 1] ?? v) + (raw[i + 1] ?? v)) / 3, v + 1.5)),
    left = eased(marks.map(s => reach(s, 1))),
    right = eased(marks.map(s => reach(s, -1)));
  if (marks.some((_, i) => left[i] + right[i] < 2 * HALF_WIDTH_METERS.least)) return undefined;
  const outline = straightened([
    ...marks.map((s, i) => across(s, -right[i])),
    ...marks.map((s, i) => across(s, left[i])).reverse()
  ]);
  if (outline.length < 4 || !simpleContour(outline, true)) return undefined;
  return {
    from,
    to,
    levelMeters,
    outline,
    ends: { from: [left[0], right[0]], to: [left.at(-1)!, right.at(-1)!] },
    areaM2: ringArea(outline),
    rock: high - levelMeters
  };
}

/** An outline without the corners that hardly turn it. */
function straightened(ring: Point[], least = 0.7): Point[] {
  const out = [...ring];
  for (let i = 0; i < out.length && out.length > 4; ) {
    const a = out[(i + out.length - 1) % out.length],
      p = out[i],
      b = out[(i + 1) % out.length],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      off = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
    if (off < least) out.splice(i, 1);
    else i++;
  }
  return out;
}

/** The wards down one way along the crest from the main one: the next each time the largest the ground holds nearby. */
function wardsOutward(
  input: HillCastleInput,
  stations: readonly Station[],
  main: Ward,
  way: 1 | -1,
  limits: { count: number; areaM2: number; hall: boolean },
  rng: () => number
): Ward[] {
  const wards: Ward[] = [],
    grade = SCARP_GRADE[input.stone ? "stone" : "earth"];
  let last = main,
    area = 0;
  while (wards.length < limits.count && area < limits.areaM2) {
    const hall = limits.hall && !wards.length,
      lengths = hall ? HALL_LENGTHS : WARD_LENGTHS,
      // Wards differ: the draw favours one length over the others.
      fancy = lengths[Math.floor(rng() * lengths.length)];
    let best: { ward: Ward; worth: number } | undefined;
    for (let gap = LEAST_GAP_METERS; gap <= LONGEST_GAP_METERS; gap += 2)
      for (const length of lengths) {
        const near = way > 0 ? last.to + gap : last.from - gap,
          ward = wardAt(
            input,
            stations,
            way > 0 ? near : near - length,
            way > 0 ? near + length : near,
            hall ? HALF_WIDTH_METERS.hall : HALF_WIDTH_METERS.ward
          );
        if (!ward) continue;
        const step = last.levelMeters - ward.levelMeters;
        // The main ward looks down on every other, and a ward's scarp finds room in the gap.
        if (ward.levelMeters > main.levelMeters - 0.5 || Math.abs(step) > MOST_STEP_METERS) continue;
        if (gap < Math.abs(step) / grade + 1.5) continue;
        if (Math.abs(step) < LEAST_STEP_METERS && gap < DITCH.width[0]) continue;
        const worth = ward.areaM2 - 13 * gap - (length === fancy ? 0 : 120) - (step < 0 ? 200 : 0);
        if (!best || worth > best.worth) best = { ward, worth };
      }
    if (!best) break;
    wards.push(best.ward);
    area += best.ward.areaM2;
    last = best.ward;
  }
  return wards;
}

/** A ditch across the crest at a station, running on down both flanks as a dry gully (tatebori). */
function ditchAt(input: HillCastleInput, station: Station, room: number, rng: () => number): HillDitch {
  const { heightAt } = input,
    widthMeters = Math.min(room, DITCH.width[0] + rng() * (DITCH.width[1] - DITCH.width[0])),
    depth = Math.min((widthMeters - DITCH.floor) / 1.7, DITCH.depth[0] + rng() * (DITCH.depth[1] - DITCH.depth[0])),
    top = heightAt(station.point),
    flank = (side: 1 | -1) => {
      const line: Point[] = [],
        floors: number[] = [];
      let level = top - depth;
      for (let d = 6; d <= DITCH.flankMeters; d += 4) {
        const p = across(station, side * d),
          h = heightAt(p);
        if (!input.allowed(p)) break;
        // The flanks' gullies shallow out downhill, and never climb.
        level = Math.min(level, h - depth * Math.max(0.2, 1 - d / (DITCH.flankMeters + 6)));
        line.push(p);
        floors.push(Math.round(level * 100) / 100);
        if (top - h > DITCH.flankDrop) break;
      }
      return { line, floors };
    },
    left = flank(1),
    right = flank(-1);
  return {
    line: [...right.line.reverse(), station.point, ...left.line],
    widthMeters: Math.round(widthMeters * 10) / 10,
    floorsMeters: [...right.floors.reverse(), Math.round((top - depth) * 100) / 100, ...left.floors]
  };
}

/** Where the line across the crest at a station last leaves any of `outlines`, to one side. */
function farthestAcross(s: Station, side: 1 | -1, outlines: readonly (readonly Point[])[]): number {
  let far = 0;
  for (const ring of outlines)
    for (let i = 0; i < ring.length; i++) {
      const read = (p: Point): [number, number] => [
          (p[0] - s.point[0]) * s.along[0] + (p[1] - s.point[1]) * s.along[1],
          side * (-(p[0] - s.point[0]) * s.along[1] + (p[1] - s.point[1]) * s.along[0])
        ],
        [u0, v0] = read(ring[i]),
        [u1, v1] = read(ring[(i + 1) % ring.length]);
      if (u0 > 0 === u1 > 0 || Math.min(Math.abs(u0), Math.abs(u1)) > 60) continue;
      const v = v0 + ((v1 - v0) * -u0) / (u1 - u0);
      if (v > far && v < RING_REACH_METERS) far = v;
    }
  return far;
}

/** The line round the wards and the necks between them, `margin` outside their floors. */
function ringRound(
  stations: readonly Station[],
  wards: readonly Ward[],
  outlines: readonly (readonly Point[])[],
  margin: number
): Point[] | undefined {
  const left: Point[] = [],
    right: Point[] = [],
    first = wards[0].from,
    last = wards.at(-1)!.to,
    marks = new Set<number>();
  for (const w of wards) {
    for (const i of [w.from, w.from + 1, w.to - 1, w.to]) marks.add(i);
    for (let i = w.from + RING_STEP_METERS; i < w.to - RING_STEP_METERS / 2; i += RING_STEP_METERS) marks.add(i);
  }
  for (const i of [...marks].sort((a, b) => a - b)) {
    const s = stations[i],
      inner = stations[Math.max(first + 1, Math.min(last - 1, i))],
      end = i === first ? -margin : i === last ? margin : 0,
      at = (d: number): Point => {
        const p = across(s, d);
        return [p[0] + s.along[0] * end, p[1] + s.along[1] * end];
      };
    left.push(at(Math.max(NECK_HALF_METERS, farthestAcross(inner, 1, outlines)) + margin));
    right.push(at(-Math.max(NECK_HALF_METERS, farthestAcross(inner, -1, outlines)) - margin));
  }
  const ring = straightened([...right, ...left.reverse()], 2.2);
  return ring.length >= 4 && simpleContour(ring, true) ? ring : undefined;
}
const RING_REACH_METERS = 45;
const RING_STEP_METERS = 8;
const NECK_HALF_METERS = 5;

/** A narrow floor on the flank below a ward (koshi-kuruwa), or nothing where the flank is too steep or gentle for one. */
function waistWard(
  input: HillCastleInput,
  stations: readonly Station[],
  ward: Ward,
  side: 1 | -1,
  share: [number, number]
): { outline: Point[]; levelMeters: number; areaM2: number } | undefined {
  const { heightAt } = input,
    grade = SCARP_GRADE[input.stone ? "stone" : "earth"],
    length = ward.to - ward.from,
    from = Math.round(ward.from + length * share[0]),
    to = Math.round(ward.from + length * share[1]),
    count = Math.max(2, Math.round((to - from) / 8)),
    marks = Array.from({ length: count + 1 }, (_, k) => stations[Math.round(from + ((to - from) * k) / count)]),
    edges = marks.map(s => farthestAcross(s, side, [ward.outline]));
  for (const step of WAIST.steps) {
    const gap = step / grade + 1.5,
      levelMeters = Math.round((ward.levelMeters - step) * 10) / 10,
      at = (d: number) => marks.map((s, i) => across(s, side * (edges[i] + gap + d))),
      inner = at(0),
      outer = at(WAIST.widthMeters),
      floor = [...inner, ...at(WAIST.widthMeters / 2), ...outer];
    if (
      !floor.every(p => {
        const h = heightAt(p);
        return input.allowed(p) && h > levelMeters - WAIST.fillMeters && h < levelMeters + WAIST.cutMeters;
      })
    )
      continue;
    const outline = side > 0 ? [...inner, ...outer.reverse()] : [...outer, ...inner.reverse()];
    if (!simpleContour(outline, true) || ringArea(outline) < TIER_MIN_AREA_M2["lower-ward"]) return undefined;
    return { outline, levelMeters, areaM2: ringArea(outline) };
  }
  return undefined;
}
/** Waist wards (§3: a third of the wards lie off the crest): their fall below the ward above, width, cut and fill. */
const WAIST = { steps: [4.5, 5.5, 6.5, 7.5, 9, 10.5], widthMeters: 11, cutMeters: 4.5, fillMeters: 3.5 };

/** The castle on the crest through `summit`, or nothing where the ridge holds too little of one. */
export function planHillCastle(input: HillCastleInput, summit: Point): HillCastlePlan | undefined {
  const { heightAt } = input,
    rng = makeRng(`${input.seed}:hill-castle`);
  // The two ways the crest runs on from the summit: the highest ground about it, and the highest away from that.
  const around = Array.from({ length: 36 }, (_, k): { u: Point; h: number } => {
      const a = (k / 36) * Math.PI * 2,
        u: Point = [Math.cos(a), Math.sin(a)];
      return {
        u,
        h:
          heightAt([summit[0] + u[0] * 22, summit[1] + u[1] * 22]) +
          heightAt([summit[0] + u[0] * 40, summit[1] + u[1] * 40])
      };
    }),
    one = around.reduce((a, b) => (b.h > a.h ? b : a)),
    other = around.filter(d => d.u[0] * one.u[0] + d.u[1] * one.u[1] < -0.4).reduce((a, b) => (b.h > a.h ? b : a)),
    stations = stationsAlong(traceCrest(input, summit, one.u), traceCrest(input, summit, other.u)),
    middle = stations.findIndex(s => s.at >= 0);
  if (stations.length < 60 || middle < 0) return undefined;
  let main: Ward | undefined;
  for (const length of MAIN_LENGTHS)
    for (const shift of [0, -6, 6, -12, 12]) {
      const from = Math.round(middle + shift - length / 2),
        ward = wardAt(
          input,
          stations,
          Math.max(0, from),
          Math.min(stations.length - 1, from + length),
          HALF_WIDTH_METERS.ward + 2
        );
      if (ward && (!main || ward.areaM2 > main.areaM2 + 60)) main = ward;
    }
  if (!main || main.areaM2 < TIER_MIN_AREA_M2.summit) return undefined;
  const wanted = Math.max(0, input.areaM2 - main.areaM2),
    lay = (way: 1 | -1, count: number, areaM2: number, hall: boolean) =>
      wardsOutward(input, stations, main!, way, { count, areaM2, hall }, rng),
    total = (wards: readonly Ward[]) => wards.reduce((n, w) => n + w.areaM2, 0),
    // The front is the way that holds more: the hall's broad ward comes next below the main one there.
    [ahead, behind] = [lay(1, MOST_TIERS - 2, wanted, true), lay(-1, MOST_TIERS - 2, wanted, true)],
    way: 1 | -1 = total(ahead) >= total(behind) ? 1 : -1,
    front = way > 0 ? ahead : behind;
  if (!front.length) return undefined;
  const rear = lay(
      way > 0 ? -1 : 1,
      Math.min(2, MOST_TIERS - 1 - front.length),
      Math.max(300, wanted - total(front)),
      false
    ),
    chain = way > 0 ? [...[...rear].reverse(), main, ...front] : [...[...front].reverse(), main, ...rear];
  // Ditches: where neighbours part without much of a scarp, and across the crest beyond the rearmost ward.
  const ditches: HillDitch[] = [],
    spots: { at: number; room: number }[] = [];
  for (let i = 1; i < chain.length; i++) {
    const a = chain[i - 1],
      b = chain[i],
      gap = b.from - a.to;
    if (gap >= DITCH.width[0] - 1 && Math.abs(a.levelMeters - b.levelMeters) < 0.55 * gap)
      spots.push({ at: Math.round((a.to + b.from) / 2), room: gap });
  }
  for (const end of [-1, 1] as const) {
    const last = end > 0 ? chain.at(-1)! : chain[0],
      // The gate's end keeps its way in: only the rear is cut off, twice where the crest runs on.
      isRear = end !== way;
    if (!isRear) continue;
    for (let k = 0; k < 2; k++) {
      const at = Math.round((end > 0 ? last.to : last.from) + end * (11 + 19 * k)),
        s = stations[at];
      if (!s || at + 6 >= stations.length || at < 6) break;
      const before = stations[Math.max(0, Math.min(stations.length - 1, at - end * 9))],
        after = stations[Math.max(0, Math.min(stations.length - 1, at + end * 9))];
      // A crest that falls away by itself needs no ditch.
      if ((heightAt(before.point) - heightAt(after.point)) / 18 > 0.5) break;
      spots.push({ at, room: 18 });
    }
  }
  for (const spot of spots) ditches.push(ditchAt(input, stations[spot.at], spot.room, rng));
  // Floors on the flanks below the main ward and the largest of the others.
  const waists: { outline: Point[]; levelMeters: number; areaM2: number }[] = [],
    largest = front.reduce((a, b) => (b.areaM2 > a.areaM2 ? b : a)),
    room = Math.min(3, MOST_TIERS - chain.length);
  for (const ward of [largest, main])
    for (const side of rng() < 0.5 ? ([1, -1] as const) : ([-1, 1] as const)) {
      if (waists.length >= room) break;
      const start = 0.05 + rng() * 0.15,
        waist =
          waistWard(input, stations, ward, side, [start, 0.95]) ??
          waistWard(input, stations, ward, side, [0.05, 0.6]) ??
          waistWard(input, stations, ward, side, [0.4, 0.95]);
      if (waist) waists.push(waist);
    }
  const ring = ringRound(
    stations,
    chain,
    [...chain, ...waists].map(w => w.outline),
    0.4
  );
  if (!ring) return undefined;
  // The summit first, then down the front, the rear and the flanks. Saved tiers are numbered by role.
  const lowest = front.at(-1)!,
    upper = new Set(front.slice(0, Math.ceil(front.length / 2))),
    roleOf = (ward: { outline: Point[] }): CastleTierRole =>
      ward === main ? "summit" : ward === lowest ? "gate-ward" : upper.has(ward as Ward) ? "upper-ward" : "lower-ward",
    sorted = [main, ...front, ...rear, ...waists]
      .map((ward, i) => ({ ward, i, role: roleOf(ward) }))
      .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.i - b.i),
    tiers = sorted.map(
      ({ ward, role }, n): CastleTier => ({
        id: castleTierId(n, role),
        n,
        role,
        outline: ward.outline,
        levelMeters: ward.levelMeters,
        bed: input.stone ? "podium" : "levelled"
      })
    );
  return {
    tiers,
    ditches,
    ring,
    gateTiers: [...[...front].reverse(), ...rear.slice(-1)].map(ward => sorted.findIndex(s => s.ward === ward)),
    areaM2: total(chain) + waists.reduce((n, w) => n + w.areaM2, 0)
  };
}
/**
 * The precinct `meters` outside the line round the wards: its bays are too tight to be offset corner by corner, so it is
 * the outline of a band that wide laid along it.
 */
export function hillCastlePrecinct(ring: readonly Point[], meters: number): Point[] | undefined {
  const bands = ring.flatMap((a, i): VectorPolygon[] => {
      const b = ring[(i + 1) % ring.length],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-6) return [];
      const u: Point = [((b[0] - a[0]) / length) * meters, ((b[1] - a[1]) / length) * meters],
        corner = ([x, y]: Point): Point[] =>
          Array.from({ length: 12 }, (_, k): Point => {
            const t = (k / 12) * Math.PI * 2;
            return [x + Math.cos(t) * meters, y + Math.sin(t) * meters];
          });
      return [
        {
          outer: [
            [a[0] + u[1], a[1] - u[0]],
            [b[0] + u[1], b[1] - u[0]],
            [b[0] - u[1], b[1] + u[0]],
            [a[0] - u[1], a[1] + u[0]]
          ],
          holes: []
        },
        { outer: corner(a), holes: [] }
      ];
    }),
    outer = regionBoolean([{ outer: [...ring], holes: [] }], bands, "union").sort(
      (a, b) => ringArea(b.outer) - ringArea(a.outer)
    )[0]?.outer,
    precinct = outer && straightened(outer, 0.25);
  return precinct && simpleContour(precinct, true) ? precinct : undefined;
}

const ROLE_ORDER: CastleTierRole[] = ["summit", "upper-ward", "lower-ward", "gate-ward"];

/** The castle's ground as saved: its floors from the lowest ward up, each with its scarp, then its ditches. */
export function hillCastleEarthworks(plan: HillCastlePlan, heightAt: HeightAt, stone: boolean): VectorEarthwork[] {
  const grade = SCARP_GRADE[stone ? "stone" : "earth"],
    byLevel = [...plan.tiers].sort((a, b) => b.n - a.n);
  return [
    ...byLevel.map(tier => {
      // The scarp runs out to where the deepest ground round the floor lies.
      const drops = tier.outline.map(p => Math.abs(tier.levelMeters - heightAt(p))),
        // Behind dry stone the ground stops short, under the facing's own batter.
        runMeters = stone ? 1 : Math.round(Math.max(3, Math.min(9, (Math.max(...drops) + 2.5) / grade)) * 10) / 10;
      return castleTierEarthwork(tier, { edge: "slope", runMeters });
    }),
    ...plan.ditches.map(
      (d, k): VectorEarthwork => ({
        kind: "ditch",
        id: `${HILL_DITCH_PREFIX}${k}`,
        ownerId: CASTLE_FEATURE_ID,
        line: d.line,
        closed: false,
        widthMeters: d.widthMeters,
        floorMeters: Math.min(...d.floorsMeters),
        floorsMeters: d.floorsMeters,
        floorWidthMeters: DITCH.floor
      })
    )
  ];
}
