/** Counts of one kind of vehicle or barge in a ledger, and the rules that keep them whole. */

import { rn } from "@/extensions/hostUtils";
import type { MerchantLandAssetBalance, MerchantRiverAssetBalance, TransportAllocation } from "../marketTypes";

export const MAINTENANCE_RECOVERY_DAYS = 30;

export function makeLandBalance(assetId: MerchantLandAssetBalance["assetId"], count: number): MerchantLandAssetBalance {
  return {
    assetId,
    available: Math.max(0, count),
    reserved: 0,
    inTransit: 0,
    maintenance: 0,
    recoveryDays: 0
  };
}

export function makeRiverBalance(available: number): MerchantRiverAssetBalance {
  return { assetId: "river-barge", available, reserved: 0, inTransit: 0, maintenance: 0, recoveryDays: 0 };
}

export function landAssetTotal(balance: MerchantLandAssetBalance): number {
  return balance.available + balance.reserved + balance.inTransit + balance.maintenance;
}

export function assertBalance(balance: MerchantLandAssetBalance | MerchantRiverAssetBalance): void {
  if ([balance.available, balance.reserved, balance.inTransit, balance.maintenance].some(value => value < 0)) {
    throw new Error(`[economy] Invalid merchant transport balance for ${balance.assetId}`);
  }
}

export function ownUnits(allocation: TransportAllocation): number {
  return Math.max(0, allocation.unitCount - (allocation.hiredUnits ?? 0));
}

export function releaseHired(balance: MerchantLandAssetBalance, allocation: TransportAllocation): void {
  const hired = allocation.hiredUnits ?? 0;
  if (!(hired > 0)) return;
  const left = Math.max(0, (balance.hired ?? 0) - hired);
  balance.hired = left > 0 ? left : undefined;
}

/** Removes `count` vehicles' share of the horses the market paid for, and returns it. */
export function takeDraftAnimalHeads(balance: MerchantLandAssetBalance, count: number): number {
  const heads = balance.draftAnimalHeads ?? 0;
  const total = landAssetTotal(balance);
  if (!(heads > 0) || !(total > 0)) return 0;
  const taken = rn((heads * Math.min(count, total)) / total, 4);
  balance.draftAnimalHeads = heads - taken > 0.0001 ? rn(heads - taken, 4) : undefined;
  return taken;
}

/** Counts down the repair days and frees what was in repair when they are over. */
export function recoverBalance(balance: MerchantLandAssetBalance | MerchantRiverAssetBalance, deltaDays: number): void {
  if (balance.maintenance <= 0 || balance.recoveryDays <= 0) return;
  balance.recoveryDays = Math.max(0, balance.recoveryDays - deltaDays);
  if (balance.recoveryDays > 0) return;
  balance.available += balance.maintenance;
  balance.maintenance = 0;
  assertBalance(balance);
}
