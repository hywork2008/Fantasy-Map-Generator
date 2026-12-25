/**
 * A market's hearth ash ledger. The goods-flow ledger records uses here, below the hearths that settle them.
 */

import { rn } from "@/extensions/hostUtils";
import type { Market } from "./marketTypes";

export interface HearthAshLedger {
  /** Ash drawn from the market (recipes and town demand) since the last heating settlement. */
  useThisMonth: number;
  /** Running monthly Ash use. */
  monthlyUse: number;
  /** Hearth ash bought from the town households at the last settlement. */
  collected: number;
  cumulativeCollected: number;
}

export function ledgerOf(market: Market): HearthAshLedger {
  market.hearthAshLedger ??= { useThisMonth: 0, monthlyUse: 0, collected: 0, cumulativeCollected: 0 };
  return market.hearthAshLedger;
}

/** Counts Ash the market's recipes and towns drew; called from the goods-flow ledger. */
export function recordAshUse(market: Market, units: number): void {
  if (!(units > 0)) return;
  const ledger = ledgerOf(market);
  ledger.useThisMonth = rn(ledger.useThisMonth + units, 4);
}
