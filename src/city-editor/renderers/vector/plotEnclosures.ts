import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { cellHouseCount, cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import { growthRandom } from "@/utils/urbanMorphology";
import { angleTo, type JapaneseModel } from "./japaneseModels";
import { builtPlots, COMPOUND_GATE_METERS, COMPOUND_LEAST_METERS } from "./plotSurfaces";

/**
 * What bounds the plots of a Japanese block as Blender-built pieces (docs/plan/ce-japanese-town-models.md §6), from the
 * plots themselves. `wall`: an earthen wall on a stone foot round each compound of a castle town, with a gate of two posts
 * in the middle of its front, as the warriors' houses of Ichijodani are restored from their excavated foundations.
 * `hedge`: a clipped hedge along the sides and backs of a moated village's homesteads. Neighbours share one.
 */
export type EnclosureStyle = "wall" | "hedge";

/** Half the width of the ground it takes, a wall's under its coping; a hedge's end piece is as long
 * (assets-src/japanese-town/hedges.py, enclosures.py). */
const HALF_METERS: Record<EnclosureStyle, number> = { wall: 0.42, hedge: 0.35 };
/** How far it runs on past the middle of another it meets at a corner: to the outer face of a wall, not of its coping. */
const REACH_METERS: Record<EnclosureStyle, number> = { wall: 0.13, hedge: 0.35 };
const WALL_PART = "jp.plot-fence.earth";
const RUN_METERS = 6;
const SHORT_RUN_METERS = 2;
/** A stretch shorter than this is laid in the short runs. */
const LEAST_LONG_METERS = 4.2;
const LEAST_WALL_METERS = 0.3;
const SAMPLE_METERS = 0.2;
/** Width of the gate's model. */
const GATE_MODEL_METERS = 3.6;
const HOUSE_GAP_METERS = 0.15;
const ON_LINE_METERS = 0.06;
const JOINED_METERS = 0.1;
/** A hedge runs on past a corner by half its width where that is square, and by no less than this share of it. */
const LEAST_REACH = 0.3;

interface Line {
  a: Point;
  b: Point;
}
interface Side extends Line {
  /** Out of the plot, a unit vector. */
  out: Point;
  /** Whether a neighbour has the same side. */
  shared: boolean;
  front: boolean;
}

const length = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const toward = (a: Point, b: Point, meters: number): Point => {
  const l = length(a, b) || 1;
  return [a[0] + ((b[0] - a[0]) * meters) / l, a[1] + ((b[1] - a[1]) * meters) / l];
};
const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const onLine = (p: Point, a: Point, b: Point) => nearestOnPolyline(p, [a, b]).dist < ON_LINE_METERS;
const edgesOf = (ring: readonly Point[]) => ring.map((a, k): [Point, Point] => [a, ring[(k + 1) % ring.length]]);
const pointKey = (p: Point) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;

export function plotEnclosures(
  cells: readonly VectorFabricCell[],
  style: EnclosureStyle,
  facilitySites: readonly Point[][]
): JapaneseModel[] {
  const half = HALF_METERS[style],
    // Of every block at once: the homesteads on either side of a hedge may be of two.
    plots = cells.flatMap(cell => plotsOf(cell, style)),
    gates = style === "wall" ? plots : [],
    blocked = [
      ...facilitySites.map(ring => ({ ring, gap: half })),
      // A compound's buildings stand clear of its wall; a homestead's may stand on its very edge.
      ...(style === "hedge"
        ? cells.flatMap(cell =>
            Array.from({ length: cellHouseCount(cell) }, (_, i) => ({
              ring: cellHouseRing(cell, i),
              gap: half + HOUSE_GAP_METERS
            }))
          )
        : [])
    ].map(({ ring, gap }) => ({ ring, gap, box: boxOf(ring, gap) })),
    models: JapaneseModel[] = [];
  for (const line of hedgeLines(
    plots.map(p => plotSides(p, plots)),
    half,
    REACH_METERS[style],
    style === "hedge"
  )) {
    const around = boxOf([line.a, line.b], 0),
      near = blocked.filter(({ box }) => meets(box, around)),
      openings = gates.filter(({ box }) => meets(box, around)),
      open = (p: Point) =>
        !openings.some(({ front }) => inGate(p, front, half)) &&
        !near.some(
          ({ ring, gap, box }) =>
            meets(box, [...p, ...p]) && (pointInPolygon(p, ring) || nearestOnPolyline(p, [...ring, ring[0]]).dist < gap)
        );
    for (const stretch of openStretches(line, open)) lay(models, style, stretch);
  }
  for (const { ring, front } of gates) {
    const gate = gateOf(ring, front, half),
      shut = blocked.some(
        ({ ring: site, gap, box }) =>
          meets(box, [...gate.center, ...gate.center]) &&
          (pointInPolygon(gate.center, site) || nearestOnPolyline(gate.center, [...site, site[0]]).dist < gap + 1)
      );
    if (!shut) models.push(gate);
  }
  return models;
}

/** The plots of a block that have hedges: those a house stands on, in a castle town only its compounds. */
function plotsOf(cell: VectorFabricCell, style: EnclosureStyle): Plot[] {
  const packed = cell.plots;
  if (!packed || packed.venelles?.widths.length || !cellHouseCount(cell)) return [];
  const rings = packed.offsets.map((start, i) =>
      unpackPoints(packed.coords, cell.origin, start, packed.offsets[i + 1] ?? packed.coords.length / 2)
    ),
    built = builtPlots(cell, rings);
  return rings
    .map((ring, i) => ({
      ring,
      front: unpackPoints(packed.fronts, cell.origin, i * 2, i * 2 + 2) as [Point, Point],
      box: boxOf(ring, ON_LINE_METERS)
    }))
    .filter(({ front }, i) => built[i] && (style === "hedge" || length(...front) >= COMPOUND_LEAST_METERS));
}

type Box = readonly [number, number, number, number];
const boxOf = (ring: readonly Point[], grow: number): Box => [
  Math.min(...ring.map(p => p[0])) - grow,
  Math.min(...ring.map(p => p[1])) - grow,
  Math.max(...ring.map(p => p[0])) + grow,
  Math.max(...ring.map(p => p[1])) + grow
];
const meets = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** The gate in the opening at the middle of a compound's front, in the line of its wall: two posts under a small roof. */
function gateOf(ring: readonly Point[], [a, b]: readonly [Point, Point], half: number): JapaneseModel {
  const m = middle(a, b),
    l = length(a, b) || 1,
    left: Point = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l],
    inward: Point = pointInPolygon([m[0] + left[0], m[1] + left[1]], [...ring]) ? left : [-left[0], -left[1]];
  return {
    part: "jp.mansion-gate.muna",
    center: moved(m, [-inward[0], -inward[1]], half),
    angle: angleTo([-inward[0], -inward[1]]),
    scale: [COMPOUND_GATE_METERS / GATE_MODEL_METERS, 0.9, 1],
    shade: 0.9 + 0.16 * growthRandom(`compound-gate:${pointKey(m)}`)
  };
}

