import type { WorldContext } from "@/context/worldContext";
import type { Burg, LandRouteGenerationMode, Route, SeaRouteGenerationMode } from "@/types/models";
import { findPath } from "@/utils";
import type { LandRouteMode } from "./landRouteCost";
import { createCostEvaluator } from "./pathCost";
import type { RouteWork } from "./routeWork";

export function addConnections(segment: number[], connections: Map<string, boolean>) {
  for (let i = 0; i < segment.length; i++) {
    const cellId = segment[i];
    const nextCellId = segment[i + 1];
    if (nextCellId !== undefined) {
      connections.set(`${cellId}-${nextCellId}`, true);
      connections.set(`${nextCellId}-${cellId}`, true);
    }
  }
}

export function getGroupConnections(world: WorldContext, group: Route["group"]): Map<string, boolean> {
  const connections = new Map<string, boolean>();
  for (const route of world.pack.routes) {
    if (route.group !== group) continue;
    addConnections(
      route.points.map(point => point[2]),
      connections
    );
  }
  return connections;
}

export function getRouteSegments(pathCells: number[], connections: Map<string, boolean>) {
  const segments = [];
  let segment = [];

  for (let i = 0; i < pathCells.length; i++) {
    const cellId = pathCells[i];
    const nextCellId = pathCells[i + 1];
    const isConnected = connections.has(`${cellId}-${nextCellId}`) || connections.has(`${nextCellId}-${cellId}`);

    if (isConnected) {
      if (segment.length) {
        // segment stepped into existing segment
        segment.push(pathCells[i]);
        segments.push(segment);
        segment = [];
      }
      continue;
    }

    segment.push(pathCells[i]);
  }

  if (segment.length > 1) segments.push(segment);

  return segments;
}

export function findPathSegments(
  work: RouteWork,
  {
    isWater,
    connections,
    start,
    exit,
    stateId,
    allowedStateIds,
    allowedCells,
    seaRouteGenerationMode,
    landMode,
    landRouteGenerationMode
  }: {
    isWater: boolean;
    connections: Map<string, boolean>;
    start: number;
    exit: number;
    stateId?: number;
    /** Non-zero State ids permitted for a cross-border trail. Unclaimed cells remain traversable. */
    allowedStateIds?: ReadonlySet<number>;
    /** Optional spatial boundary for a local settlement network. */
    allowedCells?: ReadonlySet<number>;
    seaRouteGenerationMode?: SeaRouteGenerationMode;
    landMode?: LandRouteMode;
    landRouteGenerationMode?: LandRouteGenerationMode;
  }
) {
  const { pack } = work.worldContext;
  if (!isWater && work.bankGraph)
    return findBankPathSegments(work, {
      connections,
      start,
      exit,
      stateId,
      allowedStateIds,
      allowedCells,
      landMode,
      landRouteGenerationMode
    });
  const baseCost = createCostEvaluator(work, {
    isWater,
    connections,
    seaRouteGenerationMode,
    landMode,
    landRouteGenerationMode
  });
  const getCost = (from: number, to: number) => {
    if (allowedCells && !allowedCells.has(to)) return Infinity;
    if (stateId && pack.cells.state[to] !== 0 && pack.cells.state[to] !== stateId) return Infinity;
    if (allowedStateIds && pack.cells.state[to] !== 0 && !allowedStateIds.has(pack.cells.state[to])) return Infinity;
    return baseCost(from, to);
  };
  const pathCells = findPath(start, current => current === exit, getCost, pack);
  if (!pathCells) return [];
  const segments = getRouteSegments(pathCells, connections);
  return segments;
}

/**
 * Bank-graph search (H5): nodes are the banks of the cells rivers divide; `start` and `exit` are
 * nodes (`landNode`). Moves between cells cost what they cost on the cell graph; a crossing costs
 * its length and its burden (bankRouteGraph.ts). Segments are node paths.
 */
function findBankPathSegments(
  work: RouteWork,
  {
    connections,
    start,
    exit,
    stateId,
    allowedStateIds,
    allowedCells,
    landMode,
    landRouteGenerationMode
  }: {
    connections: Map<string, boolean>;
    start: number;
    exit: number;
    stateId?: number;
    allowedStateIds?: ReadonlySet<number>;
    allowedCells?: ReadonlySet<number>;
    landMode?: LandRouteMode;
    landRouteGenerationMode?: LandRouteGenerationMode;
  }
): number[][] {
  const { pack } = work.worldContext;
  const bank = work.bankGraph!;
  const cellCost = createCostEvaluator(work, {
    isWater: false,
    connections: new Map(),
    landMode,
    landRouteGenerationMode,
    bankGraph: true
  });
  const getCost = (from: number, to: number) => {
    const fromCell = bank.cellOf(from),
      toCell = bank.cellOf(to);
    if (allowedCells && !allowedCells.has(toCell)) return Infinity;
    const state = pack.cells.state[toCell];
    if (stateId && state !== 0 && state !== stateId) return Infinity;
    if (allowedStateIds && state !== 0 && !allowedStateIds.has(state)) return Infinity;
    let cost: number;
    if (fromCell === toCell) cost = bank.crossing(from, to)?.cost ?? Infinity;
    else {
      cost = cellCost(fromCell, toCell);
      if (cost === Infinity || !bank.edgeOpen(from, to)) return Infinity;
    }
    return connections.has(`${from}-${to}`) ? cost * 0.5 : cost;
  };
  const path = findPath(start, current => current === exit, getCost, bank.graph);
  if (!path) return [];
  return getRouteSegments(path, connections);
}

/** The node a town's land roads start and end at: its bank on harbour-model maps (H5), else its cell. */
export function landNode(work: RouteWork, burg: Burg): number {
  return work.bankGraph ? work.bankGraph.burgNode(burg) : burg.cell;
}
