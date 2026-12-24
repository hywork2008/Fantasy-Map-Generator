/**
 * Land roads on a graph that keeps the two banks of every river apart, stage H5
 * (docs/plan/fmg-harbour-model.md §5.1, §4.1, §20).
 *
 * On maps generated with `options.harbourModel`, the cell graph still decides which cells a road
 * passes and what it costs (terrain, States, existing roads), but a cell a river runs through is no
 * longer one node:
 *
 * - every drawn river centreline (Catmull-Rom α 0.1, cut at the drawn coast: the curve the river,
 *   its physical water and the road crossings use) with a physical width is a separator. A land cell
 *   it passes is cut into dry parts (banks), found on a grid of points one tenth of the cell spacing
 *   apart: two grid points are in the same part when the segment between them crosses no separator;
 * - each part is a node with a representative point on its own bank, away from the water. The part
 *   holding a town is the town's node and its point is the town;
 * - two parts of neighbouring cells are joined where their shared edge has dry points of both
 *   (a portal). Two parts of one cell are joined only by a crossing: a straight bridge (or ferry)
 *   at right angles to the centreline, planned with `planRiverCrossing`. A crossing that cannot be
 *   built (`none`) is no edge;
 * - every leg of a road is checked against the separators: a road crosses a river only on a
 *   crossing. Where the straight leg to a portal would cross a river (a meander), it follows the
 *   grid inside the part;
 * - a road meets a town at its gate: the point of its first leg on the town's reserved circle
 *   (Rres, `burg.siteRadiusMeters`). The gate is on the town's bank by construction;
 * - a leg also keeps to the drawn land (§22): the drawn coast and the drawn lake shores bulge past
 *   the cell edges, so a straight leg between two land cells may cut across a bay. Every land cell
 *   next to water gets the same grid (points on the drawn land only), and a leg that leaves the
 *   drawn land follows it. Only a town's own ground (Rres around its point) is exempt: a shore
 *   town's point may stand at, or past, the drawn coast.
 *
 * Roads are stored as the line they are drawn with (`route.geometry = "bankGraph"`): corners away
 * from junctions, towns, gates and bridges are rounded here, so the crossings found on the stored
 * points are the crossings on the map.
 */
import type { WorldContext } from "@/context/worldContext";
import { MIN_NAVIGABLE_FLUX, Rivers } from "@/generators/river-generator";
import type { Burg } from "@/types/models";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import { planRiverCrossing, RIVER_CARGO_VESSEL, type RiverCrossingPlan } from "@/utils/riverCrossing";
import { DrawnLand } from "./drawnLand";
import { riverCenterline } from "./riverCoastCut";
import { evaluateRiverCubic } from "./riverCurveGeometry";

type World = Readonly<WorldContext>;
type Point = [number, number];
export type BankRoutePoint = [number, number, number];

/** Grid points per cell spacing (the grid that finds a cell's banks). */
const GRID_PER_SPACING = 10;
/** Curve samples per meandered segment of a river centreline: as many as the road crossings use
 * (riverRouteCrossings CROSSING_SAMPLES_PER_CUBIC), so both see the same line. */
const CENTRELINE_SAMPLES = 24;
/** A road leg keeps this far (metres) from the physical water, except on its crossing. */
const WATER_MARGIN_METERS = 10;
/** Sampling step of the drawn-land test along a leg (the coast is sampled at 5 m in DrawnLand). */
const DRAWN_LAND_SAMPLE_METERS = 25;
/** How far (in cell spacings) a junction may move from its node's point. */
const JUNCTION_REACH_SPACINGS = 1;
/** A way between two fixed points of a road longer than this times the straight line is a detour. */
const DETOUR_RATIO = 1.2;
/** Detours are looked into between fixed points at most this many cell spacings apart. */
const SHORTCUT_MAX_SPACINGS = 3;
/** Lattice steps along the straight line of a detour search (at most the cell grid's step). */
const SHORTCUT_STEPS = 20;
/** Lattice points one detour search may lay out. */
const SHORTCUT_MAX_POINTS = 6000;
/** How far from a town point off the drawn land its ground may reach for the land. */
const SHORE_SEARCH_METERS = 2000;
/** A bank part needs this many grid points to become a node (smaller slivers are not roads' ground). */
const MIN_PART_POINTS = 2;
/** A part's point keeps this share of the cell spacing from the water when it can. */
const REP_CLEARANCE_SPACINGS = 0.15;
/** Straight approach beyond each bank, in metres, and at least twice the river's width. */
const BRIDGE_APPROACH_METERS = 100;
/** Crossing sites tried per cell and river part pair. */
const MAX_CROSSING_SITES = 24;
/**
 * Burden of a crossing, in ordinary road steps (one step ≈ cell spacing × 3, the cost of a step into
 * a cell without a town). A crossing is worth a detour of about this much.
 */
const CROSSING_STEPS: Record<RiverCrossingPlan["kind"], number> = {
  fixedBridge: 0.5,
  movableBridge: 0.75,
  ferry: 1.5,
  none: Infinity
};
/** Rounded corners: radius as a share of the shorter leg, and at most this share of the spacing. */
const CORNER_LEG_SHARE = 0.4;
const CORNER_MAX_SPACINGS = 0.25;
const CORNER_SAMPLES = 4;
/** Grid nodes one in-cell search may expand. */
const MAX_GRID_SEARCH = 4000;

interface Separator {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Half the physical width (map units), mean of the two ends. */
  half: number;
  river: number;
}

interface CellGrid {
  cell: number;
  x0: number;
  y0: number;
  cols: number;
  rows: number;
  /** Lattice index → part (-1: no point, not dry, or a dropped sliver). */
  part: Int32Array;
  /** Part → node id. */
  nodes: number[];
  /** Part → lattice indices. */
  members: number[][];
}

export interface BankCrossing {
  /** Abutments: the ends of the straight crossing, on the from- and to-node's banks. */
  from: Point;
  to: Point;
  river: number;
  plan: RiverCrossingPlan;
  /** Search cost of the crossing edge (length + burden). */
  cost: number;
}

export interface BankRouteRecord {
  /** Land cells a river divides into two or more parts. */
  splitCells: number;
  /** Nodes beyond one per cell. */
  extraNodes: number;
  /** Crossing edges (both directions count once), by plan kind. */
  crossings: Partial<Record<RiverCrossingPlan["kind"], number>>;
  /** Part pairs of one cell with no buildable crossing site (`none` or no clear site). */
  unbridgeable: number;
  /** Legs routed on the grid because their straight line crossed a river. */
  gridLegs: number;
  /** Edges with no leg on their bank (impassable). */
  blockedEdges: number;
  /** Towns whose centre is in no part of their cell (they took the largest part). */
  townsOffPart: number;
  /** Towns standing in river water (no river site found): their roads start at the water's edge. */
  townsInWater: number;
  /** Ids of those towns (for the harbour-siting audit, docs/plan/fmg-harbour-model.md §21). */
  townsInWaterIds: number[];
  /** Junctions moved off their cell's point toward the roads through them (placeJunctions). */
  junctionsMoved: number;
  /** Land cells next to water given a grid for the drawn coast (no river through them). */
  coastCells: number;
  /** Gates added (road legs meeting a town at its reserved circle). */
  gates: number;
  ms: number;
}

