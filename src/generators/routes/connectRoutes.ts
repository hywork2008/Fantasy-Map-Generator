import type { Route } from "@/types/models";
import { findPath } from "@/utils";
import { allowsGeneratedSeaLanes } from "@/utils/frontierStartMode";
import { isLand } from "@/utils/graphUtils";
import { RIVER_CARGO_VESSEL } from "@/utils/riverCrossing";
import { isSeaLane } from "@/utils/routeVessel";
import { buildRiverNavigationGraph } from "../riverNavigationGraph";
import { createCostEvaluator } from "./pathCost";
import { getGroupConnections, getRouteSegments } from "./pathSegments";
import { opensRiverLane, riverLaneFrom } from "./riverRoutes";
import { buildLinks } from "./routeLinks";
import { getPoints, preparePointsArray } from "./routePoints";
import { allowsInternationalSeaRoutes } from "./routePolicy";
import { getNextId, isConnected } from "./routeQueries";
import type { RouteWork } from "./routeWork";
import { opensSeaLane, prepareRouteHarbourLanes, seaLaneJunctions, seaLanePoints } from "./seaLanes";

// connect cell with routes system by land
export function connectByLand(work: RouteWork, cellId: number): Route | undefined {
  return connectToNetwork(
    work,
    cellId,
    () => true,
    c =>
      c !== cellId &&
      isLand(c, work.worldContext.pack) &&
      (isConnected(work.worldContext, c) || !!work.worldContext.pack.cells.burg[c])
  );
}

/**
 * Extends one State's movement network into unclaimed land without using a
 * foreign State as a shortcut. Frontier Expansion owns the political choice;
 * this generator only materializes the approved supply trail.
 */
export function connectFrontier(work: RouteWork, cellId: number, stateId: number): Route | undefined {
  const { pack } = work.worldContext;
  return connectToNetwork(
    work,
    cellId,
    c => !pack.cells.state[c] || pack.cells.state[c] === stateId,
    c =>
      c !== cellId &&
      isLand(c, pack) &&
      pack.cells.state[c] === stateId &&
      (isConnected(work.worldContext, c) || pack.burgs[pack.cells.burg[c]]?.state === stateId)
  );
}

/**
 * Joins a port over its navigable river or sea feature. Standard maps permit
 * international sea access; Frontier maps retain same-State access. This is
 * intentionally separate from `connectFrontier`: a supply trail stays on land.
 */
export function connectPort(work: RouteWork, cellId: number, stateId: number): Route | undefined {
  work.harbourLanes = prepareRouteHarbourLanes(work.worldContext);
  try {
    return connectPortOverWater(work, cellId, stateId);
  } finally {
    work.harbourLanes = null;
  }
}

function connectPortOverWater(work: RouteWork, cellId: number, stateId: number): Route | undefined {
  const { pack } = work.worldContext;
  const source = pack.burgs[pack.cells.burg[cellId]];
  const sourcePort = source?.port;
  if (
    !allowsGeneratedSeaLanes(work.worldContext.options) ||
    !opensSeaLane(work, source) ||
    source.state !== stateId ||
    !sourcePort
  ) {
    return;
  }
  const international = allowsInternationalSeaRoutes(work.worldContext);

  const targetCells = new Set(
    pack.burgs
      .filter(
        burg =>
          burg.i !== source.i &&
          (international || burg.state === stateId) &&
          burg.port === source.port &&
          opensSeaLane(work, burg)
      )
      .map(burg => burg.cell)
  );
  if (!targetCells.size) return;

  work.rivers.syncIfChanged();
  const baseCost = createCostEvaluator(work, {
    isWater: true,
    connections: new Map(),
    seaRouteGenerationMode: work.worldContext.options.seaRouteGenerationMode ?? "augmented"
  });
  const getCost = (from: number, to: number) =>
    !international && pack.cells.state[to] !== 0 && pack.cells.state[to] !== stateId ? Infinity : baseCost(from, to);
  const pathCells = findPath(cellId, cell => cell !== cellId && targetCells.has(cell), getCost, pack);
  if (!pathCells) return;

  const newSegments = getRouteSegments(pathCells, getGroupConnections(work.worldContext, "searoutes"));
  // A port founded directly on an existing sea lane is already connected;
  // do not add a duplicate land trail or a second copy of that lane.
  const sourceSegment = newSegments.find(segment => segment[0] === cellId);
  if (!sourceSegment) return;

  const points = seaLanePoints(
    work,
    sourceSegment,
    preparePointsArray(work.worldContext),
    new Set([...seaLaneJunctions(work.worldContext, pack.routes.filter(isSeaLane)), sourceSegment.at(-1)!])
  );
  if (!points) return;
  return appendRoute(work, "searoutes", sourcePort, sourceSegment, points);
}

