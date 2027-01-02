/**
 * Goods a user draws from a market's stock are paid for at the market's buying price, to whoever owns
 * that stock (docs/plan/market-stock-draw-payments.md §2). Firewood and peat come into the market unpaid
 * and are sold for the market's rural households (heating.ts), so their price is the farms'; hay the farms
 * consigned sells first and its price is theirs (livestockFeed.ts); every other good the market bought,
 * so the market's cash takes it.
 */
import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { postMarketCash, postStateCash } from "./accounts";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { customerBuyPrice } from "./marketPricing";
import type { Market } from "./marketTypes";
import { settlePayables } from "./payables";
import { creditRuralHouseholdWealth, debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";

/** Who pays for a draw: a town's households, a market's rural households, or a State's treasury. */
export type StockDrawPayer =
  /** `keep`: money of the households this draw may not touch, their food, fuel and cloth (townEssentials.ts). */
  | { kind: "burg"; burgId: number; keep?: number }
  | { kind: "rural"; market: Market }
  | { kind: "state"; state: Pick<State, "treasury"> };

/** Goods the farms hand to the market unpaid and are paid for when sold (heating.ts). */
const FARM_SOLD_GOODS = new Set(["Wood", "Peat"]);
const CONSIGNED_HAY = "Fodder";

function payerFunds(payer: StockDrawPayer): number {
  if (payer.kind === "burg") return Math.max(0, getHouseholdWealth(payer.burgId) - (payer.keep ?? 0));
  if (payer.kind === "rural") return getRuralHouseholdWealth(payer.market);
  return Math.max(0, payer.state.treasury ?? 0);
}

function debitPayer(payer: StockDrawPayer, amount: number, channel: string): number {
  if (payer.kind === "burg") return debitHouseholdWealth(payer.burgId, amount, channel);
  if (payer.kind === "rural") return debitRuralHouseholdWealth(payer.market, amount, channel);
  const paid = rn(Math.min(amount, Math.max(0, payer.state.treasury ?? 0)), 2);
  if (paid > 0) postStateCash(payer.state, -paid, channel);
  return Math.max(0, paid);
}

/**
 * Credits what was paid for `units` of a Good drawn from `market`'s stock to the stock's owner. Call it
 * before the stock is lowered: consigned hay is counted against the stock the sale came out of.
 */
export function creditStockOwner(
  market: Market,
  good: { i: number; name: string },
  units: number,
  paid: number,
  channel: string
): void {
  if (!(paid > 0)) return;
  // A market without a food ledger has no rural purse yet; its merchants keep the Wood money too (heating.ts).
  if (FARM_SOLD_GOODS.has(good.name) && market.foodLedger) {
    creditRuralHouseholdWealth(market, paid, channel);
    return;
  }
  market.marketTreasury ??= { balance: 0 };
  const treasury = market.marketTreasury;
  postMarketCash(treasury, paid, channel);
  if (good.name !== CONSIGNED_HAY || !(units > 0)) return;
  // The farms' consigned hay sells first, and what it fetches is theirs (livestockFeed.ts).
  const stock = market.goods[good.i]?.stock ?? 0;
  const farmLots = Math.min(units, Math.max(0, Math.min(treasury.ruralHayConsignedLots ?? 0, stock)));
  let proceeds = 0;
  if (farmLots > 0 && market.foodLedger) {
    treasury.ruralHayConsignedLots = (treasury.ruralHayConsignedLots ?? 0) - farmLots;
    proceeds = rn((paid * farmLots) / units, 2);
    postMarketCash(treasury, -proceeds, channel);
    creditRuralHouseholdWealth(market, proceeds, channel);
  }
  settlePayables(market, { phase: "fodderSale", amount: rn(paid - proceeds, 2) });
}

/**
 * Pays for up to `units` of a Good about to be drawn from `market`'s stock: the payer pays the market's
 * buying price, as far as its money goes, and the stock's owner is credited. Returns the units paid
 * for; the caller draws only those. A Good with no price is drawn free.
 */
export function payForStockDraw(
  market: Market,
  good: { i: number; name: string },
  units: number,
  payer: StockDrawPayer,
  channel: string
): number {
  if (!(units > 0)) return 0;
  const row = market.goods[good.i];
  const priceBurgId = payer.kind === "burg" ? payer.burgId : market.centerBurgId;
  const price = row ? customerBuyPrice(row.price ?? 0, priceBurgId, good.i) : 0;
  if (!(price > 0)) return units;
  const affordable = rn(Math.min(units, payerFunds(payer) / price), 4);
  if (!(affordable > 0)) return 0;
  const cost = rn(affordable * price, 2);
  // Less than a cent's worth is not charged.
  if (!(cost > 0)) return affordable;
  const paid = debitPayer(payer, cost, channel);
  if (!(paid > 0)) return 0;
  // Paid in full, the whole draw stands; the cent rounding of the bill must not shave it.
  const drawn = paid + 0.000001 >= cost ? affordable : Math.min(affordable, rn(paid / price, 4));
  creditStockOwner(market, good, drawn, paid, channel);
  return drawn;
}

/**
 * Pays for `units` of a Good already drawn from `market`'s stock, as far as the payer's money goes, and
 * credits the stock's owner. For a draw whose amount was planned before it could be paid for (the
 * pressing's casks, docs/plan/market-stock-draw-payments.md §3.5). Returns what was paid.
 */
export function payForDrawnStock(
  market: Market,
  good: { i: number; name: string },
  units: number,
  payer: StockDrawPayer,
  channel: string
): number {
  if (!(units > 0)) return 0;
  const priceBurgId = payer.kind === "burg" ? payer.burgId : market.centerBurgId;
  const price = customerBuyPrice(market.goods[good.i]?.price ?? 0, priceBurgId, good.i);
  if (!(price > 0)) return 0;
  const paid = debitPayer(payer, rn(units * price, 2), channel);
  creditStockOwner(market, good, units, paid, channel);
  return paid;
}
