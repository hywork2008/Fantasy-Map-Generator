import { getGoods, getMarkets } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { payForStockDraw, type StockDrawPayer } from "./stockDrawPayment";
import { setStock } from "./stockMoves";

/**
 * Draws a bounded share of a market's stock of a Good. With a `payer` the draw is paid for at the
 * market's buying price and takes only what the payer can afford (docs/plan/market-stock-draw-payments.md
 * §3.1); without one it is free.
 */
export function consumeForSmelting(
  marketId: number,
  goodId: number,
  requestedUnits: number,
  stockShare: number,
  category: "smelting" | "construction" = "smelting",
  payer?: StockDrawPayer,
  paidChannel?: string
): number {
  const market = getMarkets().find(market => market.i === marketId);
  const marketGood = market?.goods[goodId];
  if (!market || !marketGood || requestedUnits <= 0 || stockShare <= 0) return 0;
  let consumed = rn(Math.min(requestedUnits, marketGood.stock * Math.min(1, stockShare)), 4);
  if (consumed <= 0) return 0;
  const channel = paidChannel ?? (category === "construction" ? "construction.materials" : "smelting.draw");
  if (payer) {
    const good = getGoods().find(candidate => candidate.i === goodId);
    if (!good) return 0;
    consumed = payForStockDraw(market, good, consumed, payer, channel);
    if (consumed <= 0) return 0;
  }
  setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - consumed), 4), channel);
  recordGoodFlow({ direction: "sink", category, goodId, units: consumed, marketId });
  return consumed;
}
