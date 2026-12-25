import { getWorldContext } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { TradeLogisticsSettings } from "../tradeLogisticsSettings";
import { maxWaitDaysForRoute } from "../tradeSailSchedule";
import type { MarketTradeRoute } from "./tradeRouteCache";

export function getExpectedLoadingWaitDays(route: Pick<MarketTradeRoute, "segments" | "distanceKm">): number {
  const logistics = TradeLogisticsSettings.getOptions();
  return maxWaitDaysForRoute(route.segments, route.distanceKm, {
    maxWaitDaysLand: logistics.maxWaitDaysLand,
    maxWaitDaysSea: logistics.maxWaitDaysSea,
    maxWaitDaysShortSea: logistics.maxWaitDaysShortSea,
    shortSeaDistanceKm: logistics.shortSeaDistanceKm
  });
}

export function getSalesTax(burg: { state?: number }): number {
  const stateId = burg.state || 0;
  if (!stateId) return 0;
  return getWorldContext().pack.states?.[stateId]?.salesTax ?? 0;
}

/**
 * What a town workshop pays when it sells to its own market: a market toll in place of the
 * State sales tax, never above it (docs/plan/workshop-toll-war-subsidy.md §2.1).
 */
export function getCraftSaleToll(burg: { state?: number }): number {
  return Math.min(getMarketSettings().craftSaleToll, getSalesTax(burg));
}

/**
 * The exporter's tax on a trade between two markets, as a share of its price. Within one state the
 * cargo pays the tolls of the towns and bridges on the way (`domesticTradeToll`), not the state's sales
 * tax: c.1300 market tolls, murage and pontage seldom came to more than about 1% of the goods' value
 * each (docs/plan/wool-domestic-trade.md §2). Across a border the exporter's state charges its sales tax.
 */
export function getTradeExportTax(
  exporterCenter: { state?: number } | undefined,
  importerCenter: { state?: number } | undefined
): number {
  const exporterStateId = exporterCenter?.state || 0;
  if (!exporterStateId) return 0;
  if (exporterStateId === (importerCenter?.state || 0))
    return Math.min(getMarketSettings().domesticTradeToll, getSalesTax(exporterCenter!));
  return getSalesTax(exporterCenter!);
}

/**
 * Import duty the importer's state charges on this trade — 0 whenever the trade is domestic
 * (both center burgs belong to the same state, including both neutral/unclaimed). Unlike
 * `getSalesTax`, which taxes every sale regardless of who the buyer is, a duty only exists at
 * a border: taxing a state's own internal inter-market trade as if it were foreign would be
 * backwards. docs/plan/economy-coupling-audit.md L10.
 */
export function getImportDuty(
  exporterCenter: { state?: number } | undefined,
  importerCenter: { state?: number } | undefined
): number {
  const exporterStateId = exporterCenter?.state || 0;
  const importerStateId = importerCenter?.state || 0;
  if (!importerStateId || importerStateId === exporterStateId) return 0;
  return getWorldContext().pack.states?.[importerStateId]?.importDuty ?? 0;
}
