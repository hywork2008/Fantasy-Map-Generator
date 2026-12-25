import { curveCatmullRom, line } from "d3";
import type { WorldContext } from "@/context/worldContext";
import { routeRenderPoints } from "@/services/routeRenderGeometry";
import { mapSetting } from "@/simulation/mapOptions";
import type { Route } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import { round } from "@/utils";

// Hoisted out of getRoutePath(), which is called once per route on every redraw.
const ROUTE_CURVES: Record<string, import("d3").CurveFactory | import("d3").CurveFactoryLineOnly> = {
  roads: curveCatmullRom.alpha(0.1),
  trails: curveCatmullRom.alpha(0.1),
  searoutes: curveCatmullRom.alpha(0.5),
  railways: curveCatmullRom.alpha(0.1),
  default: curveCatmullRom.alpha(0.1)
};

/**
 * Control points used for SVG/WebGL rendering. Land routes snap each cell to a
 * shared anchor and optionally densify peak-clipping hops; searoutes pass through.
 *
 * Renderers must pass the `pack` they were handed rather than letting this fall back to
 * the module singleton's world — the WebGL route adapter is given a `Readonly<WorldContext>`
 * and has to read cell geometry out of that one.
 */
export function getRouteRenderPoints(
  world: WorldContext,
  route: {
    group: string;
    points: number[][];
    riverRoadConvergence?: Route["riverRoadConvergence"];
    fixedSettlementApproach?: boolean;
    geometry?: Route["geometry"];
  },
  pack?: PackedGraph
): number[][] {
  const drawn = pack && pack !== world.pack ? { ...world, pack } : world;
  return routeRenderPoints(drawn, route, mapSetting("distanceUnit", world));
}

export function getRoutePath(
  world: WorldContext,
  {
    group,
    points,
    registeredConnectionId,
    riverRoadConvergence,
    fixedSettlementApproach,
    geometry
  }: {
    group: string;
    points: number[][];
    registeredConnectionId?: number;
    riverRoadConvergence?: Route["riverRoadConvergence"];
    fixedSettlementApproach?: boolean;
    geometry?: Route["geometry"];
  },
  pack?: PackedGraph
): string {
  if (registeredConnectionId !== undefined) return "";
  // Water lanes laid on the drawn water (H4b) and bank-graph roads (H5) are drawn as stored: a
  // curve would leave the water, or cross a river off its bridge.
  if (riverRoadConvergence || fixedSettlementApproach || geometry === "waterMesh" || geometry === "bankGraph")
    return getRouteRenderPoints(world, { group, points, riverRoadConvergence, fixedSettlementApproach, geometry }, pack)
      .map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`)
      .join("");
  const lineGen = line().curve(ROUTE_CURVES[group] ?? ROUTE_CURVES.default);
  const renderPoints = getRouteRenderPoints(world, { group, points }, pack);
  const path = round(lineGen(renderPoints.map(p => [p[0], p[1]])) as string, 1);
  return path;
}
