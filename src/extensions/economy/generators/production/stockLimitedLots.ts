import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { getStockRoom, getYearlyWorksUse } from "../clothUse";
import { getTownPopulationByMarket } from "../ironwareHouseholds";
import type { BurgProductionState } from "./productionTypes";

/**
 * Lots of a good a town may still make for its own sake: the room in its market's stock (getStockRoom()) and the orders
 * on top of it. Infinity for goods without such a limit. Read when the work is planned and again when it is done.
 */
export function getStockLimitedLots(
  state: Pick<BurgProductionState, "market" | "inventory" | "orderedCalibratedLots" | "strategicDemandByGood">,
  good: { i: number; name: string }
): number {
  if (!getEconomyCalibrationState().applyCalibration) return Number.POSITIVE_INFINITY;
  const room = getStockRoom(state.market, good, state.inventory[good.i] || 0);
  if (!Number.isFinite(room)) return room;
  return (
    room + (state.orderedCalibratedLots.get(good.i) ?? state.strategicDemandByGood.get(good.i)?.outstandingUnits ?? 0)
  );
}

/**
 * Lots of Timber a town saws this month for the year's works: its share, by its people, of the market's room. Ranked by
 * profit alone the sawyers came after every other craft, and a market whose towns had no step left for them had no beams
 * however dear they were (docs/analytics/timber-sawyers-20270101.md). Zero before a month of use is known.
 */
export function getYearlyWorksLots(
  state: Pick<BurgProductionState, "burg" | "market" | "inventory" | "orderedCalibratedLots" | "strategicDemandByGood">,
  good: { i: number; name: string }
): number {
  if (!state.market || getYearlyWorksUse(state.market, good) === undefined) return 0;
  const people = getTownPopulationByMarket().get(state.market.i) ?? 0;
  if (!(people > 0)) return 0;
  return getStockLimitedLots(state, good) * Math.min(1, Math.max(0, state.burg.population ?? 0) / people);
}
