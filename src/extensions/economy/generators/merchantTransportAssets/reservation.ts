/** Books vehicles, barges and hulls for a caravan, sends them off or lets them go. */

import {
  getNextTransportReservationId,
  getTransportReservations,
  setNextTransportReservationId,
  setTransportReservations
} from "@/extensions/economy/economyContext";
import type {
  MerchantLandAssetBalance,
  MerchantRiverAssetBalance,
  MerchantTransportLedger,
  TransportAllocation,
  TransportReservation
} from "../marketTypes";
import {
  forEachLandBalance,
  forEachRiverBalance,
  hasLandAllocation,
  hasRiverAllocation,
  hasWaterAllocation,
  moveUnits,
  reservedHullIds
} from "./allocations";
import { assertBalance, ownUnits, releaseHired } from "./balances";
import { allocateWaterAssets } from "./hullAllocation";
import { findWaterAsset } from "./hulls";
import { hireCap } from "./landHire";
import { ensureLedger, findLedger } from "./ledgers";
import { releaseShipbuildingHulls, reserveShipbuildingHulls } from "./shipbuildingRequests";

export type TransportReservationResult = {
  reservation: TransportReservation;
  dispatcherMarketId: number;
};

export type TransportItinerary = {
  originBurgId?: number | null;
  destinationBurgId?: number | null;
  /** Market of the port the sea leg leaves from; hulls lying there may be chartered (§10.7). */
  seaPortMarketId?: number;
};

type LandBooking = {
  allocation: TransportAllocation;
  balance: MerchantLandAssetBalance;
  own: number;
  hired: number;
};

type BargeBooking = { balance: MerchantRiverAssetBalance | undefined; allocations: TransportAllocation[] };

export function getReservation(reservationId: number | undefined): TransportReservation | undefined {
  return reservationId === undefined ? undefined : getTransportReservations().find(item => item.id === reservationId);
}

/** Checks everything before the ledgers change; the hulls are booked with Shipbuilding last. */
export function reserveTransport(
  dispatcherMarketId: number,
  caravanId: number,
  allocations: readonly TransportAllocation[],
  itinerary: TransportItinerary | undefined,
  waterAssetModeActive: boolean
): TransportReservationResult | null {
  if (!hasLandAllocation(allocations) && !hasWaterAllocation(allocations) && !hasRiverAllocation(allocations))
    return null;
  const ledger = ensureLedger(dispatcherMarketId);
  if (!ledger) return null;

  const vehicles = chooseVehicles(ledger, allocations);
  if (!vehicles) return null;
  const barges = chooseBarges(ledger, allocations);
  if (!barges) return null;
  const waterAllocations = allocateWaterAssets(ledger, allocations, waterAssetModeActive, itinerary?.seaPortMarketId);
  if (hasWaterAllocation(allocations) && waterAssetModeActive && !waterAllocations) return null;

  const resolvedAllocations = resolveAllocations(allocations, vehicles, waterAllocations);
  const hullIds = reservedHullIds(resolvedAllocations);
  if (
    hullIds.length &&
    !reserveShipbuildingHulls(hullIds, {
      caravanId,
      originBurgId: itinerary?.originBurgId,
      destinationBurgId: itinerary?.destinationBurgId
    })
  ) {
    return null;
  }

  takeVehicles(vehicles);
  takeBarges(barges);
  const reservation = recordReservation(dispatcherMarketId, caravanId, resolvedAllocations, hullIds);
  return { reservation, dispatcherMarketId };
}

/** Own vehicles first; the rest are hired from local carriers up to the hire share (§3). */
function chooseVehicles(
  ledger: MerchantTransportLedger,
  allocations: readonly TransportAllocation[]
): LandBooking[] | null {
  const bookings: LandBooking[] = [];
  for (const allocation of allocations) {
    if (allocation.mode !== "land" || !(allocation.unitCount > 0)) continue;
    const balance = ledger.landAssets.find(asset => asset.assetId === allocation.transportId);
    if (!balance) return null;
    const own = Math.min(balance.available, allocation.unitCount);
    const hired = allocation.unitCount - own;
    if (hired > 0 && (balance.hired ?? 0) + hired > hireCap(balance, ledger)) return null;
    bookings.push({ allocation, balance, own, hired });
  }
  return bookings;
}