/** The node graph and the road geometry of one route generation on a harbour-model map. */
export class BankRouteGraph {
  readonly metersPerMapUnit: number;
  readonly spacing: number;
  /** Adjacency of every node; the `findPath` graph. */
  readonly graph: { cells: { c: number[][] } };
  readonly record: BankRouteRecord;
  private readonly step: number;
  private readonly land: DrawnLand;
  private readonly separators: Separator[] = [];
  private readonly buckets = new Map<number, number[]>();
  private readonly bucketSize: number;
  /** Bounding box of each separator (minX, minY, maxX, maxY), to skip the far ones of a bucket cheaply. */
  private readonly boxes: Float64Array;
  private maxHalf = 0;
  private readonly bucketCols: number;
  private readonly stamp: Uint32Array;
  private stampValue = 0;
  private readonly grids = new Map<number, CellGrid>();
  /** Node id → cell, for nodes past the cell count. */
  private readonly extraCell: number[] = [];
  private readonly reps = new Map<number, Point>();
  private readonly portals = new Map<string, Point>();
  private readonly crossingEdges = new Map<string, BankCrossing>();
  private readonly legCache = new Map<string, Point[] | null>();
  private readonly burgNodes = new Map<number, number>();
  /** Node → town id, for the node whose point is the town. */
  private readonly nodeTown = new Map<number, number>();
  /** Towns standing in river water ("x,y" of the town → radius around it where the water is not checked). */
  private readonly wetTowns = new Map<string, number>();
  /** Town point → radius of the town's own ground, exempt from the drawn-land test (map units). */
  private readonly townGround = new Map<string, number>();
  /** Land cells whose whole neighbourhood is land, as are their neighbours': the drawn land there is the cell. */
  private readonly deepLand: Uint8Array;
  private readonly drawnLandCache = new Map<string, boolean>();

  constructor(
    private readonly world: World,
    unit: string
  ) {
    const started = performance.now();
    const { pack } = world;
    const { cells } = pack;
    const n = cells.i.length;
    this.metersPerMapUnit = mapUnitMeters(world.distanceScale, unit);
    this.spacing = Math.sqrt((world.graphWidth * world.graphHeight) / Math.max(1, n));
    this.step = this.spacing / GRID_PER_SPACING;
    this.land = new DrawnLand(world, this.metersPerMapUnit, new Map());
    this.record = {
      splitCells: 0,
      extraNodes: 0,
      crossings: {},
      unbridgeable: 0,
      gridLegs: 0,
      blockedEdges: 0,
      townsOffPart: 0,
      townsInWater: 0,
      townsInWaterIds: [],
      coastCells: 0,
      junctionsMoved: 0,
      gates: 0,
      ms: 0
    };
    this.bucketSize = this.spacing;
    this.bucketCols = Math.max(1, Math.ceil(world.graphWidth / this.bucketSize) + 2);
    this.buildSeparators();
    this.stamp = new Uint32Array(this.separators.length);
    this.boxes = new Float64Array(this.separators.length * 4);
    this.separators.forEach((s, id) => {
      this.boxes[id * 4] = Math.min(s.ax, s.bx);
      this.boxes[id * 4 + 1] = Math.min(s.ay, s.by);
      this.boxes[id * 4 + 2] = Math.max(s.ax, s.bx);
      this.boxes[id * 4 + 3] = Math.max(s.ay, s.by);
    });

    // Cells the separators pass (sampled every half grid step).
    const touched = new Set<number>();
    for (const s of this.separators) {
      const length = Math.hypot(s.bx - s.ax, s.by - s.ay);
      const count = Math.max(1, Math.ceil(length / (this.step / 2)));
      for (let k = 0; k <= count; k++) {
        const cell = this.land.cellOf(s.ax + ((s.bx - s.ax) * k) / count, s.ay + ((s.by - s.ay) * k) / count);
        if (cell !== undefined && cells.h[cell] >= 20) touched.add(cell);
      }
    }

    // Land cells next to water: the drawn coast or lake shore may pass through them.
    const coast = new Set<number>();
    for (let cell = 0; cell < n; cell++)
      if (cells.h[cell] >= 20 && !touched.has(cell) && (cells.c[cell] ?? []).some(c => cells.h[c] < 20))
        coast.add(cell);
    const dry = (cell: number) => cells.h[cell] >= 20 && (cells.c[cell] ?? []).every(c => cells.h[c] >= 20);
    this.deepLand = new Uint8Array(n);
    for (let cell = 0; cell < n; cell++)
      if (dry(cell) && (cells.c[cell] ?? []).every(dry) && !cells.b[cell]) this.deepLand[cell] = 1;

    let next = n;
    for (const cell of [...touched, ...coast].sort((a, b) => a - b)) {
      const grid = this.buildGrid(cell);
      if (!grid) continue;
      if (coast.has(cell)) this.record.coastCells++;
      grid.nodes = grid.members.map((_, part) => (part === 0 ? cell : next++));
      for (let part = 1; part < grid.nodes.length; part++) this.extraCell[grid.nodes[part] - n] = cell;
      if (grid.nodes.length > 1) this.record.splitCells++;
      this.grids.set(cell, grid);
    }
    this.record.extraNodes = next - n;

    // Towns: their part's node, whose point is the town.
    for (const burg of pack.burgs) {
      if (!burg?.i || burg.removed) continue;
      let node = burg.cell;
      const grid = this.grids.get(burg.cell);
      if (grid) {
        const part = this.partAt(grid, [burg.x, burg.y]);
        if (part === null) this.record.townsOffPart++;
        node = grid.nodes[part ?? 0];
      }
      this.burgNodes.set(burg.i, node);
      this.townGround.set(
        `${burg.x},${burg.y}`,
        Math.max(
          (burg.siteRadiusMeters ?? 0) / this.metersPerMapUnit,
          this.shoreDistance([burg.x, burg.y]),
          this.townGround.get(`${burg.x},${burg.y}`) ?? 0
        )
      );
      const margin = WATER_MARGIN_METERS / this.metersPerMapUnit;
      const wet = this.wetRadius([burg.x, burg.y], margin);
      if (wet) {
        this.record.townsInWater++;
        this.record.townsInWaterIds.push(burg.i);
        this.wetTowns.set(`${burg.x},${burg.y}`, Math.max((burg.siteRadiusMeters ?? 0) / this.metersPerMapUnit, wet));
      }
      // One point per node: the cell's own town (`cells.burg`) when two towns claim one cell.
      if (!this.nodeTown.has(node) || cells.burg[burg.cell] === burg.i) {
        this.nodeTown.set(node, burg.i);
        this.reps.set(node, [burg.x, burg.y]);
      }
    }

    const adjacency: Set<number>[] = Array.from({ length: next }, () => new Set<number>());
    const link = (a: number, b: number) => {
      if (a === b) return;
      adjacency[a].add(b);
      adjacency[b].add(a);
    };
    for (let cell = 0; cell < n; cell++) {
      if (cells.h[cell] < 20) continue;
      for (const neighbour of cells.c[cell]) {
        if (neighbour < cell || cells.h[neighbour] < 20) continue;
        if (!this.grids.has(cell) && !this.grids.has(neighbour)) {
          link(cell, neighbour);
          continue;
        }
        for (const [a, b, portal] of this.portalsBetween(cell, neighbour)) {
          link(a, b);
          this.portals.set(`${a}|${b}`, portal);
          this.portals.set(`${b}|${a}`, portal);
        }
      }
    }
    for (const grid of this.grids.values()) if (grid.nodes.length > 1) this.addCrossings(grid, link);

    this.graph = { cells: { c: adjacency.map(set => [...set].sort((a, b) => a - b)) } };
    this.record.ms = Math.round(performance.now() - started);
  }

  /** The cell a node stands in. */
  cellOf(node: number): number {
    const n = this.world.pack.cells.i.length;
    return node < n ? node : this.extraCell[node - n];
  }

  /** The node a town's roads start from and end at. */
  burgNode(burg: Readonly<Burg>): number {
    return this.burgNodes.get(burg.i!) ?? burg.cell;
  }

  /** The crossing between two parts of one cell, oriented from `from`, or null. */
  crossing(from: number, to: number): BankCrossing | null {
    return this.crossingEdges.get(`${from}|${to}`) ?? null;
  }

  /** True when a road can be laid between two neighbouring nodes of different cells on their banks. */
  edgeOpen(from: number, to: number): boolean {
    return this.legs(from, to) !== null;
  }

  /** A node's point: the town, or a point of its part away from the water. */
  point(node: number): Point {
    const cached = this.reps.get(node);
    if (cached) return cached;
    const cell = this.cellOf(node);
    const grid = this.grids.get(cell);
    const p = this.world.pack.cells.p[cell];
    let rep: Point = [p[0], p[1]];
    if (grid) {
      const part = grid.nodes.indexOf(node);
      const clearance = this.spacing * REP_CLEARANCE_SPACINGS;
      let best: Point | null = null,
        bestScore = Infinity,
        fallback: Point | null = null,
        fallbackClear = -Infinity;
      for (const index of grid.members[part] ?? []) {
        const q = this.lattice(grid, index);
        const clear = this.waterClearance(q, clearance);
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (clear >= clearance && d < bestScore) [best, bestScore] = [q, d];
        if (clear > fallbackClear) [fallback, fallbackClear] = [q, clear];
      }
      rep = best ?? fallback ?? rep;
    }
    this.reps.set(node, rep);
    return rep;
  }

