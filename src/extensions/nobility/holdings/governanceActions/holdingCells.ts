/** The cells of a holding and who shares them. */

import type { NobleHolding } from "../types";
import type { CoHolderShare } from "./actionTypes";
import { readLedger } from "./ledgerSnapshot";

/** Every cell a holding owns exclusively or holds a fractional share in. */
export function getHoldingCellIds(holding: NobleHolding): number[] {
  const seen = new Set<number>();
  const result: number[] = [];
  for (const cellId of holding.cellIds) {
    if (!seen.has(cellId)) {
      seen.add(cellId);
      result.push(cellId);
    }
  }
  for (const share of holding.shares ?? []) {
    if (share.basisPoints > 0 && !seen.has(share.cellId)) {
      seen.add(share.cellId);
      result.push(share.cellId);
    }
  }
  return result;
}

export function getHoldingShareOnCell(holding: NobleHolding, cellId: number): number {
  if (holding.cellIds.includes(cellId)) return 10_000;
  return holding.shares?.find(s => s.cellId === cellId)?.basisPoints ?? 0;
}

/** Other active non-crown holdings that share ownership of `cellId`. */
export function getCellCoHolders(holdingId: number, cellId: number): CoHolderShare[] {
  const ledger = readLedger();
  const coHolders: CoHolderShare[] = [];
  for (const other of ledger) {
    if (other.id === holdingId || other.retiredYear !== undefined || other.holderKind === "crown") continue;
    const bp = getHoldingShareOnCell(other, cellId);
    if (bp > 0) coHolders.push({ holding: other, basisPoints: bp });
  }
  return coHolders.sort((a, b) => b.basisPoints - a.basisPoints || a.holding.id - b.holding.id);
}
