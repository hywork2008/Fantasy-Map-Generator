import type { WorldContext } from "@/context/worldContext";
import { seaLaneEdgeOpen } from "@/services/harbourLanes";
import { sampleEdgeGrade } from "@/services/routeGrade";
import { mapSetting } from "@/simulation/mapOptions";
import type { LandRouteGenerationMode, SeaRouteGenerationMode } from "@/types/models";
import { distanceSquared } from "@/utils";
import { normalizeHeightExponent } from "@/utils/height";
import { MIN_NAVIGABLE_FLUX } from "../river-generator";
import {
  clampLandRouteElevationAversion,
  type LandRouteMode,
  landRouteSensitivity,
  landRouteTerrainMultiplier
} from "./landRouteCost";
import type { RouteWork } from "./routeWork";

const MIN_PASSABLE_SEA_TEMP = -4;

const ROUTE_TYPE_MODIFIERS: Record<string, number> = {
  "-1": 1, // coastline
  "-2": 1.8, // sea
  "-3": 4, // open sea
  "-4": 6, // ocean
  default: 8 // far ocean
};

export function getWaterPathCost(world: WorldContext, current: number, next: number): number {
  const { pack } = world;
  const { h } = pack.cells;
  const haven = pack.cells.haven as typeof pack.cells.haven | undefined;

  const currentIsWater = h[current] < 20;
  const nextIsWater = h[next] < 20;

  // Sea routes enter and leave land only through an official haven. River
  // navigation is modeled by RiverNavigationGraph, not this bidirectional
  // sea-route evaluator.
  if (!currentIsWater && nextIsWater && haven?.[current] === next) {
    return distanceSquared(pack.cells.p[current], pack.cells.p[next]);
  }

  if (currentIsWater && !nextIsWater && haven?.[next] === current) {
    return distanceSquared(pack.cells.p[current], pack.cells.p[next]);
  }

  if (currentIsWater && nextIsWater) {
    return distanceSquared(pack.cells.p[current], pack.cells.p[next]);
  }

  return Infinity;
}

