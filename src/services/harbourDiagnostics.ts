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
import type { WorldContext } from "../context/worldContext";
import { Rivers } from "../generators/river-generator";
import type { Burg, Route } from "../types/models";
import type { HarbourQuayScope } from "../types/WorldState";
import { BRIDGE_SKEW_MAX_DEGREES } from "../utils/bridgeSkewPolicy";
import { type FractalizedShape, sampleCatmullRomPolyline } from "../utils/coastlineFractal";
import { harbourQuayScope } from "../utils/harbourQuayScope";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { routeVessel } from "../utils/routeVessel";
import { DrawnLand } from "./drawnLand";
import { prepareHarbourLanes, WATER_LANE_CLEARANCE_METERS } from "./harbourLanes";
import { cellAtPoint, deriveHarbours } from "./harbourModel";
import { riverCenterline } from "./riverCoastCut";
import { evaluateRiverCubic } from "./riverCurveGeometry";
import { pointInWater } from "./riverPhysicalGeometry";
import { routeRenderPoints } from "./routeRenderGeometry";
import { SettlementGeometrySession } from "./settlementGeometrySession";
import { siteWithinHomeCell } from "./settlementSiteBounds";
import {
  burgCityRadiusMeters,
  drawnShoreNearBurg,
  WATERFRONT_SHORE_GAP_METERS,
  waterfrontRadiusMeters
} from "./waterfrontSettlement";

type Point = [number, number];
type World = Readonly<WorldContext>;
type Shapes = Map<number, FractalizedShape | null>;

/** Sea-lane sampling step along the drawn (Catmull-Rom) lane. */
const LANE_SAMPLE_METERS = 50;
/** Land a lane may cross outside its end towns before it counts (sampling and curve slack). */
const LANE_LAND_TOLERANCE_METERS = 100;
/** River lane length allowed over the drawn sea (sampling slack at a coast quay). */
const RIVER_LANE_SEA_TOLERANCE_METERS = 50;
/** H4b: how far from each end (in clearances) a lane is still on its quay leg. */
const QUAY_REACH_CLEARANCES = 8;
/** A lane's last leg turning back by more than this toward its town is a fold-back. */
const FOLD_BACK_DEGREES = 90;
/** A land-route end farther than this beyond the town radius does not reach the town. */
const ROUTE_END_SLACK_METERS = 50;
/** Land-road sampling step along the drawn road. */
const ROAD_SAMPLE_METERS = 10;
/** Drawn water a land road may cover outside its towns before it counts (sampling and curve slack). */
const ROAD_WATER_TOLERANCE_METERS = 20;
/** A land road turning by more than this over SPIKE_REACH_SPACINGS either side of a point is a spike. */
const SPIKE_TURN_DEGREES = 120;
/** How far (in cell spacings) before and after a point a spike is measured. */
const SPIKE_REACH_SPACINGS = 0.3;
/** Two route points closer than this are one junction. */
const JUNCTION_METERS = 1;

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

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

export { cellAtPoint } from "./harbourModel";

/** River centreline as roads cross it (α 0.1 curve cut exactly at the coast), sampled; per river. */
function crossingCentreline(world: World, riverId: number, cache: Map<number, Point[] | null>): Point[] | null {
  if (cache.has(riverId)) return cache.get(riverId)!;
  const river = world.pack.rivers.find(r => r.i === riverId);
  let line: Point[] | null = null;
  if (river && river.cells.length >= 2) {
    const meandered = Rivers.addMeandering(
      river.cells,
      river.points?.length === river.cells.length ? river.points : null
    );
    const { points, cubics } = riverCenterline(world, river, meandered, undefined, 1, false);
    line = [];
    if (cubics && cubics.length === points.length - 1)
      for (const cubic of cubics)
        for (let k = 0; k <= 24; k++) line.push(evaluateRiverCubic(cubic, k / 24).point as Point);
    else for (const p of points) line.push([p[0], p[1]]);
  }
  cache.set(riverId, line);
  return line;
}

