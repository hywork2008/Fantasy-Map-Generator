/** The flax of the farm families' gardens: what they grow, and what they sell to the towns' weavers. */

import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import { type Good, isGoodEnabled } from "./goods-generator";
import { collectTownFloorDemand } from "./markets/materialDemand";
import type { Market } from "./marketTypes";

/**
 * Flax a month the market's farm families grow in their own gardens, in market bundles. The peasants
 * grew flax and hemp in their crofts for their own linen (docs/plan/garden-flax-hemp.md §2); the
 * map's flax cells are the trade crop. The families hold up to a year's crop (`gardenFlaxStock`).
 */
export function getMonthlyGardenFlaxLots(market: Market): number {
  const { gardenFibreSquareMetresPerPerson: area, gardenFibreKgPerSquareMetre: yieldKg } = getMarketSettings();
  const bundleKg = GOOD_MEASURES.Flax?.kg ?? 0;
  if (!(area > 0) || !(yieldKg > 0) || !(bundleKg > 0)) return 0;
  const world = getWorldContext();
  const cells = world.pack.cells;
  if (!cells?.i?.length) return 0;
  const markets = getMarketCellColumn();
  const rate = Math.max(1, world.populationRate || 1);
  let people = 0;
  for (const cell of cells.i) {
    if (cells.h[cell] < 20 || markets[cell] !== market.i) continue;
    people += Math.max(0, cells.pop[cell] ?? 0) * rate;
  }
  return (people * area * yieldKg) / 12 / bundleKg;
}

/**
 * Flax the families can sell this month: the month's crop over their own linen's need, and what they hold over a year
 * of that need. Their own clothes come first, as with their wool (keepHomeWool). Nothing before a month's need is known.
 */
export function getGardenFlaxToSell(market: Market): number {
  const need = market.ruralTextileProduction?.gardenFlaxNeedLots;
  if (need === undefined) return 0;
  const held = Math.max(0, market.gardenFlaxStock ?? 0);
  const surplus = Math.max(0, getMonthlyGardenFlaxLots(market) - need) + Math.max(0, held - need * 12);
  return Math.min(held, surplus);
}

/**
 * The families sell the towns' weavers the garden flax they do not need (docs/analytics/town-linen-20261230.md §3). The market buys
 * up to `ruralGoodsStockMonths` of what the towns' linen target takes. The recorded use cannot set that: a market with
 * no flax uses none, and the towns went on asking for the little they had. What it does not buy stays with the families.
 */
export function sellGardenFlax(sell: (market: Market, good: Good, units: number) => void): void {
  const flax = getGoods().find(good => good.name === goodInRole("Flax"));
  const linen = getGoods().find(good => good.name === goodInRole("Linen"));
  const flaxPerLinen = (flax && linen?.recipes?.find(recipe => recipe[flax.i])?.[flax.i]) || 0;
  if (!flax || !linen || !isGoodEnabled(flax) || !(flaxPerLinen > 0)) return;
  const townLinen = collectTownFloorDemand(getGoods(), linen.name)?.lots;
  if (!townLinen) return;
  const months = getMarketSettings().ruralGoodsStockMonths;
  for (const market of getMarkets()) {
    if (!market) continue;
    const wanted = (townLinen.get(market.i) ?? 0) * flaxPerLinen * months;
    const room = Math.max(0, wanted - Math.max(0, market.goods[flax.i]?.stock ?? 0));
    const units = rn(Math.min(room, getGardenFlaxToSell(market)), 2);
    if (!(units > 0)) continue;
    market.gardenFlaxStock = Math.max(0, (market.gardenFlaxStock ?? 0) - units);
    sell(market, flax, units);
  }
}
