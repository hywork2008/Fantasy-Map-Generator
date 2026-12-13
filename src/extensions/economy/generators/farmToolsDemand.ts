import { getCultivatedArea, getMarketCellColumn, getMarkets } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import type { Good } from "./goodsGeneratorTypes";

/** Kilograms of a set of Tools (its recipe, docs/plan/goods-physical-units.md); mirrors craftDemandCalibration.ts. */
const FARM_TOOLS_KG_PER_SET = 500;

/**
 * Sets of Tools a cultivated hectare wears out a year, the replacement that counts as full (1.0)
 * coverage: setting `farmToolKgPerHectare` ÷ 500 kg a set (docs/plan/iron-distribution.md §5 J-1.4).
 * The old 0.02 sets was set when a set was about 5 kg; at 500 kg it asked 100 times the iron.
 */
export function getFarmToolSetsPerHectare(): number {
  return Math.max(0, getMarketSettings().farmToolKgPerHectare) / FARM_TOOLS_KG_PER_SET;
}
/** Share of a market's liquid treasury balance that may fund Tools purchases in one year. */
export const AGTECH_BUDGET_SHARE_OF_TREASURY = 0.15;
/** EWMA smoothing: the farm tool stock moves this share of the way to the year's coverage. */
export const AGTECH_ADOPTION_RATE = 0.15;
/** A farm tool stock that holds all the tools the land needs (docs/plan/iron-distribution.md §5 J-1.4). */
export const FULL_FARM_TOOL_STOCK = 1;

/**
 * The market's farm tool stock (Market.agTechStock, 0..1). A market with no value yet — a new map,
 * a map saved before the tool stock, a market made later — starts with its fields already tooled.
 */
export function getFarmToolStock(market: { agTechStock?: number }): number {
  return market.agTechStock ?? FULL_FARM_TOOL_STOCK;
}

/**
 * Before the tool stock, agTechStock counted the share of tools bought from 0 at the map's birth,
 * so it is no tool stock: a loaded world starts its markets full again (iron-distribution.md §5 J-1.4).
 */
export function migrateFarmToolStock(): boolean {
  let changed = false;
  for (const market of getMarkets()) {
    if (market.agTechStock === undefined) continue;
    delete market.agTechStock;
    changed = true;
  }
  return changed;
}

/** Public infrastructure, not per-farmer tool ownership (sets a hectare, from before a set was 500 kg). */
export const STATE_TARGET_TOOLS_PER_HECTARE = 0.008;
/** Share of a State's treasury (not a Market's) that may fund this investment in one year. */
export const STATE_BUDGET_SHARE_OF_TREASURY = 0.1;
/** Slower institutional adoption than the market-level EWMA. */
export const STATE_ADOPTION_RATE = 0.1;

/** Cultivated hectares of each market's cells. */
export function getCultivatedHectaresByMarket(): Map<number, number> {
  const cultivatedAreaByCell = getCultivatedArea();
  const marketCellColumn = getMarketCellColumn();
  const hectaresByMarket = new Map<number, number>();
  for (let cellId = 0; cellId < cultivatedAreaByCell.length; cellId++) {
    const marketId = marketCellColumn[cellId];
    const hectares = cultivatedAreaByCell[cellId] || 0;
    if (!marketId || hectares <= 0) continue;
    hectaresByMarket.set(marketId, (hectaresByMarket.get(marketId) ?? 0) + hectares);
  }
  return hectaresByMarket;
}

/**
 * The farms' Tools for one month: a twelfth of their land's yearly wear, and a twelfth of the yearly
 * treasury share the market may spend on it (docs/plan/iron-distribution.md §5 J-1.5 option P1).
 */
export function getFarmToolsMonthlyOrder(
  market: { marketTreasury?: { balance: number } },
  hectares: number
): { requested: number; budget: number } {
  if (!(hectares > 0)) return { requested: 0, budget: 0 };
  return {
    requested: (hectares * getFarmToolSetsPerHectare()) / 12,
    budget: (Math.max(0, market.marketTreasury?.balance ?? 0) * AGTECH_BUDGET_SHARE_OF_TREASURY) / 12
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
