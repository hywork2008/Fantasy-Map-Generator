import { getGoodCellColumn, getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import {
  GRAPES_LOTS_PER_RAISINS_LOT,
  GRAPES_LOTS_PER_WINE_LOT,
  HONEY_BARRELS_PER_MEAD_LOT,
  MILK_LOTS_PER_CHEESE_LOT,
  ORCHARD_FRUIT_LOTS_PER_DRIED_LOT,
  ORCHARD_FRUIT_LOTS_PER_DRINK_LOT
} from "../../foodLots";
import { measuredCargoSlotsPerUnit } from "../../goodCargoMeasure";
import type { Good } from "../../goodsGeneratorTypes";
import { RENNET_BARRELS_PER_CHEESE_LOT } from "../../rennet";
import { setStock } from "../../stockMoves";
import {
  LEGACY_WOOD_RECIPES,
  PRESERVED_FISH_ASH,
  PRESERVED_FISH_WOOD_RECIPE,
  WOOD_RECIPE_CONTRACTS
} from "../../woodRecipeContracts";
import { GOODS_DATA } from "../goodsCatalog";
import {
  GRAIN_WAINS_PER_ALE_CASK,
  HONEY_DISTRIBUTION,
  HONEY_OUTPUT_BY_TAG,
  LEGACY_HONEY_DISTRIBUTION,
  LEGACY_HONEY_FOREST_OUTPUT,
  TAXED_SALT_BAG_VALUES,
  UNTAXED_SALT_BAG_VALUE
} from "../goodsCatalogConstants";
import { Goods } from "../goodsRegistry";
import { FRESH_FOOD_GOOD_NAMES } from "../goodsRules";
import {
  alignWinePomace,
  LIVE_ANIMAL_GOOD_NAMES,
  migrateLargerUnit,
  scaleMarketStock,
  withSavedDrinkContainers
} from "./helpers";

/**
 * Adds Cats to catalogues saved before the live pest-control good existed. It deliberately does
 * not seed stock: only a future production pass may create new animals.
 */
export function migrateLiveCatsGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Cats")) return false;

  const cats = Goods.getDefaultGood("Cats");
  if (!cats) throw new Error("Cats must be present in the shipped goods catalogue");
  cats.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  goods.push(cats);
  return true;
}

/**
 * Adds Dogs to catalogues saved before the live herding good existed (docs/plan/
 * biome-goods-producer-ecosystem.md §5.4). Same shape as migrateLiveCatsGood: deliberately does
 * not seed stock, only a future production pass may create new animals.
 */
export function migrateLiveDogsGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Dogs")) return false;

  const dogs = Goods.getDefaultGood("Dogs");
  if (!dogs) throw new Error("Dogs must be present in the shipped goods catalogue");
  dogs.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  goods.push(dogs);
  return true;
}

/**
 * Adds the crop-level staple catalogue to older saves without altering their aggregate Grain
 * stock. Field output is calculated locally and Food Ledger accounting remains on Grain, so no
 * market inventory needs to be fabricated during this migration.
 */
export function migrateStapleCropGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;

  for (const shippedCrop of GOODS_DATA.filter(good => good.crop)) {
    const existing = goods.find(good => good.name === shippedCrop.name);
    if (!existing) {
      const crop = Goods.getDefaultGood(shippedCrop.name);
      if (!crop) throw new Error(`${shippedCrop.name} must be present in the shipped goods catalogue`);
      crop.i = nextId++;
      goods.push(crop);
      changed = true;
      continue;
    }
    if (JSON.stringify(existing.crop) !== JSON.stringify(shippedCrop.crop)) {
      // Replace the legacy relative precipitation profile with the canonical
      // physical 100 mm proxy profile used by the climate guide and suitability checks.
      existing.crop = shippedCrop.crop;
      changed = true;
    }
  }
  return changed;
}