/**
 * Charts the river lane of a town that became a river port after generation.
 * Uses the cargo-vessel graph that generation prunes with, so the lane is passable.
 */
export function connectRiverPort(work: RouteWork, cellId: number): Route | undefined {
  const { pack } = work.worldContext;
  const source = pack.burgs[pack.cells.burg[cellId]];
  if (!allowsGeneratedSeaLanes(work.worldContext.options) || !opensRiverLane(work.worldContext, source)) return;
  work.rivers.syncIfChanged();
  const riverPorts = pack.burgs.filter(burg => opensRiverLane(work.worldContext, burg));
  work.harbourLanes = prepareRouteHarbourLanes(work.worldContext);
  let lane: Route | undefined;
  try {
    lane = riverLaneFrom(work, source, riverPorts, buildRiverNavigationGraph(pack, { vessel: RIVER_CARGO_VESSEL }));
  } finally {
    work.harbourLanes = null;
  }
  if (!lane) return;
  lane.i = getNextId(work.worldContext);
  pack.routes.push(lane);
  pack.cells.routes = buildLinks(work.worldContext, pack.routes);
  return lane;
}

/**
 * Lays railway track directly between two named burg cells (e.g. two State
 * market towns once `railwayOperations` reaches `demonstrated` — see
 * docs/plan/steam-industrial-implementation.md §7). Unlike `connectFrontier`/
 * `connectToNetwork`, which walk to the *nearest* existing network node, this
 * connects two specific endpoints. Running alongside an existing road or
 * trail right-of-way is cheaper than surveying an independent line from
 * scratch, so track tends to follow roads without being a copy of them —
 * the two are still drawn as separate overlapping routes, never merged
 * into one type (§2 "道路との重複" of the design discussion).
 *
 * Returns false when no new track was materialized: the two cells are
 * already fully connected by rail, or no land path exists between them
 * without leaving `stateId`'s territory.
 */
export function connectRailway(work: RouteWork, fromCellId: number, toCellId: number, stateId?: number): boolean {
  if (fromCellId === toCellId) return false;
  const { pack } = work.worldContext;
  work.rivers.syncIfChanged();

  const railwayConnections = getGroupConnections(work.worldContext, "railways");
  const roadConnections = getGroupConnections(work.worldContext, "roads");
  const trailConnections = getGroupConnections(work.worldContext, "trails");
  const baseCost = createCostEvaluator(work, {
    isWater: false,
    connections: railwayConnections,
    landMode: "roads"
  });
  const getCost = (from: number, to: number) => {
    if (stateId && pack.cells.state[to] !== 0 && pack.cells.state[to] !== stateId) return Infinity;
    const cost = baseCost(from, to);
    if (cost === Infinity) return Infinity;

    const key = `${from}-${to}`;
    const reverseKey = `${to}-${from}`;
    const alongsideExisting =
      roadConnections.has(key) ||
      roadConnections.has(reverseKey) ||
      trailConnections.has(key) ||
      trailConnections.has(reverseKey);
    return alongsideExisting ? cost * 0.5 : cost;
  };

  const pathCells = findPath(fromCellId, cell => cell === toCellId, getCost, pack);
  if (!pathCells || pathCells.length < 2) return false;

  const segments = getRouteSegments(pathCells, railwayConnections);
  if (!segments.length) return false;

  let laid = false;
  for (const segment of segments) {
    if (segment.length < 2) continue;
    appendRoute(work, "railways", pack.cells.f[segment[0]], segment);
    laid = true;
  }
  return laid;
}

