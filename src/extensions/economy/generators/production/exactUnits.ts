import { hasPhysicalTextileRecipe } from "../textileRecipeContracts";
import { hasPhysicalWoodRecipe } from "../woodRecipeContracts";

/**
 * Ink, a 120 L barrel, and the books written in it: a book takes half a litre, 0.004 of a barrel, and a town boils a
 * tenth of a litre a month, under the 0.01 of a lot that trade is rounded to. Rounded, all the ink made vanished, no
 * European town could write a book, and the paper made for them lay unused (docs/analytics/paper-ink-20270101.md).
 */
const SMALL_DRAUGHT_GOODS: ReadonlySet<string> = new Set(["Ink", "Books"]);

/** Goods made, bought for and sold in exact amounts: material for material, with no rounding to 0.01 of a lot. */
export function isMadeInExactUnits(goodName: string): boolean {
  return hasPhysicalWoodRecipe(goodName) || hasPhysicalTextileRecipe(goodName) || SMALL_DRAUGHT_GOODS.has(goodName);
}
