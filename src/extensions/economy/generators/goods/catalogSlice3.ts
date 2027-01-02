import type { GoodData } from "../goodsGeneratorTypes";
import { TEXTILE_RECIPES } from "../textileRecipeContracts";
import { WOOD_RECIPE_CONTRACTS } from "../woodRecipeContracts";
import {
  BARILLA_BARREL_VALUE,
  BARILLA_DISTRIBUTION,
  INK_BARRELS_PER_BOOK,
  MEAT_WAIN_VALUE,
  PEAT_BALE_VALUE,
  POTASH_ASH_PER_UNIT,
  POTASH_BARREL_VALUE
} from "./goodsCatalogConstants";

/**
 * Default goods catalogue slice 3 of 4 (first appended block).
 * Entry order determines default Good IDs across all slices; do not reorder or insert here.
 * Append new goods to the end of `catalogSlice4.ts`.
 */
export const CATALOG_SLICE_3: GoodData[] = [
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
    // A 200 kg bale (10 bolts of 20 kg) at 41.9 times the grain price per kilogram. A model value, set so that
    // Linen Garments fall in the range of the one source, a chemise at 8 d in 1313 (Dyer), whose weight is itself
    // assumed (docs/analytics/linen-value-1300-20261228.md); was 8 (goods-physical-units.md §24).
    value: 18,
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
  }
];
