/**
 * A town's staple food need and what it costs at its market.
 */

import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { getGrainRation } from "@/generators/grainRation";
import { getTownNeedLots } from "./foodConstants";
import type { Market } from "./marketTypes";
import { getStapleFoodGood } from "./stapleFood";

export const DAYS_PER_YEAR = 365.2425;

/** A town person's daily grain (towns and their lodgers). */
export function dailyNeedPerPerson(): number {
  return getTownNeedLots(getGrainRation()) / DAYS_PER_YEAR;
}

export function getBurgDailyNeed(burg: Burg, populationRate: number, urbanization: number): number {
  return (burg.population ?? 0) * populationRate * urbanization * dailyNeedPerPerson();
}

/** A town's food bill this month at its market's retail staple price (docs/plan/town-household-reserve.md). */
export function getBurgMonthlyFoodBill(burg: Burg, market: Market): number {
  const world = getWorldContext();
  const staple = getStapleFoodGood();
  const price = staple ? (market.goods[staple.i]?.price ?? 0) : 0;
  if (!(price > 0)) return 0;
  const need = getBurgDailyNeed(burg, world.populationRate ?? 1000, world.urbanization ?? 1) * (DAYS_PER_YEAR / 12);
  return need * price;
}
