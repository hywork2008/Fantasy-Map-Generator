import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { indexedContains, regionArea, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import type { JapaneseTownFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { TownPatch, TownPatchInput, TownPatchPlan } from "./townPatches";

/**
 * The land of a Japanese town of strip plots (docs/plan/ce-meshless-japanese-plot-patterns.md §5.4): oblong blocks on
 * a grid that lies along the town's main road, each two rows of plots back to back on the streets of its long sides.
 * The town takes the block nearest its centre next to those it holds until it has the land it needs. A block that
 * meets water or a castle keeps the halves or the quarter of it that stay clear, so none is cut aslant by a shore.
 */

/** Komaki (1563), the Kamimisono site: blocks of about 120 x 180 m (Aichi buried cultural property centre, Kenkyu
 * kiyo 21, 2020, p. 46, from the cadastral map), the plots fronting the streets of the long sides (pp. 46-47). */
const BLOCK_ACROSS_METERS = 120;
const BLOCK_ALONG_METERS = 180;
/** The largest such town: a household to a plot, its records pass the save budget at about 18,000 people. */
export const STRIP_TOWN_MAX_POPULATION = 15000;
/** The most people of each Japanese town: a temple town's many small streets take more of the save budget. */
export const japaneseTownMaxPopulation = (fabric: JapaneseTownFabric): number =>
  fabric === "jp-temple-town" ? 10000 : STRIP_TOWN_MAX_POPULATION;
/** Streets the plots front: Ichijodani's main road was about 5.5 m wide (29th excavation report). */
const FRONT_STREET_METERS = 5.5;
/** Streets across the blocks' ends: a game adjustment between Ichijodani's 2.7 m lane and its main road. */
const CROSS_STREET_METERS = 3.6;
/** The blocks and streets of a grid, in metres. */
export interface GridSpec {
  across: number;
  along: number;
  frontStreet: number;
  crossStreet: number;
  /** The street through the centre along the main road, where it is wider than the rest. */
  avenue?: number;
  /** Cross streets are set off from the next column's by about this much, so that no sight runs through the town. */
  stagger?: number;
  /** The streets the plots front step aside by about this much at each cross street (kagi-no-te), for the same end. */
  jog?: number;
}
const STRIP_GRID: GridSpec = {
  across: BLOCK_ACROSS_METERS,
  along: BLOCK_ALONG_METERS,
  frontStreet: FRONT_STREET_METERS,
  crossStreet: CROSS_STREET_METERS
};
/**
 * A castle town: Komaki's blocks, its main streets broken at every cross street so that none is seen or shot along from
 * end to end. The step is a hypothesis: a little more than the street is wide.
 */
export const CASTLE_TOWN_GRID: GridSpec = { ...STRIP_GRID, jog: 7 };
/** Ichijodani lay some 2 km along its road and 500 m across: ground across the main road counts as this many times farther. */
export const CASTLE_TOWN_ACROSS_COST = 1.8;
/** Tondabayashi (c. 1558-70): six streets north-south over some 400 m and seven wards over some 350 m, so blocks of about
 * 75 x 45 m; its crossings are offset (ate-mage). The widths of its streets and of the offset are hypotheses. */
export const TEMPLE_TOWN_GRID: GridSpec = { across: 45.5, along: 75, frontStreet: 4.5, crossStreet: 3.6, stagger: 3.5 };
/** Kyoto: square blocks of one cho, about 120 m, its medieval streets built in from their first 12 m (a hypothesis). */
export const ENCLOSED_TOWN_GRID: GridSpec = { across: 120, along: 120, frontStreet: 6.5, crossStreet: 6.5 };
/**
 * Kyoto as it was first laid out: blocks of one cho (40 jo, about 120 m) between the middles of their walls and streets
 * of 4 jo (12 m) or 8 jo (24 m), again between the walls. The walls stand `CAPITAL_VERGE_METERS` within the blocks.
 */
export const CAPITAL_TOWN_GRID: GridSpec = { across: 123, along: 123, frontStreet: 9, crossStreet: 9, avenue: 21 };
/** The grid of each Japanese town's blocks. */
export const TOWN_GRIDS: Readonly<Record<JapaneseTownFabric, GridSpec>> = {
  "jp-strip-town": STRIP_GRID,
  "jp-castle-town": CASTLE_TOWN_GRID,
  "jp-temple-town": TEMPLE_TOWN_GRID,
  "jp-enclosed-town": ENCLOSED_TOWN_GRID,
  "jp-capital-town": CAPITAL_TOWN_GRID
};
/** A block keeps this far off water and reserved ground: its street and a verge. */
const CLEARANCE_METERS = 6;
/** A block's outer street and its verge stay on the map. */
const MAP_MARGIN_METERS = 10;
/** Unevenness of the town's edge: each block's cost varies by up to this share either way. */
const EDGE_NOISE = 0.12;
/** A block a kept road runs through is taken as if farther by this factor: its rows are cut. */
const CROSSED_PENALTY = 1.35;
/** Ground steeper than this holds no block (`UNBUILDABLE_GROUND_SLOPE`, 0.35, less a margin). */
const STEEPEST_GRADE = 0.3;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The parts of a block tried in turn, in halves of its sides: whole, one row, half its length, a quarter. */
const PARTS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 2, 2],
  [0, 0, 1, 2],
  [1, 0, 2, 2],
  [0, 0, 2, 1],
  [0, 1, 2, 2],
  [0, 0, 1, 1],
  [1, 0, 2, 1],
  [0, 1, 1, 2],
  [1, 1, 2, 2]
];

