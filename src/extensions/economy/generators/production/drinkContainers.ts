import { ensureContainerCirculation } from "../foodProcessingLedger";
import { type Good, Goods } from "../goods-generator";
import type { Market } from "../marketTypes";
import { getContainerSetPerLot, isDrinkContainer, isReturnableDrink, planContainerDraw } from "../returnableContainers";
import type { DrinkContainerUse } from "./productionTypes";

/** The container a returnable drink's recipe fills (returnableContainers.ts), or null. */
export function getDrinkContainerUse(
  good: Good,
  ingredients: readonly { goodId: number; amount: number }[]
): DrinkContainerUse | null {
  if (!isReturnableDrink(good.name)) return null;
  for (const ingredient of ingredients) {
    const name = Goods.get(ingredient.goodId)?.name ?? "";
    if (!isDrinkContainer(name) || !(ingredient.amount > 0)) continue;
    return {
      drink: good.name,
      container: name,
      goodId: ingredient.goodId,
      replacementPerLot: ingredient.amount,
      setPerLot: getContainerSetPerLot(good.name, name)
    };
  }
  return null;
}

/** Recipe ingredients with the new containers a filling buys beyond its replacement. */
export function withNewContainers<T extends { goodId: number; amount: number }>(
  ingredients: readonly T[],
  use: DrinkContainerUse,
  market: Market,
  recipeLots: number,
  filledPerLot: number
): T[] {
  if (!(recipeLots > 0)) return [...ingredients];
  const draw = planContainerDraw(
    ensureContainerCirculation(market),
    use.drink,
    use.container,
    recipeLots * filledPerLot,
    recipeLots * use.replacementPerLot
  );
  return ingredients.map(ingredient =>
    ingredient.goodId === use.goodId
      ? { ...ingredient, amount: ingredient.amount + draw.extra / recipeLots }
      : ingredient
  );
}
