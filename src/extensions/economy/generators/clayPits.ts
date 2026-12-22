/**
 * Clay the farms dig to order (docs/plan/bulk-building-materials-1300.md §9, Decision 11A). The scattered deposits and
 * wetland gathering give a fixed trickle whatever is asked, a tenth of what the towns' brickmakers need; the brick then
 * took the potters' clay too. Clay lay under most river banks and shores, so where a market's farms have such ground
 * they dig what its stock lacks, as far as their spare hands go.
 */
import {
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getMigratableAdults,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { WORKABLE_DAYS_PER_ADULT_PER_MONTH } from "./agriculturalLandUse";
import { Goods, isGoodEnabled } from "./goods-generator";

/**
 * Person-days to dig a 465 kg wain and cart it to the kiln: its 0.01 SP at the 0.018 SP day wage. Wye's 1-3.6 d a tonne
 * (1370) is 0.2-0.8 of a day.
 */
export const CLAY_DIGGING_DAYS_PER_WAIN = 0.5;

/** A market's clay dug to order this month. */
export interface ClayPitLedger {
  /** Wains dug. */
  lots: number;
  /** Person-days the digging took. */
  personDays: number;
  /** Wains the spare hands of its clay ground could have dug. */
  capacityLots: number;
}

/** Wains to dig: what the stock lacks of the months of demand the market keeps, within the spare hands. */
export function getClayToDig(demand: number, stockMonths: number, stock: number, capacityLots: number): number {
  return Math.max(0, Math.min(demand * stockMonths - Math.max(0, stock), capacityLots));
}

/**
 * The month's digging of every market. `collectionBurgOf` names the town a cell's goods are gathered at; `supply` takes
 * the clay into the market and pays the farms for it, as any rural good.
 */
export function supplyRuralClay(
  collectionBurgOf: (cellId: number, marketId: number) => number,
  supply: (marketId: number, burgId: number, goodId: number, units: number) => void
): void {
  for (const market of getMarkets()) delete market.clayPits;
  const clay = getGoods().find(good => good.name === "Clay" && isGoodEnabled(good));
  if (!clay) return;
  const world = getWorldContext();
  const cells = world.pack.cells;
  const spareAdults = getMigratableAdults();
  const marketColumn = getMarketCellColumn();
  if (!cells?.i || spareAdults.length !== cells.i.length) return;

  const daysPerPoint = Math.max(1, world.populationRate ?? 1) * WORKABLE_DAYS_PER_ADULT_PER_MONTH;
  const capacityByMarket = new Map<number, Map<number, number>>();
  for (const cellId of Goods.getDepositCells(clay)) {
    const marketId = marketColumn[cellId];
    const spare = spareAdults[cellId] ?? 0;
    if (!marketId || cells.h[cellId] < 20 || !(spare > 0)) continue;
    const byBurg = capacityByMarket.get(marketId) ?? new Map<number, number>();
    const burgId = collectionBurgOf(cellId, marketId);
    byBurg.set(burgId, (byBurg.get(burgId) ?? 0) + (spare * daysPerPoint) / CLAY_DIGGING_DAYS_PER_WAIN);
    capacityByMarket.set(marketId, byBurg);
  }

  const stockMonths = getMarketSettings().ruralGoodsStockMonths;
  for (const market of getMarkets()) {
    const byBurg = capacityByMarket.get(market.i);
    if (!byBurg) continue;
    const capacityLots = [...byBurg.values()].reduce((sum, lots) => sum + lots, 0);
    const demand = market.rawGoodDemand?.[clay.i] ?? 0;
    const lots = getClayToDig(demand, stockMonths, market.goods[clay.i]?.stock ?? 0, capacityLots);
    market.clayPits = {
      lots: rn(lots, 4),
      personDays: rn(lots * CLAY_DIGGING_DAYS_PER_WAIN, 4),
      capacityLots: rn(capacityLots, 4)
    };
    if (!(lots > 0)) continue;
    for (const [burgId, capacity] of byBurg) supply(market.i, burgId, clay.i, (lots * capacity) / capacityLots);
  }
}
