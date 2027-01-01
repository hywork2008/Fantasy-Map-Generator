import { convexHull, nearestOnPolyline, polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import type { Point } from "@/city-editor/types/geometry";
import { addPlot, type CastleTownCell } from "./castleTownCell";
import { planEnclosedTownCell } from "./enclosedTownCell";
import { clipToBox, edgeFrame, extent } from "./frame";
import { JP_CAPITAL_TOWN_PROFILE as PROFILE } from "./profiles";

/** The pitch of the capital's grid, metres: a block and a street. */
const PITCH_METERS = 132;
/**
 * A draw for the block at `centre`, spread evenly over neighbouring blocks (an additive sequence in two dimensions): a town
 * of few blocks then has about its share of mansions, where draws of chance could make mansions of most of them.
 */
export function blockDraw(block: Point[], centre: Point, origin: Point, seed: string): number {
  const [a, b] = block,
    quarter = Math.PI / 2,
    // The same axes whichever side of the block comes first.
    turn = Math.atan2(b[1] - a[1], b[0] - a[0]),
    angle = ((turn % quarter) + quarter) % quarter,
    x = centre[0] - origin[0],
    y = centre[1] - origin[1],
    i = Math.round((x * Math.cos(angle) + y * Math.sin(angle)) / PITCH_METERS - 0.5),
    k = Math.round((y * Math.cos(angle) - x * Math.sin(angle)) / PITCH_METERS - 0.5),
    draw = i * 0.7548776662 + k * 0.5698402909 + makeRng(`${seed}:capital-blocks`)();
  return draw - Math.floor(draw);
}

/** A side this long stands for the block's shape; what reaches past its line over less than this share of the block is no
 * part of it: ground beside the last few metres of a road narrower than the street it runs on into. */
const LONG_SIDE_METERS = 25;
const TOOTH_SHARE = 0.03;
/** Of its convex hull, a block whole enough for mansions. */
const WHOLE_SHARE = 0.995;
/** And of the rectangle round it. */
const SQUARE_SHARE = 0.93;

function withoutTeeth(ground: Point[]): Point[] {
  let block = ground;
  for (const [k, a] of ground.entries()) {
    const b = ground[(k + 1) % ground.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < LONG_SIDE_METERS) continue;
    const cut = clipToBox(block, edgeFrame(ground, k), -Infinity, Infinity, 0, Infinity),
      [kept, whole] = [cut, block].map(r => Math.abs(polygonArea(r)));
    if (cut.length >= 3 && kept < whole - 1e-6 && kept > whole * (1 - TOOTH_SHARE)) block = cut;
  }
  return block;
}

/**
 * A square block of a capital such as Kyoto (docs/plan/ce-meshless-japanese-capital-town.md §3): one mansion, or two
 * halves back to back, each of one, two or four mansions along its street or of rows of town houses on its streets.
 */
export function planCapitalTownCell(
  ground: Point[],
  options: {
    seed: string;
    fronts: readonly number[];
    mansionShare: number;
    /** 0 to 1, evenly spread over the town's blocks (`blockDraw`): whether the block goes to mansions. */
    draw: number;
  }
): CastleTownCell {
  const out: CastleTownCell = { plots: [], lanes: [], open: [], houses: [], tenements: [], compounds: [] },
    rng = makeRng(`${options.seed}:capital-town`),
    block = withoutTeeth(ground),
    sides = options.fronts.map((k): [Point, Point] => [ground[k], ground[(k + 1) % ground.length]]),
    lengthOf = (ring: Point[], k: number) => {
      const a = ring[k],
        b = ring[(k + 1) % ring.length];
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    },
    /** The edges of a piece of the block that lie on its streets, the longest first. */
    frontsOf = (ring: Point[]) =>
      ring
        .flatMap((a, k) => {
          const b = ring[(k + 1) % ring.length];
          return lengthOf(ring, k) > 1 && sides.some(s => [a, b].every(p => nearestOnPolyline(p, s).dist < 0.1))
            ? [k]
            : [];
        })
        .sort((a, b) => lengthOf(ring, b) - lengthOf(ring, a) || a - b),
    first = frontsOf(block)[0],
    frame = edgeFrame(block, first ?? 0),
    { s0: left, s1: right, t1: deep } = extent(frame, block),
    area = Math.abs(polygonArea(block)),
    // A block a road cuts into or runs aslant by is no ground to wall in: it goes to town houses.
    square =
      area >= WHOLE_SHARE * Math.abs(polygonArea(convexHull(block))) && area >= SQUARE_SHARE * (right - left) * deep,
    share = square ? options.mansionShare : 0;
  if (first === undefined) {
    out.open.push(ground);
    return out;
  }
  const mansions = (ring: Point[], front: number, count: number, id: string) => {
    const f = edgeFrame(ring, front),
      { s0, s1, t1 } = extent(f, ring),
      n = Math.max(1, Math.min(count, Math.floor((s1 - s0) / PROFILE.leastFrontageMeters)));
    for (let i = 0; i < n; i++) {
      const [from, to] = [i, i + 1].map(k => s0 + ((s1 - s0) * k) / n),
        plot = addPlot(out, ring, f, `${id}:m${i}`, [from, to, 0, t1]);
      if (plot) out.compounds.push(plot);
    }
  };
  // One lord's house on the whole block: as often as its share of the land asks.
  const split = deep >= PROFILE.leastSplitMeters;
  const whole = split ? share * PROFILE.wholeBlockShare : 0;
  if (options.draw < whole) {
    mansions(block, first, 1, `${options.seed}:whole`);
    return out;
  }
  let halves = split
    ? [
        clipToBox(block, frame, -Infinity, Infinity, -Infinity, deep / 2),
        clipToBox(block, frame, -Infinity, Infinity, deep / 2, Infinity)
      ]
    : [block];
  // No street reaches one of the halves: the block stays whole.
  if (halves.some(ring => ring.length < 3 || !frontsOf(ring).length)) halves = [block];
  // Of the blocks left, as many halves as make up the share; the two of a block draw half a turn apart.
  const rest = (options.draw - whole) / (1 - whole),
    halfShare = (share - whole) / (1 - whole);
  halves.forEach((ring, h) => {
    const id = `${options.seed}:h${h}`,
      fronts = frontsOf(ring),
      held = (rest + h / 2) % 1,
      cut = rng();
    if (!fronts.length) out.open.push(ring);
    else if (held < halfShare) {
      const [count] = PROFILE.division.find(([, bound]) => cut < bound) ?? PROFILE.division[0];
      mansions(ring, fronts[0], count, id);
    } else {
      const rows = planEnclosedTownCell(ring, { seed: id, fronts });
      out.plots.push(...rows.plots);
      out.open.push(...rows.open);
    }
  });
  return out;
}