/** Whether a point of the hedge along a front lies in the opening at its middle. */
function inGate(p: Point, [a, b]: readonly [Point, Point], half: number): boolean {
  const l = length(a, b),
    m = middle(a, b),
    u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
    [x, y] = [p[0] - m[0], p[1] - m[1]];
  return Math.abs(x * u[0] + y * u[1]) < COMPOUND_GATE_METERS / 2 && Math.abs(x * u[1] - y * u[0]) < 2 * half;
}

interface Plot {
  ring: Point[];
  front: [Point, Point];
  box: Box;
}

/** A plot's sides in order, cut where a neighbour's corner lies on them. */
function plotSides(plot: Plot, plots: readonly Plot[]): Side[] {
  const { ring, front, box } = plot,
    others = plots.filter(o => o !== plot && meets(box, o.box)),
    turn = edgesOf(ring).reduce((n, [a, b]) => n + a[0] * b[1] - b[0] * a[1], 0) > 0 ? 1 : -1;
  return edgesOf(ring)
    .filter(([a, b]) => length(a, b) > 0.01)
    .flatMap(([a, b]) => {
      const l = length(a, b),
        cuts = others
          .flatMap(o => o.ring)
          .filter(p => onLine(p, a, b) && length(p, a) > 0.2 && length(p, b) > 0.2)
          .map(p => length(p, a))
          .sort((x, y) => x - y)
          .filter((x, k, xs) => !k || x - xs[k - 1] > 0.2),
        stops = [a, ...cuts.map(x => toward(a, b, x)), b],
        // To the right of an edge of a counter-clockwise ring.
        out: Point = [((b[1] - a[1]) / l) * turn, ((a[0] - b[0]) / l) * turn];
      return stops.slice(1).map((q, k): Side => {
        const m = middle(stops[k], q);
        return {
          a: stops[k],
          b: q,
          out,
          shared: others.some(o => edgesOf(o.ring).some(e => onLine(m, ...e))),
          front: onLine(a, ...front) && onLine(b, ...front)
        };
      });
    });
}

