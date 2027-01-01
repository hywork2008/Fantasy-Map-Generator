import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionContains } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { BurgSiteRoadEntry } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** Side of the squares the land beyond a town is weighed on, in metres; a wider frame takes larger ones. */
const CELL_METERS = 10;
const MOST_CELLS_ACROSS = 260;

/** What lies on a square. */
const Ground = {
  Other: 0,
  /** Countryside: what woods and fields share. */
  Land: 1,
  Town: 2,
  Road: 3,
  /** Water or wall. */
  Shut: 4
} as const;
type Ground = (typeof Ground)[keyof typeof Ground];

/** The toil of a metre with a cart, a used road's as one (docs/plan/ce-meshless-woods-and-fields.md §3.1). Hypotheses. */
const TOIL = { road: 1, idleRoad: 1.7, town: 1.3, open: 2.6, wood: 9 };
/** How much heavier a slope of one in three makes a metre of open ground. */
const SLOPE_TOIL = 1.5;
/** Town land this near outside the wall is the wall's own margin, where nobody lives. */
const WALL_MARGIN_METERS = 20;

export interface LandGrid {
  /** Squares across and down. */
  across: number;
  cell: number;
  /** The middle of a square. */
  at(index: number): Point;
  /** The squares of countryside. */
  land: number[];
  isLand(index: number): boolean;
  /** The toil from the town's houses to every square, through its gates and over its bridges; Infinity where no cart
   * comes. `wood`: squares under trees. */
  toil(wood?: Uint8Array): Float64Array;
  /** Metres from each square to the nearest square that `marks` holds. */
  distanceTo(marks: (index: number) => boolean): Float64Array;
  isTown(index: number): boolean;
  isRoad(index: number): boolean;
  /** The squares a region covers. */
  covered(regions: readonly VectorPolygon[]): Uint8Array;
}

/** How much a road out of the town is used, 0 to 1: its recorded traffic where the map has one, a trail's little. */
function roadUse(entry: BurgSiteRoadEntry): number | undefined {
  const use = entry.approachTraffic?.share ?? entry.trafficRank;
  if (use !== undefined) return Math.max(0, Math.min(1, use));
  return entry.group === "trails" ? 0.2 : undefined;
}

/** The roads that lead out, each with its use. Without traffic the one with the fewest houses along it is the idle one. */
function approachUse(
  doc: VectorCityDocument,
  lines: ReadonlyMap<VectorPath, Point[]>,
  builtAlong: (line: readonly Point[]) => number
): Map<VectorPath, number> {
  const roads = [...lines.keys()].filter(p => p.role === "road" && p.id.startsWith("input-road:")),
    entries = doc.site?.descriptor?.roads ?? [],
    [cx, cy] = doc.site?.center ?? [0, 0],
    use = new Map<VectorPath, number>();
  for (const road of roads) {
    const line = lines.get(road)!,
      far = line.reduce(
        (a, b) => (Math.hypot(b[0] - cx, b[1] - cy) > Math.hypot(a[0] - cx, a[1] - cy) ? b : a),
        line[0]
      ),
      bearing = (Math.atan2(far[0] - cx, far[1] - cy) * 180) / Math.PI,
      off = (entry: BurgSiteRoadEntry) => Math.abs(((entry.entryAzimuthDeg - bearing + 540) % 360) - 180),
      entry = entries.length ? entries.reduce((a, b) => (off(b) < off(a) ? b : a)) : undefined,
      known = entry && off(entry) < 30 ? roadUse(entry) : undefined;
    if (known !== undefined) use.set(road, known);
  }
  if (!use.size && roads.length > 1)
    use.set(
      roads.map(road => ({ road, built: builtAlong(lines.get(road)!) })).reduce((a, b) => (b.built < a.built ? b : a))
        .road,
      0
    );
  return use;
}

