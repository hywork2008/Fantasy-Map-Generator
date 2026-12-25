import { getMarkets, getRailwayLinks, getSimulationMonth, getWorldContext } from "@/extensions/economy/economyContext";
import { mapSetting } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { CaravanMovement } from "../caravanMovement";
import type { Good } from "../goods-generator";
import type { TradeRouteSegment } from "../marketTypes";
import { getRouteMaxTemperatureC, isGoodTradePermittedForShipment } from "../tradeOpportunityEstimator";
import { calculateRouteDurationDays, getRouteDistanceKm, getRouteDistanceMapUnits } from "../tradeRouteDuration";
import { TradeRoutePlanner } from "../tradeRoutePlanner";
import { isDomesticTradePair, usesStateBoundedTerritories } from "./marketTerritories";
import { getExpectedLoadingWaitDays } from "./tradeTerms";

export interface MarketTradeRoute {
  /** Octile distance between the market centres, map units and km: speculation premium, dispatch and loading wait. */
  distance: number;
  distanceKm: number;
  /** Length of the route's legs in km: what freight is charged on (docs/plan/freight-per-km.md §3). */
  freightKm: number;
  durationDays: number;
  segments: TradeRouteSegment[];
  /** Hottest cell temperature (°C) the route passes through; see getRouteMaxTemperatureC. */
  maxTemperatureC: number | undefined;
}

export type MarketTradeRoutes = Record<number, Record<number, MarketTradeRoute>>;

export function getMarketDistanceMapUnits(source: Pick<Burg, "x" | "y">, target: Pick<Burg, "x" | "y">): number {
  const dx = Math.abs(source.x - target.x);
  const dy = Math.abs(source.y - target.y);
  return dx > dy ? dx + 0.414 * dy : dy + 0.414 * dx;
}

