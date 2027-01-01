import { polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import type { BurgagePlot } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/geometry";
import { addPlot } from "./castleTownCell";
import { clipToBox, drawIn, edgeFrame, extent, fillLength } from "./frame";
import { BURGAGE_PROFILES } from "./profiles";

const PROFILE = BURGAGE_PROFILES["jp-enclosed"];

/**
 * A square block of an old town such as Kyoto's (docs/plan/ce-meshless-japanese-plot-patterns.md §5.7): a row of houses on
 * each side that has a street, and open ground in the middle, which Hideyoshi's new streets were later cut through.
 */
export function planEnclosedTownCell(
  block: Point[],
  options: { seed: string; fronts: readonly number[] }
): { plots: BurgagePlot[]; lanes: []; open: Point[][] } {
  const out = { plots: [] as BurgagePlot[], lanes: [] as [], open: [] as Point[][] },
    lengthOf = (k: number) => {
      const a = block[k],
        b = block[(k + 1) % block.length];
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    },
    frames = new Map(options.fronts.map(k => [k, edgeFrame(block, k)])),
    along = (a: number, b: number) => {
      const [f, g] = [frames.get(a)!, frames.get(b)!];
      return f.u[0] * g.u[0] + f.u[1] * g.u[1];
    },
    byLength = [...options.fronts].sort((a, b) => lengthOf(b) - lengthOf(a) || a - b),
    // The longest side and the one facing it run to the corners; the rows of the others stand between them.
    first = byLength[0],
    order = [first, ...byLength.slice(1).sort((a, b) => along(first, a) - along(first, b))];
  let rest = block;
  for (const k of order) {
    const f = frames.get(k)!,
      { t1: deep } = extent(f, rest),
      rng = makeRng(`${options.seed}:enclosed:${k}`),
      [least] = PROFILE.depthMeters.intramural;
    if (rest.length < 3 || deep < least * 0.6) continue;
    const wanted = drawIn(rng, PROFILE.depthMeters.intramural),
      // Too little is left behind the row for another: it takes the whole.
      depth = deep - wanted < least * 0.6 ? deep : wanted,
      row = clipToBox(rest, f, -Infinity, Infinity, 0, depth);
    if (row.length < 3) continue;
    const { s0, s1 } = extent(f, row),
      widths = fillLength(
        s1 - s0,
        () => ({ width: drawIn(rng, PROFILE.frontageMeters) }),
        PROFILE.frontageMeters[0] * 0.8
      );
    if (!widths) continue;
    let s = s0;
    widths.forEach(({ width }, i) => {
      addPlot(out, row, f, `${options.seed}:k${k}:p${i}`, [s, s + width, 0, depth]);
      s += width;
    });
    rest = clipToBox(rest, f, -Infinity, Infinity, depth, Infinity);
  }
  if (rest.length >= 3 && Math.abs(polygonArea(rest)) > 1) out.open.push(rest);
  return out;
}
