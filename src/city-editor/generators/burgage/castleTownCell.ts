import { isSimplePolygon, polygonArea } from "@/city-editor/generators/geom";
import { makeRng, type Rng } from "@/city-editor/generators/prng";
import type { BurgageLane, BurgagePlot } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/geometry";
import {
  clipToBox,
  drawIn,
  edgeFrame,
  extent,
  fillLength,
  LANE_CLEARANCE_METERS,
  type PlotFrame,
  toWorld
} from "./frame";
import { JP_CASTLE_TOWN_PROFILE as PROFILE } from "./profiles";
import { alleyTenementChance, alleyTenements, type Tenement } from "./tenements";

/**
 * A street block of a castle town (docs/plan/ce-meshless-japanese-plot-patterns.md §5.3): the walled compounds of the
 * lord's men and the small houses of townspeople on the same street, as at Ichijodani. A row of the block is cut along
 * its street into stretches: a compound as deep as the row, or a neighbourhood of small plots, some on the street and
 * the rest on an alley that runs in from it, whose sides may be long houses of tenants instead
 * (docs/plan/ce-meshless-japanese-town-composition.md).
 */
export interface CastleTownCell {
  plots: BurgagePlot[];
  lanes: BurgageLane[];
  open: Point[][];
  /** The small houses, each on its own plot. */
  houses: Point[][];
  /** The long houses on the alleys, each on its own plot. */
  tenements: Tenement[];
  /** The compounds, for their buildings. */
  compounds: BurgagePlot[];
}

/** A plot that keeps less of its box than this is a sliver at a slanting side. */
const LEAST_FILL = 0.75;
const HOUSE_SIDE_GAP_METERS = 0.35;

export function planCastleTownCell(
  block: Point[],
  options: { seed: string; fronts: readonly number[]; compoundShare: number; tenants?: number }
): CastleTownCell {
  const out: CastleTownCell = { plots: [], lanes: [], open: [], houses: [], tenements: [], compounds: [] },
    lengthOf = (k: number) => {
      const a = block[k],
        b = block[(k + 1) % block.length];
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    },
    byLength = [...options.fronts].sort((a, b) => lengthOf(b) - lengthOf(a)),
    first = byLength[0],
    frame = edgeFrame(block, first),
    { t1: deep } = extent(frame, block),
    facing = (k: number) => {
      const other = edgeFrame(block, k);
      return other.u[0] * frame.u[0] + other.u[1] * frame.u[1] < -0.9;
    },
    opposite = byLength.slice(1).find(facing);
  // Two rows back to back where a street runs along the far side too, else one.
  const half = (from: number, to: number) => clipToBox(block, frame, -Infinity, Infinity, from, to),
    rowOf = (ground: Point[], f: PlotFrame) => ({ ground, frame: f, depth: extent(f, ground).t1 }),
    rows =
      opposite !== undefined && deep >= 2 * PROFILE.leastRowMeters
        ? [rowOf(half(-Infinity, deep / 2), frame), rowOf(half(deep / 2, Infinity), edgeFrame(block, opposite))]
        : [rowOf(block, frame)];
  rows.forEach((row, i) => {
    layRow(out, row.ground, row, `${options.seed}:row${i}`, options.compoundShare, options.tenants ?? 0);
  });
  return out;
}

