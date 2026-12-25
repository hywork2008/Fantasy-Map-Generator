/** Vehicles that join, leave or change a market's fleet. */

import { moveOwnedLivestock } from "../livestockLots";
import type { MerchantLandAssetBalance } from "../marketTypes";
import { assertBalance, landAssetTotal, takeDraftAnimalHeads } from "./balances";
import { computeLandFleetNeedCounts } from "./landFleet";
import { ensureLedger, findLedger } from "./ledgers";

/**
 * Share of the vehicles that stood free at home all cycle, beyond what the measured trade needs,
 * that a market lets go each cycle. A carrier did not keep a team eating in the stable for want of
 * freight: idle carts and beasts were sold to peasants and local carters (§10.13).
 */
const IDLE_LAND_ASSET_RELEASE_SHARE = 0.25;

/**
 * Cycles in a row a kind must stand partly idle before any goes. Trade ran by the season: grain
 * moved after harvest and roads closed in winter, and a carrier kept his teams through a slack
 * season he knew would end.
 */
const IDLE_LAND_ASSET_RELEASE_CYCLES = 6;

export function releaseIdleLandAssets(
  marketId: number,
  isStillWanted: (assetId: MerchantLandAssetBalance["assetId"]) => boolean = () => false
): Partial<Record<MerchantLandAssetBalance["assetId"], { count: number; draftAnimalHeads: number }>> {
  const released: Partial<Record<MerchantLandAssetBalance["assetId"], { count: number; draftAnimalHeads: number }>> =
    {};
  const ledger = findLedger(marketId);
  if (!ledger) return released;
  const keep = computeLandFleetNeedCounts(marketId);
  for (const balance of ledger.landAssets) {
    const idle = Math.min(balance.idleLowWater ?? 0, balance.available);
    balance.idleLowWater = undefined;
    const kept =
      balance.assetId === "pack-train" ? keep.packTrain : balance.assetId === "cart" ? keep.cart : keep.wagon;
    const surplus = Math.min(idle, landAssetTotal(balance) - kept);
    if (!(surplus > 0) || (balance.hiredDays ?? 0) > 0 || (balance.hired ?? 0) > 0 || isStillWanted(balance.assetId)) {
      balance.idleCycles = undefined;
      balance.idleSurplus = undefined;
      continue;
    }
    balance.idleCycles = (balance.idleCycles ?? 0) + 1;
    balance.idleSurplus = Math.min(balance.idleSurplus ?? surplus, surplus);
    if (balance.idleCycles < IDLE_LAND_ASSET_RELEASE_CYCLES) continue;
    const count = Math.ceil(balance.idleSurplus * IDLE_LAND_ASSET_RELEASE_SHARE);
    if (!(count > 0)) continue;
    const draftAnimalHeads = takeDraftAnimalHeads(balance, count);
    balance.available -= count;
    balance.idleSurplus -= count;
    assertBalance(balance);
    released[balance.assetId] = { count, draftAnimalHeads };
  }
  return released;
}

export function transferLandAssets(
  fromMarketId: number,
  toMarketId: number,
  assetId: MerchantLandAssetBalance["assetId"],
  quantity: number
): number {
  const from = findLedger(fromMarketId)?.landAssets.find(asset => asset.assetId === assetId);
  const to = ensureLedger(toMarketId)?.landAssets.find(asset => asset.assetId === assetId);
  const count = Math.min(Math.floor(quantity), from?.available ?? 0);
  if (!from || !to || !(count > 0)) return 0;
  const openingUnits = from.draftAnimalHeads ?? 0;
  const heads = takeDraftAnimalHeads(from, count);
  if (heads > 0)
    moveOwnedLivestock({
      species: "Horses",
      units: heads,
      openingUnits,
      fromOwnerId: `fleet:${fromMarketId}:${assetId}`,
      toOwnerId: `fleet:${toMarketId}:${assetId}`,
      marketId: toMarketId,
      locationId: `fleet:${toMarketId}:${assetId}`
    });
  if (heads > 0) to.draftAnimalHeads = (to.draftAnimalHeads ?? 0) + heads;
  from.available -= count;
  to.available += count;
  assertBalance(from);
  assertBalance(to);
  return count;
}

export function addAvailableLandAssets(
  marketId: number,
  assetId: MerchantLandAssetBalance["assetId"],
  quantity: number,
  draftAnimalHeads = 0
): void {
  if (!(quantity > 0)) return;
  const ledger = ensureLedger(marketId);
  const balance = ledger?.landAssets.find(asset => asset.assetId === assetId);
  if (!balance) return;
  balance.available += quantity;
  if (draftAnimalHeads > 0) balance.draftAnimalHeads = (balance.draftAnimalHeads ?? 0) + draftAnimalHeads;
  assertBalance(balance);
}
