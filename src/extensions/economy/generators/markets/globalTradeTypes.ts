import type { Good } from "../goods-generator";
import type { LuxuryTier } from "../luxuryTiers";
import type { Market, TradeRouteSegment } from "../marketTypes";
import type { TextileMarketOrders } from "../textileDemand";
import type { TransportRoom } from "../tradeTransportRoom";
import type { MarketTradeRoutes } from "./tradeRouteCache";

export interface MarketTradeOpportunity {
  exporter: Market;
  importer: Market;
  reserveExporter: number;
  reserveImporter: number;
  transportCost: number;
  /** Warehouse rent a unit is expected to pay in port before it sails; not freight (§10.20). */
  portStorageCost: number;
  exporterTaxPerUnit: number;
  importerDutyPerUnit: number;
  units: number;
  unitProfit: number;
  /** Quoted prices the trading house believes from its letters (merchantIntelligence.ts). */
  knownExporterPrice?: number;
  knownImporterPrice?: number;
  /** Net of the route's shared maintenanceCost (see routeKey/isRouteViable below). */
  totalProfit: number;
  distance: number;
  distanceKm: number;
  durationDays: number;
  maintenanceCost: number;
  routeSegments: TradeRouteSegment[];
  /** A State Metallurg order funds this route even when its commercial margin is small. */
  stateProcurement: boolean;
  targetSalePrice?: number;
}

export function tradeRouteKey(exporterId: number, importerId: number): string {
  return `${exporterId}-${importerId}`;
}

/** Shared setup computed once per runGlobalTrade()/runGlobalTradeIncrementally() pass. */
export interface GlobalTradeContext {
  goods: Good[];
  consumerDemandFactors: number[];
  industrialDemandFactors: number[];
  /** Unfinished State armory orders, indexed by destination market then finished Good. */
  strategicDemandByMarket: Map<number, Map<number, number>>;
  populationByMarket: number[];
  textilePopulationByMarket: number[];
  textileOrdersByMarket: Map<number, TextileMarketOrders>;
  mapDiagonal: number;
  tradeReserveFactor: number;
  travelRoutes: MarketTradeRoutes;
  /**
   * Luxury budget per market and price tier when the value demand is on
   * (docs/plan/luxury-value-demand.md §3.5); null keeps the unit-count luxury demand.
   */
  luxuryBudgets: Map<number, Record<LuxuryTier, number>> | null;
  /**
   * Cash each importing market can still pay for cargo when it is paid for
   * (docs/plan/long-distance-merchant-reach-capital.md §5.1); null when cargo is not paid for.
   */
  importerPurchaseRoom: Map<number, number> | null;
  /** Long-distance reach rules (long-distance-merchant-reach-capital.md §4) are on. */
  longDistanceTrade: boolean;
  /** What each exporter's fleet can still carry this cycle (long-distance-merchant-reach-capital.md §17). */
  transportRoom: TransportRoom;
  /**
   * Units already on the way to each market, by market and good id (`getInboundTradeUnits()`): an importer orders
   * its target less its stock and these (docs/plan/iron-distribution.md §5 J-1.6 step 3, option R1).
   */
  inboundTrade: Map<number, Map<number, number>>;
  /** Days of demand beyond the reserve an importer holds for cargo on each route (`getPipelineExtraDays()`), by route key. */
  pipelineExtraDays: Map<string, number>;
  /**
   * The wool stock each port market takes in for the foreign buyers: its own months of demand and the wool the buyers
   * take this month and the inland keep (`getWoolBarterPortRoom`), Infinity where they take all offered. The inland
   * markets' surplus goes there by the ordinary trade (docs/plan/labor-per-good.md §10.23 の3).
   */
  woolPortStockTargets: Map<number, number>;
  /**
   * Merchant production orders (docs/plan/merchant-production-orders.md), null when off: the spare
   * town workshop labour each market's orders may still take, and the goods' average recipe cost.
   */
  merchantOrders: { spareLabor: Map<number, number>; avgBaseCost: number[]; populationRate: number } | null;
}
