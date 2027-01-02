/**
 * What a town's households keep back for the needs of life before the rest of what they buy
 * (docs/plan/living-shortfall-penalties.md §5, case E). The month's food is paid first and its fuel last, so a town
 * that spends in between can find its purse empty when the cold is settled.
 */
import type { Burg } from "@/extensions/hostTypes";
import { getBurgMonthlyFoodBill } from "./burgFoodNeed";
import { getBurgAverageMonthlyFuelCost, getBurgMonthlyFuelCost } from "./heating";
import type { Market } from "./marketTypes";

/** The coming fuel bill, this month's or an average month's if dearer, and the next month's food. */
export function getTownFoodAndFuelKept(burg: Burg, market: Market): number {
  const fuel = Math.max(getBurgMonthlyFuelCost(burg, market), getBurgAverageMonthlyFuelCost(burg, market));
  return getBurgMonthlyFoodBill(burg, market) + fuel;
}
