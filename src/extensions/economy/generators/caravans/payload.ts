/** What a caravan carries: its slots, its value, and raw fresh food taken off it. */

import { getGoods } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { isFreshFoodGood } from "../goods-generator";
import { recordGoodFlow } from "../goodsBalanceLedger";
import type { Caravan } from "../marketTypes";
import { MerchantTradeCapital } from "../merchantTradeCapital";
import { UNIT_EPSILON } from "./epsilons";

export function payloadUsedSlots(caravan: Pick<Caravan, "payload">): number {
  return caravan.payload.reduce((sum, item) => {
    const slotsPerUnit = item.cargoSlotsPerUnit ?? 1;
    return sum + item.units * slotsPerUnit;
  }, 0);
}

export function payloadValuePerSlot(caravan: Caravan): number {
  const slots = payloadUsedSlots(caravan);
  return slots > UNIT_EPSILON ? caravan.payload.reduce((sum, item) => sum + item.value, 0) / slots : 0;
}

/** Removes raw fresh cargo from an existing loading or transit caravan. */
export function discardFreshPayload(caravan: Caravan): boolean {
  let changed = false;
  const surviving = caravan.payload.filter(item => {
    const good = getGoods().find(candidate => candidate.i === item.goodId);
    if (!good || !isFreshFoodGood(good)) return true;
    // No raw fresh cargo may remain on an existing loading/transit caravan after this rule
    // ships. It must be consumed or preserved at its origin instead.
    changed = true;
    if (caravan.sellerType === "market" && (item.lockedCapital ?? 0) > UNIT_EPSILON) {
      MerchantTradeCapital.settleLoss(caravan.seller, item.lockedCapital ?? 0);
    }
    if (caravan.buyerType === "market") MerchantTradeCapital.releaseEscrow(caravan.buyer, item.escrowAmount ?? 0);
    recordGoodFlow({
      direction: "sink",
      category: "spoilage",
      livestockCargoIds: item.livestockCargoIds,
      goodId: item.goodId,
      units: item.units,
      marketId: caravan.sellerType === "market" ? caravan.seller : undefined
    });
    return false;
  });
  if (!changed) return false;

  caravan.payload = surviving;
  caravan.units = rn(
    surviving.reduce((sum, item) => sum + item.units, 0),
    2
  );
  caravan.value = rn(
    surviving.reduce((sum, item) => sum + item.value, 0),
    2
  );
  return true;
}
