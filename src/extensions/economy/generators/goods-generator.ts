import Alea from "alea";
import { color, shuffler } from "d3";
import { resolveBiomeOutputRate } from "@/data/biomeEconomy";
import { getCoastalHabitatKey, getNearshoreHabitatKey } from "@/data/coastalHabitatCatalog";
import { DYE_CROP_PROFILES, PERENNIAL_CROP_PROFILES } from "@/data/perennialCrops";
import { STAPLE_CROP_PROFILES } from "@/data/stapleCrops";
import {
  getGoodCellColumn,
  getGoods,
  getMarkets,
  getWorldContext,
  setGoodCellColumn,
  setGoods
} from "@/extensions/economy/economyContext";
import {
  type PackedGraph,
  SHIP_CLASS_DEFINITIONS,
  SHIPBUILDING_MATERIAL_IDS,
  SHIPWRIGHT_WAGE_MULTIPLE,
  type ShipbuildingMaterialId
} from "@/extensions/hostTypes";
import { rn, TIME } from "@/extensions/hostUtils";
import {
  followsTechnologyPath,
  getPeriodStartStage,
  getTechnologyProgressEntries
} from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast, type TechnologyStage } from "@/generators/technologyTypes";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { DEFAULT_MARKET_SETTINGS } from "@/simulation/marketSettings";
import { byEconomyRegion } from "@/simulation/regionalNeeds";
import { goodInRole } from "@/simulation/regionGoodRoles";
import type { BiomeTag } from "@/types/biome";
import { DEFAULT_ECONOMY_REGION_PROFILE, type EconomyRegionProfile } from "@/types/economyRegion";
import { GROSS_FOOD_NEED } from "./foodConstants";
import {
  GRAPES_LOTS_PER_RAISINS_LOT,
  GRAPES_LOTS_PER_WINE_LOT,
  getDairyTargets,
  getGrapeTargets,
  getOrchardTargets,
  HONEY_BARRELS_PER_MEAD_LOT,
  KILOGRAMS_PER_ORCHARD_FRUIT_LOT,
  MILK_LOTS_PER_CHEESE_LOT,
  ORCHARD_FRUIT_LOTS_PER_DRIED_LOT,
  ORCHARD_FRUIT_LOTS_PER_DRINK_LOT,
  POMACE_SHARE_OF_PRESSED_GRAPE_MASS
} from "./foodLots";
import { measuredCargoSlotsPerUnit } from "./goodCargoMeasure";
import {
  DEMAND_PRIORITY,
  type DemandCategory,
  type Good,
  type GoodData,
  type GoodTradeProfile,
  type TradeScale,
  type TradeTrend
} from "./goodsGeneratorTypes";
import {
  GUNPOWDER_CHARCOAL_PER_BARREL,
  GUNPOWDER_SALTPETER_PER_BARREL,
  GUNPOWDER_SULFUR_PER_BARREL
} from "./gunpowderRecipe";
import { BOOTS_HIDES_PER_LOT } from "./leatherConstants";
import { MEDIEVAL_ARMOUR_GOOD_NAMES, MEDIEVAL_ARMOUR_GOODS, MEDIEVAL_ARMOUR_PIECES } from "./medievalArmourContracts";
import { isGoodDisabledInRegion, REGION_GOODS } from "./regionGoods";
import { RENNET_BARRELS_PER_CHEESE_LOT } from "./rennet";
import {
  DRINK_CONTAINER_CHOICES,
  getContainerReplacementPerLot,
  type ReturnableDrink,
  withDrinkContainers
} from "./returnableContainers";
import { setStock } from "./stockMoves";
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
} from "./textileRecipeContracts";
import { getDefaultGoodCargoProfile } from "./tradeCargo";
import { catalogTradeHeading } from "./tradeHeadings";
import {
  CHARCOAL_WOOD_PER_LOT,
  LEGACY_WOOD_RECIPES,
  POTASH_ASH_SACKS_PER_BARREL,
  PRESERVED_FISH_ASH,
  PRESERVED_FISH_WOOD_RECIPE,
  RETIRED_ASH_WOOD_RECIPE,
  WOOD_RECIPE_CONTRACTS
} from "./woodRecipeContracts";

/** Raw, un-refrigerated foods introduced before the `freshFood` catalogue tag existed. */
const FRESH_FOOD_GOOD_NAMES = new Set(["Fish", "Game", "Milk", "Shellfish", "Grapes"]);
const LEGACY_FRESH_FOOD_PROFILES: Readonly<Record<string, NonNullable<Good["freshFood"]>>> = {
  Fish: { householdDemandPerPopulationMonth: 0.25, preservationLaborPerUnit: 0.08 },
  Game: { householdDemandPerPopulationMonth: 0.2, preservationLaborPerUnit: 0.1 },
  Milk: {
    householdDemandPerPopulationMonth: getDairyTargets("europe1300").freshMilkLitersPerPersonYear / 12,
    householdDemandReferencePeoplePerPoint: 1000,
    maxFreshHouseholdShare: 0.05,
    preservationLaborPerUnit: 0.08
  },
  Shellfish: { householdDemandPerPopulationMonth: 0.15, preservationLaborPerUnit: 0.1 },
  Grapes: {
    householdDemandPerPopulationMonth: getGrapeTargets("europe1300").freshKilogramsPerPersonYear / 12,
    preservationLaborPerUnit: 0.06
  }
};
const LEGACY_PRESERVED_FOOD_NAMES = new Set(["Cheese", "Raisins", "Preserved food", "Stockfish"]);

/** Compatibility fallback for active legacy maps that have not been reloaded for tag migration. */
export function isFreshFoodGood(good: Pick<Good, "name" | "tags">): boolean {
  return good.tags.includes("freshFood") || FRESH_FOOD_GOOD_NAMES.has(good.name);
}

/** New catalogues declare this inline; the name fallback keeps existing saved maps compatible. */
export function getFreshFoodProfile(good: Pick<Good, "name" | "freshFood">): Good["freshFood"] | null {
  const profile = good.freshFood ?? LEGACY_FRESH_FOOD_PROFILES[good.name] ?? null;
  // Old standard Milk catalogues omitted their fixed 1,000-person reference basis.
  // Keep explicitly authored custom map-point rates unchanged.
  if (
    good.name === "Milk" &&
    profile &&
    profile.householdDemandReferencePeoplePerPoint === undefined &&
    profile.householdDemandPerPopulationMonth === getDairyTargets("europe1300").freshMilkLitersPerPersonYear / 12
  ) {
    return { ...profile, householdDemandReferencePeoplePerPoint: 1000 };
  }
  return profile;
}

/** Source-side demand in market units, respecting an explicitly declared population basis. */
export function getCellFreshFoodHouseholdDemand(
  good: Pick<Good, "name" | "freshFood">,
  populationPoints: number,
  populationRate: number
): number {
  const profile = getFreshFoodProfile(good);
  if (!profile) return 0;
  const demand = Math.max(0, populationPoints) * profile.householdDemandPerPopulationMonth;
  const reference = profile.householdDemandReferencePeoplePerPoint;
  if (reference === undefined) return demand;
  if (!(reference > 0) || !Number.isFinite(reference)) throw new Error("Invalid household demand population reference");
  return demand * (Math.max(1, populationRate || 1) / reference);
}

/** Shelf-stable outputs that may leave the source cell after its local reserve is filled. */
export function isPreservedFoodGood(good: Pick<Good, "name" | "tags">): boolean {
  return good.tags.includes("preservedFood") || LEGACY_PRESERVED_FOOD_NAMES.has(good.name);
}

export type {
  CropKind,
  CropProfile,
  DemandCategory,
  Good,
  GoodTradeProfile,
  SoilType,
  WarEconomyType
} from "./goodsGeneratorTypes";
export { DEMAND_PRIORITY } from "./goodsGeneratorTypes";

export const DEMAND_TARGET_FACTORS: Record<DemandCategory, number> = {
  food: 0.2,
  utilities: 0.15,
  // One complete common wardrobe is replaced every four years. Production cycles are monthly,
  // so one normalized population lot requires 1 / (4 * 12) garment lots per cycle.
  clothing: 1 / 48,
  construction: 0.1,
  military: 0.08,
  hunting: 0.05,
  luxury: 0.07
};
export const DEMAND_CATEGORY_ICONS: Record<DemandCategory, string> = {
  food: "🍖",
  utilities: "🛠️",
  clothing: "🧥",
  construction: "🧱",
  military: "🛡️",
  hunting: "🎯",
  luxury: "💎"
};

export function getDemandTargets(population: number): number[] {
  return DEMAND_PRIORITY.map(category => population * DEMAND_TARGET_FACTORS[category]);
}

const GUNPOWDER_ERA_GOODS = new Set(["sulfur", "gunpowder", "artillery", "bullets", "muskets", "matchlock"]);
/** The gunpowder-era goods nobody makes or wants until guns are used; sulfur was dug and shipped long before. */
const isGunGood = (good: Pick<Good, "name">) => isGunpowderEraGood(good) && good.name !== "Sulfur";

/** The Goods the gunpowder-era setting (`gunpowderEraEnabled`) switches on and off. */
const gunpowderEraByName = new Map<string, boolean>();
export function isGunpowderEraGood(good: Pick<Good, "name">): boolean {
  // Called per good on every isGoodEnabled check; remember each name instead of lower-casing it each time.
  let result = gunpowderEraByName.get(good.name);
  if (result === undefined) {
    result = GUNPOWDER_ERA_GOODS.has(good.name.toLowerCase());
    gunpowderEraByName.set(good.name, result);
  }
  return result;
}

/**
 * `isGoodEnabled()` is one of the hottest functions in the economy extension (called per
 * good per market across production/market/diagnostics loops). Scanning every technology
 * progress entry on each call is O(states x technologies) and dominates once tech-gated goods
 * are in play. `tech.progress` is only ever reassigned to a new array reference in
 * `settleTechnologyAnnual()` (self-gated to once per simulated year), so a Set rebuilt only
 * when that reference changes — mirroring `_marketByIdCache` in economyContext.ts — keeps
 * lookups O(1) without risking staleness.
 */
let _worldKnownTechnologyCache: {
  source: ReturnType<typeof getTechnologyProgressEntries>;
  byMinimum: Map<TechnologyStage, Set<string>>;
} | null = null;

function worldKnowsTechnology(technologyId: string, minimum: TechnologyStage = "demonstrated"): boolean {
  const entries = getTechnologyProgressEntries();
  if (!_worldKnownTechnologyCache || _worldKnownTechnologyCache.source !== entries) {
    _worldKnownTechnologyCache = { source: entries, byMinimum: new Map() };
  }
  let known = _worldKnownTechnologyCache.byMinimum.get(minimum);
  if (!known) {
    known = new Set<string>();
    for (const entry of entries) {
      if (isTechnologyStageAtLeast(entry.stage, minimum)) known.add(entry.technologyId);
    }
    _worldKnownTechnologyCache.byMinimum.set(minimum, known);
  }
  return known.has(technologyId);
}

/** Goods whose supply is a mine or a furnace rather than a cell distribution or a recipe. */
export function isMineOrFurnaceGood(good: Pick<Good, "tags">): boolean {
  return good.tags.some(tag => tag === "ore" || tag === "ingot" || tag === "mineral");
}

/** Returns whether a good is available under the current world's economy region, era and technology settings. */
export function isGoodEnabled(good: Pick<Good, "name" | "requiredTechnology">): boolean {
  if (isGunpowderEraGood(good) && getWorldContext().options.gunpowderEraEnabled === false) {
    return false;
  }
  if (isGoodDisabledInRegion(good.name)) return false;
  // Where the region has its own course of technology, the period does not tell whether guns have come.
  if (isGunGood(good) && followsTechnologyPath() && !worldKnowsTechnology("massFirearms")) return false;
  if (good.requiredTechnology && !worldKnowsTechnology(good.requiredTechnology, "demonstrated")) return false;
  return true;
}

/**
 * One-time value multiplier applied to the gunpowder-chain Goods (GUNPOWDER_ERA_GOODS) when the
 * default catalogue is (re)built for a new map — see Goods.restoreDefaults(). GOODS_DATA's own
 * values are calibrated for "ageOfExploration" (the default historicalPeriod — see its doc
 * comment in optionsState.ts): standardized casting and an established saltpeter/sulfur trade
 * had brought unit costs down from their earlier, hand-forged/artisanal era. gunpowderEraEnabled
 * and historicalPeriod are independent settings (AGENTS.md), so a map can legitimately field
 * firearms in an earlier period; when it does, this treats them as a scarcer, less mature
 * technology commanding a price premium instead of silently reusing Age-of-Exploration prices.
 */
type HistoricalPeriod = NonNullable<ReturnType<typeof getWorldContext>["options"]["historicalPeriod"]>;

const GUNPOWDER_ERA_PRICE_MULTIPLIER: Readonly<Record<HistoricalPeriod, number>> = {
  // Antiquity: a gunpowder world this early is an even rarer curiosity than in earlyMedieval.
  classicalAntiquity: 2.6,
  lateAntiquity: 2.4,
  earlyMedieval: 2.2,
  highMedieval: 1.8,
  lateMedieval: 1.3,
  ageOfExploration: 1,
  // Era 3-8: strictly later than ageOfExploration (technologyProgress.ts's
  // HISTORICAL_PERIOD_FRONTIER_ERA), so gunpowder is at least as mature/cheap as it is there.
  maritimeEra: 1,
  preIndustrialEra: 1,
  steamEra: 1,
  industrialChemistryEra: 1,
  petroleumEra: 1,
  rocketryEra: 1
};

/** On a map with its own course of technology: what guns cost over their later price while they are new (model values). */
const NEW_GUN_PRICE_MULTIPLIER: Readonly<Record<TechnologyStage, number>> = {
  locked: 2,
  known: 2,
  demonstrated: 1.5,
  adopted: 1,
  diffused: 1
};

/** Mutates `goods` in place, scaling GUNPOWDER_ERA_GOODS values by the current historicalPeriod. */
function applyHistoricalPeriodPricing(goods: Good[]): void {
  const period = getWorldContext().options.historicalPeriod ?? "ageOfExploration";
  const ownPath = followsTechnologyPath();
  const multiplier = ownPath
    ? NEW_GUN_PRICE_MULTIPLIER[getPeriodStartStage("massFirearms")]
    : (GUNPOWDER_ERA_PRICE_MULTIPLIER[period] ?? 1);
  if (multiplier === 1) return;
  for (const good of goods) {
    if (!(ownPath ? isGunGood(good) : isGunpowderEraGood(good))) continue;
    good.value = rn(good.value * multiplier, 2);
  }
}

/** Whole-kiln material contract; no independently recovered ash from carbonization. */
const CHARCOAL_WOOD_PER_UNIT = CHARCOAL_WOOD_PER_LOT;
const POTASH_ASH_PER_UNIT = POTASH_ASH_SACKS_PER_BARREL;
/**
 * A 50 kg sack of wood ash at 0.09 times the grain price per kilogram: Jefferson's 9 cents a bushel
 * (some 21 kg) in 1795, with wheat at about $1.33 a bushel. It was 1.5, 15 times grain
 * (docs/plan/wood-ash-potash.md §2, §3).
 */
export const ASH_SACK_VALUE = 0.012;
/**
 * A 120 L barrel of potash at 3 times the grain price per kilogram: pearl ash at £40 a ton in England
 * in 1795 (Jefferson) against wheat at 43 to 78 s a quarter, and potash at $200 to $300 a ton in the
 * United States in 1790-1804. The ash of a barrel costs a third of it, as in Jefferson's figures; the
 * rest is the leaching, the boiling and its fuel. It was 3.
 */
export const POTASH_BARREL_VALUE = 0.9;
/** Pomace a 200 L wine cask's pressing leaves. */
const WINE_POMACE_LOTS_PER_CASK = GRAPES_LOTS_PER_WINE_LOT * POMACE_SHARE_OF_PRESSED_GRAPE_MASS;
/** A tun (1,000 L) of cider or perry uses about 1.5 t of pressed orchard fruit. */
const ORCHARD_FRUIT_LOTS_PER_FERMENTED_CASK = ORCHARD_FRUIT_LOTS_PER_DRINK_LOT;
/** Grain in a tun (1,000 L) of ale: some 465 kg of malt, a wain (goods-physical-units.md §29). */
const GRAIN_WAINS_PER_ALE_CASK = 1;
/** The forest-only honey of catalogues saved before docs/plan/honey-forage-lands.md. */
const LEGACY_HONEY_FOREST_OUTPUT = 0.04;
const LEGACY_HONEY_DISTRIBUTION = 'biomeTag("forest")';
/**
 * Honey barrels (168 kg) a month per 1,000 rural people where bees forage: about 1.5 kg a head a year with
 * the Generic culture's 1.2. Galicia kept some 366,000 hives for 1.3 million people in the 1750s (0.28 a
 * head), and a skep gave about 5.5 kg net a year (Crane; honey-forage-lands.md §2).
 */
const HONEY_HARVEST_PER_THOUSAND = 0.6;
/**
 * A third of that in the Mediterranean scrub and on farmland without forest or grass: Roussillon kept 0.11
 * hives a head in 1856 at 4 to 8 kg, Murcia's dry lands fewer and smaller ones (Lemeunier 2011). Spanish
 * honey came from the uncultivated saltus, least of all from the irrigated huertas. A biome takes its best
 * tag, so the Mediterranean's `arable` must not stand above its `scrub`.
 */
const HONEY_SCRUB_HARVEST_PER_THOUSAND = 0.2;
const HONEY_OUTPUT_BY_TAG: Readonly<Partial<Record<BiomeTag, number>>> = {
  forest: HONEY_HARVEST_PER_THOUSAND,
  grassland: HONEY_HARVEST_PER_THOUSAND,
  scrub: HONEY_SCRUB_HARVEST_PER_THOUSAND,
  arable: HONEY_SCRUB_HARVEST_PER_THOUSAND
};
/**
 * A 168 kg barrel at 3.9 times the grain price per kilogram: honey at about 7d a gallon in England around
 * 1350, the price of butter, with wheat at 6s a quarter (Rogers, after Allsop and Brand Miller 1996). It was 4.
 */
const HONEY_BARREL_VALUE = 1.5;
/**
 * Three times ale by the litre. Mead sold at 25 kopecks a bucket against beer's 8 in Vologda in
 * 1626 and 20 against 10 in Mozhaisk (Liseitsev 2020); in Lublin in 1595-1601 at 4-5 grosze a
 * garniec, against 0.67 for Krakow's ordinary beer and 1.5 for its March beer. The honey of a tun
 * costs 2.5 at its value (docs/plan/mead.md §2, §3).
 */
const MEAD_TUN_VALUE = 4.5;
/**
 * Undyed cloth and clothes, and scarlet: materials plus labour at the 1300 wage, the cost at 85% of the value
 * (docs/plan/labor-per-good.md §10.19). Were 185, 143 and 30: the dyed ones' values less the woad, and the
 * scarlet with its kermes at about 36% (docs/plan/dyes-lead-pewter-1300.md §2.2), before the spinning was
 * counted in the cloth's labour (labor-per-good.md §10.1).
 */
export const UNDYED_WOOL_CLOTH_VALUE = 266;
export const UNDYED_WOOL_GARMENTS_VALUE = 158;
export const SCARLET_CLOTH_VALUE = 41;
/** Pewter: a 100 kg lot of 80 kg of tin and 20 kg of lead (ingots are tonnes); model value. */
export const PEWTER_TIN_PER_LOT = 0.08;
export const PEWTER_LEAD_PER_LOT = 0.02;
export const PEWTER_LOT_VALUE = 3.7;
/** The climate-free distribution of the Dyes good that Woad, Madder and Kermes replace. */
export const LEGACY_DYES_DISTRIBUTION = "shore(-1) || minHabitability(1)";
/** 60 kg bags, model values (docs/plan/dyes-lead-pewter-1300.md §2.1). */
export const WOAD_BAG_VALUE = 4;
export const MADDER_BAG_VALUE = 7;
export const KERMES_BAG_VALUE = 60;
/** The kermes oak of the warm Mediterranean scrub and garrigue. */
const KERMES_DISTRIBUTION = 'biomeTag("scrub") && minTemp(13)';
const HONEY_DISTRIBUTION = 'biomeTag("forest") || biomeTag("grassland") || biomeTag("scrub") || biomeTag("arable")';
/** Clay and White sand of catalogues saved before docs/plan/cold-land-clay.md: only on warm shores and rivers. */
const LEGACY_SHORE_DEPOSIT_DISTRIBUTION = "minTemp(8) && (shore(1) || river())";
/**
 * Clay and White sand on any shore or river but the treeless cold lands. Glacial and river clays fired
 * the bricks and pots of Novgorod, Turku and Moscow at a mean 5 to 6 degrees; Iceland, without fit clay
 * or fuel, imported its pottery. Forest glass melted stream and lake sand with wood ash in the
 * glasshouses of the Waldviertel, the Thuringian Forest and Smaland (docs/plan/cold-land-clay.md §2).
 * Tundra, alpine tundra and glaciers are cold without forest, wetland or desert.
 */
const SHORE_DEPOSIT_DISTRIBUTION =
  '(shore(1) || river()) && !(biomeTag("cold") && !biomeTag("forest", "wetland", "desert"))';
const SHORE_DEPOSIT_GOODS: readonly string[] = ["Clay", "White sand"];
/**
 * Barilla, the ash of the saltworts (Salsola, Halogeton, Salicornia) burned on warm salt shores: the
 * Levant's and Egypt's ash that Murano melted from 1255, and Alicante's and Cartagena's that Spain
 * shipped to Italy and the north. Narbonne's Salicornia, at about 14 degrees, was the coolest shore
 * of the trade (docs/plan/barilla.md §2).
 */
const BARILLA_DISTRIBUTION =
  'minTemp(14) && (coastalHabitat("tidalFlat", "coastalDune") || shore(1) && biomeTag("dry", "desert", "scrub"))';
/**
 * A 120 L barrel of barilla at half potash's price per kilogram (provisional): kelp sold at about
 * £8 a ton in the 1770s and barilla, with twice its alkali, was dearer still; pearl ash was £40
 * (docs/plan/barilla.md §2.3).
 */
const BARILLA_BARREL_VALUE = 0.45;
/**
 * Barilla for a wain of glass: the alkali of the potash recipe's half barrel. Barilla held about 20%
 * alkali against potash's 65% (Barker 1977), so 0.5 x 65 / 20 = 1.6 barrels.
 */
export const BARILLA_BARRELS_PER_GLASS_LOT = 1.6;
/**
 * Hard soap of the oil and soda countries for a 120 kg barrel of soap. Marseille boiled a charge of
 * about 315 livres of oil with 200 livres of Alicante soda (Encyclopedie, "Savon"), and the edict of
 * 1688 asked five livres of soap from three of oil: 72 kg of oil (0.65 barrel) and 46 kg of barilla
 * (0.38 barrel) to the barrel (docs/plan/barilla-soap.md).
 */
export const SOAP_OIL_BARRELS_PER_BARILLA_SOAP = 0.65;
export const BARILLA_BARRELS_PER_SOAP = 0.38;
/**
 * The same soap from the soda of the alkali works, as Marseille boiled it after the barilla: the
 * 14 kg of soda in 46 kg of barilla, about an eighth of a 120 kg barrel (glass takes a barrel of soda
 * ash for 3.2 of barilla).
 */
export const SODA_ASH_BARRELS_PER_CASTILE_SOAP = 0.12;
/**
 * A 120 kg barrel of soft soap at c.1300 English prices: under 1d the pound in nine entries of 1282-97,
 * mostly Kent (Rogers, *History of Agriculture and Prices* i, p.467), about 8 kg of wheat a kilogram at
 * 0.265 d/kg, so 120 x 8 / 465 = 2.06 (docs/plan/soap-value-1300.md §2).
 */
const SOFT_SOAP_VALUE = 2;
/**
 * Tallow and lye in a barrel of soft soap. The soft soap of potash holds much water, so about 45% of
 * it is fat: 54 kg, half a 108 kg barrel of tallow (a model value). The lye is in the same ratio to the
 * fat as before, 0.3 barrel of potash or 0.15 of caustic soda to a barrel of tallow, the caustic
 * soda trimmed to the alkali the fat takes (docs/plan/soap-value-1300.md §3).
 */
export const TALLOW_BARRELS_PER_SOFT_SOAP = 0.5;
export const POTASH_BARRELS_PER_SOFT_SOAP = 0.15;
export const CAUSTIC_SODA_BARRELS_PER_SOFT_SOAP = 0.06;
/**
 * The white hard soap of olive oil and soda is worth twice the black soft soap of potash: a livre of
 * white soap 2.5 sols and of black soap 1.25 sols in Saintonge about 1778 (docs/plan/castile-soap.md
 * §2), twice SOFT_SOAP_VALUE (docs/plan/soap-value-1300.md §3). It falls in the fine luxury tier,
 * which buys it apart from Soap.
 */
const CASTILE_SOAP_VALUE = 4;
/** Pressed grape pomace in one 200 L cask of pomace wine: 120 kg, a tenth of a lot, with water (§29). */
const POMACE_LOTS_PER_POMACE_WINE_CASK = 0.12;

/** Ink in a book or an artwork: the half litre it took of the 1 L bottle, in 120 L barrels. */
const INK_BARRELS_PER_BOOK = 0.5 / 120;

