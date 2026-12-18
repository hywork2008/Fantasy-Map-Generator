/**
 * The sheep flocks follow the wool the market's people use (docs/plan/wool-closed-market.md §2.1): each market keeps
 * a herd factor (`woolHerdFactor`) on its sheep target, moved once a year by its last twelve months of wool price over
 * value. Dear wool (short) raises it, cheap wool (left over) lowers it, by at most `woolHerdAdjustPerYear` a year: the
 * flocks of the time changed by the lambs kept and the sheep killed, not at once. The herds then move towards the new
 * target by the usual births and slaughter. `woolHerdBalance` `fixed` keeps every factor at 1.
 */

import {
  ANNUAL_GATE,
  getGoods,
  getMarkets,
  isEconomyContextReady,
  settleAnnualOnce
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getMarketPriceLevel } from "./currencySufficiency";
import type { Market } from "./marketTypes";
import { getWoolExportPortIds } from "./woolExport";

/** Months of wool prices a market keeps for the factor. */
const WOOL_HERD_PRICE_MONTHS = 12;
/** Fewest months of prices to move the factor on: a new world's first year has none. */
const WOOL_HERD_MIN_PRICE_MONTHS = 6;
/** Wool dearer than this over its value is short: the factor rises. */
export const WOOL_HERD_RAISE_ABOVE = 1.1;
/** Wool cheaper than this over its value is left over: the factor falls. */
export const WOOL_HERD_LOWER_BELOW = 0.9;
/** The sheep kept for meat, milk and dung whatever the wool fetches (provisional). */
export const WOOL_HERD_FACTOR_MIN = 0.5;
/** A bound on the factor where the grazing cannot carry the flocks the price asks for (provisional). */
export const WOOL_HERD_FACTOR_MAX = 3;

/** True for a market with no port shipping wool off the map; every market is closed with the wool export off. */
export function isClosedWoolMarket(market: Pick<Market, "i">, portIds = getWoolExportPortIds()): boolean {
  return !portIds.has(market.i);
}

/**
 * The lowest herd factor of this market: a closed market's own floor (`closedWoolHerdFactorMin`), counting no foreign
 * demand; else WOOL_HERD_FACTOR_MIN (docs/plan/labor-per-good.md §10.20).
 */
export function getWoolHerdFactorFloor(market: Pick<Market, "i">, portIds?: Set<number>): number {
  return isClosedWoolMarket(market, portIds) ? getMarketSettings().closedWoolHerdFactorMin : WOOL_HERD_FACTOR_MIN;
}

/** The market's sheep target factor; 1 when the flocks are fixed or the market has none yet. */
export function getWoolHerdFactor(market: Pick<Market, "woolHerdFactor"> | undefined): number {
  if (!market || getMarketSettings().woolHerdBalance === "fixed") return 1;
  const factor = market.woolHerdFactor;
  return Number.isFinite(factor) && factor! > 0 ? factor! : 1;
}

/** The sheep target factor of the market with this id (getWoolHerdFactor); 1 without one. */
export function getWoolHerdFactorForMarketId(marketId: number | undefined): number {
  if (!marketId || !isEconomyContextReady() || getMarketSettings().woolHerdBalance === "fixed") return 1;
  return getWoolHerdFactor(getMarkets().find(market => market?.i === marketId));
}

/** Adds this month's wool price over value to every market's last twelve months (after the month's pricing). */
export function recordWoolHerdPrices(): void {
  if (!isEconomyContextReady() || getMarketSettings().woolHerdBalance === "fixed") return;
  const wool = getGoods().find(good => good.name === "Wool");
  if (!wool || !(wool.value > 0)) return;
  for (const market of getMarkets()) {
    const price = market?.goods[wool.i]?.price;
    if (!market || !(price != null && price > 0)) continue;
    const value = wool.value * getMarketPriceLevel(market);
    if (!(value > 0)) continue;
    const prices = market.woolHerdPriceRatios ?? [];
    prices.push(price / value);
    if (prices.length > WOOL_HERD_PRICE_MONTHS) prices.splice(0, prices.length - WOOL_HERD_PRICE_MONTHS);
    market.woolHerdPriceRatios = prices;
  }
}

/** The factor a year on from `factor`, by the year's average wool price over value. */
export function nextWoolHerdFactor(
  factor: number,
  averagePriceRatio: number,
  step: number,
  floor = WOOL_HERD_FACTOR_MIN
): number {
  let next = factor;
  if (averagePriceRatio > WOOL_HERD_RAISE_ABOVE) next += step;
  else if (averagePriceRatio < WOOL_HERD_LOWER_BELOW) next -= step;
  return Math.min(WOOL_HERD_FACTOR_MAX, Math.max(Math.min(floor, factor), next));
}

/**
 * Moves every market's factor once a year, before the herds are counted against their targets
 * (updateAnnualFaunaCohorts). Returns whether it ran this year.
 */
export function settleAnnualWoolHerdFactors(): boolean {
  if (!isEconomyContextReady()) return false;
  if (!settleAnnualOnce(ANNUAL_GATE.woolHerdBalance)) return false;
  const settings = getMarketSettings();
  if (settings.woolHerdBalance === "fixed") return true;
  const step = Math.max(0, settings.woolHerdAdjustPerYear);
  const portIds = getWoolExportPortIds();
  for (const market of getMarkets()) {
    const prices = market?.woolHerdPriceRatios;
    if (!market || !prices || prices.length < WOOL_HERD_MIN_PRICE_MONTHS) continue;
    const average = prices.reduce((sum, ratio) => sum + ratio, 0) / prices.length;
    market.woolHerdFactor = nextWoolHerdFactor(
      getWoolHerdFactor(market),
      average,
      step,
      getWoolHerdFactorFloor(market, portIds)
    );
  }
  return true;
}
