import { getDairyTargets, HONEY_BARRELS_PER_MEAD_LOT, MILK_LOTS_PER_CHEESE_LOT } from "../foodLots";
import type { GoodData } from "../goodsGeneratorTypes";
import {
  GUNPOWDER_CHARCOAL_PER_BARREL,
  GUNPOWDER_SALTPETER_PER_BARREL,
  GUNPOWDER_SULFUR_PER_BARREL
} from "../gunpowderRecipe";
import { BOOTS_HIDES_PER_LOT } from "../leatherConstants";
import { RENNET_BARRELS_PER_CHEESE_LOT } from "../rennet";
import { withDrinkContainers } from "../returnableContainers";
import { TEXTILE_RECIPES } from "../textileRecipeContracts";
import { PRESERVED_FISH_ASH, PRESERVED_FISH_WOOD_RECIPE, WOOD_RECIPE_CONTRACTS } from "../woodRecipeContracts";
import {
  ASH_SACK_VALUE,
  BARILLA_BARRELS_PER_GLASS_LOT,
  BARILLA_BARRELS_PER_SOAP,
  CASTILE_SOAP_VALUE,
  CAUSTIC_SODA_BARRELS_PER_SOFT_SOAP,
  GRAIN_WAINS_PER_ALE_CASK,
  INK_BARRELS_PER_BOOK,
  MEAD_TUN_VALUE,
  NAILS_KEG_VALUE,
  ORCHARD_FRUIT_LOTS_PER_FERMENTED_CASK,
  PEWTER_LEAD_PER_LOT,
  PEWTER_LOT_VALUE,
  PEWTER_TIN_PER_LOT,
  POMACE_LOTS_PER_POMACE_WINE_CASK,
  POTASH_BARRELS_PER_SOFT_SOAP,
  REED_BUNDLES_PER_HEMP_WAIN,
  ROPE_HEMP_PER_COIL,
  ROPE_REEDS_PER_COIL,
  ROPE_TAR_PER_COIL,
  SAILS_CLOTH_LOTS_PER_SET,
  SAILS_SET_VALUE,
  SHORE_DEPOSIT_DISTRIBUTION,
  SOAP_OIL_BARRELS_PER_BARILLA_SOAP,
  SODA_ASH_BARRELS_PER_CASTILE_SOAP,
  SOFT_SOAP_VALUE,
  shipGoodValue,
  TALLOW_BARRELS_PER_SOFT_SOAP,
  TARRED_ROPE_VALUE
} from "./goodsCatalogConstants";

/**
 * Default goods catalogue slice 2 of 4.
 * Entry order determines default Good IDs across all slices; do not reorder or insert here.
 * Append new goods to the end of `catalogSlice4.ts`.
 */
export const CATALOG_SLICE_2: GoodData[] = [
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
    // this catalogue's default historicalPeriod — see technologyProgress/periodStartStages.ts's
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
  }
];