/** Value of a 200 kg Peat bale: Wood's value (1 per 6,500 kg pile) for the same heat. */
const PEAT_BALE_VALUE = 0.03;
const LEGACY_PEAT_BALE_VALUE = 2;
/** Salt's base value per 60 kg bag before and after docs/plan/salt-untaxed-value.md (0.08 was its first V1 step). */
const TAXED_SALT_BAG_VALUES: readonly number[] = [0.45, 0.08];
export const UNTAXED_SALT_BAG_VALUE = 0.04;

/** Value of a wain of fresh Meat: 2.5 times grain's value per kilogram. */
export const MEAT_WAIN_VALUE = 2.5;

/**
 * Hemp cordage is tarred (docs/plan/town-demand-coverage.md §7): the yarn is drawn through hot tar
 * and keeps about a quarter of its weight of it (Encyclopaedia Britannica 1902, "Rope"). A 450 kg
 * coil is then 360 kg of hemp (0.8 of a 465 kg wain, with the spinning waste) and 90 kg of tar
 * (0.6 of a 144 kg barrel). The coil is the ships' cordage, so the reed recipe takes the same tar:
 * untarred, it was the cheaper way and the towns made all their rope of reeds.
 */
export const ROPE_HEMP_PER_COIL = 0.8;
export const ROPE_TAR_PER_COIL = 0.6;
/** A 465 kg wain of Hemp in 25 kg bundles of Reeds. */
const REED_BUNDLES_PER_HEMP_WAIN = 200 / 0.43 / 25;
/**
 * The reed coil takes the same weight of fibre as the hemp one: 0.8 of a wain, about 15 bundles.
 * One bundle (25 kg) for a 450 kg coil was safe only while a bundle cost as much as a wain of Hemp;
 * at the 0.05 bundle value the towns made their rope of it again (docs/analytics/lime-fuel-prices-1300-20261220.md).
 */
export const ROPE_REEDS_PER_COIL = ROPE_HEMP_PER_COIL * REED_BUNDLES_PER_HEMP_WAIN;
/** The coil's value: its hemp and tar (0.8 + 3) and the spinning the untarred coil paid (2). */
export const TARRED_ROPE_VALUE = 6;
const WOOD_PILE_VALUE = 1;
const NAILS_KEG_VALUE = 3;
const TAR_BARREL_VALUE = 5;
/** A 200 kg set of sailcloth: a bale of linen and a month of the sailmaker's work at 85% of value (ship-value.md §6.3). */
const SAILS_SET_VALUE = 10;
/** The ship goods' values before docs/plan/ship-value.md, eight a build point. */
const LEGACY_SHIP_GOOD_VALUES: Readonly<Record<string, number>> = { Sloop: 80, Caravel: 200, Galleon: 480 };
const LEGACY_SAILS_SET_VALUE = 50;
/** One ton of sails before ship-value.md §6.3, in 200 kg sets. */
const SAILS_SETS_PER_LEGACY_SET = 5;
const SAILS_CLOTH_LOTS_PER_SET = 0.08;
/**
 * The yards' materials at their catalogue values. The goods below take these same constants, so a
 * ship's value cannot drift from the values of what she is built of.
 */
const SHIPBUILDING_MATERIAL_VALUES: Readonly<Record<ShipbuildingMaterialId, number>> = {
  Wood: WOOD_PILE_VALUE,
  Nails: NAILS_KEG_VALUE,
  Ropes: TARRED_ROPE_VALUE,
  Sails: SAILS_SET_VALUE,
  Tar: TAR_BARREL_VALUE
};
const shipClassById = new Map(SHIP_CLASS_DEFINITIONS.map(shipClass => [shipClass.id, shipClass]));
/**
 * A ship good's value: her materials at their catalogue values and her shipwrights at the town
 * wage of the 1300 default (multiple 5 of the staple, worth 1) times SHIPWRIGHT_WAGE_MULTIPLE, at
 * 85% of value (docs/plan/ship-value.md §6.1, wage-multiple-1300.md §4).
 */
const shipGoodValue = (shipClassId: string): number => {
  const shipClass = shipClassById.get(shipClassId);
  if (!shipClass) throw new Error(`Unknown ship class: ${shipClassId}`);
  const materials = SHIPBUILDING_MATERIAL_IDS.reduce(
    (sum, material) => sum + shipClass.materials[material] * SHIPBUILDING_MATERIAL_VALUES[material],
    0
  );
  const townWagePerPersonMonth = (DEFAULT_MARKET_SETTINGS.wageSubsistenceMultiple * GROSS_FOOD_NEED) / 12;
  const wages = shipClass.shipwrightPersonMonths * townWagePerPersonMonth * SHIPWRIGHT_WAGE_MULTIPLE;
  return Math.round((materials + wages) / 0.85);
};
/**
 * The Steamship keeps her former value: the yard builds her of the sailing hulls' materials, and a
 * sailing hull's bill does not price a 1,000 t iron steamer (ship-value.md §6.7).
 */
const STEAMSHIP_VALUE = 640;
const LEGACY_ROPE_VALUE = 3;

