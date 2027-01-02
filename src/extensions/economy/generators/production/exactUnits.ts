import { hasPhysicalTextileRecipe } from "../textileRecipeContracts";
import { hasPhysicalWoodRecipe } from "../woodRecipeContracts";

/**
 * Goods of which a town makes or uses less at a time than the 0.01 of a lot that trade is rounded to:
 * - Ink, a 120 L barrel, and the books written in it: a book takes half a litre, 0.004 of a barrel, and a town boils a
 *   tenth of a litre a month. Rounded, all the ink made vanished, no European town could write a book, and the paper
 *   made for them lay unused (docs/analytics/paper-ink-20270101.md).
 * - Bronze and Pewter: their tin, copper and lead come by the tonne, a few kilograms to a casting. Rounded, the founders
 *   had all their tin and half their copper for nothing (docs/analytics/rounding-loss-20270101.md).
 */
const SMALL_DRAUGHT_GOODS: ReadonlySet<string> = new Set(["Ink", "Books", "Bronze", "Pewter"]);

/** Goods made, bought for and sold in exact amounts: material for material, with no rounding to 0.01 of a lot. */
export function isMadeInExactUnits(goodName: string): boolean {
  return hasPhysicalWoodRecipe(goodName) || hasPhysicalTextileRecipe(goodName) || SMALL_DRAUGHT_GOODS.has(goodName);
}
