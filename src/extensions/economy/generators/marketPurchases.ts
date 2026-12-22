import { getDeals, getGoods, getMarkets } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { postMarketCash } from "./accounts";
import { syncStapleFoodMarketStock } from "./foodCoLoad";
import { isGoodEnabled } from "./goods-generator";
import { type GoodFlowCategory, recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import type { getCraftDomainForGood } from "./guildKnowledgeTypes";
import { getFodderClearingPrice } from "./livestockFeed";
import { observeMarketGoodMoney } from "./marketGoodMoney";
import { applyMarketPressure, customerBuyPrice, hasSettledPrice, isPricedByHouseholdDemand } from "./marketPricing";
import type { Deal, Market } from "./marketTypes";
import { roundMarketPrice } from "./priceElasticity";
import { drawTradeableStapleCrop, getTradeableStapleCropUnits } from "./stapleCropInventory";
import { setStock } from "./stockMoves";

export type MarketPurchaseOptions = {
  burg: Burg;
  good: Good;
  units: number;
  budget?: number;
  /** Preserve fractional process materials, instead of rounding to retail hundredths. */
  exactUnits?: boolean;
  /** Explicit live-property acquisition; recipe purchases remain terminal inputs. */
  liveBuyerId?: string;
  flow?: {
    category: GoodFlowCategory;
    guildDomain?: ReturnType<typeof getCraftDomainForGood>;
    relatedGoodId?: number;
  };
};

export function getMarketGood(market: Market, good: Good): Market["goods"][number] {
  const existing = market.goods[good.i];
  if (existing) return existing;

  const initial: Market["goods"][number] = { stock: 0, price: good.value };
  market.goods[good.i] = initial;
  return initial;
}

/**
 * What buyMarketGoods() can actually hand over now. A named crop (Barley for the brewer) is bought
 * out of its Food Ledger lot, only the part that may leave without touching the food reserve; its
 * market row is that lot's view, priced by the staple and refreshed only at settlements (foodCoLoad.ts
 * syncStapleCropMarketRows, docs/plan/urban-craft-staffing.md §10.6), so the row's stock can be stale.
 */
export function getPurchasableUnits(market: Market, good: Good): number {
  if (!isGoodEnabled(good) || good.tags?.includes("stapleFood")) return 0;
  const cropLedger = good.tags?.includes("stapleCrop") ? market.foodLedger : undefined;
  const tradeableCrop = cropLedger ? getTradeableStapleCropUnits(cropLedger, good.i) : null;
  return Math.max(0, tradeableCrop ?? market.goods[good.i]?.stock ?? 0);
}

export function buyMarketGoods(
  { burg, good, units, budget = Infinity, exactUnits = false, liveBuyerId, flow }: MarketPurchaseOptions,
  market = burg.market ? getMarkets().find(market => market.i === burg.market) : undefined
): Deal | null {
  if (!isGoodEnabled(good)) return null;
  if (liveBuyerId && (!good.tags.includes("liveAnimal") || flow?.category === "recipeInput")) return null;
  // Grain's market row is a mirror of the Food Ledger. Milling debits the tradeable
  // surplus itself. A purchase here would shrink the mirror and leave the reserve.
  if (good.tags?.includes("stapleFood")) return null;
  if (!market) return null;

  const marketGood = getMarketGood(market, good);
  const unitPrice = customerBuyPrice(marketGood.price, burg.i, good.i);
  // A price of nothing is not a sale: an empty budget over it is NaN (as Markets.sell).
  if (!(unitPrice > 0)) return null;
  const cropLedger = good.tags?.includes("stapleCrop") ? market.foodLedger : undefined;
  const tradeableCrop = cropLedger ? getTradeableStapleCropUnits(cropLedger, good.i) : null;

  const available = Math.min(units, tradeableCrop ?? marketGood.stock, budget / unitPrice);
  let actualUnits = exactUnits ? available : rn(available, 2);
  if (actualUnits < (exactUnits ? 1e-12 : 0.01)) return null;
  if (cropLedger && tradeableCrop !== null) {
    actualUnits = drawTradeableStapleCrop(cropLedger, good.i, actualUnits);
    if (actualUnits < (exactUnits ? 1e-12 : 0.01)) return null;
  }

  const deals = getDeals();
  const deal: Deal = {
    i: deals.length,
    seller: market.i,
    sellerType: "market",
    buyer: burg.i!,
    buyerType: "burg",
    good: good.i,
    units: actualUnits,
    price: unitPrice,
    tax: 0
  };
  deals.push(deal);

  if (cropLedger && tradeableCrop !== null) {
    const staple = getGoods().find(candidate => candidate.tags.includes("stapleFood"));
    if (staple) syncStapleFoodMarketStock(market, staple.i, staple.value);
  } else
    setStock(
      marketGood,
      good.i,
      exactUnits ? Math.max(0, marketGood.stock - actualUnits) : rn(Math.max(0, marketGood.stock - actualUnits), 2),
      "burg.purchase"
    );
  // A Burg purchase is the Market's cash receipt. Without this counterpart, a Market
  // could pay producers but never replenish the purchasing power required next cycle.
  const treasury = market.marketTreasury ?? { balance: 0 };
  postMarketCash(treasury, actualUnits * unitPrice, "market.burgPurchase", exactUnits ? null : 2);
  observeMarketGoodMoney({
    marketId: market.i,
    goodId: good.i,
    channel: "market.burgPurchase",
    amount: actualUnits * unitPrice,
    units: actualUnits
  });
  market.marketTreasury = treasury;
  recordGoodFlow({
    direction: "sink",
    category: flow?.category ?? "burgDemand",
    livestockBuyerId: liveBuyerId,
    goodId: good.i,
    units: actualUnits,
    marketId: market.i,
    burgId: burg.i,
    guildDomain: flow?.guildDomain ?? undefined,
    relatedGoodId: flow?.relatedGoodId
  });
  // Hay is priced from its stock against the season's feed demand, as the cut and the monthly price
  // pass do (livestockFeed.ts). A lord's household buying 30,000 bales took the price from the floor
  // to the ceiling in one month (docs/analytics/normal-weather-20261128.md §6).
  if (good.name === "Fodder") marketGood.price = rn(getFodderClearingPrice(market, marketGood.stock), 2);
  else if (!hasSettledPrice(good) && !isPricedByHouseholdDemand(good) && tradeableCrop === null)
    marketGood.price = roundMarketPrice(applyMarketPressure(good.value, marketGood.price, actualUnits));
  return deal;
}