export const GOODS_DATA: GoodData[] = [
  {
    name: "Wood",
    warEconomyType: "strategic",
    tags: ["construction", "fuel"],
    icon: "good-wood",
    color: "#966F33",
    value: WOOD_PILE_VALUE,
    chance: 4,
    distribution: 'biomeTag("forest", "wetland")',
    unit: "pile",
    demandCoverage: { construction: 1, utilities: 1 },
    multipliers: { cultureType: { Hunting: 1.5 } },
    biomeOutputByTag: { forest: 0.3, wetland: 0.1 }
  },
  {
    name: "Stone",
    tags: ["construction"],
    icon: "good-stone",
    color: "#979EA2",
    // About 10 d a tonne at the pit, between rubble (5-20 d) and freestone (40-120 d) around 1300; a quarrier
    // cuts 150 t a year (BULK_BUILDING_REPRICING, docs/plan/bulk-building-materials-1300.md §4.1-§4.2). Was 1.
    value: 0.08,
    chance: 4,
    distribution: "(minHeight(40) || (minHeight(20) && elevation())) && biome(1, 2, 3, 4)",
    unit: "pallet",
    demandCoverage: { construction: 1 },
    multipliers: { cultureType: { Hunting: 0.6, Nomadic: 0.6 } },
    biomeOutput: { 1: 0.1, 2: 0.1 }
  },
  {
    name: "Marble",
    warEconomyType: "luxury",
    tags: ["construction", "luxury"],
    icon: "good-marble",
    color: "#d6d0bf",
    value: 8,
    chance: 1,
    distribution: "minHeight(60) || (minHeight(30) && elevation())",
    unit: "pallet",
    demandCoverage: { construction: 0.5, luxury: 0.5 },
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Iron Ore",
    tags: ["ore", "mineral"],
    icon: "good-iron",
    color: "#5D686E",
    value: 2,
    // Cell placement comes from MineralDeposit/MineOperation (mineralResources.ts), rendered
    // on the mineralDeposits layer, not from this legacy chance/distribution scatter — see Fix 3
    // in docs/plan/mineral-resource-circulation-fixes.md.
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Copper Ore",
    tags: ["ore", "mineral"],
    icon: "good-copper",
    color: "#b87333",
    value: 2.5,
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Tin Ore",
    tags: ["ore", "mineral"],
    icon: "good-tin",
    color: "#454343",
    value: 3,
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Lead Ore",
    tags: ["ore", "mineral"],
    icon: "good-lead",
    color: "#6f7285",
    value: 1.5,
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Silver Ore",
    tags: ["ore", "mineral"],
    icon: "good-silver",
    color: "#C0C0C0",
    // Per kg of silver contained: the ingot's coin value × the 0.8 smelting yield ÷ 1.25, the
    // SMELTED_METAL_REPRICING rule (docs/plan/money-supply-mint.md §11.1).
    value: 3.2,
    chance: 0,
    unit: "kg",
    cargo: { cargoSlotsPerUnit: 0.05, handlingClass: "loose" },
    multipliers: { cultureType: { Hunting: 0.5, Highland: 1.4, Nomadic: 0.5 } }
  },
  {
    name: "Gold Ore",
    tags: ["ore", "mineral"],
    icon: "good-gold",
    color: "#ffd700",
    // Per kg of gold contained, priced as Silver Ore.
    value: 35,
    chance: 0,
    unit: "kg",
    cargo: { cargoSlotsPerUnit: 0.05, handlingClass: "loose" },
    multipliers: { cultureType: { Highland: 1.4, Nomadic: 0.5 } }
  },
  {
    name: "Chromium Ore",
    tags: ["ore", "mineral", "alloy"],
    icon: "good-chromium",
    color: "#49665a",
    value: 7,
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Nickel Ore",
    tags: ["ore", "mineral", "alloy"],
    icon: "good-nickel",
    color: "#879b8c",
    value: 8,
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.2 } }
  },
  {
    name: "Molybdenum Ore",
    tags: ["ore", "mineral", "alloy"],
    icon: "good-molybdenum",
    color: "#59636b",
    value: 12,
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Silicon Ore",
    tags: ["ore", "mineral", "alloy"],
    icon: "good-silicon",
    color: "#d8d0bc",
    value: 3,
    chance: 0,
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.2 } }
  },
  {
    name: "Iron Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metal", "military"],
    icon: "good-iron",
    color: "#5D686E",
    // The SMELTED_METAL_REPRICING rule, 1.25 × (ore 2 + charcoal) ÷ 0.8, with the bloomery's 85 sacks a tonne of ore
    // at 0.05 (smelterOperations.ts IRON_CHARCOAL_SACKS_PER_INGOT_TON): 9.75. Iron sold at about 0.96-1.65 d/kg in
    // the 14th century, 7.8-13.4 a tonne (docs/plan/charcoal-value-1300.md §4.2, Decision 15A). It was 8; saved maps
    // keep their value (SMELTED_METAL_REPRICING still moves a 4 to 8 there, with their Charcoal at 3).
    value: 9.75,
    chance: 0,
    unit: "wagon"
  },
  {
    name: "Copper Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metal"],
    icon: "good-copper",
    color: "#b87333",
    // The SMELTED_METAL_REPRICING rule, 1.25 × (ore 2.5 + charcoal) ÷ 0.8, with 400 sacks a tonne of ore at 0.05
    // (smelterOperations.ts, 25 t of charcoal a tonne of copper): 35.2. Copper and brass averaged 26s 3d the 112 lb in
    // medieval England, about 50 a tonne (docs/plan/charcoal-value-1300.md §2.4, §4.3.1, Decision 17A). It was 8.5;
    // maps made with Charcoal at 0.05 move to it (COPPER_CHARCOAL_REPRICING), maps with Charcoal at 3 keep it.
    value: 35.2,
    chance: 0,
    unit: "wagon"
  },
  {
    name: "Tin Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metal"],
    icon: "good-tin",
    color: "#454343",
    // Repriced over ore and charcoal: SMELTED_METAL_REPRICING.
    value: 9.5,
    chance: 0,
    unit: "wagon"
  },
  {
    name: "Lead Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metal", "military", "construction"],
    icon: "good-lead",
    color: "#6f7285",
    // Repriced over ore and charcoal: SMELTED_METAL_REPRICING.
    value: 7,
    chance: 0,
    unit: "wagon",
    demandCoverage: { construction: 0.3 }
  },
  {
    name: "Silver Ingot",
    warEconomyType: "luxury",
    tags: ["ingot", "metal", "luxury"],
    icon: "good-silver",
    color: "#C0C0C0",
    // Coin value of a kg of silver: a year's grain (0.43 SP) cost about 60 pennies of ~1.35 g c. 1300,
    // so 1 SP is ~0.2 kg of silver (docs/plan/money-supply-mint.md §10.7.2). The mint buys at it.
    value: 5,
    chance: 0,
    unit: "kg",
    cargo: { cargoSlotsPerUnit: 0.005, handlingClass: "crated" }
  },
  {
    name: "Gold Ingot",
    warEconomyType: "luxury",
    tags: ["ingot", "metal", "luxury"],
    icon: "good-gold",
    color: "#ffd700",
    // Coin value of a kg of gold at a gold:silver ratio of 11.
    value: 55,
    chance: 0,
    unit: "kg",
    cargo: { cargoSlotsPerUnit: 0.005, handlingClass: "crated" }
  },
  {
    name: "Chromium Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metal", "alloy"],
    icon: "good-chromium",
    color: "#49665a",
    value: 14,
    chance: 0,
    unit: "wagon"
  },
  {
    name: "Nickel Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metal", "alloy"],
    icon: "good-nickel",
    color: "#879b8c",
    value: 16,
    chance: 0,
    unit: "wagon"
  },
  {
    name: "Molybdenum Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metal", "alloy"],
    icon: "good-molybdenum",
    color: "#59636b",
    value: 24,
    chance: 0,
    unit: "wagon"
  },
  {
    name: "Silicon Ingot",
    warEconomyType: "strategic",
    tags: ["ingot", "metalloid", "alloy"],
    icon: "good-silicon",
    color: "#d8d0bc",
    // Repriced over ore and charcoal: SMELTED_METAL_REPRICING.
    value: 9.5,
    chance: 0,
    unit: "wagon"
  },
  {
    name: "Grain",
    warEconomyType: "essential",
    tags: ["food", "stapleFood"],
    icon: "good-grain",
    color: "#F5DEB3",
    value: 1,
    chance: 4,
    distribution: "minHabitability(20) && habitability()",
    unit: "wain",
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { River: 1.2, Lake: 1.2, Nomadic: 0.5 } },
    biomeOutputByTag: { arable: 0.08, forest: 0.05 }
  },
  // Staple crops are physical Goods. Their shares are calculated from active
  // farmland, climate, and soil rather than random biome-product placement.
  {
    name: "Wheat",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#e6c56c",
    value: 1.2,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Wheat
  },
  {
    name: "Rye",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#9dba60",
    value: 0.9,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Rye
  },
  {
    name: "Barley",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#d9ae4d",
    value: 0.9,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Barley
  },
  {
    name: "Oats",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#b9bd8d",
    value: 0.85,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Oats
  },
  {
    name: "Millet",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#d7c35d",
    value: 0.8,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Millet
  },
  {
    name: "Maize",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#eec643",
    value: 1,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Maize
  },
  {
    name: "Rice",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#f1dfa0",
    value: 1.1,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Rice
  },
  {
    name: "Buckwheat",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#806f61",
    value: 0.95,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Buckwheat
  },
  {
    name: "Peas",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "legume"],
    icon: "good-grain",
    color: "#76a757",
    value: 1.1,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Peas
  },
  {
    name: "Broad Beans",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "legume"],
    icon: "good-grain",
    color: "#b1a56b",
    value: 1.05,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES["Broad Beans"]
  },
  {
    name: "Lentils",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "legume"],
    icon: "good-grain",
    color: "#b58d54",
    value: 1.05,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Lentils
  },
  {
    name: "Chickpeas",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "legume"],
    icon: "good-grain",
    color: "#d3c16a",
    value: 1.1,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Chickpeas
  },
  {
    name: "Soybeans",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "legume"],
    icon: "good-grain",
    color: "#b4c66a",
    value: 1.05,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Soybeans
  },
  {
    name: "Turnips",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "tuber"],
    icon: "good-grain",
    color: "#e7d7b7",
    value: 0.8,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Turnips
  },
  {
    name: "Potatoes",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "tuber", "postMedieval"],
    icon: "good-grain",
    color: "#caa56c",
    value: 0.9,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Potatoes
  },
  {
    name: "Cattle",
    warEconomyType: "essential",
    // "draft" documents Cattle's role as a plow animal alongside food/leather. The actual
    // agricultural-technology bonus (rural-agtech-investment.md §3.4) keys off this good's
    // biomeOutputByTag grassland/nomadic biomes directly, not this tags array; distinct from
    // Caravan.draftAnimalId, which governs land-route transport speed, not farm labor.
    tags: ["food", "draft", "liveAnimal"],
    icon: "good-cattle",
    color: "#56b000",
    // A beast at about 10.5s, oxen and cows on the Berkeley estates in 1281-1307, some 475 kg of wheat at
    // 0.265 d/kg (docs/plan/livestock-values-1300.md §3); was 5.
    value: 1,
    chance: 4,
    distribution:
      '(biomeTag("grassland") || biomeTag("nomadic")) && !elevation() || (biomeTag("forest") && random(70))',
    unit: "head",
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { Nomadic: 2 } },
    // `arable` added 2026-08-07 (docs/plan/fauna-biome-realism.md §3 Phase H): this good's own
    // `distribution` above already draws Cattle in forest 70% of the time (medieval mixed-farming/
    // wood-pasture flavor), but biomeOutputByTag had no forest-linked entry at all, so the actual
    // economy (husbandry.ts) could never produce Cattle outside grassland/nomadic — on a map with
    // little grassland, all Cattle got crammed into that sliver of land while every temperate/
    // tropical farmland-forest biome (Temperate deciduous forest, Tropical seasonal forest, Central
    // European great forest — all `arable`-tagged) showed zero. Rate is well below grassland's,
    // reflecting real lower livestock density on cleared/mixed farmland vs. open pasture; husbandry.ts
    // needs no change since its pasture ceiling already has a PASTURE_DEFAULT_CEILING fallback for
    // arable-but-not-grassland biomes.
    biomeOutputByTag: { grassland: 0.1, nomadic: 0.08, arable: 0.04 }
  },
  {
    name: "Fish",
    warEconomyType: "essential",
    tags: ["food", "aquatic", "freshFood"],
    icon: "good-fish",
    color: "#7fcdff",
    value: 1,
    chance: 2,
    distribution:
      'nearshoreHabitat("rockyReef", "coralReef", "seagrassMeadow") || shore(-1) && type("ocean", "freshwater", "salt")',
    unit: "wain",
    freshFood: { householdDemandPerPopulationMonth: 0.25, preservationLaborPerUnit: 0.08 },
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { River: 1.4, Lake: 1.4, Naval: 1.4, Nomadic: 0.2 } }
  },
  {
    name: "Game",
    warEconomyType: "essential",
    tags: ["food", "freshFood"],
    icon: "good-game",
    color: "#c38a8a",
    value: 2,
    chance: 3,
    distribution: 'biomeTag("forest")',
    unit: "wain",
    freshFood: { householdDemandPerPopulationMonth: 0.2, preservationLaborPerUnit: 0.1 },
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { Naval: 0.6, Nomadic: 1.4, Hunting: 2 } },
    // No longer forest-only (2026-08-07, docs/plan/fauna-biome-realism.md §2.2/§3 Phase A): every
    // habitable biome has SOME huntable wildlife in reality (Savanna herds, desert game, etc.).
    // These per-tag rates only gate whether Game enters this biome's production loop at all
    // (getHuntingGameOutput()'s actual monthly yield is hunters x a fixed per-hunter rate, not this
    // number) — relative ordering mirrors faunaPopulation.ts's WILD_GAME_DENSITY_PER_HECTARE_BY_TAG,
    // kept in sync by eye. `distribution` (map-generation resource-icon scatter) stays forest-only —
    // that's a separate, cosmetic upstream mechanic this change doesn't touch.
    biomeOutputByTag: {
      forest: 0.05,
      wetland: 0.045,
      grassland: 0.04,
      scrub: 0.025,
      mountain: 0.02,
      cold: 0.015,
      dry: 0.01,
      desert: 0.005
    }
  },
  {
    // Phase 4 (docs/plan/biome-goods-producer-ecosystem.md §5.3): Wine is no longer directly
    // biome-produced — it's brewed from harvested `Grapes` (+ `Barrels`) via the existing generic
    // recipe/craft pipeline, same as Beer from Grain. viticulture.ts sizes Grapes' harvest instead.
    name: "Wine",
    warEconomyType: "luxury",
    // Grape-growing cells use Wine as their commercial output after the local Raisins reserve is
    // full. It is intentionally not `preservedFood`: Wine must never displace emergency food stores.
    tags: ["food", "luxury", "grapeWine", "beverage"],
    icon: "good-wine",
    color: "#963e48",
    // A 198 kg cask at 3 times the grain price per kilogram: the sources have wine at 2 to 4 times, Gascon wine at
    // 3 to 6 pounds the tun (goods-physical-units.md §29). It was 8, 18.8 times. The cost is 0.52 for grapes and
    // 0.16 for barrel wear.
    value: 1.28,
    chance: 0,
    // One 200 L cask uses 260 kg of grapes. Barrels are returnable containers; 0.08 is the
    // replacement/repair allowance per filling, not a claim that a cask is discarded each time.
    // In a cask, an amphora or bottles: whichever the vintner can get cheapest (returnableContainers.ts).
    recipes: withDrinkContainers("Wine", { Grapes: GRAPES_LOTS_PER_WINE_LOT }),
    byproducts: DRINK_CONTAINER_CHOICES.Wine.map(() => ({ Pomace: WINE_POMACE_LOTS_PER_CASK })),
    unit: "200 L cask",
    multipliers: { cultureType: { Highland: 1.2, Nomadic: 0.5 } }
  },
  {
    name: "Pomace",
    tags: ["food"],
    icon: "good-pomace",
    color: "#7a5c3e",
    value: 0.5,
    chance: 0,
    unit: "1,000 kg pomace lot",
    demandCoverage: {}
  },
  {
    name: "Olives",
    warEconomyType: "essential",
    tags: ["food", "perennialCrop"],
    icon: "good-olives",
    color: "#BDBD7D",
    value: 3,
    chance: 0,
    unit: "barrel",
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { Generic: 0.8, Nomadic: 0.5 } },
    perennialCrop: PERENNIAL_CROP_PROFILES.Olives
  },
  {
    name: "Honey",
    warEconomyType: "essential",
    tags: ["food", "preservative"],
    icon: "good-honey",
    color: "#DCBC66",
    value: HONEY_BARREL_VALUE,
    chance: 3,
    // Bees forage wherever flowers last the summer: forest, heath and steppe grassland, Mediterranean and dry
    // scrub, farmland. Not the bog, the fen, the tundra or the desert (docs/plan/honey-forage-lands.md).
    distribution: HONEY_DISTRIBUTION,
    unit: "barrel",
    demandCoverage: { food: 0.5 },
    multipliers: { cultureType: { Generic: 1.2 } },
    biomeOutputByTag: { ...HONEY_OUTPUT_BY_TAG }
  },
  {
    name: "Salt",
    warEconomyType: "essential",
    tags: ["preservative", "mineral"],
    icon: "good-salt",
    color: "#E5E4E5",
    // A 60 kg bag at 0.31 times the grain price per kilogram: untaxed salt, mid-range of the sources
    // and above the saltworks' boiling cost. The 0.45 of goods-physical-units.md §22 was the price under
    // a heavy salt tax, which saltPolicy.taxRate models on its own (docs/plan/salt-untaxed-value.md).
    value: UNTAXED_SALT_BAG_VALUE,
    // Salt is supplied only by the state saltworks network. Keeping it out of the ordinary
    // per-cell bonus-good roll prevents climate-independent salt appearing in every market.
    chance: 0,
    distribution:
      'coastalHabitat("tidalFlat") || shore(1) && type("salt", "dry") || biomeTag("desert") && random(70) || biomeTag("wetland") && nth(10)',
    unit: "bag",
    demandCoverage: {},
    multipliers: { cultureType: { Naval: 1.2 } }
    // Siting predicates are retained as flavour/candidate hints. Actual capacity, household
    // demand, and city delivery are settled by saltLogistics.ts, not rural biome production.
  },
  {
    name: "Dates",
    warEconomyType: "essential",
    // Date palms use the same climate/land/labour path as orchards. They are
    // not a biome resource: dry heat plus irrigation can be suitable even
    // where the visible biome is not the legacy biome #1.
    tags: ["food", "fruit", "perennialCrop"],
    icon: "good-dates",
    color: "#dbb2a3",
    value: 7,
    chance: 0,
    unit: "chest",
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { Hunting: 0.8, Highland: 0.8 } },
    perennialCrop: PERENNIAL_CROP_PROFILES.Dates
  },
  {
    name: "Horses",
    warEconomyType: "military",
    // See the "draft" note on Cattle above.
    tags: ["supply", "military", "draft", "liveAnimal"],
    icon: "good-horses",
    color: "#ba7447",
    // A market head is 25 horses, each a carthorse at about 16s 10d (Langdon, after Farmer's 1276-1300
    // averages), some 762 kg of wheat (docs/plan/livestock-values-1300.md §3); was 10.
    value: 41,
    chance: 4,
    distribution: 'biomeTag("nomadic") || biomeTag("grassland") || (biome(2) && nth(4))',
    unit: "head",
    demandCoverage: { utilities: 0.6, military: 0.4 },
    multipliers: { cultureType: { Nomadic: 2 } },
    // `arable` added 2026-08-07 (docs/plan/fauna-biome-realism.md §3 Phase H) — same rationale as
    // Cattle above: draft/plow horses were a fixture of medieval mixed farmland, not only steppe/
    // grassland cultures. Rate kept below both nomadic and grassland's.
    biomeOutputByTag: { nomadic: 0.06, grassland: 0.05, arable: 0.03 }
  },
  {
    name: "Fodder",
    warEconomyType: "essential",
    // Harvested from the shared pasture budget; rural feed and military ledgers own demand.
    tags: ["fodder", "supply"],
    icon: "good-grain",
    color: "#c9b458",
    value: 1,
    chance: 4,
    distribution: '(biomeTag("grassland") || biomeTag("arable")) && !elevation()',
    unit: "bale",
    demandCoverage: {},
    multipliers: { cultureType: { Nomadic: 1.5, River: 1.2 } },
    biomeOutputByTag: { grassland: 0.08, arable: 0.06 }
  },
  {
    name: "Elephants",
    warEconomyType: "military",
    tags: ["supply", "military", "liveAnimal"],
    icon: "good-elephants",
    color: "#C5CACD",
    value: 30,
    chance: 2,
    distribution: "biome(1, 3, 5, 7)",
    unit: "head",
    demandCoverage: { utilities: 0.2, military: 0.8 },
    multipliers: { cultureType: { Highland: 0.2 } },
    // Found 2026-08-07 (docs/plan/fauna-biome-realism.md §2.3): Elephants previously had neither
    // biomeOutput nor biomeOutputByTag, so resolveBiomeOutputRate() always returned 0 and this good
    // never entered production at all, in any biome. Savanna (grassland tag) + tropical forest
    // match real elephant range; low rate reflects the high per-head value (30).
    // `forest` -> `tropical` 2026-08-07 (docs/plan/fauna-biome-realism.md §3 Phase H): a bare
    // "forest" tag matches temperate/cold forest biomes too (Temperate deciduous forest, Taiga,
    // Temperate rainforest, ...), which have no elephant population in reality — every land cell
    // with any forest was getting a token ~1-head "unbreedable" elephant, crowding out the biome's
    // actual real-world livestock (Cattle/Sheep) that the old tag set locked out of forest entirely
    // (see Cattle/Horses/Sheep below). `tropical` (types/biome.ts) is scoped to Savanna/Tropical
    // seasonal forest/Tropical rainforest/Tropical dry forest/Mangrove/Cloud forest only — matches
    // this good's own `distribution` field's original biome(1, 3, 5, 7) intent (minus hotDesert,
    // whose ~0 habitability already makes it a non-producer).
    biomeOutputByTag: { grassland: 0.015, tropical: 0.01 }
  },
  {
    name: "Camels",
    warEconomyType: "military",
    tags: ["supply", "military", "liveAnimal"],
    icon: "good-camels",
    color: "#C19A6B",
    value: 12,
    chance: 3,
    distribution: "biome(1, 2)",
    unit: "head",
    demandCoverage: { utilities: 0.7, military: 0.3 },
    multipliers: { cultureType: { Nomadic: 2, Generic: 0.8 } },
    // Migrated from numeric biomeOutput: { 1: 0.05, 2: 0.05 } (hardcoded hotDesert/coldDesert
    // codes) to tag-based rates 2026-08-07 (docs/plan/fauna-biome-realism.md §2.3/§3 Phase C) — the
    // numeric form silently stops matching if a custom biome catalog reorders codes, and every
    // other liveAnimal good already uses tags. `desert` keeps the original hotDesert/coldDesert
    // rate; `dry` (arid steppe/scrubland — coldSteppe, xericShrubland, Savanna's own "dry" tag)
    // adds camels' broader real-world range at a lower rate.
    biomeOutputByTag: { desert: 0.05, dry: 0.03 }
  },
  {
    name: "Hemp",
    tags: ["clothing", "naval"],
    icon: "good-hemp",
    color: "#069a06",
    value: 1,
    chance: 3,
    distribution: 'biomeTag("forest")',
    unit: "wain",
    multipliers: { cultureType: { River: 1.4, Lake: 1.4 } },
    biomeOutputByTag: { forest: 0.08 }
  },
  {
    name: "Pearls",
    warEconomyType: "luxury",
    tags: ["luxury", "aquatic"],
    icon: "good-pearls",
    color: "#EAE0C8",
    value: 18,
    chance: 2,
    distribution: 'nearshoreHabitat("coralReef") || (shore(-1) && minTemp(18))',
    unit: "pearl",
    demandCoverage: { luxury: 0.6 },
    multipliers: { cultureType: { Naval: 1.4 } }
  },
  {
    name: "Gemstones",
    warEconomyType: "luxury",
    tags: ["luxury", "mineral"],
    icon: "good-gemstones",
    color: "#e463e4",
    value: 20,
    chance: 2,
    distribution: "minHeight(60) || (minHeight(30) && elevation())",
    unit: "gem",
    demandCoverage: { luxury: 0.6 },
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    // The blue dye of the wool cloth and the ground of scarlet, grown in the fields; replaces the
    // climate-free Dyes (docs/plan/dyes-lead-pewter-1300.md §2.1). 60 kg bag, model value.
    name: "Woad",
    warEconomyType: "strategic",
    tags: ["dye", "perennialCrop"],
    icon: "good-dyes",
    color: "#3f5f9a",
    value: WOAD_BAG_VALUE,
    chance: 0,
    unit: "bag",
    perennialCrop: DYE_CROP_PROFILES.Woad
  },
  {
    // The red dye of the wool cloth, grown in the fields of the warmer lands (model value, about 1.7
    // times woad a kilogram as at Lincoln in 1664).
    name: "Madder",
    warEconomyType: "strategic",
    tags: ["dye", "perennialCrop"],
    icon: "good-dyes",
    color: "#a8322d",
    value: MADDER_BAG_VALUE,
    chance: 0,
    unit: "bag",
    perennialCrop: DYE_CROP_PROFILES.Madder
  },
  {
    // The scarlet grain, gathered from the kermes oak of the Mediterranean scrub (model value: about
    // 36% of the price of the scarlet cloth, Munro).
    name: "Kermes",
    warEconomyType: "luxury",
    tags: ["dye", "luxury"],
    icon: "good-dyes",
    color: "#c8102e",
    value: KERMES_BAG_VALUE,
    chance: 2,
    distribution: KERMES_DISTRIBUTION,
    unit: "bag"
  },
  {
    name: "Incense",
    warEconomyType: "luxury",
    tags: ["luxury", "ritual"],
    icon: "good-incense",
    color: "#ebe5a7",
    value: 12,
    chance: 2,
    distribution: 'biomeTag("desert", "scrub") && minTemp(12) || biomeTag("forest") && minTemp(22)',
    unit: "chest",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Silk",
    warEconomyType: "luxury",
    tags: ["luxury", "clothing"],
    icon: "good-silk",
    color: "#e0f0f8",
    value: 16,
    chance: 1,
    distribution: "biome(7)",
    unit: "bolt",
    demandCoverage: { luxury: 1 },
    multipliers: { cultureType: { River: 1.2, Lake: 1.2 } }
  },
  {
    name: "Spices",
    warEconomyType: "luxury",
    tags: ["luxury"],
    icon: "good-spices",
    color: "#e99c75",
    value: 18,
    chance: 2,
    distribution: 'biomeTag("forest") && minTemp(18)',
    unit: "chest",
    demandCoverage: { luxury: 1 },
    multipliers: { cultureType: { Generic: 1.2 } }
  },
  {
    name: "Cocoa",
    warEconomyType: "luxury",
    tags: ["luxury", "perennialCrop"],
    icon: "good-cocoa",
    color: "#74412d",
    value: 14,
    chance: 0,
    unit: "bag",
    demandCoverage: { luxury: 1 },
    perennialCrop: PERENNIAL_CROP_PROFILES.Cocoa
  },
  {
    name: "Coffee",
    warEconomyType: "luxury",
    tags: ["luxury", "perennialCrop"],
    icon: "good-coffee",
    color: "#4b3621",
    value: 12,
    chance: 0,
    unit: "bag",
    demandCoverage: { luxury: 1 },
    multipliers: { cultureType: { Highland: 1.3 } },
    perennialCrop: PERENNIAL_CROP_PROFILES.Coffee
  },
  {
    name: "Rubber",
    warEconomyType: "strategic",
    tags: ["industrial", "construction", "naval", "perennialCrop"],
    icon: "good-rubber",
    color: "#3e3a39",
    value: 10,
    chance: 0,
    unit: "bale",
    demandCoverage: { utilities: 0.5 },
    perennialCrop: PERENNIAL_CROP_PROFILES.Rubber
  },
  {
    name: "Amber",
    warEconomyType: "luxury",
    tags: ["luxury"],
    icon: "good-amber",
    color: "#e68200",
    value: 8,
    chance: 2,
    distribution: 'shore(1) && (biomeTag("forest") || biomeTag("cold"))',
    unit: "stone",
    demandCoverage: { luxury: 0.5 },
    multipliers: { cultureType: { Generic: 1.2 } }
  },
  {
    name: "Furs",
    tags: ["clothing", "luxury"],
    icon: "good-furs",
    color: "#8a5e51",
    value: 6,
    chance: 2,
    distribution: 'biomeTag("cold") || biomeTag("forest") || biomeTag("wetland")',
    unit: "pelt",
    demandCoverage: { luxury: 0.5, utilities: 0.3 },
    multipliers: { cultureType: { Hunting: 2 } },
    biomeOutputByTag: { cold: 0.03, forest: 0.02, wetland: 0.02 }
  },
  {
    // `food` added 2026-08-08 (real-map report: Sheep collapsing to near-zero within a year despite
    // selling well) — Sheep already carries `demandCoverage: { food: 1 }` below (mutton) and is
    // handled identically to Cattle/Goats/Pig everywhere that reads it, but was the only one of the
    // four missing "food" from its own `tags`. That mismatch mattered in two places: faunaPopulation.ts's
    // §4.2/§4.5 wrongly treated Sheep as a non-food species and subjected it to the non-food demand-
    // absorption carrying-capacity cap (meant for genuinely unsellable surpluses like Cats/Dogs), and
    // production-utils.ts's seasonal-harvest curve (getSeasonalFoodProductionMultiplier) skipped it.
    // See docs/plan/fauna-biome-realism.md's Wool/Sheep investigation.
    name: "Sheep",
    tags: ["food", "clothing", "liveAnimal"],
    icon: "good-sheep",
    color: "#53b574",
    // A fat sheep at 1s 6d to 2s on the Berkeley estates in 1281-1307, some 79 kg of wheat
    // (docs/plan/livestock-values-1300.md §3); was 1.
    value: 0.17,
    chance: 3,
    distribution: '(biomeTag("grassland") && !elevation()) || (biomeTag("forest") && random(70)) || biomeTag("scrub")',
    unit: "head",
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { Naval: 1.4, Highland: 1.4 } },
    // `arable` added 2026-08-07 (docs/plan/fauna-biome-realism.md §3 Phase H) — same rationale as
    // Cattle above: this good's own `distribution` already draws Sheep in forest 70% of the time,
    // but biomeOutputByTag had no forest-linked entry, locking Sheep out of every
    // temperate/tropical farmland-forest biome.
    biomeOutputByTag: { grassland: 0.1, scrub: 0.08, arable: 0.04 }
  },
  {
    name: "Slaves",
    warEconomyType: "essential",
    tags: ["supply"],
    icon: "good-slaves",
    color: "#757575",
    value: 10,
    chance: 2,
    distribution: "shore(1) && minHabitability(1) && !habitability()",
    unit: "slave",
    demandCoverage: { utilities: 1 },
    multipliers: { cultureType: { Naval: 1.4, Nomadic: 2, Hunting: 0.6, Highland: 0.4 } }
  },
  {
    name: "Tar",
    ...WOOD_RECIPE_CONTRACTS.Tar,
    warEconomyType: "strategic",
    tags: ["naval"],
    icon: "good-tar",
    color: "#727272",
    value: TAR_BARREL_VALUE,
    chance: 0,
    unit: "barrel",
    demandCoverage: { utilities: 0.4, military: 0.1 },
    multipliers: { cultureType: { Hunting: 1.2 } }
  },
  {
    name: "Sulfur",
    warEconomyType: "strategic",
    tags: ["mineral", "military"],
    icon: "good-sulfur",
    color: "#e4d64b",
    value: 5,
    // Cell placement comes from MineralDeposit/MineOperation (mineralResources.ts, "evaporite"
    // districts on "basin" provinces), rendered on the mineralDeposits layer, not from this
    // legacy chance/distribution scatter — see Fix 3 in docs/plan/mineral-resource-circulation-
    // fixes.md. VolcanicOperations (docs/plan/volcanic-biome-goods.md §3.3) adds a second,
    // independent volcanic-fumarole source directly into market stock; the same "one Good, two
    // supply sites" arrangement Stone/Marble already use alongside QuarryOperations.
    chance: 0,
    unit: "barrel",
    demandCoverage: {}
  },
  {
    // Volcanic glass formed by rapidly cooled lava — only the active "lavaField" core of a
    // volcano, not its dormant crater or fertile flank. Mine-operation-only, like Volcanic Ash;
    // see VolcanicOperations (docs/plan/volcanic-biome-goods.md §3.3).
    name: "Obsidian",
    warEconomyType: "luxury",
    tags: ["mineral", "luxury"],
    icon: "good-gemstones",
    color: "#1c1a1f",
    value: 12,
    chance: 0,
    unit: "shard",
    demandCoverage: { luxury: 0.4 }
  },
  {
    name: "Saltpeter",
    warEconomyType: "strategic",
    tags: ["military", "mineral"],
    icon: "good-saltpeter",
    color: "#e6e3e3",
    value: 4,
    chance: 0,
    // Evaporite deposits remain an ungated raw-mineral supply. Saltpeter beds are a separate,
    // state-gated craft route for states without a basin deposit.
    recipes: [{ Lime: 0.4, Potash: 0.3 }],
    recipeTechnologies: ["saltpeterProduction"],
    unit: "barrel",
    demandCoverage: {}
  },
  {
    name: "Coal",
    warEconomyType: "strategic",
    // Coal is a mined fuel mineral. Charcoal, below, is the forest-derived fuel used by
    // medieval smelting and smithing; keeping the two separate prevents Wood from creating
    // mineral Coal out of thin air.
    tags: ["fuel", "mineral"],
    icon: "good-coal",
    color: "#5a6a75",
    value: 2,
    chance: 0,
    unit: "wain",
    demandCoverage: { utilities: 0.5 }
  },
  {
    // Charcoal is a deliberately carbonized Wood fuel. It powers medieval furnaces and
    // smithies, while its production keeps their fuel demand coupled to standing forests.
    name: "Charcoal",
    ...WOOD_RECIPE_CONTRACTS.Charcoal,
    warEconomyType: "strategic",
    tags: ["fuel"],
    icon: "good-charcoal",
    color: "#d7d2c8",
    // Its Wood (0.0385 pile) and the collier's 0.6 person-day at the 1300 wage, 85% of the value (wage-multiple-1300.md
    // §4): about 0.05. Charcoal sold at 5½-6 d a quarter of about 70 kg in 1291-1310, 0.026-0.044 a sack
    // (docs/plan/charcoal-value-1300.md §2.1, §4.1, Decision 14A). It was 3, standing in for the iron furnaces' too few sacks.
    value: 0.05,
    chance: 0,

    unit: "sack",
    demandCoverage: { utilities: 0.5 }
  },
  {
    name: "Oil",
    tags: ["fuel"],
    icon: "good-oil",
    color: "#565656",
    value: 4,
    chance: 2,
    distribution: "biome(1, 2, 10) || (shore(-1) && minTemp(18) && random(15))",
    unit: "barrel",
    demandCoverage: { utilities: 1 },
    recipes: [{ Olives: 1 }, { Whales: 1 }]
  },
  {
    name: "Mahogany",
    warEconomyType: "luxury",
    tags: ["luxury"],
    icon: "good-tropicalTimber",
    color: "#a45a52",
    value: 10,
    chance: 1,
    distribution: 'biomeTag("forest") && minTemp(18) && random(50)',
    unit: "pile",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Whales",
    warEconomyType: "essential",
    tags: ["food", "aquatic", "fuel"],
    icon: "good-whales",
    color: "#7fcdff",
    value: 3,
    chance: 3,
    distribution: "shore(-1) && type('ocean') && maxTemp(7)",
    unit: "barrel",
    demandCoverage: { food: 1, utilities: 0.2 },
    multipliers: { cultureType: { Naval: 1.4, Nomadic: 0.5 } }
  },
  {
    name: "Sugarcane",
    warEconomyType: "essential",
    tags: ["preservative", "food"],
    icon: "good-sugar",
    color: "#7abf87",
    value: 4,
    chance: 3,
    distribution: "biome(7)",
    unit: "bag",
    demandCoverage: { food: 0.6, luxury: 0.4 }
  },
  {
    name: "Tea",
    warEconomyType: "luxury",
    tags: ["luxury"],
    icon: "good-tea",
    color: "#d0f0c0",
    value: 10,
    chance: 2,
    distribution: "minHeight(40) && (biome(5) || (biome(7) || biome(8)))",
    unit: "bag",
    demandCoverage: { luxury: 1 },
    multipliers: { cultureType: { Highland: 1.2 } }
  },
  {
    name: "Tobacco",
    warEconomyType: "luxury",
    tags: ["luxury"],
    icon: "good-tobacco",
    color: "#6D5843",
    value: 8,
    chance: 1,
    distribution: "random(20) && (biome(3) || (biome(5) || biome(6)))",
    unit: "bag",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Clay",
    warEconomyType: "luxury",
    tags: ["mineral", "construction"],
    icon: "good-clay",
    color: "#b07c60",
    // Digging and carting clay, about 1-3.6 d a tonne (Wye 1370; docs/plan/bulk-building-materials-1300.md §4.1). Was 1.
    value: 0.01,
    chance: 5,
    distribution: SHORE_DEPOSIT_DISTRIBUTION,
    unit: "wain",
    demandCoverage: { construction: 1 },
    biomeOutputByTag: { wetland: 0.15 },
    multipliers: { cultureType: { River: 1.4, Lake: 1.4 } }
  },
  {
    // docs/plan/urban-housing-system.md K6/PR-M: construction brick distinct from Ceramics (utilities).
    name: "Brick",
    ...WOOD_RECIPE_CONTRACTS.Brick,
    warEconomyType: "strategic",
    tags: ["construction"],
    icon: "good-clay",
    color: "#a65d3f",
    // Clay, firing wood and a person-day a wain at 85% of the value; Hull sold about 0.059 in 1303-05
    // (docs/plan/bulk-building-materials-1300.md §4.1). Was 2.
    value: 0.07,
    chance: 0,
    // Dry clay loses 5% on firing; Wood supplies the modeled process heat.

    unit: "wain",
    demandCoverage: { construction: 1 },
    multipliers: { cultureType: { River: 1.3, Lake: 1.3 } }
  },
  {
    // Refractory lining brick — Brick above chars and spalls at smelter/steam/chemical-plant
    // temperatures, so sustained high-heat industry needs this separate, hotter-fired good.
    // Same Clay body as Brick, mineral Coal instead of Wood for the higher firing temperature,
    // gated behind the technology that first makes routine high-temperature furnace operation
    // possible. Consumed as ongoing lining-maintenance stock by SteelConverters/AcidPlants/
    // PowerStations (see those modules), same "consumeNamed on every settled year" shape as Coal/
    // Copper Wire/Machine Parts there — not a one-off construction material like Brick.
    name: "Firebrick",
    warEconomyType: "strategic",
    tags: ["industrial", "construction"],
    icon: "good-clay",
    color: "#8a4a30",
    value: 6,
    chance: 0,
    recipes: [{ Clay: 1.5, Coal: 0.5 }],
    unit: "wain",
    demandCoverage: {},
    requiredTechnology: "highTempFurnace"
  },
  {
    name: "Volcanic Ash",
    warEconomyType: "luxury",
    tags: ["mineral", "construction"],
    icon: "good-clay",
    color: "#5a4d47",
    value: 3,
    // Cell placement comes from the "volcanic" GeologicalProvinceKind (mineralResources.ts) via
    // VolcanicOperations, not from this legacy chance/distribution scatter — same pattern as
    // Iron Ore (see the comment above). docs/plan/urban-construction-industry.md §3.4,
    // docs/plan/volcanic-biome-goods.md §3.3.
    chance: 0,
    unit: "sack"
  },
  {
    // Loose pumice/tephra gravel gathered by hand from a volcano's flank — unlike Volcanic Ash
    // (a proper Burg-anchored mining site, §3.3), this is ordinary rural gathering, so it uses
    // the same biomeOutputByTag mechanism as Furs/Sheep/etc. instead of a mine operation.
    // "volcanic" tags volcanicBarrens/lavaField/volcanicSoil alike, but getRuralCellPopulation()
    // scales with habitability (0 / 3 / 55 respectively), so real output concentrates on the
    // populated volcanicSoil ring almost by construction — docs/plan/volcanic-biome-goods.md §3.2.
    name: "Pumice",
    warEconomyType: "luxury",
    tags: ["mineral", "construction"],
    icon: "good-sand",
    color: "#c9c3b8",
    value: 1,
    chance: 0,
    unit: "sack",
    demandCoverage: { construction: 0.3 },
    biomeOutputByTag: { volcanic: 0.05 }
  },
  {
    name: "White sand",
    warEconomyType: "luxury",
    tags: ["mineral"],
    icon: "good-sand",
    color: "#e6d69c",
    value: 1,
    chance: 4,
    distribution: SHORE_DEPOSIT_DISTRIBUTION,
    unit: "wain",
    multipliers: { cultureType: { River: 1.4, Lake: 1.4 } }
  },
  {
    name: "Leather",
    warEconomyType: "strategic",
    tags: ["clothing", "military"],
    icon: "good-leather",
    color: "#8b5a2b",
    // A hide of 25 kg at 3 times the grain price per kilogram (goods-physical-units.md §28); it was 6, more than the
    // head, and 112 times. Rogers's 1291-1310 averages give an ox hide 26-32 d and a cow hide 21-25 d, 80-120 kg of
    // wheat and about a fifth of an ox, so this value is 0.6-0.9 of theirs (price-followups-20261221.md §3). A hide
    // comes with the carcass (slaughter.ts) and the hunt (production-utils.ts), so Leather has no recipe.
    value: 0.16,
    chance: 0,
    unit: "roll",
    multipliers: { cultureType: { Naval: 0.6 } }
  },
  {
    name: "Cloth",
    warEconomyType: "strategic",
    tags: ["clothing"],
    icon: "good-cloth",
    color: "#e8e69c",
    // A market lot of everyday woven cloth, sufficient for 1,000 common wardrobe sets. The six
    // fibre lots represent the five-to-ten fleece range adopted for the textile balance model.
    // Silk remains a luxury textile rather than an input that can be downgraded into common cloth.
    // Plant routes take 5 t of usable fibre at a modeled 80% weaving recovery (§38).
    // Priced by weight (docs/plan/goods-physical-units.md §21): 4 t at 11.4 times the grain price per
    // kilogram, keeping the 25% margin over the six fleece lots (6 x 13).
    value: 98,
    chance: 0,
    recipes: TEXTILE_RECIPES.Cloth,
    unit: "wardrobe bolt"
  },
  {
    name: "Garments",
    warEconomyType: "essential",
    tags: ["clothing"],
    icon: "good-garments",
    color: "#bd21ec",
    // Materials plus labour at the 1300 wage (multiple 5), the cost at 85% of the value, at the 1.6 kg wardrobe and
    // today's tailoring (docs/plan/labor-per-good.md §10.15, §10.19); was 180, then 103.
    value: 70,
    chance: 0,
    // 1.6 t finished ordinary wardrobes from 1.778 t of cloth, with modeled 10% cutting loss.
    // Lighter linen wardrobes are a separate product, sharing household replacement demand.
    recipes: TEXTILE_RECIPES.Garments,
    unit: "wardrobe lot",
    demandCoverage: { clothing: 1 }
  },
  {
    name: "Ceramics",
    // Household earthenware fired from Clay with Wood, like Brick (woodRecipeContracts.ts).
    ...WOOD_RECIPE_CONTRACTS.Ceramics,
    warEconomyType: "luxury",
    tags: ["storage", "construction"],
    icon: "good-ceramics",
    color: "#c1440e",
    // Household pottery only: an earthen pot of about 1 kg cost about 1 d in 14th-century England, 2.5-5.4 a
    // 465 kg wain. Roof tiles are valued as Brick, not as this good (docs/plan/castle-valuation-from-materials.md
    // §9.4, Decision 8A; docs/analytics/lime-fuel-prices-1300-20261220.md §2.3). Was 1.5 (Decision 7B), before it 4.
    value: 3,
    chance: 0,
    unit: "wain",
    demandCoverage: { utilities: 1 }
  },
  {
    name: "Glass",
    warEconomyType: "luxury",
    tags: ["storage", "construction"],
    icon: "good-glass",
    color: "#a0c8e8",
    value: 6,
    chance: 0,
    // Second recipe: the historically dominant soda-lime formulation once industrial Soda Ash
    // is available (see Soda Ash's own comment below), alongside the original forest/potash-glass
    // recipe. requiredTechnology lives on Soda Ash itself, not here, so this alternative simply
    // has no viable ingredient until chemicalIndustryFoundation is adopted somewhere.
    // Third recipe: the soda glass of the warm ports, melted with Barilla shipped from the salt
    // shores, as Murano and Barcelona did (docs/plan/barilla.md).
    recipes: [
      { "White sand": 1, Potash: 0.5 },
      { "White sand": 1, "Soda Ash": 0.5 },
      { "White sand": 1, Barilla: BARILLA_BARRELS_PER_GLASS_LOT }
    ],
    unit: "wain",
    demandCoverage: { luxury: 1 },
    multipliers: { cultureType: { Nomadic: 0.2 } }
  },
  {
    name: "Lime",
    // §7.1 decision 6: intermediate good burnt from Stone, feeding Roman Concrete below. The kiln
    // burns about 90 kg of limestone and 55 kg of Wood for a 50 kg sack (woodRecipeContracts.ts).
    ...WOOD_RECIPE_CONTRACTS.Lime,
    warEconomyType: "luxury",
    tags: ["construction"],
    icon: "good-clay",
    color: "#e8e2d0",
    // Priced over its Stone (0.09 t), Wood (0.008) and kiln labour at 85% of the value (docs/plan/bulk-building-materials-1300.md §4.1;
    // was 0.15, and 2 before castle-valuation-from-materials.md Decision 7B).
    value: 0.02,
    chance: 0,
    unit: "sack"
  },
  {
    name: "Roman Concrete",
    warEconomyType: "luxury",
    tags: ["construction"],
    icon: "good-stone",
    color: "#8c8577",
    // Materials plus labour at the 1300 wage (multiple 5) at 85% of value (docs/plan/wage-multiple-1300.md §4); was 6.
    value: 14,
    chance: 0,
    // docs/plan/urban-construction-industry.md §3.4, §7.1 decision 3: a direct Stone/Wood
    // substitute for masons (constructionEmployment.ts), not a separate technology-adoption
    // stock — consumed at a lower per-worker rate than raw Stone.
    recipes: [{ "Volcanic Ash": 1, Lime: 1 }],
    unit: "pallet",
    demandCoverage: { construction: 1 }
  },
  {
    // Slaking: quicklime (Lime above) plus water yields calcium hydroxide. Water itself has no
    // Good — same "not every real-world input needs a market stock" treatment Lime's own recipe
    // gives Stone's firing fuel. Feeds Bleaching Powder below (Chlorine's first real downstream
    // consumer) as well as mortar/soil-treatment uses folded into the construction tag.
    name: "Slaked Lime",
    warEconomyType: "strategic",
    tags: ["industrial", "construction"],
    icon: "good-clay",
    color: "#f0ece0",
    // Lime (0.02 a 50 kg sack) and half a person-day of slaking at 85% of the value (docs/plan/bulk-building-materials-1300.md §4.1; was 0.25, before it 3).
    value: 0.035,
    chance: 0,
    recipes: [{ Lime: 1 }],
    unit: "sack",
    demandCoverage: {}
  },
  {
    name: "Ropes",
    warEconomyType: "strategic",
    tags: ["naval", "construction"],
    icon: "good-ropes",
    color: "#ba9773",
    value: TARRED_ROPE_VALUE,
    chance: 0,
    recipes: [
      { Hemp: ROPE_HEMP_PER_COIL, Tar: ROPE_TAR_PER_COIL },
      { Reeds: ROPE_REEDS_PER_COIL, Tar: ROPE_TAR_PER_COIL }
    ],
    unit: "coil",
    demandCoverage: { utilities: 1 }
  },
  {
    name: "Paper",
    warEconomyType: "luxury",
    tags: ["ritual", "educational"],
    icon: "good-paper",
    color: "#f5f5dc",
    value: 5,
    chance: 0,
    // The reed recipe takes the hemp recipe's 465 kg of fibre (about 19 bundles), as Ropes does.
    recipes: [{ Hemp: 1 }, { Reeds: REED_BUNDLES_PER_HEMP_WAIN }],
    unit: "ream",
    demandCoverage: {}
  },
  {
    name: "Ink",
    warEconomyType: "luxury",
    tags: ["ritual", "educational"],
    icon: "good-ink",
    color: "#000000",
    // A 120 L barrel (132 kg) at 12 times the grain price per kilogram, which was 2,960 times in the 1 L bottle
    // worth 7 (goods-physical-units.md §25). Ink keeps a lot's gain of about 3.
    value: 3.4,
    chance: 0,
    // Soot ink: a tenth of a barrel of oil burned for lampblack, or a tenth of a 60 kg bag of pigment.
    recipes: [{ Oil: 0.1 }, { Woad: 0.1 }],
    unit: "barrel",
    demandCoverage: {}
  },
  {
    name: "Books",
    warEconomyType: "luxury",
    tags: ["ritual", "educational"],
    icon: "good-books",
    color: "#deb887",
    value: 18,
    chance: 0,
    recipes: [
      { Paper: 1, Ink: INK_BARRELS_PER_BOOK },
      { Leather: 0.02, Ink: INK_BARRELS_PER_BOOK }
    ],
    unit: "volume",
    demandCoverage: { luxury: 1 },
    multipliers: { cultureType: { Nomadic: 0.2, Hunting: 0.5 } }
  },
  {
    name: "Sails",
    tags: ["naval"],
    icon: "good-sails",
    color: "#ffffff",
    // A 200 kg set of sailcloth (docs/plan/ship-value.md §6.3): a bale of linen, or 320 kg of the
    // heavier wool cloth, 0.08 of the 4 t Cloth lot so both legs cost about the same. Was a 1 t set
    // of value 50, mostly sewing labour.
    value: SAILS_SET_VALUE,
    chance: 0,
    recipes: [{ Cloth: SAILS_CLOTH_LOTS_PER_SET }, { Linen: 1 }],
    unit: "set",
    demandCoverage: { military: 1 }
  },
  {
    name: "Sloop",
    warEconomyType: "military",
    seaOnly: true,
    tags: ["naval"],
    icon: "good-sloop",
    color: "#9fd4ea",
    value: shipGoodValue("sloop"),
    chance: 0,
    unit: "ship",
    demandCoverage: { military: 0.5 },
    multipliers: { cultureType: { Naval: 2 } }
  },
  {
    name: "Caravel",
    warEconomyType: "military",
    seaOnly: true,
    tags: ["naval"],
    icon: "good-caravel",
    color: "#3d7ea6",
    value: shipGoodValue("caravel"),
    chance: 0,
    unit: "ship",
    demandCoverage: { military: 1.25 },
    multipliers: { cultureType: { Naval: 2 } }
  },
  {
    name: "Galleon",
    warEconomyType: "military",
    seaOnly: true,
    tags: ["naval"],
    icon: "good-galleon",
    color: "#163e5c",
    value: shipGoodValue("galleon"),
    chance: 0,
    unit: "ship",
    demandCoverage: { military: 3 },
    multipliers: { cultureType: { Naval: 2 } }
  },
  {
    name: "Boots",
    warEconomyType: "essential",
    tags: ["clothing", "military"],
    icon: "good-boots",
    color: "#d9e2ea",
    value: 7,
    chance: 0,
    // A lot is 20 pairs; a cowhide gives about 10 pairs, uppers and soles (docs/plan/leather-uses.md §4.1).
    recipes: [{ Leather: BOOTS_HIDES_PER_LOT }, { Furs: 0.5 }],
    unit: "pair",
    demandCoverage: { utilities: 1 }
  },
  {
    name: "Harnesses",
    warEconomyType: "military",
    tags: ["military"],
    icon: "good-harnesses",
    color: "#a0522d",
    // Materials plus labour at the 1300 wage (multiple 5) at 85% of value (docs/plan/wage-multiple-1300.md §4); was 10.
    value: 15,
    chance: 0,
    recipes: [
      { Leather: 20, "Iron Ingot": 0.25 },
      { Leather: 20, Bronze: 0.25 },
      { Leather: 20, "Copper Ingot": 0.25 }
    ],
    unit: "set",
    demandCoverage: { military: 1 },
    multipliers: { cultureType: { Nomadic: 1.2 } }
  },
  {
    name: "Barrels",
    ...WOOD_RECIPE_CONTRACTS.Barrels,
    tags: ["naval", "storage"],
    icon: "good-barrels",
    color: "#b46e3b",
    // Wood and the cooper's wage at the calibrated labor (about 0.06) with a margin
    // (ale-cask-repricing.md §3.2). The sources' 3d is about 0.02; it was 2.
    value: 0.1,
    chance: 0,

    unit: "barrel",
    // Catalogue coverage is kept for applyCalibration=false. When the flag is on,
    // craftDemandCalibration residualWeight 0 removes Barrels from the consumer denominator.
    demandCoverage: { utilities: 1 }
  },
  {
    name: "Bronze",
    warEconomyType: "strategic",
    tags: ["military"],
    icon: "good-bronze",
    color: "#e46f21",
    // Bell and pot metal: a tonne of nine parts copper to one of tin, with the smiths' 0.1 kg of charcoal a kg
    // (2 sacks, docs/plan/charcoal-value-1300.md §4.3.2, Decisions 17A and 19A). Its value is 1.25 × its materials
    // (35.2 × 0.9 + 9.5 × 0.1 + 2 × 0.05): 40.9. It was 10, with half a tonne of either metal making a tonne.
    value: 40.9,
    chance: 0,
    recipes: [{ "Copper Ingot": 0.9, "Tin Ingot": 0.1, Charcoal: 2 }],
    unit: "wagon",
    multipliers: { cultureType: { Highland: 1.2 } }
  },
  {
    name: "Tools",
    warEconomyType: "strategic",
    tags: ["construction", "military"],
    icon: "good-tools",
    color: "#808080",
    value: 14,
    chance: 0,
    recipes: [
      { "Iron Ingot": 0.5, Charcoal: 1 },
      { Bronze: 0.5, Charcoal: 1 }
    ],
    unit: "set",
    demandCoverage: { utilities: 1 }
  },
  {
    // Shoes for the working horses: 0.8 kg a breeding or old horse a year (docs/plan/iron-uses-1300.md §7.1, a model value).
    // The state buys them for the farm and cart horses from its farm budget, not the army's orders: a utility good
    // like the cauldrons, and essential in war (horses still need shoes), not military. The transport sink is the
    // smiths' catalogue's (smithingProductProgram.ts); the demand categories have no transport.
    name: "Horseshoes",
    warEconomyType: "essential",
    tags: ["utilities"],
    icon: "good-tools",
    color: "#7d7d7d",
    value: 3,
    chance: 0,
    recipes: [{ "Iron Ingot": 0.1, Charcoal: 0.2 }],
    unit: "set",
    demandCoverage: { utilities: 1 }
  },
  {
    // Rivets, hinges and fastenings: 0.05 kg a person a year (docs/plan/iron-uses-1300.md §7.1, a model value).
    name: "Nails",
    warEconomyType: "strategic",
    tags: ["construction"],
    icon: "good-tools",
    color: "#8a8a8a",
    value: NAILS_KEG_VALUE,
    chance: 0,
    recipes: [{ "Iron Ingot": 0.1, Charcoal: 0.2 }],
    unit: "keg",
    demandCoverage: { construction: 1 }
  },
  {
    // Pewter dishes, cups and flagons of the town households and the churches: tin with a fifth of lead,
    // the lay metal, cast in moulds (docs/plan/dyes-lead-pewter-1300.md §3.2). A 100 kg lot; model value.
    name: "Pewter",
    warEconomyType: "essential",
    tags: ["utilities"],
    icon: "good-tools",
    color: "#8f9499",
    value: PEWTER_LOT_VALUE,
    chance: 0,
    recipes: [{ "Tin Ingot": PEWTER_TIN_PER_LOT, "Lead Ingot": PEWTER_LEAD_PER_LOT }],
    unit: "lot",
    demandCoverage: {}
  },
  {
    // Cauldrons and hearth iron: 0.03 kg a person a year, bronze or iron (docs/plan/iron-uses-1300.md §7.1, a model value).
    name: "Cauldrons",
    warEconomyType: "strategic",
    tags: ["utilities"],
    icon: "good-tools",
    color: "#b07d4f",
    value: 4,
    chance: 0,
    recipes: [
      { Bronze: 0.1, Charcoal: 0.2 },
      { "Iron Ingot": 0.1, Charcoal: 0.2 }
    ],
    unit: "pot",
    demandCoverage: { utilities: 1 }
  },
  {
    name: "Arms",
    warEconomyType: "military",
    tags: ["military"],
    icon: "good-arms",
    color: "#333333",
    value: 24,
    chance: 0,
    recipes: [
      { "Iron Ingot": 0.5, Charcoal: 1, Leather: 0.5 },
      { Bronze: 0.5, Charcoal: 1, Leather: 0.5 }
    ],
    unit: "set",
    demandCoverage: { military: 1 }
  },
  {
    name: "Arrows",
    ...WOOD_RECIPE_CONTRACTS.Arrows,
    // Always available (not gated by gunpowderEraEnabled): fletching predates and outlasts
    // firearms, and hunters keep buying them for game alongside archer regiments (see the
    // "hunting" DemandCategory above). Consumed by archer units in militaryResources.ts.
    warEconomyType: "military",
    tags: ["military", "hunting"],
    icon: "good-arms",
    color: "#8b5a2b",
    value: 3,
    chance: 0,

    unit: "quiver",
    demandCoverage: { military: 0.5, hunting: 0.5 }
  },
  {
    name: "Gunpowder",
    // Recipe is a literal composition-by-weight for one 108 kg "barrel" (GUNPOWDER_SALTPETER_PER_BARREL), not an arbitrary cost bundle
    // like most other Goods recipes: 75% Saltpeter / 10% Sulfur / 15% Charcoal is the classic
    // "corned powder" ratio (Wikipedia's "Gunpowder" article cites the same figures) that
    // European powder-makers had already converged on by the Age of Exploration (~1450-1600,
    // this catalogue's default historicalPeriod — see technologyProgress.ts's
    // GUNPOWDER_ERA2_START_STAGE_BY_PERIOD, which seeds "cornedPowder" as already demonstrated
    // by this period) and which then endured essentially unchanged into the 19th century. The
    // previous 0.5/0.25/0.5 (40/20/40) split under-weighted Saltpeter relative to even the
    // earliest medieval hand-cannon formulas and doesn't correspond to any historical batch.
    // Second recipe: guncotton-style nitrocellulose propellant once industrial Nitric Acid is
    // available (Cotton nitrated by Nitric Acid, Sulfuric Acid as the dehydrating agent — see
    // Nitric Acid's own comment above) — the modern smokeless-propellant stage this comment used
    // to invite as a future addition. Stays the same Good/unit/consumers rather than a separate
    // "Smokeless Powder": to Muskets/Artillery/Bullets and militaryResources.ts, Gunpowder is
    // just "propellant" regardless of which chemistry produced this batch.
    warEconomyType: "military",
    tags: ["military"],
    icon: "good-gunpowder",
    color: "#b0c4de",
    value: 12,
    chance: 0,
    recipes: [
      {
        Saltpeter: GUNPOWDER_SALTPETER_PER_BARREL,
        Sulfur: GUNPOWDER_SULFUR_PER_BARREL,
        Charcoal: GUNPOWDER_CHARCOAL_PER_BARREL
      },
      { Cotton: 0.2, "Nitric Acid": 0.3, "Sulfuric Acid": 0.1 }
    ],
    unit: "barrel",
    // State arsenals procure powder through Metallurg work orders. Letting every Burg's
    // population-proportional military demand buy it first strands tiny local batches and
    // prevents the state supply chain from accumulating tradeable stock.
    demandCoverage: {}
  },
  {
    name: "Bullets",
    // Gunpowder-era good (see GUNPOWDER_ERA_GOODS below): shot for the same firearm units that
    // consume Gunpowder as propellant. Also bought by civilian hunters once firearms exist,
    // same dual-use split as Arrows. Consumed by firearm units in militaryResources.ts.
    warEconomyType: "military",
    tags: ["military", "hunting"],
    icon: "good-lead",
    color: "#5c5c5c",
    // Repriced over ore and charcoal: SMELTED_METAL_REPRICING.
    // Materials plus labour at the 1300 wage (multiple 5) at 85% of value (docs/plan/wage-multiple-1300.md §4); was 9.
    value: 17,
    chance: 0,
    recipes: [{ "Lead Ingot": 1 }],
    unit: "pouch",
    // Military consumption is fulfilled by state work orders; civilian hunters remain a
    // legitimate retail sink for ammunition.
    demandCoverage: { hunting: 0.4 }
  },
  {
    name: "Muskets",
    ...WOOD_RECIPE_CONTRACTS.Muskets,
    // Wrought-iron barrel, forge-welded: the iron route needs the high-temperature furnace (docs/plan/iron-uses-1300.md §7.4).
    recipeTechnologies: ["highTempFurnace"],
    // Gunpowder-era good (see GUNPOWDER_ERA_GOODS above): the personal firearm itself, distinct
    // from Gunpowder (propellant) and Bullets (shot) above and from Artillery (the crew-served
    // heavy gun) below. Firearm units draw this per head instead of the generic Arms set —
    // see militaryResources.ts's arms/muskets demand split and metallurgWork.ts's matching
    // stateForcePlans() entry, the same headcount-driven pipeline Artillery already uses below.
    // Value calibrated ~1.5x Arms (24): a standardized flintlock cost meaningfully more than a
    // sword by the Age of Exploration, but firearms were no longer the rare curiosity they were
    // a century earlier (see GUNPOWDER_ERA_PRICE_MULTIPLIER for how much pricier they were then).
    warEconomyType: "military",
    tags: ["military"],
    icon: "good-musket",
    color: "#efe6d6",
    value: 35,
    chance: 0,

    unit: "piece",
    // Economy production is aggregated by market, so one trade lot represents a small batch
    // of firearms rather than an indivisible real-world musket.
    retailLotSize: 0.01,
    // Personal firearms are state-procured equipment, not a generic Burg demand good.
    demandCoverage: {}
  },
  {
    name: "Artillery",
    // Value bumped from an earlier 70 (2026-08): a cast cannon's cost was overwhelmingly in
    // specialized founding/boring labor and tooling rather than raw material, historically
    // putting a single quality gun's value well above a Musket. A good cannon rivaled a small
    // craft's value (Sloop 108, shipGoodValue()), but a proper ocean-going ship remained a much
    // larger capital asset than any single gun: Arms 24 < Muskets 35 < Sloop 108 < Artillery 120 <
    // Caravel 215 < Galleon 1,079.
    warEconomyType: "military",
    tags: ["military"],
    icon: "good-artillery",
    color: "#cd7f32",
    value: 120,
    chance: 0,
    recipes: [
      { "Iron Ingot": 2, Charcoal: 1 },
      { Bronze: 1, Charcoal: 1 }
    ],
    // The iron route casts iron guns, so it needs the high-temperature furnace (docs/plan/iron-uses-1300.md §7.3).
    // Bronze founding, the 1300 route, stays open.
    recipeTechnologies: ["highTempFurnace", undefined],
    unit: "cannon",
    // As with Muskets, market production represents an aggregate of foundry output.
    retailLotSize: 0.01,
    // Cannon are state-owned capital equipment. State Metallurg work orders model their
    // procurement and maintenance; ordinary Burg population demand must not create civilian
    // artillery purchases that crowd out the firearm supply chain.
    demandCoverage: {}
  },
  {
    name: "Coins",
    // Currency stock is owned by MintLedger. This Good represents exchange and mint services,
    // not a second physical supply of coins that would duplicate Gold/Silver/Copper value.
    tags: ["currency", "service"],
    icon: "good-coins",
    color: "#ffd700",
    value: 45,
    chance: 0,
    unit: "service",
    demandCoverage: { utilities: 0.25 }
  },
  {
    name: "Jewelry",
    tags: ["luxury"],
    icon: "good-jewelry",
    color: "#34861b",
    value: 55,
    chance: 0,
    // Ivory's own value (35) is high enough that a full 1-unit share made the two Ivory legs below
    // cost exactly 55 (1*35 + 0.5*40, or 1*35 + 1*20) — precisely equal to Jewelry's own value. Since
    // Jewelry isn't in foodProcessingEconomics.ts's FOOD_PROCESSING_GOODS margin-allowance set,
    // production-generator.ts's hasViableFoodProcessingMargin() requires saleValue strictly greater
    // than ingredientCost, so both legs were mathematically dead recipes (never selected, same failure
    // mode Wine hit pre-546dba34). Halved to 0.5 (still a generous "half a tusk per piece" ratio) to
    // bring their cost down to 37.5, a ~47% margin in line with the other legs' 37.5–53% range.
    // Metals are in kg at coin value (docs/plan/money-supply-mint.md §11.2): 0.4 kg of gold (22) or
    // 3 kg of silver plate (15) per piece.
    recipes: [
      { Gemstones: 1, "Gold Ingot": 0.4 },
      { Pearls: 1, "Gold Ingot": 0.4 },
      { Amber: 2, "Gold Ingot": 0.4 },
      { Ivory: 0.5, "Gold Ingot": 0.4 },
      { Coral: 1, "Gold Ingot": 0.4 },
      { Gemstones: 1, "Silver Ingot": 3 },
      { Pearls: 1, "Silver Ingot": 3 },
      { Amber: 2, "Silver Ingot": 3 },
      { Ivory: 0.5, "Silver Ingot": 3 },
      { Coral: 1, "Silver Ingot": 3 }
    ],
    unit: "piece",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Preserved food",
    tags: ["food", "preservedFood"],
    icon: "good-salted-fish",
    color: "#c2b280",
    // Bumped from 5 to 6 (2026-08-12, docs/simulation/salt-logistics.md value audit): at 5, five of
    // the recipes below (Shellfish/Game/Pig + Salt, Game/Pig + Vinegar) cost exactly 5 — Shellfish/
    // Game/Pig are all value 2, and Salt/0.5*Vinegar are both value 3, so 2+3=5 ties this good's own
    // value on the nose. Preserved food isn't in foodProcessingEconomics.ts's FOOD_PROCESSING_GOODS
    // margin-allowance set, so production-generator.ts's hasViableFoodProcessingMargin() requires
    // saleValue strictly greater than ingredientCost; an exact tie made those five legs mathematically
    // dead recipes (never selected, same failure mode Wine hit pre-546dba34) regardless of local Salt
    // supply — silently defeating salt-logistics.md §5's premise that surplus Salt feeds this recipe.
    // +1 gives every leg a positive margin (20%–200%) without disturbing Salt's own value, which is
    // anchored to the bag/kg conversion documented in salt-logistics.md.
    value: 6,
    chance: 0,
    recipes: [
      { Fish: 1, Salt: 1 },
      { Shellfish: 1, Salt: 1 },
      { Cattle: 0.25, Salt: 1 },
      { Game: 1, Salt: 1 },
      { Sheep: 1, Salt: 1 },
      { Pig: 1, Salt: 1 },
      { Fish: 1, Vinegar: 0.5 },
      { Cattle: 0.25, Vinegar: 0.5 },
      { Game: 1, Vinegar: 0.5 },
      { Sheep: 1, Vinegar: 0.5 },
      { Pig: 1, Vinegar: 0.5 },
      PRESERVED_FISH_WOOD_RECIPE
    ],
    byproducts: [
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      PRESERVED_FISH_ASH
    ],
    unit: "wain",
    demandCoverage: { food: 1 }
  },
  {
    name: "Vinegar",
    tags: ["food", "preservative"],
    icon: "good-vinegar",
    color: "#9b111e",
    // Bumped from 5 alongside Wine's Phase 4 value increase, to clear { Wine: 1 }'s then-cost of 6.
    // 2026-08-08 (docs/temp/0807-alcoholic.md): Wine's own value rose to 8, so the Wine-leg amount
    // below was reduced from 1 to 0.75 (8 * 0.75 = 6) to keep clearing this unchanged value instead of
    // bumping Vinegar's value itself — which would ripple into Cheese/Preserved food's own { Vinegar }
    // recipe legs (both price off Vinegar's value transitively) the same way the original comment on
    // Wine warned about.
    // 2026-08-12 correction: "left at breakeven deliberately, same as Wine pre-fix" was the wrong
    // mental model. hasViableFoodProcessingMargin()'s strict saleValue > ingredientCost check doesn't
    // make an exact-tie recipe merely *lose* to the { Honey: 1 } alternative — it makes it categorically
    // unselectable (a market with plentiful Wine but no Honey could never produce Vinegar at all), the
    // same structural bug this test file's margin regression test now catches for Preserved food/
    // Jewelry. Reduced 0.75 -> 0.7 (cost 5.6, ~7% margin) instead of touching Vinegar's own value, to
    // keep the Wine leg alive as a fallback while staying clearly worse than Honey's ~50% margin.
    value: 6,
    chance: 0,
    recipes: [{ Wine: 0.7 }, { Honey: 1 }],
    unit: "barrel",
    demandCoverage: { utilities: 0.5 }
  },
  {
    // A rural, cell-local dairy-headcount-driven harvest good (dairy.ts's getMilkOutput(), wired
    // into production-utils.ts's getRuralProductionContributions() the same way Grapes is) — it can
    // only be produced in a cell that itself has local Cattle/Sheep/Goats, never another cell's or a
    // pooled market's stock. `freshFood` (no refrigeration) keeps long-haul caravan trade
    // uneconomical without a bespoke non-tradeable flag — see dairy.ts's module doc-comment (Phase K,
    // 2026-08-07, docs/plan/fauna-biome-realism.md §3) for the full history, including why Cheese
    // (below) went back to consuming this as a recipe ingredient instead of computing itself
    // directly the way this good does.
    name: "Milk",
    tags: ["food", "freshFood"],
    icon: "good-milk",
    color: "#f5f0e6",
    value: 1,
    chance: 0,
    unit: "1,000 L dairy lot",
    freshFood: {
      householdDemandPerPopulationMonth: getDairyTargets("europe1300").freshMilkLitersPerPersonYear / 12,
      householdDemandReferencePeoplePerPoint: 1000,
      // In dispersed dairy households, only a small source-side share can be drunk before souring.
      // The rest is deliberately planned for Cheese rather than treated as town-wide fresh milk.
      maxFreshHouseholdShare: 0.05,
      preservationLaborPerUnit: 0.08
    }
  },
  {
    // Standardized 1:10,000 liquid rennet recovered from eligible slaughtered calves.
    // Unspecified live-animal market heads cannot substitute for unweaned calf stomachs.
    name: "Rennet",
    tags: ["preservative"],
    icon: "good-rennet",
    color: "#e8d5c4",
    // Price remains a model value pending quantity-linked historical evidence (T13).
    value: 40,
    chance: 0,
    unit: "barrel",
    demandCoverage: {}
  },
  {
    // Wood ash — a cheap alkaline coagulant/preservative used historically in some traditional
    // cheeses (alongside surface mold/acidity control), added 2026-08-07 (docs/plan/
    // fauna-biome-realism.md §3 Phase N, docs/temp/0807-cheese.md) as Cheese's third coagulant path.
    // No recipe: the market buys the towns' hearth ash (hearthAsh.ts) and the ash of kilns, stills
    // and smokehouses comes as their byproduct (docs/plan/wood-ash-potash.md).
    name: "Ash",
    tags: ["construction"],
    icon: "good-ash",
    color: "#b8b8b0",
    value: ASH_SACK_VALUE,
    chance: 0,
    unit: "sack",
    // No construction share: at the price of ash a share of the towns' building budget bought it by
    // the hundred sacks. Ash goes to potash and cheese (docs/plan/wood-ash-potash.md §3).
    demandCoverage: {}
  },
  {
    // Cheese consumes Milk (above) rather than Cattle/Sheep/Goats headcount directly — Milk's own
    // cell-local production keeps Cheese-making geographically tied to where the dairy animals are,
    // while Cheese itself stays a normal burg-craft recipe good so Salt/Vinegar demand and craft
    // employment flow through the standard pipeline (2026-08-07 Phase K, see dairy.ts and Milk above).
    // Rennet/Ash recipe variants added 2026-08-07 (Phase N, docs/temp/0807-cheese.md) so Cheese-making
    // isn't bottlenecked behind a single scarce coagulant good — four independent raw-material paths
    // now compete for the same Milk surplus instead of one.
    name: "Cheese",
    tags: ["food", "preservedFood"],
    icon: "good-cheese",
    color: "#f5e1a4",
    value: 14,
    chance: 0,
    recipes: [
      { Milk: MILK_LOTS_PER_CHEESE_LOT, Salt: 0.25 },
      { Milk: MILK_LOTS_PER_CHEESE_LOT, Vinegar: 0.25 },
      { Milk: MILK_LOTS_PER_CHEESE_LOT, Rennet: RENNET_BARRELS_PER_CHEESE_LOT },
      { Milk: MILK_LOTS_PER_CHEESE_LOT, Ash: 0.15 }
    ],
    unit: "1,000 kg cheese lot"
  },
  {
    // A second-stage processing good — smoking a finished Cheese for extended shelf life and flavor,
    // not a Milk-coagulation method itself (docs/temp/0807-cheese.md's own distinction). Added
    // 2026-08-07 (Phase N) partly as an additional Milk sink (indirectly, via consuming more Cheese)
    // and partly as a genuine higher-value export good — real-map testing found Milk supply
    // (even after this session's yield-rate cut, see dairy.ts) still outpacing what plain Cheese
    // demand alone could absorb.
    name: "Smoked Cheese",
    ...WOOD_RECIPE_CONTRACTS["Smoked Cheese"],
    tags: ["food", "luxury"],
    icon: "good-smoked-cheese",
    color: "#c68642",
    value: 20,
    chance: 0,

    unit: "wain",
    demandCoverage: { food: 0.5, luxury: 0.5 }
  },
  {
    name: "Egg",
    tags: ["food"],
    icon: "good-egg",
    color: "#f0e2b6",
    // 2026-08-12 (goods-generator.test.ts margin regression test): was 1, tying { Chicken: 1 }'s cost
    // of 1 exactly — same dead-recipe failure class as Ash/Preserved food/Jewelry/Vinegar above. Raised
    // to 1.5 for a 50% margin, matching Flour's/Ash's own single-ingredient-conversion pattern.
    value: 1.5,
    chance: 0,
    recipes: [{ Chicken: 1 }],
    unit: "basket",
    demandCoverage: { food: 1 }
  },
  {
    name: "Beer",
    tags: ["food", "beverage"],
    icon: "good-beer",
    color: "#fbb117",
    // A 1,010 kg tun at 0.67 times the grain price per kilogram: town ale at a penny a gallon with wheat at
    // 6s a quarter (Assize of Ale, Dyer; ale-cask-repricing.md). It was 2.4 (1.1 times, goods-physical-units.md
    // §29), which made the ale demand cost town households about all of their income.
    value: 1.5,
    chance: 0,
    recipes: [
      // Beer may use locally traded cereal crops. It must never consume the
      // Food Ledger's abstract staple-equivalent accounting unit.
      // Each in casks, pots or bottles: whichever the brewer can get cheapest (returnableContainers.ts).
      ...(["Barley", "Wheat", "Rye", "Oats"] as const).flatMap(grain =>
        withDrinkContainers("Beer", { [grain]: GRAIN_WAINS_PER_ALE_CASK })
      )
    ],
    // Casks circulate back to coopers; the recipe consumes only replacement/repair material.
    // Honey drinks are Mead's, not ordinary small ale's.
    unit: "1,000 L ale tun",
    demandCoverage: {}
  },
  {
    // Cider and perry ferment pressed apple or pear juice directly. They do
    // not use Pomace, which represents the grape skins and seeds left after
    // wine pressing and has its own low-cost secondary beverage path.
    name: "Cider",
    tags: ["food", "beverage", "orchardDrink"],
    icon: "good-beer",
    color: "#d99a32",
    // Priced as ale, per kilogram, by the tun (§29); the 200 L cask was 4.
    value: 2.4,
    chance: 0,
    recipes: withDrinkContainers("Cider", { Apples: ORCHARD_FRUIT_LOTS_PER_FERMENTED_CASK }),
    unit: "1,000 L cider tun",
    demandCoverage: {}
  },
  {
    name: "Perry",
    tags: ["food", "beverage", "orchardDrink"],
    icon: "good-beer",
    color: "#d7b84a",
    // Priced as ale, per kilogram, a little over cider, by the tun (§29); the 200 L cask was 4.5.
    value: 2.5,
    chance: 0,
    recipes: withDrinkContainers("Perry", { Pears: ORCHARD_FRUIT_LOTS_PER_FERMENTED_CASK }),
    unit: "1,000 L perry tun",
    demandCoverage: {}
  },
  {
    // The drink of the lands without vines: honey boiled in water and fermented, one part to four
    // (docs/plan/mead.md). Town brewers make it from the market's honey; country people make theirs
    // at home within the household honey.
    name: "Mead",
    tags: ["food", "beverage"],
    icon: "good-beer",
    color: "#e0a526",
    value: MEAD_TUN_VALUE,
    chance: 0,
    recipes: withDrinkContainers("Mead", { Honey: HONEY_BARRELS_PER_MEAD_LOT }),
    unit: "1,000 L mead tun",
    demandCoverage: {}
  },
  {
    name: "Pomace Wine",
    tags: ["food", "beverage"],
    icon: "good-wine",
    color: "#b08968",
    // Below ale, as a drink of pressed skins (§29); it was 2.
    value: 0.3,
    chance: 0,
    recipes: [{ Pomace: POMACE_LOTS_PER_POMACE_WINE_CASK, Barrels: 0.08 }],
    unit: "200 L cask",
    demandCoverage: { food: 0.15 }
  },
  {
    name: "Liquor",
    ...WOOD_RECIPE_CONTRACTS.Liquor,
    tags: ["food", "luxury", "beverage"],
    icon: "good-liquor",
    color: "#8a0303",
    value: 12,
    chance: 0,

    unit: "vessel",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Candles",
    tags: ["luxury", "ritual"],
    icon: "good-candles",
    color: "#fffacd",
    value: 14,
    chance: 0,
    // 100 kg of wax (or oil) candles for the church and the great households, from 100 kg of beeswax (one
    // block) or a barrel of oil. The honey leg is gone: wax is 1 kg in 20 of the honey harvested, so 100 kg
    // of candles would cost 2 t of honey (§26). The homes' tallow dips are Tallow Candles (docs/plan/candle-split.md).
    recipes: [{ Oil: 1 }, { Beeswax: 1 }],
    unit: "block",
    demandCoverage: { utilities: 0.5, luxury: 0.5 }
  },
  {
    name: "Soap",
    tags: ["luxury", "ritual"],
    icon: "good-soap",
    color: "#e0e4cc",
    value: SOFT_SOAP_VALUE,
    chance: 0,
    // The cheap soft (black) soap of tallow and wood-ash lye. Olive oil soap is the dearer white
    // hard soap, Castile Soap (docs/plan/soap-by-period.md §3.2). Second recipe: once industrial
    // Caustic Soda is available (see its own comment above) — NaOH is a stronger saponifying
    // alkali than wood-ash Potash, hence the lower ratio. The fat comes rendered as Tallow
    // (slaughter.ts), not as a live cow (docs/plan/soap-value-1300.md §3).
    recipes: [
      { Tallow: TALLOW_BARRELS_PER_SOFT_SOAP, Potash: POTASH_BARRELS_PER_SOFT_SOAP },
      { Tallow: TALLOW_BARRELS_PER_SOFT_SOAP, "Caustic Soda": CAUSTIC_SODA_BARRELS_PER_SOFT_SOAP }
    ],
    unit: "barrel",
    demandCoverage: { utilities: 0.4, luxury: 0.6 }
  },
  {
    // The white hard soap of Castile and Marseille, olive oil boiled with barilla lye, shipped to
    // Flanders and England (docs/plan/castile-soap.md). Soda ash takes the barilla's place once known.
    name: "Castile Soap",
    tags: ["luxury", "ritual"],
    icon: "good-soap",
    color: "#f3efe0",
    value: CASTILE_SOAP_VALUE,
    chance: 0,
    recipes: [
      { Oil: SOAP_OIL_BARRELS_PER_BARILLA_SOAP, Barilla: BARILLA_BARRELS_PER_SOAP },
      { Oil: SOAP_OIL_BARRELS_PER_BARILLA_SOAP, "Soda Ash": SODA_ASH_BARRELS_PER_CASTILE_SOAP }
    ],
    unit: "barrel",
    demandCoverage: { utilities: 0.4, luxury: 0.6 }
  },
  {
    name: "Perfume",
    tags: ["luxury", "ritual"],
    icon: "good-perfume",
    color: "#ff69b4",
    value: 28,
    chance: 0,
    recipes: [
      { Olives: 1, Incense: 0.25, Glass: 0.5 },
      { Olives: 1, Game: 2, Glass: 0.5 },
      { Liquor: 0.25, Incense: 0.25, Whales: 0.5, Ceramics: 0.5 }
    ],
    unit: "bottle",
    demandCoverage: { luxury: 2 }
  },
  // Appended to preserve stable IDs for the existing default catalogue.
  {
    name: "Peat",
    tags: ["fuel"],
    icon: "good-peat",
    color: "#d5e0c8",
    // A 200 kg bale gives the heat of 200/6,500 of a Wood pile; priced at Wood's value per heat
    // (docs/plan/saltworks-fuel-procurement.md §2.3).
    value: PEAT_BALE_VALUE,
    chance: 3,
    distribution: 'biomeTag("wetland") && biomeTag("cold") || biomeTag("wetland") && random(35)',
    unit: "bale",
    demandCoverage: { utilities: 0.5 },
    biomeOutputByTag: { wetland: 0.04 }
  },
  {
    name: "Resin",
    tags: ["naval", "ritual"],
    icon: "good-resin",
    color: "#d8912e",
    value: 6,
    chance: 2,
    distribution:
      'biomeTag("forest") && biomeTag("cold") || biomeTag("forest") && biomeTag("mountain") || biomeTag("forest") && random(25)',
    unit: "barrel",
    demandCoverage: { utilities: 0.3, luxury: 0.2 },
    biomeOutputByTag: { forest: 0.03 }
  },
  {
    name: "Medicinal herbs",
    tags: ["luxury", "ritual"],
    icon: "good-medicinal-herbs",
    color: "#668f4d",
    value: 10,
    chance: 2,
    distribution:
      'biomeTag("forest") && biomeTag("mountain") || biomeTag("forest") && biomeTag("wetland") || biomeTag("forest") && random(25)',
    unit: "bundle",
    demandCoverage: { luxury: 0.6 },
    biomeOutputByTag: { forest: 0.025 }
  },
  {
    name: "Shellfish",
    tags: ["food", "aquatic", "freshFood"],
    icon: "good-shellfish",
    color: "#b8c2ad",
    value: 2,
    chance: 3,
    distribution:
      'coastalHabitat("rockyIntertidal", "tidalFlat") || nearshoreHabitat("rockyReef", "coralReef", "seagrassMeadow")',
    unit: "basket",
    freshFood: { householdDemandPerPopulationMonth: 0.15, preservationLaborPerUnit: 0.1 },
    demandCoverage: { food: 0.8 }
  },
  {
    name: "Reeds",
    tags: ["construction", "clothing"],
    icon: "good-reeds",
    color: "#9aaf64",
    // 25 kg wetland reed bundle at about 0.4 SP/t, two to five times thatching stubble and rushes around 1300
    // (docs/plan/bulk-building-materials-1300.md §4.1; was 0.05, before it 1).
    value: 0.01,
    chance: 3,
    distribution: 'biomeTag("wetland") || river()',
    unit: "bundle",
    demandCoverage: { utilities: 0.4 },
    biomeOutputByTag: { wetland: 0.06 }
  },
  {
    name: "Goats",
    tags: ["food", "clothing", "supply", "liveAnimal"],
    icon: "good-goats",
    color: "#a98f75",
    // Model value: no c.1300 English goat price was found, so a goat is priced as a sheep
    // (docs/plan/livestock-values-1300.md §3); was 3.
    value: 0.17,
    chance: 3,
    distribution: 'biomeTag("scrub") || biomeTag("mountain") || biomeTag("dry") && random(50)',
    unit: "head",
    demandCoverage: { food: 0.8, utilities: 0.2 },
    biomeOutputByTag: { scrub: 0.1, mountain: 0.08, dry: 0.06 }
  },
  {
    name: "Pig",
    warEconomyType: "essential",
    tags: ["food", "liveAnimal"],
    icon: "good-pig",
    color: "#e8a0a0",
    // A bacon pig at 5s on the Berkeley estates in 1281-1307, some 226 kg of wheat
    // (docs/plan/livestock-values-1300.md §3); was 2.
    value: 0.5,
    chance: 3,
    // Forest pannage (mast/acorns) and village scrap-feeding, not open grassland droving — pigs
    // historically don't herd well over long distances or arid/nomadic terrain (unlike sheep/goats).
    distribution: 'biomeTag("forest") || (biomeTag("arable") && random(60))',
    unit: "head",
    demandCoverage: { food: 1 },
    multipliers: { cultureType: { Nomadic: 0.2 } },
    biomeOutputByTag: { forest: 0.08, arable: 0.05 }
  },
  {
    name: "Chicken",
    warEconomyType: "essential",
    tags: ["food", "liveAnimal"],
    icon: "good-chicken",
    color: "#d9c589",
    // A hen at ~1.5d on c.1300 English estates (~1/12 of a fat sheep at 1s 6d = 0.17); was 1.
    value: 0.015,
    chance: 4,
    distribution: "habitability() && random(85)",
    unit: "head",
    demandCoverage: { food: 1 },
    biomeOutputByTag: { arable: 0.04, grassland: 0.03 }
  },
  // Raw-material / processed-good chains: sheared/grown fiber feeds Cloth & Linen so textile
  // manufacturing has an actual import-raw/export-finished trade loop instead of consuming the
  // live-animal Good directly (see docs discussion on medieval wool/flax trade).
  {
    // Renewable, cell-local shearing yield (woolProduction.ts's getWoolOutput(), wired into
    // production-utils.ts's getRuralProductionContributions() the same way Milk is) — driven by
    // this cell's own live Sheep headcount, never consuming/culling it. Replaces the earlier
    // `recipes: [{ Sheep: 1 }]` (found 2026-08-08: that modeled "make 1 Wool" as "slaughter 1
    // Sheep" 1:1, the same treatment Leather correctly uses for Cattle/Game/Horses/Camels — but
    // wool is sheared, not slaughtered. Worse, it put "buy Sheep to make Wool" in direct
    // competition with Sheep's own `demandCoverage.food`-driven retail sale inside the SAME
    // per-burg production-decision slot every cycle; food's larger DEMAND_TARGET_FACTORS weight
    // meant Wool essentially never won that comparison — 0 stock/0 sales over a full year on a real
    // map despite ample Sheep supply. Mirroring dairy.ts's Milk pattern removes the competition
    // entirely: Wool is now a byproduct of the standing herd, produced whether or not any Sheep are
    // also sold as food that month. Cloth (goods-generator.ts, below) stays an ordinary burg-craft
    // recipe good consuming this — see dairy.ts's module doc-comment for why that half of the
    // pattern (Milk/Wool direct, Cheese/Cloth recipe-based) keeps craft employment and guild
    // participation intact. See docs/plan/fauna-biome-realism.md's Wool/Sheep investigation.
    name: "Wool",
    tags: ["clothing"],
    icon: "good-wool",
    color: "#f2e9d8",
    // 1,000 fleeces = 1.5 t at 12 times the grain price per kilogram: the wool of c.1300 cheap cloth
    // (docs/plan/wool-chain-prices-1300.md §3); was 13.
    value: 39,
    chance: 0,
    unit: "fleece"
  },
  {
    name: "Flax",
    tags: ["clothing"],
    icon: "good-flax",
    color: "#8faee0",
    // A 25 kg bundle at 5.6 times the grain price per kilogram: fibre, below the linen it makes (§24).
    value: 0.3,
    chance: 3,
    distribution: '(biomeTag("arable") && river()) || (biomeTag("wetland") && random(40))',
    unit: "bundle",
    multipliers: { cultureType: { River: 1.4, Lake: 1.2 } },
    biomeOutputByTag: { arable: 0.05, wetland: 0.03 }
  },
  {
    name: "Linen",
    warEconomyType: "strategic",
    tags: ["clothing"],
    icon: "good-linen",
    color: "#f5f0e6",
    // A 200 kg bale (10 bolts of 20 kg) at 18.6 times the grain price per kilogram, in the sources' range
    // (goods-physical-units.md §24); the bolt was worth 6, 140 times. Linen keeps a lot's gain of about 5.
    value: 8,
    chance: 0,
    recipes: TEXTILE_RECIPES.Linen,
    unit: "bale",
    demandCoverage: { utilities: 0.2 }
  },
  {
    name: "Cotton",
    tags: ["clothing"],
    icon: "good-cotton",
    color: "#f5f5f0",
    value: 2,
    chance: 3,
    distribution: 'biomeTag("arable") && minTemp(20) && random(50)',
    unit: "bale",
    biomeOutputByTag: { arable: 0.03 }
  },
  {
    name: "Tallow",
    tags: ["fuel"],
    icon: "good-tallow",
    color: "#e8d9b8",
    value: 2,
    chance: 0,
    // No recipe: tallow is rendered from the slaughtered herd by weight (slaughter.ts). The old
    // { Cattle: 0.3 } leg gave a cow 3.3 barrels, 360 kg (goods-physical-units.md §40).
    unit: "barrel",
    demandCoverage: { utilities: 0.3 }
  },
  {
    // Fresh meat of the slaughtered herd offtake, sold to the towns the month it is killed
    // (docs/plan/livestock-meat-sales.md). No recipe or demand coverage: slaughter.ts makes and
    // settles it, so it never stands in stock for craft or trade.
    name: "Meat",
    tags: ["food", "freshFood"],
    icon: "good-game",
    color: "#b5524a",
    // A wain at 2.5 times grain by the kilogram, from c.1300 English livestock and wheat prices (§2.2).
    value: MEAT_WAIN_VALUE,
    chance: 0,
    unit: "wain"
  },
  {
    name: "Beeswax",
    tags: ["ritual"],
    icon: "good-beeswax",
    color: "#f0c419",
    // A 100 kg block at 45 times the grain price per kilogram, as the sources have it (goods-physical-units.md §26).
    // It has no recipe: the comb comes with the honey harvest (production-utils.ts BEESWAX_LOTS_PER_HONEY_LOT).
    value: 9.7,
    chance: 0,
    unit: "block",
    demandCoverage: { utilities: 0.1 }
  },
  {
    name: "Flour",
    warEconomyType: "essential",
    tags: ["food"],
    icon: "good-flour",
    color: "#efe1c1",
    // A 50 kg sack at 1.5 times the grain price per kilogram (goods-physical-units.md §21). It is milled
    // from 62.5 kg of grain (0.134 wain), and covers the 0.1 wain of food that 50 kg of flour does.
    value: 0.16,
    chance: 0,
    recipes: [{ Grain: 0.134 }],
    unit: "sack",
    demandCoverage: { food: 0.1 }
  },
  {
    name: "Bread",
    warEconomyType: "essential",
    tags: ["food"],
    icon: "good-bread",
    color: "#d9a66c",
    // 20 kg at 1.9 times the grain price per kilogram (goods-physical-units.md §21). It is baked from
    // 15 kg of flour (0.3 sack) and covers the 0.03 wain of food that 20 kg of bread does.
    value: 0.08,
    chance: 0,
    recipes: [{ Flour: 0.3 }],
    unit: "loaf",
    demandCoverage: { food: 0.03 }
  },
  {
    name: "Timber",
    ...WOOD_RECIPE_CONTRACTS.Timber,
    warEconomyType: "strategic",
    tags: ["construction"],
    icon: "good-timber",
    color: "#7a5230",
    value: 3,
    chance: 0,

    unit: "beam",
    demandCoverage: { construction: 0.5 }
  },
  {
    name: "Alum",
    warEconomyType: "luxury",
    tags: ["mineral"],
    icon: "good-alum",
    color: "#e0d8c8",
    value: 9,
    chance: 1,
    distribution: "minHeight(50) || (minHeight(25) && elevation())",
    unit: "sack",
    demandCoverage: { luxury: 0.2 },
    multipliers: { cultureType: { Highland: 1.4 } }
  },
  {
    name: "Potash",
    warEconomyType: "strategic",
    tags: ["mineral"],
    icon: "good-potash",
    color: "#c9c2a6",
    value: POTASH_BARREL_VALUE,
    chance: 0,
    // Refining the soluble alkali from Wood ash makes a compact, durable industrial input
    // suitable for long-distance glass and soap trade.
    recipes: [{ Ash: POTASH_ASH_PER_UNIT }],
    unit: "barrel",
    demandCoverage: { utilities: 0.3 }
  },
  {
    // Plant soda ash, burned from the saltworts of warm salt shores into hard grey cakes and
    // shipped to the glasshouses of the ports (docs/plan/barilla.md).
    name: "Barilla",
    warEconomyType: "strategic",
    tags: ["industrial"],
    icon: "good-barilla",
    color: "#a9a48c",
    value: BARILLA_BARREL_VALUE,
    chance: 3,
    distribution: BARILLA_DISTRIBUTION,
    unit: "barrel"
  },
  {
    // A bulky, low-value smelter residue. It is locally useful as fill or aggregate, but is
    // intentionally not a source of Wood ash or a primary long-distance export.
    name: "Slag",
    tags: ["construction", "industrialWaste"],
    icon: "good-stone",
    color: "#4f4a45",
    value: 0.5,
    chance: 0,
    unit: "wain",
    demandCoverage: { construction: 0.1 }
  },
  {
    name: "Ivory",
    warEconomyType: "luxury",
    tags: ["luxury"],
    icon: "good-ivory",
    color: "#fff8dc",
    value: 35,
    chance: 0,
    recipes: [{ Elephants: 0.2 }],
    unit: "tusk",
    demandCoverage: { luxury: 0.8 }
  },
  {
    name: "Coral",
    warEconomyType: "luxury",
    tags: ["luxury", "aquatic"],
    icon: "good-coral",
    color: "#ff6f61",
    value: 16,
    chance: 2,
    distribution: 'nearshoreHabitat("coralReef")',
    unit: "branch",
    demandCoverage: { luxury: 0.5 },
    multipliers: { cultureType: { Naval: 1.4 } }
  },
  {
    name: "Stockfish",
    warEconomyType: "essential",
    tags: ["food", "preservative", "preservedFood"],
    icon: "good-stockfish",
    color: "#c9b896",
    value: 4,
    chance: 0,
    recipes: [{ Fish: 1 }],
    unit: "bundle",
    demandCoverage: { food: 0.8 }
  },
  {
    name: "Spinning Wheel",
    ...WOOD_RECIPE_CONTRACTS["Spinning Wheel"],
    tags: ["construction"],
    icon: "good-spinning-wheel",
    color: "#6b4226",
    value: 12,
    chance: 0,

    unit: "wheel",
    demandCoverage: { utilities: 0.5 }
  },
  // Gift / court luxury finishes — docs/plan/characters/backstory-profile.md §6.5.5
  {
    name: "Artworks",
    warEconomyType: "luxury",
    tags: ["luxury", "gift", "art"],
    icon: "good-artworks",
    color: "#c45c26",
    value: 32,
    chance: 0,
    recipes: [
      { Woad: 1, Paper: 1, Ink: INK_BARRELS_PER_BOOK },
      { Woad: 1, Cloth: 0.15 },
      { Madder: 1, Paper: 1, Ink: INK_BARRELS_PER_BOOK },
      { Madder: 1, Cloth: 0.15 }
    ],
    unit: "piece",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Sculptures",
    warEconomyType: "luxury",
    tags: ["luxury", "gift", "art"],
    icon: "good-sculptures",
    color: "#9aa0a6",
    value: 42,
    chance: 0,
    recipes: [
      { Marble: 1, Tools: 0.2 },
      { Ivory: 1, Tools: 0.2 },
      { Bronze: 1, Tools: 0.2 }
    ],
    unit: "piece",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Tapestries",
    warEconomyType: "luxury",
    tags: ["luxury", "gift", "art"],
    icon: "good-tapestries",
    color: "#6b3fa0",
    value: 45,
    chance: 0,
    recipes: [
      { Cloth: 0.3, Woad: 1 },
      { Silk: 1, Woad: 1 },
      { Cloth: 0.3, Madder: 1 },
      { Silk: 1, Madder: 1 }
    ],
    unit: "hanging",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Instruments",
    ...WOOD_RECIPE_CONTRACTS.Instruments,
    warEconomyType: "luxury",
    tags: ["luxury", "gift", "art"],
    icon: "good-instruments",
    color: "#8b5a2b",
    value: 24,
    chance: 0,

    unit: "set",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Relics",
    warEconomyType: "luxury",
    tags: ["luxury", "gift", "ritual"],
    icon: "good-relics",
    color: "#d4af37",
    value: 48,
    chance: 0,
    // Rare finished religious objects; production is intentionally scarce.
    recipes: [
      { Incense: 1, "Gold Ingot": 0.1 },
      { Ivory: 1, Incense: 0.5 }
    ],
    unit: "relic",
    demandCoverage: { luxury: 0.5 }
  },
  // Appended to preserve stable IDs for the existing default catalogue.
  {
    name: "Cats",
    tags: ["liveAnimal", "pestControl"],
    // Cats are deliberately a live good, rather than an abstract pest-control service: future
    // warehouse assignment consumes actual market stock.
    icon: "good-cats",
    color: "#8c8c8c",
    value: 3,
    chance: 0,
    unit: "head",
    biomeOutputByTag: { arable: 0.005, grassland: 0.003 }
  },
  {
    name: "Dogs",
    // "herding" is a forward-looking marker tag (docs/plan/biome-goods-producer-ecosystem.md §5.4,
    // docs/temp/herding-dogs.md): Phase 3's husbandry.ts is expected to read a cell's Dogs headcount
    // to scale up its herdsPerWorker constant — Arnott et al. 2014 (Univ. of Sydney, 800+ Australian
    // farms) found a trained handler+dogs team musters up to 2,000 sheep or 500 cattle, replacing at
    // least one full-time stockperson. Not yet wired to that mechanic; today Dogs is a live good like
    // Cats, produced/traded/stocked but with no active consumer.
    tags: ["liveAnimal", "herding", "hunting"],
    icon: "good-dogs",
    color: "#a97142",
    value: 4,
    chance: 0,
    unit: "head",
    multipliers: { cultureType: { Nomadic: 1.6, Hunting: 1.3 } },
    biomeOutputByTag: { grassland: 0.02, nomadic: 0.02, scrub: 0.015, mountain: 0.01 }
  },
  {
    // Phase 4 (§5.3): harvested via viticulture.ts's area/labour model (production-utils.ts special-
    // cases "Grapes" the same way it already special-cases "Game" instead of the generic
    // population x biomeOutputByTag loop) — no biomeOutputByTag here. `distribution`/`chance` are
    // kept only for the cosmetic one-time per-cell "bonus good" placement (same condition Wine used
    // to drive its own production with), purely a map-flavor label now.
    name: "Grapes",
    tags: ["food", "fruit", "freshFood", "perennialCrop"],
    icon: "good-wine",
    color: "#963e48",
    value: 2,
    chance: 0,
    unit: "1,000 kg grape lot",
    freshFood: {
      householdDemandPerPopulationMonth: getGrapeTargets("europe1300").freshKilogramsPerPersonYear / 12,
      preservationLaborPerUnit: 0.06
    },
    perennialCrop: PERENNIAL_CROP_PROFILES.Grapes,
    multipliers: { cultureType: { Highland: 1.2, Nomadic: 0.5 } }
  },
  {
    name: "Apples",
    tags: ["food", "fruit", "freshFood", "perennialCrop"],
    icon: "good-apples",
    color: "#bf4d3f",
    // Bulk farmgate reference (model value); historical piece prices do not establish a kg price.
    value: 0.7,
    chance: 0,
    unit: "1,000 kg apple lot",
    freshFood: {
      householdDemandPerPopulationMonth:
        getOrchardTargets("europe1300").freshAppleKilogramsPerPersonYear / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT,
      preservationLaborPerUnit: 0.05
    },
    perennialCrop: PERENNIAL_CROP_PROFILES.Apples
  },
  {
    name: "Pears",
    tags: ["food", "fruit", "freshFood", "perennialCrop"],
    icon: "good-pears",
    color: "#b8b947",
    // Bulk farmgate reference (model value), distinct from royal dessert-pear purchases.
    value: 0.8,
    chance: 0,
    unit: "1,000 kg pear lot",
    freshFood: {
      householdDemandPerPopulationMonth:
        getOrchardTargets("europe1300").freshPearKilogramsPerPersonYear / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT,
      preservationLaborPerUnit: 0.055
    },
    perennialCrop: PERENNIAL_CROP_PROFILES.Pears
  },
  {
    name: "Plums",
    tags: ["food", "fruit", "freshFood", "perennialCrop"],
    icon: "good-plums",
    color: "#6b407b",
    value: 2.6,
    chance: 0,
    unit: "1,000 kg plum lot",
    freshFood: { householdDemandPerPopulationMonth: 2 / 12 / 1000, preservationLaborPerUnit: 0.06 },
    perennialCrop: PERENNIAL_CROP_PROFILES.Plums
  },
  {
    name: "Figs",
    tags: ["food", "fruit", "freshFood", "perennialCrop"],
    icon: "good-figs",
    color: "#74503f",
    value: 3,
    chance: 0,
    unit: "1,000 kg fig lot",
    freshFood: { householdDemandPerPopulationMonth: 2 / 12 / 1000, preservationLaborPerUnit: 0.05 },
    perennialCrop: PERENNIAL_CROP_PROFILES.Figs
  },
  {
    name: "Lemons",
    tags: ["food", "fruit", "freshFood", "perennialCrop"],
    icon: "good-lemons",
    color: "#d9c94b",
    value: 3.2,
    chance: 0,
    unit: "1,000 kg lemon lot",
    freshFood: { householdDemandPerPopulationMonth: 1 / 12 / 1000, preservationLaborPerUnit: 0.045 },
    perennialCrop: PERENNIAL_CROP_PROFILES.Lemons
  },
  {
    name: "Dried Fruits",
    tags: ["food", "preservative", "preservedFood"],
    icon: "good-dried-fruits",
    color: "#965c35",
    value: 14,
    chance: 0,
    recipes: [
      { Apples: ORCHARD_FRUIT_LOTS_PER_DRIED_LOT.Apples },
      { Pears: ORCHARD_FRUIT_LOTS_PER_DRIED_LOT.Pears },
      { Plums: 4 },
      { Figs: 4 }
    ],
    unit: "250 kg dried-fruit lot"
  },
  {
    // Dried grapes — a preserved good like Stockfish, produced by the existing generic recipe/craft
    // pipeline (production-generator.ts's runWorkerLoop) with zero new processing-stage code.
    name: "Raisins",
    tags: ["food", "preservative", "preservedFood"],
    icon: "good-raisins",
    color: "#f3e2b8",
    // Originally { Grapes: 2 } costing 2*2 = 4 — value 5 kept a modest margin instead of breaking
    // even. 2026-08-12 correction: that recipe is stale. Commit 209d59f3 (docs/simulation/
    // salt-logistics.md-era food-processing work) replaced it with the GRAPES_LOTS_PER_RAISINS_LOT-
    // based one below (= 1, not 2), so the actual current cost is 1*2 = 2 and the real margin is
    // ~150%, not the "modest" margin this value was originally tuned for. Left at 5: nothing downstream
    // prices off Raisins' value the way Vinegar/Liquor/Cheese price off Wine's, so there is no
    // rippling reason not to retune this if Raisins' production weight ever needs correcting.
    value: 5,
    chance: 0,
    recipes: [{ Grapes: GRAPES_LOTS_PER_RAISINS_LOT }],
    unit: "250 kg raisins lot"
  },
  {
    name: "Coke",
    warEconomyType: "strategic",
    tags: ["fuel", "industrial"],
    icon: "good-coal",
    color: "#a3a8ad",
    value: 4,
    chance: 0,
    recipes: [{ Coal: 1.4 }],
    unit: "wain",
    demandCoverage: { utilities: 0.1 },
    requiredTechnology: "coalCarbonization"
  },
  {
    name: "Steel",
    warEconomyType: "strategic",
    tags: ["metal", "industrial"],
    icon: "good-steel",
    color: "#7a8490",
    value: 14,
    chance: 0,
    recipes: [{ "Iron Ingot": 1, Coke: 0.6, Lime: 0.2 }],
    unit: "bar",
    demandCoverage: { construction: 0.05 },
    // This is small-batch crucible/cementation steel. ModernSteelmaking plus a
    // SteelConverterPlant represents the later mass-production route.
    requiredTechnology: "standardMachineWorks"
  },
  {
    // Corrosion-resistant alloy steel. The modest Chromium/Nickel additions represent the
    // common austenitic family; Molybdenum is a small but valuable addition for chloride/wet
    // service and Silicon represents deoxidation. Its demand covers the parts of construction
    // and public utilities where ordinary Steel's short replacement life is a poor choice:
    // water/sewage equipment, coastal infrastructure, durable fasteners and food-processing
    // plant. See USGS Aluminum Statistics and worldstainless Infrastructure references.
    name: "Stainless Steel",
    warEconomyType: "strategic",
    tags: ["metal", "industrial", "alloy", "corrosionResistant"],
    icon: "good-stainless",
    color: "#a7b0b3",
    value: 28,
    chance: 0,
    recipes: [
      {
        Steel: 1,
        "Chromium Ingot": 0.18,
        "Nickel Ingot": 0.08,
        "Molybdenum Ingot": 0.02,
        "Silicon Ingot": 0.02
      }
    ],
    unit: "bar",
    demandCoverage: { construction: 0.012, utilities: 0.018 },
    requiredTechnology: "modernSteelmaking"
  },
  {
    name: "Machine Parts",
    warEconomyType: "strategic",
    tags: ["industrial", "tools"],
    icon: "good-machine-parts",
    color: "#6d7380",
    value: 18,
    chance: 0,
    recipes: [{ Steel: 0.6, "Iron Ingot": 0.4, Tools: 0.2 }],
    unit: "crate",
    demandCoverage: {},
    requiredTechnology: "standardMachineWorks"
  },
  {
    // electricalExperiments' sole Good output. Shared bottleneck consumed by both TelegraphLines
    // and PowerStations (docs/plan/electric-power-and-telegraph.md §3.2) — steam-industrial-
    // technology-history.csv row 13's "Copper wire is both a communications input and a
    // prerequisite for later power systems".
    name: "Copper Wire",
    warEconomyType: "strategic",
    tags: ["industrial", "metal"],
    icon: "good-copper-wire",
    color: "#c98a4b",
    // Its copper went from 8.5 to 35.2 a tonne (docs/plan/charcoal-value-1300.md Decision 17A); the value keeps its
    // 1.39 times its materials: 53. It was 16.
    value: 53,
    chance: 0,
    recipes: [{ "Copper Ingot": 1, Glass: 0.2, "Machine Parts": 0.1 }],
    unit: "coil",
    demandCoverage: {},
    requiredTechnology: "electricalExperiments"
  },
  {
    name: "Stationary Steam Engine",
    warEconomyType: "strategic",
    tags: ["industrial", "capital"],
    icon: "good-steam-engine",
    color: "#4a5560",
    value: 80,
    chance: 0,
    recipes: [{ "Machine Parts": 2, Steel: 1.5, "Copper Ingot": 0.4, Glass: 0.2 }],
    unit: "engine",
    demandCoverage: {},
    requiredTechnology: "highEfficiencySteamEngine"
  },
  {
    name: "Rail",
    ...WOOD_RECIPE_CONTRACTS.Rail,
    warEconomyType: "strategic",
    tags: ["industrial", "construction"],
    icon: "good-rail",
    color: "#5c5c5c",
    value: 24,
    chance: 0,

    unit: "length",
    demandCoverage: { construction: 0.02 },
    requiredTechnology: "railEngineering"
  },
  {
    name: "Locomotive",
    warEconomyType: "strategic",
    tags: ["industrial", "capital"],
    icon: "good-locomotive",
    color: "#3d3d3d",
    value: 160,
    chance: 0,
    recipes: [{ Steel: 2, "Machine Parts": 2, "Stationary Steam Engine": 1 }],
    unit: "engine",
    demandCoverage: {},
    requiredTechnology: "steamTransport"
  },
  {
    name: "Marine Steam Engine",
    warEconomyType: "strategic",
    tags: ["industrial", "capital"],
    icon: "good-marine-engine",
    color: "#3a4a55",
    // Its copper went from 8.5 to 35.2 a tonne (docs/plan/charcoal-value-1300.md Decision 17A); the value keeps its
    // 1.14 times its materials: 85. It was 70.
    value: 85,
    chance: 0,
    recipes: [{ Steel: 1.5, "Machine Parts": 2, "Copper Ingot": 0.5 }],
    unit: "engine",
    demandCoverage: {},
    requiredTechnology: "marineSteamEngineering"
  },
  {
    name: "Steamship",
    warEconomyType: "military",
    seaOnly: true,
    tags: ["naval", "industrial"],
    icon: "good-ships",
    color: "#3a4a55",
    value: STEAMSHIP_VALUE,
    chance: 0,

    unit: "ship",
    demandCoverage: { military: 2 },
    multipliers: { cultureType: { Naval: 2 } },
    requiredTechnology: "coastalSteamNavigation"
  },
  {
    name: "Lab Glassware",
    warEconomyType: "strategic",
    tags: ["industrial", "tools"],
    icon: "good-glass",
    color: "#9ec9d4",
    // Materials plus labour at the 1300 wage (multiple 5) at 85% of value (docs/plan/wage-multiple-1300.md §4); was 14.
    value: 27,
    chance: 0,
    recipes: [
      { Glass: 1, Pumice: 0.2, Tools: 0.1 },
      { Glass: 1, Tools: 0.2 }
    ],
    unit: "crate",
    demandCoverage: {},
    requiredTechnology: "laboratoryGlassware"
  },
  {
    name: "Precision Instruments",
    warEconomyType: "strategic",
    tags: ["industrial", "tools"],
    icon: "good-precision",
    color: "#9aa6ae",
    value: 28,
    chance: 0,
    recipes: [{ Steel: 0.4, Glass: 0.3, Tools: 0.3 }],
    unit: "case",
    demandCoverage: {},
    requiredTechnology: "precisionInstrumentMaking"
  },
  {
    name: "Medicines",
    warEconomyType: "strategic",
    tags: ["luxury"],
    icon: "good-medicinal-herbs",
    color: "#6b8f71",
    value: 16,
    chance: 0,
    recipes: [
      { "Medicinal herbs": 1, Honey: 0.3, Salt: 0.1 },
      { "Medicinal herbs": 1, Vinegar: 0.3, Alum: 0.2 },
      { "Medicinal herbs": 1, Soap: 0.2, Vinegar: 0.2 },
      { "Medicinal herbs": 1, Sulfur: 0.15, Incense: 0.1 }
    ],
    unit: "chest",
    demandCoverage: {},
    requiredTechnology: "apothecaryCompounding"
  },
  {
    name: "Sulfuric Acid",
    warEconomyType: "strategic",
    tags: ["industrial", "mineral"],
    icon: "good-sulfur",
    color: "#c9b44a",
    value: 18,
    chance: 0,
    recipes: [
      { Sulfur: 1, Coal: 0.4, "Lead Ingot": 0.15, "Lab Glassware": 0.1 },
      { Sulfur: 1, Charcoal: 0.4, "Lead Ingot": 0.15, "Lab Glassware": 0.1 }
    ],
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "industrialSulfuricAcid"
  },
  {
    // Catalytic oxidation (Deacon process, 1868): Salt + Sulfuric Acid liberates hydrochloric
    // gas, which a catalyst bed (Firebrick-lined chamber, same role as a smelter's lining) then
    // oxidizes with air into Chlorine. Collapses the historical two-step HCl-then-oxidation
    // chain into one recipe, the same abstraction level Sulfuric Acid above already uses for the
    // lead-chamber process. Water/sanitation and bleach consumers are a later slice — this is
    // supply only. "One Good, three supply sites" like Sulfuric Acid/Phosphate Fertilizer's two:
    // this recipe is the craft-worker path, ChlorinePlants (chlorinePlants.ts) is the Deacon-
    // process State-funded capital path, and ChlorAlkaliPlants (chlorAlkaliPlants.ts) is a third,
    // electrolytic route requiring no Sulfuric Acid/Coal at all (docs/plan/
    // chlor-alkali-electrolysis-vertical-slice.md §3.1). Design: docs/plan/
    // chlorine-production-vertical-slice.md §3.2.
    name: "Chlorine",
    warEconomyType: "strategic",
    tags: ["industrial", "mineral"],
    icon: "good-chlorine",
    color: "#c9e066",
    value: 20,
    chance: 0,
    recipes: [{ Salt: 1, "Sulfuric Acid": 0.6, Coal: 0.3, Firebrick: 0.1 }],
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "catalyticChemistry"
  },
  {
    // The "bleach consumers" slice Chlorine's comment above deferred: slaking Lime into Slaked
    // Lime and passing Chlorine gas through it yields calcium hypochlorite, the 19th-century
    // textile/paper bleaching and water-treatment product — Chlorine's first real downstream
    // consumer beyond its own plant loop. Kept as a directly-demanded utilities good rather than
    // rewriting Cloth/Linen/Paper's own recipes, which would ripple into their existing balance.
    name: "Bleaching Powder",
    warEconomyType: "strategic",
    tags: ["industrial"],
    icon: "good-bleaching-powder",
    color: "#e8e8e0",
    value: 30,
    chance: 0,
    recipes: [{ Chlorine: 1, "Slaked Lime": 1 }],
    unit: "barrel",
    demandCoverage: { utilities: 0.1 },
    requiredTechnology: "catalyticChemistry"
  },
  {
    // Displacement process (pre-Ostwald route, in use since the 17th century and still the
    // dominant method through the 19th): Saltpeter distilled with Sulfuric Acid liberates
    // nitric acid, leaving potassium bisulfate behind — same "collapse the historical apparatus
    // into one recipe" abstraction as Sulfuric Acid/Chlorine/Soda Ash above. Feeds Gunpowder's
    // own second recipe below rather than a separate military Good, per Gunpowder's existing
    // comment inviting "period/stage-gated recipe variants" as its tech chain modernizes.
    name: "Nitric Acid",
    warEconomyType: "strategic",
    tags: ["industrial", "military", "mineral"],
    icon: "good-nitric-acid",
    color: "#f0e068",
    value: 22,
    chance: 0,
    recipes: [{ Saltpeter: 1, "Sulfuric Acid": 0.5 }],
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "industrialSulfuricAcid"
  },
  {
    name: "Coal Tar",
    warEconomyType: "strategic",
    tags: ["industrial", "fuel"],
    icon: "good-tar",
    color: "#c4b8a8",
    value: 6,
    chance: 0,
    recipes: [{ Coke: 1.2 }],
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "chemicalIndustryFoundation"
  },
  {
    // Coal-tar dyestuffs provide a parallel, industrial textile route without replacing natural
    // dyes. Their consumption is in Cloth/Garments' final recipe alternatives above.
    name: "Synthetic Dye",
    warEconomyType: "strategic",
    tags: ["industrial", "chemical"],
    icon: "good-synthetic-dye",
    color: "#76508f",
    value: 24,
    chance: 0,
    recipes: [{ "Coal Tar": 1, "Sulfuric Acid": 0.4, "Soda Ash": 0.3 }],
    unit: "vat",
    demandCoverage: {},
    requiredTechnology: "organicChemistryAndDyes"
  },
  {
    // Leblanc process (1791): Salt roasted with Sulfuric Acid and burnt with Lime and Coal
    // yields soda ash, compressing the historical two furnace stages (salt-cake, then black-ash)
    // into one recipe — same abstraction level Sulfuric Acid/Chlorine above already use for
    // their own multi-step processes. The intermediate sodium sulfate ("salt cake") stays
    // implicit rather than becoming its own Good, for the same reason. Feeds a second Glass
    // recipe below (the historically dominant soda-lime formulation, vs. Glass's existing
    // Potash-based forest/potash-glass recipe) and Caustic Soda's causticization step.
    name: "Soda Ash",
    warEconomyType: "strategic",
    tags: ["industrial", "mineral"],
    icon: "good-soda-ash",
    color: "#d8d4c0",
    value: 9,
    chance: 0,
    recipes: [{ Salt: 1, Lime: 0.3, Coal: 0.3, "Sulfuric Acid": 0.1 }],
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "industrialAlkali"
  },
  {
    // Causticization: Soda Ash boiled with Slaked Lime swaps calcium and sodium hydroxides,
    // precipitating out calcium carbonate and leaving Caustic Soda in solution — the historical
    // route to NaOH that predates chlor-alkali electrolysis. ChlorAlkaliPlants
    // (chlorAlkaliPlants.ts) now provides a second, electrolytic route (brine electrolysis,
    // co-produced with Chlorine) requiring no Soda Ash/Slaked Lime chain at all — see docs/plan/
    // chlor-alkali-electrolysis-vertical-slice.md §3.1. Feeds a second Soap recipe below
    // (hard/curd soap, vs. Soap's existing Potash-based soft-soap recipe).
    name: "Caustic Soda",
    warEconomyType: "strategic",
    tags: ["industrial", "mineral"],
    icon: "good-caustic-soda",
    color: "#eae6da",
    value: 13,
    chance: 0,
    recipes: [{ "Soda Ash": 1, "Slaked Lime": 0.3 }],
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "industrialAlkali"
  },
  {
    // Raw phosphorite. Cell placement comes from MineralDeposit/MineOperation
    // ("phosphorite" districts on "basin" provinces, mineralResources.ts), same convention as
    // Sulfur/Saltpeter/Coal — see docs/plan/phosphate-fertilizer-vertical-slice.md §3.2-3.3.
    name: "Phosphate Rock",
    warEconomyType: "strategic",
    tags: ["mineral", "industrial"],
    icon: "good-stone",
    color: "#9c8a5e",
    value: 6,
    chance: 0,
    unit: "wain",
    demandCoverage: {}
  },
  {
    // Raw bauxite ore. Cell placement comes from MineralDeposit/MineOperation ("laterite"
    // districts on "shield" provinces, mineralResources.ts), same convention as Phosphate Rock.
    // See docs/plan/electrolytic-industry-vertical-slice.md §3.2.
    name: "Bauxite",
    warEconomyType: "strategic",
    tags: ["mineral", "industrial"],
    icon: "good-stone",
    color: "#a8826a",
    value: 5,
    chance: 0,
    unit: "wain",
    demandCoverage: {}
  },
  {
    // Bayer-process alumina refining: Bauxite digested with an alkali (Caustic Soda) and heat
    // yields alumina, the feedstock for electrolytic reduction below. No electricity required at
    // this stage — see technology-development-roadmap.md §9.4 ("Bauxite + アルカリ化学 + 熱 →
    // Alumina"). See docs/plan/electrolytic-industry-vertical-slice.md §3.3.
    name: "Alumina",
    warEconomyType: "strategic",
    tags: ["industrial", "mineral"],
    icon: "good-alumina",
    color: "#e8e4dc",
    value: 16,
    chance: 0,
    recipes: [{ Bauxite: 1, "Caustic Soda": 0.3, Coal: 0.2 }],
    unit: "sack",
    demandCoverage: {},
    requiredTechnology: "industrialAlkali"
  },
  {
    // Electrolytically reduced from Alumina — no craft-worker recipe exists (unlike Steel/
    // Sulfuric Acid/Chlorine's dual-route pattern): electrolytic reduction has no pre-industrial
    // artisanal equivalent, same reasoning as Synthetic Ammonia's capital-only supply below.
    // Production is plant-only (ElectrolysisPlants). Value set high, reflecting aluminum's real
    // 19th-century cost before Hall-Héroult mass production (once priced above silver). See
    // docs/plan/electrolytic-industry-vertical-slice.md §3.4.
    name: "Aluminum",
    warEconomyType: "strategic",
    tags: ["metal", "industrial"],
    icon: "good-aluminum",
    color: "#c7c9cc",
    value: 34,
    chance: 0,
    unit: "bar",
    demandCoverage: {},
    requiredTechnology: "electrolyticIndustry"
  },
  {
    name: "Light Alloy Parts",
    warEconomyType: "strategic",
    tags: ["industrial", "metal"],
    icon: "good-light-alloy",
    color: "#c2ccd6",
    value: 48,
    chance: 0,
    recipes: [{ Aluminum: 1, "Machine Parts": 0.3 }],
    unit: "crate",
    demandCoverage: {},
    requiredTechnology: "lightweightStructuresAndConductors"
  },
  {
    // Raw cinnabar (mercuric sulfide) ore. Cell placement comes from MineralDeposit/MineOperation
    // ("cinnabarVein" districts on "volcanic"/"orogen" provinces, mineralResources.ts) — hydro-
    // thermal mercury deposits form in both settings historically (Almadén/Idrija sit in orogenic
    // belts, not active volcanoes), so unlike Bauxite's single-province "laterite" this profile
    // lists two. See docs/plan/cinnabar-mercury-vertical-slice.md §3.2.
    name: "Cinnabar",
    warEconomyType: "strategic",
    tags: ["mineral", "industrial"],
    icon: "good-stone",
    color: "#b8362b",
    value: 8,
    chance: 0,
    unit: "sack",
    demandCoverage: {}
  },
  {
    // Roasted out of Cinnabar by MercuryPlants only — no craft-worker recipe, same "capital-only"
    // reasoning as Aluminum/Synthetic Ammonia: mercury distillation needs a sealed retort and
    // condenser a household workshop does not have. Unlike those two, production stays
    // deliberately small (see mercuryPlants.ts) and every operating year adds to the plant's own
    // contamination debt — roadmap §9.5's "must never be obtained without a health/environment
    // cost" (§15 decision 10). Valued near Aluminum, reflecting mercury's historically high
    // per-unit price. See docs/plan/cinnabar-mercury-vertical-slice.md §3.3.
    name: "Mercury",
    warEconomyType: "strategic",
    tags: ["industrial", "chemical"],
    icon: "good-mercury",
    color: "#d7d7de",
    value: 30,
    chance: 0,
    unit: "flask",
    demandCoverage: {},
    requiredTechnology: "cinnabarRoastingAndMercuryRecovery"
  },
  {
    // Raw petroleum. Cell placement comes from MineralDeposit/MineOperation ("oilField" districts
    // on "basin" provinces, mineralResources.ts — the same sedimentary province as coalSeam/
    // evaporite/phosphorite). No requiredTechnology, same "raw ore is never gated" pattern as
    // Bauxite/Cinnabar: gating extraction itself would be circular against
    // modernDrillingAndFieldOperations's petroleumAccess threshold, which reads this Good's own
    // market coverage. See docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.1-3.2.
    name: "Crude Oil",
    warEconomyType: "strategic",
    tags: ["fuel", "mineral"],
    icon: "good-crude-oil",
    color: "#2b1f18",
    value: 6,
    chance: 0,
    unit: "barrel",
    demandCoverage: {}
  },
  {
    // Fractionally distilled out of Crude Oil by OilRefineryPlants only — no craft-worker recipe,
    // same "capital-only" reasoning as Mercury/Aluminum/Synthetic Ammonia: fractional distillation
    // needs an industrial refinery a household workshop does not have. The bulk cut of the two
    // refinery outputs (see Lubricating Oil below). Deliberately carries no demandCoverage — the
    // existing "Oil" Good (Olives/Whales) already covers household lamp/cooking use.
    // See docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.3.
    name: "Kerosene",
    warEconomyType: "strategic",
    tags: ["fuel", "industrial"],
    icon: "good-kerosene",
    color: "#c9a869",
    value: 14,
    chance: 0,
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "oilRefiningAndFractionation"
  },
  {
    name: "Synthetic Resin",
    warEconomyType: "strategic",
    tags: ["industrial", "chemical"],
    icon: "good-synthetic-resin",
    color: "#bd9a5d",
    value: 22,
    chance: 0,
    recipes: [{ Kerosene: 0.6, "Sulfuric Acid": 0.2, "Soda Ash": 0.2 }],
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "petrochemicals"
  },
  {
    // The small byproduct cut of the same OilRefineryPlants distillation run that yields Kerosene
    // above — same "capital-only" reasoning, no craft-worker recipe.
    // See docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.3.
    name: "Lubricating Oil",
    warEconomyType: "strategic",
    tags: ["industrial", "chemical"],
    icon: "good-lubricating-oil",
    color: "#4a3620",
    value: 18,
    chance: 0,
    unit: "flask",
    demandCoverage: {},
    requiredTechnology: "oilRefiningAndFractionation"
  },
  {
    // Associated natural gas riding along Crude Oil in the same oilField deposits. Cell placement
    // comes from the same MineralDeposit/MineOperation as Crude Oil (mineralResources.ts) — a
    // secondary commodity at 0.25x scale, the same "one district, two commodities" shape as
    // Sulfur/Saltpeter riding the same evaporite deposits. No requiredTechnology, same "raw ore is
    // never gated" pattern as Bauxite/Cinnabar/Crude Oil. See docs/plan/natural-gas-lng-power-
    // generation.md §3.2.
    name: "Natural Gas",
    warEconomyType: "strategic",
    tags: ["fuel", "mineral"],
    icon: "good-natural-gas",
    color: "#3a5f6b",
    value: 5,
    chance: 0,
    unit: "therm",
    demandCoverage: {}
  },
  {
    // Cryogenically liquefied out of Natural Gas by LNGPlants only — no craft-worker recipe, same
    // "capital-only" reasoning as Kerosene/Mercury/Aluminum: liquefaction needs industrial
    // compressor/refrigeration equipment a household workshop does not have. Deliberately carries
    // no demandCoverage — no household natural-gas/heating use is modeled (same simplification as
    // Kerosene skipping household lamp use). See docs/plan/natural-gas-lng-power-generation.md §3.3.
    name: "LNG",
    warEconomyType: "strategic",
    tags: ["fuel", "industrial"],
    icon: "good-lng",
    color: "#cfe8f0",
    value: 12,
    chance: 0,
    unit: "therm",
    demandCoverage: {},
    requiredTechnology: "naturalGasLiquefaction"
  },
  {
    // "One Good, two supply sites" like Sulfuric Acid: this recipe is the craft-worker path
    // (production-generator.ts worker loop); PhosphateFertilizerPlants (Phase 2, docs/plan/
    // phosphate-fertilizer-vertical-slice.md §3.7) adds a second, State-funded capital path.
    // Must never carry household demand — the market-purchased Market.fertilizerStock adoption
    // stock (Phase 3, §3.8) is the only intended consumer.
    name: "Phosphate Fertilizer",
    warEconomyType: "strategic",
    tags: ["industrial", "agriculture"],
    icon: "good-salt",
    color: "#c7b98a",
    value: 20,
    chance: 0,
    recipes: [{ "Phosphate Rock": 1, "Sulfuric Acid": 0.6 }],
    unit: "sack",
    demandCoverage: {},
    requiredTechnology: "phosphateFertilizer"
  },
  {
    // The Haber-Bosch high-pressure/catalytic step has no artisan-scale analogue, unlike Sulfuric
    // Acid/Steel/Phosphate Fertilizer — no recipes[] here. Production is plant-only
    // (SyntheticAmmoniaPlants, docs/plan/synthetic-ammonia-vertical-slice.md §3.6).
    name: "Synthetic Ammonia",
    warEconomyType: "strategic",
    tags: ["industrial", "chemical"],
    icon: "good-ammonia",
    color: "#8fb8c9",
    value: 26,
    chance: 0,
    unit: "barrel",
    demandCoverage: {},
    requiredTechnology: "syntheticAmmonia"
  },
  {
    // Craft-recipe-only (route A) conversion of Synthetic Ammonia into a spreadable fertilizer —
    // the capital-intensive step is the ammonia synthesis itself (SyntheticAmmoniaPlants), not
    // this blending/bagging step. Same "never household demand" contract as Phosphate Fertilizer
    // (steam-industrial-goods-and-technology-chain.md:125).
    name: "Nitrogen Fertilizer",
    warEconomyType: "strategic",
    tags: ["industrial", "agriculture"],
    icon: "good-salt", // no dedicated sprite; follow-up per docs/plan/synthetic-ammonia-vertical-slice.md §1
    color: "#a8c76a",
    value: 24,
    chance: 0,
    recipes: [{ "Synthetic Ammonia": 0.7 }],
    unit: "sack",
    demandCoverage: {},
    requiredTechnology: "syntheticAmmonia"
  },
  {
    name: "Spelt",
    warEconomyType: "essential",
    tags: ["food", "crop", "stapleCrop", "cereal"],
    icon: "good-grain",
    color: "#c5ac70",
    value: 1.1,
    chance: 0,
    unit: "wain",
    crop: STAPLE_CROP_PROFILES.Spelt
  },
  {
    name: "Chestnuts",
    tags: ["food", "nuts", "perennialCrop"],
    icon: "good-chestnuts",
    color: "#965b36",
    value: 2,
    chance: 0,
    unit: "1,000 kg chestnut lot",
    demandCoverage: { food: 0.5 },
    perennialCrop: PERENNIAL_CROP_PROFILES.Chestnuts
  },
  {
    // A selected, carefully finished wool fabric; coarse wool still serves everyday Cloth.
    name: "Fine Wool Cloth",
    warEconomyType: "strategic",
    tags: ["clothing"],
    icon: "good-cloth",
    color: "#b5a2bd",
    // Wool plus labour at the 1300 wage, the cost at 85% of the value (docs/plan/labor-per-good.md §10.19); was 16
    // (wool-chain-prices-1300.md §3).
    value: 20.6,
    chance: 0,
    recipes: TEXTILE_RECIPES["Fine Wool Cloth"],
    unit: "bale"
  },
  {
    // Fine cloth grained in kermes over its woad: the scarlet of the great and the church
    // (docs/plan/dyes-lead-pewter-1300.md §2.2). Model value: the kermes at about 36% of it.
    name: "Scarlet Cloth",
    warEconomyType: "luxury",
    tags: ["clothing", "luxury"],
    icon: "good-cloth",
    color: "#b3122e",
    value: SCARLET_CLOTH_VALUE,
    chance: 0,
    recipes: TEXTILE_RECIPES["Scarlet Cloth"],
    unit: "bale",
    demandCoverage: { luxury: 1 }
  },
  {
    // 50 upper-market outfits, 180 kg after 10% cutting loss. Budgeted luxury purchases only.
    name: "Fine Wool Garments",
    warEconomyType: "luxury",
    tags: ["clothing", "luxury"],
    icon: "good-garments",
    color: "#754b8e",
    // Cloth plus labour at the 1300 wage, the cost at 85% of the value (docs/plan/labor-per-good.md §10.19); was 21
    // (wool-chain-prices-1300.md §3).
    value: 28.2,
    chance: 0,
    recipes: TEXTILE_RECIPES["Fine Wool Garments"],
    unit: "wardrobe lot",
    demandCoverage: { luxury: 1 }
  },
  {
    name: "Linen Garments",
    warEconomyType: "essential",
    tags: ["clothing"],
    icon: "good-garments",
    color: "#e5d9bd",
    // Materials plus labour at the 1300 wage (multiple 5), the cost at 85% of the value, at today's tailoring
    // (docs/plan/labor-per-good.md §10.19); was 165 (wage-multiple-1300.md §4).
    value: 123,
    chance: 0,
    // 1,000 lighter wardrobes, 2.16 t after 10% cutting loss from twelve 200 kg bales.
    recipes: TEXTILE_RECIPES["Linen Garments"],
    unit: "wardrobe lot",
    demandCoverage: { clothing: 1 }
  },
  {
    name: "Wool Cloth",
    warEconomyType: "strategic",
    tags: ["clothing"],
    icon: "good-cloth",
    color: "#b9afa0",
    // Wool and woad plus labour at the 1300 wage (multiple 5), the cost at 85% of the value
    // (docs/plan/labor-per-good.md §10.19); was 215 before the spinning was counted (wool-chain-prices-1300.md §3).
    value: 297,
    chance: 0,
    recipes: TEXTILE_RECIPES["Wool Cloth"],
    unit: "wardrobe bolt",
    demandCoverage: {}
  },
  {
    name: "Wool Garments",
    warEconomyType: "essential",
    tags: ["clothing"],
    icon: "good-garments",
    color: "#a28b73",
    // Cloth plus labour at the 1300 wage, the cost at 85% of the value, at the 1.6 kg wardrobe and today's
    // tailoring (docs/plan/labor-per-good.md §10.15, §10.19); was 315, then 156.
    value: 174,
    chance: 0,
    recipes: TEXTILE_RECIPES["Wool Garments"],
    unit: "wardrobe lot",
    demandCoverage: { clothing: 1 }
  },
  {
    // The blanket cloth: wool woven and fulled without dye, for the poorer households' clothes and for
    // bedding (docs/plan/dyes-lead-pewter-1300.md §2.3). The dyed cloth's value less its dye.
    name: "Undyed Wool Cloth",
    warEconomyType: "strategic",
    tags: ["clothing"],
    icon: "good-cloth",
    color: "#cfc6b3",
    value: UNDYED_WOOL_CLOTH_VALUE,
    chance: 0,
    recipes: TEXTILE_RECIPES["Undyed Wool Cloth"],
    unit: "wardrobe bolt",
    demandCoverage: {}
  },
  {
    // The poorer households' wool clothes, of undyed cloth: the dyed wardrobes' value less the dye.
    name: UNDYED_WOOL_GARMENTS,
    warEconomyType: "essential",
    tags: ["clothing"],
    icon: "good-garments",
    color: "#b8aa94",
    value: UNDYED_WOOL_GARMENTS_VALUE,
    chance: 0,
    recipes: TEXTILE_RECIPES[UNDYED_WOOL_GARMENTS],
    unit: "wardrobe lot",
    demandCoverage: { clothing: 1 }
  },
  {
    name: "Wool Blankets",
    warEconomyType: "essential",
    tags: ["clothing"],
    icon: "good-cloth",
    color: "#a69b89",
    // Cloth plus labour at the 1300 wage, the cost at 85% of the value (docs/plan/labor-per-good.md §10.19); was 18
    // (wool-chain-prices-1300.md §3).
    value: 23.1,
    chance: 0,
    recipes: TEXTILE_RECIPES["Wool Blankets"],
    unit: "blanket lot",
    demandCoverage: {}
  },
  {
    // Belts, purses, bags, gloves, water skins, buckets, saddles and furniture covers: the leather
    // that did not go into shoes, a third or more of it (docs/plan/leather-uses.md §4.2).
    name: "Leather Goods",
    warEconomyType: "essential",
    tags: ["clothing"],
    icon: "good-leather",
    color: "#7a4a24",
    value: 3.5,
    chance: 0,
    recipes: [{ Leather: 1 }],
    unit: "lot",
    demandCoverage: { utilities: 1 }
  },
  {
    // 100 kg of dipped tallow candles, the homes' light, from a barrel of tallow. 1.5d a pound in 1338
    // against wax at 8d (docs/plan/candle-split.md, docs/plan/household-goods-values.md §3).
    name: "Tallow Candles",
    warEconomyType: "essential",
    tags: [],
    icon: "good-candles",
    color: "#f3e6b3",
    value: 2.4,
    chance: 0,
    recipes: [{ Tallow: 1 }],
    unit: "block",
    demandCoverage: { utilities: 1 }
  },
  // One recorded piece each (medievalArmourContracts.ts). Appended so earlier default ids stay put.
  ...MEDIEVAL_ARMOUR_GOODS
];

