/**
 * A market's tar kiln ledger. The goods-flow ledger records draws here, below the kilns that settle them.
 */

import { rn } from "@/extensions/hostUtils";
import type { Market } from "./marketTypes";

export interface ForestTarKilnLedger {
  /** Tar drawn from the market since the last settlement. */
  drawThisMonth: number;
  /** Running monthly Tar draw. */
  monthlyDraw: number;
  /** Most tar the market's pine-forest farms could burn in a month. */
  capacityLots: number;
  /** Tar burned at the last settlement, barrels. */
  lots: number;
  /** Wood felled at the last settlement, Wood units. */
  woodFelled: number;
  cumulativeLots: number;
  cumulativeWoodFelled: number;
}

export function ledgerOf(market: Market): ForestTarKilnLedger {
  market.forestTarKilns ??= {
    drawThisMonth: 0,
    monthlyDraw: 0,
    capacityLots: 0,
    lots: 0,
    woodFelled: 0,
    cumulativeLots: 0,
    cumulativeWoodFelled: 0
  };
  return market.forestTarKilns;
}

/** Counts Tar drawn from the market for ropes, ships, river craft and trade; called from the goods-flow ledger. */
export function recordTarDraw(market: Market, units: number): void {
  if (!(units > 0)) return;
  const ledger = ledgerOf(market);
  ledger.drawThisMonth = rn(ledger.drawThisMonth + units, 4);
}
