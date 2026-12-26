import FlatQueue from "flatqueue";
import { getSimulationMonth, getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import { buildRiverNavigationGraph, mapSetting, type Point } from "@/extensions/hostCore";
import { getRelocatedRouteRevision } from "@/services/relocatedBurgRoutes";
import { calculateLandTravelDays } from "@/services/routeGrade";
import { appStoreStorage } from "@/state/optionLocks";
import { normalizeHeightExponent } from "@/utils/height";
import { isSeaLane } from "@/utils/routeVessel";
import { CaravanMovement, getDraftAnimalType } from "./caravanMovement";
import type { TradeRoutePoint } from "./marketTypes";
import { getPortTransferPenaltyDays, getSurfaceSpeedMultiplier } from "./tradeRouteDuration";

type DrawFn = () => Promise<void>;
type ClearFn = () => void;
type RouteSegmentType = "land" | "sea" | "river";
type RoutePath = {
  points: Point[];
  segments: { type: RouteSegmentType; points: TradeRoutePoint[]; pavedShare?: number }[];
};
type RouteGeometry = { points: number[][]; group?: string };

export type TradeAnimationOptions = {
  displayType: string;
  concurrent: number;
  duration: number;
  landDurationModifier: number;
  segmentChangePause: number;
  markerSize: number;
};

const DEFAULT_OPTIONS: TradeAnimationOptions = {
  displayType: "both",
  concurrent: 30,
  duration: 250,
  landDurationModifier: 5,
  segmentChangePause: 1000,
  markerSize: 4
};

export class TradeAnimationModule {
  private options: TradeAnimationOptions = { ...DEFAULT_OPTIONS };
  private drawFn: DrawFn | null = null;
  private clearFn: ClearFn | null = null;
  private isLayerOnFn: (() => boolean) | null = null;

  // findRoutePath() runs a full Dijkstra search over the cell graph (state arrays sized
  // 3x cell count) — expensive on real maps, and callers (Shipbuilding's daily procurement
  // demand, Caravans, market trade-opportunity scans) repeatedly ask for the same
  // (startCell, endCell) pairs every simulated day, so results are kept until the network they
  // were searched on changes (syncRouteNetwork(), clearRouteCache()).
  private routePathCache = new Map<string, RoutePath | null>();
  /** The network the cached paths were searched on. */
  private routeNetwork: {
    routes: unknown;
    cellRoutes: unknown;
    routeCount: number;
    relocated: number;
    month: number;
  } | null = null;
  private routeLookupCache: {
    isSeaRoute: Map<number, boolean>;
    isPavedRoute: Map<number, boolean>;
    routeById: Map<number, RouteGeometry>;
  } | null = null;
  /**
   * Travel days of one directed route edge, without the port transfer, keyed `from:to:routeId:type`
   * (`getEdgeTravelDays`). Valid for the settings in `edgeDaysSignature` and the route lookup it was
   * read with: cleared with the route cache, or when the caravan, draft-animal, height or scale settings
   * change. A route search relaxes the same edges thousands of times a month (each relaxation re-read the
   * edge's points and graded every leg).
   */
  private edgeDaysCache = new Map<string, number>();
  private edgeDaysSignature = "";
  private edgeDaysHeights: unknown = null;
  /** Each cell's route edges (`cells.routes`), rebuilt when routes are added or removed. */
  private routeEdgesCache: {
    routes: unknown;
    cellRoutes: unknown;
    routeCount: number;
    byCell: Map<number, { toCell: number; routeId?: number; type: RouteSegmentType }[]>;
  } | null = null;
  /** Search arrays reused between route searches; only the states a search touched are reset after it. */
  private searchScratch: { dist: Float64Array; prevCell: Int32Array; prevState: Int32Array; touched: number[] } | null =
    null;

  bind(deps: { draw: DrawFn; clear: ClearFn; isLayerOn: () => boolean }): void {
    this.drawFn = deps.draw;
    this.clearFn = deps.clear;
    this.isLayerOnFn = deps.isLayerOn;
  }

  constructor() {
    try {
      const stored = appStoreStorage("tradeAnimation").getItem("trade-animation");
      if (stored) {
        this.options = { ...DEFAULT_OPTIONS, ...JSON.parse(stored) };
      }
    } catch (e) {
      console.warn("Failed to load trade-animation options from simulation settings", e);
    }
  }

  start(): void {
    if (!this.isLayerOnFn?.()) return;
    this.drawFn?.();
  }

  stop(): void {
    this.clearFn?.();
  }

  restart(): void {
    this.stop();
    this.start();
  }

  sync(): void {
    if (this.isLayerOnFn?.()) this.start();
    else this.stop();
  }

  configure(opts: Partial<TradeAnimationOptions>): void {
    this.options = { ...this.options, ...opts };
    this.sync();
  }

  getOptions(): Readonly<TradeAnimationOptions> {
    return this.options;
  }

  findRoutePath(startCell: number, endCell: number): RoutePath | null {
    if (startCell === endCell) return null;

    this.syncRouteNetwork();
    const movement = CaravanMovement.getOptions();
    const cacheKey = [
      startCell,
      endCell,
      movement.landKmPerDay,
      movement.seaKmPerDay,
      movement.riverKmPerDay,
      movement.gradeEffectStrength,
      movement.merchantRoutePreference
    ].join(":");
    const cached = this.routePathCache.get(cacheKey);
    if (cached !== undefined) return cached;

    this.syncEdgeDaysCache();
    // A sea-only connection is intentionally chosen even when a mixed route is shorter. Ports
    // should use their established sea lane instead of needlessly unloading cargo inland.
    const riverGraph = buildRiverNavigationGraph(getWorldContext().pack);
    const result =
      this.findRoutePathWithAllowedEdges(startCell, endCell, true, riverGraph) ??
      this.findRoutePathWithAllowedEdges(startCell, endCell, false, riverGraph) ??
      this.findWildernessLandPath(startCell, endCell);
    this.routePathCache.set(cacheKey, result);
    return result;
  }

  /**
   * Clears cached pathfinding results. Call whenever the route network or the caravan
   * land/sea/river speed or grade preference changes — either can change which path is shortest.
   */
  clearRouteCache(): void {
    this.routePathCache.clear();
    this.routeLookupCache = null;
    this.edgeDaysCache.clear();
    this.routeEdgesCache = null;
  }

  /**
   * Drops the cached paths when a route was added or removed, or its links or course were redrawn: new ports,
   * mines and towns join the network while the world advances, and a path kept from before them sent the caravans
   * the old way until the map was reloaded (docs/analytics/reload-shipyards-and-routes-20261227.md). A new month
   * drops them too, for what a path also depends on without a route changing: the harbour works and the borders.
   */
  private syncRouteNetwork(): void {
    const { pack } = getWorldContext();
    const routes = pack.routes;
    const cellRoutes = pack.cells.routes;
    const routeCount = routes?.length ?? 0;
    const relocated = getRelocatedRouteRevision();
    const month = getSimulationYear() * 12 + getSimulationMonth();
    const known = this.routeNetwork;
    if (
      known?.routes === routes &&
      known.cellRoutes === cellRoutes &&
      known.routeCount === routeCount &&
      known.relocated === relocated &&
      known.month === month
    )
      return;
    this.clearRouteCache();
    this.routeNetwork = { routes, cellRoutes, routeCount, relocated, month };
  }

  /** Clears the edge travel days when a setting they are graded with has changed since they were cached. */
  private syncEdgeDaysCache(): void {
    const world = getWorldContext();
    const movement = CaravanMovement.getOptions();
    const animal = getDraftAnimalType(undefined);
    const signature = [
      movement.landKmPerDay,
      movement.seaKmPerDay,
      movement.riverKmPerDay,
      movement.gradeEffectStrength,
      movement.merchantRoutePreference,
      animal.speedMultiplier,
      animal.gradeSensitivity,
      normalizeHeightExponent(mapSetting("heightExponent")),
      world.distanceScale,
      world.pack.cells.h.length
    ].join(":");
    if (signature === this.edgeDaysSignature && this.edgeDaysHeights === world.pack.cells.h) return;
    this.edgeDaysSignature = signature;
    this.edgeDaysHeights = world.pack.cells.h;
    this.edgeDaysCache.clear();
  }

  /** Reusable search arrays sized for `size` states, all at their unvisited values. */
  private getSearchScratch(size: number) {
    if (!this.searchScratch || this.searchScratch.dist.length !== size) {
      this.searchScratch = {
        dist: new Float64Array(size).fill(Infinity),
        prevCell: new Int32Array(size).fill(-1),
        prevState: new Int32Array(size).fill(-1),
        touched: []
      };
    }
    return this.searchScratch;
  }

  /** Puts the states a search touched back to unvisited. */
  private resetSearchScratch(scratch: NonNullable<TradeAnimationModule["searchScratch"]>): void {
    for (const state of scratch.touched) {
      scratch.dist[state] = Infinity;
      scratch.prevCell[state] = -1;
      scratch.prevState[state] = -1;
    }
    scratch.touched.length = 0;
  }

  private getRouteLookup(): {
    isSeaRoute: Map<number, boolean>;
    isPavedRoute: Map<number, boolean>;
    routeById: Map<number, RouteGeometry>;
  } {
    if (this.routeLookupCache) return this.routeLookupCache;
    const isSeaRoute = new Map<number, boolean>();
    const isPavedRoute = new Map<number, boolean>();
    const routeById = new Map<number, RouteGeometry>();
    for (const route of getWorldContext().pack.routes) {
      isSeaRoute.set(route.i, isSeaLane(route));
      // Public Works promotes busy trails to "roads"; railways are metalled by definition.
      isPavedRoute.set(route.i, route.group === "roads" || route.group === "railways");
      routeById.set(route.i, route);
    }
    this.routeLookupCache = { isSeaRoute, isPavedRoute, routeById };
    return this.routeLookupCache;
  }

  private findRoutePathWithAllowedEdges(
    startCell: number,
    endCell: number,
    seaOnly: boolean,
    riverGraph: ReturnType<typeof buildRiverNavigationGraph>
  ): RoutePath | null {
    const world = getWorldContext();
    const { cells } = world.pack;
    const cellRoutes = cells.routes ?? {};
    const { isSeaRoute, routeById } = this.getRouteLookup();

    // State encoding: stateId = cell * 3 + mode index. Retaining the prior mode makes the
    // port transfer penalty apply correctly to land/sea/river changes.
    const maxState = cells.h.length * 3;
    const scratch = this.getSearchScratch(maxState);
    try {
      return this.searchRoutePath(startCell, endCell, seaOnly, riverGraph, cellRoutes, isSeaRoute, routeById, scratch);
    } finally {
      this.resetSearchScratch(scratch);
    }
  }

  private searchRoutePath(
    startCell: number,
    endCell: number,
    seaOnly: boolean,
    riverGraph: ReturnType<typeof buildRiverNavigationGraph>,
    cellRoutes: Record<number, Record<number, number>>,
    isSeaRoute: Map<number, boolean>,
    routeById: Map<number, RouteGeometry>,
    scratch: NonNullable<TradeAnimationModule["searchScratch"]>
  ): RoutePath | null {
    const { dist: distArr, prevCell: prevCellArr, prevState: prevStateArr, touched } = scratch;
    // -1 in prevStateArr = came directly from startCell. A state's first write is recorded in `touched`.
    const write = (state: number, cost: number, prevCell: number, prevState: number) => {
      if (distArr[state] === Infinity) touched.push(state);
      distArr[state] = cost;
      prevCellArr[state] = prevCell;
      prevStateArr[state] = prevState;
    };

    // Prevent startCell from ever being re-enqueued.
    for (let modeIndex = 0; modeIndex < 3; modeIndex++) write(startCell * 3 + modeIndex, 0, -1, -1);

    const queue = new FlatQueue<number>();
    for (const edge of this.getOutgoingEdges(startCell, cellRoutes, isSeaRoute, riverGraph)) {
      if (seaOnly && edge.type !== "sea") continue;
      if (!this.canUseWaterAtEndpoint(startCell, edge.toCell, edge.type, startCell, endCell)) continue;
      const cost = this.getEdgeTravelDays(startCell, edge.toCell, edge.routeId, edge.type, undefined, routeById);
      const state = edge.toCell * 3 + this.getModeIndex(edge.type);
      if (cost < distArr[state]) {
        write(state, cost, startCell, prevStateArr[state]);
        queue.push(state, cost);
      }
    }

    while (queue.length) {
      const cost: number = queue.peekValue()!;
      const stateId: number = queue.pop()!;
      if (cost > distArr[stateId]) continue;

      const cell = Math.floor(stateId / 3);
      const previousType = this.getModeType(stateId % 3);

      if (cell === endCell) return this.buildPathResult(stateId, prevCellArr, prevStateArr);

      for (const edge of this.getOutgoingEdges(cell, cellRoutes, isSeaRoute, riverGraph)) {
        if (seaOnly && edge.type !== "sea") continue;
        if (!this.canUseWaterAtEndpoint(cell, edge.toCell, edge.type, startCell, endCell)) continue;
        if (previousType !== edge.type && !this.canTransferModesAt(cell)) continue;
        const edgeCost = this.getEdgeTravelDays(cell, edge.toCell, edge.routeId, edge.type, previousType, routeById);
        const newCost = cost + edgeCost;
        const nextState = edge.toCell * 3 + this.getModeIndex(edge.type);

        if (newCost < distArr[nextState]) {
          write(nextState, newCost, cell, stateId);
          queue.push(nextState, newCost);
        }
      }
    }

    return null;
  }

  /**
   * A newly settled homeland has no trails yet. Pack trains still walk from the
   * capital to a village of the same polity; they do not pioneer a continent-
   * crossing path to a foreign market. Roads and rivers stay preferred.
   */
  private findWildernessLandPath(startCell: number, endCell: number): RoutePath | null {
    const world = getWorldContext();
    const cells = world.pack.cells;
    const neighbors = cells.c;
    const heights = cells.h;
    if (!neighbors || !heights || startCell === endCell) return null;
    if (heights[startCell] < 20 || heights[endCell] < 20) return null;
    const startState = cells.state?.[startCell] || 0;
    const endState = cells.state?.[endCell] || 0;
    if (!startState || startState !== endState) return null;

    const dist = new Float64Array(heights.length).fill(Infinity);
    const prev = new Int32Array(heights.length).fill(-1);
    dist[startCell] = 0;
    const queue = new FlatQueue<number>();
    queue.push(startCell, 0);
    const emptyRoutes = new Map<number, RouteGeometry>();

    while (queue.length) {
      const cost = queue.peekValue()!;
      const cell = queue.pop()!;
      if (cost > dist[cell]) continue;
      if (cell === endCell) return this.buildWildernessPath(endCell, prev);

      for (const next of neighbors[cell] ?? []) {
        if (heights[next] < 20) continue;
        if ((cells.state?.[next] || 0) !== startState) continue;
        const edgeCost = this.getEdgeTravelDays(cell, next, undefined, "land", "land", emptyRoutes);
        if (!Number.isFinite(edgeCost)) continue;
        const newCost = cost + edgeCost;
        if (newCost < dist[next]) {
          dist[next] = newCost;
          prev[next] = cell;
          queue.push(next, newCost);
        }
      }
    }

    return null;
  }

  private buildWildernessPath(endCell: number, prev: Int32Array): RoutePath {
    const cells: number[] = [];
    for (let cell = endCell; cell !== -1; cell = prev[cell]) cells.push(cell);
    cells.reverse();
    if (cells.length < 2) return { points: [], segments: [] };

    const points: TradeRoutePoint[] = cells.map(cellId => {
      const [x, y] = this.getCellPoint(cellId);
      return [x, y, cellId];
    });
    return {
      points: points.map(([x, y]) => [x, y]),
      segments: [{ type: "land", points }]
    };
  }

  private getOutgoingEdges(
    cell: number,
    cellRoutes: Record<number, Record<number, number>>,
    isSeaRoute: Map<number, boolean>,
    riverGraph: ReturnType<typeof buildRiverNavigationGraph>
  ): { toCell: number; routeId?: number; type: RouteSegmentType }[] {
    const routes = getWorldContext().pack.routes;
    const cache = this.routeEdgesCache;
    if (!cache || cache.routes !== routes || cache.cellRoutes !== cellRoutes || cache.routeCount !== routes.length)
      this.routeEdgesCache = { routes, cellRoutes, routeCount: routes.length, byCell: new Map() };
    const byCell = this.routeEdgesCache!.byCell;
    let routeEdges = byCell.get(cell);
    if (!routeEdges) {
      routeEdges = [];
      for (const [toCell, routeId] of Object.entries(cellRoutes[cell] ?? {})) {
        routeEdges.push({ toCell: Number(toCell), routeId, type: isSeaRoute.get(routeId) ? "sea" : "land" });
      }
      byCell.set(cell, routeEdges);
    }
    const riverEdges = riverGraph.getOutgoing(cell);
    if (!riverEdges.length) return routeEdges;
    const edges = [...routeEdges];
    for (const edge of riverEdges) edges.push({ toCell: edge.toCellId, type: "river" });
    return edges;
  }

  /** Water legs may start/end and transfer only at burgs marked as ports. */
  private canUseWaterAtEndpoint(
    fromCell: number,
    toCell: number,
    type: RouteSegmentType,
    startCell: number,
    endCell: number
  ): boolean {
    if (type === "land") return true;
    if (fromCell === startCell && !this.isPortCell(fromCell)) return false;
    if (toCell === endCell && !this.isPortCell(toCell)) return false;
    return true;
  }

  private canTransferModesAt(cell: number): boolean {
    return this.isPortCell(cell);
  }

  private isPortCell(cell: number): boolean {
    const world = getWorldContext();
    const burgId = world.pack.cells.burg[cell];
    return Boolean(burgId && world.pack.burgs[burgId]?.port);
  }

  private getModeIndex(type: RouteSegmentType): number {
    return type === "land" ? 0 : type === "sea" ? 1 : 2;
  }

  private getModeType(index: number): RouteSegmentType {
    return index === 0 ? "land" : index === 1 ? "sea" : "river";
  }

  /**
   * Dijkstra costs are journey days, matching the duration model used for deal eligibility.
   * Route geometry is used where available so winding roads and sea lanes retain their real
   * relative cost; a straight cell-to-cell edge is a safe fallback for incomplete route data.
   * Land edges apply grade multipliers (and optional avoidHardPass pathfinding penalty).
   */
  private getEdgeTravelDays(
    fromCell: number,
    toCell: number,
    routeId: number | undefined,
    type: RouteSegmentType,
    previousType: RouteSegmentType | undefined,
    routeById: Map<number, RouteGeometry>
  ): number {
    // The mode change happens at fromCell, so that burg's harbour works are what shorten it.
    const transferDays = previousType !== undefined && previousType !== type ? getPortTransferPenaltyDays(fromCell) : 0;
    const key = `${fromCell}:${toCell}:${routeId ?? "-"}:${type}`;
    let days = this.edgeDaysCache.get(key);
    if (days === undefined) {
      days = this.getEdgeBaseTravelDays(fromCell, toCell, routeId, type, routeById);
      this.edgeDaysCache.set(key, days);
    }
    return days + transferDays;
  }

  /** `getEdgeTravelDays` without the port transfer: the same for every search under the same settings. */
  private getEdgeBaseTravelDays(
    fromCell: number,
    toCell: number,
    routeId: number | undefined,
    type: RouteSegmentType,
    routeById: Map<number, RouteGeometry>
  ): number {
    const world = getWorldContext();
    const movement = CaravanMovement.getOptions();
    const points = this.extractEdgePoints(fromCell, toCell, routeId, routeById);

    if (type === "sea" || type === "river") {
      const speed = type === "river" ? movement.riverKmPerDay : movement.seaKmPerDay;
      if (speed <= 0) return Infinity;
      let distanceMapUnits = 0;
      for (let index = 0; index < points.length - 1; index++) {
        distanceMapUnits += Math.hypot(
          points[index + 1][0] - points[index][0],
          points[index + 1][1] - points[index][1]
        );
      }
      return (distanceMapUnits * world.distanceScale) / speed;
    }

    if (movement.landKmPerDay <= 0) return Infinity;
    const animal = getDraftAnimalType(undefined);
    const heightExponent = normalizeHeightExponent(mapSetting("heightExponent"));
    const days = calculateLandTravelDays(points, {
      distanceScale: world.distanceScale,
      heightExponent,
      heights: world.pack.cells.h,
      landKmPerDay: movement.landKmPerDay,
      draftSpeedMultiplier: animal.speedMultiplier,
      gradeEffectStrength: movement.gradeEffectStrength,
      sensitivity: animal.gradeSensitivity,
      routePreference: movement.merchantRoutePreference
    });
    if (!Number.isFinite(days)) return Infinity;
    // Trails are slower than metalled track, so Dijkstra prefers a road over a parallel trail of
    // equal length — the same multiplier calculateRouteDurationDays applies to the resulting
    // segment. An off-route wilderness hop has no surface to judge and keeps the plain speed.
    const surface = routeId === undefined ? 1 : getSurfaceSpeedMultiplier(this.isPavedRouteId(routeId) ? 1 : 0);
    return days / surface;
  }

  /** True when this route id is metalled track (`roads`/`railways`) rather than a trail. */
  private isPavedRouteId(routeId: number | undefined): boolean {
    if (routeId === undefined) return false;
    return this.getRouteLookup().isPavedRoute.get(routeId) === true;
  }

  private buildPathResult(terminalState: number, prevCellArr: Int32Array, prevStateArr: Int32Array): RoutePath {
    const cells: number[] = [Math.floor(terminalState / 3)]; // endCell
    const edgeTypes: RouteSegmentType[] = [];
    let state = terminalState;
    while (prevStateArr[state] !== -1) {
      edgeTypes.push(this.getModeType(state % 3));
      cells.push(prevCellArr[state]);
      state = prevStateArr[state];
    }
    edgeTypes.push(this.getModeType(state % 3)); // first hop from startCell
    cells.push(prevCellArr[state]); // startCell
    cells.reverse();
    edgeTypes.reverse();

    if (cells.length < 2) return { points: [], segments: [] };

    const { routeById } = this.getRouteLookup();

    const segments: { type: RouteSegmentType; points: TradeRoutePoint[]; pavedShare?: number }[] = [];
    let currentType: RouteSegmentType = edgeTypes[0];
    // Hop tally for the segment being assembled, so a land leg can record what share of it runs
    // on metalled track (docs/plan/economy-coupling-audit.md L8 stage 2).
    let hops = 0;
    let pavedHops = 0;
    const closeSegment = (type: RouteSegmentType, points: TradeRoutePoint[]): void => {
      segments.push({ type, points, ...(type === "land" && hops > 0 ? { pavedShare: pavedHops / hops } : {}) });
      hops = 0;
      pavedHops = 0;
    };

    const firstRouteId = getWorldContext().pack.cells.routes[cells[0]]?.[cells[1]];
    const firstEdge = this.extractEdgePoints(cells[0], cells[1], firstRouteId, routeById);
    let currentPoints: TradeRoutePoint[] = firstEdge.map(p => [p[0], p[1], p[2]] as TradeRoutePoint);
    hops = 1;
    pavedHops = this.isPavedRouteId(firstRouteId) ? 1 : 0;

    for (let i = 1; i < cells.length - 1; i++) {
      const fromCell = cells[i];
      const toCell = cells[i + 1];
      const type: RouteSegmentType = edgeTypes[i];

      if (type !== currentType) {
        const closingPoints = currentPoints;
        currentPoints = [currentPoints[currentPoints.length - 1]];
        closeSegment(currentType, closingPoints);
        currentType = type;
      }

      const routeId = getWorldContext().pack.cells.routes[fromCell]?.[toCell];
      hops++;
      if (this.isPavedRouteId(routeId)) pavedHops++;
      const edgePoints = this.extractEdgePoints(fromCell, toCell, routeId, routeById);

      let k = 0;
      while (k < edgePoints.length && edgePoints[k][2] === fromCell) k++;
      if (k === 0) k = 1;
      else if (k >= edgePoints.length) k = edgePoints.length - 1;
      for (; k < edgePoints.length; k++) {
        currentPoints.push([edgePoints[k][0], edgePoints[k][1], edgePoints[k][2]]);
      }
    }
    closeSegment(currentType, currentPoints);

    const firstSeg = segments[0].points;
    const lastSeg = segments[segments.length - 1].points;
    const startPt = this.getCellPoint(cells[0]);
    const endPt = this.getCellPoint(cells[cells.length - 1]);
    firstSeg[0] = [startPt[0], startPt[1], cells[0]];
    lastSeg[lastSeg.length - 1] = [endPt[0], endPt[1], cells[cells.length - 1]];

    const points: Point[] = [];
    for (let si = 0; si < segments.length; si++) {
      for (let pk = 0; pk < segments[si].points.length; pk++) {
        if (pk === 0 && si > 0) continue;
        const p = segments[si].points[pk];
        points.push([p[0], p[1]]);
      }
    }

    return { points, segments };
  }

  private extractEdgePoints(
    fromCell: number,
    toCell: number,
    routeId: number | undefined,
    routeById: Map<number, RouteGeometry>
  ): [number, number, number][] {
    const fallback = (): [number, number, number][] => [
      [...this.getCellPoint(fromCell), fromCell] as [number, number, number],
      [...this.getCellPoint(toCell), toCell] as [number, number, number]
    ];

    if (routeId === undefined) return fallback();
    const route = routeById.get(routeId);
    if (!route) return fallback();

    const pts = route.points;
    if (!pts) return fallback();

    for (let i = 0; i < pts.length - 1; i++) {
      const cellA = pts[i][2];
      const cellB = pts[i + 1][2];

      if (cellA === fromCell && cellB === toCell) {
        let start = i;
        while (start > 0 && pts[start - 1][2] === fromCell) start--;
        let end = i + 1;
        while (end + 1 < pts.length && pts[end + 1][2] === toCell) end++;
        return pts.slice(start, end + 1).map(p => [p[0], p[1], p[2]] as [number, number, number]);
      }

      if (cellA === toCell && cellB === fromCell) {
        let start = i;
        while (start > 0 && pts[start - 1][2] === toCell) start--;
        let end = i + 1;
        while (end + 1 < pts.length && pts[end + 1][2] === fromCell) end++;
        return pts
          .slice(start, end + 1)
          .reverse()
          .map(p => [p[0], p[1], p[2]] as [number, number, number]);
      }
    }

    return fallback();
  }

  private getCellPoint(cellId: number): Point {
    const burgId = getWorldContext().pack.cells.burg[cellId];
    const burg = burgId ? getWorldContext().pack.burgs[burgId] : null;
    return burg ? [burg.x, burg.y] : getWorldContext().pack.cells.p[cellId];
  }

  getDefaultOptions() {
    return DEFAULT_OPTIONS;
  }
}

export const TradeAnimation = new TradeAnimationModule();
