/**
 * Water lanes on the drawn water, stages H4 and H4b (docs/plan/fmg-harbour-model.md §6, §17, §18).
 *
 * On maps generated with `options.harbourModel`, the cell graph still decides which water cells a
 * sea lane passes (costs, era limits, States), but not where in those cells it runs:
 *
 * - two water cells are neighbours for a lane only through a portal: a point of their shared edge
 *   at least WATER_LANE_CLEARANCE_METERS from the drawn land (so the water there is at least
 *   2 × clearance wide). An edge the drawn coast covers, or narrows below that, is closed;
 * - a lane runs from its port's quay (on the drawn shore) out to clear water, through the portals
 *   of its cell path and on to the other quay. Where the straight line between two of those points
 *   would come closer to the land than the clearance, the lane is found on a grid of points one
 *   clearance apart inside the cells around them (the cell is subdivided, as City Editor's mesh-first
 *   generation does), then pulled straight and its corners rounded inside the clear water;
 * - the lane is drawn as stored (`route.geometry = "waterMesh"`), with no further curve.
 *
 * River lanes follow the river's own centreline curve (Catmull-Rom α 0.1, as the drawn and the
 * physical river) between the river quays.
 */
import type { WorldContext } from "@/context/worldContext";
import type { Burg } from "@/types/models";
import type { FractalizedShape } from "@/utils/coastlineFractal";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import { objectId } from "@/utils/objectId";
import { DrawnLand } from "./drawnLand";
import { deriveHarbours } from "./harbourModel";
import { evaluateRiverCubic, type RiverCubic } from "./riverCurveGeometry";

type Point = [number, number];
type World = Readonly<WorldContext>;
type LanePoint = [number, number, number];

/** Longest straight leg from a river quay to the river curve its lane follows (quays stand on the bank). */
export const RIVER_QUAY_LEG_MAX_METERS = 1000;
/** Least distance from a sea lane to the drawn land (docs §18.6, decided 2026-12-04). */
export const WATER_LANE_CLEARANCE_METERS = 150;
/** Narrowest water a sea lane passes: twice the clearance (a portal is a point that clear). */
export const WATER_LANE_MIN_WIDTH_METERS = 2 * WATER_LANE_CLEARANCE_METERS;
/** The quay stands on the drawn shore: the first metres of its leg may graze the coastline. */
const QUAY_SLACK_METERS = 30;
/** How far from its quay a lane may look for clear water, in clearances. */
const QUAY_EXIT_RINGS = 8;
/** Grid nodes one local search may expand before it gives up. */
const MAX_SEARCH_NODES = 250_000;
/** Points per rounded corner. */
const CORNER_SAMPLES = 6;

/** Why a sea port opens no lanes (counted in `HarbourLanes.rejected`). */
export type SeaLaneRejection = "no-sea-quay" | "no-haven" | "no-clear-water";

export interface HarbourLaneRecord {
  /** Sea ports opening no lanes, by reason. */
  rejectedPorts: Partial<Record<SeaLaneRejection, number>>;
  /** Lanes the cell path found but no clear water line could follow (not generated). */
  droppedLanes: number;
  /** River lanes not generated: a quay off the river curve the lane would follow. */
  droppedRiverLanes: number;
  /** Reaches routed on the subdivided grid because their straight line was not clear. */
  gridReaches: number;
}

export interface HarbourLanes {
  /** Sea quay of every port that may open sea lanes, by burg id. */
  quays: Map<number, Point>;
  /** The same quays by the port's cell: a lane's cell path names cells, and `cells.burg` holds one
   * town per cell even where two towns claim it. */
  cellQuays: Map<number, Point>;
  rejected: Partial<Record<SeaLaneRejection, number>>;
  land: DrawnLand;
  mesh: WaterLaneMesh;
  metersPerMapUnit: number;
  world: World;
  record: HarbourLaneRecord;
}

function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let k = from; k <= to; k++) out.push(k);
  return out;
}

