import type { WorldContext } from "@/context/worldContext";
import { resolveRiverCrossingsForRoutes } from "@/services/riverRouteCrossings";
import type { PrunedRoute, Route } from "@/types/models";
import { findPath } from "@/utils";
import { isRiverLane } from "@/utils/routeVessel";
import { createCostEvaluator } from "./pathCost";
import { addConnections, getRouteSegments } from "./pathSegments";
import { buildLinks } from "./routeLinks";
import { getPoints, preparePointsArray, snapJunctionEnds } from "./routePoints";
import type { RouteWork } from "./routeWork";

/**
 * A pruned route's gap is repaired only near the route: its bounding box grown by half its
 * larger side, but at least this many grid spacings, bounds both the connectivity check and
 * the detour search.
 */
const DETOUR_REGION_MIN_MARGIN_SPACINGS = 8;

/** Detour searches per network component before an impassable river is given up on. */
const MAX_DETOUR_ATTEMPTS = 8;

/**
 * Removing a land route at an impassable river crossing strands the burgs on it and the
 * routes that joined it. For each such route, label the surviving land network near the
 * route only (see DETOUR_REGION_MIN_MARGIN_SPACINGS) and join each separated component to
 * another one by a detour of the same group, inside the same region. A detour that again
 * meets an impassable crossing blocks that river cell and is searched once more.
 */
export function repairPrunedRouteGaps(work: RouteWork, prunedRoutes: PrunedRoute[]): void {
  const { pack } = work.worldContext;
  const gaps = prunedRoutes.filter(
    record =>
      record.reason === "impassableRiverCrossing" && record.route.group !== "searoutes" && !isRiverLane(record.route)
  );
  if (!gaps.length) return;

  const routeCells = (route: Route) => route.cells ?? route.points.map(point => point[2]);
  const isLandRoute = (route: Route) => route.group !== "searoutes" && !isRiverLane(route);
  const landConnections = new Map<string, boolean>();
  const landLinks = new Map<number, number[]>();
  const addLandRoute = (route: Route) => {
    const cells = routeCells(route);
    addConnections(cells, landConnections);
    for (let i = 1; i < cells.length; i++) {
      if (cells[i - 1] === cells[i]) continue;
      for (const [from, to] of [
        [cells[i - 1], cells[i]],
        [cells[i], cells[i - 1]]
      ]) {
        if (!landLinks.has(from)) landLinks.set(from, []);
        landLinks.get(from)!.push(to);
      }
    }
  };
  for (const route of pack.routes) if (isLandRoute(route)) addLandRoute(route);

  const pointsArray = preparePointsArray(work.worldContext);
  let nextId = Math.max(-1, ...pack.routes.map(route => route.i), ...prunedRoutes.map(({ route }) => route.i)) + 1;
  let added = false;

  for (const record of gaps) {
    const removedCells = routeCells(record.route);
    const inRegion = getGapRegion(work.worldContext, removedCells);

    // Local components of the surviving network that touch the removed route.
    const component = new Map<number, number>();
    const anchors: number[][] = [];
    for (const anchor of removedCells) {
      if (component.has(anchor) || (!pack.cells.burg[anchor] && !landLinks.has(anchor))) continue;
      const id = anchors.length;
      anchors.push([anchor]);
      component.set(anchor, id);
      const queue = [anchor];
      while (queue.length) {
        const cell = queue.pop()!;
        for (const next of landLinks.get(cell) ?? []) {
          if (component.has(next) || !inRegion(next)) continue;
          component.set(next, id);
          queue.push(next);
        }
      }
    }
    for (const anchor of removedCells) {
      const id = component.get(anchor);
      if (id !== undefined && !anchors[id].includes(anchor)) anchors[id].push(anchor);
    }
    if (anchors.length < 2) {
      record.repair = "connected";
      continue;
    }

    const parent = anchors.map((_, id) => id);
    const find = (id: number): number => {
      while (parent[id] !== id) id = parent[id];
      return id;
    };
    const blocked = { cells: new Set<number>(), edges: new Set<string>() };
    blockImpassableCrossings(work.worldContext, record.route, blocked);
    const allowedStates = new Set(removedCells.map(cell => pack.cells.state[cell]).filter(Boolean));
    const baseCost = createCostEvaluator(work, {
      isWater: false,
      connections: landConnections,
      landMode: record.route.group === "roads" ? "roads" : "trails"
    });
    const getCost = (from: number, to: number) => {
      if (blocked.cells.has(to) || blocked.edges.has(`${from}-${to}`) || !inRegion(to)) return Infinity;
      if (pack.cells.state[to] && !allowedStates.has(pack.cells.state[to])) return Infinity;
      return baseCost(from, to);
    };
    const detourRouteIds: number[] = [];
    let joined = 0;

    for (let id = 0; id < anchors.length; id++) {
      if (new Set(anchors.map((_, other) => find(other))).size === 1) break;
      for (let attempt = 0; attempt < MAX_DETOUR_ATTEMPTS; attempt++) {
        const own = find(id);
        const pathCells = findPath(
          anchors[id][0],
          cell => component.has(cell) && find(component.get(cell)!) !== own,
          getCost,
          pack
        );
        if (!pathCells) break;
        const candidates = getRouteSegments(pathCells, landConnections).map(cells => {
          const route: Route = {
            i: -1,
            group: record.route.group,
            feature: record.route.feature,
            points: getPoints(work.worldContext, record.route.group, cells, pointsArray),
            cells
          };
          if (record.route.international) route.international = true;
          return route;
        });
        snapJunctionEnds(work.worldContext, [...pack.routes.filter(isLandRoute), ...candidates], candidates);
        resolveRiverCrossingsForRoutes(work.worldContext, candidates);
        const blockedBefore = blocked.cells.size + blocked.edges.size;
        for (const candidate of candidates) blockImpassableCrossings(work.worldContext, candidate, blocked);
        if (blocked.cells.size + blocked.edges.size > blockedBefore) continue;
        if (candidates.some(route => route.riverCrossings!.some(c => c.plan.kind === "none"))) break;

        for (const route of candidates) {
          route.i = nextId++;
          pack.routes.push(route);
          addLandRoute(route);
          detourRouteIds.push(route.i);
        }
        parent[own] = find(component.get(pathCells.at(-1)!)!);
        joined++;
        added = true;
        break;
      }
    }

    if (detourRouteIds.length) record.detourRouteIds = detourRouteIds;
    const remaining = new Set(anchors.map((_, id) => find(id))).size;
    record.repair = remaining === 1 ? "detoured" : joined ? "partial" : "failed";
  }

  if (added) pack.cells.routes = buildLinks(work.worldContext, pack.routes);
}

