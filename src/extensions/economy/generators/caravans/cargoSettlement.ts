/** Paid cargo settled on arrival or lost on the road. */

import { getMarketById } from "@/extensions/economy/economyContext";
import { discardLivestockCargo } from "../livestockLots";
import { observeMarketGoodMoney } from "../marketGoodMoney";
import { getWarPriceModifier } from "../marketPricing";
import type { Caravan, Market } from "../marketTypes";
import { MerchantTradeCapital } from "../merchantTradeCapital";
import { UNIT_EPSILON } from "./epsilons";

/** One paid cargo item settled on arrival or lost on the road, for headless observation (labor-per-good.md §10.26). */
export interface CargoSettlementEvent {
  readonly outcome: "arrived" | "lost";
  readonly goodId: number;
  readonly dealId?: number;
  readonly sellerId: number;
  readonly buyerId: number;
  readonly units: number;
  /** The house's capital in the cargo: goods, carriage and taxes. */
  readonly lockedCapital: number;
  readonly orderedByImporter: boolean;
  /** Price per unit agreed at booking. */
  readonly saleUnitPrice?: number;
  /** The importer's price on the day of arrival (war included). */
  readonly arrivalUnitPrice?: number;
  /** Price per unit the importer paid; 0 for cargo lost. */
  readonly paidUnitPrice: number;
}

let cargoSettlementObserver: ((event: CargoSettlementEvent) => void) | null = null;

/** Installs (or with null removes) the read-only tap on paid cargo settlement. */
export function setCargoSettlementObserver(next: ((event: CargoSettlementEvent) => void) | null): void {
  cargoSettlementObserver = next;
}

/** The importer's price for a good on the day cargo arrives, as the trade quotes it (war included); null without one. */
function arrivalUnitPrice(market: Market | undefined, goodId: number): number | null {
  const price = market?.goods[goodId]?.price;
  if (!market || !(price !== undefined && price > 0)) return null;
  return price * getWarPriceModifier(market.centerBurgId, goodId);
}

export function settlePayloadCapital(caravan: Caravan, outcome: "arrived" | "lost"): void {
  if (caravan.sellerType !== "market") return;
  const buyerMarket = caravan.buyerType === "market" ? getMarketById(caravan.buyer) : undefined;
  for (const item of caravan.payload) {
    if (item.isFoodCoLoad) continue;
    if (outcome === "lost") discardLivestockCargo(item.livestockCargoIds);
    const locked = item.lockedCapital ?? 0;
    if (!(locked > UNIT_EPSILON)) continue;
    const observed = cargoSettlementObserver && {
      outcome,
      goodId: item.goodId,
      dealId: item.dealId,
      sellerId: caravan.seller,
      buyerId: caravan.buyer,
      units: item.units,
      lockedCapital: locked,
      orderedByImporter: Boolean(item.orderedByImporter),
      saleUnitPrice: item.saleUnitPrice,
      arrivalUnitPrice: arrivalUnitPrice(buyerMarket, item.goodId) ?? undefined
    };
    if (outcome === "lost") {
      if (observed) cargoSettlementObserver?.({ ...observed, paidUnitPrice: 0 });
      MerchantTradeCapital.settleLoss(caravan.seller, locked);
      // The seller bears the loss on the road; the buyer's escrow goes back to it.
      if (buyerMarket) MerchantTradeCapital.releaseEscrow(buyerMarket.i, item.escrowAmount ?? 0);
      continue;
    }
    // Cargo the importer ordered is paid at the price agreed at booking: the importer bears a fall on the way.
    // Cargo the house pushed there unasked sells at the importer's price on the day it arrives: the house bears a
    // misread price or a fall (docs/plan/labor-per-good.md §10.25, §10.26). Before §10.25 the importer paid the
    // house's letters' price for both, up to twice its own (docs/analytics/wool-caravan-speculation-20261219.md §4).
    const unitPrice =
      (item.orderedByImporter ? item.saleUnitPrice : arrivalUnitPrice(buyerMarket, item.goodId)) ??
      item.saleUnitPrice ??
      0;
    if (observed) cargoSettlementObserver?.({ ...observed, paidUnitPrice: unitPrice });
    if (buyerMarket)
      observeMarketGoodMoney({
        marketId: buyerMarket.i,
        goodId: item.goodId,
        channel: "trade.purchase",
        amount: -item.units * unitPrice,
        units: item.units
      });
    MerchantTradeCapital.settleArrival(
      caravan.seller,
      locked,
      buyerMarket?.i,
      item.units * unitPrice,
      item.escrowAmount ?? 0
    );
  }
}
