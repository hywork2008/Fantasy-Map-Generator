/** Merchant hulls: what they carry, where they lie and how long a light passage takes. */

import { getMerchantTransportLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import { SHIP_CLASS_DEFINITIONS } from "@/extensions/hostTypes";
import { CaravanMovement } from "../caravanMovement";
import type { MerchantWaterAssetReference } from "../marketTypes";

/** Coastal track over the straight line between two ports. */
const BALLAST_DETOUR = 1.4;

/** A light ship waits on wind and on her owner's orders; ballast passages run slower than freight. */
const BALLAST_SLOWNESS = 1.5;

/** A hull may be another market's, chartered for this trip (§4.2), so look in every ledger. */
export function findWaterAsset(hullId: number): MerchantWaterAssetReference | undefined {
  for (const ledger of getMerchantTransportLedgers()) {
    const asset = ledger.waterAssets?.find(item => item.shipHullId === hullId);
    if (asset) return asset;
  }
  return undefined;
}

/** The market a port belongs to, or null for a hull at sea. */
export function berthMarketId(asset: MerchantWaterAssetReference): number | null {
  if (asset.berthBurgId === undefined) return null;
  const marketId = getWorldContext().pack.burgs?.[asset.berthBurgId]?.market;
  return typeof marketId === "number" ? marketId : null;
}

function homeMarketId(asset: MerchantWaterAssetReference): number | null {
  const marketId = getWorldContext().pack.burgs?.[asset.homeBurgId]?.market;
  return typeof marketId === "number" ? marketId : null;
}

/**
 * Whether a free hull lies at one of the market's ports and can take cargo there. A hull serves
 * only the port she lies in, her owner's cargo included (§10.6): a ship that delivered at a far
 * port finds her next freight there or sails back. A free hull whose berth is not known lies at
 * her home port.
 */
export function isFreeAt(asset: MerchantWaterAssetReference, portMarketId: number): boolean {
  if (asset.state !== "available" || asset.ballast) return false;
  const lying = asset.berthBurgId === undefined ? homeMarketId(asset) : berthMarketId(asset);
  return lying === portMarketId;
}

/** Days a light hull takes from port to port: the coastal track at an unhurried pace. */
export function ballastPassageDays(fromBurgId: number, toBurgId: number): number {
  const burgs = getWorldContext().pack.burgs ?? [];
  const from = burgs[fromBurgId];
  const to = burgs[toBurgId];
  if (!from || !to) return Number.POSITIVE_INFINITY;
  const kmPerMapUnit = getWorldContext().distanceScale || 1;
  const seaKmPerDay = Math.max(1, CaravanMovement.getOptions().seaKmPerDay);
  const km = Math.hypot(to.x - from.x, to.y - from.y) * kmPerMapUnit * BALLAST_DETOUR;
  return Math.max(1, Math.ceil((km / seaKmPerDay) * BALLAST_SLOWNESS));
}

export function getShipDefinition(shipClassId: string) {
  return SHIP_CLASS_DEFINITIONS.find(shipClass => shipClass.id === shipClassId);
}

export function hullCapacity(asset: MerchantWaterAssetReference): number {
  return getShipDefinition(asset.shipClassId)?.cargoCapacitySlots ?? 0;
}
