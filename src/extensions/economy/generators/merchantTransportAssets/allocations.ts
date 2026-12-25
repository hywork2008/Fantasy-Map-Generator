/** The vehicles, barges and hulls one reservation holds. */

import type {
  MerchantLandAssetBalance,
  MerchantRiverAssetBalance,
  MerchantTransportLedger,
  TransportAllocation
} from "../marketTypes";
import { assertBalance } from "./balances";

export function hasLandAllocation(allocations: readonly TransportAllocation[]): boolean {
  return allocations.some(allocation => allocation.mode === "land" && allocation.unitCount > 0);
}

export function hasWaterAllocation(allocations: readonly TransportAllocation[]): boolean {
  return allocations.some(allocation => allocation.mode === "water" && allocation.usedSlots > 0);
}

export function hasRiverAllocation(allocations: readonly TransportAllocation[]): boolean {
  return allocations.some(allocation => allocation.mode === "river" && allocation.unitCount > 0);
}

type Balance = MerchantLandAssetBalance | MerchantRiverAssetBalance;

/** Visits the ledger's balance of every land allocation, then checks it. */
export function forEachLandBalance(
  ledger: MerchantTransportLedger,
  allocations: readonly TransportAllocation[],
  visit: (balance: MerchantLandAssetBalance, allocation: TransportAllocation) => void
): void {
  for (const allocation of allocations) {
    if (allocation.mode !== "land") continue;
    const balance = ledger.landAssets.find(asset => asset.assetId === allocation.transportId);
    if (!balance) continue;
    visit(balance, allocation);
    assertBalance(balance);
  }
}

/** Visits the ledger's balance of every river allocation, then checks it. */
export function forEachRiverBalance(
  ledger: MerchantTransportLedger,
  allocations: readonly TransportAllocation[],
  visit: (balance: MerchantRiverAssetBalance, allocation: TransportAllocation) => void
): void {
  for (const allocation of allocations) {
    if (allocation.mode !== "river") continue;
    const balance = ledger.riverAssets.find(asset => asset.assetId === allocation.transportId);
    if (!balance) continue;
    visit(balance, allocation);
    assertBalance(balance);
  }
}

export function reservedHullIds(allocations: readonly TransportAllocation[]): number[] {
  return allocations.flatMap(allocation => allocation.shipHullIds ?? []);
}

export function moveUnits(
  balance: Balance,
  from: "available" | "reserved",
  to: "available" | "reserved" | "inTransit",
  units: number
): void {
  balance[from] -= units;
  balance[to] += units;
}
