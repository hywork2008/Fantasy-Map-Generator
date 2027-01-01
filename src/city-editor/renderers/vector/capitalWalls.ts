import { JP_CAPITAL_TOWN_PROFILE } from "@/city-editor/generators/burgage/profiles";
import { nearestOnPolyline, pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { cellHouseCount, cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { CAPITAL_VERGE_METERS } from "@/city-editor/generators/vector/generation/mansion";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { growthRandom } from "@/utils/urbanMorphology";
import { angleTo, type JapaneseModel } from "./japaneseModels";
import type { VectorRenderSurface } from "./renderDataTypes";

/**
 * The walls of a capital's blocks (docs/plan/ce-meshless-japanese-capital-town.md §4), from the plots themselves: a roofed
 * earthen wall round each mansion, one between two neighbours, with its gate on the street; and the lower walls behind
 * the town houses and the fences between their yards. Each as its plan and as the Blender-built pieces laid along it.
 */
export interface CapitalWalls {
  surfaces: VectorRenderSurface[];
  models: JapaneseModel[];
}

/** From the plainest to the finest: a wall two mansions share is the finer's. */
const STYLES = ["earth", "white", "lined"] as const;
type Style = (typeof STYLES)[number];
const WALL_WIDTH_METERS: Record<Style, number> = { earth: 1.2, white: 1.3, lined: 1.45 };
const WALL_HEIGHT_METERS = 3;
const WALL_COLORS: Record<Style, string> = { earth: "#a98f66", white: "#e4dfd0", lined: "#c49a58" };
/** The lengths of the models (assets-src/japanese-town/enclosures.py). */
const RUN_METERS = 6;
const CORNER_ARM_METERS = 1.5;
const GATES = {
  yakui: { part: "jp.mansion-gate.yakui", width: 5.5 },
  muna: { part: "jp.mansion-gate.muna", width: 3.6 }
};
/** Ground from which a mansion has five white lines on its wall; frontage from which it has the larger gate. */
const LINED_LEAST_M2 = 6000;
const GREAT_GATE_FRONTAGE_METERS = 45;
const FENCE = { width: 0.3, height: 1.8, colors: { earth: "#a08a66", boards: "#7d6c56" } };
/** A house this near a fence's line stands in its place. */
const BESIDE_HOUSE_METERS = 1.2;
const LEAST_FENCE_METERS = 1;
const ON_LINE_METERS = 0.06;
const SITE_GAP_METERS = 0.3;
/** A side whose wall would be shorter than this has none: two corner pieces need as much. */
const LEAST_WALL_METERS = 2 * CORNER_ARM_METERS;
/** Corners this far from square take no corner piece. */
const SQUARE_SINE = 0.06;

interface Run {
  a: Point;
  b: Point;
  /** What stands at either end: a corner piece, or nothing. */
  corner: [boolean, boolean];
  style: Style;
  /** Out of the mansion's ground. */
  out: Point;
}

const length = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const along = (a: Point, b: Point, meters: number): Point => {
  const l = length(a, b) || 1;
  return [a[0] + ((b[0] - a[0]) * meters) / l, a[1] + ((b[1] - a[1]) * meters) / l];
};
const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const onEdge = (p: Point, a: Point, b: Point) => nearestOnPolyline(p, [a, b]).dist < ON_LINE_METERS;
const edgesOf = (ring: readonly Point[]) => ring.map((a, k): [Point, Point] => [a, ring[(k + 1) % ring.length]]);
const pointKey = (p: Point) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;

interface Plot {
  ring: Point[];
  front: [Point, Point];
  mansion: boolean;
}

/** Whether a plot this wide is a mansion's. */
export const isMansionFront = ([a, b]: readonly Point[]): boolean =>
  length(a, b) >= JP_CAPITAL_TOWN_PROFILE.mansionFrontageMeters;

/** The plots that a house stands on. */
function plotsOf(cell: VectorFabricCell): { plots: Plot[]; houses: Point[][] } {
  const packed = cell.plots;
  if (!packed) return { plots: [], houses: [] };
  const detached = new Set(cell.detached),
    houses = Array.from({ length: cellHouseCount(cell) }, (_, i) => i)
      .filter(i => !detached.has(i))
      .map(i => cellHouseRing(cell, i)),
    plots = packed.offsets
      .map((start, i): Plot => {
        const ring = unpackPoints(packed.coords, cell.origin, start, packed.offsets[i + 1] ?? packed.coords.length / 2),
          front = unpackPoints(packed.fronts, cell.origin, i * 2, i * 2 + 2) as [Point, Point];
        return { ring, front, mansion: isMansionFront(front) };
      })
      .filter(({ ring }) => houses.some(h => pointInPolygon(middle(h[0], h[2] ?? h[1]), ring)));
  return { plots, houses };
}

/** Whether a house stands in one of the block's mansions. */
export function mansionGround(cell: VectorFabricCell): (house: readonly Point[]) => boolean {
  const mansions = plotsOf(cell).plots.filter(p => p.mansion);
  return house => mansions.some(m => pointInPolygon(middle(house[0], house[2] ?? house[1]), m.ring));
}

export function capitalWalls(cell: VectorFabricCell, facilitySites: readonly Point[][]): CapitalWalls {
  const { plots, houses } = plotsOf(cell),
    mansions = plots.filter(p => p.mansion),
    out: CapitalWalls = { surfaces: [], models: [] },
    sites = facilitySites.filter(s => s.some(p => length(p, cell.origin) < 400)),
    onSite = (p: Point) =>
      sites.some(s => pointInPolygon(p, s) || nearestOnPolyline(p, [...s, s[0]]).dist < SITE_GAP_METERS),
    plans = new Map<string, { color: string; role: string; height: number; polygons: VectorPolygon[] }>(),
    draw = (role: string, color: string, height: number, a: Point, b: Point, width: number) => {
      const l = length(a, b);
      if (l < 0.05) return;
      const n: Point = [(-(b[1] - a[1]) / l) * (width / 2), ((b[0] - a[0]) / l) * (width / 2)],
        plan = plans.get(`${role}:${color}`) ?? { color, role, height, polygons: [] };
      plan.polygons.push({
        outer: [
          [a[0] + n[0], a[1] + n[1]],
          [b[0] + n[0], b[1] + n[1]],
          [b[0] - n[0], b[1] - n[1]],
          [a[0] - n[0], a[1] - n[1]]
        ],
        holes: []
      });
      plans.set(`${role}:${color}`, plan);
    },
    place = (part: string, center: Point, front: Point, scale: [number, number, number] = [1, 1, 1]) => {
      if (onSite(center)) return;
      out.models.push({
        part,
        center,
        angle: angleTo(front),
        scale,
        shade: 0.94 + 0.1 * growthRandom(`${cell.id}:wall:${out.models.length}`)
      });
    },
    /** Pieces end to end from `a` to `b`. */
    lay = (part: string, a: Point, b: Point, front: Point) => {
      const l = length(a, b),
        n = Math.max(1, Math.round(l / RUN_METERS));
      if (l < 0.3) return;
      for (let k = 0; k < n; k++) place(part, along(a, b, (l * (k + 0.5)) / n), front, [l / n / RUN_METERS, 1, 1]);
    };

  for (const run of mansionRuns(cell, mansions)) {
    const gate = mansions.flatMap(m => {
      const at = middle(...m.front),
        kind = length(...m.front) >= GREAT_GATE_FRONTAGE_METERS ? GATES.yakui : GATES.muna,
        near = nearestOnPolyline(at, [run.a, run.b]),
        // The front's own wall, parallel to it a verge away.
        facing = Math.abs((m.front[1][0] - m.front[0][0]) * run.out[0] + (m.front[1][1] - m.front[0][1]) * run.out[1]);
      return near.dist < CAPITAL_VERGE_METERS + 0.1 && facing < 0.1 * length(...m.front) && !onSite(near.point)
        ? [{ at: near.point, ...kind }]
        : [];
    })[0];
    const width = WALL_WIDTH_METERS[run.style],
      part = `jp.street-wall.${run.style}`,
      stretch = (a: Point, b: Point, from: boolean, to: boolean) => {
        draw("street-wall", WALL_COLORS[run.style], WALL_HEIGHT_METERS, a, b, width);
        lay(part, from ? along(a, b, CORNER_ARM_METERS) : a, to ? along(b, a, CORNER_ARM_METERS) : b, run.out);
      };
    if (gate && length(run.a, run.b) > gate.width + 2 * CORNER_ARM_METERS) {
      stretch(run.a, along(gate.at, run.a, gate.width / 2), run.corner[0], false);
      stretch(along(gate.at, run.b, gate.width / 2), run.b, false, run.corner[1]);
      draw(
        "street-gate",
        "#5c4b3a",
        3.5,
        along(gate.at, run.a, gate.width / 2),
        along(gate.at, run.b, gate.width / 2),
        2
      );
      place(gate.part, gate.at, run.out);
    } else stretch(run.a, run.b, ...run.corner);
    if (run.corner[1]) {
      // The corner's model joins a run from its -x to one from its -z: of the two arms, the one a quarter turn
      // clockwise of which the other lies.
      const back: Point = [run.a[0] - run.b[0], run.a[1] - run.b[1]],
        l = length(run.a, run.b),
        e: Point = [back[0] / l, back[1] / l],
        inward: Point = [-run.out[0], -run.out[1]],
        clockwise = e[1] * inward[0] - e[0] * inward[1] > 0,
        x = clockwise ? e : inward;
      place(`jp.street-wall-corner.${run.style}`, run.b, [x[1] === 0 ? 0 : -x[1], x[0]]);
    }
  }
  layFences(cell, plots, houses, (style, a, b) => {
    draw("plot-fence", FENCE.colors[style], FENCE.height, a, b, FENCE.width);
    lay(`jp.plot-fence.${style}`, a, b, [(b[1] - a[1]) / length(a, b), (a[0] - b[0]) / length(a, b)]);
  });
  for (const [key, { color, role, height, polygons }] of plans) {
    const cut = sites.map(outer => ({ outer, holes: [] }));
    let drawn = polygons;
    try {
      drawn = regionBoolean(polygons, [], "union", false);
      if (cut.length) drawn = regionBoolean(drawn, cut, "difference", false);
    } catch {
      // Unjoined, they show the same walls.
    }
    if (drawn.length)
      out.surfaces.push({
        id: `${cell.id}~${key}`,
        kind: "feature",
        featureKind: "burgage",
        pieceRole: role,
        polygons: drawn,
        color,
        heightMeters: height,
        elevationMeters: 0.02
      });
  }
  return out;
}

/** The style of a mansion's wall, by its ground: the greatest have the five lines. */
function styleOf(cell: VectorFabricCell, { ring, front }: Plot): Style {
  const area = Math.abs(polygonArea(ring));
  if (area >= LINED_LEAST_M2) return "lined";
  return growthRandom(`${cell.id}:wall-style:${pointKey(middle(...front))}`) < (area > 2400 ? 0.65 : 0.3)
    ? "white"
    : "earth";
}

/**
 * The walls of the mansions: along the line two of them share, and a verge within the ground of one that stands by itself,
 * where a run meets the next of its ring at a corner.
 */
function mansionRuns(cell: VectorFabricCell, mansions: readonly Plot[]): Run[] {
  const runs: Run[] = [],
    shared = new Map<string, Run>(),
    /** Ends of walls that stand alone: a shared wall stops at theirs. */
    outerEnds = new Set<string>(),
    styles = mansions.map(m => styleOf(cell, m));
  mansions.forEach(({ ring }, i) => {
    const side = counterClockwise(ring) ? 1 : -1;
    // Its edges, cut where a neighbour's corner lies on them.
    const pieces = edgesOf(ring).flatMap(([a, b]): Piece[] => {
      const cuts = mansions
        .flatMap((m, j) => (j === i ? [] : m.ring))
        .filter(p => onEdge(p, a, b) && length(p, a) > 0.2 && length(p, b) > 0.2)
        .map(p => length(p, a))
        .sort((x, y) => x - y)
        .filter((x, k, all) => !k || x - all[k - 1] > 0.2);
      const stops = [a, ...cuts.map(x => along(a, b, x)), b],
        l = length(a, b) || 1,
        // Out of the ring: to the right of an edge of a counter-clockwise one.
        normal: Point = [((b[1] - a[1]) / l) * side, ((a[0] - b[0]) / l) * side];
      return stops.slice(1).map((q, k) => {
        const p = stops[k],
          m = middle(p, q),
          other = mansions.findIndex((o, j) => j !== i && edgesOf(o.ring).some(e => onEdge(m, ...e)));
        return { a: p, b: q, out: normal, other };
      });
    });
    for (const { a, b, out, other } of pieces) {
      if (other < 0) {
        outerEnds.add(pointKey(a)).add(pointKey(b));
        continue;
      }
      if (length(a, b) < 0.3) continue;
      const style = STYLES[Math.max(STYLES.indexOf(styles[i]), STYLES.indexOf(styles[other]))];
      shared.set([pointKey(a), pointKey(b)].sort().join("|"), { a, b, out, style, corner: [false, false] });
    }
    runs.push(...standingWalls(pieces).map(run => ({ ...run, style: styles[i] })));
  });
  for (const run of shared.values()) {
    const l = length(run.a, run.b),
      trim = (p: Point) => (outerEnds.has(pointKey(p)) ? CAPITAL_VERGE_METERS : 0);
    if (l <= trim(run.a) + trim(run.b) + 0.3) continue;
    runs.push({ ...run, a: along(run.a, run.b, trim(run.a)), b: along(run.b, run.a, trim(run.b)) });
  }
  return runs;
}

interface Piece {
  a: Point;
  b: Point;
  /** Out of the mansion's ground. */
  out: Point;
  /** The neighbour it is shared with, or -1. */
  other: number;
}

/** The walls of one mansion that no neighbour shares, a verge within its ground. A side too short to hold one there, such
 * as a corner a street cuts off, is left out, and the walls beside it meet instead. */
function standingWalls(pieces: readonly Piece[]): Omit<Run, "style">[] {
  const moved = (p: Point, out: Point): Point => [
      p[0] - out[0] * CAPITAL_VERGE_METERS,
      p[1] - out[1] * CAPITAL_VERGE_METERS
    ],
    end = (piece: Piece, next: Piece, p: Point): { at: Point; corner: boolean } => {
      const cross = piece.out[0] * next.out[1] - piece.out[1] * next.out[0],
        own = moved(p, piece.out);
      // Straight on, or into a wall two mansions share.
      if (Math.abs(cross) < 0.2 || next.other >= 0) return { at: own, corner: false };
      // Where the two walls' lines cross.
      const to = moved(next.a, next.out),
        t = ((to[0] - own[0]) * next.out[0] + (to[1] - own[1]) * next.out[1]) / cross;
      return { at: [own[0] - piece.out[1] * t, own[1] + piece.out[0] * t], corner: Math.abs(cross) > 1 - SQUARE_SINE };
    };
  let left = [...pieces];
  while (left.length > 2) {
    const runs = left.map((piece, k) => {
        const from = end(piece, left[(k + left.length - 1) % left.length], piece.a),
          to = end(piece, left[(k + 1) % left.length], piece.b);
        return { a: from.at, b: to.at, out: piece.out, corner: [from.corner, to.corner] as [boolean, boolean] };
      }),
      room = left.map(({ a, b, other }, k) => {
        const run = runs[k],
          l = length(a, b) || 1;
        return other >= 0
          ? Infinity
          : ((run.b[0] - run.a[0]) * (b[0] - a[0]) + (run.b[1] - run.a[1]) * (b[1] - a[1])) / l;
      }),
      least = Math.min(...room);
    if (least >= LEAST_WALL_METERS) return runs.filter((_, k) => left[k].other < 0);
    left = left.filter((_, k) => k !== room.indexOf(least));
  }
  return [];
}

/** Whether a ring runs counter-clockwise with y to the north. */
function counterClockwise(ring: readonly Point[]): boolean {
  return edgesOf(ring).reduce((n, [a, b]) => n + a[0] * b[1] - b[0] * a[1], 0) > 0;
}

/** The long wall behind a row of town houses, and the fences between their yards, clear of the houses. */
function layFences(
  cell: VectorFabricCell,
  plots: readonly Plot[],
  houses: readonly Point[][],
  lay: (style: "earth" | "boards", a: Point, b: Point) => void
): void {
  const town = plots.filter(p => !p.mansion),
    walled = plots.filter(p => p.mansion).flatMap(p => edgesOf(p.ring)),
    backs: [Point, Point][] = [],
    sides = new Map<string, [Point, Point]>();
  for (const { ring, front } of town)
    for (const [a, b] of edgesOf(ring)) {
      const onFront = [a, b].map(p => onEdge(p, ...front));
      if ((onFront[0] && onFront[1]) || length(a, b) < 0.5) continue;
      if (onFront[0] || onFront[1])
        sides.set([pointKey(a), pointKey(b)].sort().join("|"), onFront[0] ? [a, b] : [b, a]);
      else if (!walled.some(e => onEdge(middle(a, b), ...e))) backs.push([a, b]);
    }
  /** The stretches of a line that no house stands against: its own wall closes the yard there. */
  const between = (style: "earth" | "boards", a: Point, b: Point) => {
    const l = length(a, b),
      u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
      taken = houses
        .flatMap((house): [number, number][] => {
          const beside = house
            .filter(p => Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]) < BESIDE_HOUSE_METERS)
            .map(p => (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]);
          return beside.length > 1 ? [[Math.min(...beside), Math.max(...beside)]] : [];
        })
        .filter(([from, to]) => to > 0 && from < l)
        .sort((x, y) => x[0] - y[0]);
    let at = 0;
    for (const [from, to] of [...taken, [l, l] as const]) {
      if (from - at > LEAST_FENCE_METERS) lay(style, along(a, b, at), along(a, b, Math.min(l, from)));
      at = Math.max(at, to);
    }
  };
  const style = growthRandom(`${cell.id}:back-wall`) < 0.75 ? "earth" : "boards",
    laid: [Point, Point][] = [];
  for (const [a, b] of backs) {
    // Once where two rows back onto each other.
    if (laid.some(e => onEdge(middle(a, b), ...e))) continue;
    laid.push([a, b]);
    between(style, a, b);
  }
  for (const [a, b] of sides.values()) {
    const m = middle(a, b);
    if ([...walled, ...laid].some(e => onEdge(m, ...e))) continue;
    between("boards", a, b);
  }
}

