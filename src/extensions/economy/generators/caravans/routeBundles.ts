/** Deals and warehouse lots gathered by exporter and importer. */

import { getDeals, getExportStagingLots } from "@/extensions/economy/economyContext";
import type { Caravan, Deal, ExportStagingLot } from "../marketTypes";
import { UNIT_EPSILON } from "./epsilons";

export type RouteBundle = {
  seller: number;
  sellerType: "burg" | "market";
  buyer: number;
  buyerType: "burg" | "market";
  deals: Deal[];
};

export function sameRouteBundle(
  caravan: Caravan,
  bundle: { seller: number; sellerType: string; buyer: number; buyerType: string }
): boolean {
  return (
    caravan.seller === bundle.seller &&
    caravan.sellerType === bundle.sellerType &&
    caravan.buyer === bundle.buyer &&
    caravan.buyerType === bundle.buyerType
  );
}

/** Flags the warehouse lots of a pass that found no free transport, for the daily retry. */
export function markAwaitingTransport(deals: readonly Deal[]): void {
  const ids = new Set(deals.map(deal => deal.stagingLotId).filter((id): id is number => id !== undefined));
  if (!ids.size) return;
  for (const lot of getExportStagingLots())
    if (ids.has(lot.id) && lot.units > UNIT_EPSILON) lot.awaitingTransport = true;
}

/** Staging lots → deal-shaped rows so buildCargoManifests can pack them. */
export function stagingLotsToDeals(lots: readonly ExportStagingLot[]): Deal[] {
  const liveDeals = getDeals();
  return lots
    .filter(lot => lot.units > UNIT_EPSILON)
    .map(lot => {
      // Deal ids restart every production cycle, so a lot booked in an earlier cycle can share its
      // `dealId` with an unrelated deal of this one. Two lots under one id were packed as one
      // manifest row of the first lot's good: the hold came out over capacity and never sailed
      // (long-distance-merchant-reach-capital.md §16).
      const linked =
        lot.dealId !== undefined
          ? liveDeals.find(deal => deal.i === lot.dealId && deal.stagingLotId === lot.id)
          : undefined;
      return {
        i: linked?.i ?? -lot.id,
        seller: lot.marketId,
        sellerType: "market" as const,
        buyer: lot.destinationMarketId,
        buyerType: "market" as const,
        good: lot.goodId,
        units: lot.units,
        remainingUnits: lot.units,
        price: lot.unitCost,
        tax: (lot.taxPerUnit ?? 0) * lot.units,
        distance: lot.distance ?? linked?.distance,
        durationDays: lot.durationDays ?? linked?.durationDays,
        maintenanceCost: lot.maintenanceCost ?? linked?.maintenanceCost,
        stagingLotId: lot.id,
        spawned: false
      };
    });
}

/**
 * Bundles deals sharing an exporter/importer pair — the unit a caravan/route is planned
 * against. Shared by spawnFromDeals() and spawnFromDealsIncrementally() so both loop over
 * the exact same bundles, either synchronously or in yielded batches.
 */
export function buildDealBundles(deals: Deal[]): RouteBundle[] {
  type RouteKey = `${number}-${string}-${number}-${string}`;
  const bundles = new Map<RouteKey, RouteBundle>();

  const addToBundle = (deal: Deal): void => {
    if ((deal.remainingUnits ?? deal.units) <= UNIT_EPSILON || deal.spawned) return;
    const key: RouteKey = `${deal.seller}-${deal.sellerType}-${deal.buyer}-${deal.buyerType}`;
    let bundle = bundles.get(key);
    if (!bundle) {
      bundle = {
        seller: deal.seller,
        sellerType: deal.sellerType,
        buyer: deal.buyer,
        buyerType: deal.buyerType,
        deals: []
      };
      bundles.set(key, bundle);
    }
    bundle.deals.push(deal);
  };

  // Phase C: market↔market physical cargo lives in the export warehouse, not only on deals.
  for (const deal of stagingLotsToDeals(getExportStagingLots())) addToBundle(deal);

  // Local aggregation still uses ephemeral deals (no warehouse).
  for (const deal of deals) {
    if (deal.sellerType === "market" && deal.buyerType === "market") continue;
    addToBundle(deal);
  }

  return Array.from(bundles.values());
}
