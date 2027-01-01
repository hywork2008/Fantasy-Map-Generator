import { polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import type { Rng } from "@/city-editor/generators/prng";
import type { Point } from "@/city-editor/types/geometry";
import { HISTORICAL_PERIODS, type HistoricalPeriod } from "@/types/historicalPeriod";
import { clipToBox, drawIn, extent, type PlotFrame } from "./frame";

/**
 * The long houses (nagaya) of a Japanese town's tenants (docs/plan/ce-meshless-japanese-town-composition.md): one
 * building cut into homes side by side, behind the houses of the street along a passage, or along an alley.
 */
export interface Tenement {
  ring: Point[];
  /** Homes side by side in it. */
  households: number;
  /** The street house it stands behind; none for one on an alley. */
  behind?: Point[];
}

/**
 * A home of 9 shaku by 2 ken and a little more (2.7 × 3.6 m), its privy and well in the yard. An Osaka plot of 4–6 ken by
 * 20 held a front house some 6 ken deep and, along a passage beside it, rows of them (Tani 1989). How many stand in one
 * building is a hypothesis.
 */
const PROFILE = {
  homeMeters: [2.6, 2.75],
  depthMeters: [3.7, 4.6],
  homes: [3, 4],
  passageMeters: 1.3,
  /** Off the neighbour's ground. */
  sideGapMeters: 0.25,
  /** Between the street house and the first of them, and between two: the well and the privies. */
  yardMeters: 2.5,
  gapMeters: 2,
  /** One to this many stand behind one house. */
  mostBehind: 3
} as const;
/** Between two long houses on an alley, and the ground each takes of its side of the alley per home, on average. */
const ALLEY_GAP_METERS = 0.7;
const ALLEY_METERS_PER_HOME = 2.9;
/** A long house cut by a slanting side keeps at least this much of itself, or is not built. */
const LEAST_KEPT = 0.97;

/**
 * The share of the townspeople's households that rent a home in a long house. In Osaka 13 of a ward's 23 households
 * rented in 1639 and 84 % of the town's in 1689; in Edo some 70 % in 1828. Kyoto's screens show long houses in the 16th
 * century, in numbers nobody counted: the shares before 1600 are hypotheses, and the later one is kept below Osaka's.
 */
export function tenantShare(period: HistoricalPeriod | undefined): number {
  const at = period ? HISTORICAL_PERIODS.indexOf(period) : -1;
  if (at >= HISTORICAL_PERIODS.indexOf("maritimeEra")) return 0.5;
  return at === HISTORICAL_PERIODS.indexOf("ageOfExploration") ? 0.25 : 0.1;
}

const homesIn = (rng: Rng, room: number, home: number): number =>
  Math.min(Math.floor(room / home), rng() < 0.5 ? PROFILE.homes[0] : PROFILE.homes[1]);

/** The long houses there is room for behind the street house of a plot, along a passage at one side. */
export function tenementsBehind(ring: Point[], [a, b]: readonly [Point, Point], house: Point[], rng: Rng): Tenement[] {
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]),
    u: Point = [(b[0] - a[0]) / width, (b[1] - a[1]) / width],
    c = polygonCentroid(ring),
    left: Point = [-u[1], u[0]],
    v: Point = (c[0] - a[0]) * left[0] + (c[1] - a[1]) * left[1] < 0 ? [-left[0], -left[1]] : left,
    frame: PlotFrame = { origin: a, u, v },
    depth = Math.min(drawIn(rng, PROFILE.depthMeters), width - PROFILE.passageMeters - PROFILE.sideGapMeters),
    onLeft = rng() < 0.5,
    most = 1 + Math.floor(rng() * PROFILE.mostBehind),
    end = extent(frame, ring).t1 - PROFILE.sideGapMeters,
    out: Tenement[] = [];
  if (depth < PROFILE.depthMeters[0] - 0.3) return out;
  const s0 = onLeft ? PROFILE.sideGapMeters : width - PROFILE.sideGapMeters - depth;
  for (let t = extent(frame, house).t1 + PROFILE.yardMeters; out.length < most; ) {
    const home = drawIn(rng, PROFILE.homeMeters),
      households = homesIn(rng, end - t, home),
      length = households * home;
    if (households < PROFILE.homes[0]) break;
    const long = clipToBox(ring, frame, s0, s0 + depth, t, t + length);
    if (long.length < 3 || Math.abs(polygonArea(long)) < LEAST_KEPT * depth * length) break;
    out.push({ ring: long, households, behind: house });
    t += length + PROFILE.gapMeters;
  }
  return out;
}

/** The chance that one side of an alley `length` long, of houses `frontage` wide, goes to long houses, so that `share` of
 * the households do; `others` more stand on the street. */
export function alleyTenementChance(share: number, length: number, frontage: number, others: number): number {
  const homes = length / ALLEY_METERS_PER_HOME,
    houses = length / frontage,
    room = homes - share * (homes - houses);
  return room > 0 ? Math.min(1, (share * (houses + others)) / room) : 0;
}

/** The long houses along one side of an alley, as stretches of it: each with its plot and its walls. */
export function alleyTenements(
  rng: Rng,
  from: number,
  to: number
): { plot: [number, number]; walls: [number, number]; households: number; depth: number }[] {
  const out: ReturnType<typeof alleyTenements> = [];
  for (let t = from; ; ) {
    const home = drawIn(rng, PROFILE.homeMeters),
      households = homesIn(rng, to - t - ALLEY_GAP_METERS, home);
    if (households < PROFILE.homes[0]) return out;
    const length = households * home,
      next = t + length + ALLEY_GAP_METERS;
    out.push({
      plot: [t, next],
      walls: [t + ALLEY_GAP_METERS / 2, next - ALLEY_GAP_METERS / 2],
      households,
      depth: drawIn(rng, PROFILE.depthMeters)
    });
    t = next;
  }
}

/** The most homes one long house holds. */
export const TENEMENT_MOST_HOMES = PROFILE.homes[1];
