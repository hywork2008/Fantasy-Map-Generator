/**
 * Carriage paid to whoever carried the cargo, when a stage of its route sets off
 * (docs/plan/carrier-freight-payment.md §7, §8.3). A shipment that reaches its port overland or by
 * river leaves twice (`stageSegments()`); each stage pays its own legs' share of the whole route's
 * freight (`getTransportCost()`, split by leg length times the way's rate as `getSeaFreightShare()`).
 *
 * - Town cargo (a town and its market): the town's treasury pays, the seller when it sells and the
 *   buyer when it buys.
 * - Staple food riding spare room (`isFoodCoLoad`): the importing market's cash pays.
 * - Trade cargo: road and river carriage was paid at booking (`payFreight()`); the sea part held in
 *   the exporting market's cash since (`seaFreightUnitCost`) is paid now, once.
 * - A State's procurement: the State's treasury pays the carriage it priced the order with
 *   (docs/plan/unpaid-payments.md §3.2).
 *
 * Hulls are paid to their home port's households, the market's own carts and barges to its centre
 * town's, hired carts to the households of the town the stage sets off from. Livestock walking in a
 * drove with no cart pays its drovers, the households of the town it leaves (unpaid-payments.md
 * §3.3); so does its road carriage when it walks beside carts that hold no room for it
 * (`getRouteCargoSlotsPerUnit()` is 0, docs/plan/payment-verification-scenarios.md §4.2). A payer
 * short of cash pays what it has, shared out the same way; the rest is not owed.
 */

import { getWorldContext } from "../context/economyApi";
import { getGoods, getMarkets, getMerchantTransportLedgers } from "../context/trade";
import { postBurgCash, postMarketCash, postStateCash } from "./accounts";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import type { Caravan, TradeRouteSegment } from "./marketTypes";
import { stageSegments } from "./seaRoutePorts";
import { getRouteCargoSlotsPerUnit, walksOverland } from "./tradeCargo";
import { getFreightModeFactor, getTransportCost } from "./tradeOpportunityEstimator";
import { getRouteDistanceKm, getSegmentDistanceMapUnits } from "./tradeRouteDuration";

export type CarrierFreightKind = "town" | "coLoad" | "trade" | "strategic";
type Way = "land" | "river" | "sea";

export type CarrierFreightEvent = {
  kind: CarrierFreightKind;
  /** What the stage's carriage came to, and what the payer could pay of it. */
  due: number;
  paid: number;
  /** Paid by way (`hiredLand` for hired carts, `drove` for drovers). */
  byWay: Record<string, number>;
};
let observer: ((event: CarrierFreightEvent) => void) | null = null;
/** Measurement hook (scripts/auditCarrierFreight.mts). */
export function setCarrierFreightObserver(next: typeof observer): void {
  observer = next;
}

const CHANNEL: Record<CarrierFreightKind, string> = {
  town: "freight.townCargo",
  coLoad: "freight.coLoad",
  trade: "trade.seaFreight",
  strategic: "procurement.freight"
};

const wayOf = (type: TradeRouteSegment["type"]): Way =>
  type === "sea" || type === "water" ? "sea" : type === "river" ? "river" : "land";

/** Each way's share of the whole route's freight that this stage's legs carry. */
function stageWayShares(caravan: Caravan): Record<Way, number> {
  const weight = (segment: TradeRouteSegment) =>
    (segment.points?.length ? getSegmentDistanceMapUnits({ points: segment.points }) : 0) *
    getFreightModeFactor(segment.type);
  const all = caravan.routeSegments.reduce((sum, segment) => sum + weight(segment), 0);
  const shares: Record<Way, number> = { land: 0, river: 0, sea: 0 };
  if (!(all > 0)) return shares;
  for (const segment of stageSegments(caravan)) shares[wayOf(segment.type)] += weight(segment) / all;
  return shares;
}

/** The town a stage sets off from: the port for a shipment already there, else its origin. */
function stageOriginBurgId(caravan: Caravan): number | undefined {
  if (caravan.portTransfer?.atPort) return caravan.portTransfer.portBurgId;
  if (caravan.sellerType === "burg") return caravan.seller;
  return getMarkets().find(market => market.i === caravan.seller)?.centerBurgId;
}

type Payer = { kind: CarrierFreightKind; market?: number; burg?: number; state?: number };
type Bill = { payer: Payer; byRecipient: Map<number, number>; byWay: Record<string, number> };

/** A State's procurement caravan: who pays, and the carriage per unit its order was priced with. */
export type StrategicFreight = { stateId: number; freightUnitCost: number };