  /**
   * Moves each junction (a node two routes share, or a route end, that is no town) to the dry
   * point on its bank, within a cell spacing, nearest in sum to where its roads come from and go to: its neighbours' points,
   * the portal toward a neighbour, or the abutment of a crossing. A junction left at its cell's
   * centre makes the roads through it go out and come back when the centre lies off their way.
   * A point is used only when every leg from it can still be laid.
   */
  placeJunctions(paths: readonly (readonly number[])[], sharp: ReadonlySet<number>): void {
    const around = new Map<number, Set<number>>();
    for (const path of paths)
      path.forEach((node, i) => {
        if (!sharp.has(node) || this.nodeTown.has(node)) return;
        let set = around.get(node);
        if (!set) {
          set = new Set();
          around.set(node, set);
        }
        for (const other of [path[i - 1], path[i + 1]]) if (other !== undefined && other !== node) set.add(other);
      });
    let moved = 0;
    for (const [node, neighbours] of around) {
      if (neighbours.size < 2) continue;
      const cell = this.cellOf(node);
      // Each leg as `legs` lays it: a crossing from its abutment; else straight to the neighbour's
      // point when clear, else through the portal of the shared edge.
      const legs = [...neighbours].map(other => {
        if (this.cellOf(other) !== cell)
          return { other: this.point(other), portal: this.portals.get(`${node}|${other}`) };
        const crossing = this.crossing(node, other);
        return crossing ? { abutment: crossing.from } : null;
      });
      if (legs.some(leg => leg === null)) continue;
      const bound = (q: Point) =>
        legs.reduce((sum, leg) => {
          const target = leg!.abutment ?? leg!.other!;
          return sum + Math.hypot(target[0] - q[0], target[1] - q[1]);
        }, 0);
      const length = (q: Point) => {
        let sum = 0;
        for (const leg of legs) {
          if (leg!.abutment) {
            if (this.inCellLeg(cell, q, leg!.abutment) === null) return Infinity;
            sum += Math.hypot(leg!.abutment[0] - q[0], leg!.abutment[1] - q[1]);
            continue;
          }
          const other = leg!.other!;
          if (this.legClear(q, other)) sum += Math.hypot(other[0] - q[0], other[1] - q[1]);
          else if (leg!.portal && this.inCellLeg(cell, q, leg!.portal) !== null) {
            const portal = leg!.portal;
            sum +=
              Math.hypot(portal[0] - q[0], portal[1] - q[1]) + Math.hypot(other[0] - portal[0], other[1] - portal[1]);
          } else return Infinity;
        }
        return sum;
      };
      const current = this.point(node);
      let best = current,
        bestLength = length(current);
      if (!Number.isFinite(bestLength)) continue;
      const candidates = this.junctionCandidates(node)
        .map(q => ({ q, bound: bound(q) }))
        .sort((a, b) => a.bound - b.bound);
      for (const { q, bound: lower } of candidates) {
        if (lower >= bestLength * (1 - 1e-6)) break;
        const value = length(q);
        if (value < bestLength) [best, bestLength] = [q, value];
      }
      if (best === current) continue;
      this.reps.set(node, best);
      moved++;
    }
    if (moved) this.legCache.clear();
    this.record.junctionsMoved = moved;
  }

  /**
   * Dry points around a node's point a junction may move to: a lattice of grid steps within one
   * cell spacing, on the drawn land, off the river water and on the node's bank (no river between).
   */
  private junctionCandidates(node: number): Point[] {
    const centre = this.point(node);
    const margin = WATER_MARGIN_METERS / this.metersPerMapUnit;
    const radius = this.spacing * JUNCTION_REACH_SPACINGS;
    const count = Math.ceil(radius / this.step);
    const points: Point[] = [];
    for (let i = -count; i <= count; i++)
      for (let j = -count; j <= count; j++) {
        if (i * i + j * j > count * count) continue;
        const q: Point = [centre[0] + i * this.step, centre[1] + j * this.step];
        if (!this.land.onLand(q[0], q[1]) || this.waterClearance(q, this.step) <= margin) continue;
        if (this.crosses(centre, q)) continue;
        points.push(q);
      }
    return points;
  }

  /**
   * The drawn road along a node path: node points, portals, in-cell grid legs and crossings, with
   * gates where a leg meets a town and corners rounded except at `sharp` nodes (junctions).
   *
   * A plain node of a divided cell (a bank or a coast part, not a town or a junction) only routes
   * the search: its point is a spot of the part away from the water, which may lie off the way
   * (behind a crossing, say). The road goes from the point before it (a portal, an abutment) to
   * the point after it within the part, and keeps the node's point only when that fails.
   */
  routePoints(nodes: readonly number[], sharp: ReadonlySet<number>): BankRoutePoint[] {
    type Kind = "node" | "sharp" | "town" | "pass" | "portal" | "abutment" | "gate";
    const out: { p: Point; cell: number; kind: Kind }[] = [];
    const nodeKind = (node: number): Kind => (this.nodeTown.has(node) ? "town" : sharp.has(node) ? "sharp" : "node");
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      out.push({
        p: this.point(node),
        cell: this.cellOf(node),
        kind: i === 0 || i === nodes.length - 1 ? (nodeKind(node) === "town" ? "town" : "sharp") : nodeKind(node)
      });
      if (i === nodes.length - 1) break;
      const nextNode = nodes[i + 1];
      const crossing = this.cellOf(node) === this.cellOf(nextNode) ? this.crossing(node, nextNode) : null;
      const interior = this.legs(node, nextNode) ?? [];
      const cell = this.cellOf(node),
        nextCell = this.cellOf(nextNode);
      if (crossing) {
        const a = this.inCellLeg(cell, this.point(node), crossing.from) ?? [];
        const b = this.inCellLeg(cell, crossing.to, this.point(nextNode)) ?? [];
        for (const q of a) out.push({ p: q, cell, kind: "pass" });
        out.push({ p: crossing.from, cell, kind: "abutment" });
        out.push({ p: crossing.to, cell, kind: "abutment" });
        for (const q of b) out.push({ p: q, cell, kind: "pass" });
        continue;
      }
      // Interior points up to and including the portal stand in the from-cell.
      const portal = this.portals.get(`${node}|${nextNode}`);
      let inFrom = true;
      for (const q of interior) {
        const atPortal = Boolean(portal && q[0] === portal[0] && q[1] === portal[1]);
        out.push({ p: q, cell: inFrom ? cell : nextCell, kind: atPortal ? "portal" : "pass" });
        if (atPortal) inFrom = false;
      }
    }

    // Plain nodes of divided cells: straight on from the point before to the point after.
    const through: typeof out = [];
    for (let i = 0; i < out.length; i++) {
      const here = out[i];
      if (here.kind !== "node" || !this.grids.has(here.cell)) {
        through.push(here);
        continue;
      }
      let before = through.length - 1;
      while (before >= 0 && through[before].kind === "pass") before--;
      let after = i + 1;
      while (after < out.length && out[after].kind === "pass") after++;
      const a = through[before],
        b = out[after];
      // The next plain node of a divided cell keeps its own turn (its leg is found from here).
      const leg = a && b && !(b.kind === "node" && this.grids.has(b.cell)) ? this.inCellLeg(here.cell, a.p, b.p) : null;
      if (!leg) {
        through.push(here);
        continue;
      }
      through.length = before + 1;
      for (const q of leg) through.push({ p: q, cell: here.cell, kind: "pass" });
      i = after - 1;
    }

