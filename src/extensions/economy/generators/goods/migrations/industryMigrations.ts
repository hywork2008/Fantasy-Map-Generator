import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import type { Good } from "../../goodsGeneratorTypes";
import { MEDIEVAL_ARMOUR_GOOD_NAMES } from "../../medievalArmourContracts";
import { setStock } from "../../stockMoves";
import { getDefaultGoodCargoProfile } from "../../tradeCargo";
import { catalogTradeHeading } from "../../tradeHeadings";
import { LEGACY_WOOD_RECIPES, RETIRED_ASH_WOOD_RECIPE } from "../../woodRecipeContracts";
import { GOODS_DATA } from "../goodsCatalog";
import {
  CHARCOAL_WOOD_PER_UNIT,
  LEGACY_PEAT_BALE_VALUE,
  LEGACY_ROPE_VALUE,
  LEGACY_SAILS_SET_VALUE,
  LEGACY_SHIP_GOOD_VALUES,
  LEGACY_SHORE_DEPOSIT_DISTRIBUTION,
  PEAT_BALE_VALUE,
  PEWTER_LEAD_PER_LOT,
  PEWTER_TIN_PER_LOT,
  POMACE_LOTS_PER_POMACE_WINE_CASK,
  POTASH_ASH_PER_UNIT,
  ROPE_HEMP_PER_COIL,
  ROPE_TAR_PER_COIL,
  SAILS_CLOTH_LOTS_PER_SET,
  SAILS_SET_VALUE,
  SAILS_SETS_PER_LEGACY_SET,
  SHORE_DEPOSIT_DISTRIBUTION,
  SHORE_DEPOSIT_GOODS,
  TARRED_ROPE_VALUE,
  WINE_POMACE_LOTS_PER_CASK
} from "../goodsCatalogConstants";
import { Goods } from "../goodsRegistry";
import { GUNPOWDER_ERA_GOODS, GUNPOWDER_ERA_PRICE_MULTIPLIER } from "../goodsRules";
import { getDefaultGoodTradeProfile } from "../goodsTradeProfiles";
import { appendShippedGoods } from "./helpers";

const INDUSTRIAL_STEAM_GOOD_NAMES = [
  "Coke",
  "Steel",
  "Machine Parts",
  "Stationary Steam Engine",
  "Rail",
  "Locomotive",
  "Marine Steam Engine",
  "Steamship"
] as const;

const CHEMMED_GOOD_NAMES = ["Lab Glassware", "Medicines", "Sulfuric Acid", "Coal Tar"] as const;

/**
 * Appends first-wave steam-industrial Goods to older catalogues without seeding stock.
 * Recipes are remapped to this save's live Good ids (Coke/Steel may not share default ids).
 */
export function migrateIndustrialSteamGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of INDUSTRIAL_STEAM_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  if (!changed) return false;

  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const name of INDUSTRIAL_STEAM_GOOD_NAMES) {
    const good = goods.find(entry => entry.name === name);
    const template = GOODS_DATA.find(entry => entry.name === name);
    if (!good || !template?.recipes) continue;
    good.recipes = template.recipes.map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
    good.requiredTechnology = template.requiredTechnology;
  }
  return true;
}

/**
 * Appends chemistry/medicine Goods in the reserved catalog order without seeding stock.
 */
export function migrateChemMedGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of CHEMMED_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  if (!changed) return false;

  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const name of CHEMMED_GOOD_NAMES) {
    const good = goods.find(entry => entry.name === name);
    const template = GOODS_DATA.find(entry => entry.name === name);
    if (!good || !template?.recipes) continue;
    good.recipes = template.recipes.map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
    good.requiredTechnology = template.requiredTechnology;
  }
  return true;
}

const PHOSPHATE_GOOD_NAMES = ["Phosphate Rock", "Phosphate Fertilizer"] as const;

/**
 * Appends the phosphate-fertilizer chain Goods (docs/plan/phosphate-fertilizer-vertical-slice.md
 * §3.4) to older catalogues without seeding stock. Same shape as migrateChemMedGoods.
 */
export function migratePhosphateGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of PHOSPHATE_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  if (!changed) return false;

  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const name of PHOSPHATE_GOOD_NAMES) {
    const good = goods.find(entry => entry.name === name);
    const template = GOODS_DATA.find(entry => entry.name === name);
    if (!good || !template?.recipes) continue;
    good.recipes = template.recipes.map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
    good.requiredTechnology = template.requiredTechnology;
  }
  return true;
}

