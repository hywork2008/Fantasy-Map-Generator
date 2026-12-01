/**
 * Read-only harbour diagnostics (docs/plan/fmg-harbour-model.md §7, stage H0).
 *
 * Measures the current map against the harbour-model invariants H1–H10 before any of the
 * model is built: where towns sit relative to their cell, whether each port flag has a
 * waterfront inside the CE band, where sea and river lanes run relative to the drawn coast,
 * whether land roads still meet their towns, and whether bridges stand on physical river water.
 * Nothing is written back. Shared by the simulation channel server (`/diagnostics/harbours`),
 * River-Port Lab (`include: ["harbours"]`) and `scripts/harbourDiagnostics.mts`.
 */
import { quadtree } from "d3";
import type { WorldContext } from "../context/worldContext";
import type { Burg, Route } from "../types/models";
import type { HarbourQuayScope } from "../types/WorldState";
import { BRIDGE_SKEW_MAX_DEGREES } from "../utils/bridgeSkewPolicy";
import {
  drawnFeatureShape,
  type FractalizedShape,
  sampleCatmullRomPolyline,
  sampleCoastlineShape
} from "../utils/coastlineFractal";
import { harbourQuayScope } from "../utils/harbourQuayScope";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { pointInWater } from "./riverPhysicalGeometry";
import { routeRenderPoints } from "./routeRenderGeometry";
import { SettlementGeometrySession } from "./settlementGeometrySession";
import { siteWithinHomeCell } from "./settlementSiteBounds";
import {
  burgCityRadiusMeters,
  drawnShoreNearBurg,
  WATERFRONT_SHORE_GAP_METERS,
  waterfrontIssues
} from "./waterfrontSettlement";

type Point = [number, number];
type World = Readonly<WorldContext>;
type Shapes = Map<number, FractalizedShape | null>;

/** Sea-lane sampling step along the drawn (Catmull-Rom) lane. */
const LANE_SAMPLE_METERS = 50;
/** Land a lane may cross outside its end towns before it counts (sampling and curve slack). */
const LANE_LAND_TOLERANCE_METERS = 100;
/** A lane's last leg turning back by more than this toward its town is a fold-back. */
const FOLD_BACK_DEGREES = 90;
/** A land-route end farther than this beyond the town radius does not reach the town. */
const ROUTE_END_SLACK_METERS = 50;
/** Two route points closer than this are one junction. */
const JUNCTION_METERS = 1;

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function insideRing(p: readonly number[], ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

const cellPolygon = (world: World, cellId: number): Point[] =>
  (world.pack.cells.v[cellId] ?? []).map(v => world.pack.vertices.p[v] as Point);

/** The pack cell whose polygon holds the point: the hint, its neighbours, then a full scan. */
export function cellAtPoint(world: World, x: number, y: number, hint: number): number | null {
  const { cells } = world.pack;
  for (const id of [hint, ...(cells.c[hint] ?? [])]) if (insideRing([x, y], cellPolygon(world, id))) return id;
  for (let id = 0; id < cells.i.length; id++) if (insideRing([x, y], cellPolygon(world, id))) return id;
  return null;
}

const liveBurgs = (world: World) => world.pack.burgs.filter((b): b is Burg => Boolean(b?.i) && !b.removed);

/** River heading at a crossing cell, from the neighbouring cells on the river path (approximate). */
function riverHeading(world: World, riverId: number, cellId: number): Point | null {
  const river = world.pack.rivers.find(r => r.i === riverId);
  const path = river?.cells ?? [];
  const at = path.indexOf(cellId);
  if (at < 0) return null;
  const { p } = world.pack.cells;
  // A river path may start or end off the map (cell -1): fall back to the crossing cell itself.
  const a = p[path[Math.max(0, at - 1)]] ?? p[cellId],
    b = p[path[Math.min(path.length - 1, at + 1)]] ?? p[cellId];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return length ? [(b[0] - a[0]) / length, (b[1] - a[1]) / length] : null;
}

function routeHeadingAt(route: Route, point: readonly number[]): Point | null {
  let best: Point | null = null,
    bestDistance = Infinity;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1],
      b = route.points[i];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length ** 2));
    const d = Math.hypot(point[0] - (a[0] + dx * t), point[1] - (a[1] + dy * t));
    if (d < bestDistance) [best, bestDistance] = [[dx / length, dy / length], d];
  }
  return best;
}