/**
 * The middle lines of the hedges, from outer face to outer face: one along each side that two plots share, and one half
 * its width within any other side, so that none reaches a road.
 */
function hedgeLines(plots: readonly Side[][], half: number, past: number, openFronts: boolean): Line[] {
  const lines: Line[] = [],
    shared = new Map<string, Line>(),
    /** Corners with a hedge within its own plot: a shared one stops at its outer face. */
    outer = new Set<string>();
  for (const sides of plots) {
    sides.forEach((side, k) => {
      if (side.shared) {
        shared.set([pointKey(side.a), pointKey(side.b)].sort().join("|"), { a: side.a, b: side.b });
        return;
      }
      outer.add(pointKey(side.a)).add(pointKey(side.b));
      if (openFronts && side.front) return;
      const before = sides[(k + sides.length - 1) % sides.length],
        after = sides[(k + 1) % sides.length],
        a = cornerOf(side, before, side.a, half),
        b = cornerOf(side, after, side.b, half),
        bare = (next: Side) => openFronts && next.front && !next.shared,
        reach = (next: Side) => (next.shared || bare(next) ? 0 : past * Math.max(LEAST_REACH, turnOf(side, next))),
        // A hedge runs out to the edge of a front that has none.
        from = bare(before) ? moved(side.a, side.out, half) : a,
        to = bare(after) ? moved(side.b, side.out, half) : b;
      // A side so short that its ends have passed one another is closed by the hedges beside it.
      if ((to[0] - from[0]) * (side.b[0] - side.a[0]) + (to[1] - from[1]) * (side.b[1] - side.a[1]) <= 0) return;
      lines.push({ a: toward(from, to, -reach(before)), b: toward(to, from, -reach(after)) });
    });
  }
  for (const { a, b } of joined([...shared.values()])) {
    const reach = (p: Point) => (outer.has(pointKey(p)) ? 0 : past);
    lines.push({ a: toward(a, b, -reach(a)), b: toward(b, a, -reach(b)) });
  }
  return lines;
}

/** The sine of the turn from one side to the next: 1 at a square corner. */
const turnOf = (a: Side, b: Side) => Math.abs(a.out[0] * b.out[1] - a.out[1] * b.out[0]);
const moved = (p: Point, out: Point, meters: number): Point => [p[0] - out[0] * meters, p[1] - out[1] * meters];

/** Where the hedge within `side` ends at its corner `p`: where its line meets that within `next`, or beside `p`. */
function cornerOf(side: Side, next: Side, p: Point, half: number): Point {
  const own = moved(p, side.out, half),
    cross = side.out[0] * next.out[1] - side.out[1] * next.out[0];
  if (next.shared || turnOf(side, next) < 0.2) return own;
  const to = moved(p, next.out, half),
    t = ((to[0] - own[0]) * next.out[0] + (to[1] - own[1]) * next.out[1]) / cross;
  return [own[0] - side.out[1] * t, own[1] + side.out[0] * t];
}