export interface GridTownPlan extends TownPatchPlan {
  /** Widths of `streets`, by index. */
  widths: number[];
  /** Roads end short of the town with no straight way to its streets. */
  cutOff: boolean;
}

/** A town that finds less than this share of its land from its first block tries another. */
const SHUT_IN_SHARE = 0.75;

/** The direction of the longest road leaving the town, for the streets the plots front. */
function mainBearing(hub: Point, roads: readonly Point[][], pitch: number): number {
  let best = { length: 0, angle: 0 };
  for (const road of roads) {
    const near = distance(road[0], hub) < distance(road.at(-1)!, hub) ? road : [...road].reverse(),
      length = near.slice(1).reduce((n, p, i) => n + distance(p, near[i]), 0);
    if (length <= best.length + 1e-6) continue;
    // Where it comes within the first blocks, not its far end: a road winds on beyond the town.
    const ahead = near.find(p => distance(p, hub) > pitch) ?? near.at(-1)!;
    best = { length, angle: Math.atan2(ahead[1] - hub[1], ahead[0] - hub[0]) };
  }
  return best.angle;
}

/** How far a row of blocks, `k` along the streets, stands aside of the grid. */
function rowOffset(seed: string, spec: GridSpec, k: number): number {
  if (!spec.jog) return 0;
  const draw = makeRng(`${seed}:grid-row:${k}`)();
  return spec.jog * (0.9 + 0.2 * draw) * (k % 2 ? 1 : -1) * 0.5;
}

/** A town's streets as they will lie: the ground of a whole block or half its length, its street's middle as its edge. */
export function gridTownCells(
  { hub, roads, seed }: Pick<TownPatchInput, "hub" | "roads" | "seed">,
  spec: GridSpec
): {
  angle: number;
  /** The ground of `wide` blocks side by side and `long` along the streets, or of half a block's length. */
  cell: (i: number, k: number, span?: { half?: 0 | 1; wide?: number; long?: number }) => Point[];
} {
  const across = spec.across + spec.frontStreet,
    along = spec.along + spec.crossStreet,
    angle = mainBearing(hub, roads, along),
    v: Point = [Math.cos(angle), Math.sin(angle)],
    u: Point = [v[1], -v[0]];
  return {
    angle,
    cell: (i, k, { half, wide = 1, long = 1 } = {}) => {
      const from = half === 1 ? k + 0.5 : k,
        to = half === 0 ? k + 0.5 : k + long,
        at = (a: number, b: number): Point => {
          const s = a * across + rowOffset(seed, spec, k),
            t = b * along;
          return [hub[0] + u[0] * s + v[0] * t, hub[1] + u[1] * s + v[1] * t];
        };
      return [at(i, from), at(i + wide, from), at(i + wide, to), at(i, to)];
    }
  };
}