function tradeProfile(
  weight: TradeScale,
  bulk: TradeScale,
  rarity: TradeScale,
  distancePremium: TradeTrend,
  timeValueTrend: TradeTrend,
  durability: TradeScale,
  lossRisk: TradeScale
): GoodTradeProfile {
  return { weight, bulk, rarity, distancePremium, timeValueTrend, durability, lossRisk };
}

const DEFAULT_TRADE_PROFILE = tradeProfile(3, 3, 2, 0, 0, 3, 2);

const GOOD_TRADE_PROFILES: Record<string, GoodTradeProfile> = {
  Wood: tradeProfile(4, 5, 1, -1, 0, 4, 2),
  Stone: tradeProfile(5, 5, 1, -2, 0, 5, 1),
  Marble: tradeProfile(5, 5, 4, 1, 0, 4, 3),
  "Iron Ore": tradeProfile(5, 5, 3, -1, 0, 5, 3),
  "Copper Ore": tradeProfile(5, 5, 3, -1, 0, 5, 3),
  "Tin Ore": tradeProfile(5, 5, 4, 0, 0, 5, 3),
  "Lead Ore": tradeProfile(5, 5, 3, -1, 0, 5, 3),
  "Silver Ore": tradeProfile(4, 4, 4, 0, 0, 5, 3),
  "Gold Ore": tradeProfile(4, 4, 5, 0, 0, 5, 3),
  "Chromium Ore": tradeProfile(4, 4, 4, 1, 0, 5, 2),
  "Nickel Ore": tradeProfile(4, 4, 4, 1, 0, 5, 2),
  "Molybdenum Ore": tradeProfile(3, 3, 5, 2, 0, 5, 2),
  "Silicon Ore": tradeProfile(5, 5, 2, -1, 0, 5, 2),
  "Iron Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Copper Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Tin Ingot": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  "Lead Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Silver Ingot": tradeProfile(2, 1, 4, 2, 0, 5, 2),
  "Gold Ingot": tradeProfile(2, 1, 5, 3, 0, 5, 2),
  "Chromium Ingot": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  "Nickel Ingot": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  "Molybdenum Ingot": tradeProfile(2, 2, 5, 3, 0, 5, 2),
  "Silicon Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Stainless Steel": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  Grain: tradeProfile(4, 4, 1, -1, -1, 2, 3),
  Fodder: tradeProfile(4, 5, 1, -2, -1, 2, 3),
  Cattle: tradeProfile(5, 5, 2, 0, -2, 1, 5),
  Cats: tradeProfile(1, 1, 2, -2, -2, 1, 5),
  // Trained working dogs are a lean, fragile live cargo like Cats — mostly sold/kept locally
  // rather than hauled long distance.
  Dogs: tradeProfile(1, 1, 2, -2, -2, 1, 5),
  // Pigs don't drove well over distance (stress/weight loss), so local sale is preferred even more
  // than Grain's -1; distancePremium keeps that as an economic disincentive, not a hard trade ban.
  Pig: tradeProfile(4, 4, 1, -1, -2, 1, 5),
  // A live bird is cheap and fragile enough that it was essentially never a long-haul trade good —
  // distancePremium matches Stone's -2 ("definitely sell it locally").
  Chicken: tradeProfile(2, 2, 1, -2, -2, 1, 5),
  Fish: tradeProfile(3, 3, 1, -1, -2, 1, 5),
  Game: tradeProfile(3, 3, 2, 0, -2, 1, 5),
  Meat: tradeProfile(3, 3, 2, 0, -2, 1, 5),
  // durability bumped to the 1-5 scale's max (Phase 5, §9.4): wine ages/stores better than most
  // goods, and viticultureAllocation.ts's reallocation-speed smoothing needs Wine and Raisins to
  // actually differ (both were 4 pre-Phase-5) for "Wine reallocates slower than Raisins" to hold.
  Wine: tradeProfile(3, 3, 3, 2, 2, 5, 2),
  Olives: tradeProfile(3, 3, 2, 1, -1, 3, 2),
  Honey: tradeProfile(3, 3, 2, 1, 0, 4, 1),
  Salt: tradeProfile(3, 2, 2, 1, 0, 5, 1),
  Dates: tradeProfile(2, 3, 2, 1, -1, 3, 2),
  Horses: tradeProfile(5, 5, 3, 1, -2, 2, 5),
  Elephants: tradeProfile(5, 5, 5, 2, -2, 1, 5),
  Camels: tradeProfile(5, 5, 3, 1, -2, 2, 5),
  Hemp: tradeProfile(3, 4, 2, 0, 0, 3, 2),
  Pearls: tradeProfile(1, 1, 5, 3, 0, 5, 2),
  Gemstones: tradeProfile(1, 1, 5, 3, 0, 5, 2),
  Woad: tradeProfile(3, 3, 2, 1, 0, 3, 2),
  Madder: tradeProfile(3, 3, 2, 1, 0, 3, 2),
  Kermes: tradeProfile(1, 2, 4, 3, 0, 3, 2),
  Incense: tradeProfile(1, 2, 4, 3, 0, 4, 2),
  Silk: tradeProfile(1, 2, 5, 3, 0, 3, 2),
  Spices: tradeProfile(1, 2, 5, 3, 0, 4, 2),
  Cocoa: tradeProfile(2, 2, 4, 3, 0, 4, 2),
  Coffee: tradeProfile(1, 2, 4, 3, 1, 4, 2),
  Maize: tradeProfile(4, 4, 2, 1, -1, 3, 2),
  Rice: tradeProfile(4, 4, 2, 1, -1, 3, 2),
  Soybeans: tradeProfile(3, 3, 2, 0, -1, 3, 2),
  Rubber: tradeProfile(3, 3, 4, 3, 0, 4, 2),
  Amber: tradeProfile(1, 1, 4, 2, 0, 5, 1),
  Furs: tradeProfile(2, 4, 3, 2, 0, 3, 2),
  Sheep: tradeProfile(5, 5, 2, 0, -2, 1, 5),
  Slaves: tradeProfile(5, 5, 3, 1, -2, 1, 5),
  Tar: tradeProfile(4, 3, 2, 0, 0, 4, 2),
  Sulfur: tradeProfile(3, 3, 4, 2, 0, 4, 2),
  Saltpeter: tradeProfile(3, 3, 4, 2, 0, 4, 2),
  Coal: tradeProfile(5, 4, 2, 0, 0, 5, 2),
  Coke: tradeProfile(5, 4, 3, 1, 0, 5, 2),
  Horseshoes: tradeProfile(3, 3, 3, 1, 0, 4, 2),
  Nails: tradeProfile(2, 2, 3, 1, 0, 4, 2),
  Cauldrons: tradeProfile(4, 4, 3, 2, 0, 4, 2),
  Pewter: tradeProfile(4, 3, 3, 2, 0, 5, 1),
  Steel: tradeProfile(4, 3, 4, 1, 0, 5, 2),
  "Machine Parts": tradeProfile(3, 2, 4, 2, 0, 4, 2),
  "Copper Wire": tradeProfile(4, 3, 4, 1, 0, 5, 2),
  "Stationary Steam Engine": tradeProfile(5, 5, 5, 1, 0, 4, 3),
  Rail: tradeProfile(5, 5, 3, 0, 0, 5, 2),
  Locomotive: tradeProfile(5, 5, 5, 1, 0, 4, 3),
  "Marine Steam Engine": tradeProfile(5, 5, 5, 1, 0, 4, 3),
  "Lab Glassware": tradeProfile(2, 2, 4, 2, 0, 2, 4),
  Medicines: tradeProfile(2, 2, 4, 2, 1, 3, 3),
  "Sulfuric Acid": tradeProfile(4, 3, 4, 1, 0, 2, 5),
  "Coal Tar": tradeProfile(4, 3, 3, 0, 0, 3, 3),
  Charcoal: tradeProfile(4, 3, 2, 0, 0, 4, 2),
  Oil: tradeProfile(3, 3, 2, 1, 0, 4, 2),
  Mahogany: tradeProfile(4, 5, 5, 3, 0, 4, 2),
  Whales: tradeProfile(4, 4, 2, 0, -2, 1, 5),
  Sugarcane: tradeProfile(3, 4, 3, 2, -1, 2, 3),
  Tea: tradeProfile(1, 2, 4, 3, 0, 3, 2),
  Tobacco: tradeProfile(1, 2, 4, 3, 1, 3, 2),
  Clay: tradeProfile(5, 5, 1, -2, 0, 4, 2),
  Brick: tradeProfile(5, 4, 2, -1, 0, 5, 2),
  "White sand": tradeProfile(5, 5, 1, -2, 0, 5, 1),
  Leather: tradeProfile(3, 3, 2, 0, 0, 4, 2),
  Cloth: tradeProfile(2, 3, 2, 1, 0, 3, 2),
  "Wool Blankets": tradeProfile(2, 3, 2, 1, 0, 3, 2),
  "Wool Cloth": tradeProfile(2, 3, 2, 1, 0, 3, 2),
  "Wool Garments": tradeProfile(2, 3, 3, 2, 0, 3, 2),
  "Fine Wool Cloth": tradeProfile(2, 2, 3, 2, 0, 3, 2),
  "Fine Wool Garments": tradeProfile(2, 2, 3, 2, 0, 3, 2),
  Garments: tradeProfile(2, 3, 3, 2, 0, 3, 2),
  "Linen Garments": tradeProfile(2, 3, 3, 2, 0, 3, 2),
  Ceramics: tradeProfile(4, 4, 3, 1, 0, 2, 4),
  Glass: tradeProfile(3, 4, 4, 2, 0, 1, 5),
  Ropes: tradeProfile(3, 4, 2, 0, 0, 4, 2),
  Paper: tradeProfile(1, 2, 3, 2, 0, 2, 3),
  Ink: tradeProfile(1, 1, 3, 2, 0, 3, 2),
  Books: tradeProfile(2, 2, 4, 3, 0, 3, 3),
  Sails: tradeProfile(3, 4, 3, 1, 0, 3, 2),
  Sloop: tradeProfile(5, 5, 5, 0, 0, 4, 3),
  Caravel: tradeProfile(5, 5, 5, 0, 0, 4, 3),
  Galleon: tradeProfile(5, 5, 5, 0, 0, 4, 3),
  Boots: tradeProfile(2, 3, 2, 1, 0, 4, 2),
  "Leather Goods": tradeProfile(2, 3, 2, 1, 0, 4, 2),
  "Tallow Candles": tradeProfile(2, 3, 1, 0, 0, 3, 2),
  Harnesses: tradeProfile(3, 3, 3, 1, 0, 4, 2),
  Barrels: tradeProfile(4, 5, 1, -1, 0, 4, 2),
  Bronze: tradeProfile(5, 4, 3, 1, 0, 5, 2),
  Tools: tradeProfile(4, 3, 3, 2, 0, 5, 2),
  Arms: tradeProfile(4, 3, 4, 2, 0, 5, 3),
  Arrows: tradeProfile(2, 2, 2, 1, 0, 3, 3),
  Gunpowder: tradeProfile(3, 3, 4, 2, 0, 2, 5),
  Bullets: tradeProfile(2, 1, 3, 1, 0, 4, 3),
  Muskets: tradeProfile(3, 3, 4, 2, 0, 5, 3),
  Artillery: tradeProfile(5, 5, 4, 1, 0, 5, 3),
  Coins: tradeProfile(2, 1, 5, 3, 0, 5, 3),
  Jewelry: tradeProfile(1, 1, 5, 3, 0, 4, 3),
  "Preserved food": tradeProfile(4, 4, 2, 1, 0, 4, 2),
  Vinegar: tradeProfile(3, 3, 2, 1, 1, 4, 2),
  Cheese: tradeProfile(3, 3, 3, 1, 1, 3, 2),
  // Room-temperature shelf life of roughly a month (unwashed) puts this alongside Preserved food's
  // "keeps a while, not a fast-decay good" timeValueTrend, not the freshFood day-count model — but
  // low value density and fragility (durability/lossRisk) mean it's still not worth hauling far.
  Egg: tradeProfile(2, 3, 1, 1, 0, 2, 3),
  Beer: tradeProfile(4, 4, 2, 1, -1, 2, 3),
  // Heavy as ale, but dearer, and it keeps and travels like wine.
  Mead: tradeProfile(4, 4, 3, 1, 1, 4, 2),
  Liquor: tradeProfile(2, 2, 4, 2, 1, 4, 2),
  Candles: tradeProfile(2, 3, 3, 1, 0, 3, 2),
  Soap: tradeProfile(3, 3, 3, 1, 0, 4, 2),
  Perfume: tradeProfile(1, 1, 5, 3, 0, 3, 3),
  Peat: tradeProfile(4, 4, 2, 0, 0, 4, 2),
  Resin: tradeProfile(2, 2, 3, 2, 0, 4, 2),
  "Medicinal herbs": tradeProfile(1, 2, 4, 3, -1, 2, 3),
  Shellfish: tradeProfile(3, 3, 2, 0, -2, 1, 5),
  Reeds: tradeProfile(3, 4, 1, -1, 0, 3, 2),
  Goats: tradeProfile(4, 4, 2, 0, -2, 1, 5),
  Wool: tradeProfile(3, 4, 2, 1, 0, 4, 1),
  Flax: tradeProfile(3, 4, 2, 0, 0, 3, 2),
  Linen: tradeProfile(2, 3, 3, 2, 0, 3, 2),
  Cotton: tradeProfile(3, 4, 3, 1, 0, 3, 2),
  Tallow: tradeProfile(4, 3, 1, 0, -1, 2, 3),
  Beeswax: tradeProfile(2, 2, 3, 2, 0, 5, 1),
  Flour: tradeProfile(4, 4, 1, -1, -1, 1, 3),
  Bread: tradeProfile(3, 3, 1, -2, -2, 1, 4),
  Timber: tradeProfile(4, 5, 2, 0, 0, 4, 2),
  Alum: tradeProfile(3, 3, 4, 2, 0, 5, 1),
  Ash: tradeProfile(5, 5, 1, -2, 0, 3, 2),
  Potash: tradeProfile(2, 2, 3, 2, 0, 5, 1),
  Slag: tradeProfile(5, 5, 1, -2, 0, 5, 1),
  Ivory: tradeProfile(1, 1, 5, 3, 0, 5, 2),
  Coral: tradeProfile(1, 1, 4, 3, 0, 4, 2),
  Stockfish: tradeProfile(3, 3, 2, 1, 0, 4, 2),
  "Spinning Wheel": tradeProfile(4, 4, 3, 1, 0, 4, 2),
  // Fresh fruit spoils faster than Grain (durability/timeValueTrend below Grain's tradeProfile(4,4,1,-1,-1,2,3)).
  Grapes: tradeProfile(4, 4, 1, -1, -2, 1, 3),
  // Dried, shelf-stable — same profile class as Stockfish.
  Raisins: tradeProfile(3, 3, 2, 1, 0, 4, 2),
  // A single piece travels like other durable craft goods. A harness or a bard is the heavier crate.
  ...Object.fromEntries(
    MEDIEVAL_ARMOUR_PIECES.map(piece => [
      piece.name,
      piece.heavy ? tradeProfile(3, 3, 4, 2, 0, 5, 2) : tradeProfile(2, 2, 3, 2, 0, 5, 2)
    ])
  )
};

