/** The requests Economy sends to Shipbuilding, which owns the hulls. */

import { simEvents } from "@/simulation/events";

/** Asks for the current hulls. Returns whether Shipbuilding answered. */
export function requestMerchantHullSnapshot(): boolean {
  const detail = { source: "economy" as const, handled: false };
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-merchant-hulls-request", { detail }));
  return detail.handled;
}

export function reserveShipbuildingHulls(
  hullIds: readonly number[],
  itinerary?: {
    caravanId?: number;
    originBurgId?: number | null;
    destinationBurgId?: number | null;
  }
): boolean {
  const detail = {
    hullIds,
    caravanId: itinerary?.caravanId,
    originBurgId: itinerary?.originBurgId,
    destinationBurgId: itinerary?.destinationBurgId,
    result: undefined as "fulfilled" | "unavailable" | undefined
  };
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-merchant-hull-reservation-request", { detail }));
  return detail.result === "fulfilled";
}

export function releaseShipbuildingHulls(
  hullIds: readonly number[],
  outcome: "arrived" | "lost",
  destinationBurgId?: number | null
): void {
  if (!hullIds.length) return;
  const detail = {
    hullIds,
    outcome,
    destinationBurgId,
    result: undefined as "fulfilled" | "unavailable" | undefined
  };
  simEvents.dispatchEvent(new CustomEvent("fmg:shipbuilding-merchant-hull-release-request", { detail }));
}