/** The same lines, those that carry straight on from one another joined into one. */
function joined(lines: Line[]): Line[] {
  const left = [...lines],
    out: Line[] = [];
  while (left.length) {
    let line = left.pop()!;
    for (let k = 0; k < left.length; k++) {
      const next = left[k],
        met = [
          [line.a, line.b, next.a, next.b],
          [line.a, line.b, next.b, next.a],
          [line.b, line.a, next.a, next.b],
          [line.b, line.a, next.b, next.a]
        ].find(([far, at, from, to]) => length(at, from) < JOINED_METERS && straightOn(far, at, to));
      if (!met) continue;
      line = { a: met[0], b: met[3] };
      left.splice(k, 1);
      k = -1;
    }
    out.push(line);
  }
  return out;
}

function straightOn(a: Point, b: Point, c: Point): boolean {
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]],
    size = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return ux * vx + uy * vy > 0 && Math.abs(ux * vy - uy * vx) < 0.01 * size;
}

/** The stretches of a line whose every point is open. */
function openStretches({ a, b }: Line, open: (p: Point) => boolean): Line[] {
  const l = length(a, b),
    count = Math.max(1, Math.ceil(l / SAMPLE_METERS)),
    at = (k: number) => toward(a, b, (l * k) / count),
    out: Line[] = [];
  let from = -1;
  for (let k = 0; k <= count + 1; k++) {
    const free = k <= count && open(at(k));
    if (free && from < 0) from = k;
    if (!free && from >= 0) {
      if (k - 1 > from) out.push({ a: at(from), b: at(k - 1) });
      from = -1;
    }
  }
  return out;
}

/** Two ends and the runs between them. */
function lay(models: JapaneseModel[], style: EnclosureStyle, { a, b }: Line): void {
  const half = HALF_METERS[style],
    l = length(a, b),
    between = l - 2 * half;
  if (between < 0) return;
  const place = (part: string, center: Point, from: Point, to: Point, stretch: number) => {
    models.push({
      part,
      center,
      // A piece's +x runs from `from` to `to`.
      angle: Math.atan2(to[1] - from[1], to[0] - from[0]),
      scale: [stretch, 1, 1],
      shade: 0.9 + 0.16 * growthRandom(`hedge-shade:${pointKey(center)}`),
      along: [from, to]
    });
  };
  if (style === "wall") {
    if (l < LEAST_WALL_METERS) return;
    const count = Math.max(1, Math.round(l / RUN_METERS));
    for (let k = 0; k < count; k++) {
      const ends = [toward(a, b, (l * k) / count), toward(a, b, (l * (k + 1)) / count)];
      place(WALL_PART, middle(ends[0], ends[1]), ends[0], ends[1], l / count / RUN_METERS);
    }
    return;
  }
  const [p, q] = [toward(a, b, half), toward(b, a, half)];
  place("jp.hedge-end.plain", p, p, a, 1);
  place("jp.hedge-end.plain", q, q, b, 1);
  if (between < 0.02) return;
  const long = between >= LEAST_LONG_METERS,
    run = long ? RUN_METERS : SHORT_RUN_METERS,
    count = Math.max(1, Math.round(between / run));
  for (let k = 0; k < count; k++) {
    const ends = [toward(p, q, (between * k) / count), toward(p, q, (between * (k + 1)) / count)],
      draw = growthRandom(`hedge-run:${pointKey(ends[0])}:${pointKey(ends[1])}`);
    // Either way round, so that two models make four.
    if (draw < 0.5) ends.reverse();
    place(
      `jp.hedge.plain-${long ? ((draw * 4) % 2 < 1 ? "a" : "b") : "short"}`,
      middle(ends[0], ends[1]),
      ends[0],
      ends[1],
      between / count / run
    );
  }
}