/** Skew screening and drawn-coast position of each planned river crossing of a route. */
export function routeCrossingChecks(
  world: World,
  route: Route,
  metersPerMapUnit: number,
  shapes: Shapes,
  /** Drawn-land test; the default samples the feature's coast around each crossing. */
  onLand?: (x: number, y: number) => boolean
) {
  return (route.riverCrossings ?? []).map(crossing => {
    const river = riverHeading(world, crossing.riverId, crossing.cellId);
    const road = routeHeadingAt(route, crossing.point);
    // Skew = angle between the road and the river normal (AGENTS.md: bridges cross at right angles).
    // The river heading comes from cell centres, not the meandered channel: a screening hint only;
    // /burgs/{id}/site carries the exact axis CE uses.
    const skew =
      river && road
        ? round((Math.asin(Math.min(1, Math.abs(river[0] * road[0] + river[1] * road[1]))) * 180) / Math.PI, 1)
        : null;
    let inSea = world.pack.cells.h[crossing.cellId] < 20;
    if (!inSea && onLand) inSea = !onLand(crossing.point[0], crossing.point[1]);
    else if (!inSea) {
      const shore = drawnShoreNearBurg(
        world,
        { cell: crossing.cellId, x: crossing.point[0], y: crossing.point[1] } as Burg,
        metersPerMapUnit,
        1e7,
        shapes
      );
      inSea = shore ? !shore.onLand(crossing.point) : false;
    }
    return {
      riverId: crossing.riverId,
      cellId: crossing.cellId,
      point: crossing.point,
      kind: crossing.plan?.kind ?? null,
      widthMeters: crossing.plan?.widthMeters ?? null,
      approxSkewDegrees: skew,
      skewOverMax: skew !== null && skew > BRIDGE_SKEW_MAX_DEGREES,
      inSea
    };
  });
}

/** World-wide settlement defects (docs/plan/estuary-port-pair-relocation.md §2). */
export function settlementDiagnostics(
  world: World,
  unit: string,
  minSeparationRadii = 2,
  shapes: Shapes = new Map(),
  onLand?: (x: number, y: number) => boolean
) {
  const { pack } = world;
  const metres = mapUnitMeters(world.distanceScale, unit);
  const burgs = liveBurgs(world);
  const radius = new Map(
    burgs.map(b => [b.i!, burgCityRadiusMeters(pack, b, world.populationRate, world.urbanization)])
  );
  const outsideHomeCell = burgs.flatMap(b => {
    const under = cellAtPoint(world, b.x, b.y, b.cell);
    if (under === b.cell) return [];
    // Same allowance as relocation (settlementSiteBounds.ts): R/2 into an empty land neighbour.
    const tolerated = siteWithinHomeCell(pack, b.cell, b.i, [b.x, b.y], radius.get(b.i!)! / metres);
    return [
      {
        burg: b.i,
        name: b.name,
        homeCell: b.cell,
        cellUnderBurg: under,
        underIsWater: under !== null && pack.cells.h[under] < 20,
        tolerated
      }
    ];
  });
  // FMG keeps one burg per cell; a pair whose towns sit closer than the neighbour spacing
  // FMG intended (here: a fraction of the original cell-centre distance) has been pulled together.
  const crowded: {
    burgs: [number, number];
    names: [string, string];
    cells: [number, number];
    distanceMeters: number;
    cellCenterDistanceMeters: number;
    ratioToCellSpacing: number;
  }[] = [];
  for (let a = 0; a < burgs.length; a++)
    for (let b = a + 1; b < burgs.length; b++) {
      const A = burgs[a],
        B = burgs[b];
      const d = Math.hypot(A.x - B.x, A.y - B.y);
      const pa = pack.cells.p[A.cell],
        pb = pack.cells.p[B.cell];
      const original = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      const minMeters = minSeparationRadii * (radius.get(A.i!)! + radius.get(B.i!)!);
      if (d < original * 0.5 || d * metres < minMeters)
        crowded.push({
          burgs: [A.i!, B.i!],
          names: [A.name ?? "", B.name ?? ""],
          cells: [A.cell, B.cell],
          distanceMeters: Math.round(d * metres),
          cellCenterDistanceMeters: Math.round(original * metres),
          ratioToCellSpacing: round(d / original, 3)
        });
    }
  const all = pack.routes.flatMap(route =>
    routeCrossingChecks(world, route, metres, shapes, onLand).map(c => ({ route: route.i, group: route.group, ...c }))
  );
  const crossings = all.filter(c => c.inSea);
  return {
    metersPerMapUnit: metres,
    counts: {
      burgs: burgs.length,
      outsideHomeCell: outsideHomeCell.filter(b => !b.tolerated).length,
      crowdedPairs: crowded.length,
      crossingsInSea: crossings.length,
      approxSkewOverMax: all.filter(c => c.skewOverMax).length
    },
    outsideHomeCell,
    crowdedPairs: crowded,
    crossingsInSea: crossings
  };
}

