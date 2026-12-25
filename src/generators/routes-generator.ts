import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import type { BankRouteGraph } from "@/services/bankRouteGraph";
import type { HarbourLanes } from "@/services/harbourLanes";
import { harbourModelEnabled } from "@/services/harbourSiting";
import { NO_RIVER_ROAD_CONVERGENCE, resolveRiverRouteCrossings } from "@/services/riverRouteCrossings";
import { densifyLandRoutePoints } from "@/services/routeRenderGeometry";
import { generateWorldLandConnections } from "@/services/worldLandConnectionRuntime";
import { markLoadRepairCurrent } from "@/simulation/loadRepairs";
import { mapSetting } from "@/simulation/mapOptions";
import type { LandRouteGenerationMode, Route, SeaRouteGenerationMode } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import type { WorldState } from "@/types/WorldState";
import { measureGenerationStep } from "./generationProfiler";
import {
  connectByLand,
  connectFrontier,
  connectPort,
  connectRailway,
  connectRiverPort,
  connectTrail
} from "./routes/connectRoutes";
import { createRoutesData } from "./routes/createRoutesData";
import { clampLandRouteElevationAversion } from "./routes/landRouteCost";
import { getWaterPathCost } from "./routes/pathCost";
import { pruneImpassableRoutes } from "./routes/pruneRoutes";
import { RiverCourses } from "./routes/riverCourses";
import { repairPrunedRouteGaps } from "./routes/routeGapRepair";
import { buildLinks } from "./routes/routeLinks";
import { generateRouteName } from "./routes/routeNames";
import { getRoutePath, getRouteRenderPoints } from "./routes/routePaths";
import {
  areConnected,
  getConnectivityRate,
  getNextId,
  getRoute,
  getRouteLength,
  hasRoad,
  hasSeaRoute,
  isConnected,
  isCrossroad,
  removeRoute
} from "./routes/routeQueries";
import type { RouteWork } from "./routes/routeWork";

/** Roads, trails, sea lanes and river lanes of the world map. The parts are in `routes/`; this keeps their order. */
class RoutesModule implements RouteWork {
  worldContext: WorldContext = worldContext;
  // Set by generate(); the simulation core never imports the live view context (S1).
  viewContext?: Readonly<ViewContext>;
  appServices: AppServices = appServices;
  readonly rivers = new RiverCourses(this);
  harbourLanes: HarbourLanes | null = null;
  bankGraph: BankRouteGraph | null = null;

  generate(
    worldContext: WorldContext,
    viewContext: Readonly<ViewContext> | undefined,
    appServices: AppServices,
    state: WorldState,
    lockedRoutes: Route[] = [],
    seaRouteGenerationMode?: SeaRouteGenerationMode,
    landRouteGenerationMode?: LandRouteGenerationMode
  ) {
    this.worldContext = worldContext;
    this.viewContext = viewContext;
    this.appServices = appServices;
    // Freshly generated routes are what the load-time route repair would produce.
    markLoadRepairCurrent(worldContext.options, "routes");
    const { pack } = state;
    const resolvedSeaRouteGenerationMode =
      seaRouteGenerationMode ?? worldContext.options.seaRouteGenerationMode ?? "augmented";
    const resolvedLandRouteGenerationMode =
      landRouteGenerationMode ?? worldContext.options.landRouteGenerationMode ?? "elevationAware";
    const resolvedLandRouteElevationAversion = clampLandRouteElevationAversion(
      worldContext.options.landRouteElevationAversion
    );
    // Both land and water pathfinders need current river adjacency: water uses
    // it to sail navigable channels, while land uses it to avoid following one.
    measureGenerationStep("sync", () => this.sync());
    worldContext.options.seaRouteGenerationMode = resolvedSeaRouteGenerationMode;
    worldContext.options.landRouteGenerationMode = resolvedLandRouteGenerationMode;
    worldContext.options.landRouteElevationAversion = resolvedLandRouteElevationAversion;
    pack.routes = measureGenerationStep("createRoutesData", () =>
      createRoutesData(this, lockedRoutes, resolvedSeaRouteGenerationMode)
    );
    // River-road convergence (shared bridge sites for CE) never decides which routes
    // survive pruning (0 of 10 seeds, 2026-10-09) and moves FMG roads by < 0.3 px at
    // zoom 1; it runs on demand when CE needs a burg site (getBurgSiteDescriptor).
    pack.cells.routes = measureGenerationStep("buildLinks", () => this.buildLinks(pack.routes));
    measureGenerationStep("resolveRiverRouteCrossings", () =>
      resolveRiverRouteCrossings(worldContext, NO_RIVER_ROAD_CONVERGENCE)
    );
    const prunedRoutes = pruneImpassableRoutes(this, pack);
    pack.prunedRoutes = prunedRoutes;
    pack.cells.routes = measureGenerationStep("buildLinks", () => this.buildLinks(pack.routes));
    // Physical land connections replace every generated land route, so their gaps need no detour.
    // Bank-graph roads (H5) cross rivers only where a crossing can be built: a pruned one is a
    // planning mismatch to measure, not a gap to patch with cell-centre roads.
    if (!worldContext.options.landConnectionGeneration && !harbourModelEnabled(worldContext))
      measureGenerationStep("repair-pruned-route-gaps", () => repairPrunedRouteGaps(this, prunedRoutes));
    if (worldContext.options.landConnectionGeneration) {
      const physical = measureGenerationStep("generateWorldLandConnections", () =>
        generateWorldLandConnections(worldContext, mapSetting("distanceUnit", worldContext))
      );
      if ("routes" in physical) {
        pack.routes = [...pack.routes.filter(route => route.group === "searoutes" || route.lock), ...physical.routes];
        pack.cells.routes = this.buildLinks(pack.routes);
      } else {
        delete worldContext.options.registeredLandConnections;
        console.warn("Physical land connections unresolved", physical.reason);
      }
    }
  }

