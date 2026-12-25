/** Matches the ledgers to the merchant hulls Shipbuilding publishes, and moves the hulls day by day. */

import { getMarketById, getMerchantTransportLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import type { ShipbuildingMerchantHullSnapshot } from "@/extensions/hostTypes";
import { simEvents } from "@/simulation/events";
import type { MerchantWaterAssetReference } from "../marketTypes";
import { ensureLedger } from "./ledgers";

export function reconcileMerchantHulls(hulls: readonly ShipbuildingMerchantHullSnapshot[]): void {
  const burgs = getWorldContext().pack.burgs ?? [];
  const hullIdsByMarket = new Map<number, Set<number>>();

  for (const hull of hulls) {
    const marketId = burgs[hull.homeBurgId]?.market;
    if (typeof marketId !== "number" || !getMarketById(marketId)) continue;
    const ledger = ensureLedger(marketId);
    if (!ledger) continue;
    const existing = ledger.waterAssets.find(asset => asset.shipHullId === hull.id);
    const next = referenceHull(hull, existing);
    if (existing && next.berthBurgId === undefined) delete existing.berthBurgId;
    if (existing) Object.assign(existing, next);
    else ledger.waterAssets.push(next);

    let ids = hullIdsByMarket.get(marketId);
    if (!ids) {
      ids = new Set();
      hullIdsByMarket.set(marketId, ids);
    }
    ids.add(hull.id);
  }

  for (const ledger of getMerchantTransportLedgers()) {
    const currentIds = hullIdsByMarket.get(ledger.marketId) ?? new Set<number>();
    ledger.waterAssets ??= [];
    ledger.waterAssets = ledger.waterAssets.filter(asset => currentIds.has(asset.shipHullId));
  }
}

/** The ledger's reference to a hull. A hull that is booked or sails in ballast keeps the state Economy gave her. */
function referenceHull(
  hull: ShipbuildingMerchantHullSnapshot,
  existing: MerchantWaterAssetReference | undefined
): MerchantWaterAssetReference {
  const state =
    existing?.reservationId !== undefined || existing?.ballast
      ? existing.state
      : hull.status === "maintenance"
        ? "maintenance"
        : hull.status === "cargo"
          ? "inTransit"
          : "available";
  const berth = hull.status === "docked" ? (hull.currentBurgId ?? hull.homeBurgId) : undefined;
  return {
    shipHullId: hull.id,
    shipClassId: hull.shipClassId,
    homeBurgId: hull.homeBurgId,
    state,
    ...(existing?.reservationId === undefined ? {} : { reservationId: existing.reservationId }),
    ...(typeof berth === "number" ? { berthBurgId: berth } : {})
  };
}

/** Free hulls count their days in port; hulls sailing in ballast berth when they arrive. */
export function advanceHullsAtSea(deltaDays: number): void {
  for (const ledger of getMerchantTransportLedgers()) {
    for (const asset of ledger.waterAssets ?? []) {
      if (asset.ballast) {
        asset.ballast.daysLeft -= deltaDays;
        if (asset.ballast.daysLeft > 0) continue;
        const burgId = asset.ballast.toBurgId;
        delete asset.ballast;
        asset.state = "available";
        asset.berthBurgId = burgId;
        asset.idleDays = 0;
        simEvents.dispatchEvent(
          new CustomEvent("fmg:economy-merchant-hull-reposition", { detail: { hullId: asset.shipHullId, burgId } })
        );
        continue;
      }
      if (asset.state === "available" && asset.berthBurgId !== undefined)
        asset.idleDays = (asset.idleDays ?? 0) + deltaDays;
    }
  }
}