class MinHeap {
  private keys: number[] = [];
  private prio: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, priority: number) {
    let i = this.keys.length;
    this.keys.push(key);
    this.prio.push(priority);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.prio[p] <= this.prio[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number | undefined {
    if (!this.keys.length) return undefined;
    const top = this.keys[0];
    const lastKey = this.keys.pop()!,
      lastPrio = this.prio.pop()!;
    if (this.keys.length) {
      this.keys[0] = lastKey;
      this.prio[0] = lastPrio;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < this.keys.length && this.prio[l] < this.prio[m]) m = l;
        if (r < this.keys.length && this.prio[r] < this.prio[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.prio[a], this.prio[b]] = [this.prio[b], this.prio[a]];
  }
}

const TILE_SHIFT = 6;
const TILE = 1 << TILE_SHIFT;
const TILE_MASK = TILE - 1;
const TILE_OFFSET = 1 << 13;
const TILE_SPAN = 1 << 14;
const NODE_LAND_KNOWN = 1,
  NODE_LAND = 2,
  NODE_CLEAR_KNOWN = 4,
  NODE_CLEAR = 8;
/** Cell steps from the nearest land cell beyond which DrawnLand cannot place the coast. */
const DEEP_WATER_DEPTH = 3;

/** Breadth-first cell steps from land, capped at DEEP_WATER_DEPTH (land cells 0). */
function waterDepths(world: World): Uint8Array {
  const { h, c } = world.pack.cells;
  const depth = new Uint8Array(h.length).fill(DEEP_WATER_DEPTH);
  let frontier: number[] = [];
  for (let i = 0; i < h.length; i++)
    if (h[i] >= 20) {
      depth[i] = 0;
      frontier.push(i);
    }
  for (let d = 1; d < DEEP_WATER_DEPTH && frontier.length; d++) {
    const next: number[] = [];
    for (const cell of frontier)
      for (const n of c[cell] ?? [])
        if (depth[n] > d) {
          depth[n] = d;
          next.push(n);
        }
    frontier = next;
  }
  return depth;
}

/**
 * Clear water on a square grid one clearance apart: a node is clear when it and its eight
 * neighbours are off the drawn land; any point is clear when the four nodes around it are.
 */
export class WaterLaneMesh {
  readonly step: number;
  /** Grid node states by tile of TILE × TILE nodes (bits: NODE_*); small integer tile keys. */
  private readonly tiles = new Map<number, Uint8Array>();
  /** Water cells by how many cell steps away the nearest land cell is (land cells 0). */
  private readonly depth: Uint8Array;
  /** Coarse sampling interval of `lineClear`: a quarter of the mean cell spacing. */
  private readonly deepStride: number;
  private readonly portals = new Map<string, Point | null>();
  private readonly exits = new Map<string, Point[]>();
  private readonly junctionPoints = new Map<number, Point | null>();

  constructor(
    private readonly world: World,
    readonly land: DrawnLand,
    readonly metersPerMapUnit: number
  ) {
    this.step = WATER_LANE_CLEARANCE_METERS / metersPerMapUnit;
    this.depth = waterDepths(world);
    const spacing = Math.sqrt((world.graphWidth * world.graphHeight) / Math.max(1, world.pack.cells.i.length));
    this.deepStride = Math.max(this.step, spacing / 4);
  }

  /** A point in a water cell whose cell neighbourhood (two cells out) is all water: DrawnLand
   * answers water for every point within a clearance of it, without drawing the coast. */
  private deep(x: number, y: number): boolean {
    const cell = this.land.cellOf(x, y);
    return cell !== undefined && this.depth[cell] >= DEEP_WATER_DEPTH;
  }

  /** A grid node's key in a search. */
  private key(ix: number, iy: number): number {
    return (ix + 4_000_000) * 8_000_000 + (iy + 4_000_000);
  }

  private tile(ix: number, iy: number): Uint8Array {
    const key = ((ix >> TILE_SHIFT) + TILE_OFFSET) * TILE_SPAN + ((iy >> TILE_SHIFT) + TILE_OFFSET);
    let tile = this.tiles.get(key);
    if (!tile) {
      tile = new Uint8Array(TILE * TILE);
      this.tiles.set(key, tile);
    }
    return tile;
  }

  private nodeOnLand(ix: number, iy: number): boolean {
    const tile = this.tile(ix, iy);
    const i = ((ix & TILE_MASK) << TILE_SHIFT) | (iy & TILE_MASK);
    const state = tile[i];
    if (state & NODE_LAND_KNOWN) return (state & NODE_LAND) !== 0;
    const land = this.land.onLand(ix * this.step, iy * this.step);
    tile[i] = state | NODE_LAND_KNOWN | (land ? NODE_LAND : 0);
    return land;
  }

  nodeClear(ix: number, iy: number): boolean {
    const tile = this.tile(ix, iy);
    const i = ((ix & TILE_MASK) << TILE_SHIFT) | (iy & TILE_MASK);
    const state = tile[i];
    if (state & NODE_CLEAR_KNOWN) return (state & NODE_CLEAR) !== 0;
    let clear = this.deep(ix * this.step, iy * this.step);
    if (!clear) {
      clear = true;
      for (let dx = -1; dx <= 1 && clear; dx++)
        for (let dy = -1; dy <= 1 && clear; dy++) if (this.nodeOnLand(ix + dx, iy + dy)) clear = false;
    }
    tile[i] = tile[i] | NODE_CLEAR_KNOWN | (clear ? NODE_CLEAR : 0);
    return clear;
  }

  clear(x: number, y: number): boolean {
    const fx = Math.floor(x / this.step),
      fy = Math.floor(y / this.step);
    return (
      this.nodeClear(fx, fy) &&
      this.nodeClear(fx + 1, fy) &&
      this.nodeClear(fx, fy + 1) &&
      this.nodeClear(fx + 1, fy + 1)
    );
  }

  lineClear(a: readonly number[], b: readonly number[]): boolean {
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    // One fine sample per grid square: each checks the four nodes around it, each clear of land
    // for a whole step around. Stretches between two coarse samples in deep cells are open sea
    // (DrawnLand answers water everywhere near them) and are not sampled finely.
    const coarse = Math.max(1, Math.ceil(length / this.deepStride));
    const fine = Math.max(1, Math.ceil(length / this.step));
    let deepBefore = this.deep(a[0], a[1]);
    for (let i = 0; i < coarse; i++) {
      const t1 = (i + 1) / coarse;
      const deepAfter = this.deep(a[0] + dx * t1, a[1] + dy * t1);
      if (!deepBefore || !deepAfter) {
        const from = Math.floor((i / coarse) * fine),
          to = Math.ceil(t1 * fine);
        for (let k = from; k <= to; k++) if (!this.clear(a[0] + (dx * k) / fine, a[1] + (dy * k) / fine)) return false;
      }
      deepBefore = deepAfter;
    }
    return true;
  }

  /** The segment from a quay stays off drawn land (no clearance), ignoring the first metres. */
  overWater(quay: readonly number[], to: readonly number[]): boolean {
    const slack = QUAY_SLACK_METERS / this.metersPerMapUnit;
    const length = Math.hypot(to[0] - quay[0], to[1] - quay[1]);
    const n = Math.max(1, Math.ceil(length / (this.step / 4)));
    for (let k = 0; k <= n; k++) {
      if ((length * k) / n <= slack) continue;
      if (this.land.onLand(quay[0] + ((to[0] - quay[0]) * k) / n, quay[1] + ((to[1] - quay[1]) * k) / n)) return false;
    }
    return true;
  }

  /** True when a cell and all its neighbours are water: the drawn coast cannot reach its edges. */
  private openWater(cell: number): boolean {
    const { h, c } = this.world.pack.cells;
    return h[cell] < 20 && (c[cell] ?? []).every(n => h[n] < 20);
  }

  /** Where a lane crosses from water cell a to b, or null when their shared edge is closed. */
  portal(a: number, b: number): Point | null {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (this.portals.has(key)) return this.portals.get(key)!;
    const { cells, vertices } = this.world.pack;
    let result: Point | null = null;
    const shared = (cells.v[a] ?? []).filter(v => vertices.c[v]?.includes(b));
    if (shared.length === 2) {
      const [p, q] = shared.map(v => vertices.p[v]);
      const middle: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      // A clear middle is a portal; only edges the coast narrows need the longest clear run.
      if ((this.openWater(a) && this.openWater(b)) || this.clear(middle[0], middle[1])) result = middle;
      else {
        // The longest clear run along the edge; its middle is the portal.
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const n = Math.max(2, Math.ceil(length / this.step));
        let best: [number, number] | null = null,
          start = -1;
        for (let k = 0; k <= n + 1; k++) {
          const ok = k <= n && this.clear(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n);
          if (ok && start < 0) start = k;
          if (!ok && start >= 0) {
            if (!best || k - 1 - start > best[1] - best[0]) best = [start, k - 1];
            start = -1;
          }
        }
        if (best) {
          const t = (best[0] + best[1]) / 2 / n;
          result = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        }
      }
    }
    this.portals.set(key, result);
    return result;
  }

  /**
   * The clear points a quay reaches over drawn water on the nearest ring that has any (empty when
   * none within QUAY_EXIT_RINGS clearances).
   */
  quayExits(quay: readonly number[]): readonly Point[] {
    const key = `${quay[0]},${quay[1]}`;
    const cached = this.exits.get(key);
    if (cached) return cached;
    const result: Point[] = [];
    for (let ring = 1; ring <= QUAY_EXIT_RINGS && !result.length; ring++) {
      const directions = 16 * ring;
      for (let k = 0; k < directions; k++) {
        const angle = (2 * Math.PI * k) / directions;
        const p: Point = [quay[0] + Math.cos(angle) * ring * this.step, quay[1] + Math.sin(angle) * ring * this.step];
        if (this.clear(p[0], p[1]) && this.overWater(quay, p)) result.push(p);
      }
    }
    this.exits.set(key, result);
    return result;
  }

  /** Where a lane leaves a quay for clear water: the reachable clear point nearest `toward`. */
  quayExit(quay: readonly number[], toward?: readonly number[]): Point | null {
    let best: Point | null = null,
      bestDistance = Infinity;
    for (const p of this.quayExits(quay)) {
      const d = toward ? Math.hypot(p[0] - toward[0], p[1] - toward[1]) : 0;
      if (d < bestDistance) [best, bestDistance] = [p, d];
    }
    return best;
  }

  /** The clear point nearest a water cell's centre, inside the cell: where lanes meet there. */
  junctionPoint(cell: number): Point | null {
    if (this.junctionPoints.has(cell)) return this.junctionPoints.get(cell)!;
    const [cx, cy] = this.world.pack.cells.p[cell];
    let result: Point | null = this.clear(cx, cy) ? [cx, cy] : null;
    const ix = Math.round(cx / this.step),
      iy = Math.round(cy / this.step);
    for (let r = 1; r <= 200 && !result; r++) {
      let best: Point | null = null,
        bestDistance = Infinity;
      for (let dx = -r; dx <= r; dx++)
        for (const dy of Math.abs(dx) === r ? range(-r, r) : [-r, r]) {
          const p: Point = [(ix + dx) * this.step, (iy + dy) * this.step];
          if (!this.nodeClear(ix + dx, iy + dy) || this.land.cellOf(p[0], p[1]) !== cell) continue;
          const d = Math.hypot(p[0] - cx, p[1] - cy);
          if (d < bestDistance) [best, bestDistance] = [p, d];
        }
      result = best;
    }
    this.junctionPoints.set(cell, result);
    return result;
  }

  /**
   * A clear path from a to b over grid nodes whose cell is in `region` (8-neighbour A*), with a and
   * b at its ends. Null when the region holds none.
   */
  gridPath(a: Point, b: Point, region: ReadonlySet<number>): Point[] | null {
    const s = this.step;
    const inRegion = (ix: number, iy: number) => region.has(this.land.cellOf(ix * s, iy * s) ?? -1);
    const nearest = (p: Point): [number, number] | null => {
      const ix = Math.round(p[0] / s),
        iy = Math.round(p[1] / s);
      let best: [number, number] | null = null,
        bestDistance = Infinity;
      for (let dx = -2; dx <= 2; dx++)
        for (let dy = -2; dy <= 2; dy++) {
          const node: [number, number] = [ix + dx, iy + dy];
          if (!this.nodeClear(node[0], node[1]) || !inRegion(node[0], node[1])) continue;
          const d = Math.hypot(node[0] * s - p[0], node[1] * s - p[1]);
          if (d < bestDistance) [best, bestDistance] = [node, d];
        }
      return best;
    };
    const from = nearest(a),
      to = nearest(b);
    if (!from || !to) return null;
    const start = this.key(from[0], from[1]),
      goal = this.key(to[0], to[1]);
    const g = new Map<number, number>([[start, 0]]);
    const parent = new Map<number, number>();
    const coords = new Map<number, [number, number]>([[start, from]]);
    const heap = new MinHeap();
    heap.push(start, Math.hypot(to[0] - from[0], to[1] - from[1]));
    const closed = new Set<number>();
    while (heap.size) {
      const current = heap.pop()!;
      if (current === goal) break;
      if (closed.has(current)) continue;
      closed.add(current);
      if (closed.size > MAX_SEARCH_NODES) return null;
      const [cx, cy] = coords.get(current)!;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          if (!dx && !dy) continue;
          const nx = cx + dx,
            ny = cy + dy;
          const k = this.key(nx, ny);
          if (closed.has(k) || !this.nodeClear(nx, ny) || !inRegion(nx, ny)) continue;
          const cost = g.get(current)! + (dx && dy ? Math.SQRT2 : 1);
          if (cost >= (g.get(k) ?? Infinity)) continue;
          g.set(k, cost);
          parent.set(k, current);
          coords.set(k, [nx, ny]);
          heap.push(k, cost + Math.hypot(to[0] - nx, to[1] - ny));
        }
    }
    if (!g.has(goal)) return null;
    const path: Point[] = [];
    for (let k: number | undefined = goal; k !== undefined; k = parent.get(k)) {
      const [ix, iy] = coords.get(k)!;
      path.push([ix * s, iy * s]);
    }
    path.reverse();
    return [a, ...path, b];
  }
}

/**
 * The sea quays lanes may end at. Ports whose harbour has no valid sea quay, or whose quay reaches
 * no clear water over drawn water, are left out (they keep their harbour, without sea lanes).
 */
/**
 * The drawn land, the water mesh and the coast shapes of a pack: they follow the coastline alone, not the ports,
 * so a port joined during the simulation reuses them (and the mesh's memoised exits) instead of drawing the whole
 * coast again, about 80 of the 160 ms a call took on a world map. Kept per pack and dropped with it; rebuilt when
 * the features, heights, cell sites, map size or scale change.
 */
const harbourGeometry = new WeakMap<
  object,
  { key: string; land: DrawnLand; mesh: WaterLaneMesh; shapes: Map<number, FractalizedShape | null> }
>();

function getHarbourGeometry(world: World, metres: number) {
  const { pack } = world;
  const key = [
    objectId(pack.features),
    objectId(pack.cells.h),
    objectId(pack.cells.p),
    pack.cells.i.length,
    world.graphWidth,
    world.graphHeight,
    metres
  ].join(":");
  const cached = harbourGeometry.get(pack);
  if (cached?.key === key) return cached;
  const shapes = new Map<number, FractalizedShape | null>();
  const land = new DrawnLand(world, metres, shapes);
  const geometry = { key, land, mesh: new WaterLaneMesh(world, land, metres), shapes };
  harbourGeometry.set(pack, geometry);
  return geometry;
}

export function prepareHarbourLanes(world: World, unit: string): HarbourLanes {
  const { pack } = world;
  const metres = mapUnitMeters(world.distanceScale, unit);
  const { land, mesh, shapes } = getHarbourGeometry(world, metres);
  const quays = new Map<number, Point>();
  const cellQuays = new Map<number, Point>();
  const rejected: HarbourLanes["rejected"] = {};
  const reject = (reason: SeaLaneRejection) => {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
  };
  for (const harbour of deriveHarbours(world, unit, { shapes })) {
    if (harbour.kind !== "sea" && harbour.kind !== "estuary") continue;
    const front = harbour.frontages.find(f => f.kind === "sea");
    if (front?.status !== "valid" || !front.quay) {
      reject("no-sea-quay");
      continue;
    }
    if (!pack.cells.haven?.[harbour.cell]) {
      reject("no-haven");
      continue;
    }
    if (!mesh.quayExits(front.quay).length) {
      reject("no-clear-water");
      continue;
    }
    quays.set(harbour.burg, front.quay);
    if (!cellQuays.has(harbour.cell)) cellQuays.set(harbour.cell, front.quay);
  }
  return {
    quays,
    cellQuays,
    rejected,
    land,
    mesh,
    metersPerMapUnit: metres,
    world,
    record: { rejectedPorts: rejected, droppedLanes: 0, droppedRiverLanes: 0, gridReaches: 0 }
  };
}

/** The point a sea lane ends at for `burg`: its sea quay, when it may open lanes. */
export function seaLaneQuay(lanes: HarbourLanes, burg: Readonly<Burg> | undefined): Point | undefined {
  return burg?.i ? lanes.quays.get(burg.i) : undefined;
}

/** A water edge a sea lane may take on the cell graph (land–water steps are the port's own). */
export function seaLaneEdgeOpen(lanes: HarbourLanes, a: number, b: number): boolean {
  const { h } = lanes.world.pack.cells;
  if (h[a] >= 20 || h[b] >= 20) return true;
  return lanes.mesh.portal(a, b) !== null;
}

interface Anchor {
  p: Point;
  /** Index in the cell path of the cell the anchor stands in or enters. */
  at: number;
  /** Kept by straightening: quays, quay exits, junctions. */
  fixed: boolean;
  /** A quay: its leg to the next or previous anchor is checked over water, not for clearance. */
  quay?: boolean;
}

/**
 * The drawn sea lane along a cell path (port or junction cell at each end), or null when no clear
 * water line follows it. `junctions` are water cells other lanes end at: the lane passes their
 * junction point so the lanes meet.
 */
export function seaLaneGeometry(
  lanes: HarbourLanes,
  path: readonly number[],
  junctions: ReadonlySet<number>
): LanePoint[] | null {
  const { h } = lanes.world.pack.cells;
  // A merged lane runs through ports: each stretch is quay to quay.
  const stretches: number[][] = [];
  let current: number[] = [];
  path.forEach((cell, i) => {
    current.push(cell);
    if (h[cell] >= 20 && i > 0 && i < path.length - 1) {
      stretches.push(current);
      current = [cell];
    }
  });
  stretches.push(current);
  const out: LanePoint[] = [];
  for (const stretch of stretches) {
    const part = stretchGeometry(lanes, stretch, junctions);
    if (!part) return null;
    out.push(...(out.length ? part.slice(1) : part));
  }
  return out;
}

function stretchGeometry(
  lanes: HarbourLanes,
  cells: readonly number[],
  junctions: ReadonlySet<number>
): LanePoint[] | null {
  const { mesh } = lanes;
  const { h } = lanes.world.pack.cells;
  const n = cells.length;
  if (n < 2) return null;
  // End anchors, from the end inwards: quay then its exit to clear water, or a junction point.
  const interior: Anchor[] = [];
  for (let k = 1; k < n; k++) {
    const a = cells[k - 1],
      b = cells[k];
    if (h[a] < 20 && h[b] < 20) {
      const portal = mesh.portal(a, b);
      if (!portal) return null;
      interior.push({ p: portal, at: k, fixed: false });
    }
    if (k < n - 1 && h[b] < 20 && junctions.has(b)) {
      const junction = mesh.junctionPoint(b);
      if (junction) interior.push({ p: junction, at: k, fixed: true });
    }
  }
  // End anchors, from the end inwards: quay then its exit to clear water (the one facing the
  // lane), or a junction point.
  const endPoint = (cell: number): Point | null =>
    h[cell] >= 20 ? (lanes.cellQuays.get(cell) ?? null) : mesh.junctionPoint(cell);
  const endAnchors = (cell: number, at: number, toward: readonly number[]): Anchor[] | null => {
    if (h[cell] >= 20) {
      const quay = lanes.cellQuays.get(cell);
      const exit = quay && mesh.quayExit(quay, toward);
      if (!quay || !exit) return null;
      return [
        { p: quay, at, fixed: true, quay: true },
        { p: exit, at, fixed: true }
      ];
    }
    const junction = mesh.junctionPoint(cell);
    return junction ? [{ p: junction, at, fixed: true }] : null;
  };
  const startPoint = endPoint(cells[0]),
    endPointOfLane = endPoint(cells[n - 1]);
  if (!startPoint || !endPointOfLane) return null;
  const start = endAnchors(cells[0], 0, interior[0]?.p ?? endPointOfLane);
  const end = endAnchors(cells[n - 1], n - 1, interior.at(-1)?.p ?? startPoint);
  if (!start || !end) return null;
  const anchors: Anchor[] = [...start, ...interior, ...end.reverse()];

  // Join the anchors: straight where clear, else on the subdivided grid around them.
  const line: { p: Point; at: number; fixed: boolean }[] = [{ p: anchors[0].p, at: anchors[0].at, fixed: true }];
  for (let i = 1; i < anchors.length; i++) {
    const from = anchors[i - 1],
      to = anchors[i];
    if (from.quay || to.quay) {
      if (!mesh.overWater(from.quay ? from.p : to.p, from.quay ? to.p : from.p)) return null;
      line.push({ p: to.p, at: to.at, fixed: true });
      continue;
    }
    if (!mesh.lineClear(from.p, to.p)) {
      const lo = Math.max(0, Math.min(from.at, to.at) - 1),
        hi = Math.min(n - 1, Math.max(from.at, to.at) + 1);
      let region = new Set(cells.slice(lo, hi + 1));
      let via = mesh.gridPath(from.p, to.p, region);
      if (!via) {
        region = new Set([...region].flatMap(c => [c, ...(lanes.world.pack.cells.c[c] ?? [])]));
        via = mesh.gridPath(from.p, to.p, region);
      }
      if (!via) return null;
      lanes.record.gridReaches++;
      for (const p of via.slice(1, -1)) line.push({ p, at: to.at, fixed: false });
    }
    line.push({ p: to.p, at: to.at, fixed: to.fixed });
  }

  // Pull the line straight between fixed points, then round its corners inside the clear water.
  const pulled: typeof line = [line[0]];
  let i = 0;
  while (i < line.length - 1) {
    // Fixed points (quays, quay exits, junctions) are never skipped, so quay legs stay as found.
    // The farthest point seen from line[i] up to the next fixed one: the whole run first, else a
    // binary search (each accepted line is tested clear; a missed shortcut only keeps a corner).
    let limit = i + 1;
    while (limit + 1 < line.length && !line[limit].fixed) limit++;
    let j = i + 1;
    if (limit > j) {
      if (mesh.lineClear(line[i].p, line[limit].p)) j = limit;
      else {
        let lo = i + 1,
          hi = limit - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (mesh.lineClear(line[i].p, line[mid].p)) lo = mid;
          else hi = mid - 1;
        }
        j = lo;
      }
    }
    pulled.push(line[j]);
    i = j;
  }
  const points: { p: Point; at: number }[] = [pulled[0]];
  for (let k = 1; k < pulled.length - 1; k++) {
    const corner = pulled[k].fixed ? null : roundCorner(mesh, pulled[k - 1].p, pulled[k].p, pulled[k + 1].p);
    if (corner) for (const p of corner) points.push({ p, at: pulled[k].at });
    else points.push(pulled[k]);
  }
  points.push(pulled.at(-1)!);
  return assignCells(lanes, cells, points);
}

