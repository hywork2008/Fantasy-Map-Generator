import type { WorldContext } from "@/context/worldContext";
import type { Route } from "@/types/models";

// utility functions
export function isConnected(world: WorldContext, cellId: number): boolean {
  const { pack } = world;
  const routes = pack.cells.routes;
  return routes[cellId] && Object.keys(routes[cellId]).length > 0;
}

export function getNextId(world: WorldContext) {
  const { pack } = world;
  return pack.routes.length ? Math.max(...pack.routes.map(r => r.i)) + 1 : 0;
}

export function hasSeaRoute(world: WorldContext, cellId: number): boolean {
  const { pack } = world;
  return Object.values(pack.cells.routes[cellId] ?? {}).some(routeId =>
    pack.routes.some(route => route.i === routeId && route.group === "searoutes")
  );
}

export function areConnected(world: WorldContext, from: number, to: number): boolean {
  const { pack } = world;
  const routeId = pack.cells.routes[from]?.[to];
  return routeId !== undefined;
}

export function getRoute(world: WorldContext, from: number, to: number) {
  const { pack } = world;
  const routeId = pack.cells.routes[from]?.[to];
  if (routeId === undefined) return null;

  const route = pack.routes.find(route => route.i === routeId);
  if (!route) return null;

  return route;
}

export function hasRoad(world: WorldContext, cellId: number): boolean {
  const { pack } = world;
  const connections = pack.cells.routes[cellId];
  if (!connections) return false;

  return Object.values(connections).some(routeId => {
    const route = pack.routes.find(route => route.i === routeId);
    if (!route) return false;
    return route.group === "roads";
  });
}

export function isCrossroad(world: WorldContext, cellId: number): boolean {
  const { pack } = world;
  const connections = pack.cells.routes[cellId];
  if (!connections) return false;
  if (Object.keys(connections).length > 3) return true;
  const roadConnections = Object.values(connections).filter(routeId => {
    const route = pack.routes.find(route => route.i === routeId);
    return route?.group === "roads";
  });
  return roadConnections.length > 2;
}

export function getConnectivityRate(world: WorldContext, cellId: number): number {
  const { pack } = world;
  const connections = pack.cells.routes[cellId];
  if (!connections) return 0;

  const connectivityRateMap: Record<string, number> = {
    roads: 0.2,
    trails: 0.1,
    searoutes: 0.2,
    default: 0.1
  };

  const connectivity = Object.values(connections).reduce((acc, routeId) => {
    const route = pack.routes.find(route => route.i === routeId);
    if (!route) return acc;
    const rate = connectivityRateMap[route.group] ?? connectivityRateMap.default;
    return acc + rate;
  }, 0.8);

  return connectivity;
}

// An approximation that's a few percent too low
export function getRouteLength(world: WorldContext, routeId: number): number {
  const route = world.pack.routes.find(r => r.i === routeId);
  if (!route?.points || route.points.length < 2) return 0;

  let length = 0;
  for (let i = 1; i < route.points.length; i++) {
    const [x1, y1] = route.points[i - 1];
    const [x2, y2] = route.points[i];
    length += Math.hypot(x2 - x1, y2 - y1);
  }
  return length;
}

export function removeRoute(world: WorldContext, route: Route) {
  const { pack } = world;
  const routes = pack.cells.routes;

  for (const point of route.points) {
    const from = point[2];
    if (!routes[from]) continue;

    for (const [to, routeId] of Object.entries(routes[from])) {
      if (routeId === route.i) {
        delete routes[from][parseInt(to, 10)];
        delete routes[parseInt(to, 10)][from];
      }
    }
  }

  pack.routes = pack.routes.filter(r => r.i !== route.i);
}