/** The squares and toil of the land round a town. `slopeAt`: how steep the ground is, on relief. */
export function createLandGrid(
  doc: VectorCityDocument,
  countryside: readonly VectorPolygon[],
  townLand: readonly VectorPolygon[],
  slopeAt?: (p: Point) => number
): LandGrid {
  const extent = doc.frame.extentMeters,
    half = extent / 2,
    cell = Math.max(CELL_METERS, extent / MOST_CELLS_ACROSS),
    across = Math.ceil(extent / cell),
    size = across * across,
    ground = new Uint8Array(size),
    idle = new Float32Array(size),
    middle = (i: number) => -half + (i + 0.5) * cell,
    at = (index: number): Point => [middle(index % across), middle(Math.floor(index / across))],
    column = (v: number) => Math.floor((v + half) / cell),
    indexOf = ([x, y]: Point) => {
      const i = column(x),
        j = column(y);
      return i < 0 || j < 0 || i >= across || j >= across ? -1 : j * across + i;
    };
  /** Squares whose middle a region holds, row by row between the crossings of its edges. */
  const covered = (regions: readonly VectorPolygon[]): Uint8Array => {
    const marks = new Uint8Array(size);
    for (const { outer, holes } of regions) {
      const rows = new Map<number, number[]>();
      for (const ring of [outer, ...holes])
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length],
            [low, high] = a[1] < b[1] ? [a, b] : [b, a];
          for (let j = Math.max(0, Math.ceil((low[1] + half) / cell - 0.5)); j < across && middle(j) < high[1]; j++) {
            const x = low[0] + ((high[0] - low[0]) * (middle(j) - low[1])) / (high[1] - low[1]),
              row = rows.get(j);
            if (row) row.push(x);
            else rows.set(j, [x]);
          }
        });
      for (const [j, row] of rows) {
        row.sort((a, b) => a - b);
        for (let k = 0; k + 1 < row.length; k += 2)
          for (let i = Math.max(0, Math.ceil((row[k] + half) / cell - 0.5)); i < across && middle(i) < row[k + 1]; i++)
            marks[j * across + i] = 1;
      }
    }
    return marks;
  };
  const paint = (regions: readonly VectorPolygon[], value: Ground, over: (index: number) => boolean = () => true) => {
    covered(regions).forEach((on, index) => {
      if (on && over(index)) ground[index] = value;
    });
  };
  /** Every square a line runs through, and, `thick`, the next one too, so that no cart slips between two corners. */
  const along = (line: readonly Point[], mark: (index: number) => void, thick = false) => {
    line.forEach((b, i) => {
      const a = line[Math.max(0, i - 1)],
        steps = Math.max(1, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) / cell) * 3));
      for (let k = 0; k <= steps; k++) {
        const index = indexOf([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
        if (index < 0) continue;
        mark(index);
        if (thick && (index + 1) % across) mark(index + 1);
      }
    });
  };
  const lines = new Map(
      Object.values(doc.paths).map((p): [VectorPath, Point[]] => [p, samplePath(p).map(s => s.point)])
    ),
    wall = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner")),
    within = wall && regionContains({ outer: lines.get(wall) ?? samplePath(wall).map(s => s.point), holes: [] });
  paint(countryside, Ground.Land);
  paint(townLand, Ground.Town);
  // The water under a bridge is opened by its road, and the wall at a gate.
  paint(allVectorWater(doc), Ground.Shut);
  const wallLine: number[] = [];
  for (const [path, line] of lines)
    if (path.role !== "road")
      along(
        line,
        index => {
          ground[index] = Ground.Shut;
          if (path === wall) wallLine.push(index);
        },
        path.role === "wall"
      );
  const town = covered(townLand),
    use = approachUse(doc, lines, line => {
      let built = 0;
      along(line, index => {
        built += town[index];
      });
      return built;
    });
  for (const [path, line] of lines)
    if (path.role === "road") {
      const spare = 1 - (use.get(path) ?? 1);
      along(line, index => {
        ground[index] = Ground.Road;
        idle[index] = spare;
      });
    }
  for (const gate of Object.values(doc.connections.gates)) {
    const path = doc.paths[gate.wallPathId];
    if (gate.kind !== "passage" || !path) continue;
    const [x, y] = evaluateAnchor(path, gate.anchor);
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        const index = indexOf([x + dx * cell, y + dy * cell]);
        if (index >= 0 && ground[index] === Ground.Shut) ground[index] = Ground.Road;
      }
  }
  const isLand = (index: number) => ground[index] === Ground.Land,
    land: number[] = [];
  for (let i = 0; i < size; i++) if (isLand(i)) land.push(i);
  /** The metres between neighbours, straight and aslant, to every square from the marked ones: two sweeps. */
  const distanceTo = (marks: (index: number) => boolean): Float64Array => {
    const d = Float64Array.from({ length: size }, (_, i) => (marks(i) ? 0 : Infinity)),
      aslant = cell * Math.SQRT2,
      sweep = (j: number, i: number, back: number) => {
        const index = j * across + i,
          reach = (dj: number, di: number, step: number) => {
            const y = j + dj,
              x = i + di;
            if (y >= 0 && y < across && x >= 0 && x < across) d[index] = Math.min(d[index], d[y * across + x] + step);
          };
        reach(0, back, cell);
        reach(back, 0, cell);
        reach(back, back, aslant);
        reach(back, -back, aslant);
      };
    for (let j = 0; j < across; j++) for (let i = 0; i < across; i++) sweep(j, i, -1);
    for (let j = across - 1; j >= 0; j--) for (let i = across - 1; i >= 0; i--) sweep(j, i, 1);
    return d;
  };
  const wallMarks = new Set(wallLine),
    fromWall = within && distanceTo(index => wallMarks.has(index)),
    homes: number[] = [];
  return {
    across,
    cell,
    at,
    land,
    isLand,
    isTown: index => ground[index] === Ground.Town,
    isRoad: index => ground[index] === Ground.Road,
    covered,
    distanceTo,
    toil: wood => {
      if (!homes.length)
        for (let i = 0; i < size; i++)
          if (ground[i] === Ground.Town && (!within || within(at(i)) || fromWall![i] > WALL_MARGIN_METERS))
            homes.push(i);
      const isRoad = (index: number) => ground[index] === Ground.Road;
      const costOf = (index: number) => {
        switch (ground[index] as Ground) {
          case Ground.Shut:
            return Infinity;
          case Ground.Road:
            return TOIL.road + (TOIL.idleRoad - TOIL.road) * idle[index];
          case Ground.Town:
            return TOIL.town;
          default:
            return wood?.[index] ? TOIL.wood : TOIL.open * (1 + (slopeAt ? slopeAt(at(index)) * 3 * SLOPE_TOIL : 0));
        }
      };
      return cheapest(across, cell, homes, costOf, isRoad);
    }
  };
}

