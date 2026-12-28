import { getGoodCellColumn, getGoods, getWorldContext } from "@/extensions/economy/economyContext";
import type { DemandCategory, Good } from "../../goodsGeneratorTypes";
import { BOOTS_HIDES_PER_LOT } from "../../leatherConstants";
import {
  CLOTH_LOTS_PER_FUR_GARMENT,
  CLOTH_LOTS_PER_GARMENT,
  DYE_BAGS_PER_FINE_WOOL_CLOTH,
  DYE_BAGS_PER_WOOL_CLOTH,
  KERMES_BAGS_PER_SCARLET_CLOTH,
  LEGACY_CLOTH_LOTS_PER_FUR_GARMENT,
  LEGACY_CLOTH_LOTS_PER_GARMENT,
  LEGACY_WOOL_LOTS_PER_CLOTH,
  TEXTILE_RECIPES,
  UNDYED_WOOL_GARMENTS,
  WOOL_CLOTH_LOTS_PER_BLANKET_LOT,
  WOOL_LOTS_PER_CLOTH
} from "../../textileRecipeContracts";
import {
  ASH_SACK_VALUE,
  BARILLA_BARRELS_PER_GLASS_LOT,
  BARILLA_BARRELS_PER_SOAP,
  CASTILE_SOAP_VALUE,
  CAUSTIC_SODA_BARRELS_PER_SOFT_SOAP,
  HONEY_BARREL_VALUE,
  INK_BARRELS_PER_BOOK,
  POTASH_BARREL_VALUE,
  POTASH_BARRELS_PER_SOFT_SOAP,
  SCARLET_CLOTH_VALUE,
  SOAP_OIL_BARRELS_PER_BARILLA_SOAP,
  SODA_ASH_BARRELS_PER_CASTILE_SOAP,
  SOFT_SOAP_VALUE,
  TALLOW_BARRELS_PER_SOFT_SOAP,
  UNDYED_WOOL_CLOTH_VALUE,
  UNDYED_WOOL_GARMENTS_VALUE,
  UNTAXED_SALT_BAG_VALUE
} from "../goodsCatalogConstants";
import { Goods } from "../goodsRegistry";
import { applyValueChanges, migrateLargerUnit } from "./helpers";

/**
 * Adds Barilla to catalogues saved before it and the soda-glass recipe to their Glass, on this save's
 * White sand id (docs/plan/barilla.md). The map's deposits stay as saved; the Goods editor's placement
 * regeneration lays Barilla out. No-op when Barilla is present or Glass or White sand is missing.
 */
export function migrateBarillaGood(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Barilla")) return false;
  const glass = goods.find(good => good.name === "Glass");
  const sand = goods.find(good => good.name === "White sand");
  if (!glass || !sand) return false;

  const barilla = Goods.getDefaultGood("Barilla");
  if (!barilla) throw new Error("Barilla must be present in the shipped goods catalogue");
  barilla.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  goods.push(barilla);
  glass.recipes = [...(glass.recipes ?? []), { [sand.i]: 1, [barilla.i]: BARILLA_BARRELS_PER_GLASS_LOT }];
  return true;
}

/**
 * Adds Castile Soap to catalogues saved before it, its recipes on this save's Oil, Barilla and Soda
 * Ash ids, and takes from Soap the oil and barilla recipe saves of docs/plan/barilla-soap.md gave it:
 * the hard soap is its own good now (docs/plan/castile-soap.md). No-op when Castile Soap is present
 * and Soap has no barilla recipe, or an ingredient is missing.
 */
export function migrateCastileSoapGood(): boolean {
  const goods = getGoods();
  const oil = goods.find(good => good.name === "Oil");
  const barilla = goods.find(good => good.name === "Barilla");
  const sodaAsh = goods.find(good => good.name === "Soda Ash");
  if (!oil || !barilla || !sodaAsh) return false;
  let changed = false;
  const soap = goods.find(good => good.name === "Soap");
  if (soap?.recipes?.some(recipe => barilla.i in recipe)) {
    soap.recipes = soap.recipes.filter(recipe => !(barilla.i in recipe));
    changed = true;
  }
  if (goods.some(good => good.name === "Castile Soap")) return changed;

  const castile = Goods.getDefaultGood("Castile Soap");
  if (!castile) throw new Error("Castile Soap must be present in the shipped goods catalogue");
  castile.i = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  castile.recipes = [
    { [oil.i]: SOAP_OIL_BARRELS_PER_BARILLA_SOAP, [barilla.i]: BARILLA_BARRELS_PER_SOAP },
    { [oil.i]: SOAP_OIL_BARRELS_PER_BARILLA_SOAP, [sodaAsh.i]: SODA_ASH_BARRELS_PER_CASTILE_SOAP }
  ];
  goods.push(castile);
  return true;
}

