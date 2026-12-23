import { byEconomyRegion } from "@/simulation/regionalNeeds";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { GRAIN_LOTS_PER_BEER_LOT } from "./foodLots";
import type { GoodData } from "./goodsGeneratorTypes";
import { JAPAN_CROP_OVERRIDES } from "./japanCrops";
import { withDrinkContainers } from "./returnableContainers";
import { PRESERVED_FISH_ASH, PRESERVED_FISH_WOOD_RECIPE } from "./woodRecipeContracts";

/**
 * What each economy region changes from the goods catalogue (docs/plan/economy-region-profile.md §3.3).
 * GOODS_DATA is the c.1300 European catalogue, so `europe1300` stays empty: another region's prices,
 * recipes and goods go here and never into GOODS_DATA, where they would change every European map.
 */
export interface RegionGoods {
  /** Fields that replace the shared good's, by its name. Each named field is replaced whole. */
  readonly overrides: Readonly<Record<string, Partial<Omit<GoodData, "name">>>>;
  /**
   * Goods only this region has, after the shared ones, so the shared ids stay. Such a row brings its own
   * `trade` and `tradeHeading`; its weight goes in GOOD_MEASURES (goodMeasureCatalog.ts), read by name.
   */
  readonly added: readonly GoodData[];
  /** Shared goods the region neither makes nor wants: in the catalogue, but never enabled (isGoodEnabled). */
  readonly disabled: readonly string[];
}

/**
 * Japan's grain by its worth in rice of the same weight: 1 SP is a wain (465 kg) of brown rice there
 * (economy-calibration-standard-japan.md §2.3). Odawara's barley of 1565-68 cost 0.4-0.59 of rice; the rest
 * are model values, the same as the rice equivalents of staple-crops-japan.md §4.3.
 */
const JAPAN_CROP_VALUES = {
  Rice: 1,
  Barley: 0.5,
  Wheat: 0.6,
  Millet: 0.5,
  Soybeans: 0.8,
  Buckwheat: 0.5
} as const satisfies Record<keyof typeof JAPAN_CROP_OVERRIDES, number>;

const JAPAN_CROPS = Object.fromEntries(
  (Object.keys(JAPAN_CROP_VALUES) as (keyof typeof JAPAN_CROP_VALUES)[]).map(name => [
    name,
    { ...JAPAN_CROP_OVERRIDES[name], value: JAPAN_CROP_VALUES[name] }
  ])
);

/**
 * What Japan of 1500-1550 neither made nor used (docs/plan/unused-goods-japan.md §3). A good that only a few
 * used, or that another stands in for until Japan has its own, stays.
 */
const JAPAN_UNUSED_GOODS: readonly string[] = [
  // No sheep, goats or pigs, no milk, and cattle for the plough, not the table: the missionary Crasset has
  // the Japanese shun beef, pork, mutton and milk, and use cattle in the fields only (Iwamoto 2023, p. 176).
  ...["Sheep", "Goats", "Pig", "Camels", "Elephants", "Ivory", "Meat"],
  ...["Milk", "Rennet", "Cheese", "Smoked Cheese"],
  ...["Wool", "Undyed Wool Cloth", "Undyed Wool Garments", "Wool Cloth", "Wool Garments", "Wool Blankets"],
  ...["Fine Wool Cloth", "Fine Wool Garments", "Scarlet Cloth", "Kermes"],
  // No animal fat for light or soap.
  ...["Tallow", "Tallow Candles", "Soap", "Castile Soap", "Barilla"],
  // Straw sandals on people and horses, made at home.
  ...["Boots", "Horseshoes"],
  // Fruit and drinks of the Mediterranean and of Europe; no bread (`eatsBread` in economyRegionData.ts).
  ...["Grapes", "Raisins", "Wine", "Pomace", "Pomace Wine", "Olives", "Dates", "Figs", "Lemons"],
  ...["Apples", "Cider", "Perry", "Mead", "Flour", "Bread"],
  // The Americas' and the tropics' crops, which came later or never grew there.
  ...["Tobacco", "Potatoes", "Maize", "Cocoa", "Coffee", "Rubber", "Mahogany", "Sugarcane"]
];

export const REGION_GOODS: Readonly<Record<EconomyRegionProfile, RegionGoods>> = {
  europe1300: { overrides: {}, added: [], disabled: [] },
  japanSengoku: {
    overrides: {
      ...JAPAN_CROPS,
      // Sake stands in for ale under the same good until it has its own (docs/plan/staple-crops-japan.md §6.3).
      Beer: { recipes: withDrinkContainers("Beer", { Rice: GRAIN_LOTS_PER_BEER_LOT }) },
      // Salted fish, shellfish and game, but no beef.
      "Preserved food": {
        recipes: [
          { Fish: 1, Salt: 1 },
          { Shellfish: 1, Salt: 1 },
          { Game: 1, Salt: 1 },
          { Fish: 1, Vinegar: 0.5 },
          { Game: 1, Vinegar: 0.5 },
          PRESERVED_FISH_WOOD_RECIPE
        ],
        byproducts: [undefined, undefined, undefined, undefined, undefined, PRESERVED_FISH_ASH]
      }
    },
    added: [],
    disabled: JAPAN_UNUSED_GOODS
  }
};

const getDisabledGoods = byEconomyRegion(region => new Set(REGION_GOODS[region].disabled));

/** Whether the live map's region neither makes nor wants the good. */
export function isGoodDisabledInRegion(name: string): boolean {
  return getDisabledGoods().has(name);
}
