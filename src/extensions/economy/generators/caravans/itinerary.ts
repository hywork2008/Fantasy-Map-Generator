/** Where a caravan sails from and to, for reservations and for the ships on the map. */

import { getMarketById } from "@/extensions/economy/economyContext";
import { simEvents } from "@/simulation/events";
import type { Caravan, TradeRouteSegment } from "../marketTypes";
import { seaDepartureMarketId } from "../seaRoutePorts";

export function resolveEndpointBurgId(endpointType: "burg" | "market", endpointId: number): number | null {
  if (endpointType === "burg") return endpointId;
  const market = getMarketById(endpointId);
  return market?.centerBurgId ?? null;
}

export function caravanItinerary(
  caravan: Pick<Caravan, "seller" | "sellerType" | "buyer" | "buyerType" | "portTransfer">
): {
  originBurgId: number | null;
  destinationBurgId: number | null;
} {
  return {
    // The sea stage of a transferred shipment leaves from the port it was set down at (§10.19).
    originBurgId: caravan.portTransfer?.atPort
      ? caravan.portTransfer.portBurgId
      : resolveEndpointBurgId(caravan.sellerType, caravan.seller),
    destinationBurgId: resolveEndpointBurgId(caravan.buyerType, caravan.buyer)
  };
}

/** Itinerary for a reservation: the endpoints, and the port the sea leg leaves from (§10.7). */
export function reservationItinerary(
  caravan: Pick<Caravan, "seller" | "sellerType" | "buyer" | "buyerType" | "portTransfer">,
  routeSegments: readonly TradeRouteSegment[]
) {
  return { ...caravanItinerary(caravan), seaPortMarketId: seaDepartureMarketId(routeSegments) };
}

/** Push live caravan progress onto Shipbuilding hull itineraries (finite fleet P1). */
export function publishCaravanHullPositions(caravans: readonly Caravan[]): void {
  const updates: {
    hullId: number;
    caravanId: number;
    originBurgId: number | null;
    destinationBurgId: number | null;
    progress: number;
    phase: "transit" | "loading";
  }[] = [];

  for (const caravan of caravans) {
    if (caravan.state !== "transit" && caravan.state !== "loading") continue;
    const hullIds = (caravan.transportAllocations ?? []).flatMap(allocation => allocation.shipHullIds ?? []);
    if (!hullIds.length) continue;
    const { originBurgId, destinationBurgId } = caravanItinerary(caravan);
    const startKm = caravan.portTransfer?.atPort ? caravan.portTransfer.atKm : 0;
    const stageKm = caravan.totalDistance - startKm;
    const progress =
      caravan.state === "loading"
        ? 0
        : stageKm > 0
          ? Math.max(0, Math.min(1, (caravan.currentDistance - startKm) / stageKm))
          : 0;
    for (const hullId of hullIds) {
      updates.push({
        hullId,
        caravanId: caravan.i,
        originBurgId,
        destinationBurgId,
        progress,
        phase: caravan.state === "loading" ? "loading" : "transit"
      });
    }
  }

  if (!updates.length) return;
  simEvents.dispatchEvent(new CustomEvent("fmg:economy-caravan-hull-positions", { detail: { updates } }));
}
