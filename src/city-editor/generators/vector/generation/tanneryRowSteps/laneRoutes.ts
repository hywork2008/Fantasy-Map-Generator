import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorPath } from "@/city-editor/types/vector/document";
import { createLaneGround, type LaneGround } from "./laneGround";
import type { LaneObstacles } from "./laneObstacles";

/** Farthest road a lane may run back to. */
const LANE_REACH_METERS = 400;
/** Straight lane routes tried per run of yards, nearest first. */
const STRAIGHT_LANE_TRIES = 6;
/** Cell of the grid a lane's way round obstacles is searched on. */
const LANE_GRID_METERS = 5;

/** A way from a run of yards back to a road. */
export interface LaneRoute {
  road: VectorPath;
  anchor: CurveAnchor;
  /** Where it leaves the road. */
  start: Point;
  /** The corners of a way round obstacles, from the road. */
  via?: Point[];
}

type Cell = [i: number, j: number];

/**
 * The routes from a run's end yard, straight ones first. The way round is searched only when no straight route served
 * the whole run (`worthSearching`): it is the costliest, and last.
 */
export function createLaneRoutes(obstacles: LaneObstacles) {
  const ground = createLaneGround(obstacles);
  return function* routesFrom(head: Point, worthSearching: () => boolean): Generator<LaneRoute> {
    yield* straightRoutes(obstacles.roads, head);
    if (!worthSearching()) return;
    const around = routeAround(obstacles, ground, head);
    if (around) yield around;
  };
}

function straightRoutes(roads: readonly VectorPath[], head: Point): LaneRoute[] {
  return roads
    .flatMap(road => {
      // The nearest point of each road, and points along it every 15 m, for a lane that cannot run straight there.
      const samples = samplePath(road);
      const targets: Point[] = [head];
      for (let i = 0, next = 0; i < samples.length; i++)
        if (samples[i].distance >= next) {
          targets.push(samples[i].point);
          next = samples[i].distance + 15;
        }
      return targets.map(q => {
        const anchor = nearestRoadAnchor(road, q, samples),
          start = evaluateAnchor(road, anchor);
        return { road, anchor, start, d: Math.hypot(start[0] - head[0], start[1] - head[1]) };
      });
    })
    .filter(r => r.d <= LANE_REACH_METERS)
    .sort((x, y) => x.d - y.d)
    .slice(0, STRAIGHT_LANE_TRIES);
}

/**
 * A way round what lies between `head` and the roads (the town wall, a burial ground, a bend of the river): a search
 * on a grid of LANE_GRID_METERS cells to the nearest road, its corners then pulled straight.
 */
function routeAround(obstacles: LaneObstacles, ground: LaneGround, head: Point): LaneRoute | undefined {
  const at = (i: number, j: number): Point => [head[0] + i * LANE_GRID_METERS, head[1] + j * LANE_GRID_METERS],
    cells = cellsToRoad(ground, at);
  if (!cells) return undefined;
  // Road end first; corners pulled straight where the cells between are free.
  const kept: Cell[] = [cells[0]];
  for (let n = 1; n < cells.length; n++)
    if (n === cells.length - 1 || !ground.wayClear(at(...kept.at(-1)!), at(...cells[n + 1]))) kept.push(cells[n]);
  const end = at(...kept[0]),
    met = obstacles.search(boxOf([end], 0.1)).find(o => o.road && containsRegion([o.polygon], end))?.road,
    road = met ? obstacles.roads.find(p => p.id === met) : undefined;
  if (!road) return undefined;
  const anchor = nearestRoadAnchor(road, end);
  return { road, anchor, start: evaluateAnchor(road, anchor), via: kept.slice(1, -1).map(c => at(...c)) };
}

/** The cheapest way over the grid from cell (0, 0) to a road, its road end first. */
function cellsToRoad(ground: LaneGround, at: (i: number, j: number) => Point): Cell[] | undefined {
  const r = Math.ceil(LANE_REACH_METERS / LANE_GRID_METERS),
    key = (i: number, j: number) => (i + r) * (2 * r + 1) + (j + r),
    states = new Map<number, ReturnType<LaneGround["stateAt"]>>();
  const cell = (i: number, j: number) => {
    const k = key(i, j);
    let state = states.get(k);
    if (!state) {
      state = ground.stateAt(at(i, j));
      states.set(k, state);
    }
    return state;
  };
  const came = new Map<number, number>(),
    cost = new Map<number, number>([[key(0, 0), 0]]),
    open: [number, number, number][] = [[0, 0, 0]];
  let goal: Cell | undefined;
  while (open.length && !goal) {
    // The cheapest open cell (the grid is small; a linear scan keeps this short).
    let k = 0;
    for (let n = 1; n < open.length; n++) if (open[n][2] < open[k][2]) k = n;
    const [i, j] = open.splice(k, 1)[0],
      base = cost.get(key(i, j))!;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1]
    ]) {
      const ni = i + di,
        nj = j + dj;
      if (Math.abs(ni) > r || Math.abs(nj) > r) continue;
      const state = cell(ni, nj);
      if (state === "blocked") continue;
      const c = base + Math.hypot(di, dj);
      // The way between the cells is sampled only for a move that would improve the cell: most moves reach a cell
      // already reached more cheaply, and the samples are the search's costliest test.
      if (c >= (cost.get(key(ni, nj)) ?? Infinity) || !ground.wayClear(at(i, j), at(ni, nj))) continue;
      cost.set(key(ni, nj), c);
      came.set(key(ni, nj), key(i, j));
      if (state === "road") {
        goal = [ni, nj];
        break;
      }
      open.push([ni, nj, c]);
    }
  }
  if (!goal) return undefined;
  const cells: Cell[] = [];
  for (let c: number | undefined = key(goal[0], goal[1]); c !== undefined; c = came.get(c))
    cells.push([Math.floor(c / (2 * r + 1)) - r, (c % (2 * r + 1)) - r]);
  return cells;
}