/**
 * Takes the olive and potash recipe from Soap in catalogues saved before docs/plan/soap-by-period.md
 * §3.2: olive oil soap is the white hard soap, Castile Soap, not the cheap soft soap of fat and lye.
 * No-op when Soap or Olives is missing or Soap has no Olives recipe.
 */
export function migrateOliveSoapRecipe(): boolean {
  const goods = getGoods();
  const olives = goods.find(good => good.name === "Olives");
  const soap = goods.find(good => good.name === "Soap");
  if (!olives || !soap?.recipes?.some(recipe => olives.i in recipe)) return false;
  soap.recipes = soap.recipes.filter(recipe => !(olives.i in recipe));
  return true;
}

/** Bolts of linen in a bale (goods-physical-units.md §24). */
const LINEN_BOLTS_PER_BALE = 10;
/**
 * Moves a saved catalogue's Linen from the 20 kg bolt to the 200 kg bale: the unit changes and
 * the market stock is counted in bales, a tenth of the bolts. The value (6) is kept, so a lot keeps
 * its worth. Cargo already under way and orders keep their figures; they are a few bolts.
 */
export function migrateLinenBale(): boolean {
  return migrateLargerUnit("Linen", "bolt", "bale", LINEN_BOLTS_PER_BALE);
}

/**
 * Base values before and after docs/plan/goods-physical-units.md §21, which prices the goods by
 * weight as it switches their cargo slots: the textiles, whose unit was 5 to 23 times a wain of
 * grain at a price per kilogram below the sources' (the Wool -> Cloth -> Garments chain keeps its
 * margins), the Flour and Bread whose sack and loaf lot cost 14 and 47 times as much per
 * kilogram, and Salt, whose bag cost 23 times as much (§22; since docs/plan/salt-untaxed-value.md
 * to the untaxed value).
 */
export const WEIGHT_REPRICING: Readonly<Record<string, readonly [before: number, after: number]>> = {
  Wool: [2, 13],
  Cloth: [15, 98],
  Garments: [20, 130],
  Flour: [1.5, 0.16],
  Bread: [2, 0.08],
  Salt: [3, UNTAXED_SALT_BAG_VALUE],
  Flax: [1, 0.3],
  Linen: [6, 8],
  Ink: [7, 3.4],
  Beeswax: [5, 9.7],
  Rennet: [4, 40],
  Leather: [6, 0.16],
  Candles: [10, 14],
  Beer: [4, 2.4],
  Wine: [8, 1.28],
  Cider: [4, 2.4],
  Perry: [4.5, 2.5],
  "Pomace Wine": [2, 0.3],
  Apples: [2.2, 0.7],
  Pears: [2.4, 0.8]
};

/**
 * Recipe amounts that follow those prices, before and after §21. A Cloth lot is 4 t and now costs 98,
 * so the small goods keep the cloth cost they had at 15 (Sails and Artworks 1 -> 0.15, Tapestries
 * 2 -> 0.3). The two food legs are set by weight: 0.134 wain of grain for a 50 kg sack of flour (62.5 kg
 * at 80% milled), 0.3 sack of flour for 20 kg of bread.
 */
const WEIGHT_RECIPE_REPRICING: readonly { good: string; input: string; before: number; after: number }[] = [
  { good: "Sails", input: "Cloth", before: 1, after: 0.15 },
  { good: "Artworks", input: "Cloth", before: 1, after: 0.15 },
  { good: "Tapestries", input: "Cloth", before: 2, after: 0.3 },
  { good: "Flour", input: "Grain", before: 1, after: 0.134 },
  { good: "Bread", input: "Flour", before: 1, after: 0.3 },
  { good: "Linen", input: "Flax", before: 1, after: 10 },
  { good: "Garments", input: "Linen", before: 0.75, after: 12 },
  { good: "Ink", input: "Oil", before: 1, after: 0.1 },
  { good: "Ink", input: "Dyes", before: 0.5, after: 0.1 },
  { good: "Books", input: "Ink", before: 0.5, after: INK_BARRELS_PER_BOOK },
  { good: "Artworks", input: "Ink", before: 0.5, after: INK_BARRELS_PER_BOOK },
  { good: "Harnesses", input: "Leather", before: 0.5, after: 20 },
  { good: "Books", input: "Leather", before: 1, after: 0.02 }
];