export function getDefaultGoodTradeProfile(good: Pick<Good, "name" | "tags" | "unit" | "value">): GoodTradeProfile {
  const profile = GOOD_TRADE_PROFILES[good.name];
  if (profile) return { ...profile };

  const isLuxury = good.tags.includes("luxury") || good.value >= 8;
  const isFood = good.tags.includes("food");
  const isMineral = good.tags.includes("mineral") || good.tags.includes("ore");
  const isLiveCargo = good.unit === "head" || good.unit === "slave";

  return {
    ...DEFAULT_TRADE_PROFILE,
    weight: isMineral ? 5 : isLiveCargo ? 5 : isLuxury ? 2 : DEFAULT_TRADE_PROFILE.weight,
    bulk: isLiveCargo ? 5 : isLuxury ? 2 : DEFAULT_TRADE_PROFILE.bulk,
    rarity: isLuxury ? 4 : DEFAULT_TRADE_PROFILE.rarity,
    distancePremium: isLuxury ? 2 : DEFAULT_TRADE_PROFILE.distancePremium,
    timeValueTrend: isFood || isLiveCargo ? -1 : DEFAULT_TRADE_PROFILE.timeValueTrend,
    durability: isFood || isLiveCargo ? 2 : DEFAULT_TRADE_PROFILE.durability,
    lossRisk: isLiveCargo ? 5 : isFood ? 3 : DEFAULT_TRADE_PROFILE.lossRisk
  };
}

