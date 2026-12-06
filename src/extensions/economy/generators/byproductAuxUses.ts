/**
 * Historical auxiliary uses of tallow-based soap and leather in urban craft production
 * (docs/plan/economy/goods-balance-and-byproduct-audit.md §3.2, §5 Phase 2):
 *
 * 1. Fulling / wool scouring: soft soap (Soap) used to degrease and full woolen cloths.
 * 2. Smithing / ironworking bellows: thick cattle leather (Leather) worn by bloomery and forge bellows.
 *
 * Mirrors `curryingTallow.ts`: bought from the market as far as stock and remaining workshop budget
 * allow, and never blocks or halts the primary craft when unavailable.
 */

import { getGoods } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { isGoodEnabled } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";

/** Relative weight applied to `bellowsLeatherPerLot` by ironworking/smelting good name. */
export const BELLOWS_LEATHER_WEIGHTS: Readonly<Record<string, number>> = {
  Tools: 1,
  Arms: 1,
  Horseshoes: 1,
  "Iron Ingot": 0.4,
  Steel: 0.4
};

/** Woolen textile goods that optionally consume soft Soap for wool scouring and fulling. */
export const FULLING_WOOL_GOODS: ReadonlySet<string> = new Set([
  "Fine Wool Cloth",
  "Wool Cloth",
  "Undyed Wool Cloth",
  "Wool Blankets"
]);

export interface ByproductAuxNeed {
  good: Good;
  units: number;
}

/**
 * Returns optional auxiliary byproduct inputs (fulling Soap, bellows Leather) for `lots` of `goodName`.
 * Empty when the craft has no auxiliary byproduct need, the setting is 0, or the good is disabled.
 */
export function getByproductAuxNeeds(goodName: string, lots: number): ByproductAuxNeed[] {
  if (!(lots > 0)) return [];
  const { fullingSoapBarrelsPerLot, bellowsLeatherPerLot } = getMarketSettings();
  const needs: ByproductAuxNeed[] = [];
  const goods = getGoods();

  if (fullingSoapBarrelsPerLot > 0 && FULLING_WOOL_GOODS.has(goodName)) {
    const soap = goods.find(good => good.name === "Soap" && isGoodEnabled(good));
    const units = lots * fullingSoapBarrelsPerLot;
    if (soap && units > 1e-9) needs.push({ good: soap, units });
  }

  const bellowsWeight = BELLOWS_LEATHER_WEIGHTS[goodName];
  if (bellowsLeatherPerLot > 0 && bellowsWeight) {
    const leather = goods.find(good => good.name === "Leather" && isGoodEnabled(good));
    const units = lots * bellowsLeatherPerLot * bellowsWeight;
    if (leather && units > 1e-9) needs.push({ good: leather, units });
  }

  return needs;
}
