/**
 * The staple food Good and an empty food ledger, for the modules below food production.
 */

import { getGoods } from "@/extensions/economy/economyContext";
import type { Good } from "./goods-generator";
import type { FoodLedger } from "./marketTypes";

export function getStapleFoodGood(): Good | undefined {
  return (
    getGoods().find(good => good.name === "Grain" && good.tags?.includes("stapleFood")) ??
    getGoods().find(good => good.tags?.includes("stapleFood"))
  );
}

/** Empty accounting only: no bootstrap food, household provisions or cash. */
export function emptyFoodLedger(): FoodLedger {
  return {
    foodProduced: 0,
    ruralNeed: 0,
    urbanNeed: 0,
    exportable: 0,
    importNeed: 0,
    targetStock: 0,
    satisfiedImport: 0,
    importCapacityBonus: 0,
    foodStockAge0: 0,
    foodStockAge1: 0,
    foodStockAge2: 0,
    foodStockAge3: 0,
    foodStockAge0UnitCost: 0,
    foodStockAge1UnitCost: 0,
    foodStockAge2UnitCost: 0,
    foodStockAge3UnitCost: 0,
    storageOverflow: 0,
    ruralFoodStressQuarters: 0,
    urbanFoodStressQuarters: 0,
    ruralSevereDeficitQuarters: 0,
    urbanSevereDeficitQuarters: 0
  };
}
