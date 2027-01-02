import { DYE_CROP_PROFILES } from "@/data/perennialCrops";
import { worldContext } from "@/extensions/hostCore";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { byEconomyRegion } from "@/simulation/regionalNeeds";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";
import { getGrainLotsPerBeerLot } from "./foodLots";
import type { GoodData, GoodTradeProfile, TradeScale, TradeTrend } from "./goodsGeneratorTypes";
import { JAPAN_CROP_OVERRIDES } from "./japanCrops";
import { withDrinkContainers } from "./returnableContainers";
import { TEXTILE_RECIPES } from "./textileRecipeContracts";
import { PRESERVED_FISH_ASH, PRESERVED_FISH_WOOD_RECIPE, WOOD_RECIPE_CONTRACTS } from "./woodRecipeContracts";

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
  /** Shared goods that came to the region later: disabled in the periods before the one named. */
  readonly disabledUntil?: Readonly<Record<string, HistoricalPeriod>>;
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
 * Cotton and coarse hemp are the shared Cloth. A tan (750 g) of white hemp cloth cost 22-58 kg of rice in Nara in
 * 1478-83 (3 records): 36 for JAPAN_ADDED's ramie cloth, and cotton no less. The clothes are their cloth and
 * tailoring at the town wage, at 85% of value (docs/plan/clothing-light-sake-japan.md §4.1).
 */
const JAPAN_CLOTH: RegionGoods["overrides"] = {
  Cloth: { value: 410 },
  Garments: { value: 305 },
  // Ships sailed under woven mats: 400 kg of reeds and straw to a 200 kg set of canvas.
  Sails: { recipes: [{ Reeds: 16 }] },
  // Still of ramie, which the value was set with; Europe's went over to Cloth when its Linen was repriced.
  Aketon: { value: 0.25, recipes: [{ "Ramie Cloth": 0.0075, Cotton: 0.003 }] }
};

/**
 * Salt, iron and fuel (docs/plan/salt-iron-fuel-japan.md §3). Iron weighed 3.3 times its price in rice in the 1445
 * toll book of Hyogo (Arai 2000), after 5-9 before 1300 and before 2-3 in Edo times; salt cost 0.23-0.7 of rice by
 * the koku from then to 1566. A tana of firewood, about 1.9 m3, cost a quarter of a koku of rice in Iwate in 1881,
 * the only price found.
 */
const JAPAN_MATERIALS: RegionGoods["overrides"] = {
  Salt: { value: 0.05 },
  "Iron Ore": { value: 1 },
  "Iron Ingot": { value: 7 },
  Wood: { value: 0.4 },
  Charcoal: { value: 0.03 },
  // Nobunaga's rates of 1569: ten ryo of gold for 15 kan of coin, ten of silver for 2; a ryo of about 16.5 g and
  // 2.8 kan to 1 SP (docs/plan/money-nengu-japan.md §2.3).
  "Gold Ingot": { value: 32 },
  "Silver Ingot": { value: 4.3 }
};

/**
 * Saltpeter leached from the old soil under houses (kodoho): 2,274 kg of soil and 341 kg of ash (1 to 6.7 of soil, as
 * the old recipes have it) gave 18.8 kg a house in Nanbu (Nozawa et al. 2020). The wood boils down some 150 L of water
 * a kilogram of saltpeter, at a quarter of its heat (estimate). Priced at its cost (technology-path-japan.md §5.3).
 */
const JAPAN_GUNPOWDER_GOODS: RegionGoods["overrides"] = {
  Saltpeter: { value: 22, recipes: [{ Ash: 363, Wood: 20 }], recipeTechnologies: ["saltpeterProduction"] },
  Gunpowder: { value: 2.5 },
  Bullets: { value: 9 }
};