/** A quadratic Bézier from the corner's legs, kept when it stays in clear water (halved up to 3×). */
function roundCorner(mesh: WaterLaneMesh, a: Point, b: Point, c: Point): Point[] | null {
  const ab = Math.hypot(a[0] - b[0], a[1] - b[1]),
    bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
  if (!ab || !bc) return null;
  const cos = ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (ab * bc);
  if (cos < -0.996) return null; // almost straight
  let cut = Math.min(ab, bc) / 2;
  for (let attempt = 0; attempt < 4; attempt++, cut /= 2) {
    const t1: Point = [b[0] + ((a[0] - b[0]) * cut) / ab, b[1] + ((a[1] - b[1]) * cut) / ab];
    const t2: Point = [b[0] + ((c[0] - b[0]) * cut) / bc, b[1] + ((c[1] - b[1]) * cut) / bc];
    const curve: Point[] = [];
    for (let s = 0; s <= CORNER_SAMPLES; s++) {
      const t = s / CORNER_SAMPLES,
        u = 1 - t;
      curve.push([u * u * t1[0] + 2 * u * t * b[0] + t * t * t2[0], u * u * t1[1] + 2 * u * t * b[1] + t * t * t2[1]]);
    }
    if (curve.every((p, k) => !k || mesh.lineClear(curve[k - 1], p))) return curve;
  }
  return null;
}