/** The food a sack of flour and a loaf lot cover, before and after §21: the 50 kg and 20 kg they weigh. */
const WEIGHT_COVERAGE_REPRICING: readonly { good: string; category: DemandCategory; before: number; after: number }[] =
  [
    { good: "Flour", category: "food", before: 0.3, after: 0.1 },
    { good: "Bread", category: "food", before: 1, after: 0.03 }
  ];

/**
 * Base values before and after docs/plan/ale-cask-repricing.md, which brings ale to the sources' price
 * against grain and the cask to its cost. Applied after WEIGHT_REPRICING, so a Beer still at its
 * value before goods-physical-units.md §29 (4) also comes to the new value.
 */
export const ALE_CASK_REPRICING: Readonly<Record<string, readonly [before: number, after: number]>> = {
  Beer: [2.4, 1.5],
  Barrels: [2, 0.1],
  // Honey against grain: 3.9 times per kilogram (docs/plan/honey-forage-lands.md §6).
  Honey: [4, HONEY_BARREL_VALUE],
  // Wood ash and potash against grain (docs/plan/wood-ash-potash.md §3).
  Ash: [1.5, ASH_SACK_VALUE],
  Potash: [3, POTASH_BARREL_VALUE]
};

/**
 * Applies WEIGHT_REPRICING, ALE_CASK_REPRICING, WEIGHT_RECIPE_REPRICING and WEIGHT_COVERAGE_REPRICING to a saved
 * catalogue. Only a value still at its old default and an amount still at its old figure are
 * changed, so what the player set in the Goods editor is kept.
 */
export function migrateWeightRepricing(): boolean {
  const goods = getGoods();
  let changed = false;
  for (const good of goods) {
    for (const repricing of [WEIGHT_REPRICING[good.name], ALE_CASK_REPRICING[good.name]]) {
      if (!repricing || good.value !== repricing[0]) continue;
      good.value = repricing[1];
      changed = true;
    }
  }
  for (const { good: goodName, input, before, after } of WEIGHT_RECIPE_REPRICING) {
    const good = goods.find(candidate => candidate.name === goodName);
    const inputId = goods.find(candidate => candidate.name === input)?.i;
    if (!good?.recipes || inputId === undefined) continue;
    for (const recipe of good.recipes) {
      if (recipe[inputId] !== before) continue;
      recipe[inputId] = after;
      changed = true;
    }
  }
  for (const { good: goodName, category, before, after } of WEIGHT_COVERAGE_REPRICING) {
    const coverage = goods.find(candidate => candidate.name === goodName)?.demandCoverage;
    if (!coverage || coverage[category] !== before) continue;
    coverage[category] = after;
    changed = true;
  }
  return changed;
}

/**
 * Splits a saved catalogue's climate-free Dyes into the field crops Woad and Madder and the gathered Kermes
 * (docs/plan/dyes-lead-pewter-1300.md §2.1). Dyes becomes Woad on the same id, so its stock and the Ink,
 * Artworks and Tapestries recipes stay; its cells are cleared, since woad grows in the fields. Madder is
 * added with an alternative to every woad recipe of the art goods, and Kermes is added without cells: the
 * Goods editor's placement regeneration lays them out.
 */
