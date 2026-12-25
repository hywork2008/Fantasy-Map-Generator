import { isWinterSlaughterExperimentEnabled } from "@/extensions/economy/context/winterSlaughter";
import { getGoods } from "@/extensions/economy/economyContext";
import { isBrewedDrink } from "../brewedDrinks";
import { expandRecipeByproducts, type Good, Goods, isFreshFoodGood, isGoodEnabled } from "../goods-generator";
import { isDrinkContainer, isReturnableDrink } from "../returnableContainers";
import { buildDemandCoverageByGood, buildDemandGoodsByCategory, buildDemandTargetScale } from "./demandCoverage";
import type { ProductionIndex, Recipe } from "./productionTypes";

/** A step of PRODUCTION_CYCLE_STEPS. */
export function buildProductionIndex(goods: Good[]): ProductionIndex {
  const demandCoverageByGood = buildDemandCoverageByGood(goods);
  const demandGoodsByCategory = buildDemandGoodsByCategory(goods, demandCoverageByGood);
  const demandTargetScale = buildDemandTargetScale(goods, demandCoverageByGood);
  const recipes = buildRecipesArray(goods);
  const recipesByOutput = buildRecipesByOutput(recipes);
  // Flour's only recipe consumes ledger Grain. settleMilling owns that conversion.
  // Leaving Flour in this list spends a small town's only craft step on a buy that cannot land.
  const stapleIds = new Set(
    getGoods()
      .filter(good => good.tags.includes("stapleFood"))
      .map(good => good.i)
  );
  const productiveGoods = goods.filter(good => {
    const alternatives = recipesByOutput[good.i];
    if (!alternatives?.length) return false;
    return alternatives.some(recipe => recipe.ingredients.every(ingredient => !stapleIds.has(ingredient.goodId)));
  });
  const minWorkersByGood = buildMinWorkersByGood(goods, recipesByOutput);
  const preservationGoods = productiveGoods.filter(
    good =>
      good.tags.includes("food") &&
      recipesByOutput[good.i]!.some(recipe =>
        recipe.ingredients.some(ingredient => {
          const ingredientGood = Goods.get(ingredient.goodId);
          return ingredientGood ? isFreshFoodGood(ingredientGood) : false;
        })
      )
  );
  // 2026-08-08 (docs/temp/0807-alcoholic.md): a preservation good's first-claim priority below is
  // worthless if a craft-produced ingredient it depends on (Wine's Barrels) never accumulates stock,
  // because that ingredient itself still has to out-rank every other Good in Phase 2's normal
  // profit-ranked loop, cycle after cycle, just to get produced at all. Extend first claim to those
  // direct craft ingredients too — one level of the recipe graph only (not recursive), since the
  // observed bottleneck (Barrels) sits one step down and further raw inputs (Wood, Salt) are abundant
  // enough not to need it.
  //
  // 2026-08-08 correction (same doc): only extend it to an ingredient that appears in *every* recipe
  // alternative of at least one preservation good — a true single-point-of-failure dependency, not
  // merely "used somewhere". Wine's { Grapes, Barrels } is its only recipe, so Barrels qualifies. But
  // Cheese's four coagulant recipes ({ Milk, Salt }/{ Milk, Vinegar }/{ Milk, Rennet }/{ Milk, Ash })
  // were deliberately designed so no single one bottlenecks Cheese-making (see that recipe's own
  // doc-comment) — an earlier, broader version of this filter (any direct ingredient of any recipe)
  // wrongly gave Rennet the same first-claim priority as Cheese itself despite Rennet having zero
  // independent demandCoverage. With nothing capping its output to what Cheese's { Rennet: 0.1 } leg
  // actually consumes, Rennet's healthy margin let it win Phase 1's per-step ranking against Cheese
  // (and everything else in the priority set) essentially unbounded, flooding the market with surplus
  // Rennet while starving Cheese of its own priority turns (confirmed via Balance History: Rennet
  // stock/cumulative-sales ~16400 vs. Cheese's ~550).
  //
  // A drink's casks, pots and bottles are one slot (returnableContainers.ts): Wine goes out in one of
  // them in every recipe. The slot's first claim is the casks', the container Wine ships in and the
  // only one with a floor that bounds it (craftDemandCalibration.ts floorFromHouseholdDrinks).
  const fillsSlot = (recipe: Recipe, good: Good): boolean =>
    recipe.ingredients.some(ingredient => ingredient.goodId === good.i) ||
    (good.name === "Barrels" &&
      isReturnableDrink(recipe.good.name) &&
      recipe.ingredients.some(ingredient => isDrinkContainer(Goods.get(ingredient.goodId)?.name ?? "")));
  const preservationIngredientGoods = productiveGoods.filter(
    good =>
      !preservationGoods.includes(good) &&
      preservationGoods.some(preservationGood => {
        const recipeAlternatives = recipesByOutput[preservationGood.i]!;
        return recipeAlternatives.every(recipe => fillsSlot(recipe, good));
      })
  );
  // Beer has a bounded household-demand headroom, so daily-beverage priority cannot produce an
  // export stockpile. It needs this early pass because staple Grain otherwise already satisfies
  // generic food demand before a brewer can be selected.
  const dailyBeverageGoods = productiveGoods.filter(good => isBrewedDrink(good.name));
  const priorityGoods = [...preservationGoods, ...preservationIngredientGoods, ...dailyBeverageGoods];

  return {
    goods,
    demandCoverageByGood,
    demandGoodsByCategory,
    demandTargetScale,
    recipesByOutput,
    productiveGoods,
    priorityGoods,
    minWorkersByGood
  };
}