/**
 * Lays a trail directly between two cells over the land, as `connectRailway` lays track: a mining town's
 * pack trains take the short way to the town that buys its ore where the road network would send them
 * round the hills (docs/plan/mineral-earth-composition.md §4.5, Decision 11A). The path keeps to land of
 * the two ends' States and unclaimed land; legs on an existing trail are not laid twice. Returns false when
 * nothing new was laid.
 */
export function connectTrail(work: RouteWork, fromCellId: number, toCellId: number): boolean {
  if (fromCellId === toCellId) return false;
  const { pack } = work.worldContext;
  work.rivers.syncIfChanged();
  const states = new Set([pack.cells.state[fromCellId] ?? 0, pack.cells.state[toCellId] ?? 0, 0]);
  const trailConnections = getGroupConnections(work.worldContext, "trails");
  // No discount for the existing trails, or the path would ride the very detour it is meant to cut.
  const baseCost = createCostEvaluator(work, { isWater: false, connections: new Map(), landMode: "trails" });
  const getCost = (from: number, to: number) =>
    states.has(pack.cells.state[to] ?? 0) ? baseCost(from, to) : Number.POSITIVE_INFINITY;
  const pathCells = findPath(fromCellId, cell => cell === toCellId, getCost, pack);
  if (!pathCells || pathCells.length < 2) return false;

  let laid = false;
  for (const segment of getRouteSegments(pathCells, trailConnections)) {
    if (segment.length < 2) continue;
    appendRoute(work, "trails", pack.cells.f[segment[0]], segment);
    laid = true;
  }
  return laid;
}

function connectToNetwork(
  work: RouteWork,
  cellId: number,
  canTraverse: (cellId: number) => boolean,
  isExit: (cellId: number) => boolean
): Route | undefined {
  const { pack } = work.worldContext;
  const baseCost = createCostEvaluator(work, {
    isWater: false,
    connections: new Map(),
    landMode: "trails"
  });
  const getCost = (from: number, to: number) => (canTraverse(to) ? baseCost(from, to) : Infinity);
  const pathCells = findPath(cellId, isExit, getCost, pack);
  if (!pathCells) return;

  return appendRoute(work, "trails", pack.cells.f[cellId], pathCells);
}

function appendRoute(
  work: RouteWork,
  group: "trails" | "searoutes" | "railways",
  feature: number,
  pathCells: number[],
  lanePoints?: [number, number, number][]
): Route {
  const { pack } = work.worldContext;
  const points = lanePoints ?? getPoints(work.worldContext, group, pathCells, preparePointsArray(work.worldContext));
  const routeId = getNextId(work.worldContext);
  // Keep the source cells for focused SVG and WebGL rendering. Generated
  // routes used to have only points, so a focus scope omitted valid geometry.
  const newRoute: Route = {
    i: routeId,
    group,
    feature,
    points,
    cells: pathCells,
    ...(group === "searoutes" ? { vessel: "sea" as const } : {}),
    ...(group === "searoutes" && work.harbourLanes ? { geometry: "waterMesh" as const } : {})
  };
  pack.routes.push(newRoute);

  const addConnection = (from: number, to: number, routeId: number) => {
    const routes = pack.cells.routes;

    if (!routes[from]) routes[from] = {};
    routes[from][to] = routeId;

    if (!routes[to]) routes[to] = {};
    routes[to][from] = routeId;
  };

  for (let i = 0; i < pathCells.length; i++) {
    const currentCell = pathCells[i];
    const nextCellId = pathCells[i + 1];
    if (nextCellId !== undefined) addConnection(currentCell, nextCellId, routeId);
  }

  return newRoute as Route;
}