export function migrateDyeCropGoods(): boolean {
  const goods = getGoods();
  let changed = false;
  const nextId = () => goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  let woad = goods.find(good => good.name === "Woad");
  const dyes = goods.find(good => good.name === "Dyes");
  if (!woad && dyes) {
    const shipped = Goods.getDefaultGood("Woad");
    if (!shipped) throw new Error("Woad must be present in the shipped goods catalogue");
    const { i, recipes } = dyes;
    for (const key of Object.keys(dyes)) delete (dyes as unknown as Record<string, unknown>)[key];
    Object.assign(dyes, shipped, { i, ...(recipes ? { recipes } : {}) });
    const goodColumn = getGoodCellColumn();
    for (const cellId of getWorldContext().pack.cells.i) {
      if (goodColumn[cellId] === i) goodColumn[cellId] = 0;
    }
    woad = dyes;
    changed = true;
  }
  if (woad && !goods.some(good => good.name === "Madder")) {
    const madder = Goods.getDefaultGood("Madder");
    if (!madder) throw new Error("Madder must be present in the shipped goods catalogue");
    madder.i = nextId();
    goods.push(madder);
    for (const name of ["Artworks", "Tapestries"]) {
      const good = goods.find(entry => entry.name === name);
      if (!good?.recipes?.length) continue;
      const withMadder = good.recipes
        .filter(recipe => woad!.i in recipe)
        .map(recipe => {
          const { [woad!.i]: amount, ...rest } = recipe;
          return { ...rest, [madder.i]: amount };
        });
      good.recipes = [...good.recipes, ...withMadder];
    }
    changed = true;
  }
  if (woad && !goods.some(good => good.name === "Kermes")) {
    const kermes = Goods.getDefaultGood("Kermes");
    if (!kermes) throw new Error("Kermes must be present in the shipped goods catalogue");
    kermes.i = nextId();
    goods.push(kermes);
    changed = true;
  }
  return changed;
}

/**
 * Dyes a saved catalogue's wool cloth (docs/plan/dyes-lead-pewter-1300.md §2.2-§2.3): adds Undyed Wool
 * Cloth, Undyed Wool Garments and Scarlet Cloth; gives the ordinary and fine wool cloth a woad and a
 * madder recipe in place of the wool alone, keeping the saved wool amount; and weaves the blankets of the
 * undyed cloth. Recipes edited to anything else are kept. Stocks stay where they are. Runs after
 * migrateDyeCropGoods; no-op without Wool, Woad, Madder and Kermes.
 */
export function migrateDyedWoolClothGoods(): boolean {
  const goods = getGoods();
  const find = (name: string) => goods.find(good => good.name === name);
  const wool = find("Wool");
  const woad = find("Woad");
  const madder = find("Madder");
  const kermes = find("Kermes");
  if (!wool || !woad || !madder || !kermes) return false;
  let changed = false;
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  const add = (name: string, recipes: Record<number, number>[]): Good => {
    const good = Goods.getDefaultGood(name);
    if (!good) throw new Error(`${name} must be present in the shipped goods catalogue`);
    good.i = nextId++;
    good.recipes = recipes;
    goods.push(good);
    changed = true;
    return good;
  };
  // A cloth made of wool alone, by its saved recipes (none counts: an inert cloth gets the defaults).
  const woolOnly = (good: Good | undefined): number | null => {
    if (!good) return null;
    if (!good.recipes?.length) return null;
    const amounts = good.recipes.map(recipe => {
      const entries = Object.entries(recipe);
      return entries.length === 1 && +entries[0][0] === wool.i ? entries[0][1] : NaN;
    });
    return amounts.every(Number.isFinite) && new Set(amounts).size === 1 ? amounts[0] : null;
  };
  const dye = (good: Good | undefined, woolDefault: number, bags: number) => {
    if (!good) return;
    const amount = good.recipes?.length ? woolOnly(good) : woolDefault;
    if (amount === null) return;
    good.recipes = [
      { [wool.i]: amount, [woad.i]: bags },
      { [wool.i]: amount, [madder.i]: bags }
    ];
    changed = true;
  };
  const woolCloth = find("Wool Cloth");
  const savedWool = woolOnly(woolCloth) ?? WOOL_LOTS_PER_CLOTH;
  const undyedCloth = find("Undyed Wool Cloth") ?? add("Undyed Wool Cloth", [{ [wool.i]: savedWool }]);
  if (!find(UNDYED_WOOL_GARMENTS)) add(UNDYED_WOOL_GARMENTS, [{ [undyedCloth.i]: CLOTH_LOTS_PER_GARMENT }]);
  dye(woolCloth, WOOL_LOTS_PER_CLOTH, DYE_BAGS_PER_WOOL_CLOTH);
  const fine = find("Fine Wool Cloth");
  dye(fine, 0.3, DYE_BAGS_PER_FINE_WOOL_CLOTH);
  if (fine && !find("Scarlet Cloth"))
    add("Scarlet Cloth", [{ [fine.i]: 1, [kermes.i]: KERMES_BAGS_PER_SCARLET_CLOTH }]);
  const blankets = find("Wool Blankets");
  const blanketRecipe = blankets?.recipes?.length === 1 ? Object.entries(blankets.recipes[0]) : [];
  if (woolCloth && blanketRecipe.length === 1 && +blanketRecipe[0][0] === woolCloth.i) {
    blankets!.recipes = [{ [undyedCloth.i]: blanketRecipe[0][1] }];
    changed = true;
  }
  return changed;
}

