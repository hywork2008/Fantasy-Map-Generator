import type { Quadtree } from "d3";
import { quadtree } from "d3";
import type { Grid } from "@/types/Grid";
import type { PackedGraph, TypedArray } from "@/types/PackedGraph";

/**
 * Returns a cell index on a regular square grid based on x and y coordinates
 * @param {number} x - The x coordinate
 * @param {number} y - The y coordinate
 * @param {Object} grid - The grid object containing spacing, cellsX, and cellsY
 * @returns {number} - The index of the cell in the grid
 */
export const findGridCell = (x: number, y: number, grid: Grid): number => {
  return (
    Math.floor(Math.min(y / grid.spacing, grid.cellsY - 1)) * grid.cellsX +
    Math.floor(Math.min(x / grid.spacing, grid.cellsX - 1))
  );
};

/**
 * return array of cell indexes in radius on a regular square grid
 * @param {number} x - The x coordinate
 * @param {number} y - The y coordinate
 * @param {number} radius - The search radius
 * @param {Object} grid - The grid object containing spacing, cellsX, and cellsY
 * @returns {Array} - An array of cell indexes within the specified radius
 */
export const findGridAll = (x: number, y: number, radius: number, grid: Grid): number[] => {
  const c = grid.cells.c;
  let r = Math.floor(radius / grid.spacing);
  let found = [findGridCell(x, y, grid)];
  if (!r || radius === 1) return found;
  if (r > 0) found = found.concat(c[found[0]]);
  if (r > 1) {
    let frontier = c[found[0]];
    while (r > 1) {
      const cycle = frontier.slice();
      frontier = [];
      cycle.forEach((s: number) => {
        c[s].forEach((e: number) => {
          if (found.indexOf(e) !== -1) return;
          found.push(e);
          frontier.push(e);
        });
      });
      r--;
    }
  }

  return found;
};

const quadtreeCache = new WeakMap<object, ReturnType<typeof quadtree<[number, number, number]>>>();

/**
 * Cell-position quadtree for a packed graph, memoized on the `cells.p` array itself.
 * `cells.p` is always replaced by a fresh array whenever the graph is rebuilt
 * (`reGraph()` in generators/pack-generator.ts, `Resampler.process()`), never appended to in place, so the
 * identity of that array is a safe cache key.
 */
export const getPackQuadtree = (points: [number, number][]) => {
  let qTree = quadtreeCache.get(points);
  if (!qTree) {
    qTree = quadtree(points.map(([px, py], i) => [px, py, i] as [number, number, number]));
    quadtreeCache.set(points, qTree);
  }
  return qTree;
};

/**
 * Searches a quadtree for all points within a given radius
 * Based on https://bl.ocks.org/lwthatcher/b41479725e0ff2277c7ac90df2de2b5e
 * @param {number} x - The x coordinate of the search center
 * @param {number} y - The y coordinate of the search center
 * @param {number} radius - The search radius
 * @param {Object} quadtree - The D3 quadtree to search
 * @returns {Array} - An array of found data points within the radius
 */
