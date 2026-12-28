import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { isCellPressedDrink } from "../foodLots";
import { getMonthlyHouseholdMarketDemand } from "../foodProcessingLedger";
import { isGoodEnabled } from "../goods-generator";
import { type IncrementalBatchOptions, runBatchedYielding } from "../incrementalBatching";
import { isLuxuryValueDemandEnabled, luxuryBudgetByMarketTier } from "../luxuryDemand";
import { TRADE_RESERVE_FACTOR as FLOW_TRADE_RESERVE_FACTOR } from "../marketFlowBudget";
import {
  forgetLapsedRumours,
  recordMarketPriceSnapshot,
  seedForeignFactories,
  seedMerchantBranches
} from "../merchantIntelligence";
import { getOrganizationMaxTradeDays, HIGH_VALUE_MAX_TRADE_DAYS } from "../merchantOrganizations";
import { getImporterPurchaseRoom, isLongDistanceTradeEnabled } from "../merchantTradeCapital";
import { getTextileMarketOrders } from "../textileDemand";
import { getInboundTradeUnits } from "../tradePipeline";
import { calculateRouteDurationDays } from "../tradeRouteDuration";
import { buildTransportRoom } from "../tradeTransportRoom";
import { emitGlobalTradeDealsForGood, resolveViableGlobalTradeRoutes } from "./globalTradeDeals";
import { collectGlobalTradeOpportunitiesForGood } from "./globalTradeOpportunities";
import type { GlobalTradeContext, MarketTradeOpportunity } from "./globalTradeTypes";
import {
  calculatePopulationByMarket,
  calculateTextilePopulationByMarket,
  collectConsumerDemand,
  collectIndustrialDemand
} from "./marketDemand";
import type { MarketNetwork } from "./marketNetwork";
import {
  addCalibratedMetalInputDemand,
  addFarmToolsDemand,
  addIronwareBuyerDemand,
  addMerchantYardMaterialDemand,
  addMercurialTherapyDemand,
  addSmelterOreDemand,
  addTownMasonryDemand,
  addTownSoapDemand,
  collectOutstandingStateMetallurgDemand
} from "./materialDemand";
import { openMerchantOrders } from "./merchantOrders";
import { getWoolPortStockTargets } from "./woolTrade";

export function buildGlobalTradeContext(network: MarketNetwork): GlobalTradeContext {
  // Named crops travel between Food Ledgers with the staple (foodImportNetwork.ts); their market
  // rows are only views of those lots (foodCoLoad.ts syncStapleCropMarketRows), and a generic deal
  // would move a view without the grain (docs/plan/urban-craft-staffing.md §10.6).
  // The staple food's row (Grain) is the same kind of view, of the part of the granary that may leave it: a generic
  // deal shipped it without the grain (settlement-baseline-20261202 §24.1).
  const goods = getGoods().filter(
    good => isGoodEnabled(good) && !good.tags.includes("stapleCrop") && !good.tags.includes("stapleFood")
  );
  const luxuryValueDemand = isLuxuryValueDemandEnabled();
  const fullConsumerDemandFactors = collectConsumerDemand(goods);
  // With the value demand on, luxuries are asked for by the towns' budgets instead of per head.
  // Their ingredients keep the per-head derivation so the crafts that make them still source inputs.
  const consumerDemandFactors = luxuryValueDemand ? collectConsumerDemand(goods, true) : fullConsumerDemandFactors;
  const industrialDemandFactors = collectIndustrialDemand(goods, fullConsumerDemandFactors);
  const strategicDemandByMarket = collectOutstandingStateMetallurgDemand(goods);
  addCalibratedMetalInputDemand(goods, strategicDemandByMarket);
  addSmelterOreDemand(network, goods, strategicDemandByMarket);
  addFarmToolsDemand(goods, strategicDemandByMarket);
  addIronwareBuyerDemand(goods, strategicDemandByMarket);
  addTownSoapDemand(goods, strategicDemandByMarket);
  addTownMasonryDemand(network, goods, strategicDemandByMarket);
  addMercurialTherapyDemand(goods, strategicDemandByMarket);
  addMerchantYardMaterialDemand(goods, strategicDemandByMarket);
  for (const market of getMarkets()) {
    // Wine, cider and perry are ordered as far as the towns pay for them: no per-head factor asks for wine, so the
    // towns outside the wine country stood empty beside its full cellars (docs/plan/wine-buyers.md §3.2, §8).
    for (const good of goods.filter(good => isCellPressedDrink(good.name))) {
      const demand = strategicDemandByMarket.get(market.i) ?? new Map<number, number>();
      demand.set(good.i, (demand.get(good.i) ?? 0) + getMonthlyHouseholdMarketDemand(market, good.name));
      strategicDemandByMarket.set(market.i, demand);
    }
  }
  const populationByMarket = calculatePopulationByMarket();
  const textilePopulationByMarket = calculateTextilePopulationByMarket();
  const mapDiagonal = Math.hypot(getWorldContext().graphWidth, getWorldContext().graphHeight) || 1;
  const travelRoutes = network.tradeRoutes.getCachedMarketTradeRoutes();
  const daysBetween = (from: number, to: number) => travelRoutes[from]?.[to]?.durationDays ?? null;
  seedMerchantBranches(daysBetween, getOrganizationMaxTradeDays("major"));
  const longDistanceTrade = isLongDistanceTradeEnabled();
  if (longDistanceTrade) {
    seedForeignFactories(daysBetween, HIGH_VALUE_MAX_TRADE_DAYS);
    forgetLapsedRumours();
  }

  return {
    merchantOrders: openMerchantOrders(goods),
    goods,
    consumerDemandFactors,
    industrialDemandFactors,
    strategicDemandByMarket,
    populationByMarket,
    textilePopulationByMarket,
    textileOrdersByMarket: new Map(getMarkets().map(market => [market.i, getTextileMarketOrders(market)])),
    mapDiagonal,
    tradeReserveFactor: FLOW_TRADE_RESERVE_FACTOR,
    travelRoutes,
    luxuryBudgets: luxuryValueDemand ? luxuryBudgetByMarketTier(getWorldContext().pack.burgs) : null,
    importerPurchaseRoom: longDistanceTrade ? getImporterPurchaseRoom() : null,
    longDistanceTrade,
    transportRoom: buildTransportRoom(
      getMarkets().map(market => market.i),
      (from, to) => travelRoutes[from]?.[to]?.segments,
      segments => calculateRouteDurationDays(segments, getWorldContext().distanceScale)
    ),
    inboundTrade: getInboundTradeUnits(),
    pipelineExtraDays: new Map(),
    woolPortStockTargets: getWoolPortStockTargets(network)
  };
}

