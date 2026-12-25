import { rn } from "@/extensions/hostUtils";
import type { Good } from "../goods-generator";
import { CUSTOMER_PRICE_DIGITS, getWarPriceModifier, MARKET_MARGIN } from "../marketPricing";
import type { Market } from "../marketTypes";
import { getRetailLocalityMultiplier } from "../retailInventory";

export function getTradeQuotedPrice(market: Market, good: Good, midPrice: number): number {
  return midPrice * getWarPriceModifier(market.centerBurgId, good.i);
}

export function customerSellPrice(midPrice: number, burgId?: number, goodId?: number): number {
  const warMod = getWarPriceModifier(burgId, goodId);
  return rn(midPrice * warMod * (1 - MARKET_MARGIN), CUSTOMER_PRICE_DIGITS);
}

/** Player-facing over-the-counter price, including the delivered shelf's route-cost premium. */
export function retailBuyPrice(midPrice: number, burgId: number, marketId: number, goodId: number): number {
  return rn(
    midPrice *
      getWarPriceModifier(burgId, goodId) *
      (1 + MARKET_MARGIN) *
      getRetailLocalityMultiplier(burgId, marketId, goodId),
    2
  );
}

/** Player-facing purchase offer for goods sold into this Burg's market. */
export function retailSellPrice(midPrice: number, burgId: number, marketId: number, goodId: number): number {
  return rn(
    midPrice *
      getWarPriceModifier(burgId, goodId) *
      (1 - MARKET_MARGIN) *
      (1 / getRetailLocalityMultiplier(burgId, marketId, goodId)),
    2
  );
}
