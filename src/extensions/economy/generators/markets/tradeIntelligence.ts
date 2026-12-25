import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Good } from "../goods-generator";
import type { GrainTradeQuote } from "../grainArbitrage";
import type { Market } from "../marketTypes";
import { housesPresentIn, knownPrice } from "../merchantIntelligence";
import { isMarketTradePermitted } from "../merchantOrganizations";
import { expectedPortStorageUnitCost } from "../portWarehouses";
import { getGoodCargoSlotsPerUnit } from "../tradeCargo";
import { getTransportCost } from "../tradeOpportunityEstimator";
import { getTradeQuotedPrice } from "./customerPrices";
import type { MarketNetwork } from "./marketNetwork";
import type { MarketTradeRoutes } from "./tradeRouteCache";
import { getExpectedLoadingWaitDays, getImportDuty, getTradeExportTax } from "./tradeTerms";

/** Mid-market price as traders value it, including wartime scarcity — not the retail margin. */
/**
 * The best (exporter, importer) quoted prices any house with agents in both markets believes,
 * or null when no house is present in both. Home prices are current; branch prices are as old
 * as the journey from that branch to the house's home.
 */
export function knownTradePrices(
  exporter: Market,
  importer: Market,
  good: Good,
  exporterPrice: number,
  importerPrice: number,
  travelRoutes: MarketTradeRoutes
): { exporterPrice: number; importerPrice: number } | null {
  let best: { exporterPrice: number; importerPrice: number; margin: number } | null = null;
  for (const home of housesPresentIn(exporter.i, importer.i)) {
    const daysTo = (marketId: number) =>
      marketId === home
        ? 0
        : (travelRoutes[home]?.[marketId]?.durationDays ?? travelRoutes[marketId]?.[home]?.durationDays);
    const exporterDays = daysTo(exporter.i);
    const importerDays = daysTo(importer.i);
    if (exporterDays === undefined || importerDays === undefined) continue;
    const knownExporter = getTradeQuotedPrice(
      exporter,
      good,
      knownPrice(home, exporter.i, good.i, exporterDays, exporterPrice)
    );
    const knownImporter = getTradeQuotedPrice(
      importer,
      good,
      knownPrice(home, importer.i, good.i, importerDays, importerPrice)
    );
    const margin = knownImporter - knownExporter;
    if (!best || margin > best.margin) best = { exporterPrice: knownExporter, importerPrice: knownImporter, margin };
  }
  return best && { exporterPrice: best.exporterPrice, importerPrice: best.importerPrice };
}

/**
 * Freight, port rent, tolls and duties per unit of grain between two markets, and the staple prices
 * a house's letters give for them, on the same terms as the other goods' trade
 * (docs/plan/grain-price-integration.md §9.3). Null without a route or a house trading both.
 */
export function getGrainTradeQuote(
  network: MarketNetwork,
  exporter: Market,
  importer: Market,
  cargo: Good,
  staple: Good,
  exporterPrice: number,
  importerPrice: number
): GrainTradeQuote | null {
  const routes = network.tradeRoutes.getCachedMarketTradeRoutes();
  const route = routes[exporter.i]?.[importer.i];
  if (!route || !Number.isFinite(route.durationDays)) return null;
  if (!isMarketTradePermitted(exporter, importer, route.durationDays, { grain: true })) return null;
  const known = knownTradePrices(exporter, importer, staple, exporterPrice, importerPrice, routes);
  if (!known) return null;
  const exporterCenter = getWorldContext().pack.burgs[exporter.centerBurgId];
  const importerCenter = getWorldContext().pack.burgs[importer.centerBurgId];
  const costPerUnit =
    getTransportCost(route.freightKm, cargo, route.segments) +
    expectedPortStorageUnitCost(route.segments, getGoodCargoSlotsPerUnit(cargo), getExpectedLoadingWaitDays(route)) +
    getTradeExportTax(exporterCenter, importerCenter) * exporterPrice +
    getImportDuty(exporterCenter, importerCenter) * importerPrice;
  return {
    durationDays: route.durationDays,
    costPerUnit,
    knownExporterPrice: known.exporterPrice,
    knownImporterPrice: known.importerPrice
  };
}