/**
 * Adds orchard goods to catalogues created before perennial horticulture and
 * upgrades Olives and Dates from legacy biome production to the climate-driven path.
 * Recipes use the saved catalogue's ids, never the shipped default ids.
 */
export function migratePerennialFruitGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;

  for (const shipped of GOODS_DATA.filter(
    good => good.perennialCrop || ["Dried Fruits", "Cider", "Perry"].includes(good.name)
  )) {
    const existing = goods.find(good => good.name === shipped.name);
    if (!existing) {
      const added = Goods.getDefaultGood(shipped.name);
      if (!added) throw new Error(`${shipped.name} must be present in the shipped goods catalogue`);
      added.i = nextId++;
      goods.push(added);
      changed = true;
      continue;
    }
    if (shipped.perennialCrop && JSON.stringify(existing.perennialCrop) !== JSON.stringify(shipped.perennialCrop)) {
      // The early orchard release stored rainfall bands calibrated to the old
      // relative scale. Canonicalize saved profiles so their climate checks
      // use the same 100 mm proxy-to-display contract as new catalogues.
      existing.perennialCrop = shipped.perennialCrop;
      changed = true;
    }
    if (shipped.perennialCrop && !existing.tags.includes("perennialCrop")) {
      existing.tags.push("perennialCrop");
      changed = true;
    }
    if (existing.name === "Olives" || existing.name === "Grapes" || existing.name === "Dates") {
      if (existing.biomeOutput || existing.biomeOutputByTag) {
        delete existing.biomeOutput;
        delete existing.biomeOutputByTag;
        changed = true;
      }
      if (existing.distribution || existing.chance) {
        delete existing.distribution;
        existing.chance = 0;
        const goodColumn = getGoodCellColumn();
        for (const cellId of getWorldContext().pack.cells.i) {
          if (goodColumn[cellId] === existing.i) goodColumn[cellId] = 0;
        }
        changed = true;
      }
    }
  }

  const driedFruits = goods.find(good => good.name === "Dried Fruits");
  if (driedFruits) {
    const recipes = ["Apples", "Pears", "Plums", "Figs"]
      .map(name => goods.find(good => good.name === name))
      .filter((good): good is Good => Boolean(good))
      .map(good => ({
        [good.i]:
          good.name === "Apples"
            ? ORCHARD_FRUIT_LOTS_PER_DRIED_LOT.Apples
            : good.name === "Pears"
              ? ORCHARD_FRUIT_LOTS_PER_DRIED_LOT.Pears
              : 4
      }));
    if (JSON.stringify(driedFruits.recipes) !== JSON.stringify(recipes)) {
      driedFruits.recipes = recipes;
      changed = true;
    }
  }

  const barrels = goods.find(good => good.name === "Barrels");
  for (const [beverageName, fruitName] of [
    ["Cider", "Apples"],
    ["Perry", "Pears"]
  ] as const) {
    const beverage = goods.find(good => good.name === beverageName);
    const fruit = goods.find(good => good.name === fruitName);
    if (!beverage) continue;
    if (!fruit || !barrels) {
      // Do not retain a shipped-catalogue recipe with foreign Good ids when a
      // deliberately minimal legacy catalogue lacks an input. A later pass
      // rebuilds it once the required input has been restored.
      if (beverage.recipes) {
        delete beverage.recipes;
        changed = true;
      }
      continue;
    }
    if (!beverage.tags.includes("orchardDrink")) {
      beverage.tags.push("orchardDrink");
      changed = true;
    }
    const recipes = withSavedDrinkContainers(goods, beverageName, [{ [fruit.i]: ORCHARD_FRUIT_LOTS_PER_DRINK_LOT }]);
    const tunUnit = `1,000 L ${beverageName.toLowerCase()} tun`;
    if (JSON.stringify(beverage.recipes) === JSON.stringify(recipes) && beverage.unit === tunUnit) continue;
    if (beverage.unit !== tunUnit) {
      if (beverage.unit === `200 L ${beverageName.toLowerCase()} cask`) scaleMarketStock(beverage, 1 / 5);
      beverage.unit = tunUnit;
    }
    beverage.recipes = recipes;
    changed = true;
  }
  return changed;
}

