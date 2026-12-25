/** Ends a caravan's use of its vehicles, barges and hulls, and brings back what was in repair. */

import { getMarketById, getMerchantTransportLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import type { Caravan, MerchantTransportLedger, TransportReservation } from "../marketTypes";
import { forEachLandBalance, forEachRiverBalance, reservedHullIds } from "./allocations";
import {
  MAINTENANCE_RECOVERY_DAYS,
  makeRiverBalance,
  ownUnits,
  recoverBalance,
  releaseHired,
  takeDraftAnimalHeads
} from "./balances";
import { advanceHullsAtSea } from "./hullReconciliation";
import { findWaterAsset } from "./hulls";
import { ensureLedger, findLedger } from "./ledgers";
import { getReservation } from "./reservation";
import { isOneWayRiverCraftEra, salvageRiverBarges, takeBargeRope } from "./riverBarges";
import { releaseShipbuildingHulls } from "./shipbuildingRequests";

export type SettlementOutcome = "arrived" | "lost" | "raided";

type SettledCaravan = Pick<Caravan, "transportReservationId"> & Partial<Pick<Caravan, "buyer" | "buyerType">>;

export function settleCaravan(caravan: SettledCaravan, outcome: SettlementOutcome): void {
  if (caravan.transportReservationId === undefined) return;
  const reservation = getReservation(caravan.transportReservationId);
  if (reservation?.state !== "inTransit") return;
  const ledger = findLedger(reservation.dispatcherMarketId);
  if (!ledger) return;

  settleVehicles(ledger, reservation, outcome);
  settleBarges(ledger, reservation, outcome, getDestinationMarketId(caravan));
  settleHulls(reservation, outcome, getDestinationBurgId(caravan));
  reservation.state = outcome === "arrived" ? "released" : "lost";
}

function getDestinationMarketId({ buyer, buyerType }: SettledCaravan): number | undefined {
  if (typeof buyer !== "number") return undefined;
  if (buyerType === "market") return buyer;
  return buyerType === "burg" ? getWorldContext().pack.burgs[buyer]?.market : undefined;
}

function getDestinationBurgId({ buyer, buyerType }: SettledCaravan): number | null {
  if (typeof buyer !== "number") return null;
  if (buyerType === "burg") return buyer;
  return buyerType === "market" ? (getMarketById(buyer)?.centerBurgId ?? null) : null;
}

function settleVehicles(
  ledger: MerchantTransportLedger,
  reservation: TransportReservation,
  outcome: SettlementOutcome
): void {
  forEachLandBalance(ledger, reservation.allocations, (balance, allocation) => {
    const own = ownUnits(allocation);
    if (outcome === "raided") takeDraftAnimalHeads(balance, own);
    balance.inTransit -= own;
    if (outcome === "arrived") balance.available += own;
    else if (outcome === "lost" && own > 0) {
      balance.maintenance += own;
      balance.recoveryDays = MAINTENANCE_RECOVERY_DAYS;
    }
    releaseHired(balance, allocation);
  });
}

/** Barges end their voyage at the destination market: broken up there, or taken into its fleet. */
function settleBarges(
  ledger: MerchantTransportLedger,
  reservation: TransportReservation,
  outcome: SettlementOutcome,
  destinationMarketId: number | undefined
): void {
  const destinationLedger =
    typeof destinationMarketId === "number" ? (ensureLedger(destinationMarketId) ?? ledger) : ledger;
  const oneWay = isOneWayRiverCraftEra(reservation.dispatcherMarketId);
  forEachRiverBalance(ledger, reservation.allocations, (sourceBalance, allocation) => {
    const rope = takeBargeRope(sourceBalance, allocation.unitCount);
    sourceBalance.inTransit -= allocation.unitCount;
    if (oneWay || outcome === "raided") {
      // Built for this trip: broken up for its wood and rope on arrival, lost with its cargo otherwise.
      // A raided barge is lost in any era.
      if (outcome === "arrived") salvageRiverBarges(destinationMarketId, allocation.unitCount, rope);
      return;
    }
    joinBargeFleet(destinationLedger, allocation.unitCount, rope, outcome === "arrived");
  });
}

function joinBargeFleet(ledger: MerchantTransportLedger, barges: number, rope: number, sound: boolean): void {
  let balance = ledger.riverAssets.find(asset => asset.assetId === "river-barge");
  if (!balance) {
    balance = makeRiverBalance(0);
    ledger.riverAssets.push(balance);
  }
  if (rope > 0) balance.ropeCoils = rn((balance.ropeCoils ?? 0) + rope, 6);
  if (sound) balance.available += barges;
  else {
    balance.maintenance += barges;
    balance.recoveryDays = MAINTENANCE_RECOVERY_DAYS;
  }
}

function settleHulls(
  reservation: TransportReservation,
  outcome: SettlementOutcome,
  destinationBurgId: number | null
): void {
  const hullIds = reservedHullIds(reservation.allocations);
  for (const hullId of hullIds) {
    const asset = findWaterAsset(hullId);
    if (!asset) continue;
    asset.state = outcome === "arrived" ? "available" : "maintenance";
    asset.reservationId = undefined;
    // An arrived hull lies at the destination port until it is reserved again (§4.2).
    if (outcome === "arrived" && typeof destinationBurgId === "number") {
      asset.berthBurgId = destinationBurgId;
      asset.idleDays = 0;
    }
  }
  releaseShipbuildingHulls(hullIds, outcome === "arrived" ? "arrived" : "lost", destinationBurgId);
}

export function recoverMaintenance(deltaDays: number): void {
  if (deltaDays <= 0) return;
  advanceHullsAtSea(deltaDays);
  for (const ledger of getMerchantTransportLedgers()) {
    for (const balance of ledger.landAssets) {
      if ((balance.hired ?? 0) > 0) balance.hiredDays = (balance.hiredDays ?? 0) + (balance.hired ?? 0) * deltaDays;
      balance.idleLowWater = Math.min(balance.idleLowWater ?? balance.available, balance.available);
      recoverBalance(balance, deltaDays);
    }
    for (const balance of ledger.riverAssets) recoverBalance(balance, deltaDays);
  }
}
