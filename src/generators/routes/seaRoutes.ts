import type { Burg, Route, SeaRouteGenerationMode, State } from "@/types/models";
import { TIME } from "@/utils/debug";
import { allowsGeneratedSeaLanes } from "@/utils/frontierStartMode";
import type { Point } from "../voronoi";
import { addCoastalBackboneEdges, calculateAugmentedEdges, calculateUrquhartEdges } from "./burgEdges";
import {
  type FeatureBurgGroup,
  getSortedBurgPairs,
  type StateFeatureBurgGroup,
  sortBurgsByFeature,
  sortBurgsByStateAndFeature
} from "./burgGroups";
import { addConnections, findPathSegments } from "./pathSegments";
import { allowsInternationalSeaRoutes, getAllAdjacentStatePairs, getPeacefulNeighborStatePairs } from "./routePolicy";
import type { RouteWork } from "./routeWork";
import { opensSeaLane } from "./seaLanes";

export function generateSeaRoutes(
  work: RouteWork,
  connections: Map<string, boolean>,
  seaRouteGenerationMode: SeaRouteGenerationMode
) {
  const { pack } = work.worldContext;
  TIME && console.time("generateSeaRoutes");
  if (!allowsGeneratedSeaLanes(work.worldContext.options)) {
    TIME && console.timeEnd("generateSeaRoutes");
    return [];
  }
  const international = allowsInternationalSeaRoutes(work.worldContext);
  const portGroups: Array<FeatureBurgGroup & Partial<Pick<StateFeatureBurgGroup, "stateId">>> = international
    ? sortBurgsByFeature(pack.burgs).portsByFeature
    : sortBurgsByStateAndFeature(pack.burgs).portsByStateFeature;
  const seaRoutes: Route[] = [];

  for (const portGroup of portGroups) {
    const { feature } = portGroup;
    // Drain-resolved inland ports share burg.port with the ocean but are not
    // sea ports. Only a true ocean haven may open a sea lane.
    const featurePorts = portGroup.burgs.filter(burg => opensSeaLane(work, burg));
    if (featurePorts.length < 2) continue;
    const points = featurePorts.map(burg => [burg.x, burg.y] as Point);
    const allPortEdges =
      seaRouteGenerationMode === "augmented" ? calculateAugmentedEdges(points) : calculateUrquhartEdges(points);
    const coastalPortIndices = featurePorts.map((_, index) => index);
    const portEdges =
      seaRouteGenerationMode === "augmented"
        ? addCoastalBackboneEdges(points, allPortEdges, coastalPortIndices)
        : allPortEdges;

    portEdges.forEach(([fromId, toId]) => {
      const start = featurePorts[fromId].cell;
      const exit = featurePorts[toId].cell;
      const segments = findPathSegments(work, {
        isWater: true,
        connections,
        start,
        exit,
        stateId: international ? undefined : portGroup.stateId,
        seaRouteGenerationMode
      });
      for (const segment of segments) {
        addConnections(segment, connections);
        seaRoutes.push({
          feature,
          cells: segment
        } as Route);
      }
    });
  }

  TIME && console.timeEnd("generateSeaRoutes");
  return seaRoutes;
}

/** Creates local sea lanes between autonomous ports sharing the same water feature. */
export function generateAutonomousSettlementSeaRoutes(
  work: RouteWork,
  connections: Map<string, boolean>,
  seaRouteGenerationMode: SeaRouteGenerationMode
) {
  const { pack } = work.worldContext;
  // Keep autonomous ports out of the pre-State route pass for the same reason as local trails.
  if (!pack.cells.state || !allowsGeneratedSeaLanes(work.worldContext.options)) return [];

  const portsByFeature = new Map<number, Burg[]>();
  for (const burg of pack.burgs) {
    if (!burg?.i || burg.removed || burg.state || !opensSeaLane(work, burg)) continue;
    const portFeature = burg.port;
    if (!portFeature) continue;
    const ports = portsByFeature.get(portFeature) ?? [];
    ports.push(burg);
    portsByFeature.set(portFeature, ports);
  }

  const seaRoutes: Route[] = [];
  for (const [feature, ports] of portsByFeature) {
    if (ports.length < 2) continue;
    const points = ports.map(port => [port.x, port.y] as Point);
    const allPortEdges =
      seaRouteGenerationMode === "augmented" ? calculateAugmentedEdges(points) : calculateUrquhartEdges(points);
    const portEdges =
      seaRouteGenerationMode === "augmented"
        ? addCoastalBackboneEdges(
            points,
            allPortEdges,
            ports.map((_, index) => index)
          )
        : allPortEdges;

    for (const [fromId, toId] of portEdges) {
      const segments = findPathSegments(work, {
        isWater: true,
        connections,
        start: ports[fromId].cell,
        exit: ports[toId].cell,
        seaRouteGenerationMode
      });
      for (const segment of segments) {
        addConnections(segment, connections);
        seaRoutes.push({ feature, cells: segment } as Route);
      }
    }
  }

  return seaRoutes;
}

/** Adds one sea lane for every peaceful neighboring State pair sharing a navigable water feature. */
export function generatePeacefulNeighborSeaRoutes(
  work: RouteWork,
  connections: Map<string, boolean>,
  seaRouteGenerationMode: SeaRouteGenerationMode
) {
  return generateNeighborSeaRoutes(
    work,
    connections,
    seaRouteGenerationMode,
    getPeacefulNeighborStatePairs(work.worldContext)
  );
}

/** Adds low-grade sea lanes for all adjacent States, irrespective of their current diplomatic relation. */
export function generateAllAdjacentStateSeaRoutes(
  work: RouteWork,
  connections: Map<string, boolean>,
  seaRouteGenerationMode: SeaRouteGenerationMode
) {
  return generateNeighborSeaRoutes(
    work,
    connections,
    seaRouteGenerationMode,
    getAllAdjacentStatePairs(work.worldContext)
  );
}

function generateNeighborSeaRoutes(
  work: RouteWork,
  connections: Map<string, boolean>,
  seaRouteGenerationMode: SeaRouteGenerationMode,
  statePairs: ReadonlyArray<[State, State]>
) {
  const { pack } = work.worldContext;
  if (!allowsGeneratedSeaLanes(work.worldContext.options)) return [];
  const seaRoutes: Route[] = [];

  for (const [firstState, secondState] of statePairs) {
    const firstPorts = pack.burgs.filter(burg => burg.state === firstState.i && opensSeaLane(work, burg));
    const secondPorts = pack.burgs.filter(burg => burg.state === secondState.i && opensSeaLane(work, burg));
    const pairs = getSortedBurgPairs(firstPorts, secondPorts, (firstPort, secondPort) =>
      Boolean(firstPort.port && firstPort.port === secondPort.port)
    );
    const connectedFeatures = new Set<number>();

    for (const [from, to] of pairs) {
      const feature = from.port as number;
      if (connectedFeatures.has(feature)) continue;
      const segments = findPathSegments(work, {
        isWater: true,
        connections,
        start: from.cell,
        exit: to.cell,
        seaRouteGenerationMode
      });
      if (!segments.length) continue;
      for (const segment of segments) {
        addConnections(segment, connections);
        seaRoutes.push({ feature, cells: segment, international: true } as Route);
      }
      connectedFeatures.add(feature);
    }
  }

  return seaRoutes;
}