/** Unit tangent of a sampled line at its point nearest `at`. */
function tangentNear(line: readonly Point[], at: readonly number[]): Point | null {
  let best: Point | null = null,
    bestDistance = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / length ** 2));
    const d = Math.hypot(at[0] - (a[0] + dx * t), at[1] - (a[1] + dy * t));
    if (d < bestDistance) [best, bestDistance] = [[dx / length, dy / length], d];
  }
  return best;
}

/** The route segment holding a point: its index (into points, the segment's end) and length. */
function segmentAt(route: Route, point: readonly number[]): { index: number; length: number; dir: Point } | null {
  let best: { index: number; length: number; dir: Point } | null = null,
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
    if (d < bestDistance) [best, bestDistance] = [{ index: i, length, dir: [dx / length, dy / length] }, d];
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
    // The drawn coast decides (it may bulge past the cell edge either way); without a drawn-land
    // test, a water cell or a point off the coast sampled around it.
    let inSea = onLand ? !onLand(crossing.point[0], crossing.point[1]) : world.pack.cells.h[crossing.cellId] < 20;
    if (!inSea && !onLand) {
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

type PortKind = "sea" | "lake" | "river";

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
  // H1: one town per cell. Two live towns naming the same cell (only one of them is `cells.burg`).
  const townsPerCell = new Map<number, number[]>();
  for (const b of burgs) townsPerCell.set(b.cell, [...(townsPerCell.get(b.cell) ?? []), b.i!]);
  const sharedCellRows = [...townsPerCell]
    .filter(([, ids]) => ids.length > 1)
    .map(([cell, ids]) => ({ cell, burgs: ids }));
  const radius = new Map(burgs.map(b => [b.i!, waterfrontRadiusMeters(world, b)]));
  const radiusOf = (b: Burg) => radius.get(b.i!) ?? 0;
  const land = new DrawnLand(world, metres, shapes);
  const keep = <T>(list: T[], row: T) => {
    if (list.length < limit) list.push(row);
  };

  const quayScope = options.quayScope ?? harbourQuayScope(world.options);
  const settlement = settlementDiagnostics(world, unit, options.minSeparationRadii ?? 2, shapes, (x, y) =>
    land.onLand(x, y)
  );

  // --- Port flags against waterfronts (H2, H3, H10), from the harbour read model ---
  const flagged: Record<PortKind, number> = { sea: 0, lake: 0, river: 0 };
  const withoutHarbour: Record<PortKind, number> = { sea: 0, lake: 0, river: 0 };
  const withoutHarbourReasons: Record<string, number> = {};
  const withoutHarbourRows: unknown[] = [];
  const offShore: Record<PortKind, number> = { sea: 0, lake: 0, river: 0 };
  const offShoreRows: unknown[] = [];
  let quayInWaterNeighbour = 0,
    quayMissing = 0;
  let estuaryFlagged = 0,
    estuaryBothValid = 0;
  const harbours = deriveHarbours(world, unit, { quayScope, shapes, radiusMeters: radiusOf });
  const harbourStatus: Record<string, number> = {};
  for (const harbour of harbours) {
    const statusKey = `${harbour.kind}:${harbour.status}`;
    harbourStatus[statusKey] = (harbourStatus[statusKey] ?? 0) + 1;
    const burg = pack.burgs[harbour.burg];
    let bandValid = true;
    for (const front of harbour.frontages) {
      flagged[front.kind]++;
      if (front.quayCell !== null && front.quayCell !== harbour.cell) {
        const adjacentWater = cells.h[front.quayCell] < 20 && (cells.c[harbour.cell] ?? []).includes(front.quayCell);
        if (adjacentWater) quayInWaterNeighbour++;
      }
      if (front.status === "valid") continue;
      if (front.reason === "quay-outside-scope") {
        offShore[front.kind]++;
        keep(offShoreRows, {
          burg: harbour.burg,
          name: burg?.name,
          cell: harbour.cell,
          kind: front.kind,
          quay: front.quay,
          quayCell: front.quayCell
        });
        continue;
      }
      if (front.reason === "quay-missing") {
        quayMissing++;
        continue;
      }
      bandValid = false;
      withoutHarbour[front.kind]++;
      const reason = `${front.kind}:${front.reason}`;
      withoutHarbourReasons[reason] = (withoutHarbourReasons[reason] ?? 0) + 1;
      keep(withoutHarbourRows, {
        burg: harbour.burg,
        name: burg?.name,
        cell: harbour.cell,
        kind: front.kind,
        reason: front.reason,
        ...(front.excessMeters !== undefined ? { excessMeters: front.excessMeters } : {})
      });
    }
    if (harbour.kind === "estuary") {
      estuaryFlagged++;
      if (bandValid) estuaryBothValid++;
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
  let laneTooCloseToLand = 0;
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
    const vessel = routeVessel(route) ?? "sea";
    const river = vessel === "river";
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
      keep(orphanRows, { route: route.i, vessel, ends: ends.map(b => b?.i ?? null) });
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
        vessel,
        ends: mismatched.map(b => ({ burg: b!.i, port: b!.waterAccess?.port }))
      });
    }
    const control = routeRenderPoints(world, route, unit).map(p => [p[0], p[1]] as Point);
    if (river) {
      // H4: a river lane stays in the river. Its drawn line past the drawn coast is out at sea.
      let seaMeters = 0;
      for (let i = 1; i < control.length; i++) {
        const a = control[i - 1],
          b = control[i];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.ceil(length / step));
        for (let k = 0; k < n; k++) {
          const x = a[0] + ((b[0] - a[0]) * (k + 0.5)) / n,
            y = a[1] + ((b[1] - a[1]) * (k + 0.5)) / n;
          const cell = land.cellOf(x, y);
          if (cell === undefined || pack.features[cells.f[cell]]?.type === "lake") continue;
          if (!land.onLand(x, y)) seaMeters += (length / n) * metres;
        }
      }
      if (seaMeters > RIVER_LANE_SEA_TOLERANCE_METERS) {
        riverLaneBeyondMouth++;
        keep(beyondMouthRows, { route: route.i, ends: ends.map(b => b?.i ?? null), seaMeters: Math.round(seaMeters) });
      }
      continue;
    }

    // Sea lane as drawn: route render points, centripetal Catmull-Rom (ROUTE_CURVES.searoutes), or
    // the stored line itself for lanes laid on the drawn water (H4b).
    const curve = route.geometry === "waterMesh" ? control : sampleCatmullRomPolyline(control, 0.5, false, step / 4);
    // H4b: away from its quays, a lane keeps half the clearance from the drawn land at least.
    if (route.geometry === "waterMesh") {
      const probe = WATER_LANE_CLEARANCE_METERS / 2 / metres;
      const quayReach = (QUAY_REACH_CLEARANCES * WATER_LANE_CLEARANCE_METERS) / metres;
      const first = curve[0],
        last = curve.at(-1)!;
      let tight = false;
      for (let i = 1; i < curve.length && !tight; i++) {
        const a = curve[i - 1],
          b = curve[i];
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
        for (let k = 0; k < n && !tight; k++) {
          const x = a[0] + ((b[0] - a[0]) * (k + 0.5)) / n,
            y = a[1] + ((b[1] - a[1]) * (k + 0.5)) / n;
          if (Math.hypot(x - first[0], y - first[1]) <= quayReach || Math.hypot(x - last[0], y - last[1]) <= quayReach)
            continue;
          for (let d = 0; d < 8 && !tight; d++)
            if (land.onLand(x + Math.cos((d * Math.PI) / 4) * probe, y + Math.sin((d * Math.PI) / 4) * probe))
              tight = true;
        }
      }
      if (tight) laneTooCloseToLand++;
    }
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
    // Fold-back: the lane's last leg (to the town on older maps, to the quay from H4) turns against
    // the lane. Collinear control points (reaches pinned to their chord) are one leg.
    const lastLeg = (line: readonly Point[]) => {
      const target = line.at(-1)!;
      let j = line.length - 2;
      const collinear = (p: Point, q: Point) =>
        Math.abs((q[0] - p[0]) * (target[1] - q[1]) - (q[1] - p[1]) * (target[0] - q[0])) <=
        1e-9 * (Math.hypot(q[0] - p[0], q[1] - p[1]) * Math.hypot(target[0] - q[0], target[1] - q[1]) + 1e-12);
      while (j > 0 && collinear(line[j - 1], line[j])) j--;
      return j > 0 ? { target, anchor: line[j], before: line[j - 1] } : null;
    };
    for (const [end, line] of [
      [ends[0], [...control].reverse()],
      [ends[1], control]
    ] as const) {
      const last = end && line.length >= 3 ? lastLeg(line) : null;
      if (!end || !last) continue;
      const { target, anchor, before } = last;
      if (Math.hypot(anchor[0] - target[0], anchor[1] - target[1]) < 1e-7) continue;
      const incoming: Point = [anchor[0] - before[0], anchor[1] - before[1]];
      const leg: Point = [target[0] - anchor[0], target[1] - anchor[1]];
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
      // A junction of a bank-graph road may lie in a town's cell on the other bank (H5).
      const junctionEnd =
        route.geometry === "bankGraph" &&
        (pointsByCell.get(end[2]) ?? []).some(
          q => q.route !== route && Math.hypot(q.p[0] - end[0], q.p[1] - end[1]) <= junction
        );
      if (town && !junctionEnd) {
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
    // Every town of the point's cell: two towns may name one cell (§17.5), `cells.burg` only one.
    for (const p of route.points)
      for (const id of townsPerCell.get(p[2]) ?? []) {
        const town = pack.burgs[id];
        if (nearTown(p, town)) touched.add(id);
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

  // --- Banks, gates and crossings of land roads (H5, H8) ---
  const harbourModel = world.options?.harbourModel === true;
  const townsByCell = new Map<number, Burg[]>();
  for (const b of burgs) townsByCell.set(b.cell, [...(townsByCell.get(b.cell) ?? []), b]);
  let bankGraphRoutes = 0,
    notAtGate = 0,
    townLegs = 0,
    skewOverMax = 0,
    skewMeasured = 0,
    offBridge = 0;
  let maxSkew = 0;
  const gateRows: unknown[] = [],
    skewRows: unknown[] = [],
    offBridgeRows: unknown[] = [];
  const centrelines = new Map<number, Point[] | null>();
  for (const route of landRoutes) {
    if (route.geometry === "bankGraph") bankGraphRoutes++;
    // H8: a road meets a town at a gate on its reserved circle (Rres), not across it.
    if (harbourModel)
      route.points.forEach((p, i) => {
        const town = (townsByCell.get(p[2]) ?? []).find(b => Math.hypot(p[0] - b.x, p[1] - b.y) < 1e-7);
        const reserved = town?.siteRadiusMeters;
        if (!town || !(reserved && reserved > 0)) return;
        for (const other of [route.points[i - 1], route.points[i + 1]]) {
          if (!other) continue;
          townLegs++;
          const legMeters = Math.hypot(other[0] - p[0], other[1] - p[1]) * metres;
          if (legMeters <= reserved + 1) continue;
          notAtGate++;
          keep(gateRows, {
            route: route.i,
            burg: town.i,
            legMeters: Math.round(legMeters),
            reservedMeters: Math.round(reserved)
          });
        }
      });
    // Crossing skew against the curve the river is drawn with, on the segment that crosses it.
    for (const crossing of route.riverCrossings ?? []) {
      const line = crossingCentreline(world, crossing.riverId, centrelines);
      const tangent = line && tangentNear(line, crossing.point);
      const segment = segmentAt(route, crossing.point);
      if (!tangent || !segment) continue;
      skewMeasured++;
      const skew =
        (Math.asin(Math.min(1, Math.abs(tangent[0] * segment.dir[0] + tangent[1] * segment.dir[1]))) * 180) / Math.PI;
      maxSkew = Math.max(maxSkew, skew);
      if (skew > BRIDGE_SKEW_MAX_DEGREES) {
        skewOverMax++;
        keep(skewRows, {
          route: route.i,
          riverId: crossing.riverId,
          cell: crossing.cellId,
          skewDegrees: round(skew, 1)
        });
      }
      // A bank-graph road crosses only on its straight crossing: the abutments stand one approach
      // (100 m, at least twice the width) beyond each bank. The planned width is the mean over a
      // centreline piece, the crossing's the width at the point: allow twice the span.
      if (route.geometry === "bankGraph") {
        const width = crossing.plan?.widthMeters ?? 0;
        const span = 2 * (width / 2 + Math.max(100, 2 * width));
        if (segment.length * metres > 2 * span + 50) {
          offBridge++;
          keep(offBridgeRows, {
            route: route.i,
            riverId: crossing.riverId,
            cell: crossing.cellId,
            segmentMeters: Math.round(segment.length * metres),
            widthMeters: round(width, 1)
          });
        }
      }
    }
  }
  // --- Land roads turning back on themselves (spikes) ---
  // A road that turns by more than SPIKE_TURN_DEGREES between the points a short way (a third of
  // the cell spacing) before and after one of its points goes out and comes back. Points on a
  // town's ground are left out: a merged route visiting a town arrives and leaves there.
  const spacing = Math.sqrt((world.graphWidth * world.graphHeight) / Math.max(1, cells.i.length));
  const reach = spacing * SPIKE_REACH_SPACINGS;
  let spikes = 0;
  const spikeRows: unknown[] = [];
  for (const route of landRoutes) {
    const pts = route.points;
    const along = [0];
    for (let i = 1; i < pts.length; i++)
      along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = along.at(-1)!;
    const pointAt = (t: number): Point => {
      const d = Math.max(0, Math.min(total, t));
      let i = 1;
      while (i < pts.length - 1 && along[i] < d) i++;
      const u = along[i] > along[i - 1] ? (d - along[i - 1]) / (along[i] - along[i - 1]) : 0;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u];
    };
    let last = -Infinity;
    for (let i = 1; i < pts.length - 1; i++) {
      if (along[i] - last < reach) continue;
      const p = pts[i];
      const a = pointAt(along[i] - reach),
        b = pointAt(along[i] + reach);
      const turn = angleDegrees([p[0] - a[0], p[1] - a[1]], [b[0] - p[0], b[1] - p[1]]);
      if (turn <= SPIKE_TURN_DEGREES) continue;
      const onTown = burgs.some(
        t =>
          Math.hypot(p[0] - t.x, p[1] - t.y) * metres <=
          Math.max(t.siteRadiusMeters ?? 0, radiusOf(t)) + ROUTE_END_SLACK_METERS
      );
      if (onTown) continue;
      last = along[i];
      spikes++;
      keep(spikeRows, {
        route: route.i,
        group: route.group,
        point: [round(p[0]), round(p[1])],
        cell: p[2],
        turnDegrees: Math.round(turn)
      });
    }
  }

  // --- Land roads over the drawn sea and lakes ---
  // The road as drawn: stored points for straight-drawn roads (bank graph, fixed approaches), the
  // route curve (ROUTE_CURVES, Catmull-Rom α 0.1) over the render points otherwise. A sample off
  // the drawn land is sea, or lake when a lake (and no ocean) cell is around it. The ground of a
  // town the road passes through is the town's own (a shore town's quay strip).
  const roadStep = ROAD_SAMPLE_METERS / metres;
  const overWater = {
    sea: { routes: 0, bankGraphRoutes: 0, atWetTown: 0, meters: 0, maxRunMeters: 0, rows: [] as unknown[] },
    lake: { routes: 0, bankGraphRoutes: 0, atWetTown: 0, meters: 0, maxRunMeters: 0, rows: [] as unknown[] }
  };
  // Towns whose own point is off the drawn land: a road to them must leave the land.
  const wetTowns = new Set(burgs.filter(b => !land.onLand(b.x, b.y)).map(b => b.i!));
  const waterKind = (x: number, y: number): "sea" | "lake" => {
    const cell = land.cellOf(x, y);
    if (cell === undefined) return "sea";
    const water = [cell, ...(cells.c[cell] ?? [])].filter(c => cells.h[c] < 20);
    const lake = water.some(c => pack.features[cells.f[c]]?.type === "lake");
    const ocean = water.some(c => pack.features[cells.f[c]]?.type !== "lake");
    return lake && !ocean ? "lake" : "sea";
  };
  for (const route of landRoutes) {
    const control = routeRenderPoints(world, route, unit).map(p => [p[0], p[1]] as Point);
    const straight = route.geometry === "bankGraph" || route.riverRoadConvergence || route.fixedSettlementApproach;
    const curve = straight ? control : sampleCatmullRomPolyline(control, 0.1, false, roadStep / 4);
    const towns = [...new Set(route.points.flatMap(p => townsByCell.get(p[2]) ?? []))];
    const found = {
      sea: { meters: 0, run: 0, maxRun: 0, at: null as Point | null },
      lake: { meters: 0, run: 0, maxRun: 0, at: null as Point | null }
    };
    for (let i = 1; i < curve.length; i++) {
      const a = curve[i - 1],
        b = curve[i];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(length / roadStep));
      const meters = (length / n) * metres;
      for (let k = 0; k < n; k++) {
        const x = a[0] + ((b[0] - a[0]) * (k + 0.5)) / n,
          y = a[1] + ((b[1] - a[1]) * (k + 0.5)) / n;
        const wet =
          !land.onLand(x, y) &&
          !towns.some(t => Math.hypot(x - t.x, y - t.y) * metres <= radiusOf(t) + WATERFRONT_SHORE_GAP_METERS);
        const kind = wet ? waterKind(x, y) : null;
        for (const key of ["sea", "lake"] as const) {
          const f = found[key];
          if (kind === key) {
            f.meters += meters;
            f.run += meters;
            if (f.run > f.maxRun) [f.maxRun, f.at] = [f.run, [x, y]];
          } else f.run = 0;
        }
      }
    }
    for (const key of ["sea", "lake"] as const) {
      const f = found[key];
      if (f.meters <= ROAD_WATER_TOLERANCE_METERS) continue;
      const total = overWater[key];
      total.routes++;
      if (route.geometry === "bankGraph") total.bankGraphRoutes++;
      if (towns.some(t => wetTowns.has(t.i!))) total.atWetTown++;
      total.meters += f.meters;
      total.maxRunMeters = Math.max(total.maxRunMeters, f.maxRun);
      keep(total.rows, {
        route: route.i,
        group: route.group,
        geometry: route.geometry ?? null,
        meters: Math.round(f.meters),
        longestRunMeters: Math.round(f.maxRun),
        longestRunAt: f.at && [round(f.at[0]), round(f.at[1])],
        towns: towns.map(t => t.i),
        wetTowns: towns.filter(t => wetTowns.has(t.i!)).map(t => t.i)
      });
    }
  }

  // The final town against its reservation (§4.1): Rres is kept; a larger town overflows it.
  let radiusOverflow = 0;
  if (harbourModel)
    for (const b of burgs)
      if (
        (b.siteRadiusMeters ?? 0) > 0 &&
        burgCityRadiusMeters(pack, b, world.populationRate, world.urbanization) > b.siteRadiusMeters! + 1
      )
        radiusOverflow++;
  const pruned: Record<string, number> = {};
  for (const record of pack.prunedRoutes ?? []) pruned[record.reason] = (pruned[record.reason] ?? 0) + 1;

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
      burgsSharingCell: sharedCellRows.length,
      portFlags: flagged,
      portFlagWithoutHarbour: withoutHarbour,
      harbourOffShore: offShore,
      /** Quays on the drawn shore of a water cell next to the town (accepted under `cellAndAdjacentWater`). */
      quaysInAdjacentWater: quayInWaterNeighbour,
      harbourQuayMissing: quayMissing,
      harbours: harbours.length,
      harbourStatus,
      estuaryFlagged,
      estuaryBothValid,
      seaLanes,
      riverLanes,
      laneCrossesLand,
      laneLandMeters: Math.round(laneLandMeters),
      /** H4b lanes coming within half the clearance of the drawn land away from their ends. */
      laneTooCloseToLand,
      laneTerminalFoldBack,
      riverLaneBeyondMouth,
      vesselMismatch,
      orphanLanes,
      /** Harbour-model maps (H4): sea ports that open no lanes, by reason (harbourLanes.ts). */
      seaLaneRejected: world.options?.harbourModel === true ? prepareHarbourLanes(world, unit).rejected : {},
      landRouteEndsOffTown: routeEndsOffTown,
      landRouteDanglingEnds: danglingEnds,
      townsWithoutLandRoad: unroaded,
      bankGraphRoutes,
      /** H8 on harbour-model maps: town legs longer than the town's reserved radius (no gate). */
      routeNotAtGate: harbourModel ? notAtGate : null,
      townLegs,
      /** Towns whose final City Editor radius exceeds Rres (§4.1). */
      radiusOverflow: harbourModel ? radiusOverflow : null,
      /** Crossings skewed past BRIDGE_SKEW_MAX_DEGREES against the drawn river curve (exact). */
      crossingSkewOverMax: skewOverMax,
      crossingSkewMeasured: skewMeasured,
      crossingSkewMaxDegrees: round(maxSkew, 1),
      /** Bank-graph roads crossing a river on a segment other than a planned crossing. */
      crossingsOffBridge: offBridge,
      /** Land roads whose drawn line runs over the drawn sea (lake) outside their towns, past the tolerance. */
      landRouteOverSea: overWater.sea.routes,
      landRouteOverSeaBankGraph: overWater.sea.bankGraphRoutes,
      /** Of those, roads through a town whose own point is off the drawn land. */
      landRouteOverSeaAtWetTown: overWater.sea.atWetTown,
      landRouteSeaMeters: Math.round(overWater.sea.meters),
      landRouteSeaMaxRunMeters: Math.round(overWater.sea.maxRunMeters),
      landRouteOverLake: overWater.lake.routes,
      landRouteOverLakeBankGraph: overWater.lake.bankGraphRoutes,
      landRouteOverLakeAtWetTown: overWater.lake.atWetTown,
      /** Towns whose own point is off the drawn land (in the drawn sea or a drawn lake). */
      townsOffDrawnLand: wetTowns.size,
      landRouteLakeMeters: Math.round(overWater.lake.meters),
      landRouteLakeMaxRunMeters: Math.round(overWater.lake.maxRunMeters),
      /** Points where a land road turns back on itself (out and back), away from towns. */
      landRouteSpikes: spikes,
      prunedRoutes: pruned,
      crossings,
      crossingsInSea: settlement.counts.crossingsInSea,
      crossingsOffPhysicalWater: offPhysical,
      crossingsUnresolvedGeometry: unresolvedCrossings,
      approxSkewOverMax: settlement.counts.approxSkewOverMax
    },
    reasons: { portFlagWithoutHarbour: withoutHarbourReasons },
    /** routeNotAtGate and radiusOverflow are measured on harbour-model maps only (null elsewhere). */
    notYetMeasurable: harbourModel ? [] : ["routeNotAtGate", "radiusOverflow"],
    details: {
      outsideHomeCell: settlement.outsideHomeCell.slice(0, limit),
      crowdedPairs: settlement.crowdedPairs.slice(0, limit),
      burgsSharingCell: sharedCellRows.slice(0, limit),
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
      routeNotAtGate: gateRows,
      crossingSkewOverMax: skewRows,
      crossingsOffBridge: offBridgeRows,
      landRouteOverSea: overWater.sea.rows,
      landRouteOverLake: overWater.lake.rows,
      landRouteSpikes: spikeRows,
      crossingsOffPhysicalWater: offPhysicalRows
    }
  };
}

export type HarbourDiagnostics = ReturnType<typeof harbourDiagnostics>;
