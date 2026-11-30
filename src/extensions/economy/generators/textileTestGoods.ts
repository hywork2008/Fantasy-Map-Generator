/**
 * Test-only shipped goods with the wool cloth of wool alone and the blankets of that cloth: the textile
 * catalogue before docs/plan/dyes-lead-pewter-1300.md §2.2, for the tests of the wool routes themselves.
 * The dyed and undyed routes have their own tests.
 */
import { type Good, Goods } from "./goods-generator";
import { TEXTILE_RECIPES, WOOL_CLOTH_LOTS_PER_BLANKET_LOT, WOOL_LOTS_PER_CLOTH } from "./textileRecipeContracts";

export function plainWoolTextileGoods(names: readonly string[]): Good[] {
  const wool = Goods.getDefaultGood("Wool")!;
  const woolCloth = Goods.getDefaultGood("Wool Cloth")!;
  return names.map(name => {
    const good = Goods.getDefaultGood(name)!;
    if (name === "Wool Cloth") good.recipes = [{ [wool.i]: WOOL_LOTS_PER_CLOTH }];
    if (name === "Wool Blankets") good.recipes = [{ [woolCloth.i]: WOOL_CLOTH_LOTS_PER_BLANKET_LOT }];
    return good;
  });
}

/** The textile recipes by name, as the goods of plainWoolTextileGoods have them. */
export const PLAIN_WOOL_TEXTILE_RECIPES: Readonly<Record<string, Record<string, number>[]>> = {
  ...TEXTILE_RECIPES,
  "Wool Cloth": [{ Wool: WOOL_LOTS_PER_CLOTH }],
  "Wool Blankets": [{ "Wool Cloth": WOOL_CLOTH_LOTS_PER_BLANKET_LOT }]
};