/**
 * Cell ids along the lane: every point names a cell of the path, in order, and every cell of the
 * path appears (repeating a point where the line skips a cell). Consumers that build cell graphs
 * from consecutive route points (sea-route graph, links) keep seeing the cell path.
 */
function assignCells(lanes: HarbourLanes, cells: readonly number[], points: { p: Point }[]): LanePoint[] {
  const out: LanePoint[] = [];
  let k = 0;
  points.forEach(({ p }, index) => {
    let target = k;
    if (index === points.length - 1) target = cells.length - 1;
    else if (index > 0) {
      const found = cells.indexOf(lanes.land.cellOf(p[0], p[1]) ?? -1, k);
      if (found >= 0 && found < cells.length - 1) target = found;
    }
    for (; k < target; k++) out.push([p[0], p[1], cells[k]]);
    out.push([p[0], p[1], cells[k]]);
  });
  return out;
}

/** A river's centreline as the physical water is built on it: its points and their α 0.1 cubics. */
export interface RiverLaneCentreline {
  points: readonly (readonly number[])[];
  cubics: readonly RiverCubic[] | null;
}

/**
 * A river lane drawn on the river's own centreline curve (the cubics the physical water is built
 * on), not re-curved: reaches between two consecutive centreline points follow their cubic; each
 * end leaves the quay straight to the nearest point of the curve. `step` is the sampling interval.
 */
