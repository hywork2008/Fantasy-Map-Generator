import { polygonCentroid } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import type { BurgagePlot } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import { compoundBuildings } from "./homestead";
import type { VillageBuilding } from "./villagePlan";

/** The wall round a mansion stands this far within its ground on the street, its verge and gutter outside it: the plots
 * of a capital's blocks keep to the streets' edges (`CAPITAL_TOWN_GRID`). */
export const CAPITAL_VERGE_METERS = 1.5;
/** From the plot's edge to the wall's inner face, with a little to spare: no building stands nearer. */
export const MANSION_CLEARANCE_METERS = 2.6;
/** Buildings keep this far off the plot's edge: the verge, the wall and a passage. */
const INSET_METERS = 3.4;
/** Below these a mansion has the buildings of a castle town's compound. */
const LEAST_HALL_PLOT = { frontage: 44, depth: 44 };
/** From this depth on it has a second court with halls of its own. */
const SECOND_COURT_METERS = 90;
const GATE_CLEAR_METERS = 5;

interface Box {
  s: number;
  t: number;
  w: number;
  d: number;
}

/**
 * The buildings of a capital's mansion, the main hall first (docs/plan/ce-meshless-japanese-capital-town.md §3.3): the
 * hall across a court from the gate, a hall on either side and one behind it, the retainers' long houses along the street
 * wall and storehouses in the far corners. Their arrangement and number are hypotheses after the shinden and shuden plans.
 */
export function mansionBuildings(plot: BurgagePlot, seed: string): VillageBuilding[] {
  const f = plot.frontageMeters,
    depth = plot.depthMeters;
  if (f < LEAST_HALL_PLOT.frontage || depth < LEAST_HALL_PLOT.depth) return compoundBuildings(plot, seed);
  const rng = makeRng(`${seed}:mansion:${plot.id}`),
    [a, b] = plot.front,
    u: Point = [(b[0] - a[0]) / f, (b[1] - a[1]) / f],
    c = polygonCentroid(plot.ring);
  let v: Point = [-u[1], u[0]];
  if ((c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1] < 0) v = [-v[0], -v[1]];
  const laid: Box[] = [],
    mid = f / 2,
    clear = (x: Box, gap: number) =>
      x.s >= INSET_METERS - 0.01 &&
      x.s + x.w <= f - INSET_METERS + 0.01 &&
      x.t >= INSET_METERS - 0.01 &&
      x.t + x.d <= depth - INSET_METERS + 0.01 &&
      laid.every(
        o => x.s + x.w + gap <= o.s || o.s + o.w + gap <= x.s || x.t + x.d + gap <= o.t || o.t + o.d + gap <= x.t
      ),
    lay = (x: Box, gap = 2.5) => {
      if (clear(x, gap)) laid.push(x);
    };
  /** A hall with its wings at either side and a hall behind it. */
  const court = (t: number, w: number, d: number, wings: number) => {
    lay({ s: mid - w / 2, t, w, d });
    for (const side of [-1, 1]) {
      const length = rng.range(11, 14),
        width = rng.range(7, 8.5),
        gap = rng.range(5, 7),
        drawn = rng();
      if (drawn < wings)
        lay({ s: mid + side * (w / 2 + gap + width / 2) - width / 2, t: t + rng.range(-3, 3), w: width, d: length }, 4);
    }
    const back = { w: rng.range(11, 14), d: rng.range(7, 8.5) };
    if (rng() < wings) lay({ s: mid - back.w / 2 + rng.range(-6, 6), t: t + d + rng.range(5, 7), ...back }, 4);
  };
  const large = depth >= SECOND_COURT_METERS,
    hall = large
      ? { w: rng.range(18, 20), d: rng.range(11.5, 12.5) }
      : { w: rng.range(15.5, 18), d: rng.range(10, 11.5) };
  court(Math.max(INSET_METERS + 10, depth * (large ? 0.24 : 0.36)), hall.w, hall.d, large ? 1 : 0.75);
  if (large) court(depth * 0.62, rng.range(12, 14), rng.range(8, 9), 0.8);
  // Long houses within the street wall, on either side of the gate, and along the sides of a large one.
  for (const side of [-1, 1])
    for (let at = GATE_CLEAR_METERS; at < mid - INSET_METERS; ) {
      const w = rng.range(6.5, 9),
        d = rng.range(3.8, 4.6);
      if (rng() < 0.55) lay({ s: side > 0 ? mid + at : mid - at - w, t: INSET_METERS, w, d }, 1.5);
      at += w + rng.range(2, 9);
    }
  // Storehouses and sheds towards the far corners.
  for (const side of [-1, 1])
    for (let n = large ? 4 : 2, t = depth - INSET_METERS; n > 0; n--) {
      const w = rng.range(4, 5),
        d = rng.range(4.2, 6.5);
      t -= d;
      if (rng() < 0.6) lay({ s: side > 0 ? f - INSET_METERS - w : INSET_METERS, t, w, d }, 1.5);
      t -= rng.range(2, 6);
    }
  return laid.map((x, i) => ({
    polygon: (
      [
        [x.s, x.t],
        [x.s + x.w, x.t],
        [x.s + x.w, x.t + x.d],
        [x.s, x.t + x.d]
      ] as Point[]
    ).map(([s, t]): Point => [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t]),
    ...(i ? { outbuilding: true as const } : {})
  }));
}
