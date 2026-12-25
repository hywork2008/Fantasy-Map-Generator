import type { Route, State } from "@/types/models";
import { TIME } from "@/utils/debug";
import type { Point } from "../voronoi";
import { calculateUrquhartEdges } from "./burgEdges";
import {
  getAutonomousBurgGroups,
  getSortedBurgPairs,
  sortBurgsByFeature,
  sortBurgsByStateAndFeature
} from "./burgGroups";
import { getDomesticRoadHubs } from "./domesticRoadHubs";
import { addConnections, findPathSegments, landNode } from "./pathSegments";
import { allowsInternationalTrails, getAllAdjacentStatePairs, getPeacefulNeighborStatePairs } from "./routePolicy";
import type { RouteWork } from "./routeWork";

export function generateMainRoads(work: RouteWork, connections: Map<string, boolean>) {
  const { pack } = work.worldContext;
  TIME && console.time("generateMainRoads");
  const { burgsByStateFeature } = sortBurgsByStateAndFeature(pack.burgs);
  const mainRoads: Route[] = [];

  for (const { feature, stateId, burgs: featureBurgs } of burgsByStateFeature) {
    const roadHubs = getDomesticRoadHubs(work.worldContext, featureBurgs);
    const points = roadHubs.map(burg => [burg.x, burg.y] as Point);
    const urquhartEdges = calculateUrquhartEdges(points);
    urquhartEdges.forEach(([fromId, toId]) => {
      const start = landNode(work, roadHubs[fromId]);
      const exit = landNode(work, roadHubs[toId]);

      const segments = findPathSegments(work, {
        isWater: false,
        connections,
        start,
        exit,
        stateId,
        landMode: "roads"
      });
      for (const segment of segments) {
        addConnections(segment, connections);
        mainRoads.push({ feature, cells: segment } as Route);
      }
    });
  }

  TIME && console.timeEnd("generateMainRoads");
  return mainRoads;
}

export function generateTrails(work: RouteWork, connections: Map<string, boolean>) {
  const { pack } = work.worldContext;
  TIME && console.time("generateTrails");
  const { burgsByStateFeature } = sortBurgsByStateAndFeature(pack.burgs);
  const trails: Route[] = [];

  for (const { feature, stateId, burgs: featureBurgs } of burgsByStateFeature) {
    const points = featureBurgs.map(burg => [burg.x, burg.y] as Point);
    const urquhartEdges = calculateUrquhartEdges(points);
    urquhartEdges.forEach(([fromId, toId]) => {
      const start = landNode(work, featureBurgs[fromId]);
      const exit = landNode(work, featureBurgs[toId]);

      const segments = findPathSegments(work, {
        isWater: false,
        connections,
        start,
        exit,
        stateId,
        landMode: "trails"
      });
      for (const segment of segments) {
        addConnections(segment, connections);
        trails.push({ feature, cells: segment } as Route);
      }
    });
  }

  TIME && console.timeEnd("generateTrails");
  return trails;
}

/** Creates local low-grade trails for autonomous settlements without traversing State territory. */
export function generateAutonomousSettlementTrails(work: RouteWork, connections: Map<string, boolean>) {
  // Non-standard map generation runs Routes once before States initializes cells.state.
  // The second Routes pass, after State ownership is known, materializes these local networks.
  if (!work.worldContext.pack.cells.state) return [];

  const trails: Route[] = [];
  const unclaimedOnly = new Set<number>();

  for (const { feature, burgs, allowedCells } of getAutonomousBurgGroups(work.worldContext)) {
    const points = burgs.map(burg => [burg.x, burg.y] as Point);
    for (const [fromId, toId] of calculateUrquhartEdges(points)) {
      const segments = findPathSegments(work, {
        isWater: false,
        connections,
        start: landNode(work, burgs[fromId]),
        exit: landNode(work, burgs[toId]),
        allowedStateIds: unclaimedOnly,
        allowedCells,
        landMode: "trails"
      });
      for (const segment of segments) {
        addConnections(segment, connections);
        trails.push({ feature, cells: segment } as Route);
      }
    }
  }

  return trails;
}

/**
 * Adds sparse cross-border trails between geometrically neighbouring burgs.
 * Unlike main roads, capitals receive no special treatment. The path may use
 * either endpoint State and unclaimed land, but cannot become a shortcut
 * across a third State.
 */
export function generateInternationalTrails(work: RouteWork, connections: Map<string, boolean>) {
  if (!allowsInternationalTrails(work.worldContext)) return [];

  const { pack } = work.worldContext;
  TIME && console.time("generateInternationalTrails");
  const { burgsByFeature } = sortBurgsByFeature(pack.burgs);
  const internationalTrails: Route[] = [];

  for (const { feature, burgs } of burgsByFeature) {
    const points = burgs.map(burg => [burg.x, burg.y] as Point);
    for (const [fromId, toId] of calculateUrquhartEdges(points)) {
      const from = burgs[fromId];
      const to = burgs[toId];
      if (from.state === to.state || !from.state || !to.state) continue;

      const segments = findPathSegments(work, {
        isWater: false,
        connections,
        start: landNode(work, from),
        exit: landNode(work, to),
        allowedStateIds: new Set([from.state, to.state]),
        landMode: "trails"
      });
      for (const segment of segments) {
        addConnections(segment, connections);
        internationalTrails.push({ feature, cells: segment, international: true } as Route);
      }
    }
  }

  TIME && console.timeEnd("generateInternationalTrails");
  return internationalTrails;
}

/**
 * Adds one practical border crossing for every peaceful neighboring State pair on each shared land feature.
 * This is deliberately pair-based instead of filtering a global Delaunay graph, so an ineligible neighboring
 * State cannot consume the one candidate edge that would otherwise connect two eligible States.
 */
export function generatePeacefulNeighborTrails(work: RouteWork, connections: Map<string, boolean>) {
  return generateNeighborTrails(work, connections, getPeacefulNeighborStatePairs(work.worldContext));
}

/** Adds low-grade border trails for all adjacent States, irrespective of their current diplomatic relation. */
export function generateAllAdjacentStateTrails(work: RouteWork, connections: Map<string, boolean>) {
  return generateNeighborTrails(work, connections, getAllAdjacentStatePairs(work.worldContext));
}

function generateNeighborTrails(
  work: RouteWork,
  connections: Map<string, boolean>,
  statePairs: ReadonlyArray<[State, State]>
) {
  const { pack } = work.worldContext;
  const trails: Route[] = [];

  for (const [firstState, secondState] of statePairs) {
    const firstBurgs = pack.burgs.filter(burg => Boolean(burg?.i && !burg.removed && burg.state === firstState.i));
    const secondBurgs = pack.burgs.filter(burg => Boolean(burg?.i && !burg.removed && burg.state === secondState.i));
    const pairs = getSortedBurgPairs(firstBurgs, secondBurgs, (firstBurg, secondBurg) =>
      Boolean(firstBurg.feature && firstBurg.feature === secondBurg.feature)
    );
    const connectedFeatures = new Set<number>();

    for (const [from, to] of pairs) {
      const feature = from.feature as number;
      if (connectedFeatures.has(feature)) continue;
      const segments = findPathSegments(work, {
        isWater: false,
        connections,
        start: landNode(work, from),
        exit: landNode(work, to),
        allowedStateIds: new Set([firstState.i, secondState.i]),
        landMode: "trails"
      });
      if (!segments.length) continue;
      for (const segment of segments) {
        addConnections(segment, connections);
        trails.push({ feature, cells: segment, international: true } as Route);
      }
      connectedFeatures.add(feature);
    }
  }

  return trails;
}