/** The least toil from any of the `starts` to every square of a grid, through its eight neighbours. */
function cheapest(
  across: number,
  cell: number,
  starts: readonly number[],
  costOf: (index: number) => number,
  isRoad: (index: number) => boolean
): Float64Array {
  const size = across * across,
    toil = new Float64Array(size).fill(Infinity),
    costs = Float64Array.from({ length: size }, (_, i) => costOf(i)),
    // A binary heap of squares by their toil when put in.
    keys: number[] = [],
    squares: number[] = [];
  const swap = (a: number, b: number) => {
    [keys[a], keys[b]] = [keys[b], keys[a]];
    [squares[a], squares[b]] = [squares[b], squares[a]];
  };
  const push = (key: number, square: number) => {
    let i = keys.push(key) - 1;
    squares.push(square);
    while (i) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= keys[i]) break;
      swap(i, parent);
      i = parent;
    }
  };
  for (const start of starts) {
    toil[start] = 0;
    push(0, start);
  }
  while (keys.length) {
    const key = keys[0],
      square = squares[0];
    swap(0, keys.length - 1);
    keys.pop();
    squares.pop();
    for (let i = 0; ; ) {
      let child = 2 * i + 1;
      if (child >= keys.length) break;
      if (child + 1 < keys.length && keys[child + 1] < keys[child]) child++;
      if (keys[i] <= keys[child]) break;
      swap(i, child);
      i = child;
    }
    if (key > toil[square]) continue;
    const x = square % across,
      y = (square - x) / across;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx,
          ny = y + dy;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= across || ny >= across) continue;
        const next = ny * across + nx;
        if (costs[next] === Infinity) continue;
        // Not aslant between two shut squares, but along a bridge.
        if (
          dx &&
          dy &&
          !(isRoad(square) && isRoad(next)) &&
          costs[y * across + nx] === Infinity &&
          costs[ny * across + x] === Infinity
        )
          continue;
        const total = key + cell * (dx && dy ? Math.SQRT2 : 1) * ((costs[next] + costs[square]) / 2);
        if (total < toil[next]) {
          toil[next] = total;
          push(total, next);
        }
      }
  }
  return toil;
}
