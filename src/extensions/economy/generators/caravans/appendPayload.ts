/** Load a packed manifest onto a caravan. */

import { getGoods } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { ExportStaging, mergeUnitPrice } from "../exportStaging";
import { isFreshFoodGood } from "../goods-generator";
import type { Caravan, Deal, TradePaymentTerms } from "../marketTypes";
import { UNIT_EPSILON } from "./epsilons";

export function appendPayloadFromManifest(
  caravan: Caravan,
  manifest: { items: { deal: Deal; units: number; cargoSlotsPerUnit: number }[] }
): number {
  let totalUnits = caravan.units;
  let totalValue = caravan.value;
  let addedSlots = 0;
  for (const item of manifest.items) {
    let units = item.units;
    let lockedCapital = 0;
    let goodsUnitCost: number | undefined;
    let seaFreightUnitCost: number | undefined;
    let saleUnitPrice: number | undefined;
    let orderedByImporter: boolean | undefined;
    let paymentTerms: TradePaymentTerms | undefined;
    let escrowAmount = 0;
    let freshnessAgeDays: number | undefined;
    let livestockCargoIds: string[] | undefined;
    const good = getGoods().find(candidate => candidate.i === item.deal.good);
    // selectRouteCargo normally prevents this. Keep this boundary fail-closed so a stale
    // manifest, strategic caller, or user-edited catalogue cannot put raw food on a caravan.
    if (!good || isFreshFoodGood(good)) continue;
    // Prefer export-warehouse take when the deal (or pseudo-deal) is backed by a staging lot.
    if (item.deal.stagingLotId !== undefined) {
      const taken = ExportStaging.takeFromLot(item.deal.stagingLotId, item.units);
      units = taken.units;
      lockedCapital = taken.lockedCapital;
      goodsUnitCost = taken.goodsUnitCost;
      seaFreightUnitCost = taken.seaFreightUnitCost;
      saleUnitPrice = taken.saleUnitPrice;
      orderedByImporter = taken.orderedByImporter;
      paymentTerms = taken.paymentTerms;
      escrowAmount = taken.escrowAmount ?? 0;
      freshnessAgeDays = taken.freshnessAgeDays;
      livestockCargoIds = taken.livestockCargoIds;
      if (units <= UNIT_EPSILON) continue;
      item.deal.remainingUnits = Math.max(0, (item.deal.remainingUnits ?? item.deal.units) - units);
    } else {
      const remainingUnits = item.deal.remainingUnits ?? item.deal.units;
      item.deal.remainingUnits = Math.max(0, remainingUnits - units);
    }
    item.deal.spawned = (item.deal.remainingUnits ?? 0) <= UNIT_EPSILON;

    const value = item.deal.price * units;
    totalUnits += units;
    totalValue += value;
    addedSlots += units * item.cargoSlotsPerUnit;
    const existing = caravan.payload.find(
      entry =>
        entry.dealId === item.deal.i && entry.goodId === item.deal.good && entry.stagingLotId === item.deal.stagingLotId
    );
    if (existing) {
      if (livestockCargoIds?.length)
        existing.livestockCargoIds = [...(existing.livestockCargoIds ?? []), ...livestockCargoIds];
      existing.goodsUnitCost = mergeUnitPrice(existing.goodsUnitCost, existing.units, goodsUnitCost, units);
      if (seaFreightUnitCost !== undefined || existing.seaFreightUnitCost !== undefined)
        existing.seaFreightUnitCost = mergeUnitPrice(
          existing.seaFreightUnitCost ?? 0,
          existing.units,
          seaFreightUnitCost ?? 0,
          units
        );
      existing.saleUnitPrice = mergeUnitPrice(existing.saleUnitPrice, existing.units, saleUnitPrice, units);
      if (escrowAmount > 0) existing.escrowAmount = rn((existing.escrowAmount ?? 0) + escrowAmount, 2);
      existing.units += units;
      existing.value += value;
      existing.lockedCapital = (existing.lockedCapital ?? 0) + lockedCapital;
      if (freshnessAgeDays !== undefined) {
        existing.freshnessAgeDays = Math.max(existing.freshnessAgeDays ?? 0, freshnessAgeDays);
      }
    } else {
      caravan.payload.push({
        livestockCargoIds,
        goodId: item.deal.good,
        dealId: item.deal.i,
        units,
        value,
        cargoSlotsPerUnit: item.cargoSlotsPerUnit,
        strategicProcurementOrderId: item.deal.strategicProcurementOrderId,
        stagingLotId: item.deal.stagingLotId,
        lockedCapital: lockedCapital > UNIT_EPSILON ? lockedCapital : undefined,
        goodsUnitCost,
        seaFreightUnitCost,
        saleUnitPrice,
        orderedByImporter,
        paymentTerms,
        escrowAmount: escrowAmount > 0 ? escrowAmount : undefined,
        freshnessAgeDays
      });
    }
  }
  caravan.units = rn(totalUnits, 2);
  caravan.value = rn(totalValue, 2);
  return addedSlots;
}
