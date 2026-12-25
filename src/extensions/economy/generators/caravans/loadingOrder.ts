/** Whose cargo goes first. */

import { getCaravans } from "@/extensions/economy/economyContext";
import type { Caravan, TradeRouteSegment } from "../marketTypes";
import { isAtPort, stageSegments } from "../seaRoutePorts";
import { payloadValuePerSlot } from "./payload";
import { routeNeedsSeaHulls } from "./transportChecks";

/**
 * Whether older cargo of the same house waits at the landing for a river barge. Barges are built
 * for the cargo waiting for one, and the boat went to the cargo that came first; a new shipment
 * leaves after it, in the daily loading pass (port-freight-queue-and-warehouses.md §10.11).
 */
export function waitsBehindAtLanding(caravan: Caravan): boolean {
  const hasRiver = (route: readonly TradeRouteSegment[]) => route.some(segment => segment.type === "river");
  if (!hasRiver(stageSegments(caravan))) return false;
  return getCaravans().some(
    other =>
      other.i < caravan.i &&
      other.state === "loading" &&
      !isAtPort(other) &&
      other.transportDispatcherMarketId === caravan.transportDispatcherMarketId &&
      hasRiver(stageSegments(other))
  );
}

/** Land shipments in their own order, then sea shipments by value per slot, dearest first. */
export function loadingOrder(caravans: readonly Caravan[]): Caravan[] {
  const land: Caravan[] = [];
  const sea: { caravan: Caravan; value: number }[] = [];
  for (const caravan of caravans) {
    if (caravan.state !== "loading" || !caravan.loading) continue;
    if (routeNeedsSeaHulls(stageSegments(caravan))) sea.push({ caravan, value: payloadValuePerSlot(caravan) });
    else land.push(caravan);
  }
  sea.sort((a, b) => b.value - a.value);
  return [...land, ...sea.map(entry => entry.caravan)];
}
