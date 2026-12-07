/**
 * Cost of a merchant keel against what one more hull would earn at its home port
 * (docs/plan/shipbuilding-viability.md §3, §9.2, Phase V3). Observation only: each estimate goes to
 * the observer, and the keel is laid whatever it says.
 *
 * C: the class's whole bill of materials at the yard market's buying prices (timber included, §2.3).
 * P: per ended month of the port's record (`portHullWaits.ts`), the sea freight of the cargo that
 * waited for a hull, less what hulls already on the slip, ordered or sailing in ballast for the port
 * could take, and no more than the class carries in a month; a statistic of those months times 12,
 * times the payback years. Freight carries neither price level nor money scale, and the material
 * prices stood at price level 1.00 on every measured map (§8.1), so C and P are compared as they are.
 */

import type { ShipbuildingKeelViabilityRequest } from "@/extensions/hostTypes";
import { getGoods, getMarkets } from "../context/trade";
import { Markets } from "./markets-generator";
import { MerchantTransportAssets } from "./merchantTransportAssets";
import {
  getPortHullWaitHistory,
  getPortHullWaitOpenMonth,
  notePortHullWaitClock,
  type PortHullWaitMonth
} from "./portHullWaits";

/** Years a hull has to earn its cost back in (§7.3). Becomes `fmg-shipyard-payback-years` in V4. */
export const SHIP_PAYBACK_YEARS = 5;

/**
 * Loaded voyages a new hull makes a month: a loaded passage was 13-15 days on the measured maps,
 * out and back about a month (§8.1).
 */
export const SHIP_LOADED_VOYAGES_PER_MONTH = 1;

/**
 * A year's earnings of one more sloop at a port with no past, the lower quartile over the port-months
 * where cargo waited, four world maps with freight per km (§8.4, §8.5). Trade cargo only; to measure
 * again with town cargo in V3.
 */
export const NO_RECORD_ANNUAL_INCREMENT = 0.58;

/** Which waiting cargo a statistic counts (§8.5): trade only, with town cargo, with town cargo's first month only. */
export type ShipViabilityBasis = "trade" | "withTown" | "withTownFirst";

export type ShipViabilityStats = { mean: number; median: number; p25: number };

export type ShipViabilityClassEstimate = {
  id: string;
  cargoSlots: number;
  /** C */
  cost: number;
  /** One more hull's year of freight, by the cargo counted and the statistic over the months. */
  annual: Record<ShipViabilityBasis, ShipViabilityStats>;
};

export type ShipViabilityEstimate = {
  source: ShipbuildingKeelViabilityRequest["source"];
  yardBurgId: number;
  marketId: number;
  portBurgId: number;
  /** The class being laid down. */
  shipClassId: string;
  /** Ended months of the port's record used; 0 when the port has none and the statistic stands in. */
  months: number;
  /**
   * The month still open at the port, not in the statistics: a market's order follows the cargo that
   * waited since the last replenishment, which is often only in this month.
   */
  openMonth?: PortHullWaitMonth;
  pendingSlots: number;
  ballastInboundSlots: number;
  classes: ShipViabilityClassEstimate[];
  /** The class with the shortest payback (C over the p25 year, town cargo counted), if any earns. */
  fastestClassId?: string;
  /** Whether the class being laid down earns its C back in `SHIP_PAYBACK_YEARS` on that basis. */
  viable: boolean;
};

type Observer = (estimate: ShipViabilityEstimate) => void;
let observer: Observer | null = null;

/** Measurement hook (scripts/auditShipEarnings.mts). */
export function setShipViabilityObserver(next: Observer | null): void {
  observer = next;
}

function quantile(values: readonly number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const k = (sorted.length - 1) * p;
  const lo = Math.floor(k);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo);
}

function annualStats(monthly: readonly number[]): ShipViabilityStats {
  if (!monthly.length) {
    const fallback = {
      mean: NO_RECORD_ANNUAL_INCREMENT,
      median: NO_RECORD_ANNUAL_INCREMENT,
      p25: NO_RECORD_ANNUAL_INCREMENT
    };
    return fallback;
  }
  return {
    mean: (monthly.reduce((sum, value) => sum + value, 0) / monthly.length) * 12,
    median: quantile(monthly, 0.5) * 12,
    p25: quantile(monthly, 0.25) * 12
  };
}

