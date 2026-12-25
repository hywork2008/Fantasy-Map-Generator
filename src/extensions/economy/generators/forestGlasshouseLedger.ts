/**
 * A market's glasshouse ledger. The goods-flow ledger records draws here, below the glasshouses that settle them.
 */

import { rn } from "@/extensions/hostUtils";
import type { Market } from "./marketTypes";

export interface ForestGlasshouseLedger {
  /** Glass drawn from the market since the last settlement. */
  drawThisMonth: number;
  /** Running monthly Glass draw. */
  monthlyDraw: number;
  /** Most glass the market's forest people could make in a month. */
  capacityLots: number;
  /** Glass made at the last settlement, wains. */
  lots: number;
  /** Wood felled at the last settlement, Wood units. */
  woodFelled: number;
  cumulativeLots: number;
  cumulativeWoodFelled: number;
  /** Huts' worth of glassmaker families in the market (glassmakerHouses.ts); absent until seeded. */
  houses?: number;
  /** Simulation year the houses were last settled in. */
  housesYear?: number;
  /** Settlements since the start while the houses are being counted, and the highest running draw in them. */
  foundingMonths?: number;
  foundingDraw?: number;
  /** Settlements since the last yearly settlement. */
  yearMonths?: number;
  /** Glass made since the last yearly settlement, wains. */
  yearLots?: number;
  /** Glass wanted since the last yearly settlement but not made for want of families, wains. */
  yearShortLots?: number;
  /** The last yearly settlement's change in houses. */
  housesGrown?: number;
  housesLeft?: number;
  housesArrived?: number;
}

export function ledgerOf(market: Market): ForestGlasshouseLedger {
  market.forestGlasshouses ??= {
    drawThisMonth: 0,
    monthlyDraw: 0,
    capacityLots: 0,
    lots: 0,
    woodFelled: 0,
    cumulativeLots: 0,
    cumulativeWoodFelled: 0
  };
  return market.forestGlasshouses;
}

/** Counts Glass the market's towns and recipes drew; called from the goods-flow ledger. */
export function recordGlassDraw(market: Market, units: number): void {
  if (!(units > 0)) return;
  const ledger = ledgerOf(market);
  ledger.drawThisMonth = rn(ledger.drawThisMonth + units, 4);
}