/**
 * Adds Grapes to catalogues saved before Phase 4 (docs/plan/biome-goods-producer-ecosystem.md
 * §5.3). Run before migrateRaisinsGood()/migrateWineRecipe() in the same pass — both need Grapes'
 * id, already assigned to this save (not the shipped catalogue's default id), to build their recipes.
 */
export function migrateGrapesGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Grapes")) return false;

  const grapes = Goods.getDefaultGood("Grapes");
  if (!grapes) throw new Error("Grapes must be present in the shipped goods catalogue");
  grapes.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  goods.push(grapes);
  return true;
}

/** Adds Raisins (`{ Grapes: 2 }` recipe) to catalogues saved before Phase 4. No-ops if Grapes
 * hasn't been migrated into this save yet — call migrateGrapesGood() first in the same pass. */
export function migrateRaisinsGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Raisins")) return false;
  const grapes = goods.find(good => good.name === "Grapes");
  if (!grapes) return false;

  const raisins = Goods.getDefaultGood("Raisins");
  if (!raisins) throw new Error("Raisins must be present in the shipped goods catalogue");
  raisins.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  raisins.recipes = [{ [grapes.i]: GRAPES_LOTS_PER_RAISINS_LOT }]; // this save's actual Grapes id, not the shipped catalogue's
  goods.push(raisins);
  return true;
}

/**
 * Upgrades a pre-Phase-4 Wine entry (population x biome-rate production) to the new
 * `{ Grapes, Barrels }` recipe form, stripping the now-unused distribution/biomeOutputByTag
 * fields. No-ops if Wine already has a recipe (already migrated) or Grapes hasn't been migrated
 * into this save yet — call migrateGrapesGood() first in the same pass. Existing Market stock
 * keeps accumulating under the same Good id; only the production mechanism changes.
 */
export function migrateWineRecipe(): boolean {
  const goods = getGoods();
  const wine = goods.find(good => good.name === "Wine");
  if (!wine || wine.recipes) return false;
  const grapes = goods.find(good => good.name === "Grapes");
  const barrels = goods.find(good => good.name === "Barrels");
  if (!grapes || !barrels) return false;

  wine.recipes = withSavedDrinkContainers(goods, "Wine", [{ [grapes.i]: GRAPES_LOTS_PER_WINE_LOT }]);
  alignWinePomace(goods, wine);
  wine.chance = 0;
  delete wine.distribution;
  delete wine.biomeOutputByTag;
  return true;
}

/**
 * Adds Mead to catalogues saved before it, its recipe on this save's Honey and Barrels ids
 * (docs/plan/mead.md). No-op when Mead is present or an ingredient is missing.
 */
export function migrateMeadGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Mead")) return false;
  const honey = goods.find(good => good.name === "Honey");
  const barrels = goods.find(good => good.name === "Barrels");
  if (!honey || !barrels) return false;

  const mead = Goods.getDefaultGood("Mead");
  if (!mead) throw new Error("Mead must be present in the shipped goods catalogue");
  mead.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  mead.recipes = withSavedDrinkContainers(goods, "Mead", [{ [honey.i]: HONEY_BARRELS_PER_MEAD_LOT }]);
  goods.push(mead);
  return true;
}

