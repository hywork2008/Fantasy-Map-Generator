import type { WorldContext } from "@/context/worldContext";
import type { Route } from "@/types/models";
import { isRiverLane } from "@/utils/routeVessel";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export interface RoutePatchRequest {
  readonly routeId: number;
  readonly name?: string;
  readonly group?: string;
  readonly lock?: boolean;
}

export interface PatchRouteCommand {
  readonly type: "route.patch";
  readonly payload: RoutePatchRequest;
}

export interface CreateRouteRequest {
  readonly route: Route;
}

export interface CreateRouteCommand {
  readonly type: "route.create";
  readonly payload: CreateRouteRequest;
}

export interface RemoveRouteRequest {
  readonly routeId: number;
}

export interface RemoveRouteCommand {
  readonly type: "route.remove";
  readonly payload: RemoveRouteRequest;
}

export interface ReplaceRoutePointsRequest {
  readonly routeId: number;
  readonly points: readonly (readonly [number, number, number])[];
}

export interface ReplaceRoutePointsCommand {
  readonly type: "route.replacePoints";
  readonly payload: ReplaceRoutePointsRequest;
}

export function patchRoute(world: WorldContext, request: RoutePatchRequest): LegacyMutationOutcome<void> {
  const route = findRoute(world, request.routeId);
  let changed = false;
  if (request.name !== undefined && route.name !== request.name) {
    route.name = request.name;
    changed = true;
  }
  if (request.group !== undefined && route.group !== request.group) {
    route.group = request.group;
    changed = true;
  }
  if (request.lock !== undefined && route.lock !== request.lock) {
    route.lock = request.lock;
    changed = true;
  }
  return { result: undefined, topics: changed ? ["map.networks"] : [] };
}

export function createRoute(world: WorldContext, request: CreateRouteRequest): LegacyMutationOutcome<void> {
  const { route } = request;
  if (!Number.isInteger(route.i) || route.i < 0 || world.pack.routes.some(existing => existing.i === route.i)) {
    throw new Error(`route.create received duplicate or invalid route ${route.i}`);
  }
  assertRoutePoints(world, route);
  const created = { ...route, points: route.points.map(point => [...point] as [number, number, number]) };
  world.pack.routes.push(created);
  connectRoute(world, created);
  return { result: undefined, topics: ["map.networks"] };
}

export function removeRoute(target: CommandTarget, request: RemoveRouteRequest): LegacyMutationOutcome<void> {
  const route = findRoute(target.world, request.routeId);
  target.assertOpaqueDeletesAllowed([{ kind: "route", id: route.i }]);
  disconnectRoute(target.world, route.i);
  const index = target.world.pack.routes.indexOf(route);
  target.world.pack.routes.splice(index, 1);
  return { result: undefined, topics: ["map.networks"] };
}

export function replaceRoutePoints(
  world: WorldContext,
  request: ReplaceRoutePointsRequest
): LegacyMutationOutcome<void> {
  const route = findRoute(world, request.routeId);
  const updated = { ...route, points: request.points.map(point => [...point] as [number, number, number]) };
  assertRoutePoints(world, updated);
  const unchanged =
    route.points.length === updated.points.length &&
    route.points.every((point, index) =>
      point.every((coordinate, coordinateIndex) => coordinate === updated.points[index][coordinateIndex])
    );
  if (unchanged) return { result: undefined, topics: [] };

  disconnectRoute(world, route.i);
  route.points = updated.points;
  connectRoute(world, route);
  return { result: undefined, topics: ["map.networks"] };
}

function findRoute(world: WorldContext, routeId: number): Route {
  if (!Number.isInteger(routeId)) throw new Error(`route command received invalid route ${routeId}`);
  const route = world.pack.routes.find(candidate => candidate.i === routeId);
  if (!route) throw new Error(`route command could not find route ${routeId}`);
  return route;
}

function assertRoutePoints(world: WorldContext, route: Route): void {
  if (route.points.length < 2) throw new Error(`route command requires at least two points for route ${route.i}`);
  const cellCount = world.pack.cells.i.length;
  for (const point of route.points) {
    const cellId = point[2];
    if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount) {
      throw new Error(`route command received invalid cell ${cellId}`);
    }
  }
}

function connectRoute(world: WorldContext, route: Route): void {
  if (isRiverLane(route)) return;
  const routeMap = world.pack.cells.routes;
  for (let index = 0; index < route.points.length - 1; index++) {
    const from = route.points[index][2];
    const to = route.points[index + 1][2];
    if (from === to) continue;
    routeMap[from] ??= {};
    routeMap[to] ??= {};
    routeMap[from][to] = route.i;
    routeMap[to][from] = route.i;
  }
}

function disconnectRoute(world: WorldContext, routeId: number): void {
  const routeMap = world.pack.cells.routes;
  for (const [fromId, connections] of Object.entries(routeMap)) {
    const from = Number(fromId);
    for (const [to, connectedRouteId] of Object.entries(connections)) {
      if (connectedRouteId !== routeId) continue;
      delete connections[Number(to)];
      if (routeMap[Number(to)]) delete routeMap[Number(to)][from];
    }
  }
}