/**
 * Point-on-drawn-land test. Cells whose whole neighbourhood is land (or water) answer from the
 * heightmap; near a coast the drawn outline decides, sampled once per tile at metre tolerance.
 */
class DrawnLand {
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

type PortKind = "sea" | "lake" | "river";

/** The bank point of a placed river site: the footprint normal points away from the bank. */
function riverQuay(burg: Readonly<Burg>, metersPerMapUnit: number): Point | null {
  const placement = burg.riverPlacement;
  const f = placement?.footprintMeters;
  if (burg.riverSiteStatus?.status !== "placed" || f?.length !== 4 || placement?.bankDistanceMeters === undefined)
    return null;
  const side = Math.hypot(f[3][0] - f[0][0], f[3][1] - f[0][1]);
  if (!(side > 0)) return null;
  const normal: Point = [(f[3][0] - f[0][0]) / side, (f[3][1] - f[0][1]) / side];
  const d = placement.bankDistanceMeters;
  return [burg.x - (normal[0] * d) / metersPerMapUnit, burg.y - (normal[1] * d) / metersPerMapUnit];
}

function angleDegrees(a: Point, b: Point): number {
  const la = Math.hypot(a[0], a[1]),
    lb = Math.hypot(b[0], b[1]);
  if (!la || !lb) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (la * lb)))) * 180) / Math.PI;
}

export interface HarbourDiagnosticsOptions {
  /** Detail rows kept per metric (counts are always complete). Default 50. */
  detailLimit?: number;
  minSeparationRadii?: number;
  /** A prepared session is reused; otherwise one is prepared here. */
  session?: SettlementGeometrySession;
  /** H2 quay area; the map's `harbourQuayScope` option when omitted. */
  quayScope?: HarbourQuayScope;
}

