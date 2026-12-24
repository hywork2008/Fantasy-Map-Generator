/** Point-on-drawn-land test shared by the harbour diagnostics and sea-lane generation (H4). */
import { quadtree } from "d3";
import type { WorldContext } from "@/context/worldContext";
import { drawnFeatureShape, type FractalizedShape, sampleCoastlineShape } from "@/utils/coastlineFractal";

type Point = [number, number];
type World = Readonly<WorldContext>;
type Shapes = Map<number, FractalizedShape | null>;

/** Tiles per axis a tile key tells apart (a map has a few hundred at most). */
const TILE_KEY_SPAN = 1 << 20;

/**
 * Even-odd point-in-ring test over horizontal bands: a ray from the point crosses only the edges
 * of its band. Rings sampled at metre tolerance hold tens of thousands of points, and the lane
 * mesh asks for millions of points.
 */
class RingIndex {
  private readonly minX: number;
  private readonly maxX: number;
  private readonly minY: number;
  private readonly maxY: number;
  private readonly bandHeight: number;
  private readonly bandCount: number;
  /** Edge start indices (into `ring`), band after band; band k holds entries `starts[k]` to `starts[k + 1]`. */
  private readonly edges: Int32Array;
  private readonly starts: Int32Array;
  constructor(private readonly ring: readonly (readonly number[])[]) {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    [this.minX, this.maxX, this.minY, this.maxY] = [minX, maxX, minY, maxY];
    // Thin bands: each holds about the edges crossing one horizontal line of the coast.
    const count = Math.max(1, Math.min(65536, Math.ceil(ring.length / 2)));
    this.bandCount = count;
    this.bandHeight = (maxY - minY) / count || 1;
    // Count each band's edges, then lay the bands out one after another.
    const n = ring.length;
    const low = new Int32Array(n),
      high = new Int32Array(n);
    this.starts = new Int32Array(count + 1);
    for (let i = 0; i < n; i++) {
      const ya = ring[i][1],
        yb = ring[i + 1 === n ? 0 : i + 1][1];
      low[i] = this.band(Math.min(ya, yb));
      high[i] = this.band(Math.max(ya, yb));
      for (let k = low[i]; k <= high[i]; k++) this.starts[k + 1]++;
    }
    for (let k = 0; k < count; k++) this.starts[k + 1] += this.starts[k];
    const next = this.starts.slice(0, count);
    this.edges = new Int32Array(this.starts[count]);
    for (let i = 0; i < n; i++) for (let k = low[i]; k <= high[i]; k++) this.edges[next[k]++] = i;
  }
  private band(y: number): number {
    return Math.max(0, Math.min(this.bandCount - 1, Math.floor((y - this.minY) / this.bandHeight)));
  }
  /** True when the segment a–b crosses an edge of the ring. */
  crosses(a: readonly number[], b: readonly number[]): boolean {
    if (Math.max(a[0], b[0]) < this.minX || Math.min(a[0], b[0]) > this.maxX) return false;
    if (Math.max(a[1], b[1]) < this.minY || Math.min(a[1], b[1]) > this.maxY) return false;
    const { ring, edges } = this;
    const from = this.starts[this.band(Math.min(a[1], b[1]))],
      to = this.starts[this.band(Math.max(a[1], b[1])) + 1];
    for (let j = from; j < to; j++) {
      const i = edges[j];
      if (segmentsIntersect(a, b, ring[i], ring[i + 1 === ring.length ? 0 : i + 1])) return true;
    }
    return false;
  }
  contains(x: number, y: number): boolean {
    if (x < this.minX || x > this.maxX || y < this.minY || y > this.maxY) return false;
    const { ring, edges } = this;
    const band = this.band(y);
    const to = this.starts[band + 1];
    let inside = false;
    for (let k = this.starts[band]; k < to; k++) {
      const i = edges[k];
      const a = ring[i],
        b = ring[i + 1 === ring.length ? 0 : i + 1];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
}

function orient(a: readonly number[], b: readonly number[], c: readonly number[]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsIntersect(
  p: readonly number[],
  q: readonly number[],
  a: readonly number[],
  b: readonly number[]
): boolean {
  const d1 = orient(a, b, p),
    d2 = orient(a, b, q),
    d3 = orient(p, q, a),
    d4 = orient(p, q, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/**
 * Point-on-drawn-land test. Cells whose whole neighbourhood is land (or water) answer from the
 * heightmap; near a coast the drawn outline decides, sampled once per tile at metre tolerance.
 */
export class DrawnLand {
  private readonly tree;
  private readonly tile: number;
  /** Feature id → tile key → that tile's piece of the feature's outline. */
  private readonly rings = new Map<number, Map<number, RingIndex | null>>();
  private readonly tolerance: number;
  /** Nearest cell site of each raster square's centre (a start for the walk in `cellOf`). */
  private readonly raster: Int32Array;
  private readonly rasterStep: number;
  private readonly rasterWidth: number;
  private readonly rasterHeight: number;
  private readonly farSquared: number;
  constructor(
    private readonly world: World,
    metersPerMapUnit: number,
    private readonly shapes: Shapes
  ) {
    const { cells } = world.pack;
    this.tree = quadtree<number>()
      .x(i => cells.p[i][0])
      .y(i => cells.p[i][1])
      .addAll(Array.from(cells.i ?? [], (_, i) => i));
    const spacing = Math.sqrt((world.graphWidth * world.graphHeight) / Math.max(1, cells.i.length));
    this.tile = spacing * 2;
    this.rasterStep = spacing / 2 || 1;
    this.farSquared = 4 * spacing * spacing;
    this.rasterWidth = Math.max(1, Math.ceil(world.graphWidth / this.rasterStep));
    this.rasterHeight = Math.max(1, Math.ceil(world.graphHeight / this.rasterStep));
    this.raster = new Int32Array(this.rasterWidth * this.rasterHeight).fill(-1);
    if (cells.i.length)
      for (let gy = 0; gy < this.rasterHeight; gy++)
        for (let gx = 0; gx < this.rasterWidth; gx++)
          this.raster[gy * this.rasterWidth + gx] =
            this.tree.find((gx + 0.5) * this.rasterStep, (gy + 0.5) * this.rasterStep) ?? -1;
    this.tolerance = 5 / metersPerMapUnit;
  }
  /**
   * Pack cells are the Voronoi cells of `cells.p`: the nearest site holds the point. A coarse raster
   * gives a nearby site; a greedy walk over the cell neighbours (the Delaunay graph) ends at the
   * nearest one.
   */
  cellOf(x: number, y: number): number | undefined {
    const { p, c } = this.world.pack.cells;
    const gx = Math.floor(x / this.rasterStep),
      gy = Math.floor(y / this.rasterStep);
    if (gx < 0 || gy < 0 || gx >= this.rasterWidth || gy >= this.rasterHeight) return this.tree.find(x, y);
    let cell = this.raster[gy * this.rasterWidth + gx];
    if (cell < 0) return this.tree.find(x, y);
    const start = p[cell];
    let best = (start[0] - x) * (start[0] - x) + (start[1] - y) * (start[1] - y);
    // Greedy walk to the nearest site over the cell neighbours.
    for (let moved = true; moved; ) {
      moved = false;
      const around = c[cell];
      for (let k = 0; k < around.length; k++) {
        const q = p[around[k]];
        const d = (q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y);
        if (d < best) {
          best = d;
          cell = around[k];
          moved = true;
        }
      }
    }
    // The cell graph is not a complete Delaunay graph at the map border, nor across open ocean
    // the pack leaves out: search there.
    return best > this.farSquared || this.world.pack.cells.b[cell] ? this.tree.find(x, y) : cell;
  }
  private ring(featureId: number, x: number, y: number): RingIndex | null {
    const tx = Math.floor(x / this.tile),
      ty = Math.floor(y / this.tile);
    let tiles = this.rings.get(featureId);
    if (!tiles) {
      tiles = new Map();
      this.rings.set(featureId, tiles);
    }
    const key = tx * TILE_KEY_SPAN + ty;
    const known = tiles.get(key);
    if (known !== undefined) return known;
    const feature = this.world.pack.features[featureId];
    let ring: RingIndex | null = null;
    if (feature?.vertices?.length) {
      if (!this.shapes.has(featureId)) this.shapes.set(featureId, drawnFeatureShape(this.world, feature));
      const shape = this.shapes.get(featureId);
      if (shape) {
        const pad = this.tile / 2;
        const points = sampleCoastlineShape(shape, this.tolerance, {
          minX: tx * this.tile - pad,
          maxX: (tx + 1) * this.tile + pad,
          minY: ty * this.tile - pad,
          maxY: (ty + 1) * this.tile + pad
        }) as Point[];
        if (points.length >= 3) ring = new RingIndex(points);
      }
    }
    tiles.set(key, ring);
    return ring;
  }
  /**
   * True when a short segment (well under a cell spacing) lies on the drawn land: both ends on it
   * and no drawn coast or lake shore of the cells around its middle crossing it.
   */
  segmentOnLand(a: readonly number[], b: readonly number[]): boolean {
    if (!this.onLand(a[0], a[1]) || !this.onLand(b[0], b[1])) return false;
    const { cells, features } = this.world.pack;
    const mx = (a[0] + b[0]) / 2,
      my = (a[1] + b[1]) / 2;
    const cell = this.cellOf(mx, my);
    if (cell === undefined) return false;
    const around = [cell, ...(cells.c[cell] ?? [])];
    const shores = new Set<number>();
    for (const c of around) if (cells.h[c] >= 20 || features[cells.f[c]]?.type === "lake") shores.add(cells.f[c]);
    if (around.every(c => cells.h[c] >= 20) && shores.size === 1) return true;
    for (const id of shores) {
      const ring = this.ring(id, mx, my);
      if (ring?.crosses(a, b)) return false;
    }
    return true;
  }
  onLand(x: number, y: number): boolean {
    const { cells, features } = this.world.pack;
    const cell = this.cellOf(x, y);
    if (cell === undefined) return false;
    const around = cells.c[cell] ?? [];
    const { h, f } = cells;
    let landCells = 0;
    for (let k = -1; k < around.length; k++) if (h[k < 0 ? cell : around[k]] >= 20) landCells++;
    if (!landCells) return false;
    const inland = landCells === around.length + 1;
    // Asked for every grid point near a coast: plain loops, a feature met twice in a row is asked once.
    if (!inland) {
      let onFeature = false;
      for (let k = -1, last = -1; k < around.length && !onFeature; k++) {
        const c = k < 0 ? cell : around[k];
        if (h[c] < 20 || f[c] === last) continue;
        last = f[c];
        const ring = this.ring(last, x, y);
        onFeature = ring ? ring.contains(x, y) : h[cell] >= 20;
      }
      if (!onFeature) return false;
    }
    // Off the lakes: any near an inland point, the water ones near a coast.
    for (let k = -1, last = -1; k < around.length; k++) {
      const c = k < 0 ? cell : around[k];
      if ((!inland && h[c] >= 20) || f[c] === last || features[f[c]]?.type !== "lake") continue;
      last = f[c];
      if (this.ring(last, x, y)?.contains(x, y)) return false;
    }
    return true;
  }
}