  /** Reads the rivers of the current pack; `connect*` do it themselves when the rivers changed. */
  sync(): void {
    this.rivers.sync();
  }

  addMeandering(cells: number[], anchors: [number, number][]): [number, number, number][] {
    return this.rivers.addMeandering(cells, anchors);
  }

  getWaterPathCost(current: number, next: number): number {
    return getWaterPathCost(this.worldContext, current, next);
  }

  buildLinks(routes: Route[]): Record<number, Record<number, number>> {
    return buildLinks(this.worldContext, routes);
  }

  /** Joins a cell to the nearest road, trail or burg by a trail. */
  connect(cellId: number): Route | undefined {
    return connectByLand(this, cellId);
  }

  /** Joins a cell to one State's network over its own and unclaimed land. */
  connectFrontier(cellId: number, stateId: number): Route | undefined {
    return connectFrontier(this, cellId, stateId);
  }

  /** Joins a port to another one by sea. */
  connectPort(cellId: number, stateId: number): Route | undefined {
    return connectPort(this, cellId, stateId);
  }

  /** Charts the river lane of a town that became a river port after generation. */
  connectRiverPort(cellId: number): Route | undefined {
    return connectRiverPort(this, cellId);
  }

  /** Lays track between two cells; false when no new track was laid. */
  connectRailway(fromCellId: number, toCellId: number, stateId?: number): boolean {
    return connectRailway(this, fromCellId, toCellId, stateId);
  }

  /** Lays a direct trail between two cells; false when nothing new was laid. */
  connectTrail(fromCellId: number, toCellId: number): boolean {
    return connectTrail(this, fromCellId, toCellId);
  }

  remove(route: Route) {
    removeRoute(this.worldContext, route);
  }

  isConnected(cellId: number): boolean {
    return isConnected(this.worldContext, cellId);
  }

  areConnected(from: number, to: number): boolean {
    return areConnected(this.worldContext, from, to);
  }

  getRoute(from: number, to: number) {
    return getRoute(this.worldContext, from, to);
  }

  getNextId() {
    return getNextId(this.worldContext);
  }

  hasRoad(cellId: number): boolean {
    return hasRoad(this.worldContext, cellId);
  }

  hasSeaRoute(cellId: number): boolean {
    return hasSeaRoute(this.worldContext, cellId);
  }

  isCrossroad(cellId: number): boolean {
    return isCrossroad(this.worldContext, cellId);
  }

  getConnectivityRate(cellId: number): number {
    return getConnectivityRate(this.worldContext, cellId);
  }

  // An approximation that's a few percent too low
  getLength(routeId: number): number {
    return getRouteLength(this.worldContext, routeId);
  }

  generateName(route: { group: string; points: number[][] }): string {
    return generateRouteName(this.worldContext, route);
  }

  densifyLandRoutePoints(points: number[][], pack: PackedGraph = this.worldContext.pack): number[][] {
    return densifyLandRoutePoints(points, pack);
  }

  /** Control points used for SVG/WebGL rendering. Renderers must pass the `pack` they were handed. */
  getRenderPoints(route: Parameters<typeof getRouteRenderPoints>[1], pack?: PackedGraph): number[][] {
    return getRouteRenderPoints(this.worldContext, route, pack);
  }

  getPath(route: Parameters<typeof getRoutePath>[1], pack?: PackedGraph): string {
    return getRoutePath(this.worldContext, route, pack);
  }
}

export const Routes = new RoutesModule();