/** Adds quality-separated wool goods and repairs only the complete legacy Cloth recipe set.
 * Saved ids are resolved by name; custom recipes/prices and all existing stocks stay intact.
 */
export function migrateTextileQualityGoods(): boolean {
  const goods = getGoods();
  const added = new Set<string>();
  let nextId = Math.max(0, ...goods.map(good => good.i)) + 1;
  for (const name of ["Fine Wool Cloth", "Fine Wool Garments"]) {
    if (goods.some(good => good.name === name)) continue;
    const good = Goods.getDefaultGood(name)!;
    good.i = nextId++;
    goods.push(good);
    added.add(name);
  }
  const byName = new Map(goods.map(good => [good.name, good]));
  const resolve = (recipe: Record<string, number>): Record<number, number> | null => {
    if (Object.keys(recipe).some(name => !byName.has(name))) return null;
    return Object.fromEntries(Object.entries(recipe).map(([name, amount]) => [byName.get(name)!.i, amount]));
  };
  for (const name of added) {
    const recipes = TEXTILE_RECIPES[name].map(resolve);
    // A partial/custom catalogue may not contain Wool. Keep the new good inert until it does.
    byName.get(name)!.recipes = recipes.filter((recipe): recipe is Record<number, number> => recipe !== null);
  }
  const cloth = byName.get("Cloth");
  const legacyRecipes: Record<string, number>[] = [
    { Wool: 6 },
    { Hemp: 6 },
    { Cotton: 6 },
    { Wool: 6, "Synthetic Dye": 0.1 }
  ];
  const legacy = legacyRecipes.map(resolve);
  const key = (recipes: unknown): string =>
    JSON.stringify(recipes, (_key, value) =>
      value && !Array.isArray(value) && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value
    );
  let changed = added.size > 0;
  if (cloth && !cloth.byproducts && legacy.every(Boolean) && key(cloth.recipes) === key(legacy)) {
    cloth.recipes = TEXTILE_RECIPES.Cloth.map(resolve) as Record<number, number>[];
    changed = true;
  }
  return changed;
}

/** Splits the legacy lighter-linen recipe without reinterpreting existing garment inventories. */
export function migrateLinenGarmentGoods(): boolean {
  const goods = getGoods();
  let changed = false;
  let linenGarments = goods.find(good => good.name === "Linen Garments");
  if (!linenGarments) {
    linenGarments = Goods.getDefaultGood("Linen Garments")!;
    linenGarments.i = Math.max(0, ...goods.map(good => good.i)) + 1;
    const linen = goods.find(good => good.name === "Linen");
    linenGarments.recipes = linen ? [{ [linen.i]: 12 }] : [];
    goods.push(linenGarments);
    changed = true;
  }
  const byName = new Map(goods.map(good => [good.name, good]));
  const resolve = (recipes: Record<string, number>[]): Record<number, number>[] | null => {
    if (recipes.some(recipe => Object.keys(recipe).some(name => !byName.has(name)))) return null;
    return recipes.map(recipe =>
      Object.fromEntries(Object.entries(recipe).map(([name, amount]) => [byName.get(name)!.i, amount]))
    );
  };
  const old = resolve([{ Cloth: 1 }, { Linen: 12 }, { Cloth: 0.5, Furs: 1 }, { Cloth: 1, "Synthetic Dye": 0.15 }]);
  const garments = byName.get("Garments");
  const key = (value: unknown): string =>
    JSON.stringify(value, (_key, entry) =>
      entry && !Array.isArray(entry) && typeof entry === "object"
        ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)))
        : entry
    );
  const next = resolve(TEXTILE_RECIPES.Garments);
  if (garments && !garments.byproducts && old && next && key(garments.recipes) === key(old)) {
    garments.recipes = next;
    changed = true;
  }
  return changed;
}

/**
 * Cloth and Wool Cloth take 4 lots of wool instead of 6 (1.5 kg a kilogram of cloth,
 * docs/analytics/wool-sources-20261117.md). Only recipes still at the old default amount change.
 */
