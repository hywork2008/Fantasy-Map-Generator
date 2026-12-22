/** The minimum post-tax value added required to fund one unit of food-processing craft work. */
export const FOOD_PROCESSING_MINIMUM_MARGIN_RATIO = 0.1;

const FOOD_PROCESSING_GOODS = new Set(["Cheese", "Wine", "Raisins", "Cider", "Perry", "Mead"]);

export function hasViableFoodProcessingMargin(
  goodName: string,
  saleValue: number,
  ingredientCost: number,
  salesTaxRate: number
): boolean {
  if (!FOOD_PROCESSING_GOODS.has(goodName)) return saleValue > ingredientCost;
  const postTaxRevenue = saleValue * Math.max(0, 1 - salesTaxRate);
  return postTaxRevenue - ingredientCost >= postTaxRevenue * FOOD_PROCESSING_MINIMUM_MARGIN_RATIO;
}

/**
 * Every good is priced from the recipe its makers can use: the cheapest whose every ingredient the market holds.
 * The Assize of Ale set the price of ale by the price of the grain it was brewed from; averaging all four grains
 * priced wheat ale before the harvest, when only wheat was left, below its malt (docs/analytics/beer-other-20261107.md
 * §2.4). Glass is priced from the alkali its makers can buy (docs/plan/barilla.md §3.3), Soap from the tallow, beef
 * or olives they hold (docs/plan/barilla-soap.md). Averaging every recipe priced Tools, Cauldrons and Arms over the
 * scarce Bronze of a route their smiths no longer take (docs/plan/charcoal-value-1300.md Decision 21A).
 * A market holding no full lot for any recipe prices the good from the mean of its recipes, or Glass and the soaps
 * from the cheapest recipe known, as glass made there would be (Castile Soap from barilla or, once known, soda ash,
 * docs/plan/castile-soap.md).
 */
const CHEAPEST_RECIPE_FALLBACK_GOODS = new Set(["Glass", "Soap", "Castile Soap"]);

import { cheapestContainerChoiceCosts } from "./returnableContainers";

/** The ingredient cost a manufactured good's price is built on, and the recipe it was read from (none for the mean). */
export interface RecipeCostChoice {
  readonly cost: number;
  readonly recipeIndex?: number;
}

/**
 * The ingredient cost a manufactured good's price is built on: the cheapest recipe whose every ingredient the market
 * holds a lot of; when none is, the mean over its recipes, or for Glass and the soaps the cheapest makeable recipe.
 * `makeable[k]` false marks a recipe with an ingredient not yet known to the world, dropped from its
 * entries: it is never chosen, as production skips it (Glass's Soda Ash before industrial alkali
 * would otherwise price glass as sand alone, Soap's Caustic Soda as tallow alone, Castile Soap's Soda Ash as oil alone).
 */
export function getRecipeCostChoice(
  goodName: string,
  recipes: readonly (readonly { goodId: number; amount: number }[])[],
  priceOf: (goodId: number) => number,
  stockOf: (goodId: number) => number,
  isContainer?: (goodId: number) => boolean,
  makeable?: readonly boolean[]
): RecipeCostChoice {
  if (!recipes.length) return { cost: 0 };
  const costs = recipes.map(recipe => recipe.reduce((total, entry) => total + entry.amount * priceOf(entry.goodId), 0));
  const usable = (index: number) => makeable?.[index] !== false && recipes[index].length > 0;
  const cheapest = (candidate: (index: number) => boolean): number | undefined => {
    let best: number | undefined;
    for (let index = 0; index < costs.length; index++)
      if (candidate(index) && (best === undefined || costs[index] < costs[best])) best = index;
    return best;
  };
  const stocked = cheapest(
    index => usable(index) && recipes[index].every(entry => stockOf(entry.goodId) >= entry.amount)
  );
  if (stocked !== undefined) return { cost: costs[stocked], recipeIndex: stocked };
  if (CHEAPEST_RECIPE_FALLBACK_GOODS.has(goodName)) {
    const known = cheapest(usable);
    if (known !== undefined) return { cost: costs[known], recipeIndex: known };
  }
  // A drink's casks, pots and bottles are one choice, priced at the cheapest container.
  const choices = isContainer ? cheapestContainerChoiceCosts(recipes, costs, isContainer) : costs;
  return { cost: choices.reduce((total, cost) => total + cost, 0) / choices.length };
}

/** getRecipeCostChoice's cost. */
export function getRecipeCostBasis(
  goodName: string,
  recipes: readonly (readonly { goodId: number; amount: number }[])[],
  priceOf: (goodId: number) => number,
  stockOf: (goodId: number) => number,
  isContainer?: (goodId: number) => boolean,
  makeable?: readonly boolean[]
): number {
  return getRecipeCostChoice(goodName, recipes, priceOf, stockOf, isContainer, makeable).cost;
}
