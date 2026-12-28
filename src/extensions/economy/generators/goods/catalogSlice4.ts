import { PERENNIAL_CROP_PROFILES } from "@/data/perennialCrops";
import { STAPLE_CROP_PROFILES } from "@/data/stapleCrops";
import {
  GRAPES_LOTS_PER_RAISINS_LOT,
  getGrapeTargets,
  getOrchardTargets,
  KILOGRAMS_PER_ORCHARD_FRUIT_LOT,
  ORCHARD_FRUIT_LOTS_PER_DRIED_LOT
} from "../foodLots";
import type { GoodData } from "../goodsGeneratorTypes";
import { MEDIEVAL_ARMOUR_GOODS } from "../medievalArmourContracts";
import { TEXTILE_RECIPES, UNDYED_WOOL_GARMENTS } from "../textileRecipeContracts";
import { WOOD_RECIPE_CONTRACTS } from "../woodRecipeContracts";
import {
  SCARLET_CLOTH_VALUE,
  STEAMSHIP_VALUE,
  UNDYED_WOOL_CLOTH_VALUE,
  UNDYED_WOOL_GARMENTS_VALUE
} from "./goodsCatalogConstants";

/**
 * Default goods catalogue slice 4 of 4 (latest appended block).
 * Entry order determines default Good IDs across all slices; append new goods to the end of this array.
 */
export const CATALOG_SLICE_4: GoodData[] = [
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
    // 12 bales of Linen (216) plus tailoring at the 1300 multiple-5 wage (8.54), at 85% of value
    // (docs/plan/labor-per-good.md §10.19); was 123 before Linen was repriced to c.1300 levels.
    value: 264,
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