export function migrateWoolClothYield(): boolean {
  const goods = getGoods();
  const wool = goods.find(good => good.name === "Wool");
  if (!wool) return false;
  let changed = false;
  for (const good of goods) {
    if (good.name !== "Cloth" && good.name !== "Wool Cloth") continue;
    for (const recipe of good.recipes ?? []) {
      if (recipe[wool.i] !== LEGACY_WOOL_LOTS_PER_CLOTH) continue;
      recipe[wool.i] = WOOL_LOTS_PER_CLOTH;
      changed = true;
    }
  }
  return changed;
}

/**
 * Values raised so materials and labour at the 1300 wage fit under them (docs/plan/wage-multiple-1300.md
 * §4). Only a good still at its former value is changed; a value the user edited is kept.
 */
export const WAGE_1300_VALUE_CHANGES: Readonly<Record<string, readonly [number, number]>> = {
  Sails: [18, 50],
  "Roman Concrete": [6, 14],
  "Lab Glassware": [14, 27],
  Bullets: [9, 17],
  Harnesses: [10, 15],
  Garments: [130, 180],
  "Wool Garments": [130, 180],
  "Linen Garments": [130, 165],
  "Wool Blankets": [8, 10]
};

export function migrateWage1300Values(): boolean {
  return applyValueChanges(WAGE_1300_VALUE_CHANGES);
}

/**
 * Wool at the price of the wool in c.1300 cheap cloth, and the wool goods at materials and labour
 * under it (docs/plan/wool-chain-prices-1300.md §3). Only a good still at its former value changes.
 */
export const WOOL_1300_VALUE_CHANGES: Readonly<Record<string, readonly [number, number]>> = {
  Wool: [13, 39],
  "Wool Cloth": [98, 215],
  "Wool Garments": [180, 315],
  "Wool Blankets": [10, 18],
  "Fine Wool Cloth": [7, 16],
  "Fine Wool Garments": [12, 21]
};

export function migrateWool1300Values(): boolean {
  return applyValueChanges(WOOL_1300_VALUE_CHANGES);
}

/**
 * The ordinary wardrobe of 1.6 kg of cloth, not 4 (docs/plan/labor-per-good.md §10.15): the cloth its recipes
 * take, and its value less the cloth's at the margin it had. Only a recipe amount or value still at its former
 * default changes; what the user edited is kept.
 */
export const WARDROBE_WEIGHT_VALUE_CHANGES: Readonly<Record<string, readonly [number, number]>> = {
  Garments: [180, 103],
  "Wool Garments": [315, 156],
  [UNDYED_WOOL_GARMENTS]: [282, 143]
};

/**
 * Values at materials plus labour at the 1300 wage, the cost at 85% of the value (docs/plan/labor-per-good.md
 * §10.19): the spinning (§10.1) had put the wool cloth's cost above its value. Only a value still at its former
 * default changes.
 */
export const COST_SHARE_VALUE_CHANGES: Readonly<Record<string, readonly [number, number]>> = {
  "Wool Cloth": [215, 297],
  "Undyed Wool Cloth": [185, UNDYED_WOOL_CLOTH_VALUE],
  "Fine Wool Cloth": [16, 20.6],
  "Scarlet Cloth": [30, SCARLET_CLOTH_VALUE],
  "Wool Garments": [156, 174],
  [UNDYED_WOOL_GARMENTS]: [143, UNDYED_WOOL_GARMENTS_VALUE],
  Garments: [103, 70],
  "Linen Garments": [165, 123],
  "Wool Blankets": [18, 23.1],
  "Fine Wool Garments": [21, 28.2]
};

export function migrateCostShareValues(): boolean {
  return applyValueChanges(COST_SHARE_VALUE_CHANGES);
}

/**
 * Linen and Linen Garments raised toward the price by weight of an English chemise of 1313
 * (docs/analytics/linen-value-1300-20261228.md): Linen 8 -> 18, Linen Garments 123 -> 264.
 * Only values still at their former defaults change.
 */
export const LINEN_1300_VALUE_CHANGES: Readonly<Record<string, readonly [number, number]>> = {
  Linen: [8, 18],
  "Linen Garments": [123, 264]
};

/**
 * Applies LINEN_1300_VALUE_CHANGES and switches Aketon's former default linen recipe
 * (1.5 kg, dearer than the piece at the new value) to coarse common cloth (`Cloth`), keeping any user-edited recipe.
 */
