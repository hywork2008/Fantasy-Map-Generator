/** One read of the holdings ledger for a whole pass. */

import { getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import type { NobleHolding } from "../types";

let ledgerSnapshot: { holdings: NobleHolding[]; byId: Map<number, NobleHolding> } | null = null;

/** The live ledger, or the snapshot taken for the pass in progress. */
export function readLedger(): NobleHolding[] {
  return ledgerSnapshot?.holdings ?? getHoldingsLedger();
}

export function findActiveHolding(holdingId: number): NobleHolding | undefined {
  const holding = ledgerSnapshot
    ? ledgerSnapshot.byId.get(holdingId)
    : getHoldingsLedger().find(h => h.id === holdingId);
  return holding && holding.retiredYear === undefined ? holding : undefined;
}

/**
 * Runs `pass` against one ledger read. `getHoldingsLedger()` re-derives every holder from the
 * roster, and an annual pass previews and executes several actions per holding; reading it once
 * keeps the pass linear in the number of holdings. Actions never add or retire holdings.
 */
export function withLedgerSnapshot<T>(pass: () => T): T {
  if (ledgerSnapshot) return pass();
  const holdings = getHoldingsLedger();
  ledgerSnapshot = { holdings, byId: new Map(holdings.map(h => [h.id, h])) };
  try {
    return pass();
  } finally {
    ledgerSnapshot = null;
  }
}