const trade = (
  weight: TradeScale,
  bulk: TradeScale,
  rarity: TradeScale,
  distancePremium: TradeTrend,
  timeValueTrend: TradeTrend,
  durability: TradeScale,
  lossRisk: TradeScale
): GoodTradeProfile => ({ weight, bulk, rarity, distancePremium, timeValueTrend, durability, lossRisk });

/** The goods only Japan has. Those of `goodRoles` (economyRegionData.ts) do what a shared good does in Europe. */
const JAPAN_ADDED: readonly GoodData[] = [
  {
    name: "Perilla Seed",
    tags: ["crop"],
    icon: "good-flax",
    color: "#7d6b4a",
    value: 1,
    chance: 0,
    unit: "wain",
    tradeHeading: "food",
    // Priced by its stock only with a distribution (markets/priceInitialization.ts); no cell is rich in it.
    distribution: 'biomeTag("arable") || biomeTag("forest")',
    biomeOutputByTag: { arable: 0.2, forest: 0.2 }
  },
  {
    // In Nara a sho cost 2-3 kg of rice in 1486-99 (economy-calibration-standard-japan.md §3.2): 2.45 here.
    name: "Sake",
    tags: ["food", "beverage"],
    icon: "good-beer",
    color: "#e9e4c9",
    value: 5,
    chance: 0,
    unit: "1,000 L sake tun",
    recipes: withDrinkContainers("Sake", { Rice: getGrainLotsPerBeerLot("japanSengoku") }),
    demandCoverage: {},
    tradeHeading: "beverages",
    trade: trade(4, 4, 2, 1, -1, 2, 3)
  },
  {
    // Ramie, with the hemp grown beside it: every farm's plot (the garden fibre settings) and, here, the traded
    // fibre of Echigo and elsewhere, from temperate woods and fields alike.
    name: "Ramie",
    tags: ["clothing"],
    icon: "good-flax",
    color: "#9bb58a",
    value: 0.3,
    chance: 3,
    distribution: 'biomeTag("arable") || biomeTag("forest")',
    unit: "bundle",
    biomeOutputByTag: { arable: 0.25, forest: 0.25 },
    tradeHeading: "textiles",
    trade: trade(3, 4, 2, 0, 0, 3, 2)
  },
  {
    name: "Ramie Cloth",
    warEconomyType: "strategic",
    tags: ["clothing"],
    icon: "good-linen",
    color: "#e8e2d0",
    value: 20,
    chance: 0,
    recipes: TEXTILE_RECIPES["Ramie Cloth"],
    unit: "bale",
    // Priced from the clothes and shrouds made of it, not from a need for household linen Japan had not.
    demandCoverage: {},
    tradeHeading: "textiles",
    trade: trade(2, 3, 3, 2, 0, 3, 2)
  },
  {
    name: "Ramie Garments",
    warEconomyType: "essential",
    tags: ["clothing"],
    icon: "good-garments",
    color: "#cfc4a5",
    value: 330,
    chance: 0,
    recipes: TEXTILE_RECIPES["Ramie Garments"],
    unit: "wardrobe lot",
    demandCoverage: { clothing: 1 },
    tradeHeading: "clothing",
    trade: trade(2, 3, 3, 2, 0, 3, 2)
  },
  {
    // Dyer's knotweed, composted as woad is couched: woad's plot and yield in Japan's rain (model values).
    name: "Indigo",
    tags: ["dye", "perennialCrop"],
    icon: "good-woad",
    color: "#24457a",
    value: 4,
    chance: 0,
    unit: "bag",
    perennialCrop: {
      ...DYE_CROP_PROFILES.Woad,
      temperature: { min: 10, idealMin: 16, idealMax: 28, max: 34 },
      precipitation: { min: 6, idealMin: 9, idealMax: 24, max: 35 }
    },
    tradeHeading: "chemicals",
    trade: trade(3, 3, 2, 1, 0, 3, 2)
  },
  {
    // 100 kg of oil, pressed from 400 kg of perilla: a hand press gave about a quarter of the seed's weight (model
    // value). Rape oil cost 2-4 times rice by the sho in the 1800s (clothing-light-sake-japan.md §4.2).
    name: "Lamp Oil",
    tags: ["ritual"],
    icon: "good-oil",
    color: "#c9a227",
    value: 1.8,
    chance: 0,
    recipes: [{ "Perilla Seed": 0.86 }],
    unit: "barrel",
    demandCoverage: {},
    tradeHeading: "manufactures",
    trade: trade(3, 3, 2, 1, 0, 3, 3)
  },
  {
    // The gun of Tanegashima, Kunitomo and Sakai, a hundred to a lot. 8.5 kan of coin each about 1581, worked out from a
    // levy of the Hojo (Kawato), or 9 koku of rice: 2.9 SP a gun.
    name: "Matchlock",
    ...WOOD_RECIPE_CONTRACTS.Muskets,
    recipeTechnologies: ["highTempFurnace"],
    warEconomyType: "military",
    tags: ["military"],
    icon: "good-musket",
    color: "#c9b18f",
    value: 290,
    chance: 0,
    unit: "piece",
    retailLotSize: 0.01,
    demandCoverage: {},
    tradeHeading: "arms",
    trade: trade(3, 3, 4, 2, 0, 5, 3)
  }
];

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
  ...["Apples", "Cider", "Perry", "Mead", "Honey", "Beeswax", "Flour", "Bread"],
  // Another plant or cloth than Japan's ramie and indigo (JAPAN_ADDED).
  ...["Flax", "Linen", "Linen Garments", "Woad"],
  // The Americas' and the tropics' crops, which came later or never grew there.
  ...["Potatoes", "Maize", "Cocoa", "Coffee", "Rubber", "Mahogany", "Sugarcane"]
];

