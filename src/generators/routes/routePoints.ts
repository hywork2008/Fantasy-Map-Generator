import type { WorldContext } from "@/context/worldContext";
import { findClosestCell } from "@/services/worldCellLookup";
import type { Route } from "@/types/models";
import { getPortAnchorPosition, rn } from "@/utils";
import type { Point } from "../voronoi";

const ROUTES_SHARP_ANGLE = 135;

const ROUTES_VERY_SHARP_ANGLE = 115;

export function preparePointsArray(world: WorldContext): Point[] {
  const { pack } = world;
  const { cells, burgs } = pack;
  return cells.p.map(([x, y], cellId) => {
    const burgId = cells.burg[cellId];
    if (burgId) return [burgs[burgId].x, burgs[burgId].y];
    return [x, y];
  });
}

export function getPoints(
  world: WorldContext,
  group: string,
  cells: number[],
  points: Point[]
): [number, number, number][] {
  const { pack } = world;
  const data: [number, number, number][] = cells.map(cellId => {
    const burg = pack.burgs[pack.cells.burg[cellId]];
    const position = group === "searoutes" && burg?.port ? getPortAnchorPosition(pack, burg) : points[cellId];
    return [...position, cellId] as [number, number, number];
  });

  // resolve sharp angles
  if (group !== "searoutes") {
    for (let i = 1; i < cells.length - 1; i++) {
      const cellId = cells[i];
      if (pack.cells.burg[cellId]) continue;

      const [prevX, prevY] = data[i - 1];
      const [currX, currY] = data[i];
      const [nextX, nextY] = data[i + 1];

      const dAx = prevX - currX;
      const dAy = prevY - currY;
      const dBx = nextX - currX;
      const dBy = nextY - currY;
      const angle = Math.abs((Math.atan2(dAx * dBy - dAy * dBx, dAx * dBx + dAy * dBy) * 180) / Math.PI);

      if (angle < ROUTES_SHARP_ANGLE) {
        const middleX = (prevX + nextX) / 2;
        const middleY = (prevY + nextY) / 2;
        let newX: number, newY: number;

        if (angle < ROUTES_VERY_SHARP_ANGLE) {
          newX = rn((currX + middleX * 2) / 3, 2);
          newY = rn((currY + middleY * 2) / 3, 2);
        } else {
          newX = rn((currX + middleX) / 2, 2);
          newY = rn((currY + middleY) / 2, 2);
        }

        if (findClosestCell(newX, newY, undefined, pack) === cellId) {
          // Local only — do NOT write back into the shared points[] array.
          // Mutating the shared array made later routes freeze different coords for the
          // same cell than earlier routes, so stub trails failed to meet the main path
          // at junctions (e.g. Nesia route 151 end vs 166 at cell 3652, ~5 map units apart).
          data[i] = [newX, newY, cellId];
        }
      }
    }
  }

  // Keep one control point per cell. Peak-clip avoidance is applied only when
  // rendering (getRoutePath → routeRenderPoints) so stored geometry stays smooth.
  return data; // [[x, y, cell], [x, y, cell]];
}

// merge routes so that the last cell of one route is the first cell of the next route
export function mergeRoutes(routes: Route[]): Route[] {
  let routesMerged = 0;

  for (let i = 0; i < routes.length; i++) {
    const thisRoute = routes[i];
    if (thisRoute.merged) continue;

    for (let j = i + 1; j < routes.length; j++) {
      const nextRoute = routes[j];
      if (nextRoute.merged) continue;

      if (nextRoute.cells!.at(0) === thisRoute.cells!.at(-1)) {
        routesMerged++;
        thisRoute.cells = thisRoute.cells!.concat(nextRoute.cells!.slice(1));
        if (nextRoute.international) thisRoute.international = true;
        nextRoute.merged = true;
      }
    }
  }

  return routesMerged > 1 ? mergeRoutes(routes) : routes;
}

/**
 * A route that ends by joining another route stops at the raw cell centre, while the joined
 * route may have had its point in that cell eased by the sharp-angle pass in getPoints. Move such
 * a non-settlement end onto the joined route's point so the two meet instead of stopping short.
 */
export function snapJunctionEnds(world: WorldContext, routes: Route[], targets: Route[] = routes): void {
  const { pack } = world;
  const land = routes.filter(route => route.group !== "searoutes" && route.points?.length > 1);
  const interior = new Map<number, [number, number][]>();
  for (const route of land)
    for (let i = 1; i < route.points.length - 1; i++) {
      const [x, y, cell] = route.points[i];
      if (!interior.has(cell)) interior.set(cell, []);
      interior.get(cell)!.push([x, y]);
    }
  const landSet = new Set(land);
  for (const route of targets.filter(route => landSet.has(route)))
    for (const index of [0, route.points.length - 1]) {
      const [x, y, cell] = route.points[index];
      if (pack.cells.burg[cell]) continue;
      let best: [number, number] | undefined;
      let bestDistance = Infinity;
      for (const point of interior.get(cell) ?? []) {
        const distance = Math.hypot(point[0] - x, point[1] - y);
        if (distance < bestDistance) [best, bestDistance] = [point, distance];
      }
      if (best && bestDistance > 1e-7) route.points[index] = [best[0], best[1], cell];
    }
}