/** Upgrade recognized shipped Wood recipes using saved ids; retain edited recipes and stocks. */
export function migrateWoodPhysicalRecipes(): boolean {
  const goods = getGoods();
  const byName = new Map(goods.map(good => [good.name, good]));
  const resolve = (recipe: Record<string, number>): Record<number, number> | null => {
    const result: Record<number, number> = {};
    for (const [name, amount] of Object.entries(recipe)) {
      const good = byName.get(name);
      if (!good) return null;
      result[good.i] = amount;
    }
    return result;
  };
  const key = (value: unknown): string =>
    JSON.stringify(value, (_key, entry) =>
      typeof entry === "number" && Number.isFinite(entry)
        ? Number(entry.toPrecision(12))
        : entry && !Array.isArray(entry) && typeof entry === "object"
          ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)))
          : entry
    );
  let changed = false;
  const ashId = byName.get("Ash")?.i;
  for (const [name, legacy] of Object.entries(LEGACY_WOOD_RECIPES)) {
    const good = byName.get(name);
    if (!good?.recipes) continue;
    const oldRecipes = legacy.map(resolve);
    const contract = WOOD_RECIPE_CONTRACTS[name];
    const newRecipes = contract?.recipes.map(resolve);
    if (oldRecipes.some(recipe => recipe === null) || newRecipes?.some(recipe => recipe === null)) continue;
    const matchesOld =
      key(good.recipes) === key(oldRecipes) ||
      (name === "Liquor" && key(good.recipes) === key(oldRecipes.slice(0, 12)));
    const matchesNew =
      newRecipes &&
      (key(good.recipes) === key(newRecipes) ||
        (name === "Liquor" && key(good.recipes) === key(newRecipes.slice(0, 12))));
    if (!matchesOld && !matchesNew) continue;
    // A custom co-product is part of a user's recipe; do not silently replace that recipe.
    const oldWood = legacy[0]?.Wood ?? 0;
    const oldAsh = name === "Charcoal" || name === "Tar" ? oldWood * 0.15 : oldWood;
    const expectedOldByproducts = ["Charcoal", "Tar", "Brick", "Smoked Cheese", "Liquor"].includes(name)
      ? Array.from({ length: name === "Liquor" ? good.recipes.length : 1 }, () => ({ [ashId!]: oldAsh }))
      : undefined;
    const resolvedByproducts = contract?.byproducts?.map(entry => (entry ? resolve(entry) : undefined));
    if (resolvedByproducts?.some(entry => entry === null)) continue;
    if (
      good.byproducts &&
      key(good.byproducts) !== key(expectedOldByproducts) &&
      key(good.byproducts) !== key(resolvedByproducts)
    )
      continue;
    if (name === "Steamship") {
      // Vessels are built by the shipyard, like Sloop/Caravel/Galleon, never by a Burg recipe.
      delete good.recipes;
      delete good.byproducts;
      changed = true;
      continue;
    }
    if (key(good.recipes) !== key(newRecipes) || key(good.byproducts) !== key(resolvedByproducts)) {
      good.recipes = newRecipes as Good["recipes"];
      if (resolvedByproducts) good.byproducts = resolvedByproducts as Good["byproducts"];
      else delete good.byproducts;
      changed = true;
    }
  }
  const preserved = byName.get("Preserved food");
  const oldSmoking = resolve({ Fish: 1, Wood: 1 });
  const newSmoking = resolve(PRESERVED_FISH_WOOD_RECIPE);
  const newAsh = resolve(PRESERVED_FISH_ASH);
  if (preserved?.recipes && oldSmoking && newSmoking && newAsh && ashId !== undefined) {
    preserved.recipes.forEach((recipe, index) => {
      const coproduct = preserved.byproducts?.[index];
      if (key(recipe) !== key(oldSmoking) || (coproduct && key(coproduct) !== key({ [ashId]: 1 }))) return;
      preserved.recipes![index] = newSmoking;
      preserved.byproducts ??= [];
      preserved.byproducts[index] = newAsh;
      changed = true;
    });
  }
  return changed;
}

/**
 * Normalizes pre-contract food goods after loading an older catalogue. Market stocks are retained
 * as abstract market lots: their earlier physical labels were not stable enough to support a
 * defensible mass conversion, while replacing them would fabricate or destroy stored food.
 */