export const REGION_GOODS: Readonly<Record<EconomyRegionProfile, RegionGoods>> = {
  europe1300: { overrides: {}, added: [], disabled: [] },
  japanSengoku: {
    overrides: {
      ...JAPAN_CROPS,
      Vinegar: { recipes: [{ Rice: 0.4 }] },
      ...JAPAN_CLOTH,
      ...JAPAN_MATERIALS,
      ...JAPAN_GUNPOWDER_GOODS,
      // The Oil good, of olives elsewhere, is perilla oil in barrels of 110 kg.
      Oil: { value: 1.6, demandCoverage: {}, chance: 0, distribution: undefined, recipes: [{ "Perilla Seed": 0.95 }] },
      // Haze-wax candles. Perilla stands in for the haze berries, pressed for a fifth of their weight (19% at a works in
      // Buzen in 1850). The raw wax cost 6-7 kg of rice a kilogram there: 2.7-3 momme of silver a kin, with rice at
      // 111-121 a koku in Osaka (docs/plan/clothing-light-sake-japan.md §4.5).
      Candles: { value: 1.5, recipes: [{ "Perilla Seed": 1.1 }] },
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
    added: JAPAN_ADDED,
    disabled: JAPAN_UNUSED_GOODS,
    // Tobacco came at the end of the 16th century, haze-wax candles spread in the 17th; beer was brewed from the 1870s.
    // Western muskets came in the 1830s-60s.
    disabledUntil: {
      Tobacco: "maritimeEra",
      Candles: "maritimeEra",
      Beer: "industrialChemistryEra",
      Muskets: "steamEra"
    }
  }
};

const getDisabledGoods = byEconomyRegion(region => new Set(REGION_GOODS[region].disabled));

/** Whether the live map's region neither makes nor wants the good, or not yet. */
export function isGoodDisabledInRegion(name: string): boolean {
  if (getDisabledGoods().has(name)) return true;
  const until = REGION_GOODS[getEconomyRegionProfile()].disabledUntil?.[name];
  return (
    until !== undefined && historicalPeriodIndex(worldContext.options?.historicalPeriod) < historicalPeriodIndex(until)
  );
}
