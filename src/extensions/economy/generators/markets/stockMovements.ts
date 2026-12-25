import { getGoods } from "@/extensions/economy/economyContext";
import type { ShipGoodName, ShipGoodStock } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { postMarketCash } from "../accounts";
import { creditHouseholdWealth } from "../burgMarketLedgers";
import { Goods, isGoodEnabled } from "../goods-generator";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { customerBuyPrice } from "../marketPricing";
import { getMarketGood } from "../marketPurchases";
import { payForStockDraw, type StockDrawPayer } from "../stockDrawPayment";
import { postStock, setStock } from "../stockMoves";
import type { MarketLookup } from "./marketNetwork";

/**
 * Port markets whose wool this pricing set at the foreign buyers' export ceiling: the local trade bias leaves
 * them there (labor-per-good.md §10.16).
 */

/** Returns the current market stock for the three ship-class Goods. */
export function getShipGoodStock(network: MarketLookup, marketId: number): ShipGoodStock | undefined {
  const market = network.get(marketId);
  if (!market) return undefined;

  const stock = {} as Record<ShipGoodName, number>;
  for (const name of ["Sloop", "Caravel", "Galleon"] as const) {
    const good = getGoods().find(candidate => candidate.name === name);
    if (!good || !isGoodEnabled(good)) return undefined;
    stock[name] = market.goods[good.i]?.stock ?? 0;
  }
  return stock;
}

/**
 * Adds a finished generic hull to the local market's ship-class Good stock. The market buys her at
 * its price of the yard town's households, who paid for her materials; without the cash for her
 * she stays at the yard (docs/plan/unpaid-payments.md §3.5).
 */
export function addSurplusShipStock(
  network: MarketLookup,
  marketId: number,
  shipClassId: string,
  yardBurgId?: number
): "fulfilled" | "noMarket" | "missingGood" | "insufficientFunds" {
  const market = network.get(marketId);
  if (!market) return "noMarket";

  const goodName = { sloop: "Sloop", caravel: "Caravel", galleon: "Galleon" }[shipClassId];
  if (!goodName) return "missingGood";
  const good = getGoods().find(candidate => candidate.name === goodName);
  const marketGood = good ? market.goods[good.i] : undefined;
  if (!good || !marketGood || !isGoodEnabled(good)) return "missingGood";
  const price = rn(Math.max(0, marketGood.price), 2);
  if (yardBurgId !== undefined && price > 0) {
    market.marketTreasury ??= { balance: 0 };
    if (market.marketTreasury.balance + 0.000001 < price) return "insufficientFunds";
    postMarketCash(market.marketTreasury, -price, "shipbuilding.surplusSale");
    creditHouseholdWealth(yardBurgId, price, "shipbuilding.surplusSale");
  }

  postStock(marketGood, good.i, 1, "shipbuilding.surplusHull", 2);
  recordGoodFlow({ direction: "source", category: "burgCraft", goodId: good.i, units: 1, marketId });
  return "fulfilled";
}

/** Adds material extracted by a mine before monthly market-price calculation. */
export function addMineSupply(
  network: MarketLookup,
  marketId: number,
  goodId: number,
  amount: number,
  category: "mineSupply" | "smelterSupply" | "clearanceSupply" = "mineSupply"
): number {
  const market = network.get(marketId);
  const good = Goods.get(goodId);
  if (!market || !good || !isGoodEnabled(good) || amount <= 0) return 0;
  const supplied = rn(amount, 4);
  const marketGood = getMarketGood(market, good);
  postStock(marketGood, goodId, supplied, "mine.supply", 4);
  recordGoodFlow({ direction: "source", category, goodId, units: supplied, marketId });
  return supplied;
}

/** Adds refined material from a smelter before monthly market-price calculation. */
export function addSmelterSupply(network: MarketLookup, marketId: number, goodId: number, amount: number): number {
  return addMineSupply(network, marketId, goodId, amount, "smelterSupply");
}

/**
 * Removes no more than one fifth of a metal's local stock for state minting.
 * The cap leaves a market reserve for private trade and production; the caller
 * records the resulting currency in its own ledger rather than creating Coins Good stock.
 */
export function consumeForMint(
  network: MarketLookup,
  marketId: number,
  goodId: number,
  requestedUnits: number
): number {
  const market = network.get(marketId);
  const marketGood = market?.goods[goodId];
  if (!marketGood || requestedUnits <= 0) return 0;
  const consumed = rn(Math.min(requestedUnits, marketGood.stock * 0.2), 4);
  if (consumed <= 0) return 0;
  setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - consumed), 4), "mint.draw");
  recordGoodFlow({ direction: "sink", category: "minting", goodId, units: consumed, marketId });
  return consumed;
}

/**
 * State armories may draw from a market, but retain two thirds of each stock
 * for civilian workshops and trade. The caller records any shortage in its
 * military-resource ledger. With a `payer` (the State) the draw is bought at the market's buying
 * price, as far as the treasury goes (docs/plan/market-stock-draw-payments.md §3.4).
 */