function layRow(
  out: CastleTownCell,
  block: Point[],
  { frame, depth }: { frame: PlotFrame; depth: number },
  seed: string,
  share: number,
  tenants: number
): void {
  const rng = makeRng(`${seed}:castle-town`),
    { s0, s1 } = extent(frame, clipToBox(block, frame, -Infinity, Infinity, 0, depth)),
    town = (PROFILE.townPlotDepth[0] + PROFILE.townPlotDepth[1]) / 1 + PROFILE.alleyMeters,
    middle = ([least, most]: readonly [number, number]) => (least + most) / 2,
    // Four square compounds on a lane need the whole depth of two.
    courts = depth >= 2 * PROFILE.squareMeters[0] ? PROFILE.courtShare : 0,
    court = 2 * middle(PROFILE.squareMeters) + PROFILE.courtLaneMeters,
    compound = courts * court + (1 - courts) * middle(PROFILE.compoundMeters),
    // By land, not by number: a neighbourhood is wider than a compound.
    chance = share / compound / (share / compound + (1 - share) / town),
    stretches = fillLength(
      s1 - s0,
      () =>
        rng() >= chance
          ? { width: 2 * drawIn(rng, PROFILE.townPlotDepth) + PROFILE.alleyMeters, compound: false }
          : rng() < courts
            ? { width: 2 * drawIn(rng, PROFILE.squareMeters) + PROFILE.courtLaneMeters, compound: true, court: true }
            : { width: drawIn(rng, PROFILE.compoundMeters), compound: true },
      PROFILE.townPlotDepth[0]
    );
  if (!stretches) return;
  let s = s0;
  stretches.forEach((x, i) => {
    const id = `${seed}:s${i}`,
      to = s + x.width;
    if (x.court && x.width >= 2 * PROFILE.leastSquareMeters + PROFILE.courtLaneMeters)
      layCourt(out, block, frame, id, [s, to, 0, depth]);
    else if (x.compound || x.width < 2 * PROFILE.townPlotDepth[0]) {
      const back = Math.min(depth, drawIn(rng, PROFILE.compoundDepth));
      // Little ground is left behind a compound: it takes the whole row.
      const plot = addPlot(out, block, frame, id, [s, to, 0, depth - back < PROFILE.townPlotDepth[0] ? depth : back]);
      if (plot) out.compounds.push(plot);
    } else layNeighbourhood(out, block, frame, id, [s, to, 0, depth], rng, tenants);
    s = to;
  });
}

/** Compounds about as wide as deep on both sides of a lane that runs in from the street. */
function layCourt(
  out: CastleTownCell,
  block: Point[],
  f: PlotFrame,
  id: string,
  [s0, s1, t0, t1]: readonly [number, number, number, number]
): void {
  const middle = (s0 + s1) / 2,
    half = PROFILE.courtLaneMeters / 2,
    off = half + LANE_CLEARANCE_METERS,
    wanted = (PROFILE.squareMeters[0] + PROFILE.squareMeters[1]) / 2,
    count = Math.max(1, Math.round((t1 - t0) / wanted)),
    length = (t1 - t0) / count,
    before = out.compounds.length;
  for (let i = 0; i < count; i++)
    for (const [side, from, to] of [
      ["left", s0, middle - off],
      ["right", middle + off, s1]
    ] as const) {
      const box = [from, to, t0 + i * length, t0 + (i + 1) * length] as const,
        plot = addPlot(out, block, f, `${id}:${side}${i}`, box, side);
      if (plot) out.compounds.push(plot);
    }
  if (out.compounds.length > before)
    out.lanes.push({
      kind: "cross",
      widthMeters: PROFILE.courtLaneMeters,
      points: [toWorld(f, middle, t0), toWorld(f, middle, t1 - half)]
    });
}

