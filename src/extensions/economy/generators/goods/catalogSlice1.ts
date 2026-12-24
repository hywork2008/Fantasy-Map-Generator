import { DYE_CROP_PROFILES, PERENNIAL_CROP_PROFILES } from "@/data/perennialCrops";
import { STAPLE_CROP_PROFILES } from "@/data/stapleCrops";
import { GRAPES_LOTS_PER_WINE_LOT } from "../foodLots";
import type { GoodData } from "../goodsGeneratorTypes";
import { DRINK_CONTAINER_CHOICES, withDrinkContainers } from "../returnableContainers";
import { WOOD_RECIPE_CONTRACTS } from "../woodRecipeContracts";
import {
  HONEY_BARREL_VALUE,
  HONEY_DISTRIBUTION,
  HONEY_OUTPUT_BY_TAG,
  KERMES_BAG_VALUE,
  KERMES_DISTRIBUTION,
  MADDER_BAG_VALUE,
  TAR_BARREL_VALUE,
  UNTAXED_SALT_BAG_VALUE,
  WINE_POMACE_LOTS_PER_CASK,
  WOAD_BAG_VALUE,
  WOOD_PILE_VALUE
} from "./goodsCatalogConstants";

/**
 * Default goods catalogue slice 1 of 4.
 * Entry order determines default Good IDs across all slices; do not reorder or insert here.
 * Append new goods to the end of `catalogSlice4.ts`.
 */
export const CATALOG_SLICE_1: GoodData[] = [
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
  }
];