export function consumeForMilitary(
  network: MarketLookup,
  marketId: number,
  goodId: number,
  requestedUnits: number,
  payer?: StockDrawPayer
): number {
  const market = network.get(marketId);
  const marketGood = market?.goods[goodId];
  const good = Goods.get(goodId);
  if (!market || !marketGood || !good || requestedUnits <= 0) return 0;
  let consumed = rn(Math.min(requestedUnits, marketGood.stock / 3), 4);
  if (consumed <= 0) return 0;
  if (payer) consumed = payForStockDraw(market, good, consumed, payer, "military.supplies");
  if (consumed <= 0) return 0;
  setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - consumed), 4), "military.draw");
  recordGoodFlow({ direction: "sink", category: "military", goodId, units: consumed, marketId });
  return consumed;
}

/**
 * Delivers finished Goods to an accepted Metallurg work order. It shares the armory's
 * conservative stock cap so an order cannot drain the market before civilian demand and trade.
 * The caller selects the accounting category: state armories are military; urban Tool work is
 * ordinary Burg demand. The order's owner (the State, or the town's households) buys what it draws
 * at the market's buying price, as far as its money goes (docs/plan/market-stock-draw-payments.md §3.3).
 */
export function consumeForMetallurg(
  network: MarketLookup,
  marketId: number,
  goodId: number,
  requestedUnits: number,
  category: "military" | "burgDemand",
  payer?: StockDrawPayer
): number {
  const market = network.get(marketId);
  const marketGood = market?.goods[goodId];
  const good = Goods.get(goodId);
  if (!market || !marketGood || !good || requestedUnits <= 0) return 0;
  let consumed = rn(Math.min(requestedUnits, marketGood.stock / 3), 4);
  if (consumed <= 0) return 0;
  if (payer) consumed = payForStockDraw(market, good, consumed, payer, "metallurg.purchase");
  if (consumed <= 0) return 0;
  setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - consumed), 4), "metallurg.draw");
  recordGoodFlow({ direction: "sink", category, goodId, units: consumed, marketId });
  return consumed;
}

/**
 * Buys up to `requestedUnits` of a Good from local market stock at the going customer price,
 * capped by available stock, `budget`, and (optionally) `maxStockShare`. Unlike
 * consumeForSmelting/consumeForMilitary (free draws recorded elsewhere), this spends real money
 * and reports the cost so the caller can debit its own account (e.g. MarketTreasury.balance in
 * AgTechInvestment.settleAnnual — docs/plan/rural-agtech-investment.md §3.3). Charges no
 * Deal/tax; this is capital investment by the market itself, not a Burg purchase.
 *
 * `maxStockShare` (0..1, default 1 — every existing caller predates this parameter and keeps its
 * exact prior behavior by omitting it) caps the draw to that fraction of CURRENT stock, the same
 * "leave the rest for other consumers" idea consumeForConstruction/consumeForMint/
 * consumeForMilitary/consumeForMetallurg already apply to their own free draws below. Pass it
 * whenever this Good already has another, more established consumer sharing the same market
 * stock with no coordination between the two — e.g. urbanWaterModernTreatment.ts's Alum/Lime
 * purchases, which would otherwise be able to exhaust a market's entire Lime stock ahead of
 * constructionEmployment.ts's Roman Concrete manufacturing (or vice versa) purely by which one's
 * settle step happens to run first in a given cycle.
 */
export function consumeForMarketInvestment(
  network: MarketLookup,
  marketId: number,
  goodId: number,
  requestedUnits: number,
  budget: number,
  maxStockShare: number = 1
): { units: number; cost: number } {
  const market = network.get(marketId);
  const marketGood = market?.goods[goodId];
  const good = Goods.get(goodId);
  if (!market || !marketGood || !good || !isGoodEnabled(good) || requestedUnits <= 0 || budget <= 0) {
    return { units: 0, cost: 0 };
  }

  const price = customerBuyPrice(marketGood.price, market.centerBurgId, goodId);
  if (price <= 0) return { units: 0, cost: 0 };

  const affordableUnits = budget / price;
  const stockCap = marketGood.stock * Math.min(1, Math.max(0, maxStockShare));
  const units = rn(Math.min(requestedUnits, stockCap, affordableUnits), 4);
  if (units <= 0) return { units: 0, cost: 0 };

  const cost = rn(units * price, 2);
  setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - units), 4), "market.investment");
  recordGoodFlow({ direction: "sink", category: "marketInvestment", goodId, units, marketId });
  // The market sold the goods: the buyer's money reaches its cash (docs/plan/money-supply-mint.md §4.2).
  const treasury = market.marketTreasury ?? { balance: 0 };
  postMarketCash(treasury, cost, "market.investmentSale");
  market.marketTreasury = treasury;
  return { units, cost };
}