export function migrateLinen1300Values(): boolean {
  let changed = applyValueChanges(LINEN_1300_VALUE_CHANGES);
  const goods = getGoods();
  const aketon = goods.find(good => good.name === "Aketon");
  const linen = goods.find(good => good.name === "Linen");
  const cloth = goods.find(good => good.name === "Cloth");
  const cotton = goods.find(good => good.name === "Cotton");
  if (aketon?.recipes?.length === 1 && linen && cloth && cotton) {
    const recipe = aketon.recipes[0];
    const keys = Object.keys(recipe);
    if (keys.length === 2 && recipe[linen.i] === 0.0075 && recipe[cotton.i] === 0.003) {
      aketon.recipes = [{ [cloth.i]: Math.round((1.5 / 4000) * 1e6) / 1e6, [cotton.i]: 0.003 }];
      changed = true;
    }
  }
  return changed;
}

export function migrateWardrobeWeight(): boolean {
  const goods = getGoods();
  const clothIds = new Set(
    goods.filter(good => ["Cloth", "Wool Cloth", "Undyed Wool Cloth"].includes(good.name)).map(good => good.i)
  );
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  let changed = false;
  for (const good of goods) {
    if (!(good.name in WARDROBE_WEIGHT_VALUE_CHANGES)) continue;
    for (const recipe of good.recipes ?? []) {
      for (const [id, amount] of Object.entries(recipe)) {
        if (!clothIds.has(Number(id))) continue;
        if (near(amount, LEGACY_CLOTH_LOTS_PER_GARMENT)) recipe[Number(id)] = CLOTH_LOTS_PER_GARMENT;
        else if (near(amount, LEGACY_CLOTH_LOTS_PER_FUR_GARMENT)) recipe[Number(id)] = CLOTH_LOTS_PER_FUR_GARMENT;
        else continue;
        changed = true;
      }
    }
  }
  return applyValueChanges(WARDROBE_WEIGHT_VALUE_CHANGES) || changed;
}

/**
 * Livestock at c.1300 English prices (docs/plan/livestock-values-1300.md §3). Only a good still at its
 * former value changes.
 */
export const LIVESTOCK_1300_VALUE_CHANGES: Readonly<Record<string, readonly [number, number]>> = {
  Cattle: [5, 1],
  Sheep: [1, 0.17],
  Pig: [2, 0.5],
  Goats: [3, 0.17],
  Horses: [10, 41]
};

export function migrateLivestock1300Values(): boolean {
  return applyValueChanges(LIVESTOCK_1300_VALUE_CHANGES);
}

/**
 * Soft soap at c.1300 English prices and the white soap at twice it (docs/plan/soap-value-1300.md §3).
 * Only a good still at its former value changes.
 */
export const SOAP_1300_VALUE_CHANGES: Readonly<Record<string, readonly [number, number]>> = {
  Soap: [6, SOFT_SOAP_VALUE],
  "Castile Soap": [12, CASTILE_SOAP_VALUE]
};

const LEGACY_TALLOW_BARRELS_PER_SOFT_SOAP = 1;
const LEGACY_SOFT_SOAP_ALKALI: Readonly<Record<string, readonly [number, number]>> = {
  Potash: [0.3, POTASH_BARRELS_PER_SOFT_SOAP],
  "Caustic Soda": [0.15, CAUSTIC_SODA_BARRELS_PER_SOFT_SOAP]
};

/**
 * Soft soap of half a barrel of tallow, without the live-cow recipe (docs/plan/soap-value-1300.md §3):
 * drops Soap's Cattle recipes, sets a barrel of tallow with its former lye to the new amounts, and
 * moves the soaps' values when they are still the former ones. A recipe the user edited is kept.
 */