/** Small plots on the street, then on both sides of the alley behind them. */
function layNeighbourhood(
  out: CastleTownCell,
  block: Point[],
  f: PlotFrame,
  id: string,
  [s0, s1, t0, t1]: readonly [number, number, number, number],
  rng: Rng,
  tenants: number
): void {
  const middle = (s0 + s1) / 2,
    half = PROFILE.alleyMeters / 2,
    off = half + LANE_CLEARANCE_METERS,
    frontDepth = Math.min(t1 - t0, drawIn(rng, PROFILE.townPlotDepth)),
    widths = (length: number) =>
      fillLength(length, () => ({ width: drawIn(rng, PROFILE.townPlotMeters) }), PROFILE.townPlotMeters[0] * 0.8) ?? [];
  let reach = t0;
  for (const [side, from, to] of [
    ["left", s0, middle - off],
    ["right", middle + off, s1]
  ] as const) {
    let s = from;
    widths(to - from).forEach(({ width }, i) => {
      addTownPlot(out, block, f, `${id}:${side}:street${i}`, [s, s + width, t0, t0 + frontDepth], "street", rng);
      s += width;
    });
    // On the alley, turned a quarter: the plots' depth runs away from it.
    let t = t0 + frontDepth;
    const plotMeters = (PROFILE.townPlotMeters[0] + PROFILE.townPlotMeters[1]) / 2;
    if (tenants > 0 && rng() < alleyTenementChance(tenants, t1 - t, plotMeters, (to - from) / plotMeters)) {
      alleyTenements(rng, t, t1).forEach(({ plot, walls, households, depth }, i) => {
        if (!addPlot(out, block, f, `${id}:${side}:long${i}`, [from, to, ...plot], side)) return;
        const ring =
          side === "left"
            ? clipToBox(block, f, to - depth, to, ...walls)
            : clipToBox(block, f, from, from + depth, ...walls);
        if (ring.length < 3 || Math.abs(polygonArea(ring)) < 0.97 * depth * (walls[1] - walls[0])) return;
        out.tenements.push({ ring, households });
        reach = Math.max(reach, plot[1]);
      });
      continue;
    }
    widths(t1 - t).forEach(({ width }, i) => {
      if (addTownPlot(out, block, f, `${id}:${side}:alley${i}`, [from, to, t, t + width], side, rng))
        reach = Math.max(reach, t + width);
      t += width;
    });
  }
  if (reach > t0)
    out.lanes.push({
      kind: "cross",
      widthMeters: PROFILE.alleyMeters,
      points: [toWorld(f, middle, t0), toWorld(f, middle, reach - half)]
    });
}

type Facing = "street" | "left" | "right";

/** The block's ground in a box of the frame, as a plot with its front on the street or the alley. */
export function addPlot(
  out: Pick<CastleTownCell, "plots" | "open">,
  block: Point[],
  f: PlotFrame,
  id: string,
  [s0, s1, t0, t1]: readonly [number, number, number, number],
  facing: Facing = "street"
): BurgagePlot | undefined {
  const ring = clipToBox(block, f, s0, s1, t0, t1),
    front: [Point, Point] =
      facing === "street"
        ? [toWorld(f, s0, t0), toWorld(f, s1, t0)]
        : facing === "left"
          ? [toWorld(f, s1, t0), toWorld(f, s1, t1)]
          : [toWorld(f, s0, t0), toWorld(f, s0, t1)];
  if (
    ring.length < 3 ||
    !isSimplePolygon(ring, 1) ||
    Math.abs(polygonArea(ring)) < LEAST_FILL * (s1 - s0) * (t1 - t0)
  ) {
    if (ring.length >= 3 && Math.abs(polygonArea(ring)) > 1) out.open.push(ring);
    return undefined;
  }
  const along = facing === "street" ? s1 - s0 : t1 - t0,
    plot: BurgagePlot = {
      id,
      ring,
      front,
      frontageMeters: along,
      depthMeters: facing === "street" ? t1 - t0 : s1 - s0,
      kind: "plot",
      parent: id,
      undivided: true
    };
  out.plots.push(plot);
  return plot;
}

/** A small plot and its one house, on the street or alley, the yard with its well and pit behind it. */
function addTownPlot(
  out: CastleTownCell,
  block: Point[],
  f: PlotFrame,
  id: string,
  box: readonly [number, number, number, number],
  facing: Facing,
  rng: Rng
): boolean {
  const plot = addPlot(out, block, f, id, box, facing);
  if (!plot) return false;
  const [s0, s1, t0, t1] = box,
    depth = Math.min(plot.depthMeters - 1.5, drawIn(rng, PROFILE.townHouseDepth)),
    g = HOUSE_SIDE_GAP_METERS,
    house = clipToBox(
      plot.ring,
      f,
      ...(facing === "street"
        ? ([s0 + g, s1 - g, t0, t0 + depth] as const)
        : facing === "left"
          ? ([s1 - depth, s1, t0 + g, t1 - g] as const)
          : ([s0, s0 + depth, t0 + g, t1 - g] as const))
    );
  if (house.length >= 3 && Math.abs(polygonArea(house)) >= 12) out.houses.push(house);
  return true;
}
