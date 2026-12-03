/** Point-on-drawn-land test shared by the harbour diagnostics and sea-lane generation (H4). */
import { quadtree } from "d3";
import type { WorldContext } from "../context/worldContext";
import { drawnFeatureShape, type FractalizedShape, sampleCoastlineShape } from "../utils/coastlineFractal";

type Point = [number, number];
type World = Readonly<WorldContext>;
type Shapes = Map<number, FractalizedShape | null>;

function insideRing(p: readonly number[], ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/**
 * Point-on-drawn-land test. Cells whose whole neighbourhood is land (or water) answer from the
 * heightmap; near a coast the drawn outline decides, sampled once per tile at metre tolerance.
 */
export class DrawnLand {
  private readonly tree;
  private readonly tile: number;
  private readonly rings = new Map<string, Point[] | null>();
  private readonly tolerance: number;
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
    this.tolerance = 5 / metersPerMapUnit;
  }
  /** Pack cells are the Voronoi cells of `cells.p`: the nearest site holds the point. */
  cellOf(x: number, y: number): number | undefined {
    return this.tree.find(x, y);
  }
  private ring(featureId: number, x: number, y: number): Point[] | null {
    const tx = Math.floor(x / this.tile),
      ty = Math.floor(y / this.tile);
    const key = `${featureId}:${tx}:${ty}`;
    if (this.rings.has(key)) return this.rings.get(key)!;
    const feature = this.world.pack.features[featureId];
    let ring: Point[] | null = null;
    if (feature?.vertices?.length) {
      if (!this.shapes.has(featureId)) this.shapes.set(featureId, drawnFeatureShape(this.world, feature));
      const shape = this.shapes.get(featureId);
      if (shape) {
        const pad = this.tile / 2;
        ring = sampleCoastlineShape(shape, this.tolerance, {
          minX: tx * this.tile - pad,
          maxX: (tx + 1) * this.tile + pad,
          minY: ty * this.tile - pad,
          maxY: (ty + 1) * this.tile + pad
        }) as Point[];
        if (ring.length < 3) ring = null;
      }
    }
    this.rings.set(key, ring);
    return ring;
  }
  onLand(x: number, y: number): boolean {
    const { cells, features } = this.world.pack;
    const cell = this.cellOf(x, y);
    if (cell === undefined) return false;
    const around = [cell, ...(cells.c[cell] ?? [])];
    const land = around.filter(c => cells.h[c] >= 20);
    if (land.length === around.length) {
      // Inland, unless a lake shore is near.
      const lakes = new Set(around.filter(c => features[cells.f[c]]?.type === "lake").map(c => cells.f[c]));
      return ![...lakes].some(id => {
        const ring = this.ring(id, x, y);
        return ring ? insideRing([x, y], ring) : false;
      });
    }
    if (!land.length) return false;
    const landFeatures = new Set(land.map(c => cells.f[c]));
    const onFeature = [...landFeatures].some(id => {
      const ring = this.ring(id, x, y);
      return ring ? insideRing([x, y], ring) : cells.h[cell] >= 20;
    });
    if (!onFeature) return false;
    const lakes = new Set(
      around.filter(c => cells.h[c] < 20 && features[cells.f[c]]?.type === "lake").map(c => cells.f[c])
    );
    return ![...lakes].some(id => {
      const ring = this.ring(id, x, y);
      return ring ? insideRing([x, y], ring) : false;
    });
  }
}
