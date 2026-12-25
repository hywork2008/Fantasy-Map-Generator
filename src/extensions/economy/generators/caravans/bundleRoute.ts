/** The route between the two ends of a bundle. */

import { getMarketById } from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { Markets } from "../markets-generator";
import type { TradeRouteSegment } from "../marketTypes";
import { getRouteDistanceKm } from "../tradeRouteDuration";
import { TradeRoutePlanner } from "../tradeRoutePlanner";
import type { LotDispatchOutcome } from "../tradeStageObserver";
import type { RouteBundle } from "./routeBundles";

function toTradeRoutePoint(point: readonly number[]): TradeRouteSegment["points"][number] {
  return typeof point[2] === "number" ? [point[0], point[1], point[2]] : [point[0], point[1]];
}

export interface BundleRoute {
  readonly startBurg: Burg;
  readonly routeSegments: TradeRouteSegment[];
  readonly distance: number;
}

/** The road, river and sea legs between the bundle's towns, or why it has none. */
export function planBundleRoute(
  bundle: RouteBundle,
  world: WorldContext
): BundleRoute | { outcome: LotDispatchOutcome } {
  const burgs = world.pack.burgs;
  if (!burgs) return { outcome: "noEndpoint" };

  let startBurgId: number;
  if (bundle.sellerType === "market") {
    const m = getMarketById(bundle.seller);
    if (!m) return { outcome: "noEndpoint" };
    startBurgId = m.centerBurgId;
  } else {
    startBurgId = bundle.seller;
  }

  let endBurgId: number;
  if (bundle.buyerType === "market") {
    const m = getMarketById(bundle.buyer);
    if (!m) return { outcome: "noEndpoint" };
    endBurgId = m.centerBurgId;
  } else {
    endBurgId = bundle.buyer;
  }

  const startBurg = burgs[startBurgId];
  const endBurg = burgs[endBurgId];

  if (!startBurg || !endBurg || startBurg.i === endBurg.i) return { outcome: "noEndpoint" };
  if (!Markets.isDomesticTradePair(startBurg, endBurg)) return { outcome: "notDomestic" };

  const routePath = TradeRoutePlanner.findRoutePath(startBurg.cell, endBurg.cell);
  // Trade matching books a pair with no road between them on a cross-country track, as pack
  // trains went where no road ran; the shipment takes the same track rather than waiting for a
  // road that never comes (port-freight-queue-and-warehouses.md §10.11).
  const crossCountry = !routePath?.segments.length && !Markets.usesStateBoundedTerritories();
  if (!routePath?.segments.length && !crossCountry) return { outcome: "noRoute" };

  const routeSegments: TradeRouteSegment[] = routePath?.segments.length
    ? routePath.segments.map(segment => ({
        type: segment.type,
        // Preserve cell ids for grade-aware duration (Phase 1).
        points: segment.points.map(toTradeRoutePoint),
        // Paved share of this leg at planning time — Public Works road promotions make the same
        // journey faster (docs/plan/economy-coupling-audit.md L8 stage 2).
        pavedShare: segment.pavedShare
      }))
    : [
        {
          type: "land",
          points: [
            [startBurg.x, startBurg.y, startBurg.cell],
            [endBurg.x, endBurg.y, endBurg.cell]
          ]
        }
      ];
  const distance = getRouteDistanceKm(routeSegments, world.distanceScale);
  if (distance <= 0) return { outcome: "noRoute" };
  return { startBurg, routeSegments, distance };
}