    // A crossing's approach ends where the road turns off it: a town beside the approach (a river
    // town on the bank) is met there, not past it and back.
    const anchored = (e: (typeof out)[number]) => e.kind !== "pass" && e.kind !== "portal" && e.kind !== "node";
    for (let i = 0; i + 1 < through.length; i++) {
      if (through[i].kind !== "abutment" || through[i + 1].kind !== "abutment") continue;
      for (const [end, other, step] of [
        [i + 1, i, 1],
        [i, i + 1, -1]
      ] as const) {
        let k = end + step;
        while (k >= 0 && k < through.length && !anchored(through[k])) k += step;
        const target = through[k];
        if (!target) continue;
        const shorter = this.shortenApproach(through[other].p, through[end].p, target.p);
        if (shorter) through[end] = { ...through[end], p: shorter };
      }
      i++;
    }

    // Pull the line straight between fixed points (towns, junctions, abutments): a point the road
    // only passes (portal, plain node, grid point) is dropped where the leg past it stays clear.
    // Each stretch is pulled in one direction whichever way the route runs, so two routes sharing
    // it draw it alike.
    const pulled: typeof out = [];
    for (let start = 0; start < through.length; ) {
      let end = start + 1;
      while (end < through.length - 1 && !anchored(through[end])) end++;
      if (end >= through.length) {
        pulled.push(through[start]);
        break;
      }
      let stretch = through.slice(start, end + 1);
      const reversed =
        stretch[0].p[0] > stretch.at(-1)!.p[0] ||
        (stretch[0].p[0] === stretch.at(-1)!.p[0] && stretch[0].p[1] > stretch.at(-1)!.p[1]);
      if (reversed) stretch = stretch.reverse();
      let kept = [stretch[0]];
      for (let at = 0; at < stretch.length - 1; ) {
        let to = stretch.length - 1;
        while (to > at + 1 && !this.legClear(stretch[at].p, stretch[to].p)) to--;
        kept.push(stretch[to]);
        at = to;
      }
      // Still a long way round (the node points of the cells the search passed lie off the way):
      // look for a shorter line on the land between the two fixed points.
      if (kept.length > 2) {
        let length = 0;
        for (let k = 1; k < kept.length; k++)
          length += Math.hypot(kept[k].p[0] - kept[k - 1].p[0], kept[k].p[1] - kept[k - 1].p[1]);
        const first = kept[0],
          last = kept.at(-1)!;
        const shorter = this.shortcut(first.p, last.p, length);
        if (shorter)
          kept = [
            first,
            ...shorter.map(q => ({ p: q, cell: this.land.cellOf(q[0], q[1]) ?? first.cell, kind: "pass" as Kind })),
            last
          ];
      }
      if (reversed) kept.reverse();
      pulled.push(...kept.slice(0, -1));
      if (end === through.length - 1) pulled.push(kept.at(-1)!);
      start = end;
    }

    // Gates: a leg meets its town on the town's reserved circle.
    const withGates: typeof out = [];
    for (let i = 0; i < pulled.length; i++) {
      const here = pulled[i];
      const town = here.kind === "town" ? this.townAt(nodes, pulled, i) : undefined;
      const radius = town ? (town.siteRadiusMeters ?? 0) / this.metersPerMapUnit : 0;
      const gate = (other: { p: Point } | undefined) => {
        if (!other || !(radius > 0)) return null;
        const d = Math.hypot(other.p[0] - here.p[0], other.p[1] - here.p[1]);
        if (d <= radius * (1 + 1e-6)) return null;
        this.record.gates++;
        return {
          p: [
            here.p[0] + ((other.p[0] - here.p[0]) * radius) / d,
            here.p[1] + ((other.p[1] - here.p[1]) * radius) / d
          ] as Point,
          cell: here.cell,
          kind: "gate" as Kind
        };
      };
      const before = gate(pulled[i - 1]);
      if (before) withGates.push(before);
      withGates.push(here);
      const after = gate(pulled[i + 1]);
      if (after) withGates.push(after);
    }