function waited(row: PortHullWaitMonth, basis: ShipViabilityBasis): { slots: number; freight: number } {
  if (basis === "trade") return { slots: row.tradeSlots, freight: row.tradeSeaFreight };
  if (basis === "withTown")
    return { slots: row.tradeSlots + row.townSlots, freight: row.tradeSeaFreight + row.townSeaFreight };
  return { slots: row.tradeSlots + row.townFirstSlots, freight: row.tradeSeaFreight + row.townFirstSeaFreight };
}

/** One more hull's freight in a month: the waiting cargo others will not take, up to a month's carry. */
function monthlyIncrement(
  row: PortHullWaitMonth,
  basis: ShipViabilityBasis,
  cargoSlots: number,
  takenSlots: number
): number {
  const { slots, freight } = waited(row, basis);
  if (!(slots > 0)) return 0;
  const left = Math.max(0, slots - takenSlots);
  return (freight / slots) * Math.min(left, cargoSlots * SHIP_LOADED_VOYAGES_PER_MONTH);
}

function materialCost(marketId: number, materials: Readonly<Record<string, number>>): number {
  const market = getMarkets().find(entry => entry?.i === marketId);
  if (!market) return Number.NaN;
  const goods = getGoods();
  let cost = 0;
  for (const [name, amount] of Object.entries(materials)) {
    const good = goods.find(entry => entry.name === name);
    if (good && amount > 0) cost += amount * Markets.quoteMarket(market, good.i).buyPrice;
  }
  return cost;
}

const BASES: readonly ShipViabilityBasis[] = ["trade", "withTown", "withTownFirst"];

export function estimateShipViability(request: ShipbuildingKeelViabilityRequest): ShipViabilityEstimate {
  notePortHullWaitClock();
  const history = getPortHullWaitHistory(request.portBurgId);
  const ballastInboundSlots = MerchantTransportAssets.ballastInboundSlotsToBurg(request.portBurgId);
  const takenSlots = Math.max(0, request.pendingSlots) + ballastInboundSlots;
  const classes = request.classes.map(shipClass => {
    const annual = {} as Record<ShipViabilityBasis, ShipViabilityStats>;
    for (const basis of BASES)
      annual[basis] = annualStats(history.map(row => monthlyIncrement(row, basis, shipClass.cargoSlots, takenSlots)));
    return {
      id: shipClass.id,
      cargoSlots: shipClass.cargoSlots,
      cost: materialCost(request.marketId, shipClass.materials),
      annual
    };
  });
  const payback = (entry: ShipViabilityClassEstimate) =>
    entry.annual.withTown.p25 > 0 ? entry.cost / entry.annual.withTown.p25 : Number.POSITIVE_INFINITY;
  const fastest = classes.reduce<ShipViabilityClassEstimate | undefined>(
    (best, entry) => (Number.isFinite(payback(entry)) && (!best || payback(entry) < payback(best)) ? entry : best),
    undefined
  );
  const built = classes.find(entry => entry.id === request.shipClassId);
  return {
    source: request.source,
    yardBurgId: request.yardBurgId,
    marketId: request.marketId,
    portBurgId: request.portBurgId,
    shipClassId: request.shipClassId,
    months: history.length,
    openMonth: getPortHullWaitOpenMonth(request.portBurgId),
    pendingSlots: request.pendingSlots,
    ballastInboundSlots,
    classes,
    fastestClassId: fastest?.id,
    viable: Boolean(built) && payback(built!) <= SHIP_PAYBACK_YEARS
  };
}

/** Estimates the keel for the observer; does nothing without one, as the estimate changes nothing yet. */
export function observeKeelViability(request: ShipbuildingKeelViabilityRequest): void {
  notePortHullWaitClock();
  if (observer) observer(estimateShipViability(request));
}