/** Fresh food a region's households eat, by the needs it is worked out from, a population point a month. */
const FRESH_FOOD_DEMAND: Readonly<Record<string, (region: EconomyRegionProfile) => number>> = {
  Milk: region => getDairyTargets(region).freshMilkLitersPerPersonYear / 12,
  Grapes: region => getGrapeTargets(region).freshKilogramsPerPersonYear / 12,
  Apples: region => getOrchardTargets(region).freshAppleKilogramsPerPersonYear / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT,
  Pears: region => getOrchardTargets(region).freshPearKilogramsPerPersonYear / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT
};

/**
 * The catalogue rows of an economy region (docs/plan/economy-region-profile.md §3.3): GOODS_DATA with the
 * region's own fields over it, then the goods only it has. For Europe, GOODS_DATA itself.
 */
export const getCatalogueRows = byEconomyRegion((region): readonly GoodData[] => {
  if (region === DEFAULT_ECONOMY_REGION_PROFILE) return GOODS_DATA;
  const { overrides, added } = REGION_GOODS[region];
  for (const name of Object.keys(overrides))
    if (!GOODS_DATA.some(good => good.name === name)) throw new Error(`${region} overrides an unknown good ${name}`);
  const shared = GOODS_DATA.map(good => {
    const demand = FRESH_FOOD_DEMAND[good.name];
    const freshFood = good.freshFood &&
      demand && { ...good.freshFood, householdDemandPerPopulationMonth: demand(region) };
    const recipes = good.recipes?.map(recipe =>
      Object.fromEntries(Object.entries(recipe).map(([name, units]) => [goodInRole(name, region), units]))
    );
    return { ...good, ...(recipes && { recipes }), ...(freshFood && { freshFood }), ...overrides[good.name] };
  });
  return [...shared, ...added];
});

