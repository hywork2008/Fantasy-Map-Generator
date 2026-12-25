import { getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { getMarketSettings } from "@/simulation/marketSettings";
import { laborPointsForLots } from "../craftDemandCalibration";
import { getMarketPriceLevel } from "../currencySufficiency";
import { type Good, Goods, isGoodEnabled } from "../goods-generator";
import { getMarketGood } from "../marketPurchases";
import type { Market } from "../marketTypes";
import { isMarketTradePermitted } from "../merchantOrganizations";
import { expectedPortStorageUnitCost } from "../portWarehouses";
import { getGoodCargoSlotsPerUnit } from "../tradeCargo";
import { getTransportCost, isGoodTradePermittedForShipment } from "../tradeOpportunityEstimator";
import { getTradeStageObserver } from "../tradeStageObserver";
import { getUrbanCraftCapacityRecords } from "../urbanCraftCapacity";
import type { GlobalTradeContext } from "./globalTradeTypes";
import { calculateAverageBaseCostByGood } from "./marketDemand";
import { knownTradePrices } from "./tradeIntelligence";
import { getExpectedLoadingWaitDays, getImportDuty, getTradeExportTax } from "./tradeTerms";

/** Goods the merchants order from towns with spare hands for short markets (merchant-production-orders.md §2.4). */
export const MERCHANT_ORDER_GOODS: ReadonlySet<string> = new Set([
  "Wool Cloth",
  "Wool Garments",
  "Undyed Wool Cloth",
  "Undyed Wool Garments",
  "Garments",
  "Linen Garments",
  "Ramie Garments",
  "Wool Blankets"
]);

/**
 * Clears last month's merchant orders and reads the spare town workshop labour of each market
 * (last cycle's unused points times `merchantOrderLaborShare`), or null when the orders are off.
 */
export function openMerchantOrders(goods: Good[]): GlobalTradeContext["merchantOrders"] {
  for (const market of getMarkets()) if (market.merchantOrderLots) market.merchantOrderLots = {};
  const settings = getMarketSettings();
  if (settings.merchantProductionOrders !== "on" || !(settings.merchantOrderLaborShare > 0)) return null;
  const spareLabor = new Map<number, number>();
  for (const record of getUrbanCraftCapacityRecords()) {
    if (!record.calibrated || !(record.unusedPoints > 0)) continue;
    spareLabor.set(
      record.marketId,
      (spareLabor.get(record.marketId) ?? 0) + record.unusedPoints * settings.merchantOrderLaborShare
    );
  }
  return {
    spareLabor,
    avgBaseCost: calculateAverageBaseCostByGood(goods).average,
    populationRate: Math.max(1, getWorldContext().populationRate || 1)
  };
}

/**
 * What a lot of a good costs to make in a market: its cheapest recipe at the market's input prices
 * plus the good's value added at the market's price level. The market's own price of the good is not
 * used: a market without stock prices it near the ceiling (merchant-production-orders.md §2.2).
 */
export function getLocalMakeCost(market: Market, good: Good, avgBaseCost: number[]): number | null {
  if (!good.recipes?.length) return null;
  const level = getMarketPriceLevel(market);
  let best = Number.POSITIVE_INFINITY;
  for (const recipe of good.recipes) {
    let cost = 0;
    let usable = true;
    for (const [id, amount] of Object.entries(recipe)) {
      const input = Goods.get(+id);
      if (!input || !isGoodEnabled(input)) {
        usable = false;
        break;
      }
      const price = market.goods[input.i]?.price;
      cost += amount * (price && price > 0 ? price : input.value * level);
    }
    if (usable) best = Math.min(best, cost);
  }
  if (!Number.isFinite(best)) return null;
  return best + Math.max(0, good.value - (avgBaseCost[good.i] ?? 0)) * level;
}

/**
 * Merchants order a good for each short importer from the market where making it, carrying it and
 * the taxes leave the widest margin under the importer's price, up to the shortfall and the making
 * market's spare town hands (docs/plan/merchant-production-orders.md §2.1). The order lifts the
 * making towns' caps next cycle; the goods travel by the ordinary trade.
 */
export function placeMerchantOrders(
  good: Good,
  ctx: GlobalTradeContext,
  importers: readonly { market: Market; reserve: number }[],
  cargo: Parameters<typeof isMarketTradePermitted>[3],
  minUnit: number
): void {
  const orders = ctx.merchantOrders;
  if (!orders) return;
  const settings = getMarketSettings();
  const laborPerLot = laborPointsForLots(good.name, 1, orders.populationRate);
  if (!(laborPerLot > 0)) return;
  const observe = getTradeStageObserver();
  const burgs = getWorldContext().pack.burgs;
  const costs = new Map<number, number | null>();
  for (const importer of importers) {
    const importerGood = getMarketGood(importer.market, good);
    const needed = Math.max(0, importer.reserve - importerGood.stock) * settings.merchantOrderShare;
    if (needed < minUnit) continue;
    const importerCenter = burgs[importer.market.centerBurgId];
    let best: { market: Market; profit: number; capacity: number } | null = null;
    for (const maker of getMarkets()) {
      if (maker.i === importer.market.i) continue;
      const capacity = (orders.spareLabor.get(maker.i) ?? 0) / laborPerLot;
      if (capacity < minUnit) continue;
      const route = ctx.travelRoutes[maker.i]?.[importer.market.i];
      if (!route) continue;
      const makerCenter = burgs[maker.centerBurgId];
      const refrigerated = isTechnologyStageAtLeast(
        getTechnologyStage("mechanicalRefrigeration", makerCenter?.state ?? 0),
        "adopted"
      );
      if (
        !isGoodTradePermittedForShipment(
          good,
          route.durationDays,
          getExpectedLoadingWaitDays(route),
          route.segments,
          route.maxTemperatureC,
          refrigerated
        ) ||
        !isMarketTradePermitted(maker, importer.market, route.durationDays, cargo)
      )
        continue;
      if (!costs.has(maker.i)) costs.set(maker.i, getLocalMakeCost(maker, good, orders.avgBaseCost));
      const cost = costs.get(maker.i);
      if (cost === null || cost === undefined) continue;
      const known = knownTradePrices(maker, importer.market, good, cost, importerGood.price, ctx.travelRoutes);
      if (!known) continue;
      const landed =
        cost +
        getTransportCost(route.freightKm, good, route.segments) +
        expectedPortStorageUnitCost(route.segments, getGoodCargoSlotsPerUnit(good), getExpectedLoadingWaitDays(route)) +
        getTradeExportTax(makerCenter, importerCenter) * cost +
        getImportDuty(makerCenter, importerCenter) * known.importerPrice;
      const profit = known.importerPrice * (1 - settings.merchantOrderMinMargin) - landed;
      if (profit <= 0) continue;
      if (!best || profit > best.profit) best = { market: maker, profit, capacity };
    }
    if (!best) continue;
    const units = rn(Math.min(needed, best.capacity), 4);
    if (units < minUnit) continue;
    best.market.merchantOrderLots ??= {};
    best.market.merchantOrderLots[good.i] = rn((best.market.merchantOrderLots[good.i] ?? 0) + units, 4);
    orders.spareLabor.set(
      best.market.i,
      Math.max(0, (orders.spareLabor.get(best.market.i) ?? 0) - units * laborPerLot)
    );
    observe?.({
      stage: "merchantOrder",
      goodId: good.i,
      exporterId: best.market.i,
      importerId: importer.market.i,
      units
    });
  }
}