export function runGlobalTrade(network: MarketNetwork): void {
  recordMarketPriceSnapshot();
  const ctx = buildGlobalTradeContext(network);
  const opportunitiesByGood = new Map<number, MarketTradeOpportunity[]>();
  const routeMarginalProfit = new Map<string, number>();
  const routeMaintenanceCost = new Map<string, number>();

  for (const good of ctx.goods) {
    collectGlobalTradeOpportunitiesForGood(
      network,
      good,
      ctx,
      opportunitiesByGood,
      routeMarginalProfit,
      routeMaintenanceCost
    );
  }

  const viableRoutes = resolveViableGlobalTradeRoutes(routeMarginalProfit, routeMaintenanceCost, opportunitiesByGood);

  for (const good of ctx.goods) {
    emitGlobalTradeDealsForGood(good, ctx, opportunitiesByGood, viableRoutes);
  }
}

/**
 * Same trade-matching pass as runGlobalTrade() (identical output — both loop over `ctx.goods`
 * calling the same per-good helpers), but yields to the browser between good-sized batches so
 * a newly generated map's initial trade pass doesn't block the main thread for its whole cost
 * in one block. Used only by the "Preparing economy" Map Ready task (economy/index.tsx) —
 * every other caller (Advance Time, the "regenerate" extension command, tests) keeps using the
 * synchronous runGlobalTrade(). Returns false if cancelled before completion.
 */
export async function runGlobalTradeIncrementally(
  network: MarketNetwork,
  options: IncrementalBatchOptions = {}
): Promise<boolean> {
  recordMarketPriceSnapshot();
  const ctx = buildGlobalTradeContext(network);
  const opportunitiesByGood = new Map<number, MarketTradeOpportunity[]>();
  const routeMarginalProfit = new Map<string, number>();
  const routeMaintenanceCost = new Map<string, number>();

  const collected = await runBatchedYielding(
    ctx.goods,
    good =>
      collectGlobalTradeOpportunitiesForGood(
        network,
        good,
        ctx,
        opportunitiesByGood,
        routeMarginalProfit,
        routeMaintenanceCost
      ),
    options
  );
  if (!collected) return false;

  const viableRoutes = resolveViableGlobalTradeRoutes(routeMarginalProfit, routeMaintenanceCost, opportunitiesByGood);

  return runBatchedYielding(
    ctx.goods,
    good => emitGlobalTradeDealsForGood(good, ctx, opportunitiesByGood, viableRoutes),
    options
  );
}