export function migrateFoodProcessingLotContracts(): boolean {
  const goods = getGoods();
  const milk = goods.find(good => good.name === "Milk");
  const cheese = goods.find(good => good.name === "Cheese");
  const grapes = goods.find(good => good.name === "Grapes");
  const raisins = goods.find(good => good.name === "Raisins");
  const wine = goods.find(good => good.name === "Wine");
  const barrels = goods.find(good => good.name === "Barrels");
  let changed = false;

  if (milk && (milk.unit !== "1,000 L dairy lot" || milk.value !== 1 || milk.demandCoverage)) {
    milk.unit = "1,000 L dairy lot";
    milk.value = 1;
    delete milk.demandCoverage;
    changed = true;
  }
  if (grapes && (grapes.unit !== "1,000 kg grape lot" || grapes.demandCoverage)) {
    grapes.unit = "1,000 kg grape lot";
    delete grapes.demandCoverage;
    changed = true;
  }
  if (cheese && milk) {
    const recipes = ["Salt", "Vinegar", "Rennet", "Ash"]
      .map(name => goods.find(good => good.name === name))
      .filter((ingredient): ingredient is Good => Boolean(ingredient))
      .map(ingredient => ({
        [milk.i]: MILK_LOTS_PER_CHEESE_LOT,
        [ingredient.i]:
          ingredient.name === "Rennet" ? RENNET_BARRELS_PER_CHEESE_LOT : ingredient.name === "Ash" ? 0.15 : 0.25
      }));
    if (
      cheese.unit !== "1,000 kg cheese lot" ||
      cheese.value !== 14 ||
      JSON.stringify(cheese.recipes) !== JSON.stringify(recipes) ||
      cheese.demandCoverage
    ) {
      cheese.unit = "1,000 kg cheese lot";
      cheese.value = 14;
      cheese.recipes = recipes;
      delete cheese.demandCoverage;
      changed = true;
    }
  }
  if (raisins && grapes) {
    const recipes = [{ [grapes.i]: GRAPES_LOTS_PER_RAISINS_LOT }];
    if (
      raisins.unit !== "250 kg raisins lot" ||
      JSON.stringify(raisins.recipes) !== JSON.stringify(recipes) ||
      raisins.demandCoverage
    ) {
      raisins.unit = "250 kg raisins lot";
      raisins.recipes = recipes;
      delete raisins.demandCoverage;
      changed = true;
    }
  }
  if (wine && grapes && barrels) {
    const recipes = withSavedDrinkContainers(goods, "Wine", [{ [grapes.i]: GRAPES_LOTS_PER_WINE_LOT }]);
    if (wine.unit !== "200 L cask" || JSON.stringify(wine.recipes) !== JSON.stringify(recipes)) {
      wine.unit = "200 L cask";
      wine.recipes = recipes;
      alignWinePomace(goods, wine);
      changed = true;
    }
  }
  const beer = goods.find(good => good.name === "Beer");
  if (beer && barrels) {
    const grainRecipes = ["Barley", "Wheat", "Rye", "Oats"]
      .map(name => goods.find(good => good.name === name))
      .filter((ingredient): ingredient is Good => Boolean(ingredient))
      .map(ingredient => ({ [ingredient.i]: GRAIN_WAINS_PER_ALE_CASK }));
    const recipes = withSavedDrinkContainers(goods, "Beer", grainRecipes);
    const hasBeverageTag = beer.tags.includes("beverage");
    if (
      beer.unit !== "1,000 L ale tun" ||
      JSON.stringify(beer.recipes) !== JSON.stringify(recipes) ||
      JSON.stringify(beer.demandCoverage ?? {}) !== "{}" ||
      !hasBeverageTag
    ) {
      if (beer.unit === "200 L ale cask") scaleMarketStock(beer, 1 / 5);
      beer.unit = "1,000 L ale tun";
      beer.recipes = recipes;
      beer.demandCoverage = {};
      if (!hasBeverageTag) beer.tags.push("beverage");
      changed = true;
    }
  }
  return changed;
}