export function buildRecipesByOutput(recipes: Recipe[]): Recipe[][] {
  const recipesByOutput: Recipe[][] = [];
  for (const recipe of recipes) {
    const outputId = recipe.good.i;
    const list = recipesByOutput[outputId];
    if (list) list.push(recipe);
    else recipesByOutput[outputId] = [recipe];
  }
  return recipesByOutput;
}

export function buildMinWorkersByGood(goods: Good[], recipesByOutput: Recipe[][]): number[] {
  const minWorkersByGood: number[] = [];
  for (const good of goods) minWorkersByGood[good.i] = 1;

  for (let iteration = 0; iteration < goods.length; iteration++) {
    let changed = false;

    for (const good of goods) {
      const recipeList = recipesByOutput[good.i];
      if (!recipeList?.length) continue;

      let bestForGood = minWorkersByGood[good.i] ?? Infinity;
      for (const recipe of recipeList) {
        let workers = 1;
        for (const ingredient of recipe.ingredients) {
          const ingredientWorkers = minWorkersByGood[ingredient.goodId] ?? 1;
          workers += ingredientWorkers * ingredient.amount;
        }
        if (workers < bestForGood) bestForGood = workers;
      }

      if (bestForGood + 0.001 < (minWorkersByGood[good.i] ?? Infinity)) {
        minWorkersByGood[good.i] = bestForGood;
        changed = true;
      }
    }

    if (!changed) break;
  }

  return minWorkersByGood;
}

export function buildRecipesArray(goods: Good[]): Recipe[] {
  const recipes: Recipe[] = [];
  for (const good of goods) {
    if (!good.recipes?.length) continue;
    for (const [recipeIndex, recipe] of good.recipes.entries()) {
      const entries = Object.entries(recipe).map(([goodId, amount]) => ({
        goodId: +goodId,
        amount
      }));
      // Experimental carcasses have one joint material balance, never a second live-input recipe.
      if (
        isWinterSlaughterExperimentEnabled() &&
        entries.some(entry => {
          const ingredient = Goods.get(entry.goodId);
          return ingredient?.tags.includes("liveAnimal") && ingredient.tags.includes("food");
        })
      )
        continue;
      if (
        !entries.length ||
        entries.some(entry => {
          const ingredient = Goods.get(entry.goodId);
          return !ingredient || !isGoodEnabled(ingredient);
        })
      ) {
        continue;
      }
      // Unscaled (multiplier 1): executeManufacture multiplies by actualYield at execution time,
      // same as it does for `entries` above.
      const byproducts = expandRecipeByproducts(good.byproducts, recipeIndex)
        .filter(entry => {
          const byproduct = Goods.get(entry.goodId);
          return Boolean(byproduct && isGoodEnabled(byproduct));
        })
        .map(entry => ({ goodId: entry.goodId, amount: entry.units }));
      recipes.push({
        good,
        ingredients: entries,
        byproducts,
        requiredTechnology: good.recipeTechnologies?.[recipeIndex]
      });
    }
  }
  return recipes;
}
