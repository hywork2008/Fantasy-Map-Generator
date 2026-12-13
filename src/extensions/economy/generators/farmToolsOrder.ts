/**
 * The farms' monthly Tools order and the budget that pays for it (docs/plan/iron-distribution.md §5 J-1.5, J-1.7).
 * Apart from farmToolsDemand.ts, which agriculturalLandUse.ts reads, so the farm families' purse is read without an
 * import cycle; it is read through foodProcessingLedger.ts, where the household goods' purses are.
 */

import { getMarkets } from "@/extensions/economy/economyContext";
import { getCultivatedHectaresByMarket, getFarmToolSetsPerHectare } from "./farmToolsDemand";
import { getRuralGoodsBudgetLeft } from "./foodProcessingLedger";
import type { Good } from "./goodsGeneratorTypes";
import { getIronToolsDemandShareForMarket } from "./ironToolsDemand";
import type { Market } from "./marketTypes";

/**
 * The farms' Tools for one month: a twelfth of their land's yearly wear (docs/plan/iron-distribution.md §5 J-1.5
 * option P1), and what is left of the farm families' month's town budget for goods, which pays for them as it pays
 * for their nails (§5 J-1.7 option B1). The market treasury paid before; it ran dry within a year (§5 J-1.6).
 */
export function getFarmToolsMonthlyOrder(market: Market, hectares: number): { requested: number; budget: number } {
  if (!(hectares > 0)) return { requested: 0, budget: 0 };
  return {
    // Farms of a people without iron tools ask a share by its state's stage (ironToolsDemand.ts, §5 J-1 option D1).
    requested: (hectares * getFarmToolSetsPerHectare() * getIronToolsDemandShareForMarket(market.i)) / 12,
    budget: getRuralGoodsBudgetLeft(market)
  };
}

/**
 * Tools each market's farms will buy in a month (getFarmToolsMonthlyOrder), within what their budget
 * pays at the market's price. This is the demand trade carries Tools to
 * (docs/plan/farm-labour-calibration.md §19); without it Tools stayed in the market whose smiths made them.
 */
export function getFarmToolsDemandByMarket(toolsGood: Pick<Good, "i" | "value">): Map<number, number> {
  const hectaresByMarket = getCultivatedHectaresByMarket();
  const demandByMarket = new Map<number, number>();
  for (const market of getMarkets()) {
    const order = getFarmToolsMonthlyOrder(market, hectaresByMarket.get(market.i) ?? 0);
    if (!(order.requested > 0)) continue;
    const price = market.goods[toolsGood.i]?.price || toolsGood.value;
    const demand = Math.min(order.requested, price > 0 ? order.budget / price : 0);
    if (demand > 0) demandByMarket.set(market.i, demand);
  }
  return demandByMarket;
}
