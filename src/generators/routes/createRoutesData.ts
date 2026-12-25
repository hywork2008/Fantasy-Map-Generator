import { BankRouteGraph } from "@/services/bankRouteGraph";
import { harbourModelEnabled } from "@/services/harbourSiting";
import { mapSetting } from "@/simulation/mapOptions";
import type { Route, SeaRouteGenerationMode } from "@/types/models";
import { isRiverLane, isSeaLane } from "@/utils/routeVessel";
import { measureGenerationStep } from "../generationProfiler";
import {
  generateAllAdjacentStateTrails,
  generateAutonomousSettlementTrails,
  generateInternationalTrails,
  generateMainRoads,
  generatePeacefulNeighborTrails,
  generateTrails
} from "./landRoutes";
import { addConnections } from "./pathSegments";
import { generateRiverRoutes } from "./riverRoutes";
import { getPoints, mergeRoutes, preparePointsArray, snapJunctionEnds } from "./routePoints";
import type { RouteWork } from "./routeWork";
import { prepareRouteHarbourLanes, recordHarbourLanes, seaLaneJunctions, seaLanePoints } from "./seaLanes";
import {
  generateAllAdjacentStateSeaRoutes,
  generateAutonomousSettlementSeaRoutes,
  generatePeacefulNeighborSeaRoutes,
  generateSeaRoutes
} from "./seaRoutes";

export function createRoutesData(work: RouteWork, routes: Route[], seaRouteGenerationMode: SeaRouteGenerationMode) {
  // Land and water are separate networks. A road at a river port must not
  // cause the river voyage to be treated as already materialized, or vice
  // versa. Locked routes seed only their own network.
  const landConnections = new Map<string, boolean>();
  const waterConnections = new Map<string, boolean>();
  for (const route of routes) {
    if (isRiverLane(route)) continue;
    addConnections(
      route.points.map(point => point[2]),
      route.group === "searoutes" ? waterConnections : landConnections
    );
  }

  // Harbour-model maps (H5): land roads search a graph that keeps the river banks apart.
  work.bankGraph = harbourModelEnabled(work.worldContext)
    ? measureGenerationStep(
        "bankRouteGraph",
        () => new BankRouteGraph(work.worldContext, mapSetting("distanceUnit", work.worldContext))
      )
    : null;
  // Settlement-plan nodes and frontier outposts are population sites, not
  // route endpoints. Every generated network is based on actual burgs.
  const mainRoads = generateMainRoads(work, landConnections);
  const trails = generateTrails(work, landConnections);
  const autonomousSettlementTrails = generateAutonomousSettlementTrails(work, landConnections);
  const internationalTrails = generateInternationalTrails(work, landConnections);
  const peacefulNeighborTrails = generatePeacefulNeighborTrails(work, landConnections);
  const allAdjacentStateTrails = generateAllAdjacentStateTrails(work, landConnections);
  work.harbourLanes = prepareRouteHarbourLanes(work.worldContext);
  const seaRoutes = generateSeaRoutes(work, waterConnections, seaRouteGenerationMode);
  const autonomousSettlementSeaRoutes = generateAutonomousSettlementSeaRoutes(
    work,
    waterConnections,
    seaRouteGenerationMode
  );
  const peacefulNeighborSeaRoutes = generatePeacefulNeighborSeaRoutes(work, waterConnections, seaRouteGenerationMode);
  const allAdjacentStateSeaRoutes = generateAllAdjacentStateSeaRoutes(work, waterConnections, seaRouteGenerationMode);
  const riverRoutes = generateRiverRoutes(work);
  const pointsArray = preparePointsArray(work.worldContext);

  const landGroups: [Route["group"], Route[], boolean][] = [
    ["roads", mergeRoutes(mainRoads), false],
    ["trails", mergeRoutes([...trails, ...autonomousSettlementTrails]), false],
    ["trails", mergeRoutes([...internationalTrails, ...peacefulNeighborTrails, ...allAdjacentStateTrails]), true]
  ];
  // Bank-graph roads (H5) keep a corner sharp where routes meet: at every route end and every node
  // two routes share. Their other corners are rounded.
  const sharp = new Set<number>();
  if (work.bankGraph) {
    const seen = new Set<number>();
    const paths: number[][] = [];
    for (const [, list] of landGroups)
      for (const { cells, merged } of list) {
        if (merged || !cells?.length) continue;
        paths.push(cells);
        sharp.add(cells[0]);
        sharp.add(cells.at(-1)!);
        for (const node of new Set(cells)) {
          if (seen.has(node)) sharp.add(node);
          seen.add(node);
        }
      }
    // A junction's point sits where the roads through it meet best, not at its cell's centre.
    work.bankGraph.placeJunctions(paths, sharp);
  }
  for (const [group, list, international] of landGroups)
    for (const { feature, cells, merged } of list) {
      if (merged) continue;
      const route: Route = work.bankGraph
        ? {
            i: routes.length,
            group,
            feature,
            points: work.bankGraph.routePoints(cells!, sharp),
            cells: cells!.map(node => work.bankGraph!.cellOf(node)).filter((cell, k, all) => cell !== all[k - 1]),
            geometry: "bankGraph"
          }
        : {
            i: routes.length,
            group,
            feature,
            points: getPoints(work.worldContext, group, cells!, pointsArray),
            cells: cells!
          };
      if (international) route.international = true;
      routes.push(route);
    }
  if (work.bankGraph) work.worldContext.pack.bankRoutes = work.bankGraph.record;

  const mergedSeaRoutes = mergeRoutes([
    ...seaRoutes,
    ...autonomousSettlementSeaRoutes,
    ...peacefulNeighborSeaRoutes,
    ...allAdjacentStateSeaRoutes
  ]).filter(route => !route.merged);
  // Where a lane ends on another lane (open water, not a port): that point is never dropped.
  const junctions = seaLaneJunctions(work.worldContext, [...mergedSeaRoutes, ...routes.filter(isSeaLane)]);
  for (const { feature, cells, international } of mergedSeaRoutes) {
    const points = seaLanePoints(work, cells!, pointsArray, junctions);
    if (!points) continue;
    const route: Route = { i: routes.length, group: "searoutes", feature, points, cells: cells!, vessel: "sea" };
    if (work.harbourLanes) route.geometry = "waterMesh";
    if (international) route.international = true;
    routes.push(route);
  }

  for (const riverRoute of riverRoutes) {
    riverRoute.i = routes.length;
    routes.push(riverRoute);
  }

  snapJunctionEnds(work.worldContext, routes);
  recordHarbourLanes(work);
  work.harbourLanes = null;
  work.bankGraph = null;
  return routes;
}