export function riverLaneGeometry(
  points: readonly LanePoint[],
  centrelines: ReadonlyMap<number, RiverLaneCentreline>,
  step: number,
  maxQuayLeg: number
): LanePoint[] | null {
  const lane = followRiverCurve(points, centrelines, step);
  // A quay far off the curve the lane follows is on other water (a branch past the coast cut):
  // the lane would leave the river to reach it.
  const leg = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (lane.length < 2 || leg(lane[0], lane[1]) > maxQuayLeg || leg(lane.at(-1)!, lane.at(-2)!) > maxQuayLeg)
    return null;
  return lane;
}

function followRiverCurve(
  points: readonly LanePoint[],
  centrelines: ReadonlyMap<number, RiverLaneCentreline>,
  step: number
): LanePoint[] {
  const n = points.length;
  if (n < 3) return points.map(p => [...p] as LanePoint);
  const vertices = new Map<string, [number, number][]>();
  for (const [river, line] of centrelines)
    if (line.cubics?.length === line.points.length - 1)
      line.points.forEach((p, k) => {
        const key = `${p[0]},${p[1]}`;
        if (!vertices.has(key)) vertices.set(key, []);
        vertices.get(key)!.push([river, k]);
      });
  const at = (p: readonly number[]) => vertices.get(`${p[0]},${p[1]}`) ?? [];
  const cubicOf = (river: number, k: number) => centrelines.get(river)!.cubics![k];
  const sampleCubic = (c: RiverCubic, from: number, to: number, cell: number, out: LanePoint[]) => {
    const length = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) * Math.abs(to - from);
    const m = Math.max(2, Math.ceil(length / step));
    for (let s = 0; s < m; s++) {
      const [x, y] = evaluateRiverCubic(c, from + ((to - from) * s) / m).point;
      out.push([x, y, cell]);
    }
  };
  // Along one river's curve between two positions (segment index + t), segment by segment.
  const sampleAlong = (river: number, from: number, to: number, cell: number, out: LanePoint[]) => {
    const direction = to >= from ? 1 : -1;
    let position = from;
    while ((to - position) * direction > 1e-9) {
      const segment = direction > 0 ? Math.floor(position + 1e-9) : Math.ceil(position - 1e-9) - 1;
      const next = direction > 0 ? Math.min(to, segment + 1) : Math.max(to, segment);
      sampleCubic(cubicOf(river, segment), position - segment, next - segment, cell, out);
      position = next;
    }
  };
  const pointAt = (river: number, position: number): Point => {
    const segment = Math.min(Math.floor(position), centrelines.get(river)!.points.length - 2);
    return evaluateRiverCubic(cubicOf(river, segment), position - segment).point;
  };
  // The quay's leg: the nearest curve position on the given segments.
  const nearestOn = (quay: readonly number[], river: number, segments: readonly number[]) => {
    const line = centrelines.get(river)!;
    let best: { position: number; d: number } | null = null;
    for (const segment of segments) {
      if (segment < 0 || segment >= line.points.length - 1) continue;
      for (let s = 0; s <= 64; s++) {
        const [x, y] = evaluateRiverCubic(cubicOf(river, segment), s / 64).point;
        const d = Math.hypot(x - quay[0], y - quay[1]);
        if (!best || d < best.d) best = { position: segment + s / 64, d };
      }
    }
    return best;
  };
  // Two lane points on one river's curve (a confluence point belongs to several rivers): the
  // river where they are nearest along it. Lanes skip a river's meander points at confluences.
  const reach = (a: readonly number[], b: readonly number[]): [number, number, number] | null => {
    let best: [number, number, number] | null = null;
    for (const [river, k] of at(a))
      for (const [r2, k2] of at(b))
        if (r2 === river && k2 !== k && (!best || Math.abs(k2 - k) < Math.abs(best[2] - best[1])))
          best = [river, k, k2];
    return best;
  };

  const out: LanePoint[] = [[...points[0]] as LanePoint];
  // First and last centreline vertices of the lane.
  let first = 1;
  while (first < n - 1 && !at(points[first]).length) first++;
  let last = n - 2;
  while (last > 0 && !at(points[last]).length) last--;
  if (first > last) return points.map(p => [...p] as LanePoint);
  if (first === last) {
    // One centreline point: both quays project onto the cubics on either side of it.
    const [river, k] = at(points[first])[0];
    const from = nearestOn(points[0], river, [k - 1, k])?.position ?? k,
      to = nearestOn(points[n - 1], river, [k - 1, k])?.position ?? k;
    sampleAlong(river, from, to, points[first][2], out);
    const end = pointAt(river, to);
    out.push([end[0], end[1], points[n - 1][2]], [...points[n - 1]] as LanePoint);
    return out;
  }

  // Each end leaves its quay for the nearest point of the curve beside its end point: on the
  // outer side, or on the lane's own first (last) reach, which then starts (ends) there.
  const reaches: ([number, number, number] | null)[] = [];
  for (let i = first; i < last; i++) reaches.push(reach(points[i], points[i + 1]));
  const starts = reaches.map(r => r?.[1] ?? 0),
    ends = reaches.map(r => r?.[2] ?? 0);
  const firstReach = reaches[0],
    lastReach = reaches.at(-1)!;
  // At a confluence the quay may stand on another river than the lane's end reach: the quay's
  // own river is the one nearest it at the end point.
  const nearestRiver = (quay: readonly number[], vertex: readonly number[], prefer: number) => {
    let best: { river: number; k: number; position: number; d: number } | null = null;
    for (const [river, k] of at(vertex)) {
      const found = nearestOn(quay, river, [k - 1, k]);
      if (found && (!best || found.d < best.d - 1e-9 || (found.d <= best.d + 1e-9 && river === prefer)))
        best = { river, k, position: found.position, d: found.d };
    }
    return best;
  };
  if (firstReach) {
    const [river, k, kNext] = firstReach;
    const found = nearestRiver(points[0], points[first], river);
    if (found && found.river !== river) sampleAlong(found.river, found.position, found.k, points[first][2], out);
    else if (found) {
      const from = found.position;
      const inward = kNext > k ? from > k : from < k;
      if (inward) starts[0] = from;
      else sampleAlong(river, from, k, points[first][2], out);
    }
  }
  let tail: { river: number; k: number; position: number } | null = null;
  if (lastReach) {
    const [river, kPrevious, k] = lastReach;
    const found = nearestRiver(points[n - 1], points[last], river);
    tail = found;
    if (found && found.river === river) {
      const inward = kPrevious < k ? found.position < k : found.position > k;
      if (inward) {
        // The quay stands beside the last reach; it ends there unless that is behind its start.
        const start = starts.at(-1)!;
        if ((found.position - start) * (k - kPrevious) > 0) ends[ends.length - 1] = found.position;
        else tail = null;
      }
    }
  }
  reaches.forEach((r, index) => {
    const a = points[first + index];
    if (!r) out.push([...a] as LanePoint);
    else sampleAlong(r[0], starts[index], ends[index], a[2], out);
  });
  if (lastReach && tail) {
    if (tail.river !== lastReach[0] || ends[ends.length - 1] === tail.k)
      sampleAlong(tail.river, tail.k, tail.position, points[last][2], out);
    const end = pointAt(tail.river, tail.position);
    out.push([end[0], end[1], points[n - 1][2]]);
  } else out.push([...points[last]] as LanePoint);
  out.push([...points[n - 1]] as LanePoint);
  return out;
}