export function createCostEvaluator(
  work: RouteWork,
  {
    isWater,
    connections,
    seaRouteGenerationMode,
    landMode = "roads",
    landRouteGenerationMode,
    bankGraph = false
  }: {
    isWater: boolean;
    connections: Map<string, boolean>;
    seaRouteGenerationMode?: SeaRouteGenerationMode;
    /** Only used when isWater is false. Roads avoid high ground more than trails. */
    landMode?: LandRouteMode;
    /**
     * Which land cost formula to use. Defaults to the map's persisted option, then
     * elevationAware for new generation.
     */
    landRouteGenerationMode?: LandRouteGenerationMode;
    /** Bank-graph roads (H5) may follow a river along its bank: the banks are separate nodes. */
    bankGraph?: boolean;
  }
) {
  const { pack, biomesData, grid, distanceScale } = work.worldContext;
  const sensitivity = landRouteSensitivity(landMode);
  const resolvedLandGenerationMode: LandRouteGenerationMode =
    landRouteGenerationMode ?? work.worldContext.options.landRouteGenerationMode ?? "elevationAware";
  const aversion = clampLandRouteElevationAversion(work.worldContext.options.landRouteElevationAversion);
  // Shared with travel time (route-grade-movement.md): grade is rise/run in real terrain, not
  // the raw pack height index, so a generated road's steepness and its later-computed travel
  // difficulty agree on what "steep" means.
  const heightExponent = normalizeHeightExponent(mapSetting("heightExponent", work.worldContext));
  const isNavigableRiverLeg = (current: number, next: number): boolean => {
    const riverIds = pack.cells.r as Uint16Array | number[] | undefined;
    const flux = pack.cells.fl as Uint16Array | number[] | undefined;
    if (!riverIds || !flux) return false;
    const riverId = riverIds[current];
    return (
      riverId !== 0 &&
      riverId === riverIds[next] &&
      flux[current] >= MIN_NAVIGABLE_FLUX &&
      flux[next] >= MIN_NAVIGABLE_FLUX &&
      work.rivers.adjacency.has(`${current}-${next}`)
    );
  };

  function getLandPathCost(current: number, next: number) {
    if (pack.cells.h[next] < 20) return Infinity; // ignore water cells
    // A route may reach a river port or cross one river cell, but it must
    // never use the navigable channel itself as a longitudinal road.
    if (!bankGraph && isNavigableRiverLeg(current, next)) return Infinity;

    const habitability = biomesData.habitability[pack.cells.biomeCode[next]];
    if (!habitability) return Infinity; // inhabitable cells are not passable (e.g. glacier)

    const habitabilityModifier = 1 + Math.max(100 - habitability, 0) / 1000; // [1, 1.1];
    const connectionModifier = connections.has(`${current}-${next}`) ? 0.5 : 1;
    const burgModifier = pack.cells.burg[next] ? 1 : 3;
    const [x1, y1] = pack.cells.p[current];
    const [x2, y2] = pack.cells.p[next];

    if (resolvedLandGenerationMode === "legacy") {
      // Pre-elevation-aware formula: distanceSquared + weak absolute-height only.
      const distanceCost = distanceSquared(pack.cells.p[current], pack.cells.p[next]);
      const heightModifier = 1 + Math.max(pack.cells.h[next] - 25, 25) / 25;
      return distanceCost * habitabilityModifier * heightModifier * connectionModifier * burgModifier;
    }

    // Linear planar length so multi-hop valleys are not artificially cheap vs few edges
    // (sum of squared lengths under-penalizes many short steps). Terrain mult is capped.
    // Aversion is set from Tools → Regenerate routes. See land-route-elevation-cost.md.
    const run = Math.hypot(x2 - x1, y2 - y1);
    const { grade } = sampleEdgeGrade(current, next, run, {
      distanceScale,
      heightExponent,
      heights: pack.cells.h
    });
    const terrain = landRouteTerrainMultiplier(pack.cells.h[next], grade, sensitivity, aversion);
    return run * habitabilityModifier * terrain * connectionModifier * burgModifier;
  }

  const getLegacyWaterPathCost = (current: number, next: number) => {
    const currentIsWater = pack.cells.h[current] < 20;
    const nextIsWater = pack.cells.h[next] < 20;

    if (!currentIsWater && !nextIsWater) return Infinity;

    if (!currentIsWater) {
      // A coastal port has one official sea entrance: its haven cell.
      if (pack.cells.haven[current] !== next) return Infinity;
    } else if (!nextIsWater) {
      // The same restriction applies when arriving at the destination port.
      if (pack.cells.haven[next] !== current) return Infinity;
    }

    const waterCell = nextIsWater ? next : current;
    if (grid.cells.temp[pack.cells.g[waterCell]] < MIN_PASSABLE_SEA_TEMP) return Infinity; // ignore too cold cells

    const distanceCost = distanceSquared(pack.cells.p[current], pack.cells.p[next]);
    const typeModifier = nextIsWater ? (ROUTE_TYPE_MODIFIERS[pack.cells.t[next]] ?? ROUTE_TYPE_MODIFIERS.default) : 1;
    const connectionModifier = connections.has(`${current}-${next}`) ? 0.5 : 1;
    return distanceCost * typeModifier * connectionModifier;
  };

  const getAugmentedWaterPathCost = (current: number, next: number) => {
    const nextIsWater = pack.cells.h[next] < 20;
    if (nextIsWater && grid.cells.temp[pack.cells.g[next]] < MIN_PASSABLE_SEA_TEMP) return Infinity; // ignore too cold cells

    const distanceCost = getWaterPathCost(work.worldContext, current, next);
    if (distanceCost === Infinity) return Infinity;

    const typeModifier = nextIsWater ? (ROUTE_TYPE_MODIFIERS[pack.cells.t[next]] ?? ROUTE_TYPE_MODIFIERS.default) : 1;
    const connectionModifier = connections.has(`${current}-${next}`) ? 0.5 : 1;

    const pathCost = distanceCost * typeModifier * connectionModifier;
    return pathCost;
  };
  if (!isWater) return getLandPathCost;
  const getWaterCost = seaRouteGenerationMode === "legacy" ? getLegacyWaterPathCost : getAugmentedWaterPathCost;
  // Harbour-model maps (H4b): water cells connect only through an edge the drawn coast leaves
  // clear (a portal), so the cell path is one a lane can follow on the drawn water.
  const lanes = work.harbourLanes;
  if (!lanes) return getWaterCost;
  return (current: number, next: number) =>
    seaLaneEdgeOpen(lanes, current, next) ? getWaterCost(current, next) : Infinity;
}