function chooseBarges(
  ledger: MerchantTransportLedger,
  allocations: readonly TransportAllocation[]
): BargeBooking | null {
  const wanted = allocations.filter(allocation => allocation.mode === "river" && allocation.unitCount > 0);
  const balance = ledger.riverAssets.find(asset => asset.assetId === "river-barge");
  if (wanted.some(allocation => allocation.transportId !== "river-barge")) return null;
  const count = wanted.reduce((sum, item) => sum + item.unitCount, 0);
  if (wanted.length && (!balance || balance.available < count)) return null;
  return { balance, allocations: wanted };
}

/** The allocations as booked: hired vehicles marked, sea cargo on the chosen hulls. */
function resolveAllocations(
  allocations: readonly TransportAllocation[],
  vehicles: readonly LandBooking[],
  waterAllocations: readonly TransportAllocation[] | null
): TransportAllocation[] {
  const hiredByAllocation = new Map<TransportAllocation, number>(
    vehicles.map(entry => [entry.allocation, entry.hired])
  );
  const withHire = (allocation: TransportAllocation): TransportAllocation => {
    const hired = hiredByAllocation.get(allocation) ?? 0;
    const { hiredUnits: _ignored, ...rest } = allocation;
    return hired > 0 ? { ...rest, hiredUnits: hired } : rest;
  };
  return waterAllocations
    ? [...allocations.filter(allocation => allocation.mode !== "water").map(withHire), ...waterAllocations]
    : allocations.map(withHire);
}

function takeVehicles(bookings: readonly LandBooking[]): void {
  for (const { balance, own, hired } of bookings) {
    moveUnits(balance, "available", "reserved", own);
    if (hired > 0) balance.hired = (balance.hired ?? 0) + hired;
    assertBalance(balance);
  }
}

function takeBarges({ balance, allocations }: BargeBooking): void {
  if (!balance) return;
  for (const allocation of allocations) {
    moveUnits(balance, "available", "reserved", allocation.unitCount);
    assertBalance(balance);
  }
}

function recordReservation(
  dispatcherMarketId: number,
  caravanId: number,
  allocations: readonly TransportAllocation[],
  hullIds: readonly number[]
): TransportReservation {
  const nextId = getNextTransportReservationId();
  const reservation: TransportReservation = {
    id: nextId,
    dispatcherMarketId,
    caravanId,
    allocations: allocations.map(allocation => ({ ...allocation })),
    state: "reserved"
  };
  const reservations = getTransportReservations();
  reservations.push(reservation);
  for (const hullId of hullIds) {
    const asset = findWaterAsset(hullId);
    if (!asset) continue;
    asset.state = "reserved";
    asset.reservationId = reservation.id;
  }
  setTransportReservations(reservations);
  setNextTransportReservationId(nextId + 1);
  return reservation;
}

export function departReservation(reservationId: number): void {
  const reservation = getReservation(reservationId);
  if (reservation?.state !== "reserved") return;
  const ledger = findLedger(reservation.dispatcherMarketId);
  if (!ledger) return;

  forEachLandBalance(ledger, reservation.allocations, (balance, allocation) =>
    moveUnits(balance, "reserved", "inTransit", ownUnits(allocation))
  );
  forEachRiverBalance(ledger, reservation.allocations, (balance, allocation) => {
    moveUnits(balance, "reserved", "inTransit", allocation.unitCount);
    ledger.riverDeparturesThisCycle = (ledger.riverDeparturesThisCycle ?? 0) + allocation.unitCount;
  });
  for (const hullId of reservedHullIds(reservation.allocations)) {
    const asset = findWaterAsset(hullId);
    if (!asset) continue;
    asset.state = "inTransit";
    delete asset.berthBurgId;
    delete asset.idleDays;
  }
  reservation.state = "inTransit";
}

export function cancelReservation(reservationId: number): void {
  const reservation = getReservation(reservationId);
  if (reservation?.state !== "reserved") return;
  const ledger = findLedger(reservation.dispatcherMarketId);
  if (!ledger) return;

  forEachLandBalance(ledger, reservation.allocations, (balance, allocation) => {
    moveUnits(balance, "reserved", "available", ownUnits(allocation));
    releaseHired(balance, allocation);
  });
  forEachRiverBalance(ledger, reservation.allocations, (balance, allocation) =>
    moveUnits(balance, "reserved", "available", allocation.unitCount)
  );
  const hullIds = reservedHullIds(reservation.allocations);
  const assets = hullIds.map(findWaterAsset);
  for (const asset of assets) {
    if (!asset) continue;
    asset.state = "available";
    asset.reservationId = undefined;
  }
  // Cancel returns the hull to its home port (no destination berth).
  releaseShipbuildingHulls(hullIds, "arrived", assets.find(Boolean)?.homeBurgId ?? null);
  reservation.state = "cancelled";
}