const ELECTRICAL_GOOD_NAMES = ["Copper Wire"] as const;

/**
 * Appends the Copper Wire Good (docs/plan/electric-power-and-telegraph.md §3.2) to older
 * catalogues without seeding stock. Same shape as migrateSyntheticAmmoniaGoods.
 */
export function migrateElectricalGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of ELECTRICAL_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  if (!changed) return false;

  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const name of ELECTRICAL_GOOD_NAMES) {
    const good = goods.find(entry => entry.name === name);
    const template = GOODS_DATA.find(entry => entry.name === name);
    if (!good || !template?.recipes) continue;
    good.recipes = template.recipes.map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
    good.requiredTechnology = template.requiredTechnology;
  }
  return true;
}

const ELECTROLYTIC_GOOD_NAMES = ["Bauxite", "Alumina", "Aluminum"] as const;

/**
 * Appends the Bauxite/Alumina/Aluminum chain (docs/plan/electrolytic-industry-vertical-slice.md
 * §3.2-3.4) to older catalogues without seeding stock. Same shape as migrateElectricalGoods.
 */
export function migrateElectrolyticIndustryGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of ELECTROLYTIC_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  if (!changed) return false;

  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const name of ELECTROLYTIC_GOOD_NAMES) {
    const good = goods.find(entry => entry.name === name);
    const template = GOODS_DATA.find(entry => entry.name === name);
    if (!good || !template?.recipes) continue;
    good.recipes = template.recipes.map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
    good.requiredTechnology = template.requiredTechnology;
  }
  return true;
}

const ALLOY_STEEL_GOOD_NAMES = [
  "Chromium Ore",
  "Nickel Ore",
  "Molybdenum Ore",
  "Silicon Ore",
  "Chromium Ingot",
  "Nickel Ingot",
  "Molybdenum Ingot",
  "Silicon Ingot",
  "Stainless Steel"
] as const;

/**
 * Appends alloying ores, ingots, and their Stainless Steel consumer Good to older catalogues
 * without creating stock. Resolving the recipe against live ids preserves all existing market
 * stocks and lets the normal demand-driven workshop path pull materials.
 */