export function migrateSoap1300(): boolean {
  const goods = getGoods();
  const soap = goods.find(good => good.name === "Soap");
  let changed = applyValueChanges(SOAP_1300_VALUE_CHANGES);
  if (!soap?.recipes) return changed;
  const cattle = goods.find(good => good.name === "Cattle");
  const tallow = goods.find(good => good.name === "Tallow");
  if (cattle && soap.recipes.some(recipe => cattle.i in recipe)) {
    soap.recipes = soap.recipes.filter(recipe => !(cattle.i in recipe));
    changed = true;
  }
  if (!tallow) return changed;
  for (const [name, [before, after]] of Object.entries(LEGACY_SOFT_SOAP_ALKALI)) {
    const alkali = goods.find(good => good.name === name);
    if (!alkali) continue;
    for (const recipe of soap.recipes) {
      const keys = Object.keys(recipe);
      if (keys.length !== 2 || recipe[tallow.i] !== LEGACY_TALLOW_BARRELS_PER_SOFT_SOAP) continue;
      if (recipe[alkali.i] !== before) continue;
      recipe[tallow.i] = TALLOW_BARRELS_PER_SOFT_SOAP;
      recipe[alkali.i] = after;
      changed = true;
    }
  }
  return changed;
}

/** Appends ordinary wool goods using saved ids; existing recipes, prices and stocks are preserved. */
export function migrateOrdinaryWoolGoods(): boolean {
  const goods = getGoods();
  const added: Good[] = [];
  let nextId = Math.max(0, ...goods.map(good => good.i)) + 1;
  for (const name of ["Wool Cloth", "Wool Garments"]) {
    if (goods.some(good => good.name === name)) continue;
    const good = Goods.getDefaultGood(name)!;
    good.i = nextId++;
    goods.push(good);
    added.push(good);
  }
  const byName = new Map(goods.map(good => [good.name, good]));
  for (const good of added) {
    good.recipes = TEXTILE_RECIPES[good.name]
      .filter(recipe => Object.keys(recipe).every(name => byName.has(name)))
      .map(recipe => Object.fromEntries(Object.entries(recipe).map(([name, amount]) => [byName.get(name)!.i, amount])));
  }
  return added.length > 0;
}

/**
 * Adds the leather goods other than shoes and makes a lot of Boots take two hides
 * (docs/plan/leather-uses.md §4).
 */
export function migrateLeatherGoods(): boolean {
  const goods = getGoods();
  const leather = goods.find(entry => entry.name === "Leather");
  if (!leather) return false;
  let changed = false;
  const boots = goods.find(entry => entry.name === "Boots");
  for (const recipe of boots?.recipes ?? []) {
    if (recipe[leather.i] === 1) {
      recipe[leather.i] = BOOTS_HIDES_PER_LOT;
      changed = true;
    }
  }
  if (!goods.some(entry => entry.name === "Leather Goods")) {
    const good = Goods.getDefaultGood("Leather Goods")!;
    good.i = Math.max(0, ...goods.map(entry => entry.i)) + 1;
    good.recipes = [{ [leather.i]: 1 }];
    goods.push(good);
    changed = true;
  }
  return changed;
}

/**
 * Splits the homes' tallow candles from the wax Candles (docs/plan/candle-split.md): adds Tallow
 * Candles made from Tallow and drops a saved catalogue's Candles recipe of Tallow. Candles stock
 * stays Candles.
 */
export function migrateTallowCandleGoods(): boolean {
  const goods = getGoods();
  const tallow = goods.find(entry => entry.name === "Tallow");
  if (!tallow) return false;
  let changed = false;
  const candles = goods.find(entry => entry.name === "Candles");
  if (candles?.recipes?.some(recipe => tallow.i in recipe)) {
    candles.recipes = candles.recipes.filter(recipe => !(tallow.i in recipe));
    changed = true;
  }
  if (!goods.some(entry => entry.name === "Tallow Candles")) {
    const good = Goods.getDefaultGood("Tallow Candles")!;
    good.i = Math.max(0, ...goods.map(entry => entry.i)) + 1;
    good.recipes = [{ [tallow.i]: 1 }];
    goods.push(good);
    changed = true;
  }
  return changed;
}

/** Adds bedding without reinterpreting existing garment or fabric inventories. */
export function migrateWoolBlanketGoods(): boolean {
  const goods = getGoods();
  if (goods.some(good => good.name === "Wool Blankets")) return false;
  const good = Goods.getDefaultGood("Wool Blankets")!;
  good.i = Math.max(0, ...goods.map(entry => entry.i)) + 1;
  const cloth = goods.find(entry => entry.name === "Wool Cloth");
  // Blankets were first woven of the ordinary cloth; migrateDyedWoolClothGoods moves them to the undyed.
  good.recipes = cloth ? [{ [cloth.i]: WOOL_CLOTH_LOTS_PER_BLANKET_LOT }] : [];
  goods.push(good);
  return true;
}