/** The shipped goods of an economy region, with their ids. Shared: clone before changing one. */
const getDefaultGoods = byEconomyRegion((region): readonly Good[] => {
  const rows = getCatalogueRows(region);
  return rows.map((good, index): Good => {
    let recipes: Good["recipes"];
    if ("recipes" in good && good.recipes) {
      recipes = good.recipes.map(recipe => {
        const entries = Object.entries(recipe).map(([key, value]) => {
          const i = rows.findIndex(g => g.name === key);
          if (i === -1) throw new Error(`Unknown ingredient ${key} in good ${good.name}`);
          return [i + 1, value];
        });
        return Object.fromEntries(entries);
      });
    }

    let byproducts: Good["byproducts"];
    if ("byproducts" in good && good.byproducts) {
      byproducts = good.byproducts.map(entry => {
        if (!entry) return undefined;
        const resolved = Object.entries(entry).map(([key, value]) => {
          const i = rows.findIndex(candidate => candidate.name === key);
          if (i === -1) throw new Error(`Unknown byproduct ${key} in good ${good.name}`);
          return [i + 1, value];
        });
        return Object.fromEntries(resolved);
      });
    }

    const trade = good.trade ?? getDefaultGoodTradeProfile(good);
    return {
      i: index + 1,
      ...good,
      trade,
      // A good switched to measured slots takes them even where the catalogue row names its own.
      cargo: good.cargo
        ? { ...good.cargo, cargoSlotsPerUnit: measuredCargoSlotsPerUnit(good) ?? good.cargo.cargoSlotsPerUnit }
        : getDefaultGoodCargoProfile({ ...good, trade }),
      ...(recipes && { recipes }),
      ...(byproducts && { byproducts }),
      tradeHeading: good.tradeHeading ?? catalogTradeHeading(good.name)
    };
  });
});

