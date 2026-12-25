/** Warehouse lots that waited for free transport. */

import { getExportStagingLots, setNextCaravanId } from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import { DEFAULT_DRAFT_ANIMAL_ID } from "../caravanMovement";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { ensureNextCaravanId } from "./caravanIds";
import { UNIT_EPSILON } from "./epsilons";
import type { RouteBundle } from "./routeBundles";
import { stagingLotsToDeals } from "./routeBundles";
import { spawnCaravansForBundle } from "./spawnBundle";

/**
 * Loads the warehouse lots the last pass left for want of a free cart, barge or hull, as soon as
 * the dispatching market has one again. Carts come home through the month, and cargo waiting for
 * them went with the first one back rather than at the next production cycle
 * (port-freight-queue-and-warehouses.md §10.24).
 */
export function retryLotsAwaitingTransport(world: WorldContext): void {
  if (!world.pack.burgs) return;
  const waiting = getExportStagingLots().filter(lot => lot.awaitingTransport && lot.units > UNIT_EPSILON);
  if (!waiting.length) return;
  const ready = new Map<number, boolean>();
  const hasFreeTransport = (marketId: number): boolean => {
    let free = ready.get(marketId);
    if (free === undefined) {
      free =
        MerchantTransportAssets.getLargestAvailableLandCapacity(marketId, DEFAULT_DRAFT_ANIMAL_ID) > 0 ||
        MerchantTransportAssets.getAvailability(marketId).some(
          asset => asset.assetId === "river-barge" && asset.available > 0
        );
      ready.set(marketId, free);
    }
    return free;
  };
  const lots = waiting.filter(lot => hasFreeTransport(lot.marketId));
  if (!lots.length) return;
  const bundles = new Map<string, RouteBundle>();
  for (const deal of stagingLotsToDeals(lots)) {
    const key = `${deal.seller}-${deal.buyer}`;
    let bundle = bundles.get(key);
    if (!bundle) {
      bundle = { seller: deal.seller, sellerType: "market", buyer: deal.buyer, buyerType: "market", deals: [] };
      bundles.set(key, bundle);
    }
    bundle.deals.push(deal);
  }
  for (const lot of lots) lot.awaitingTransport = undefined;
  let nextId = ensureNextCaravanId();
  for (const bundle of bundles.values()) nextId = spawnCaravansForBundle(bundle, world, nextId);
  setNextCaravanId(nextId);
}
