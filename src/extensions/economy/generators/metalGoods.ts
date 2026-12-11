import { getGoods, isEconomyContextReady } from "@/extensions/economy/economyContext";
import { isMineOrFurnaceGood } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";

/** The smith's fuels: burnt in the forge, not part of the ware. */
const FORGE_FUELS: ReadonlySet<string> = new Set(["Charcoal", "Coal", "Coke"]);

let cache: { goods: readonly Good[]; size: number; metal: ReadonlySet<number> } | undefined;

/** Ids of the metal goods in `goods`: see isMetalGood. */
function collectMetalGoodIds(goods: readonly Good[]): ReadonlySet<number> {
  const byId = new Map(goods.map(good => [good.i, good]));
  const metal = new Set(
    goods.filter(good => isMineOrFurnaceGood(good) || good.tags.includes("metal")).map(good => good.i)
  );
  // A ware made of metal goods is one too (bronze of copper and tin, a cauldron of bronze): repeat until none is added.
  let added = true;
  while (added) {
    added = false;
    for (const good of goods) {
      if (metal.has(good.i) || !good.recipes?.length) continue;
      const allMetal = good.recipes.every(recipe => {
        const inputs = Object.keys(recipe)
          .map(id => byId.get(Number(id)))
          .filter((input): input is Good => !!input && !FORGE_FUELS.has(input.name));
        return inputs.length > 0 && inputs.every(input => metal.has(input.i));
      });
      if (allMetal) {
        metal.add(good.i);
        added = true;
      }
    }
  }
  return metal;
}

/**
 * Ore, ingots and metal, and the wares every recipe makes of metal goods alone besides the forge's fuel (Nails,
 * Tools, Horseshoes, Cauldrons, Bronze…). Metal rusts but does not rot: merchants carried it as far as ingots, so it
 * is `cargo.metal` (merchantOrganizations.ts, docs/plan/iron-supply.md §25). A ware with leather, wood or cloth in it
 * (Arms, Harnesses, armour) is not.
 */
export function isMetalGood(good: Pick<Good, "i" | "tags" | "recipes">): boolean {
  if (isMineOrFurnaceGood(good) || good.tags.includes("metal")) return true;
  // A ware is made by a recipe: a good with none is not one, and needs no look at the catalogue.
  if (!good.recipes?.length || !isEconomyContextReady()) return false;
  const goods = getGoods();
  if (cache?.goods !== goods || cache.size !== goods.length)
    cache = { goods, size: goods.length, metal: collectMetalGoodIds(goods) };
  return cache.metal.has(good.i);
}

/** A metal good made by a smith or founder from metal goods (Nails, Tools, Cauldrons…): not ore, ingot nor metal. */
export function isMetalWare(good: Pick<Good, "i" | "tags" | "recipes">): boolean {
  return !isMineOrFurnaceGood(good) && !good.tags.includes("metal") && isMetalGood(good);
}

/**
 * Metal that rusts but does not rot, and is worth its carriage as far as a buyer pays for it: metal ore, ingots and
 * metal (tags `ore`, `ingot`, `metal`) and the metal wares. No shipment-day cap from its value density
 * (`getGoodMaxTradeDurationDays()`): the trade's profit, carriage included, and the houses' day caps bound it
 * (docs/plan/iron-supply.md §26.5 option R4). Not the other mine goods (salt, clay, stone, coal), which keep the cap.
 */
export function isUnperishableMetal(good: Pick<Good, "i" | "tags" | "recipes">): boolean {
  return good.tags.some(tag => tag === "ore" || tag === "ingot" || tag === "metal") || isMetalWare(good);
}