export function planGridTown(
  input: TownPatchInput & {
    /** Ground across the main road counts as this many times farther than ground along it: a town strung out on it. */
    acrossCost?: number;
    grid?: GridSpec;
    /** The streets' bearing where something already stands by it, else the longest road's. */
    bearing?: number;
  }
): GridTownPlan {
  const { hub, roads } = input,
    spec = input.grid ?? STRIP_GRID,
    PITCH_ACROSS = spec.across + spec.frontStreet,
    PITCH_ALONG = spec.along + spec.crossStreet,
    angle = input.bearing ?? mainBearing(hub, roads, PITCH_ALONG),
    /** How far the blocks of a column are moved along the streets. */
    offsets = new Map<number, number>(),
    offsetOf = (column: number): number => {
      if (!spec.stagger) return 0;
      if (!offsets.has(column)) {
        const draw = makeRng(`${input.seed}:grid-column:${column}`)();
        offsets.set(column, spec.stagger * (0.6 + 0.4 * draw) * (column % 2 ? 1 : -1) * 0.5);
      }
      return offsets.get(column)!;
    },
    // `v` runs along the streets the plots front, `u` across the blocks.
    v: Point = [Math.cos(angle), Math.sin(angle)],
    u: Point = [v[1], -v[0]],
    /** A corner of the grid in half pitches from the centre, to a tenth of a millimetre. */
    corner = (i: number, k: number, column = 0, row = 0): Point =>
      placeOf((i * PITCH_ACROSS) / 2 + rowOffset(input.seed, spec, row), (k * PITCH_ALONG) / 2 + offsetOf(column)),
    placeOf = (s: number, t: number): Point => {
      const at = (n: 0 | 1) => Math.round((hub[n] + u[n] * s + v[n] * t) * 1e4) / 1e4 || 0;
      return [at(0), at(1)];
    },
    ringOf = (i0: number, k0: number, i1: number, k1: number, column: number, row: number): Point[] => [
      corner(i0, k0, column, row),
      corner(i1, k0, column, row),
      corner(i1, k1, column, row),
      corner(i0, k1, column, row)
    ],
    // Whole blocks on the map shown: one cut by its edge would lose the houses beyond it.
    half = Math.min(input.halfExtentMeters, (input.shownHalfMeters ?? Infinity) - MAP_MARGIN_METERS),
    barred = [...input.water, ...input.reserved],
    barredAt = indexedContains(barred),
    clear = (ring: Point[]) => {
      if (ring.some(p => Math.max(Math.abs(p[0]), Math.abs(p[1])) > half)) return false;
      if (input.gradeAt) {
        const at = [...ring, [(ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2] as Point];
        if (at.reduce((n, p) => n + input.gradeAt!(p), 0) / at.length > STEEPEST_GRADE) return false;
      }
      if (!barred.length) return true;
      if (ring.some(barredAt) || regionsOverlap([{ outer: ring, holes: [] }], barred, 1e-6)) return false;
      const closed = [...ring, ring[0]];
      return barred.every(b =>
        [b.outer, ...b.holes].every(
          r =>
            r.every(p => nearestOnPolyline(p, closed).dist >= CLEARANCE_METERS) &&
            ring.every(p => nearestOnPolyline(p, [...r, r[0]]).dist >= CLEARANCE_METERS)
        )
      );
    };

  interface Block {
    i: number;
    k: number;
    part: readonly [number, number, number, number];
    ring: Point[];
    centre: Point;
    area: number;
    cost: number;
    crossed: boolean;
  }
  const known = new Map<string, Block | undefined>(),
    keyOf = (i: number, k: number) => `${i},${k}`,
    blockAt = (i: number, k: number): Block | undefined => {
      const key = keyOf(i, k);
      if (known.has(key)) return known.get(key);
      let block: Block | undefined;
      for (const part of PARTS) {
        const ring = ringOf(2 * i + part[0], 2 * k + part[1], 2 * i + part[2], 2 * k + part[3], i, k);
        if (!clear(ring)) continue;
        const centre: Point = [(ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2],
          crossed = roads.some(r => r.some((p, n) => n > 0 && crosses(r[n - 1], p, ring))),
          noise = makeRng(`${input.seed}:grid-block:${key}`)();
        block = {
          i,
          k,
          part,
          ring,
          centre,
          area: regionArea({ outer: ring, holes: [] }),
          crossed,
          cost:
            Math.hypot(
              ((centre[0] - hub[0]) * u[0] + (centre[1] - hub[1]) * u[1]) * (input.acrossCost ?? 1),
              (centre[0] - hub[0]) * v[0] + (centre[1] - hub[1]) * v[1]
            ) *
            (1 + (2 * noise - 1) * EDGE_NOISE) *
            // The four blocks round the centre always stand: a road ends in their middle.
            (crossed && Math.max(Math.abs(i + 0.5), Math.abs(k + 0.5)) > 1 ? CROSSED_PENALTY : 1)
        };
        break;
      }
      known.set(key, block);
      return block;
    },
    /** The halves of the grid's lines a block has a side on. */
    sides = (b: Block): string[] => {
      const [i0, k0, i1, k1] = [2 * b.i + b.part[0], 2 * b.k + b.part[1], 2 * b.i + b.part[2], 2 * b.k + b.part[3]],
        out: string[] = [];
      for (const i of [i0, i1]) if (i % 2 === 0) for (let k = k0; k < k1; k++) out.push(`v:${i}:${k}`);
      for (const k of [k0, k1]) if (k % 2 === 0) for (let i = i0; i < i1; i++) out.push(`u:${i}:${k}`);
      return out;
    };

  // The nearest block beside the town, until it holds its land.
  const grow = (first?: Block) => {
    const taken: Block[] = [],
      lines = new Map<string, number>(),
      frontier = new Map<string, Block>(),
      offer = (i: number, k: number) => {
        const b = blockAt(i, k);
        if (b && !taken.includes(b)) frontier.set(keyOf(i, k), b);
      };
    if (first) offer(first.i, first.k);
    else {
      for (const i of [-1, 0]) for (const k of [-1, 0]) offer(i, k);
      // A centre on the shore or under the castle: the town starts from the nearest ground a block stands on.
      for (let reach = 2; !frontier.size && reach <= 8; reach++)
        for (let i = -reach; i < reach; i++) for (let k = -reach; k < reach; k++) offer(i, k);
    }
    let held = 0;
    while (frontier.size && held < input.areaMeters2) {
      const next = [...frontier.values()]
        // Streets join the town's: a block shares a side with it.
        .filter(b => !taken.length || sides(b).some(s => lines.has(s)))
        .reduce<Block | undefined>((a, b) => (!a || b.cost < a.cost ? b : a), undefined);
      if (!next) break;
      frontier.delete(keyOf(next.i, next.k));
      for (const s of sides(next)) lines.set(s, (lines.get(s) ?? 0) + 1);
      taken.push(next);
      held += next.area;
      for (const [i, k] of [
        [next.i - 1, next.k],
        [next.i + 1, next.k],
        [next.i, next.k - 1],
        [next.i, next.k + 1]
      ])
        offer(i, k);
    }
    return { taken, lines, held };
  };
  let town = grow();
  // Its first block shut in by water or the castle, the town has no room to grow: it starts from the nearest one
  // beside it that has.
  if (town.held < input.areaMeters2 * SHUT_IN_SHARE) {
    const tried = new Set(town.taken),
      starts = [-2, -1, 0, 1].flatMap(i => [-2, -1, 0, 1].flatMap(k => blockAt(i, k) ?? []));
    for (const first of starts.sort((a, b) => a.cost - b.cost)) {
      if (tried.has(first)) continue;
      const other = grow(first);
      for (const b of other.taken) tried.add(b);
      if (other.held > town.held) town = other;
      if (town.held >= input.areaMeters2 * SHUT_IN_SHARE) break;
    }
  }
  const { taken, lines } = town;
  if (!taken.length) throw new Error("town-patches");

  // A street on every side of a block, one stretch from crossing to crossing.
  const streets: [Point, Point][] = [],
    widths: number[] = [],
    done = new Set<string>();
  if (spec.stagger) {
    // The blocks on either side of a street end at different places along it: it is one stretch from each to the next.
    const ends = new Map<number, [number, number][]>();
    for (const b of taken)
      for (const i of [2 * b.i + b.part[0], 2 * b.i + b.part[2]])
        if (i % 2 === 0)
          ends.set(i, [
            ...(ends.get(i) ?? []),
            [2 * b.k + b.part[1], 2 * b.k + b.part[3]].map(k => (k * PITCH_ALONG) / 2 + offsetOf(b.i)) as [
              number,
              number
            ]
          ]);
    for (const [i, runs] of ends) {
      const cuts = [...new Set(runs.flat())].sort((a, b) => a - b);
      cuts.slice(1).forEach((to, n) => {
        const from = cuts[n];
        if (to - from < 0.01 || !runs.some(([a, b]) => a <= from + 1e-6 && b >= to - 1e-6)) return;
        streets.push([placeOf((i * PITCH_ACROSS) / 2, from), placeOf((i * PITCH_ACROSS) / 2, to)]);
        widths.push(spec.frontStreet);
      });
    }
  }
  if (spec.jog) {
    // The same across: the blocks on either side of a cross street end at different places along it.
    const ends = new Map<number, [number, number][]>();
    for (const b of taken)
      for (const k of [2 * b.k + b.part[1], 2 * b.k + b.part[3]])
        if (k % 2 === 0)
          ends.set(k, [
            ...(ends.get(k) ?? []),
            [2 * b.i + b.part[0], 2 * b.i + b.part[2]].map(
              i => (i * PITCH_ACROSS) / 2 + rowOffset(input.seed, spec, b.k)
            ) as [number, number]
          ]);
    for (const [k, runs] of ends) {
      const cuts = [...new Set(runs.flat())].sort((a, b) => a - b);
      cuts.slice(1).forEach((to, n) => {
        const from = cuts[n];
        if (to - from < 0.01 || !runs.some(([a, b]) => a <= from + 1e-6 && b >= to - 1e-6)) return;
        streets.push([placeOf(from, (k * PITCH_ALONG) / 2), placeOf(to, (k * PITCH_ALONG) / 2)]);
        widths.push(spec.crossStreet);
      });
    }
  }
  for (const key of lines.keys()) {
    if (done.has(key)) continue;
    const [axis, a, b] = key.split(":"),
      along = axis === "v",
      fixed = Number(along ? a : b),
      from = Number(along ? b : a),
      start = from - (((from % 2) + 2) % 2),
      halves = [start, start + 1].filter(n => lines.has(along ? `v:${fixed}:${n}` : `u:${n}:${fixed}`));
    for (const n of halves) done.add(along ? `v:${fixed}:${n}` : `u:${n}:${fixed}`);
    if (along ? spec.stagger : spec.jog) continue;
    const ends = [halves[0], halves.at(-1)! + 1],
      column = start / 2;
    streets.push(
      along
        ? [corner(fixed, ends[0], 0, start / 2), corner(fixed, ends[1], 0, start / 2)]
        : [corner(ends[0], fixed, column), corner(ends[1], fixed, column)]
    );
    widths.push(along ? (fixed === 0 && spec.avenue) || spec.frontStreet : spec.crossStreet);
  }
  // The main road lies along the grid: where it runs in a street's place, no street is laid over it.
  for (const road of roads)
    for (const end of [road[0], road.at(-1)!]) {
      const index = streets.findIndex(([a, b]) => nearestOnPolyline(end, [a, b]).dist < 0.5);
      if (index < 0 || streets[index].some(p => distance(p, end) < 1)) continue;
      const [a, b] = streets[index],
        width = widths[index];
      streets.splice(index, 1, [a, [...end]], [[...end], b]);
      widths.splice(index, 1, width, width);
    }
  for (let i = streets.length - 1; i >= 0; i--) {
    const [a, b] = streets[i],
      onRoad = (p: Point) => roads.some(r => nearestOnPolyline(p, r).dist < 0.5);
    if (![a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point].every(onRoad)) continue;
    streets.splice(i, 1);
    widths.splice(i, 1);
  }
  // Each road that stops short of the streets runs on to the nearest one, square to it.
  let cutOff = false;
  const dry = (a: Point, b: Point) => {
    const n = Math.max(1, Math.ceil(distance(a, b) / 2));
    // Its first steps may leave a bridge's landing on the bank.
    for (let i = 1; i <= n; i++)
      if (barredAt([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])) return false;
    return true;
  };
  for (const road of roads)
    for (const end of [road[0], road.at(-1)!]) {
      if (roads.some(r => r !== road && nearestOnPolyline(end, r).dist < 0.5)) continue;
      if (Math.max(Math.abs(end[0]), Math.abs(end[1])) > input.halfExtentMeters) continue;
      const near = streets
        .map((s, index) => ({ index, ...nearestOnPolyline(end, s) }))
        .sort((a, b) => a.dist - b.dist)
        .find(s => s.dist < 0.5 || dry(end, s.point));
      if (!near) {
        cutOff = true;
        continue;
      }
      if (near.dist < 0.5 || streets.some(s => road.some((p, n) => n > 0 && meets(road[n - 1], p, s[0], s[1]))))
        continue;
      const [a, b] = streets[near.index],
        width = widths[near.index],
        // No stub shorter than a street is wide is left beside a crossing.
        foot = [a, b].find(p => distance(p, near.point) < 8) ?? roundedPoint(near.point);
      if (foot !== a && foot !== b) {
        streets.splice(near.index, 1, [a, foot], [foot, b]);
        widths.splice(near.index, 1, width, width);
      }
      streets.push([[...end], foot]);
      widths.push(spec.frontStreet);
    }

  const patches = taken.map((b, order): TownPatch => {
    const land: VectorPolygon = { outer: b.ring, holes: [] },
      own = sides(b);
    return {
      ring: b.ring,
      centre: b.centre,
      land: [land],
      areaMeters2: b.area,
      order,
      neighbours: taken.flatMap((o, i) => (o !== b && sides(o).some(s => own.includes(s)) ? [i] : [])),
      rim: own.some(s => lines.get(s) === 1),
      onRoad: b.crossed || own.some(s => s.startsWith("v:0:"))
    };
  });
  return { patches, streets, widths, roadside: [], cutOff };
}

const roundedPoint = (p: Point): Point => [Math.round(p[0] * 1e4) / 1e4 || 0, Math.round(p[1] * 1e4) / 1e4 || 0];

/** Whether two stretches meet, ends included. */
function meets(a: Point, b: Point, p: Point, q: Point): boolean {
  const side = (o: Point, d: Point, x: Point) => (d[0] - o[0]) * (x[1] - o[1]) - (d[1] - o[1]) * (x[0] - o[0]);
  return side(a, b, p) * side(a, b, q) <= 0 && side(p, q, a) * side(p, q, b) <= 0;
}

/** Whether a stretch of road runs through a block, not along its side. */
function crosses(a: Point, b: Point, ring: Point[]): boolean {
  const n = Math.max(1, Math.ceil(distance(a, b) / 10));
  for (let i = 0; i <= n; i++) {
    const p: Point = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
    if (pointInPolygon(p, ring) && nearestOnPolyline(p, [...ring, ring[0]]).dist > FRONT_STREET_METERS) return true;
  }
  return false;
}
