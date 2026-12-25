/** Hulls an exporter can load or charter at a port. */

import { getMarketById, getMerchantTransportLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import type { MerchantWaterAssetReference } from "../marketTypes";
import { ballastPassageDays, hullCapacity, isFreeAt } from "./hulls";

/** A hull of the exporter's own lying free within this many days' passage counts as coming in (§4.2). */
const INBOUND_HORIZON_DAYS = 30;

export function getCharterableSeaCapacitySlots(marketId: number, portMarketId: number = marketId): number {
  let slots = 0;
  for (const ledger of getMerchantTransportLedgers()) {
    if (ledger.marketId === marketId) continue;
    for (const asset of ledger.waterAssets ?? []) {
      if (!isFreeAt(asset, portMarketId)) continue;
      slots += hullCapacity(asset);
    }
  }
  return slots;
}

export function getSeaRoomCapacitySlots(
  marketId: number,
  portMarketId: number = marketId,
  portBurgId?: number
): number {
  return getSeaRoomHulls(marketId, portMarketId, portBurgId).reduce((sum, hull) => sum + hull.capacity, 0);
}

export function getSeaRoomHulls(marketId: number, portMarketId: number = marketId, portBurgId?: number) {
  const burgs = getWorldContext().pack.burgs ?? [];
  const port = portBurgId ?? getMarketById(portMarketId)?.centerBurgId;
  const comingIn = (asset: MerchantWaterAssetReference): boolean => {
    if (asset.ballast) return burgs[asset.ballast.toBurgId]?.market === portMarketId;
    return (
      asset.state === "available" &&
      asset.berthBurgId !== undefined &&
      port !== undefined &&
      ballastPassageDays(asset.berthBurgId, port) <= INBOUND_HORIZON_DAYS
    );
  };
  const hulls: { hullId: number; capacity: number }[] = [];
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? [])
      if (isFreeAt(asset, portMarketId) || (ledger.marketId === marketId && comingIn(asset)))
        hulls.push({
          hullId: asset.shipHullId,
          capacity: hullCapacity(asset)
        });
  return hulls;
}

export function describeFreeHulls(
  burgId: number | undefined,
  portMarketId: number | undefined
): Record<"freeAtBurg" | "freeAtMarket", { count: number; slots: number; largest: number }> {
  const freeAtBurg = { count: 0, slots: 0, largest: 0 };
  const freeAtMarket = { count: 0, slots: 0, largest: 0 };
  const add = (entry: typeof freeAtBurg, slots: number) => {
    entry.count++;
    entry.slots += slots;
    entry.largest = Math.max(entry.largest, slots);
  };
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? []) {
      const slots = hullCapacity(asset);
      if (asset.state === "available" && !asset.ballast && asset.berthBurgId === burgId) add(freeAtBurg, slots);
      if (portMarketId !== undefined && isFreeAt(asset, portMarketId)) add(freeAtMarket, slots);
    }
  return { freeAtBurg, freeAtMarket };
}

export function ballastInboundSlotsToBurg(burgId: number): number {
  let slots = 0;
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? []) if (asset.ballast?.toBurgId === burgId) slots += hullCapacity(asset);
  return slots;
}