export const findAllInQuadtree = <T>(x: number, y: number, radius: number, quadtreeObj: Quadtree<T>) => {
  const qt = quadtreeObj as unknown as {
    _x0: number;
    _y0: number;
    _x1: number;
    _y1: number;
    _root: unknown;
    _x: (d: T) => number;
    _y: (d: T) => number;
  };
  let dx: number, dy: number, d2: number;

  const radiusSearchInit = (
    t: { x: number; y: number; x0: number; y0: number; x3: number; y3: number; radius: number; result: T[] },
    radius: number
  ) => {
    t.result = [];
    t.x0 = t.x - radius;
    t.y0 = t.y - radius;
    t.x3 = t.x + radius;
    t.y3 = t.y + radius;
    t.radius = radius * radius;
  };

  type QNode = {
    data: T;
    next?: QNode;
    length?: number;
    0?: QNode;
    1?: QNode;
    2?: QNode;
    3?: QNode;
  };

  // The bl.ocks original also tagged visited data with `scanned`/`selected` and nodes with
  // `explored`. Nothing reads them, and now that the quadtree is memoized and shared they
  // would accumulate on the cached point tuples, so they are not written.
  const radiusSearchVisit = (t: { radius: number; result: T[]; node: QNode }, d2: number) => {
    if (d2 < t.radius) {
      let current: QNode | undefined = t.node;
      while (current) {
        t.result.push(current.data);
        current = current.next;
      }
    }
  };

  class Quad {
    node: QNode;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    constructor(node: QNode, x0: number, y0: number, x1: number, y1: number) {
      this.node = node;
      this.x0 = x0;
      this.y0 = y0;
      this.x1 = x1;
      this.y1 = y1;
    }
  }

  const t = {
    x,
    y,
    x0: qt._x0,
    y0: qt._y0,
    x3: qt._x1,
    y3: qt._y1,
    quads: [] as Quad[],
    node: qt._root as QNode | undefined,
    q: undefined as Quad | undefined,
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    i: 0,
    result: [] as T[],
    radius: 0
  };
  if (t.node) t.quads.push(new Quad(t.node, t.x0, t.y0, qt._x1, qt._y1));
  radiusSearchInit(t, radius);

  var _i = 0;
  t.q = t.quads.pop();
  while (t.q) {
    _i++;

    t.node = t.q.node;
    t.x1 = t.q.x0;
    t.y1 = t.q.y0;
    t.x2 = t.q.x1;
    t.y2 = t.q.y1;

    // Stop searching if this quadrant can't contain a closer node.
    if (!t.node || t.x1 > t.x3 || t.y1 > t.y3 || t.x2 < t.x0 || t.y2 < t.y0) {
      t.q = t.quads.pop();
      continue;
    }

    // Bisect the current quadrant.
    if (t.node.length) {
      const xm: number = (t.x1 + t.x2) / 2,
        ym: number = (t.y1 + t.y2) / 2;

      t.quads.push(
        new Quad(t.node[3] as QNode, xm, ym, t.x2, t.y2),
        new Quad(t.node[2] as QNode, t.x1, ym, xm, t.y2),
        new Quad(t.node[1] as QNode, xm, t.y1, t.x2, ym),
        new Quad(t.node[0] as QNode, t.x1, t.y1, xm, ym)
      );

      // Visit the closest quadrant first.
      t.i = (+(y >= ym) << 1) | +(x >= xm);
      if (t.i) {
        t.q = t.quads[t.quads.length - 1];
        t.quads[t.quads.length - 1] = t.quads[t.quads.length - 1 - t.i];
        t.quads[t.quads.length - 1 - t.i] = t.q as Quad;
      }
    }

    // Visit this point. (Visiting coincident points isn't necessary!)
    else {
      dx = x - qt._x(t.node.data);
      dy = y - qt._y(t.node.data);
      d2 = dx * dx + dy * dy;
      radiusSearchVisit(t as { radius: number; result: T[]; node: QNode }, d2);
    }
    t.q = t.quads.pop();
  }
  return t.result;
};

/**
 * Returns an array of packed cell indexes within a specified radius from given x and y coordinates
 * @param {number} x - The x coordinate
 * @param {number} y - The y coordinate
 * @param {number} radius - The search radius
 * @param {Object} packedGraph - The packed graph containing cells with quadtree
 * @returns {number[]} - An array of cell indexes within the radius
 */
export const findAllCellsInRadius = (x: number, y: number, radius: number, packedGraph: PackedGraph): number[] => {
  // Reuses the memoized quadtree. This used to rebuild one over every cell on each call,
  // which the editor brushes do on every mousemove and Resampler.restoreZones() does once
  // per zone cell.
  const found = findAllInQuadtree(x, y, radius, getPackQuadtree(packedGraph.cells.p));
  return found.map(r => r[2]);
};

/**
 * Returns the polygon points for a packed cell given its index
 * @param {number} i - The index of the packed cell
 * @returns {Array} - An array of polygon points for the specified cell
 */
export const getPackPolygon = (cellIndex: number, packedGraph: PackedGraph): [number, number][] => {
  return packedGraph.cells.v[cellIndex].map((v: number) => packedGraph.vertices.p[v] as [number, number]);
};

/**
 * Returns the polygon points for a grid cell given its index
 * @param {number} i - The index of the grid cell
 * @returns {Array} - An array of polygon points for the specified grid cell
 */
export const getGridPolygon = (i: number, grid: Grid): [number, number][] => {
  return grid.cells.v[i].map((v: number) => grid.vertices.p[v] as [number, number]);
};