/** Bounding box of the cells grown by half its larger side (at least a few grid spacings). */
function getGapRegion(world: WorldContext, cells: number[]): (cellId: number) => boolean {
  const { pack, grid } = world;
  const xs = cells.map(cell => pack.cells.p[cell][0]);
  const ys = cells.map(cell => pack.cells.p[cell][1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const margin = Math.max(
    Math.max(maxX - minX, maxY - minY) / 2,
    DETOUR_REGION_MIN_MARGIN_SPACINGS * (grid?.spacing ?? 0)
  );
  return cellId => {
    const [x, y] = pack.cells.p[cellId];
    return x >= minX - margin && x <= maxX + margin && y >= minY - margin && y <= maxY + margin;
  };
}

/**
 * Blocks the route's step over each river it cannot cross, and the river cells beside that
 * step (burg cells stay reachable).
 */
function blockImpassableCrossings(
  world: WorldContext,
  route: Route,
  blocked: { cells: Set<number>; edges: Set<string> }
): void {
  const { pack } = world;
  for (const crossing of route.riverCrossings ?? []) {
    if (crossing.plan.kind !== "none") continue;
    if (!pack.cells.burg[crossing.cellId]) blocked.cells.add(crossing.cellId);
    let nearest = 1;
    let nearestDistance = Infinity;
    for (let j = 1; j < route.points.length; j++) {
      const [ax, ay] = route.points[j - 1];
      const [bx, by] = route.points[j];
      const distance =
        Math.hypot(crossing.point[0] - ax, crossing.point[1] - ay) +
        Math.hypot(crossing.point[0] - bx, crossing.point[1] - by) -
        Math.hypot(bx - ax, by - ay);
      if (distance < nearestDistance) [nearest, nearestDistance] = [j, distance];
    }
    const step = [route.points[nearest - 1]?.[2], route.points[nearest]?.[2]];
    if (step[0] !== undefined && step[1] !== undefined && step[0] !== step[1])
      blocked.edges.add(`${step[0]}-${step[1]}`).add(`${step[1]}-${step[0]}`);
    for (const cell of step)
      if (cell !== undefined && pack.cells.r[cell] === crossing.riverId && !pack.cells.burg[cell])
        blocked.cells.add(cell);
  }
}