    // Rounded corners at plain points.
    const result: BankRoutePoint[] = [];
    const maxRadius = this.spacing * CORNER_MAX_SPACINGS;
    for (let i = 0; i < withGates.length; i++) {
      const { p, cell, kind } = withGates[i];
      const prev = withGates[i - 1],
        next = withGates[i + 1];
      if (!prev || !next || (kind !== "node" && kind !== "pass" && kind !== "portal")) {
        result.push([p[0], p[1], cell]);
        continue;
      }
      const la = Math.hypot(p[0] - prev.p[0], p[1] - prev.p[1]),
        lb = Math.hypot(next.p[0] - p[0], next.p[1] - p[1]);
      const r = Math.min(maxRadius, CORNER_LEG_SHARE * Math.min(la, lb));
      if (!(r > 0) || !(la > 0) || !(lb > 0)) {
        result.push([p[0], p[1], cell]);
        continue;
      }
      const start: Point = [p[0] + ((prev.p[0] - p[0]) * r) / la, p[1] + ((prev.p[1] - p[1]) * r) / la];
      const end: Point = [p[0] + ((next.p[0] - p[0]) * r) / lb, p[1] + ((next.p[1] - p[1]) * r) / lb];
      const curve: Point[] = [start];
      for (let k = 1; k <= CORNER_SAMPLES; k++) {
        const t = k / (CORNER_SAMPLES + 1),
          u = 1 - t;
        curve.push([
          u * u * start[0] + 2 * u * t * p[0] + t * t * end[0],
          u * u * start[1] + 2 * u * t * p[1] + t * t * end[1]
        ]);
      }
      curve.push(end);
      let clear = true;
      for (let k = 1; k < curve.length && clear; k++) clear = this.legClear(curve[k - 1], curve[k]);
      if (!clear) {
        result.push([p[0], p[1], cell]);
        continue;
      }
      for (const q of curve) result.push([q[0], q[1], cell]);
    }
    return result;
  }

  /**
   * Interior points of a line from `a` to `b` on the dry land of one bank, found on a lattice of
   * grid steps around the two points and pulled straight, when it is shorter than `length` by
   * DETOUR_RATIO at least. Null otherwise. Only tried for a way round longer than DETOUR_RATIO
   * times the straight line, and within SHORTCUT_MAX_SPACINGS.
   */
  private shortcut(a: Point, b: Point, length: number): Point[] | null {
    const straight = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(straight > 0) || length < straight * DETOUR_RATIO || straight > this.spacing * SHORTCUT_MAX_SPACINGS)
      return null;
    // Finer than the cell grid: a shore path may be narrow.
    const step = Math.min(this.step, straight / SHORTCUT_STEPS);
    const pad = Math.max(straight / 2, step * 2);
    const x0 = Math.min(a[0], b[0]) - pad,
      y0 = Math.min(a[1], b[1]) - pad;
    const cols = Math.ceil((Math.max(a[0], b[0]) + pad - x0) / step) + 1,
      rows = Math.ceil((Math.max(a[1], b[1]) + pad - y0) / step) + 1;
    if (cols * rows > SHORTCUT_MAX_POINTS) return null;
    const at = (index: number): Point => [x0 + (index % cols) * step, y0 + Math.floor(index / cols) * step];
    const margin = WATER_MARGIN_METERS / this.metersPerMapUnit;
    const usable = new Int8Array(cols * rows); // 0 unknown, 1 yes, -1 no
    const ok = (index: number) => {
      if (!usable[index]) {
        const q = at(index);
        usable[index] = this.land.onLand(q[0], q[1]) && this.waterClearance(q, step) > margin ? 1 : -1;
      }
      return usable[index] > 0;
    };
    // Lattice points a fixed point reaches directly.
    const reach = (p: Point) => {
      const col = Math.round((p[0] - x0) / step),
        row = Math.round((p[1] - y0) / step);
      const found: number[] = [];
      for (let r = row - 2; r <= row + 2; r++)
        for (let c = col - 2; c <= col + 2; c++) {
          if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
          const index = r * cols + c;
          if (ok(index) && this.legClear(p, at(index))) found.push(index);
        }
      return found;
    };
    const starts = reach(a),
      goals = new Set(reach(b));
    if (!starts.length || !goals.size) return null;
    // A* over the lattice (8 neighbours), edges clear of rivers and on the drawn land.
    const cost = new Float64Array(cols * rows).fill(Infinity);
    const from = new Int32Array(cols * rows).fill(-1);
    const open: { index: number; f: number }[] = [];
    const push = (index: number, g: number, prev: number) => {
      if (g >= cost[index]) return;
      cost[index] = g;
      from[index] = prev;
      const q = at(index);
      open.push({ index, f: g + Math.hypot(b[0] - q[0], b[1] - q[1]) });
    };
    for (const index of starts) {
      const q = at(index);
      push(index, Math.hypot(q[0] - a[0], q[1] - a[1]), -1);
    }
    let goal = -1;
    const closed = new Uint8Array(cols * rows);
    while (open.length) {
      let best = 0;
      for (let k = 1; k < open.length; k++) if (open[k].f < open[best].f) best = k;
      const { index } = open[best];
      open[best] = open[open.length - 1];
      open.pop();
      if (closed[index]) continue;
      closed[index] = 1;
      const q = at(index);
      if (goals.has(index)) {
        goal = index;
        break;
      }
      // Already no shorter than the way round: give up.
      if (cost[index] + Math.hypot(b[0] - q[0], b[1] - q[1]) * DETOUR_RATIO > length) continue;
      const col = index % cols,
        row = Math.floor(index / cols);
      for (const [dc, dr] of LATTICE_NEIGHBOURS) {
        const c2 = col + dc,
          r2 = row + dr;
        if (c2 < 0 || r2 < 0 || c2 >= cols || r2 >= rows) continue;
        const next = r2 * cols + c2;
        if (closed[next] || !ok(next)) continue;
        const g = cost[index] + Math.hypot(dc, dr) * step;
        if (g >= cost[next]) continue;
        if (!this.legClear(q, at(next))) continue;
        push(next, g, index);
      }
    }
    if (goal < 0) return null;
    const chain: Point[] = [];
    for (let index = goal; index !== -1; index = from[index]) chain.unshift(at(index));
    // Pull straight from each kept point to the farthest point it sees.
    const line = [a, ...chain, b];
    const pulled: Point[] = [];
    for (let i = 0; i < line.length - 1; ) {
      let to = line.length - 1;
      while (to > i + 1 && !this.legClear(line[i], line[to])) to--;
      if (to < line.length - 1) pulled.push(line[to]);
      i = to;
    }
    let total = 0;
    const full = [a, ...pulled, b];
    for (let k = 1; k < full.length; k++) total += Math.hypot(full[k][0] - full[k - 1][0], full[k][1] - full[k - 1][1]);
    return total * DETOUR_RATIO <= length ? pulled : null;
  }

  /**
   * A crossing's approach `from` → `end`, cut short where the road turns off to `target`: the
   * point of the approach beside `target`, kept a margin past the river water and a clear leg
   * from `target`. Null when `target` is not beside the approach.
   */
  private shortenApproach(from: Point, end: Point, target: Point): Point | null {
    const length = Math.hypot(end[0] - from[0], end[1] - from[1]);
    if (!(length > 0)) return null;
    const dir: Point = [(end[0] - from[0]) / length, (end[1] - from[1]) / length];
    const t = (target[0] - from[0]) * dir[0] + (target[1] - from[1]) * dir[1];
    if (!(t < length)) return null;
    // Walk back from the end of the approach toward the target's projection while the point is dry.
    const margin = WATER_MARGIN_METERS / this.metersPerMapUnit;
    const steps = Math.max(1, Math.ceil((length - Math.max(t, 0)) / (this.step / 4)));
    let best: Point | null = null;
    for (let k = steps; k >= 1; k--) {
      const along = Math.max(t, 0) + ((length - Math.max(t, 0)) * (steps - k)) / steps;
      const q: Point = [from[0] + dir[0] * along, from[1] + dir[1] * along];
      if (this.waterClearance(q, this.step) <= margin) continue;
      if (this.crosses(q, end)) continue;
      if (!this.legClear(q, target)) continue;
      best = q;
      break;
    }
    return best;
  }

  // --- rivers ---

  private buildSeparators(): void {
    const { pack } = this.world;
    for (const river of pack.rivers ?? []) {
      if (
        !river ||
        river.cells.length < 2 ||
        !Number.isFinite(river.widthFactor) ||
        !Number.isFinite(river.sourceWidth)
      )
        continue;
      const meandered = Rivers.addMeandering(
        river.cells,
        river.points?.length === river.cells.length ? river.points : null
      );
      const { points, cubics, end } = riverCenterline(this.world, river, meandered, undefined, 1, false);
      if (points.length < 2) continue;
      const banks = Rivers.getRiverBanks(points, river.widthFactor, river.sourceWidth);
      const curved = cubics && cubics.length === points.length - 1;
      for (let i = 0; i < points.length - 1; i++) {
        const far =
          end && i === points.length - 2
            ? banks.widths[i] + (banks.widths[i + 1] - banks.widths[i]) * end.arcFraction
            : banks.widths[i + 1];
        const count = curved ? CENTRELINE_SAMPLES : 1;
        let previous: { p: Point; half: number } | null = null;
        for (let k = 0; k <= count; k++) {
          const t = k / count;
          const p: Point = curved
            ? (evaluateRiverCubic(cubics![i], t).point as Point)
            : [
                points[i][0] + (points[i + 1][0] - points[i][0]) * t,
                points[i][1] + (points[i + 1][1] - points[i][1]) * t
              ];
          const half = Rivers.getWidth((banks.widths[i] + t * (far - banks.widths[i])) / 2) / 2;
          if (previous && (previous.half > 0 || half > 0))
            this.addSeparator({
              ax: previous.p[0],
              ay: previous.p[1],
              bx: p[0],
              by: p[1],
              half: (previous.half + half) / 2,
              river: river.i
            });
          previous = { p, half };
        }
      }
    }
  }

  private addSeparator(s: Separator): void {
    const id = this.separators.length;
    this.maxHalf = Math.max(this.maxHalf, s.half);
    this.separators.push(s);
    const size = this.bucketSize;
    const x0 = Math.floor(Math.min(s.ax, s.bx) / size),
      x1 = Math.floor(Math.max(s.ax, s.bx) / size),
      y0 = Math.floor(Math.min(s.ay, s.by) / size),
      y1 = Math.floor(Math.max(s.ay, s.by) / size);
    for (let gx = x0; gx <= x1; gx++)
      for (let gy = y0; gy <= y1; gy++) {
        const key = this.bucketKey(gx, gy);
        const list = this.buckets.get(key);
        if (list) list.push(id);
        else this.buckets.set(key, [id]);
      }
  }

  private bucketKey(gx: number, gy: number): number {
    return (gy + 1) * this.bucketCols + (gx + 1);
  }

  /** Separators whose buckets meet the box (some lie outside it). */
  private near(minX: number, minY: number, maxX: number, maxY: number, visit: (s: Separator) => unknown): void {
    const size = this.bucketSize;
    this.stampValue++;
    for (let gx = Math.floor(minX / size); gx <= Math.floor(maxX / size); gx++)
      for (let gy = Math.floor(minY / size); gy <= Math.floor(maxY / size); gy++) {
        const list = this.buckets.get(this.bucketKey(gx, gy));
        if (!list) continue;
        for (const id of list) {
          if (this.stamp[id] === this.stampValue) continue;
          this.stamp[id] = this.stampValue;
          if (visit(this.separators[id]) === true) return;
        }
      }
  }

  /** The rivers a segment crosses (each crossing of a centreline piece counts). */
  private crossings(p: Point, q: Point): Separator[] {
    const hits: Separator[] = [];
    this.near(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]), s => {
      if (segmentsCross(p, q, [s.ax, s.ay], [s.bx, s.by])) hits.push(s);
    });
    return hits;
  }

  /** True when the segment crosses a river centreline. */
  crosses(p: Point, q: Point): boolean {
    // Asked hundreds of thousands of times per map: walks the buckets itself, without allocating.
    const { boxes, bucketSize: size } = this;
    const minX = Math.min(p[0], q[0]),
      minY = Math.min(p[1], q[1]),
      maxX = Math.max(p[0], q[0]),
      maxY = Math.max(p[1], q[1]);
    const gx1 = Math.floor(maxX / size),
      gy1 = Math.floor(maxY / size);
    for (let gx = Math.floor(minX / size); gx <= gx1; gx++)
      for (let gy = Math.floor(minY / size); gy <= gy1; gy++) {
        const list = this.buckets.get(this.bucketKey(gx, gy));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const box = list[k] * 4;
          if (boxes[box] > maxX || boxes[box + 2] < minX || boxes[box + 1] > maxY || boxes[box + 3] < minY) continue;
          const s = this.separators[list[k]];
          if (segmentsCross(p, q, [s.ax, s.ay], [s.bx, s.by])) return true;
        }
      }
    return false;
  }

  /** True when a road leg stays on dry land: it crosses no centreline and keeps off the physical water. */
  legClear(p: Point, q: Point): boolean {
    const margin = WATER_MARGIN_METERS / this.metersPerMapUnit;
    const reach = this.maxHalf + margin;
    // A town standing in the water (its river site was not found) is reached from its own water's edge.
    const wet = [this.wetTowns.get(`${p[0]},${p[1]}`), this.wetTowns.get(`${q[0]},${q[1]}`)]
      .map((r, k) => (r ? { at: k ? q : p, r } : null))
      .filter(e => e !== null);
    let clear = true;
    const minX = Math.min(p[0], q[0]),
      minY = Math.min(p[1], q[1]),
      maxX = Math.max(p[0], q[0]),
      maxY = Math.max(p[1], q[1]);
    this.near(minX - reach, minY - reach, maxX + reach, maxY + reach, s => {
      // Farther than its own reach along one axis: neither crossed nor too close.
      const own = (s.half + margin) * REJECT_SLACK;
      if (
        (s.ax > maxX + own && s.bx > maxX + own) ||
        (s.ax < minX - own && s.bx < minX - own) ||
        (s.ay > maxY + own && s.by > maxY + own) ||
        (s.ay < minY - own && s.by < minY - own)
      )
        return;
      const a: Point = [s.ax, s.ay],
        b: Point = [s.bx, s.by];
      if (wet.some(e => pointSegmentDistance(e!.at, a, b) < e!.r)) return;
      if (segmentsCross(p, q, a, b) || segmentDistance(p, q, a, b) <= s.half + margin) {
        clear = false;
        return true;
      }
    });
    return clear && this.onDrawnLand(p, q);
  }

  /** True when a leg stays on the drawn land (off the drawn sea and lakes) outside its towns' ground. */
  private onDrawnLand(p: Point, q: Point): boolean {
    const key =
      p[0] < q[0] || (p[0] === q[0] && p[1] <= q[1])
        ? `${p[0]},${p[1]},${q[0]},${q[1]}`
        : `${q[0]},${q[1]},${p[0]},${p[1]}`;
    let clear = this.drawnLandCache.get(key);
    if (clear === undefined) {
      clear = this.legOnDrawnLand(p, q);
      this.drawnLandCache.set(key, clear);
    }
    return clear;
  }

  private legOnDrawnLand(p: Point, q: Point): boolean {
    const grounds = [
      [p, this.townGround.get(`${p[0]},${p[1]}`) ?? 0],
      [q, this.townGround.get(`${q[0]},${q[1]}`) ?? 0]
    ] as const;
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    // Pieces of half a grid step. A piece whose cell is deep land lies in that cell or a neighbour,
    // all land with land around them: the drawn land is the cell there. Other pieces are tested
    // against the drawn coast and lake shores around them; a piece on a town's ground is sampled
    // so the ground can be left out.
    const pieces = Math.max(1, Math.ceil(length / (this.step / 2)));
    const fine = Math.max(1, Math.ceil((length * this.metersPerMapUnit) / DRAWN_LAND_SAMPLE_METERS / pieces));
    const at = (t: number): Point => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const pieceLength = length / pieces;
    for (let piece = 0; piece < pieces; piece++) {
      const a = at(piece / pieces),
        b = at((piece + 1) / pieces);
      const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const cell = this.land.cellOf(middle[0], middle[1]);
      if (cell !== undefined && this.deepLand[cell]) continue;
      const onGround = grounds.some(
        ([c, r]) => r > 0 && Math.hypot(middle[0] - c[0], middle[1] - c[1]) <= r + pieceLength / 2
      );
      if (!onGround) {
        if (!this.land.segmentOnLand(a, b)) return false;
        continue;
      }
      for (let k = 0; k <= fine; k++) {
        const [x, y] = at((piece + k / fine) / pieces);
        if (grounds.some(([c, r]) => r > 0 && Math.hypot(x - c[0], y - c[1]) <= r)) continue;
        if (!this.land.onLand(x, y)) return false;
      }
    }
    return true;
  }

  /**
   * For a town point off the drawn land (a shore town past the drawn coast): the distance to the
   * nearest drawn land (within SHORE_SEARCH_METERS), plus one sampling step, so its roads can
   * reach the land. Else 0.
   */
  private shoreDistance(p: Point): number {
    if (this.land.onLand(p[0], p[1])) return 0;
    const unit = DRAWN_LAND_SAMPLE_METERS / this.metersPerMapUnit;
    const reach = Math.min(this.spacing, SHORE_SEARCH_METERS / this.metersPerMapUnit);
    for (let r = unit; r <= reach; r += unit) {
      const count = Math.max(8, Math.ceil((2 * Math.PI * r) / unit));
      for (let k = 0; k < count; k++) {
        const angle = (2 * Math.PI * k) / count;
        if (this.land.onLand(p[0] + Math.cos(angle) * r, p[1] + Math.sin(angle) * r)) return r + unit;
      }
    }
    return 0;
  }

  /** For a point in (or at the margin of) river water: a radius past that water's edge, else 0. */
  private wetRadius(p: Point, margin: number): number {
    let radius = 0;
    this.near(
      p[0] - this.maxHalf - margin,
      p[1] - this.maxHalf - margin,
      p[0] + this.maxHalf + margin,
      p[1] + this.maxHalf + margin,
      s => {
        if (pointSegmentDistance(p, [s.ax, s.ay], [s.bx, s.by]) <= s.half + margin)
          radius = Math.max(radius, 4 * s.half + margin);
      }
    );
    return radius;
  }

  /** Distance from a point to the nearest physical river water (map units), searched up to `within`. */
  private waterClearance(p: Point, within: number): number {
    // As hot as `crosses`. A separator listed in two buckets is only measured twice.
    const { boxes, bucketSize: size } = this;
    const x = p[0],
      y = p[1];
    const gx1 = Math.floor((x + within) / size),
      gy1 = Math.floor((y + within) / size);
    let best = Infinity;
    for (let gx = Math.floor((x - within) / size); gx <= gx1; gx++)
      for (let gy = Math.floor((y - within) / size); gy <= gy1; gy++) {
        const list = this.buckets.get(this.bucketKey(gx, gy));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const s = this.separators[list[k]];
          // The box is no farther than the segment: skip it when even the box cannot beat `best`.
          const reach = best + s.half;
          if (reach < 0) continue;
          const box = list[k] * 4;
          const gapX = Math.max(boxes[box] - x, x - boxes[box + 2], 0),
            gapY = Math.max(boxes[box + 1] - y, y - boxes[box + 3], 0);
          if (gapX * gapX + gapY * gapY > reach * reach * REJECT_SLACK) continue;
          const d = pointSegmentDistance(p, [s.ax, s.ay], [s.bx, s.by]) - s.half;
          if (d < best) best = d;
        }
      }
    return best;
  }

  // --- cell parts ---

  private ring(cell: number): Point[] {
    const { cells, vertices } = this.world.pack;
    return (cells.v[cell] ?? []).map(v => vertices.p[v] as Point).filter(Boolean);
  }

  private lattice(grid: CellGrid, index: number): Point {
    const col = index % grid.cols,
      row = Math.floor(index / grid.cols);
    return [grid.x0 + col * this.step, grid.y0 + row * this.step];
  }

  private buildGrid(cell: number): CellGrid | null {
    const ring = this.ring(cell);
    if (ring.length < 3) return null;
    const xs = ring.map(p => p[0]),
      ys = ring.map(p => p[1]);
    const step = this.step;
    const x0 = Math.floor(Math.min(...xs) / step) * step,
      y0 = Math.floor(Math.min(...ys) / step) * step;
    const cols = Math.floor((Math.max(...xs) - x0) / step) + 2,
      rows = Math.floor((Math.max(...ys) - y0) / step) + 2;
    const grid: CellGrid = {
      cell,
      x0,
      y0,
      cols,
      rows,
      part: new Int32Array(cols * rows).fill(-1),
      nodes: [],
      members: []
    };
    const { cells } = this.world.pack;
    const inland = (cells.c[cell] ?? []).every(c => cells.h[c] >= 20);
    const present = new Uint8Array(cols * rows);
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        const q = this.lattice(grid, index);
        if (!insideRing(q, ring) || this.waterClearance(q, step) <= 0) continue;
        if (!inland && !this.land.onLand(q[0], q[1])) continue;
        present[index] = 1;
      }
    // Union-find over lattice neighbours joined by a segment that crosses no river.
    const parent = Int32Array.from({ length: cols * rows }, (_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        if (!present[index]) continue;
        for (const [dc, dr] of LATTICE_STEPS) {
          const c2 = col + dc,
            r2 = row + dr;
          if (c2 < 0 || c2 >= cols || r2 >= rows) continue;
          const other = r2 * cols + c2;
          if (!present[other] || this.crosses(this.lattice(grid, index), this.lattice(grid, other))) continue;
          parent[find(index)] = find(other);
        }
      }
    const groups = new Map<number, number[]>();
    for (let index = 0; index < cols * rows; index++) {
      if (!present[index]) continue;
      const root = find(index);
      const list = groups.get(root);
      if (list) list.push(index);
      else groups.set(root, [index]);
    }
    const parts = [...groups.values()].filter(list => list.length >= MIN_PART_POINTS);
    if (!parts.length) return null;
    // Part 0 keeps the cell id: the part of the cell's town, else the largest.
    const town = this.world.pack.burgs[cells.burg[cell]];
    const holdsTown = (list: number[]) => {
      if (!town?.i || town.removed) return false;
      let best = Infinity,
        found = false;
      for (const index of list) {
        const q = this.lattice(grid, index);
        const d = Math.hypot(q[0] - town.x, q[1] - town.y);
        if (d < best && !this.crosses(q, [town.x, town.y])) [best, found] = [d, true];
      }
      return found ? best : false;
    };
    parts.sort((a, b) => b.length - a.length || a[0] - b[0]);
    if (town?.i) {
      let bestPart = -1,
        bestDistance = Infinity;
      parts.forEach((list, k) => {
        const d = holdsTown(list);
        if (d !== false && d < bestDistance) [bestPart, bestDistance] = [k, d];
      });
      if (bestPart > 0) parts.unshift(...parts.splice(bestPart, 1));
    }
    parts.forEach((list, part) => {
      for (const index of list) grid.part[index] = part;
    });
    grid.members = parts;
    return grid;
  }

  /** The part of `grid` a point is on: the part of the nearest lattice point it reaches without a crossing. */
  private partAt(grid: CellGrid, q: Point): number | null {
    const col = Math.round((q[0] - grid.x0) / this.step),
      row = Math.round((q[1] - grid.y0) / this.step);
    for (const reach of [2, 4]) {
      const candidates: { index: number; d: number }[] = [];
      for (let r = row - reach; r <= row + reach; r++)
        for (let c = col - reach; c <= col + reach; c++) {
          if (r < 0 || c < 0 || r >= grid.rows || c >= grid.cols) continue;
          const index = r * grid.cols + c;
          if (grid.part[index] < 0) continue;
          const p = this.lattice(grid, index);
          candidates.push({ index, d: Math.hypot(p[0] - q[0], p[1] - q[1]) });
        }
      candidates.sort((a, b) => a.d - b.d);
      for (const { index } of candidates) if (!this.crosses(q, this.lattice(grid, index))) return grid.part[index];
    }
    return null;
  }

  private nodeAt(cell: number, q: Point): number | null {
    const grid = this.grids.get(cell);
    if (!grid) return cell;
    const part = this.partAt(grid, q);
    return part === null ? null : grid.nodes[part];
  }

  /** Node pairs joined across the shared edge of two neighbouring land cells, with their portals. */
  private portalsBetween(a: number, b: number): [number, number, Point][] {
    const { cells, vertices } = this.world.pack;
    const common = (cells.v[a] ?? []).filter(v => vertices.c[v]?.includes(b));
    if (common.length < 2) return [];
    const p0 = vertices.p[common[0]] as Point,
      p1 = vertices.p[common[1]] as Point;
    const length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const count = Math.max(3, Math.ceil(length / this.step));
    const byPair = new Map<string, { a: number; b: number; samples: Point[] }>();
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const q: Point = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
      if (this.waterClearance(q, this.step) <= WATER_MARGIN_METERS / this.metersPerMapUnit) continue;
      if (!this.land.onLand(q[0], q[1])) continue;
      const na = this.nodeAt(a, q),
        nb = this.nodeAt(b, q);
      if (na === null || nb === null) continue;
      const key = `${na}|${nb}`;
      const entry = byPair.get(key);
      if (entry) entry.samples.push(q);
      else byPair.set(key, { a: na, b: nb, samples: [q] });
    }
    return [...byPair.values()].map(({ a, b, samples }) => [a, b, samples[Math.floor(samples.length / 2)]]);
  }

  /** Straight crossings at right angles to the centreline between the parts of a divided cell. */
  private addCrossings(grid: CellGrid, link: (a: number, b: number) => void): void {
    const { pack } = this.world;
    const ring = this.ring(grid.cell);
    // Sites are tried nearest first: to the cell's town (the bridge of a river town is at the town,
    // its roads need not cross elsewhere and come back), else to the cell's centre.
    const town = pack.burgs[pack.cells.burg[grid.cell]];
    const centre = town?.i && !town.removed ? [town.x, town.y] : pack.cells.p[grid.cell];
    const xs = ring.map(p => p[0]),
      ys = ring.map(p => p[1]);
    const sites: { s: Separator; x: Point; d: number }[] = [];
    this.near(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), s => {
      if (!(s.half > 0)) return;
      const x: Point = [(s.ax + s.bx) / 2, (s.ay + s.by) / 2];
      if (insideRing(x, ring)) sites.push({ s, x, d: Math.hypot(x[0] - centre[0], x[1] - centre[1]) });
    });
    sites.sort((a, b) => a.d - b.d);
    const tried = new Map<string, number>();
    const done = new Set<string>();
    const river = (id: number) => pack.rivers.find(r => r.i === id);
    for (const { s, x } of sites) {
      const length = Math.hypot(s.bx - s.ax, s.by - s.ay);
      if (!(length > 0)) continue;
      const normal: Point = [-(s.by - s.ay) / length, (s.bx - s.ax) / length];
      const widthMeters = 2 * s.half * this.metersPerMapUnit;
      const reach = s.half + Math.max(BRIDGE_APPROACH_METERS / this.metersPerMapUnit, 4 * s.half);
      const ea: Point = [x[0] + normal[0] * reach, x[1] + normal[1] * reach];
      const eb: Point = [x[0] - normal[0] * reach, x[1] - normal[1] * reach];
      if (!insideRing(ea, ring) || !insideRing(eb, ring)) continue;
      if (this.waterClearance(ea, reach) <= 0 || this.waterClearance(eb, reach) <= 0) continue;
      if (!this.land.onLand(ea[0], ea[1]) || !this.land.onLand(eb[0], eb[1])) continue;
      const hits = this.crossings(ea, eb);
      if (hits.length !== 1 || hits[0].river !== s.river) continue;
      const na = this.nodeAt(grid.cell, ea),
        nb = this.nodeAt(grid.cell, eb);
      if (na === null || nb === null || na === nb) continue;
      const key = na < nb ? `${na}|${nb}` : `${nb}|${na}`;
      if (done.has(key)) continue;
      const attempts = (tried.get(key) ?? 0) + 1;
      tried.set(key, attempts);
      if (attempts > MAX_CROSSING_SITES) continue;
      const plan = planRiverCrossing({
        widthMeters,
        depthMeters: river(s.river)?.cellHydrology?.[grid.cell]?.waterDepth,
        period: this.world.options.historicalPeriod,
        technology: this.world.options.riverBridgeTechnology,
        vessel: crossingVessel(this.world, grid.cell)
      });
      done.add(key);
      if (plan.kind === "none") continue;
      const legs =
        Math.hypot(ea[0] - eb[0], ea[1] - eb[1]) +
        Math.hypot(this.point(na)[0] - ea[0], this.point(na)[1] - ea[1]) +
        Math.hypot(this.point(nb)[0] - eb[0], this.point(nb)[1] - eb[1]);
      const cost = legs * 3 + CROSSING_STEPS[plan.kind] * 3 * this.spacing;
      this.crossingEdges.set(`${na}|${nb}`, { from: ea, to: eb, river: s.river, plan, cost });
      this.crossingEdges.set(`${nb}|${na}`, { from: eb, to: ea, river: s.river, plan, cost });
      this.record.crossings[plan.kind] = (this.record.crossings[plan.kind] ?? 0) + 1;
      link(na, nb);
    }
    // Pairs of parts that meet a river but got no crossing.
    for (const key of tried.keys()) if (!this.crossingEdges.has(key)) this.record.unbridgeable++;
  }

  // --- legs ---

  /**
   * Interior points of the road from one node to a neighbouring node (between their points), or
   * null when no leg stays on its bank. A crossing edge's interior is its two abutments and legs.
   */
  private legs(from: number, to: number): Point[] | null {
    const key = `${from}>${to}`;
    if (this.legCache.has(key)) return this.legCache.get(key)!;
    let result: Point[] | null;
    const a = this.point(from),
      b = this.point(to);
    const cellA = this.cellOf(from),
      cellB = this.cellOf(to);
    if (cellA === cellB) {
      const crossing = this.crossing(from, to);
      const head = crossing && this.inCellLeg(cellA, a, crossing.from);
      const tail = crossing && this.inCellLeg(cellA, crossing.to, b);
      result = crossing && head && tail ? [...head, crossing.from, crossing.to, ...tail] : null;
    } else if (this.legClear(a, b)) result = [];
    else {
      const portal = this.portals.get(`${from}|${to}`);
      const head = portal && this.inCellLeg(cellA, a, portal);
      const tail = portal && this.inCellLeg(cellB, portal, b);
      result = portal && head && tail ? [...head, portal, ...tail] : null;
    }
    if (!result) this.record.blockedEdges++;
    this.legCache.set(key, result);
    return result;
  }

  /** Points between two points of one part of a cell: none when the straight leg is clear, else a grid path. */
  private inCellLeg(cell: number, p: Point, q: Point): Point[] | null {
    if (this.legClear(p, q)) return [];
    const grid = this.grids.get(cell);
    if (!grid) return null;
    const start = this.nearestReachable(grid, p),
      goal = this.nearestReachable(grid, q);
    if (start === null || goal === null || grid.part[start] !== grid.part[goal]) return null;
    // Breadth-first search on the part's lattice.
    const from = new Map<number, number>([[start, -1]]);
    const queue = [start];
    let found = start === goal;
    for (let head = 0; head < queue.length && !found && head < MAX_GRID_SEARCH; head++) {
      const index = queue[head];
      const col: number = index % grid.cols,
        row = Math.floor(index / grid.cols);
      for (const [dc, dr] of LATTICE_NEIGHBOURS) {
        const c2: number = col + dc,
          r2 = row + dr;
        if (c2 < 0 || r2 < 0 || c2 >= grid.cols || r2 >= grid.rows) continue;
        const other = r2 * grid.cols + c2;
        if (from.has(other) || grid.part[other] !== grid.part[start]) continue;
        const here = this.lattice(grid, index),
          there = this.lattice(grid, other);
        if (this.crosses(here, there) || !this.onDrawnLand(here, there)) continue;
        from.set(other, index);
        if (other === goal) {
          found = true;
          break;
        }
        queue.push(other);
      }
    }
    if (!found) return null;
    const chain: Point[] = [];
    for (let index = goal; index !== -1; index = from.get(index)!) chain.unshift(this.lattice(grid, index));
    // Pull straight: from each kept point, jump to the farthest point it sees.
    const line = [p, ...chain, q];
    const kept: Point[] = [];
    let at = 0;
    while (at < line.length - 1) {
      let to = line.length - 1;
      while (to > at + 1 && !this.legClear(line[at], line[to])) to--;
      if (to < line.length - 1) kept.push(line[to]);
      at = to;
    }
    this.record.gridLegs++;
    return kept;
  }

  private nearestReachable(grid: CellGrid, q: Point): number | null {
    const col = Math.round((q[0] - grid.x0) / this.step),
      row = Math.round((q[1] - grid.y0) / this.step);
    const candidates: { index: number; d: number }[] = [];
    for (let r = row - 3; r <= row + 3; r++)
      for (let c = col - 3; c <= col + 3; c++) {
        if (r < 0 || c < 0 || r >= grid.rows || c >= grid.cols) continue;
        const index = r * grid.cols + c;
        if (grid.part[index] < 0) continue;
        const p = this.lattice(grid, index);
        candidates.push({ index, d: Math.hypot(p[0] - q[0], p[1] - q[1]) });
      }
    candidates.sort((a, b) => a.d - b.d);
    // The hop from the point to its lattice point is kept as it is (it may be several km long on a
    // Province map): it must stay on the drawn land too.
    for (const { index } of candidates) {
      const l = this.lattice(grid, index);
      if (!this.crosses(q, l) && this.onDrawnLand(q, l)) return index;
    }
    return null;
  }

  private townAt(nodes: readonly number[], out: readonly { p: Point }[], index: number): Burg | undefined {
    const p = out[index].p;
    for (const node of nodes) {
      const town = this.nodeTown.get(node);
      if (town === undefined) continue;
      const burg = this.world.pack.burgs[town];
      if (burg && burg.x === p[0] && burg.y === p[1]) return burg;
    }
    return undefined;
  }
}