/** FNV-1a over a numeric column, so terrain or climate edits change the trade-route cache key. */
export function hashNumbers(values: ArrayLike<number> | undefined): string {
  if (!values) return "";
  let hash = 0x811c9dc5;
  for (let index = 0; index < values.length; index++) {
    hash ^= values[index] | 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return `${values.length}:${hash >>> 0}`;
}

/** The trade routes between the market centres, kept until an input of theirs changes. */
export class MarketTradeRouteCache {
  private tradeRouteCache: { key: string; durationKey: string; routes: MarketTradeRoutes } | null = null;

  /** Routes held by withFrozenTradeRoutes; their inputs cannot change inside its callback. */
  private frozenTradeRoutes: MarketTradeRoutes | null = null;

  /** Worst-case commercial loading wait, included in fresh cargo's shelf-life check. */
  /**
   * The route between two markets when `good` survives the trip and the wait for a sailing on it
   * (the cargo rule of global trade), else null. Used to stock the start-of-map export warehouse.
   */
  getShippableTradeRoute(
    sourceMarketId: number,
    targetMarketId: number,
    good: Good
  ): { durationDays: number; distanceKm: number } | null {
    const route = this.getCachedMarketTradeRoutes()[sourceMarketId]?.[targetMarketId];
    if (!route || !Number.isFinite(route.durationDays)) return null;
    const permitted = isGoodTradePermittedForShipment(
      good,
      route.durationDays,
      getExpectedLoadingWaitDays(route),
      route.segments,
      route.maxTemperatureC
    );
    return permitted ? { durationDays: route.durationDays, distanceKm: route.distanceKm } : null;
  }

  private getMarketTradeRoute(source: Burg, target: Burg): MarketTradeRoute | null {
    if (source.i === target.i) return null;
    if (!isDomesticTradePair(source, target)) return null;

    const routePath = getWorldContext().pack.cells?.routes
      ? TradeRoutePlanner.findRoutePath(source.cell, target.cell)
      : null;
    // Frontier homelands have no pilgrimage trails. A missing path means the
    // two markets are not yet connected; do not invent a straight-line deal.
    if (!routePath?.segments?.length && usesStateBoundedTerritories()) return null;
    const segments: TradeRouteSegment[] = routePath?.segments?.length
      ? routePath.segments.map(segment => ({
          type: segment.type,
          // Preserve cell ids for grade-aware duration / pathfinding consistency (Phase 1).
          points: segment.points.map((p): TradeRouteSegment["points"][number] =>
            typeof p[2] === "number" ? [p[0], p[1], p[2]] : [p[0], p[1]]
          ),
          pavedShare: segment.pavedShare
        }))
      : [
          {
            type: "land",
            points: [
              [source.x, source.y, source.cell],
              [target.x, target.y, target.cell]
            ]
          }
        ];
    const routeDistance = getRouteDistanceMapUnits(segments);
    if (routeDistance <= 0) return null;

    // The octile distance between the centres still sets the speculation premium, local dispatch
    // and loading waits; freight is charged on the legs' own length (`freightKm`).
    const distance = getMarketDistanceMapUnits(source, target);
    const distanceKm = distance * getWorldContext().distanceScale;
    if (distance <= 0 || distanceKm <= 0) return null;

    return {
      distance,
      distanceKm,
      freightKm: getRouteDistanceKm(segments, getWorldContext().distanceScale),
      durationDays: calculateRouteDurationDays(segments, getWorldContext().distanceScale),
      segments,
      maxTemperatureC: getRouteMaxTemperatureC(
        segments,
        getWorldContext().pack.cells?.g,
        getWorldContext().grid.cells?.temp
      )
    };
  }

  /**
   * Market-to-market paths depend on the market centres, route geometry/link graph,
   * distance scale, and caravan speeds — not on monthly stock or prices. Building
   * them involves one route search per ordered market pair, so retain that immutable
   * topology result across production cycles. The key deliberately includes the
   * mutable route graph contents because route editing mutates pack in place.
   */
  getCachedMarketTradeRoutes(): MarketTradeRoutes {
    if (this.frozenTradeRoutes) return this.frozenTradeRoutes;
    const key = this.getTradeRouteCacheKey();
    const durationKey = this.getTradeRouteDurationKey();
    const cached = this.tradeRouteCache;
    if (cached?.key === key) {
      if (cached.durationKey === durationKey) return cached.routes;
      // Same paths, but sea legs follow the monthly wind and rail links change ETAs.
      const routes: MarketTradeRoutes = {};
      for (const [sourceId, targets] of Object.entries(cached.routes)) {
        const retimed: Record<number, MarketTradeRoute> = {};
        for (const [targetId, route] of Object.entries(targets))
          retimed[Number(targetId)] = {
            ...route,
            durationDays: calculateRouteDurationDays(route.segments, getWorldContext().distanceScale)
          };
        routes[Number(sourceId)] = retimed;
      }
      this.tradeRouteCache = { key, durationKey, routes };
      return routes;
    }

    const routes: MarketTradeRoutes = {};
    const markets = getMarkets();
    for (const sourceMarket of markets) {
      routes[sourceMarket.i] = {};
      const sourceBurg = getWorldContext().pack.burgs[sourceMarket.centerBurgId];
      if (!sourceBurg) continue;

      for (const targetMarket of markets) {
        const targetBurg = getWorldContext().pack.burgs[targetMarket.centerBurgId];
        if (!targetBurg) continue;
        const route = this.getMarketTradeRoute(sourceBurg, targetBurg);
        if (route) routes[sourceMarket.i][targetMarket.i] = route;
      }
    }

    this.tradeRouteCache = { key, durationKey, routes };
    return routes;
  }

  /**
   * Everything a market-to-market path, its distance and its temperature depend on: market
   * centres and their states (domestic pairs), the route graph, terrain, rivers, climate,
   * movement settings and harbour works (mode-transfer penalties steer the path search).
   */
  private getTradeRouteCacheKey(): string {
    const { pack, grid, distanceScale } = getWorldContext();
    const cells = pack.cells;
    const marketCentres = getMarkets()
      .map(market => {
        const burg = pack.burgs[market.centerBurgId];
        const state = burg ? burg.state || cells?.state?.[burg.cell] || 0 : 0;
        return `${market.i}:${market.centerBurgId}:${burg?.cell}:${burg?.x}:${burg?.y}:${state}`;
      })
      .join("|");
    const routeGeometry = (pack.routes ?? [])
      .map(route => `${route.i}:${route.group}:${route.points.map(point => point.join(",")).join("/")}`)
      .join("|");
    const routeLinks = Object.entries(cells?.routes ?? {})
      .map(
        ([fromCellId, links]) =>
          `${fromCellId}:${Object.entries(links)
            .map(([to, route]) => `${to},${route}`)
            .join("/")}`
      )
      .join("|");
    const harbours = (pack.burgs as Burg[])
      .filter(burg => burg && !burg.removed && (burg.publicWorks?.harbor ?? 0) > 0)
      .map(burg => `${burg.cell}:${burg.publicWorks?.harbor}`)
      .join("|");

    return [
      distanceScale,
      JSON.stringify(CaravanMovement.getOptions()),
      mapSetting("heightExponent"),
      usesStateBoundedTerritories(),
      marketCentres,
      routeGeometry,
      routeLinks,
      harbours,
      hashNumbers(cells?.h),
      hashNumbers(cells?.r),
      hashNumbers(cells?.fl),
      hashNumbers(cells?.g),
      hashNumbers(grid?.cells?.temp)
    ].join(";");
  }

  /** Inputs that change a cached path's ETA without changing the path. */
  private getTradeRouteDurationKey(): string {
    return `${getSimulationMonth()};${JSON.stringify(getRailwayLinks())}`;
  }

  invalidateTradeRouteCache(): void {
    this.tradeRouteCache = null;
    this.frozenTradeRoutes = null;
  }

  /**
   * Runs `fn` with the market-to-market routes validated once. Building the cache key walks every route's
   * geometry, so a loop of route lookups that cannot move markets, routes, harbours or the month (one
   * synchronous pass over stock and capital) holds them instead of re-validating per lookup.
   */
  withFrozenTradeRoutes<T>(fn: () => T): T {
    if (this.frozenTradeRoutes) return fn();
    this.frozenTradeRoutes = this.getCachedMarketTradeRoutes();
    try {
      return fn();
    } finally {
      this.frozenTradeRoutes = null;
    }
  }
}