/**
 * mbostock's poissonDiscSampler implementation
 * Generates points using Poisson-disc sampling within a specified rectangle
 * @param {number} x0 - The minimum x coordinate of the rectangle
 * @param {number} y0 - The minimum y coordinate of the rectangle
 * @param {number} x1 - The maximum x coordinate of the rectangle
 * @param {number} y1 - The maximum y coordinate of the rectangle
 * @param {number} r - The minimum distance between points
 * @param {number} k - The number of attempts before rejection (default is 3)
 * @yields {Array} - An array containing the x and y coordinates of a generated point
 */
export function* poissonDiscSampler(x0: number, y0: number, x1: number, y1: number, r: number, k = 3) {
  if (!(x1 >= x0) || !(y1 >= y0) || !(r > 0)) throw new Error();

  const width = x1 - x0;
  const height = y1 - y0;
  const r2 = r * r;
  const r2_3 = 3 * r2;
  const cellSize = r * Math.SQRT1_2;
  const gridWidth = Math.ceil(width / cellSize);
  const gridHeight = Math.ceil(height / cellSize);
  const grid = new Array(gridWidth * gridHeight);
  const queue: [number, number][] = [];

  function far(x: number, y: number) {
    const i = (x / cellSize) | 0;
    const j = (y / cellSize) | 0;
    const i0 = Math.max(i - 2, 0);
    const j0 = Math.max(j - 2, 0);
    const i1 = Math.min(i + 3, gridWidth);
    const j1 = Math.min(j + 3, gridHeight);
    for (let j = j0; j < j1; ++j) {
      const o = j * gridWidth;
      for (let i = i0; i < i1; ++i) {
        const s = grid[o + i];
        if (s) {
          const dx = s[0] - x;
          const dy = s[1] - y;
          if (dx * dx + dy * dy < r2) return false;
        }
      }
    }
    return true;
  }

  function sample(x: number, y: number): [number, number] {
    const point: [number, number] = [x, y];
    grid[gridWidth * ((y / cellSize) | 0) + ((x / cellSize) | 0)] = point;
    queue.push(point);
    return [x + x0, y + y0];
  }

  yield sample(width / 2, height / 2);

  pick: while (queue.length) {
    const i = (Math.random() * queue.length) | 0;
    const parent = queue[i];

    for (let j = 0; j < k; ++j) {
      const a = 2 * Math.PI * Math.random();
      const r = Math.sqrt(Math.random() * r2_3 + r2);
      const x = parent[0] + r * Math.cos(a);
      const y = parent[1] + r * Math.sin(a);
      if (0 <= x && x < width && 0 <= y && y < height && far(x, y)) {
        yield sample(x, y);
        continue pick;
      }
    }

    const r = queue.pop();
    if (r !== undefined && i < queue.length) queue[i] = r;
  }
}

/**
 * Checks if a packed cell is land based on its height
 * @param {number} i - The index of the packed cell
 * @returns {boolean} - True if the cell is land, false otherwise
 */
export const isLand = (i: number, packedGraph: PackedGraph) => {
  return packedGraph.cells.h[i] >= 20;
};

/**
 * Checks if a packed cell is water based on its height
 * @param {number} i - The index of the packed cell
 * @returns {boolean} - True if the cell is water, false otherwise
 */
export const isWater = (i: number, graph: PackedGraph | Grid) => {
  return (graph.cells.h as TypedArray)[i] < 20;
};

// draw raster heightmap preview (not used in main generation)
declare global {
  interface Window {
    shouldRegenerateGrid: (grid: Grid | null | undefined, expectedSeed: string | undefined) => boolean;
    generateGrid: () => Grid;
    findGridCell: (x: number, y: number) => number;
    findGridAll: (x: number, y: number, radius: number) => number[];
    calculateVoronoi: typeof import("@/generators/grid-generator").calculateVoronoi;
    findAll: (x: number, y: number, radius: number) => number[];
    getPackPolygon: (cellIndex: number) => [number, number][];
    getGridPolygon: (cellIndex: number) => [number, number][];
    poissonDiscSampler: typeof poissonDiscSampler;
    isLand: (i: number) => boolean;
    isWater: (i: number) => boolean;
    findAllInQuadtree: typeof findAllInQuadtree;
  }
}
