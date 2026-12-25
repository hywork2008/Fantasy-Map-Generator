/** Cargo that does not leave: back to the exporter, or sold in port, with its rent and spoilage. */

import { getMarketById, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { ExportStaging } from "../exportStaging";
import { restoreFoodCoLoadToOrigin } from "../foodCoLoad";
import { recordGoodFlow } from "../goodsBalanceLedger";
import type { Caravan } from "../marketTypes";
import { MerchantTradeCapital, recordStaleSaleAtPort } from "../merchantTradeCapital";
import { portWarehouseOwner } from "../portWarehouses";
import { markRetailInventoryDirty } from "../retailInventory";
import { UNIT_EPSILON } from "./epsilons";

/**
 * Whether the caravan only shows the haul of what a town bought: the purchase took the goods off the market's stock,
 * paid for them and used them (buyMarketGoods()), so called off it has nothing to give back. Given back, the goods
 * were used and in stock again (docs/analytics/town-haul-return-20261225.md).
 */
const showsTownPurchase = (caravan: Caravan): boolean => caravan.buyerType === "burg";

/** Return loading cargo to the exporter market retail stock when a thin hold is cancelled. */
export function restoreLoadingCargoToOrigin(caravan: Caravan): void {
  if (caravan.sellerType !== "market") return;
  restoreFoodCoLoadToOrigin(caravan);
  if (showsTownPurchase(caravan)) return;
  for (const item of caravan.payload) {
    if (item.isFoodCoLoad) continue;
    ExportStaging.returnUnitsToRetail(caravan.seller, item.goodId, item.units, item.livestockCargoIds);
    if ((item.lockedCapital ?? 0) > UNIT_EPSILON) {
      const goodsRefund = item.goodsUnitCost === undefined ? undefined : rn(item.units * item.goodsUnitCost, 2);
      MerchantTradeCapital.unlock(caravan.seller, item.lockedCapital ?? 0, goodsRefund);
    }
    if (caravan.buyerType === "market") MerchantTradeCapital.releaseEscrow(caravan.buyer, item.escrowAmount ?? 0);
  }
}

/**
 * Share of the port's own price that cargo given up on fetches there: a forced sale to the port's
 * dealers, who took the risk of the next sailing (port-freight-queue-and-warehouses.md §4.4).
 */
const STALE_SALE_DISCOUNT = 0.7;

/**
 * Staple food that spoiled waiting in port comes off the cargo when it sails or is sold; the house
 * bears its cost and the importer's escrow for it is released (§4.4).
 */
function takePortSpoilage(caravan: Caravan): void {
  const spoiled = caravan.loading?.portSpoiledUnits;
  if (!spoiled || !caravan.loading) return;
  caravan.loading.portSpoiledUnits = undefined;
  let changed = false;
  for (const [key, lostUnits] of Object.entries(spoiled)) {
    const goodId = Number(key);
    const items = caravan.payload.filter(item => item.goodId === goodId && !item.isFoodCoLoad);
    const total = items.reduce((sum, item) => sum + item.units, 0);
    if (!(total > UNIT_EPSILON) || !(lostUnits > UNIT_EPSILON)) continue;
    const share = Math.min(1, lostUnits / total);
    for (const item of items) {
      const lost = rn(item.units * share, 2);
      if (!(lost > UNIT_EPSILON)) continue;
      const itemShare = lost / item.units;
      const locked = rn((item.lockedCapital ?? 0) * itemShare, 2);
      const escrow = rn((item.escrowAmount ?? 0) * itemShare, 2);
      if (caravan.sellerType === "market") MerchantTradeCapital.settleLoss(caravan.seller, locked);
      if (caravan.buyerType === "market") MerchantTradeCapital.releaseEscrow(caravan.buyer, escrow);
      if (item.lockedCapital !== undefined) item.lockedCapital = rn(Math.max(0, item.lockedCapital - locked), 2);
      if (item.escrowAmount !== undefined) item.escrowAmount = rn(Math.max(0, item.escrowAmount - escrow), 2);
      item.value = rn(item.value * (1 - itemShare), 2);
      item.units = rn(Math.max(0, item.units - lost), 2);
      recordGoodFlow({
        direction: "sink",
        category: "spoilage",
        livestockCargoIds: item.livestockCargoIds,
        goodId,
        units: lost,
        marketId: caravan.sellerType === "market" ? caravan.seller : undefined
      });
      changed = true;
    }
  }
  if (!changed) return;
  caravan.payload = caravan.payload.filter(item => item.units > UNIT_EPSILON);
  caravan.units = rn(
    caravan.payload.reduce((sum, item) => sum + item.units, 0),
    2
  );
  caravan.value = rn(
    caravan.payload.reduce((sum, item) => sum + item.value, 0),
    2
  );
}

/** The rent the cargo ran up in port, paid by its house to the port's warehouse owners (§10.20). */
export function payPortStorage(caravan: Caravan, portBurgId: number | undefined): void {
  takePortSpoilage(caravan);
  const due = caravan.loading?.portStorageDue ?? 0;
  if (caravan.loading) caravan.loading.portStorageDue = undefined;
  if (portBurgId === undefined || caravan.sellerType !== "market" || !(due > 0)) return;
  MerchantTradeCapital.payPortStorage(caravan.seller, due, portBurgId, portWarehouseOwner(portBurgId));
}

/**
 * Sea cargo given up on in port is not carted home: the house sells it to the port's market at a
 * discount and bears the loss (§4.4, §10.20). Cargo lying at its own market's port goes back into
 * that market's stock, which pays the discounted price for it.
 */
export function sellStaleCargoAtPort(caravan: Caravan, portBurgId: number): void {
  const burgMarket = getWorldContext().pack.burgs?.[portBurgId]?.market;
  const portMarket = getMarketById(typeof burgMarket === "number" ? burgMarket : caravan.seller);
  if (!portMarket || caravan.sellerType !== "market") {
    restoreLoadingCargoToOrigin(caravan);
    return;
  }
  payPortStorage(caravan, portBurgId);
  restoreFoodCoLoadToOrigin(caravan);
  if (showsTownPurchase(caravan)) return;
  let cost = 0;
  let saleValue = 0;
  for (const item of caravan.payload) {
    if (item.isFoodCoLoad) continue;
    const local = portMarket.goods[item.goodId]?.price ?? 0;
    const price = local > 0 ? local : (item.goodsUnitCost ?? 0);
    const sale = rn(item.units * price * STALE_SALE_DISCOUNT, 2);
    const locked = item.lockedCapital ?? 0;
    cost += locked;
    saleValue += sale;
    ExportStaging.returnUnitsToRetail(portMarket.i, item.goodId, item.units, item.livestockCargoIds);
    if (portMarket.i === caravan.seller) {
      if (locked > UNIT_EPSILON) MerchantTradeCapital.unlock(caravan.seller, locked, sale);
    } else {
      if (locked > UNIT_EPSILON)
        MerchantTradeCapital.settleArrival(caravan.seller, locked, portMarket.i, sale, 0, false);
    }
    if (caravan.buyerType === "market") MerchantTradeCapital.releaseEscrow(caravan.buyer, item.escrowAmount ?? 0);
  }
  markRetailInventoryDirty(portMarket.i);
  recordStaleSaleAtPort(cost, saleValue);
}