/**
 * Gives saved catalogues the cargo slots measured from weight and bulk for the goods whose unit is
 * fixed (goodCargoMeasure.ts): staple crops by the wain, Wood by 10 m³. Cargo already under way
 * keeps the slots it was loaded with.
 */
export function migrateMeasuredCargoSlots(): boolean {
  let changed = false;
  for (const good of getGoods()) {
    const slots = measuredCargoSlotsPerUnit(good);
    if (slots === undefined || good.cargo?.cargoSlotsPerUnit === slots) continue;
    good.cargo = { handlingClass: "loose", ...good.cargo, cargoSlotsPerUnit: slots };
    changed = true;
  }
  return changed;
}

/** Bottles of ink in a barrel (§25). */
const INK_BOTTLES_PER_BARREL = 120;

/**
 * Turns a saved catalogue's Beeswax from a block made of honey into a 100 kg block that comes with the honey
 * harvest (§26): the recipe goes, the stock is counted in blocks ten times as large. The value is repriced by
 * `migrateWeightRepricing`.
 */
export function migrateBeeswaxByproduct(): boolean {
  const wax = getGoods().find(good => good.name === "Beeswax");
  if (!wax?.recipes?.length) return false;
  delete wax.recipes;
  const honeyId = getGoods().find(good => good.name === "Honey")?.i;
  const candles = getGoods().find(good => good.name === "Candles");
  if (candles?.recipes && honeyId !== undefined) {
    candles.recipes = candles.recipes.filter(recipe => !(honeyId in recipe));
  }
  for (const market of getMarkets()) {
    const row = market.goods[wax.i];
    if (row) setStock(row, wax.i, rn(row.stock / 10, 4), "load.unitMigration");
  }
  return true;
}

/** Drops a saved catalogue's Leather recipes: a hide comes with the carcass and the hunt now (§28). */
export function migrateLeatherByproduct(): boolean {
  const leather = getGoods().find(good => good.name === "Leather");
  if (!leather?.recipes?.length) return false;
  delete leather.recipes;
  return true;
}

/** Drops a saved catalogue's Tallow recipes: tallow is rendered from the carcass by weight now (§40). */
export function migrateTallowByproduct(): boolean {
  const tallow = getGoods().find(good => good.name === "Tallow");
  if (!tallow?.recipes?.length) return false;
  delete tallow.recipes;
  return true;
}

/** Removes age-blind livestock recipes without changing existing rennet stock or custom non-animal recipes. */
export function migrateRennetCalfContract(): boolean {
  const goods = getGoods();
  const rennet = goods.find(good => good.name === "Rennet");
  if (!rennet?.recipes?.length) return false;
  const animals = new Set(goods.filter(good => ["Cattle", "Sheep", "Goats"].includes(good.name)).map(good => good.i));
  const retained = rennet.recipes
    .map((recipe, index) => ({ recipe, index }))
    .filter(({ recipe }) => !Object.keys(recipe).some(id => animals.has(Number(id))));
  if (retained.length === rennet.recipes.length) return false;
  if (rennet.byproducts) rennet.byproducts = retained.map(({ index }) => rennet.byproducts![index] ?? {});
  if (retained.length) rennet.recipes = retained.map(({ recipe }) => recipe);
  else {
    delete rennet.recipes;
    delete rennet.byproducts;
  }
  return true;
}

/** Moves a saved catalogue's Rennet from the 1 L vial to the 120 L barrel, a 120th of the stock (§27). */
export function migrateRennetBarrel(): boolean {
  return migrateLargerUnit("Rennet", "vial", "barrel", 120);
}