export class GoodsModule {
  private get worldContext() {
    return getWorldContext();
  }

  private cells!: PackedGraph["cells"];
  private cellId: number = 0;
  private goodById: Good[] = [];

  // Place a bonus good on every eligible cell based on the current catalogue
  generate(options: { randomSeed?: number } = {}) {
    TIME && console.time("generateGoods");
    Math.random = Alea(options.randomSeed ?? this.worldContext.seed);
    const shuffle = shuffler(() => Math.random());

    if (!getGoods().length) this.restoreDefaults();

    this.cells = this.worldContext.pack.cells;
    const goodColumn = new Uint16Array(this.cells.i.length);
    setGoodCellColumn(goodColumn);

    const resourceMaxCells = Math.ceil((200 * this.cells.i.length) / 5000);
    const resources: Record<number, number> = {};

    const methods = `{${Object.keys(this.getMethods()).join(", ")}}`;
    const shuffledCells = shuffle(Array.from(this.cells.i));
    const goods = getGoods().filter(isGoodEnabled);

    for (const cellId of shuffledCells) {
      if (!(cellId % 10)) shuffle(goods);
      if (this.cells.biomeCode[cellId] === 11 && this.worldContext.biomesData.habitability[11] === 0) continue; // skip glaciers
      this.cellId = cellId;

      for (const good of goods) {
        if (!good.distribution || !good.chance) continue;
        if (resources[good.i] >= resourceMaxCells) continue;
        if (Math.random() * 100 > good.chance) continue;

        const spread = new Function(methods, `return ${good.distribution}`);
        if (!spread(this.getMethods())) continue;

        goodColumn[cellId] = good.i;
        resources[good.i] = (resources[good.i] || 0) + 1;
        break;
      }
    }

    TIME && console.timeEnd("generateGoods");
    this.sync();
  }

  regeneratePlacement(goodId: number) {
    this.sync();
    const good = this.get(goodId);
    if (!good) return;

    TIME && console.time("regenerateGoodPlacement");
    this.cells = this.worldContext.pack.cells;
    let goodColumn = getGoodCellColumn();
    if (!goodColumn.length || goodColumn.length !== this.cells.i.length) {
      goodColumn = new Uint16Array(this.cells.i.length);
      setGoodCellColumn(goodColumn);
    }

    for (const cellId of this.cells.i) {
      if (goodColumn[cellId] === goodId) goodColumn[cellId] = 0;
    }

    if (!isGoodEnabled(good)) {
      TIME && console.timeEnd("regenerateGoodPlacement");
      return;
    }

    if (!good.distribution || !good.chance) {
      TIME && console.timeEnd("regenerateGoodPlacement");
      return;
    }

    const resourceMaxCells = Math.ceil((200 * this.cells.i.length) / 5000);
    const resources: Record<number, number> = {};
    const methods = `{${Object.keys(this.getMethods()).join(", ")}}`;
    const shuffledCells = shuffler(() => Math.random())(Array.from(this.cells.i));
    const spread = new Function(methods, `return ${good.distribution}`);

    for (const cellId of shuffledCells) {
      if (this.cells.biomeCode[cellId] === 11 && this.worldContext.biomesData.habitability[11] === 0) continue; // skip glaciers
      this.cellId = cellId;

      if (goodColumn[cellId]) continue;
      if (resources[good.i] >= resourceMaxCells) continue;
      if (Math.random() * 100 > good.chance) continue;

      if (!spread(this.getMethods())) continue;

      goodColumn[cellId] = good.i;
      resources[good.i] = (resources[good.i] || 0) + 1;
    }

    TIME && console.timeEnd("regenerateGoodPlacement");
  }

  /**
   * Gives a newly promoted settlement an urban bonus good suited to the cell's
   * biome. Existing deposits are retained: a mine or other mapped resource is
   * already a more specific local product than the biome fallback.
   */
  assignBiomeProduct(cellId: number): number | null {
    const cells = this.worldContext.pack.cells;
    let goodColumn = getGoodCellColumn();
    if (goodColumn.length !== cells.i.length) {
      goodColumn = new Uint16Array(cells.i.length);
      setGoodCellColumn(goodColumn);
    }
    if (cellId < 0 || cellId >= cells.i.length || goodColumn[cellId]) return null;

    const biomeId = cells.biomeCode[cellId];
    const biomesData = this.worldContext.biomesData;
    const matchingGoods = getGoods().filter(good => {
      if (!isGoodEnabled(good) || good.name === "Clay") return false;
      return resolveBiomeOutputRate(biomeId, good.biomeOutput, good.biomeOutputByTag, biomesData) > 0;
    });
    if (!matchingGoods.length) return null;

    // The map-cell id makes the choice stable across saves and reloads while
    // sharing compatible biome products between nearby new settlements.
    const selected = matchingGoods[(cellId + biomeId) % matchingGoods.length];
    goodColumn[cellId] = selected.i;
    return selected.i;
  }

  restoreDefaults() {
    const goods = structuredClone(getDefaultGoods()) as Good[];
    applyHistoricalPeriodPricing(goods);
    setGoods(goods);
    this.sync();
  }

  getMethods(cellId: number = this.cellId) {
    return {
      random: (number: number) => number >= 100 || (number > 0 && number / 100 > Math.random()),
      nth: (number: number) => !(cellId % number),
      minHabitability: (min: number) =>
        this.worldContext.biomesData.habitability[this.worldContext.pack.cells.biomeCode[cellId]] >= min,
      habitability: () => this.worldContext.biomesData.habitability[this.cells.biomeCode[cellId]] > Math.random() * 100,
      elevation: () => this.worldContext.pack.cells.h[cellId] / 100 > Math.random(),
      biome: (...biomes: number[]) => biomes.includes(this.worldContext.pack.cells.biomeCode[cellId]),
      biomeTag: (...tags: string[]) => {
        const code = this.worldContext.pack.cells.biomeCode[cellId];
        const cellTags = this.worldContext.biomesData.tags?.[code] ?? [];
        return tags.some(t => cellTags.includes(t as BiomeTag));
      },
      minHeight: (heigh: number) => this.worldContext.pack.cells.h[cellId] >= heigh,
      maxHeight: (heigh: number) => this.worldContext.pack.cells.h[cellId] <= heigh,
      minTemp: (temp: number) => this.worldContext.grid.cells.temp[this.worldContext.pack.cells.g[cellId]] >= temp,
      maxTemp: (temp: number) => this.worldContext.grid.cells.temp[this.worldContext.pack.cells.g[cellId]] <= temp,
      shore: (...rings: number[]) => rings.includes(this.worldContext.pack.cells.t[cellId]),
      type: (...types: string[]) => {
        const feature = this.worldContext.pack.features[this.worldContext.pack.cells.f[cellId]];
        return types.includes(feature.group || feature.type);
      },
      coastalHabitat: (...habitats: string[]) => {
        const code = this.worldContext.pack.cells.coastalHabitat?.[cellId] ?? 0;
        return habitats.includes(getCoastalHabitatKey(code));
      },
      nearshoreHabitat: (...habitats: string[]) => {
        const code = this.worldContext.pack.cells.nearshoreHabitat?.[cellId] ?? 0;
        return habitats.includes(getNearshoreHabitatKey(code));
      },
      river: () => this.worldContext.pack.cells.r[cellId]
    };
  }

  /**
   * Cells where a good's distribution lets it lie, whatever its odds: the chance rolls of the bonus-good scatter count
   * as met, so the answer is the ground's and the same each time.
   */
  getDepositCells(good: Pick<Good, "distribution">): number[] {
    if (!good.distribution) return [];
    this.cells = this.worldContext.pack.cells;
    const sure = () => true;
    const names = Object.keys(this.getMethods()).join(", ");
    const spread = new Function(`{${names}}`, `return ${good.distribution}`);
    return Array.from(this.cells.i).filter(cellId =>
      Boolean(spread({ ...this.getMethods(cellId), random: sure, habitability: sure, elevation: sure }))
    );
  }

  getBiomesProduction(): Record<number, { goodId: number; production: number }[]> {
    const biomesData = this.worldContext.biomesData;
    const codes = biomesData.i?.length
      ? biomesData.i
      : Array.from({ length: biomesData.name?.length ?? 0 }, (_, i) => i);
    return getGoods().reduce(
      (acc, good) => {
        if (!isGoodEnabled(good)) return acc;
        if (!good.biomeOutput && !good.biomeOutputByTag) return acc;
        for (const biomeId of codes) {
          const production = resolveBiomeOutputRate(biomeId, good.biomeOutput, good.biomeOutputByTag, biomesData);
          if (production) {
            if (!acc[biomeId]) acc[biomeId] = [];
            acc[biomeId].push({ goodId: good.i, production });
          }
        }
        return acc;
      },
      {} as Record<number, { goodId: number; production: number }[]>
    );
  }

  getStroke(colorHex: string): string {
    const c = color(colorHex);
    return c ? c.darker(2).formatHex() : colorHex;
  }

  get(i: number): Good | undefined {
    const indexed = this.goodById[i];
    if (indexed) return indexed;
    const good = getGoods().find(candidate => candidate.i === i);
    if (good) this.goodById[i] = good;
    return good;
  }

  /** True only while a catalogue entry still exactly matches its shipped definition. */
  isUnmodifiedDefault(good: Readonly<Good>): boolean {
    const defaultGood = getDefaultGoods()[good.i - 1];
    return defaultGood?.name === good.name && catalogueIdentity(defaultGood) === catalogueIdentity(good);
  }

  sync() {
    this.goodById = [];
    for (const good of getGoods()) this.goodById[good.i] = good;
  }

  /** Returns a detached shipped default, for additive migrations of existing catalogues. */
  getDefaultGood(name: string): Good | undefined {
    const good = getDefaultGoods().find(candidate => candidate.name === name);
    return good ? structuredClone(good) : undefined;
  }
}

function catalogueIdentity(good: Readonly<Good>): string {
  const { tradeHeading: _tradeHeading, ...identity } = good;
  return JSON.stringify(identity);
}

export const Goods = new GoodsModule();

/**
 * Converts one recipe alternative's `byproducts[recipeIndex]` record into a flat `{goodId, units}`
 * list, scaled by `perUnitMultiplier`.
 *
 * Deliberately pure — it does not check whether a byproduct Good exists or is enabled under the
 * current era settings. Every call site already resolves/deposits the byproduct Good itself right
 * after calling this (production-generator.ts's `buildRecipesArray` via `Goods.get` +
 * `isGoodEnabled`; markets-generator.ts's `addRuralOutput` via its own `isGoodEnabled` guard), so
 * baking a second enablement check in here would add a hidden dependency on the live `Goods`
 * registry without changing the outcome. Extracted so both execution paths for `Good.recipes`
 * share this one list-building step instead of hand-rolling it independently — that duplication is
 * how the cell-local commercial path's Pomace byproduct went missing for a while after Wine's
 * byproduct was added (docs/plan/wine-pomace-distillation.md §1.5). `perUnitMultiplier` lets a
 * caller either pre-scale by an already-known output quantity (the commercial path, which resolves
 * units immediately) or leave the raw per-unit rate for a caller that scales later (the worker
 * loop, which multiplies by `actualYield` at execution time).
 */
export function expandRecipeByproducts(
  byproducts: Good["byproducts"],
  recipeIndex: number,
  perUnitMultiplier = 1
): { goodId: number; units: number }[] {
  return Object.entries(byproducts?.[recipeIndex] ?? {}).map(([goodId, amount]) => ({
    goodId: +goodId,
    units: amount * perUnitMultiplier
  }));
}

const LIVE_ANIMAL_GOOD_NAMES = new Set([
  "Cattle",
  "Horses",
  "Elephants",
  "Camels",
  "Sheep",
  "Goats",
  "Pig",
  "Chicken",
  "Cats"
]);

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

/** Wine's pressing leaves its Pomace whichever container it goes out in: one entry a recipe. */
function alignWinePomace(goods: Good[], wine: Good): void {
  const pomace = goods.find(good => good.name === "Pomace");
  if (!pomace || !wine.byproducts) return;
  wine.byproducts = (wine.recipes ?? []).map(() => ({ [pomace.i]: WINE_POMACE_LOTS_PER_CASK }));
}

/**
 * A drink's recipes on a saved catalogue's own ids, each in every container the catalogue has:
 * casks, pots and bottles, each at the trip's loss (returnableContainers.ts). Barrels come first.
 */
function withSavedDrinkContainers(
  goods: Good[],
  drink: ReturnableDrink,
  bases: Record<number, number>[]
): Record<number, number>[] {
  const containers = DRINK_CONTAINER_CHOICES[drink].flatMap(name => {
    const good = goods.find(candidate => candidate.name === name);
    return good ? [{ name, i: good.i }] : [];
  });
  return bases.flatMap(base =>
    containers.map(container => ({ ...base, [container.i]: getContainerReplacementPerLot(drink, container.name) }))
  );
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

/** Bolts of linen in a bale (goods-physical-units.md §24). */
const LINEN_BOLTS_PER_BALE = 10;
/** Bottles of ink in a barrel (§25). */
const INK_BOTTLES_PER_BARREL = 120;

/** Counts a good's market stock in lots `factor` times the size (a fifth of the casks for a tun). */
function scaleMarketStock(good: Good, factor: number): void {
  for (const market of getMarkets()) {
    const row = market.goods[good.i];
    if (row) setStock(row, good.i, rn(row.stock * factor, 4), "load.unitMigration");
  }
}

/** Changes a saved good's unit from `from` to `to` and counts the market stock in units `perUnit` times larger. */
function migrateLargerUnit(goodName: string, from: string, to: string, perUnit: number): boolean {
  const good = getGoods().find(candidate => candidate.name === goodName);
  if (!good || good.unit !== from) return false;
  good.unit = to;
  for (const market of getMarkets()) {
    const row = market.goods[good.i];
    if (row) setStock(row, good.i, rn(row.stock / perUnit, 4), "load.unitMigration");
  }
  return true;
}

/**
 * Moves a saved catalogue's Linen from the 20 kg bolt to the 200 kg bale: the unit changes and
 * the market stock is counted in bales, a tenth of the bolts. The value (6) is kept, so a lot keeps
 * its worth. Cargo already under way and orders keep their figures; they are a few bolts.
 */
export function migrateLinenBale(): boolean {
  return migrateLargerUnit("Linen", "bolt", "bale", LINEN_BOLTS_PER_BALE);
}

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

/**
 * Moves goods still at an old shipped value to its new one. The values are the European catalogue's, so a map
 * of another economy region is left alone: a price of its own may equal the old value by chance.
 */
function applyValueChanges(changes: Readonly<Record<string, readonly [number, number]>>): boolean {
  if (getEconomyRegionProfile() !== DEFAULT_ECONOMY_REGION_PROFILE) return false;
  let changed = false;
  for (const good of getGoods()) {
    const change = changes[good.name];
    if (!change || good.value !== change[0]) continue;
    good.value = change[1];
    changed = true;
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

/**
 * Appends the shipped goods `names` a saved catalogue lacks. Existing ids, stocks and prices stay.
 * Recipes are resolved against this save's ingredient ids, not the shipped catalogue's positions.
 */
function appendShippedGoods(names: readonly string[]): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  const added: Good[] = [];
  for (const name of names) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    added.push(shipped);
  }
  if (added.length === 0) return false;
  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const good of added) {
    const template = getCatalogueRows().find(entry => entry.name === good.name);
    good.recipes = (template?.recipes ?? []).map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${good.name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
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
