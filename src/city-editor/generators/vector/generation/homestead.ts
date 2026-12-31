import { polygonCentroid } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import type { BurgagePlot } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VillageBuilding } from "./villagePlan";

/** The ditch round a homestead, within its own ground; neighbours share one of this width between them. Published plans
 * give the ditches' spacing, not their width: a hypothesis (docs/plan/ce-meshless-japanese-plot-patterns.md §3.2). */
export const HOMESTEAD_DITCH_METERS = 1.5;
/** The crossing left in the ditch on the road's side. */
export const HOMESTEAD_ENTRANCE_METERS = 4;
/** Buildings keep this far within the ditch, and from one another. */
const DITCH_GAP_METERS = 1.5;
const BUILDING_GAP_METERS = 2.5;
/**
 * The main house: 2 × 4 bays of 1.9 m at Wakatsuki, 6.5 × 3.4 m at a Tottori site. The outbuildings: most buildings of
 * the Arato site cover under 20 m2 (docs/plan/ce-meshless-japanese-plot-patterns.md §2.3).
 */
const HOMESTEAD: BuildingSizes = {
  mainLength: [6.5, 9.5],
  mainWidth: [3.6, 5],
  length: [3.6, 5.4],
  width: [2.6, 3.6],
  outbuildings: [1, 2]
};
/** The leading man's homestead of a village, and a compound of a lord's man in a castle town: a larger house and more
 * buildings beside it. Ichijodani's compounds held a main house, a detached room, a storehouse and a gate; the sizes are
 * hypotheses. */
const HEADMAN: BuildingSizes = {
  mainLength: [10, 13],
  mainWidth: [6, 7.5],
  length: [4.5, 7],
  width: [3.4, 4.6],
  outbuildings: [3, 4]
};
const COMPOUND: BuildingSizes = {
  mainLength: [11, 15],
  mainWidth: [7, 9],
  length: [4.5, 8],
  width: [3.6, 5],
  outbuildings: [3, 5]
};
/** A village homestead wider than this is its leading man's (Wakatsuki: a ring of about 50 m a side). */
export const HEADMAN_FRONTAGE_METERS = 46;
/** The earth wall round a compound, within its own ground. */
export const COMPOUND_WALL_METERS = 1.6;

/** Homesteads with the more outbuildings (hypothesis). */
const SECOND_OUTBUILDING_SHARE = 0.4;

type Range = readonly [number, number];
interface BuildingSizes {
  mainLength: Range;
  mainWidth: Range;
  length: Range;
  width: Range;
  /** How many outbuildings, at least and at most; the least is the commoner. */
  outbuildings: Range;
}

/** The buildings of a castle town's compound, its main house first. */
export const compoundBuildings = (plot: BurgagePlot, seed: string): VillageBuilding[] =>
  homesteadBuildings(plot, seed, COMPOUND_WALL_METERS + 1.2, COMPOUND);

/**
 * The buildings of a ditched homestead: the main house on the north side of its yard, its long side nearer east and west
 * (hypotheses), and one or two outbuildings beside the yard.
 */
export function homesteadBuildings(
  plot: BurgagePlot,
  seed: string,
  /** Off the plot's edges: a ditch and a gap. */
  inset = HOMESTEAD_DITCH_METERS + DITCH_GAP_METERS,
  sizes = plot.frontageMeters > HEADMAN_FRONTAGE_METERS ? HEADMAN : HOMESTEAD
): VillageBuilding[] {
  const rng = makeRng(`${seed}:homestead:${plot.id}`),
    [a, b] = plot.front,
    f = plot.frontageMeters,
    u: Point = [(b[0] - a[0]) / f, (b[1] - a[1]) / f],
    c = polygonCentroid(plot.ring);
  let v: Point = [-u[1], u[0]];
  if ((c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1] < 0) v = [-v[0], -v[1]];
  // In the plot's frame (`s` along the road, `t` away from it): the rectangle its uneven sides and its ditch leave.
  const local = plot.ring.map((p): Point => {
      const x = p[0] - a[0],
        y = p[1] - a[1];
      return [x * u[0] + y * u[1], x * v[0] + y * v[1]];
    }),
    left = Math.max(...local.filter(p => p[0] < f / 2).map(p => p[0])) + inset,
    right = Math.min(...local.filter(p => p[0] >= f / 2).map(p => p[0])) - inset,
    near = inset,
    far = plot.depthMeters - inset;
  interface Box {
    s: number;
    t: number;
    w: number;
    d: number;
  }
  /** A building of `length` × `width` in the frame, its long side along the road or away from it. */
  const sized = (length: number, width: number, along: boolean) =>
      along ? { w: length, d: width } : { w: width, d: length },
    draw = (lengths: readonly [number, number], widths: readonly [number, number], along: boolean) =>
      sized(rng.range(...lengths), rng.range(...widths), along),
    clear = (x: Box, boxes: readonly Box[]) =>
      boxes.every(
        o =>
          x.s + x.w + BUILDING_GAP_METERS <= o.s ||
          o.s + o.w + BUILDING_GAP_METERS <= x.s ||
          x.t + x.d + BUILDING_GAP_METERS <= o.t ||
          o.t + o.d + BUILDING_GAP_METERS <= x.t
      ),
    /** Places at the sides and in the middle of the yard, for a building of this size. */
    places = ({ w, d }: { w: number; d: number }, from: readonly number[]): Box[] =>
      from.flatMap(ks =>
        from.map(kt => ({ s: left + (right - left - w) * ks, t: near + (far - near - d) * kt, w, d }))
      ),
    north = (x: Box) => u[1] * (x.s + x.w / 2) + v[1] * (x.t + x.d / 2),
    ring = (x: Box): Point[] =>
      (
        [
          [x.s, x.t],
          [x.s + x.w, x.t],
          [x.s + x.w, x.t + x.d],
          [x.s, x.t + x.d]
        ] as Point[]
      ).map(([s, t]) => [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t]);
  const eastWest = Math.abs(u[0]) >= Math.abs(v[0]),
    main = places(draw(sizes.mainLength, sizes.mainWidth, eastWest), [
      0.05 + rng() * 0.2,
      0.5,
      0.95 - rng() * 0.2
    ]).reduce((best, x) => (north(x) > north(best) ? x : best)),
    laid = [main];
  const [least, most] = sizes.outbuildings;
  for (let n = rng() < SECOND_OUTBUILDING_SHARE ? most : least; n > 0; n--) {
    const free = places(draw(sizes.length, sizes.width, rng() < 0.5), [0, 0.5, 1]).filter(
      x =>
        clear(x, laid) &&
        // The yard before the entrance stays open.
        !(
          x.t < near + HOMESTEAD_ENTRANCE_METERS &&
          x.s < f / 2 + HOMESTEAD_ENTRANCE_METERS / 2 &&
          x.s + x.w > f / 2 - HOMESTEAD_ENTRANCE_METERS / 2
        ) &&
        // Nor does a building stand in the middle of the yard.
        (x.s < left + 0.1 || x.s + x.w > right - 0.1)
    );
    if (free.length) laid.push(free[rng.int(0, free.length)]);
  }
  return laid.map((x, i) => ({ polygon: ring(x), ...(i ? { outbuilding: true as const } : {}) }));
}