/** The vessel a crossing must let pass on a harbour-model map: sea ships never sail rivers (H5). */
export function crossingVessel(world: World, cell: number) {
  return world.pack.cells.fl[cell] >= MIN_NAVIGABLE_FLUX ? RIVER_CARGO_VESSEL : undefined;
}

/** Lattice steps checked once per pair (right, down-left, down, down-right). */
const LATTICE_STEPS: [number, number][] = [
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1]
];
const LATTICE_NEIGHBOURS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1]
];

function insideRing(p: readonly number[], ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function orientation(a: readonly number[], b: readonly number[], c: readonly number[]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Factor on a distance bound used to skip work, so rounding never skips a separator the exact test would keep. */
const REJECT_SLACK = 1 + 1e-9;

/** True when `w`, a point on the line through u–v, lies within the segment. */
function withinSegment(u: readonly number[], v: readonly number[], w: readonly number[]): boolean {
  return (
    Math.min(u[0], v[0]) <= w[0] &&
    w[0] <= Math.max(u[0], v[0]) &&
    Math.min(u[1], v[1]) <= w[1] &&
    w[1] <= Math.max(u[1], v[1])
  );
}

/** Proper or touching intersection of two segments. */
export function segmentsCross(p: Point, q: Point, a: Point, b: Point): boolean {
  const d1 = orientation(a, b, p),
    d2 = orientation(a, b, q),
    d3 = orientation(p, q, a),
    d4 = orientation(p, q, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  if (d1 === 0 && withinSegment(a, b, p)) return true;
  if (d2 === 0 && withinSegment(a, b, q)) return true;
  if (d3 === 0 && withinSegment(p, q, a)) return true;
  if (d4 === 0 && withinSegment(p, q, b)) return true;
  return false;
}

function segmentDistance(p: Point, q: Point, a: Point, b: Point): number {
  if (segmentsCross(p, q, a, b)) return 0;
  return Math.min(
    pointSegmentDistance(p, a, b),
    pointSegmentDistance(q, a, b),
    pointSegmentDistance(a, p, q),
    pointSegmentDistance(b, p, q)
  );
}

function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}
