/** Chooses the hulls that carry a load. */

import { getMerchantTransportLedgers } from "@/extensions/economy/economyContext";
import type { MerchantTransportLedger, MerchantWaterAssetReference, TransportAllocation } from "../marketTypes";
import { getShipDefinition, isFreeAt } from "./hulls";

/**
 * Cargo slots are sums of units times slots per unit, so a load two sloops carry can come to
 * 560.0000000000001: hulls take a load within this much of their room (shipbuilding-viability.md §9.7 4).
 */
const HOLD_SLOT_TOLERANCE = 1e-6;

type Entry = {
  asset: MerchantWaterAssetReference;
  definition: NonNullable<ReturnType<typeof getShipDefinition>>;
};

/** Hulls for the sea cargo of `allocations`, or null when they cannot be found. */
export function allocateWaterAssets(
  ledger: MerchantTransportLedger,
  allocations: readonly TransportAllocation[],
  waterAssetModeActive: boolean,
  portMarketId: number = ledger.marketId
): TransportAllocation[] | null {
  const requested = allocations.filter(allocation => allocation.mode === "water" && allocation.usedSlots > 0);
  if (!requested.length) return [];
  if (!waterAssetModeActive) return null;

  // Only hulls lying at the port the cargo sails from take it, the market's own first (§10.6).
  // Hulls of other markets lying there take freight as well (§4.2); for a market without a
  // port, that is another market's port (§10.7).
  const available = freeHullsAt(portMarketId, ledger.waterAssets);
  const chartered = freeHullsAt(
    portMarketId,
    getMerchantTransportLedgers()
      .filter(other => other.marketId !== ledger.marketId)
      .flatMap(other => other.waterAssets ?? [])
  );
  const resolved: TransportAllocation[] = [];

  for (const allocation of requested) {
    const neededSlots = allocation.usedSlots;
    let selected = pickHulls(available, neededSlots);
    if (!selected.length) selected = pickHulls([...available, ...chartered], neededSlots);
    if (!selected.length) return null;

    let remainingSlots = neededSlots;
    for (const entry of selected) {
      const index = available.indexOf(entry);
      if (index >= 0) available.splice(index, 1);
      const charterIndex = chartered.indexOf(entry);
      if (charterIndex >= 0) chartered.splice(charterIndex, 1);
      const capacitySlots = entry.definition.cargoCapacitySlots;
      const usedSlots = Math.min(capacitySlots, remainingSlots);
      remainingSlots -= usedSlots;
      resolved.push({
        mode: "water",
        transportId: entry.definition.id,
        transportName: entry.definition.name,
        unitCount: 1,
        capacitySlots,
        usedSlots,
        shipHullIds: [entry.asset.shipHullId]
      });
    }
  }
  return resolved;
}

function freeHullsAt(portMarketId: number, assets: readonly MerchantWaterAssetReference[]): Entry[] {
  return assets
    .filter(asset => isFreeAt(asset, portMarketId))
    .map(asset => ({ asset, definition: getShipDefinition(asset.shipClassId) }))
    .filter((entry): entry is Entry => Boolean(entry.definition));
}

/** The smallest hull that holds the load, or else the largest hulls until they hold it together. */
function pickHulls(pool: Entry[], neededSlots: number): Entry[] {
  const single = pool
    .filter(entry => entry.definition.cargoCapacitySlots + HOLD_SLOT_TOLERANCE >= neededSlots)
    .sort((left, right) => left.definition.cargoCapacitySlots - right.definition.cargoCapacitySlots)[0];
  return single ? [single] : takeWaterConvoy(pool, neededSlots);
}

function takeWaterConvoy<T extends { definition: { cargoCapacitySlots: number } }>(
  available: readonly T[],
  neededSlots: number
): T[] {
  const selected: T[] = [];
  let capacity = 0;
  for (const entry of [...available].sort(
    (left, right) => right.definition.cargoCapacitySlots - left.definition.cargoCapacitySlots
  )) {
    selected.push(entry);
    capacity += entry.definition.cargoCapacitySlots;
    if (capacity + HOLD_SLOT_TOLERANCE >= neededSlots) return selected;
  }
  return [];
}
