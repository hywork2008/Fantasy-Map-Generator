import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { getStockRoom } from "../clothUse";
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