export function migrateAlloySteelGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of ALLOY_STEEL_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  if (!changed) return false;

  const idByName = new Map(goods.map(good => [good.name, good.i]));
  const stainlessSteel = goods.find(good => good.name === "Stainless Steel");
  const template = GOODS_DATA.find(good => good.name === "Stainless Steel");
  if (stainlessSteel && template?.recipes) {
    stainlessSteel.recipes = template.recipes.map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating Stainless Steel`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
    stainlessSteel.requiredTechnology = template.requiredTechnology;
  }
  return true;
}

const MERCURY_CHAIN_GOOD_NAMES = ["Cinnabar", "Mercury"] as const;

/**
 * Appends the Cinnabar/Mercury chain (docs/plan/cinnabar-mercury-vertical-slice.md §3.2-3.3) to
 * older catalogues without seeding stock. Same shape as migrateElectrolyticIndustryGoods, but
 * neither Good carries a recipe, so no ingredient-id resolution pass is needed.
 */
export function migrateMercuryChainGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of MERCURY_CHAIN_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  return changed;
}

const PETROLEUM_CHAIN_GOOD_NAMES = ["Crude Oil", "Kerosene", "Lubricating Oil"] as const;

/**
 * Appends the Crude Oil/Kerosene/Lubricating Oil chain (docs/plan/petroleum-and-internal-
 * combustion-vertical-slice.md §3.2-3.3) to older catalogues without seeding stock. Same shape as
 * migrateMercuryChainGoods — none of the three Goods carry a recipe, so no ingredient-id
 * resolution pass is needed.
 */
export function migratePetroleumChainGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of PETROLEUM_CHAIN_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  return changed;
}

const NATURAL_GAS_CHAIN_GOOD_NAMES = ["Natural Gas", "LNG"] as const;

/**
 * Appends the Natural Gas/LNG chain (docs/plan/natural-gas-lng-power-generation.md §3.2-3.3) to
 * older catalogues without seeding stock. Same shape as migratePetroleumChainGoods — neither Good
 * carries a recipe, so no ingredient-id resolution pass is needed.
 */
export function migrateNaturalGasChainGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of NATURAL_GAS_CHAIN_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  return changed;
}

const SYNTHETIC_AMMONIA_GOOD_NAMES = ["Synthetic Ammonia", "Nitrogen Fertilizer"] as const;

/**
 * Appends the synthetic-ammonia chain Goods (docs/plan/synthetic-ammonia-vertical-slice.md §3.3)
 * to older catalogues without seeding stock. Same shape as migratePhosphateGoods.
 */
export function migrateSyntheticAmmoniaGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;
  for (const name of SYNTHETIC_AMMONIA_GOOD_NAMES) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }
  if (!changed) return false;

  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const name of SYNTHETIC_AMMONIA_GOOD_NAMES) {
    const good = goods.find(entry => entry.name === name);
    const template = GOODS_DATA.find(entry => entry.name === name);
    if (!good || !template?.recipes) continue;
    good.recipes = template.recipes.map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
    good.requiredTechnology = template.requiredTechnology;
  }
  return true;
}

/**
 * Splits mined Coal from forest-made Charcoal in older catalogues, upgrades Potash to an Ash
 * refinement, and appends the smelter's Slag output without fabricating any market stock.
 */
export function migrateSmeltingFuelAndAshGoods(): boolean {
  const goods = getGoods();
  const wood = goods.find(good => good.name === "Wood");
  const ash = goods.find(good => good.name === "Ash");
  const coal = goods.find(good => good.name === "Coal");
  const potash = goods.find(good => good.name === "Potash");
  if (!wood || !ash || !coal || !potash) return false;

  let changed = false;
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let charcoal = goods.find(good => good.name === "Charcoal");
  if (!charcoal) {
    charcoal = Goods.getDefaultGood("Charcoal");
    if (!charcoal) throw new Error("Charcoal must be present in the shipped goods catalogue");
    charcoal.i = nextId++;
    charcoal.recipes = [{ [wood.i]: CHARCOAL_WOOD_PER_UNIT }];
    delete charcoal.byproducts;
    goods.push(charcoal);
    changed = true;
  }

  if (!goods.some(good => good.name === "Slag")) {
    const slag = Goods.getDefaultGood("Slag");
    if (!slag) throw new Error("Slag must be present in the shipped goods catalogue");
    slag.i = nextId++;
    goods.push(slag);
    changed = true;
  }

  const coalTags = new Set(coal.tags);
  coalTags.add("fuel");
  coalTags.add("mineral");
  const upgradedCoalTags = [...coalTags];
  if (JSON.stringify(coal.tags) !== JSON.stringify(upgradedCoalTags)) {
    coal.tags = upgradedCoalTags;
    changed = true;
  }
  if (coal.recipes || coal.byproducts) {
    delete coal.recipes;
    delete coal.byproducts;
    changed = true;
  }

  const potashRecipe = [{ [ash.i]: POTASH_ASH_PER_UNIT }];
  if (JSON.stringify(potash.recipes) !== JSON.stringify(potashRecipe)) {
    potash.recipes = potashRecipe;
    changed = true;
  }
  for (const good of [ash, potash]) {
    const trade = getDefaultGoodTradeProfile(good);
    if (JSON.stringify(good.trade) === JSON.stringify(trade)) continue;
    good.trade = trade;
    changed = true;
  }

  for (const good of goods) {
    if (!good.recipes?.some(recipe => Object.hasOwn(recipe, coal.i))) continue;
    good.recipes = good.recipes.map(recipe => {
      if (!Object.hasOwn(recipe, coal.i)) return recipe;
      const upgradedRecipe = { ...recipe };
      const coalAmount = upgradedRecipe[coal.i];
      delete upgradedRecipe[coal.i];
      upgradedRecipe[charcoal.i] = (upgradedRecipe[charcoal.i] ?? 0) + coalAmount;
      return upgradedRecipe;
    });
    changed = true;
  }

  return changed;
}

/**
 * Adds wine-pressing residues and their low-cost beverage path to existing catalogues, then
 * attaches the new multi-output recipe data using this save's own Good ids.
 */
export function migratePomaceDistillationGoods(): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let changed = false;

  for (const name of ["Pomace", "Pomace Wine"]) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    changed = true;
  }

  const byName = new Map(goods.map(good => [good.name, good]));
  const recipeFromNames = (ingredients: Readonly<Record<string, number>>): Record<number, number> | null => {
    const resolved: Record<number, number> = {};
    for (const [name, amount] of Object.entries(ingredients)) {
      const ingredient = byName.get(name);
      if (!ingredient) return null;
      resolved[ingredient.i] = amount;
    }
    return resolved;
  };
  const setRecipes = (name: string, recipes: Readonly<Record<string, number>>[]): void => {
    const good = byName.get(name);
    const resolved = recipes.map(recipeFromNames);
    if (!good || resolved.some(recipe => recipe === null)) return;
    const recipesById = resolved.filter((recipe): recipe is Record<number, number> => recipe !== null);
    if (JSON.stringify(good.recipes) === JSON.stringify(recipesById)) return;
    good.recipes = recipesById;
    changed = true;
  };
  const setByproducts = (name: string, entries: (Readonly<Record<string, number>> | undefined)[]): void => {
    const good = byName.get(name);
    const resolved: (Record<number, number> | undefined)[] = [];
    for (const entry of entries) {
      if (!entry) {
        resolved.push(undefined);
        continue;
      }
      const recipe = recipeFromNames(entry);
      if (!recipe) return;
      resolved.push(recipe);
    }
    if (!good) return;
    if (JSON.stringify(good.byproducts) === JSON.stringify(resolved)) return;
    good.byproducts = resolved;
    changed = true;
  };

  // One Pomace entry for each container the Wine recipes come in.
  setByproducts(
    "Wine",
    Array.from({ length: Math.max(1, byName.get("Wine")?.recipes?.length ?? 1) }, () => ({
      Pomace: WINE_POMACE_LOTS_PER_CASK
    }))
  );
  setRecipes("Pomace Wine", [{ Pomace: POMACE_LOTS_PER_POMACE_WINE_CASK, Barrels: 0.08 }]);

  return changed;
}

/**
 * Adds Pewter to catalogues saved before it, its recipe on this save's Tin Ingot and Lead Ingot ids
 * (docs/plan/dyes-lead-pewter-1300.md §3.2). No-op when Pewter is present or an ingot is missing.
 */
export function migratePewterGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Pewter")) return false;
  const tin = goods.find(good => good.name === "Tin Ingot");
  const lead = goods.find(good => good.name === "Lead Ingot");
  if (!tin || !lead) return false;
  const pewter = Goods.getDefaultGood("Pewter");
  if (!pewter) throw new Error("Pewter must be present in the shipped goods catalogue");
  pewter.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  pewter.recipes = [{ [tin.i]: PEWTER_TIN_PER_LOT, [lead.i]: PEWTER_LEAD_PER_LOT }];
  goods.push(pewter);
  return true;
}

/**
 * Base values of the smelted metals and their plain castings, before and after
 * docs/plan/farm-labour-calibration.md §15. The ingots were priced at twice their ore before
 * Charcoal (3 a unit, one per unit of ore) became the smelting fuel; iron, copper, tin, lead and
 * silicon then sold for less than their ore and charcoal. Each is now 1.25 × (ore + charcoal) ÷
 * the 0.8 smelting yield, the median of the ingots that still paid (silver 1.23, gold 1.39,
 * chromium 1.12, nickel 1.16, molybdenum 1.28). Bronze and lead Bullets follow their metal.
 */
export const SMELTED_METAL_REPRICING: Readonly<Record<string, readonly [before: number, after: number]>> = {
  "Iron Ingot": [4, 8],
  "Copper Ingot": [5, 8.5],
  "Tin Ingot": [6, 9.5],
  "Lead Ingot": [3, 7],
  "Silicon Ingot": [6, 9.5],
  Bronze: [8, 10],
  Bullets: [6, 9]
};

/**
 * Applies SMELTED_METAL_REPRICING to a saved catalogue. Only a value still at its old default
 * (scaled by the map's gunpowder-era multiplier for Bullets) is changed, so a value the player set
 * in the Goods editor is kept.
 */
export function migrateSmeltedMetalValues(): boolean {
  const period = getWorldContext().options.historicalPeriod ?? "ageOfExploration";
  const gunpowderMultiplier = GUNPOWDER_ERA_PRICE_MULTIPLIER[period] ?? 1;
  let changed = false;
  for (const good of getGoods()) {
    const repricing = SMELTED_METAL_REPRICING[good.name];
    if (!repricing) continue;
    const multiplier = GUNPOWDER_ERA_GOODS.has(good.name.toLowerCase()) ? gunpowderMultiplier : 1;
    const [before, after] = repricing.map(value => rn(value * multiplier, 2));
    if (good.value !== before) continue;
    good.value = after;
    changed = true;
  }
  return changed;
}

/** Charcoal's value before docs/plan/charcoal-value-1300.md Decision 14A, when every ore burned a sack a tonne. */
const LEGACY_CHARCOAL_VALUE = 3;

/**
 * Whether the catalogue still prices Charcoal at its old 3 or more. Its ingots were priced over a sack a tonne of
 * ore, so its furnaces keep burning that (smelterOperations.ts getCharcoalPerOreTon): at the 1300 sacks they would
 * pay more for charcoal than their metal fetches (docs/plan/charcoal-value-1300.md §4.3.4).
 */
export function hasLegacyCharcoalValue(): boolean {
  const charcoal = getGoods().find(good => good.name === "Charcoal");
  return (charcoal?.value ?? 0) >= LEGACY_CHARCOAL_VALUE;
}

/**
 * Copper and Bronze before and after docs/plan/charcoal-value-1300.md Decision 17A, for maps made with Charcoal
 * already at its 1300 value: their copper furnaces now burn 400 sacks a tonne of ore.
 */
/**
 * The bulky building materials at their c.1300 pit and kiln prices (docs/plan/bulk-building-materials-1300.md §4.1, Decision 1A),
 * from the values new maps had before.
 */
export const BULK_BUILDING_REPRICING: Readonly<Record<string, readonly [before: number, after: number]>> = {
  Stone: [1, 0.08],
  Clay: [1, 0.01],
  Brick: [2, 0.07],
  Lime: [0.15, 0.02],
  "Slaked Lime": [0.25, 0.035],
  Reeds: [0.05, 0.01]
};

/**
 * Applies BULK_BUILDING_REPRICING to a saved catalogue (Decision 7A). The quarry's output, the brickmakers' labour and
 * the towns' masonry are code and already at their new amounts; only a value still at its old default is changed, so
 * a value the player set in the Goods editor is kept.
 */
export function migrateBulkBuildingValues(): boolean {
  let changed = false;
  for (const good of getGoods()) {
    const repricing = BULK_BUILDING_REPRICING[good.name];
    if (!repricing || good.value !== repricing[0]) continue;
    good.value = repricing[1];
    changed = true;
  }
  return changed;
}

export const COPPER_CHARCOAL_REPRICING: Readonly<Record<string, readonly [before: number, after: number]>> = {
  "Copper Ingot": [8.5, 35.2],
  Bronze: [10, 40.9]
};

/**
 * Applies COPPER_CHARCOAL_REPRICING to a saved catalogue whose Charcoal is no longer at its old value. Only a value
 * still at its old default is changed, so a value the player set in the Goods editor is kept.
 */
export function migrateCopperCharcoalValues(): boolean {
  if (hasLegacyCharcoalValue()) return false;
  let changed = false;
  for (const good of getGoods()) {
    const repricing = COPPER_CHARCOAL_REPRICING[good.name];
    if (!repricing || good.value !== repricing[0]) continue;
    good.value = repricing[1];
    changed = true;
  }
  return changed;
}

const LEGACY_METAL_NAMES = ["Iron", "Copper", "Tin", "Lead", "Silver", "Gold"] as const;
type LegacyMetalName = (typeof LEGACY_METAL_NAMES)[number];

const LEGACY_INGOT_PROPERTIES: Record<LegacyMetalName, Pick<Good, "tags" | "warEconomyType">> = {
  Iron: { tags: ["ingot", "metal", "military"], warEconomyType: "strategic" },
  Copper: { tags: ["ingot", "metal"], warEconomyType: "strategic" },
  Tin: { tags: ["ingot", "metal"], warEconomyType: "strategic" },
  Lead: { tags: ["ingot", "metal", "military", "construction"], warEconomyType: "strategic" },
  Silver: { tags: ["ingot", "metal", "luxury"], warEconomyType: "luxury" },
  Gold: { tags: ["ingot", "metal", "luxury"], warEconomyType: "luxury" }
};

/**
 * Upgrades pre-Phase-A catalogues in place. Existing metal stock keeps its Good id but becomes
 * Ore; the newly appended Ingot starts with no stock. This deliberately avoids creating wealth
 * during migration and lets the Phase-B smelter become the sole source of Ingots.
 */
export function migrateLegacyOreIngotGoods(): boolean {
  const goods = getGoods();
  const legacyMetals = goods.filter(good => (LEGACY_METAL_NAMES as readonly string[]).includes(good.name));
  if (!legacyMetals.length) return false;

  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  const ingotIdByLegacyGoodId = new Map<number, number>();

  for (const ore of legacyMetals) {
    const legacyName = ore.name as LegacyMetalName;
    const ingotId = nextId++;
    const ingotProperties = LEGACY_INGOT_PROPERTIES[legacyName];
    const ingotValue = ore.value;

    ingotIdByLegacyGoodId.set(ore.i, ingotId);
    ore.name = `${legacyName} Ore`;
    ore.tags = ["ore", "mineral"];
    ore.tradeHeading = catalogTradeHeading(ore.name);
    ore.warEconomyType = undefined;
    ore.value = ingotValue / 2;
    ore.chance = 0;
    ore.trade = getDefaultGoodTradeProfile(ore);
    delete ore.distribution;
    delete ore.biomeOutput;
    delete ore.biomeOutputByTag;
    delete ore.demandCoverage;

    const ingot: Good = {
      i: ingotId,
      name: `${legacyName} Ingot`,
      tags: [...ingotProperties.tags],
      tradeHeading: catalogTradeHeading(`${legacyName} Ingot`),
      warEconomyType: ingotProperties.warEconomyType,
      icon: ore.icon,
      color: ore.color,
      value: ingotValue,
      chance: 0,
      unit: ore.unit
    };
    ingot.trade = getDefaultGoodTradeProfile(ingot);
    ingot.cargo = getDefaultGoodCargoProfile(ingot);
    if (legacyName === "Lead") ingot.demandCoverage = { construction: 0.3 };
    goods.push(ingot);
  }

  for (const good of goods) {
    if (!good.recipes) continue;
    good.recipes = good.recipes.map(recipe => {
      const migratedRecipe: Record<number, number> = {};
      for (const [rawGoodId, amount] of Object.entries(recipe)) {
        const goodId = Number(rawGoodId);
        migratedRecipe[ingotIdByLegacyGoodId.get(goodId) ?? goodId] = amount;
      }
      return migratedRecipe;
    });
  }

  return true;
}

/** Appends the priced medieval pieces (medievalArmourContracts.ts) to a catalogue that was saved before them. */
export function migrateMedievalArmourGoods(): boolean {
  return appendShippedGoods(MEDIEVAL_ARMOUR_GOOD_NAMES);
}

/**
 * Brings a saved catalogue to docs/plan/ship-value.md §6.6. The yards now draw Nails, so a
 * catalogue saved before it gets the good. A ship good still at its value of eight a build point
 * takes the value of her materials and shipwrights. Sails still at the 1 t set of value 50 become
 * the 200 kg set: value 10, the shipped recipes on this save's ids, and five times the sets in
 * every market at a fifth of the price, so a market's sails keep their worth. Cargo under way and
 * orders keep their figures; they are a few sets.
 */
export function migrateShipValue(): boolean {
  let changed = appendShippedGoods(["Nails"]);
  const goods = getGoods();
  for (const [name, legacyValue] of Object.entries(LEGACY_SHIP_GOOD_VALUES)) {
    const ship = goods.find(good => good.name === name);
    const shipped = Goods.getDefaultGood(name);
    if (!ship || !shipped || ship.value !== legacyValue) continue;
    ship.value = shipped.value;
    changed = true;
  }
  const sails = goods.find(good => good.name === "Sails");
  if (!sails || sails.value !== LEGACY_SAILS_SET_VALUE) return changed;
  sails.value = SAILS_SET_VALUE;
  const cloth = goods.find(good => good.name === "Cloth");
  const linen = goods.find(good => good.name === "Linen");
  const recipes: Record<number, number>[] = [];
  if (cloth) recipes.push({ [cloth.i]: SAILS_CLOTH_LOTS_PER_SET });
  if (linen) recipes.push({ [linen.i]: 1 });
  if (recipes.length) sails.recipes = recipes;
  for (const market of getMarkets()) {
    const row = market.goods[sails.i];
    if (!row) continue;
    setStock(row, sails.i, rn(row.stock * SAILS_SETS_PER_LEGACY_SET, 4), "load.unitMigration");
    row.price = rn(row.price / SAILS_SETS_PER_LEGACY_SET, 4);
  }
  return true;
}

/**
 * Gives a saved catalogue's Clay and White sand the cold lands' shores and rivers (docs/plan/cold-land-clay.md).
 * Only the old default is replaced, so an edited catalogue keeps its own rule. The map's deposits stay where
 * they are; the Goods editor's placement regeneration lays them out by the new rule.
 */
export function migrateColdLandShoreDeposits(): boolean {
  let changed = false;
  for (const good of getGoods()) {
    if (!SHORE_DEPOSIT_GOODS.includes(good.name) || good.distribution !== LEGACY_SHORE_DEPOSIT_DISTRIBUTION) continue;
    good.distribution = SHORE_DEPOSIT_DISTRIBUTION;
    changed = true;
  }
  return changed;
}

/**
 * Removes the Wood recipe and the construction share of a saved catalogue's Ash (docs/plan/wood-ash-potash.md
 * §3): the market's ash comes from the town hearths and from byproducts, and goes to potash and cheese. Only
 * the defaults, old or physical, are removed.
 */
export function migrateHearthAshGoods(): boolean {
  const goods = getGoods();
  const ash = goods.find(good => good.name === "Ash");
  const wood = goods.find(good => good.name === "Wood");
  if (!ash || !wood) return false;
  let changed = false;
  const coverage = ash.demandCoverage;
  if (coverage && Object.keys(coverage).length === 1 && coverage.construction === 0.2) {
    ash.demandCoverage = {};
    changed = true;
  }
  if (!ash.recipes) return changed;
  const retired = [LEGACY_WOOD_RECIPES.Ash?.[0]?.Wood, RETIRED_ASH_WOOD_RECIPE.Wood];
  const onlyWood = ash.recipes.length === 1 && Object.keys(ash.recipes[0]).length === 1;
  const amount = ash.recipes[0]?.[wood.i];
  const isRetired = retired.some(
    entry => entry !== undefined && amount !== undefined && Math.abs(entry - amount) < 1e-9
  );
  if (!onlyWood || !isRetired) return changed;
  delete ash.recipes;
  delete ash.byproducts;
  return true;
}

/** Reprices Peat from its old luxury-like value to fuel at Wood's value per heat. */
export function migratePeatFuelValue(): boolean {
  const peat = getGoods().find(good => good.name === "Peat");
  if (!peat || peat.value !== LEGACY_PEAT_BALE_VALUE) return false;
  peat.value = PEAT_BALE_VALUE;
  return true;
}

/**
 * Tars the hemp rope of catalogues saved before it (docs/plan/town-demand-coverage.md §7): the
 * untouched one-wain hemp and one-bundle reed recipes get the tar, on this save's ids, and the shipped coil value 3
 * becomes 6. A recipe or value a user changed stays.
 */
export function migrateTarredRopes(): boolean {
  const goods = getGoods();
  const ropes = goods.find(good => good.name === "Ropes");
  const hemp = goods.find(good => good.name === "Hemp");
  const tar = goods.find(good => good.name === "Tar");
  const reeds = goods.find(good => good.name === "Reeds");
  if (!ropes?.recipes || !hemp || !tar) return false;
  let changed = false;
  for (const recipe of ropes.recipes) {
    const keys = Object.keys(recipe);
    if (keys.length !== 1) continue;
    if (recipe[hemp.i] === 1) recipe[hemp.i] = ROPE_HEMP_PER_COIL;
    else if (!(reeds && recipe[reeds.i] === 1)) continue;
    recipe[tar.i] = ROPE_TAR_PER_COIL;
    changed = true;
  }
  if (ropes.value === LEGACY_ROPE_VALUE) {
    ropes.value = TARRED_ROPE_VALUE;
    changed = true;
  }
  return changed;
}