/** Moves a saved catalogue's Ink from the 1 L bottle to the 120 L barrel, a 120th of the stock (§25). */
export function migrateInkBarrel(): boolean {
  return migrateLargerUnit("Ink", "bottle", "barrel", INK_BOTTLES_PER_BARREL);
}

/** Adds the liveAnimal tag to shipped living animals in catalogues saved before the tag existed. */
export function migrateLiveAnimalTags(): boolean {
  let changed = false;
  for (const good of getGoods()) {
    if (!LIVE_ANIMAL_GOOD_NAMES.has(good.name) || good.tags.includes("liveAnimal")) continue;
    good.tags.push("liveAnimal");
    changed = true;
  }
  return changed;
}

/**
 * Gives Horseshoes the class of a utility good, essential in war, in catalogues saved while it was a military
 * good (docs/plan/iron-uses-1300.md §7.5): the state shoes the farm and cart horses, not the army.
 * Ids and stock are kept, so a measurement map keeps its start.
 */
export function migrateHorseshoeCategory(): boolean {
  const good = getGoods().find(candidate => candidate.name === "Horseshoes");
  if (good?.warEconomyType !== "military") return false;
  good.warEconomyType = "essential";
  good.tags = [
    ...good.tags.filter(tag => tag !== "military"),
    ...(good.tags.includes("utilities") ? [] : ["utilities"])
  ];
  return true;
}

/** Adds the common no-cold-chain tag to pre-tag saved catalogues without changing their ids or stock. */
export function migrateFreshFoodTags(): boolean {
  let changed = false;
  for (const good of getGoods()) {
    if (!FRESH_FOOD_GOOD_NAMES.has(good.name) || good.tags.includes("freshFood")) continue;
    good.tags.push("freshFood");
    changed = true;
  }
  return changed;
}

/** Adds fresh Meat for the slaughtered offtake (docs/plan/livestock-meat-sales.md). */
export function migrateMeatGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Meat")) return false;
  const good = Goods.getDefaultGood("Meat")!;
  good.i = Math.max(0, ...goods.map(entry => entry.i)) + 1;
  goods.push(good);
  return true;
}

/** Reprices Salt from the heavily taxed price to the untaxed one (docs/plan/salt-untaxed-value.md). */
export function migrateUntaxedSaltValue(): boolean {
  const salt = getGoods().find(good => good.name === "Salt");
  if (!salt || !TAXED_SALT_BAG_VALUES.includes(salt.value)) return false;
  salt.value = UNTAXED_SALT_BAG_VALUE;
  return true;
}

/**
 * Gives a saved catalogue's Honey the forage lands beyond the forest and the harvest of the sources
 * (docs/plan/honey-forage-lands.md). Only the old forest-only default is replaced, so a catalogue edited in the
 * Goods editor keeps its own lands. The value is repriced by `migrateWeightRepricing`.
 */
export function migrateHoneyForageLands(): boolean {
  const honey = getGoods().find(good => good.name === "Honey");
  if (!honey) return false;
  const tags = honey.biomeOutputByTag ?? {};
  const forestOnly = Object.keys(tags).length === 1 && tags.forest === LEGACY_HONEY_FOREST_OUTPUT && !honey.biomeOutput;
  if (!forestOnly || honey.distribution !== LEGACY_HONEY_DISTRIBUTION) return false;
  honey.distribution = HONEY_DISTRIBUTION;
  honey.biomeOutputByTag = { ...HONEY_OUTPUT_BY_TAG };
  return true;
}

/** Removes only the old generic default; explicit farm and military ledgers now own feed purchases. */
export function migrateLivestockFeedDemand(): boolean {
  const fodder = getGoods().find(good => good.name === "Fodder");
  const coverage = fodder?.demandCoverage;
  if (
    !fodder ||
    !coverage ||
    Object.keys(coverage).length !== 2 ||
    coverage.utilities !== 0.7 ||
    coverage.military !== 0.3
  )
    return false;
  fodder.demandCoverage = {};
  return true;
}