/** H0 baseline of docs/plan/fmg-harbour-model.md §7. */
export function harbourDiagnostics(world: World, unit: string, options: HarbourDiagnosticsOptions = {}) {
  const limit = options.detailLimit ?? 50;
  const { pack } = world;
  const { cells } = pack;
  const metres = mapUnitMeters(world.distanceScale, unit);
  const shapes: Shapes = new Map();
  const burgs = liveBurgs(world);
  const radius = new Map(
    burgs.map(b => [b.i!, burgCityRadiusMeters(pack, b, world.populationRate, world.urbanization)])
  );
  const radiusOf = (b: Burg) => radius.get(b.i!) ?? 0;
  const land = new DrawnLand(world, metres, shapes);
  const keep = <T>(list: T[], row: T) => {
    if (list.length < limit) list.push(row);
  };

  const quayScope = options.quayScope ?? harbourQuayScope(world.options);
  const settlement = settlementDiagnostics(world, unit, options.minSeparationRadii ?? 2, shapes, (x, y) =>
    land.onLand(x, y)
  );

  // --- Port flags against waterfronts (H2, H3, H10) ---
  const flagged: Record<PortKind, number> = { sea: 0, lake: 0, river: 0 };
  const withoutHarbour: Record<PortKind, number> = { sea: 0, lake: 0, river: 0 };
  const withoutHarbourReasons: Record<string, number> = {};
  const withoutHarbourRows: unknown[] = [];
  const offShore: Record<PortKind, number> = { sea: 0, lake: 0, river: 0 };
  const offShoreRows: unknown[] = [];
  let quayInWaterNeighbour = 0;
  let estuaryFlagged = 0,
    estuaryBothValid = 0;
  for (const burg of burgs) {
    const port = burg.waterAccess?.port;
    if (!burg.port || !port) continue;
    const kinds = (["sea", "lake", "river"] as const).filter(k => port[k]);
    if (!kinds.length) continue;
    const issues = waterfrontIssues(world, burg, radiusOf(burg), metres, shapes);
    const shoreIssue = issues.find(i => i.kind === "shore-missing" || i.kind === "shore-distance");
    const riverIssue = issues.find(i => i.kind === "river-unresolved" || i.kind === "bank-distance");
    let valid = 0;
    for (const kind of kinds) {
      flagged[kind]++;
      const issue = kind === "river" ? riverIssue : shoreIssue;
      if (issue) {
        withoutHarbour[kind]++;
        const reason = `${kind}:${issue.kind}${"reason" in issue ? `:${issue.reason}` : ""}`;
        withoutHarbourReasons[reason] = (withoutHarbourReasons[reason] ?? 0) + 1;
        keep(withoutHarbourRows, { burg: burg.i, name: burg.name, cell: burg.cell, kind, issue });
        continue;
      }
      valid++;
      const quay =
        kind === "river"
          ? riverQuay(burg, metres)
          : (drawnShoreNearBurg(world, burg, metres, Math.max(radiusOf(burg) * 6, 2000), shapes)?.point ?? null);
      if (!quay) continue;
      const quayCell = cellAtPoint(world, quay[0], quay[1], burg.cell);
      if (quayCell === burg.cell) continue;
      const inWater = quayCell !== null && cells.h[quayCell] < 20 && (cells.c[burg.cell] ?? []).includes(quayCell);
      if (inWater) quayInWaterNeighbour++;
      // H2: the drawn shore often bulges past the cell edge into the adjacent water cell.
      if (inWater && quayScope === "cellAndAdjacentWater") continue;
      offShore[kind]++;
      keep(offShoreRows, {
        burg: burg.i,
        name: burg.name,
        cell: burg.cell,
        kind,
        quay,
        quayCell,
        inWaterNeighbour: inWater
      });
    }
    if (port.sea && port.river) {
      estuaryFlagged++;
      if (valid === kinds.length) estuaryBothValid++;
    }
  }

  // --- Water lanes (H4, H5, H6) ---
  const burgAt = (point: readonly number[] | undefined) => {
    const id = point ? cells.burg?.[point[2]] : 0;
    const burg = id ? pack.burgs[id] : undefined;
    return burg?.i && !burg.removed ? burg : null;
  };
  let seaLanes = 0,
    riverLanes = 0;
  const orphanRows: unknown[] = [];
  let orphanLanes = 0;
  const mismatchRows: unknown[] = [];
  let vesselMismatch = 0;
  const beyondMouthRows: unknown[] = [];
  let riverLaneBeyondMouth = 0;
  const landRows: unknown[] = [];
  let laneCrossesLand = 0;
  let laneLandMeters = 0;
  const foldRows: unknown[] = [];
  let laneTerminalFoldBack = 0;
  const step = LANE_SAMPLE_METERS / metres;
  const lanesByCell = new Map<number, Route[]>();
  for (const route of pack.routes) {
    if (route.group !== "searoutes") continue;
    for (const p of route.points) {
      const list = lanesByCell.get(p[2]);
      if (list) list.push(route);
      else lanesByCell.set(p[2], [route]);
    }
  }
  for (const route of pack.routes) {
    if (route.group !== "searoutes" || route.points.length < 2) continue;
    const river = route.navigation === "river";
    if (river) riverLanes++;
    else seaLanes++;
    const endPoints = [route.points[0], route.points.at(-1)!];
    const ends = endPoints.map(burgAt);
    // A lane may end on open water where it joins another lane (a shared trunk): a junction, not an orphan.
    const joinsLane = (p: readonly number[]) =>
      cells.h[p[2]] < 20 && lanesByCell.get(p[2])!.some(other => other !== route);
    const orphanEnds = ends.filter((b, k) => !b?.port && !joinsLane(endPoints[k])).length;
    if (orphanEnds) {
      orphanLanes++;
      keep(orphanRows, { route: route.i, navigation: route.navigation ?? "sea", ends: ends.map(b => b?.i ?? null) });
    }
    const mismatched = ends.filter(b => {
      const port = b?.port ? b.waterAccess?.port : undefined;
      if (!port) return false;
      return river ? !port.river : !(port.sea || port.lake);
    });
    if (mismatched.length) {
      vesselMismatch++;
      keep(mismatchRows, {
        route: route.i,
        navigation: route.navigation ?? "sea",
        ends: mismatched.map(b => ({ burg: b!.i, port: b!.waterAccess?.port }))
      });
    }
    if (river) {
      const seaCells = (route.cells ?? route.points.map(p => p[2])).filter(
        c => cells.h[c] < 20 && pack.features[cells.f[c]]?.type === "ocean"
      );
      if (seaCells.length) {
        riverLaneBeyondMouth++;
        keep(beyondMouthRows, { route: route.i, ends: ends.map(b => b?.i ?? null), seaCells: [...new Set(seaCells)] });
      }
      continue;
    }

    // Sea lane as drawn: route render points, centripetal Catmull-Rom (ROUTE_CURVES.searoutes).
    const control = routeRenderPoints(world, route, unit).map(p => [p[0], p[1]] as Point);
    const curve = sampleCatmullRomPolyline(control, 0.5, false, step / 4);
    let landMeters = 0;
    let near = 0;
    for (let i = 1; i < curve.length; i++) {
      const a = curve[i - 1],
        b = curve[i];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(length / step));
      for (let k = 0; k < n; k++) {
        const x = a[0] + ((b[0] - a[0]) * (k + 0.5)) / n,
          y = a[1] + ((b[1] - a[1]) * (k + 0.5)) / n;
        if (!land.onLand(x, y)) continue;
        // The town's own ground: a lane ends at the town (or its quay strip).
        const town = ends.some(
          e => e && Math.hypot(x - e.x, y - e.y) * metres <= radiusOf(e) + WATERFRONT_SHORE_GAP_METERS
        );
        const meters = (length / n) * metres;
        if (town) near += meters;
        else landMeters += meters;
      }
    }
    if (landMeters > LANE_LAND_TOLERANCE_METERS) {
      laneCrossesLand++;
      laneLandMeters += landMeters;
      keep(landRows, {
        route: route.i,
        ends: ends.map(b => b?.i ?? null),
        landMeters: Math.round(landMeters),
        townGroundMeters: Math.round(near)
      });
    }
    // Fold-back: the leg from the haven anchor to a waterfront-settled town turns against the lane.
    const pts = route.points;
    for (const [end, anchor, before] of [
      [ends[0], pts[0], pts[1]],
      [ends[1], pts.at(-1)!, pts.at(-2)!]
    ] as const) {
      if (!end || Math.hypot(anchor[0] - end.x, anchor[1] - end.y) < 1e-7) continue;
      const incoming: Point = [anchor[0] - before[0], anchor[1] - before[1]];
      const leg: Point = [end.x - anchor[0], end.y - anchor[1]];
      const turn = angleDegrees(incoming, leg);
      if (turn > FOLD_BACK_DEGREES) {
        laneTerminalFoldBack++;
        keep(foldRows, {
          route: route.i,
          burg: end.i,
          turnDegrees: round(turn, 1),
          legMeters: Math.round(Math.hypot(leg[0], leg[1]) * metres)
        });
      }
    }
  }

  // --- Land roads meeting their towns ---
  const landRoutes = pack.routes.filter(r => r.group !== "searoutes" && r.points.length >= 2);
  const touched = new Set<number>();
  const pointsByCell = new Map<number, { route: Route; p: number[] }[]>();
  for (const route of landRoutes)
    for (const p of route.points) {
      const list = pointsByCell.get(p[2]);
      if (list) list.push({ route, p });
      else pointsByCell.set(p[2], [{ route, p }]);
    }
  const endRows: unknown[] = [];
  let routeEndsOffTown = 0,
    danglingEnds = 0;
  const danglingRows: unknown[] = [];
  const junction = JUNCTION_METERS / metres;
  const nearTown = (p: readonly number[], town: Burg) =>
    Math.hypot(p[0] - town.x, p[1] - town.y) * metres <= radiusOf(town) + ROUTE_END_SLACK_METERS;
  for (const route of landRoutes) {
    for (const end of [route.points[0], route.points.at(-1)!]) {
      const town = burgAt(end);
      if (town && nearTown(end, town)) continue;
      if (town) {
        routeEndsOffTown++;
        keep(endRows, {
          route: route.i,
          group: route.group,
          burg: town.i,
          gapMeters: Math.round(Math.hypot(end[0] - town.x, end[1] - town.y) * metres),
          radiusMeters: Math.round(radiusOf(town))
        });
      }
      // An end away from its town must at least meet another land route (a junction).
      const junctionFound = (pointsByCell.get(end[2]) ?? []).some(
        q => q.route !== route && Math.hypot(q.p[0] - end[0], q.p[1] - end[1]) <= junction
      );
      if (!junctionFound) {
        danglingEnds++;
        keep(danglingRows, { route: route.i, group: route.group, point: end, burg: town?.i ?? null });
      }
    }
    for (const p of route.points) {
      const town = burgAt(p);
      if (town && nearTown(p, town)) touched.add(town.i!);
    }
  }
  // Towns sharing a landmass with another town but reached by no land road.
  const townsOnLandmass = new Map<number, number>();
  for (const b of burgs) townsOnLandmass.set(cells.f[b.cell], (townsOnLandmass.get(cells.f[b.cell]) ?? 0) + 1);
  const unroadedRows: unknown[] = [];
  let unroaded = 0;
  for (const b of burgs) {
    if (touched.has(b.i!) || (townsOnLandmass.get(cells.f[b.cell]) ?? 0) < 2) continue;
    unroaded++;
    keep(unroadedRows, { burg: b.i, name: b.name, cell: b.cell, port: Boolean(b.port) });
  }

  // --- Crossings on physical river water (H9) ---
  const session = options.session ?? new SettlementGeometrySession();
  if (!options.session) session.prepare(world, unit);
  const riversById = new Map(pack.rivers.map(r => [r.i, r]));
  /** Metres from a dry crossing point to the river's physical water (null: none within 2 km). */
  const distanceToRiverWater = (river: (typeof pack.rivers)[number], at: Point): number | null => {
    const reach = 2000;
    const resolved = session.resolve(world, river, unit, {
      minX: at[0] - reach,
      maxX: at[0] + reach,
      minY: at[1] - reach,
      maxY: at[1] + reach
    });
    if (!("geometry" in resolved)) return null;
    let best = Infinity;
    for (const ring of resolved.geometry.water.rings)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length];
        const dx = b[0] - a[0],
          dy = b[1] - a[1];
        const length = dx * dx + dy * dy;
        const t = length ? Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / length)) : 0;
        best = Math.min(best, Math.hypot(at[0] - (a[0] + dx * t), at[1] - (a[1] + dy * t)));
      }
    return Number.isFinite(best) && best <= reach ? Math.round(best) : null;
  };
  let crossings = 0,
    offPhysical = 0,
    unresolvedCrossings = 0;
  const offPhysicalRows: unknown[] = [];
  for (const route of landRoutes)
    for (const crossing of route.riverCrossings ?? []) {
      crossings++;
      const river = riversById.get(crossing.riverId);
      if (!river) continue;
      const at: Point = [crossing.point[0] * metres, crossing.point[1] * metres];
      const bounds = { minX: at[0] - 2, maxX: at[0] + 2, minY: at[1] - 2, maxY: at[1] + 2 };
      const resolved = session.resolve(world, river, unit, bounds);
      if (!("geometry" in resolved)) {
        if (resolved.reason === "no-local-water") {
          offPhysical++;
          keep(offPhysicalRows, {
            route: route.i,
            riverId: river.i,
            cell: crossing.cellId,
            kind: crossing.plan?.kind,
            reason: "dry",
            plannedWidthMeters: round(crossing.plan?.widthMeters ?? 0, 1),
            distanceToWaterMeters: distanceToRiverWater(river, at)
          });
        } else unresolvedCrossings++;
        continue;
      }
      if (pointInWater(at, resolved.geometry.water)) continue;
      offPhysical++;
      keep(offPhysicalRows, {
        route: route.i,
        riverId: river.i,
        cell: crossing.cellId,
        kind: crossing.plan?.kind,
        reason: "dry",
        plannedWidthMeters: round(crossing.plan?.widthMeters ?? 0, 1),
        distanceToWaterMeters: distanceToRiverWater(river, at)
      });
    }

  return {
    metersPerMapUnit: metres,
    harbourQuayScope: quayScope,
    counts: {
      burgs: burgs.length,
      outsideHomeCell: settlement.counts.outsideHomeCell,
      crowdedPairs: settlement.counts.crowdedPairs,
      portFlags: flagged,
      portFlagWithoutHarbour: withoutHarbour,
      harbourOffShore: offShore,
      /** Quays on the drawn shore of a water cell next to the town (accepted under `cellAndAdjacentWater`). */
      quaysInAdjacentWater: quayInWaterNeighbour,
      estuaryFlagged,
      estuaryBothValid,
      seaLanes,
      riverLanes,
      laneCrossesLand,
      laneLandMeters: Math.round(laneLandMeters),
      laneTerminalFoldBack,
      riverLaneBeyondMouth,
      vesselMismatch,
      orphanLanes,
      landRouteEndsOffTown: routeEndsOffTown,
      landRouteDanglingEnds: danglingEnds,
      townsWithoutLandRoad: unroaded,
      crossings,
      crossingsInSea: settlement.counts.crossingsInSea,
      crossingsOffPhysicalWater: offPhysical,
      crossingsUnresolvedGeometry: unresolvedCrossings,
      approxSkewOverMax: settlement.counts.approxSkewOverMax
    },
    reasons: { portFlagWithoutHarbour: withoutHarbourReasons },
    /** H8 (gates) and radiusOverflow need the harbour model; they are measured from stage H3. */
    notYetMeasurable: ["routeNotAtGate", "radiusOverflow"],
    details: {
      outsideHomeCell: settlement.outsideHomeCell.slice(0, limit),
      crowdedPairs: settlement.crowdedPairs.slice(0, limit),
      crossingsInSea: settlement.crossingsInSea.slice(0, limit),
      portFlagWithoutHarbour: withoutHarbourRows,
      harbourOffShore: offShoreRows,
      laneCrossesLand: landRows,
      laneTerminalFoldBack: foldRows,
      riverLaneBeyondMouth: beyondMouthRows,
      vesselMismatch: mismatchRows,
      orphanLanes: orphanRows,
      landRouteEndsOffTown: endRows,
      landRouteDanglingEnds: danglingRows,
      townsWithoutLandRoad: unroadedRows,
      crossingsOffPhysicalWater: offPhysicalRows
    }
  };
}

export type HarbourDiagnostics = ReturnType<typeof harbourDiagnostics>;