/** Pays the carriage of the stage `caravan` is setting off on. */
export function payDepartureFreight(caravan: Caravan, strategic?: StrategicFreight): void {
  const shares = stageWayShares(caravan);
  if (!(shares.land + shares.river + shares.sea > 0)) return;
  const allocations = caravan.transportAllocations ?? [];

  // Who carries each way, with their shares of it.
  const homes = new Map<number, number>();
  if (shares.sea > 0)
    for (const ledger of getMerchantTransportLedgers())
      for (const asset of ledger.waterAssets ?? []) homes.set(asset.shipHullId, asset.homeBurgId);
  const hulls: [number, number][] = [];
  let hullSlots = 0;
  for (const allocation of allocations) {
    if (allocation.mode !== "water" || !allocation.shipHullIds?.length) continue;
    const each = (allocation.usedSlots ?? 0) / allocation.shipHullIds.length;
    for (const id of allocation.shipHullIds) {
      const home = homes.get(id);
      if (home === undefined || !(each > 0)) continue;
      hulls.push([home, each]);
      hullSlots += each;
    }
  }
  const land = allocations.filter(allocation => allocation.mode === "land");
  const landUnits = land.reduce((sum, allocation) => sum + allocation.unitCount, 0);
  const hiredShare = landUnits > 0 ? land.reduce((sum, a) => sum + (a.hiredUnits ?? 0), 0) / landUnits : 0;
  // No cart on the road: the cargo walks, driven by the town it leaves.
  const drove = landUnits <= 0;
  const dispatcherCentre = getMarkets().find(market => market.i === caravan.transportDispatcherMarketId)?.centerBurgId;
  const origin = stageOriginBurgId(caravan);

  const bills = new Map<string, Bill>();
  const charge = (payer: Payer, way: string, recipient: number | undefined, amount: number) => {
    if (!recipient || !(amount > 0) || getWorldContext().pack.burgs[recipient]?.removed) return;
    const key = `${payer.kind}:${payer.market ?? ""}:${payer.burg ?? ""}:${payer.state ?? ""}`;
    let bill = bills.get(key);
    if (!bill) {
      bill = { payer, byRecipient: new Map(), byWay: {} };
      bills.set(key, bill);
    }
    bill.byRecipient.set(recipient, (bill.byRecipient.get(recipient) ?? 0) + amount);
    bill.byWay[way] = (bill.byWay[way] ?? 0) + amount;
  };
  const chargeSea = (payer: Payer, amount: number) => {
    if (!(hullSlots > 0)) return;
    for (const [home, slots] of hulls) charge(payer, "sea", home, (amount * slots) / hullSlots);
  };

  const town = caravan.sellerType === "burg" || caravan.buyerType === "burg";
  const goods = new Map(getGoods().map(good => [good.i, good]));
  let distanceKm: number | undefined;
  /** Whether the item walks the road in a drove, taking no cart room (goods-physical-units.md §5.4.5). */
  const walks = (goodId: number) => {
    const good = goods.get(goodId);
    return good !== undefined && walksOverland(good) && getRouteCargoSlotsPerUnit(good, caravan.routeSegments) === 0;
  };
  const chargeAll = (payer: Payer, freight: number, walking: boolean) => {
    chargeSea(payer, freight * shares.sea);
    charge(payer, "river", dispatcherCentre, freight * shares.river);
    if (drove || walking) charge(payer, "drove", origin, freight * shares.land);
    else {
      charge(payer, "land", dispatcherCentre, freight * shares.land * (1 - hiredShare));
      charge(payer, "hiredLand", origin, freight * shares.land * hiredShare);
    }
  };
  for (const item of caravan.payload) {
    if (!(item.units > 0)) continue;
    if (strategic && item.strategicProcurementOrderId !== undefined) {
      chargeAll(
        { kind: "strategic", state: strategic.stateId },
        strategic.freightUnitCost * item.units,
        walks(item.goodId)
      );
      continue;
    }
    if (!item.isFoodCoLoad && !town) {
      // Trade cargo: only the held sea carriage is left to pay, on the stage that sails.
      const held = item.units * (item.seaFreightUnitCost ?? 0);
      if (shares.sea > 0 && held > 0) {
        chargeSea({ kind: "trade", market: caravan.seller }, held);
        item.seaFreightUnitCost = undefined;
      }
      continue;
    }
    const good = goods.get(item.goodId);
    if (!good) continue;
    const payer: Payer = item.isFoodCoLoad
      ? { kind: "coLoad", market: caravan.buyerType === "market" ? caravan.buyer : undefined }
      : { kind: "town", burg: caravan.sellerType === "burg" ? caravan.seller : caravan.buyer };
    if (payer.market === undefined && payer.burg === undefined) continue;
    distanceKm ??= getRouteDistanceKm(caravan.routeSegments, getWorldContext().distanceScale);
    chargeAll(payer, getTransportCost(distanceKm, good, caravan.routeSegments) * item.units, walks(good.i));
  }
  for (const bill of bills.values()) settle(bill);
}

function settle({ payer, byRecipient, byWay }: Bill): void {
  const due = [...byRecipient.values()].reduce((sum, amount) => sum + amount, 0);
  if (!(due > 0)) return;
  const { pack } = getWorldContext();
  const burg = payer.burg === undefined ? undefined : pack.burgs[payer.burg];
  const state = payer.state === undefined ? undefined : pack.states?.[payer.state];
  const treasury =
    payer.market === undefined ? undefined : getMarkets().find(market => market.i === payer.market)?.marketTreasury;
  const cash = burg
    ? burg.removed
      ? 0
      : (burg.treasury ?? 0)
    : state
      ? state.removed
        ? 0
        : (state.treasury ?? 0)
      : (treasury?.balance ?? 0);
  const ratio = Math.min(1, Math.max(0, cash) / due);
  // Each recipient's share is rounded first; the payer is debited exactly their sum.
  let paid = 0;
  const channel = CHANNEL[payer.kind];
  for (const [recipient, amount] of byRecipient) {
    const share = Math.round(amount * ratio * 100) / 100;
    if (!(share > 0)) continue;
    creditHouseholdWealth(recipient, share, channel);
    paid += share;
  }
  paid = Math.round(paid * 100) / 100;
  if (paid > 0) {
    if (burg) postBurgCash(burg, -paid, channel);
    else if (state) postStateCash(state, -paid, channel);
    else if (treasury) postMarketCash(treasury, -paid, channel);
  }
  observer?.({
    kind: payer.kind,
    due,
    paid,
    byWay: Object.fromEntries(Object.entries(byWay).map(([way, amount]) => [way, amount * ratio]))
  });
}