/** Ground of a mansion's garden for each of its trees, and how far these keep off the walls and the buildings. */
const TREE_GROUND_M2 = 260;
const TREE_WALL_METERS = 5.5;
const TREE_HOUSE_METERS = 4.5;
const GARDEN_TREES = [
  ["scots_pine", 0.5],
  ["japanese_maple", 0.75],
  ["edo_higan_cherry", 0.9],
  ["oriental_evergreen", 1]
] as const;

/** The pines, maples and cherries of the mansions' gardens (their kinds and number are hypotheses). */
export function mansionGardenTrees(cell: VectorFabricCell, blocked: readonly Point[][]): VectorLandscapeTree[] {
  const trees: VectorLandscapeTree[] = [],
    near = blocked.filter(r => r.some(p => length(p, cell.origin) < 400));
  plotsOf(cell)
    .plots.filter(p => p.mansion)
    .forEach(({ ring, front }, i) => {
      const rng = makeRng(`${cell.id}:garden:${i}`),
        gate = middle(...front),
        xs = ring.map(p => p[0]),
        ys = ring.map(p => p[1]),
        [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
        own: Point[] = [],
        count = Math.round(Math.abs(polygonArea(ring)) / TREE_GROUND_M2);
      for (let k = 0; k < count * 4 && own.length < count; k++) {
        const point: Point = [x0 + (x1 - x0) * rng(), y0 + (y1 - y0) * rng()],
          [size, kind, turn] = [rng(), rng(), rng()];
        if (
          !pointInPolygon(point, ring) ||
          nearestOnPolyline(point, [...ring, ring[0]]).dist < TREE_WALL_METERS ||
          length(point, gate) < 12 ||
          own.some(p => length(p, point) < 5) ||
          near.some(r => pointInPolygon(point, r) || nearestOnPolyline(point, [...r, r[0]]).dist < TREE_HOUSE_METERS)
        )
          continue;
        own.push(point);
        trees.push({
          id: `${cell.id}~garden${i}.${k}`,
          ownerId: cell.id,
          point,
          radiusMeters: 1.8 + size * 1.4,
          heightMeters: 4.5 + size * 4,
          angleRadians: turn * Math.PI * 2,
          species: GARDEN_TREES.find(([, share]) => kind < share)![0]
        });
      }
    });
  return trees;
}
