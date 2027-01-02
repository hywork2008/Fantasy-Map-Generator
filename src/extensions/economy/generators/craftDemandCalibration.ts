/**
 * Authored per-good demand and labor intensity (docs/plan/craft-demand-calibration.md §3).
 * laborPointsPerLot is an authored constant (policy A) — not solved at runtime from expected/lots.
 */

import { STAPLE_NEED_KG_PER_PERSON_YEAR } from "@/generators/settlementClearance";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getMarketSettings } from "@/simulation/marketSettings";
import { byEconomyRegion, getPerPersonNeeds, type PerPersonNeeds } from "@/simulation/regionalNeeds";
import { getLaterGoodKgPerPerson, goodInRole, sharedGoodOf } from "@/simulation/regionGoodRoles";
import { getHarnessAnnualLotsPerHorse, getMilitiaArmsAnnualSetsPerPerson, HARNESS_SETS_PER_LOT } from "./armsStockpile";
import { DEFAULT_PEOPLE_PER_POPULATION_POINT, REFERENCE_FIXTURE_LABOR_PEOPLE } from "./craftScale";
import { GROSS_FOOD_NEED } from "./foodConstants";
import {
  BOOTS_PAIRS_PER_LOT,
  CANDLE_KG_PER_LOT,
  getCountrysideAnnualLotsPerPerson,
  getMarketBuyerFactor,
  isCountrysideGood,
  isRuralTallowCandlesHomeDip
} from "./footwearDemand";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import type { DemandCategory } from "./goodsGeneratorTypes";
import type { CraftKnowledgeDomain } from "./guildKnowledgeTypes";
import { BASE_HOUSING_RECIPE_BY_CULTURE, getMasonMaterialShare } from "./housingRecipes";
import { getEffectiveCandleKgPerPerson } from "./livestockBodyPolicy";
import type { Market } from "./marketTypes";
import { MEDIEVAL_ARMOUR_LABOR } from "./medievalArmourContracts";
import { getWardrobesPerPersonYear, PEOPLE_PER_TEXTILE_MARKET_LOT } from "./wardrobeNeeds";

export type DemandProvenanceKind =
  | "householdPerCapita"
  | "recipeDerived"
  | "militaryLedger"
  | "strategicOrder"
  | "categoryResidual";

export interface GoodDemandCalibrationRow {
  goodName: string;
  /** null for work outside the town guilds (the forest's tar kilns). */
  domain: CraftKnowledgeDomain | null;
  inlandShare: number;
  portShare: number;
  provenances: readonly DemandProvenanceKind[];
  /** Annual lots per labor-person when provenance is household; omitted when lots are a floor. */
  annualLotsPerPerson?: number;
  fixtureLotsPerMonth: number;
  laborPointsPerLotAtDefaultRate: number;
  residualWeight: number;
  residualCategory?: "hunting" | "luxury";
  /**
   * The towns buy the floor itself each month before their generic category demand
   * (urban-craft-staffing.md §10.4): otherwise their utilities budget bought less than the floor
   * and the unsold stock stopped the craft (Boots, Candles).
   */
  householdPurchase?: boolean;
  /**
   * The market's floor is the containers its household drinks wear out (ale with its water-safety
   * share, wine, cider), not the per-head rate, which stays the fallback without a market
   * (urban-craft-staffing.md §12 item 20).
   */
  floorFromHouseholdDrinks?: boolean;
  /**
   * The market's floor is its towns' soap need (townSoap.ts), not the per-head rate, which stays
   * the fallback without a market (docs/plan/town-soap.md §3.4).
   */
  floorFromTownSoap?: boolean;
  /**
   * The market's floor is the potash its soft soap floor boils (townSoap.ts), not the per-head
   * rate, which stays the fallback without a market (docs/plan/town-soap.md §3.5).
   */
  floorFromSoapPotash?: boolean;
  typicalRecipeIndex?: number;
  sources: readonly string[];
}

/** Grown horses a person in the Horseshoes row's fallback rate (0.00085 lots of 0.008 a horse). */
const FALLBACK_GROWN_HORSES_PER_PERSON = 0.10625;

/** Working days in a craftsman's month (about 250 a year). */
export const CRAFT_WORK_DAYS_PER_MONTH = 250 / 12;
/**
 * A wardrobe lot is 1,000 wardrobes at about 6.5 tailor-days each. The former 0.972 points (about a
 * month a wardrobe) cost more than the garment at the 1300 wage (docs/plan/wage-multiple-1300.md).
 */
export const TAILORING_POINTS_PER_WARDROBE_LOT = (1000 * 6.5) / CRAFT_WORK_DAYS_PER_MONTH / 1000;

/**
 * Wains of Brick a year a person of a stable Generic town: its brick share (0.2 of 0.55) of the town masonry, in
 * goodMeasureCatalog.ts's WAIN_KG, not imported: that module imports this one.
 */
const getFallbackBrickWainsPerPerson = (needs: PerPersonNeeds): number =>
  (needs.townMasonry.amount * BASE_HOUSING_RECIPE_BY_CULTURE.Generic.brick) /
  getMasonMaterialShare(BASE_HOUSING_RECIPE_BY_CULTURE.Generic) /
  (STAPLE_NEED_KG_PER_PERSON_YEAR / GROSS_FOOD_NEED);

const buildGoodDemandCalibrations = (needs: PerPersonNeeds): readonly GoodDemandCalibrationRow[] => [
  {
    goodName: "Barrels",
    domain: "woodworking",
    inlandShare: 0.5,
    portShare: 0.3,
    provenances: ["recipeDerived"],
    annualLotsPerPerson: 0.078,
    floorFromHouseholdDrinks: true,
    fixtureLotsPerMonth: 58.5,
    // One barrel in about a cooper's day (docs/plan/wage-multiple-1300.md §2).
    laborPointsPerLotAtDefaultRate: 1 / CRAFT_WORK_DAYS_PER_MONTH / 1000,
    residualWeight: 0,
    sources: [
      "urban ale fillings: 0.65 adults × 300 L / 200 L cask × 0.08 turnover (foodLots.ts ALE_TARGETS.urbanLitersPerAdultYear; urban-craft-staffing.md §10.5). It was 48 L"
    ]
  },
  {
    goodName: "Ropes",
    domain: "woodworking",
    inlandShare: 0.3,
    portShare: 0.5,
    // Rope is made to the shipwrights' and raftsmen's orders, as sails are: no household buys the
    // tarred coil, and a per-head floor of 0.002 coils left years of it unsold
    // (docs/plan/rope-demand-floor.md). The floor keeps a town's ropers in practice.
    provenances: ["strategicOrder"],
    fixtureLotsPerMonth: 0.05,
    laborPointsPerLotAtDefaultRate: 0.00396,
    residualWeight: 0,
    sources: [
      "floor 0.05 coil/month at the 9,000-person fixture, as Sails; shipbuilding orders add at runtime",
      "5.94 labor points of ropers over the former 1.5-coil floor (craft-demand-calibration.md §5)"
    ]
  },
  {
    goodName: "Arrows",
    domain: "woodworking",
    inlandShare: 0.2,
    portShare: 0.2,
    provenances: ["householdPerCapita", "militaryLedger"],
    annualLotsPerPerson: 0.0010666667,
    fixtureLotsPerMonth: 0.8,
    laborPointsPerLotAtDefaultRate: 0.00495,
    residualWeight: 0.5,
    residualCategory: "hunting",
    sources: ["peacetime 0.8 quiver/month at the 9000-person fixture; military ledger adds at runtime"]
  },
  {
    goodName: "Garments",
    domain: "textiles",
    inlandShare: 0.41,
    portShare: 0.32,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0.00025,
    fixtureLotsPerMonth: 0.1875,
    // A wardrobe (tunic, hose, hood, shirts) in about 6.5 tailor-days (docs/plan/wage-multiple-1300.md §2).
    laborPointsPerLotAtDefaultRate: TAILORING_POINTS_PER_WARDROBE_LOT,
    residualWeight: 1,
    sources: ["four-year wardrobe replacement ceiling shared with Linen Garments; never additive"]
  },
  {
    goodName: "Cloth",
    domain: "textiles",
    inlandShare: 0.1,
    portShare: 0.06,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.1875,
    laborPointsPerLotAtDefaultRate: 0.259,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: ["Garments+Sails recipe input"]
  },
  {
    goodName: "Wool Garments",
    domain: "textiles",
    inlandShare: 0.15,
    portShare: 0.12,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0.00025,
    fixtureLotsPerMonth: 0.1875,
    // A wardrobe (tunic, hose, hood, shirts) in about 6.5 tailor-days (docs/plan/wage-multiple-1300.md §2).
    laborPointsPerLotAtDefaultRate: TAILORING_POINTS_PER_WARDROBE_LOT,
    residualWeight: 1,
    sources: ["model: ordinary wool shares the four-year wardrobe replacement ceiling with Garments and Linen Garments"]
  },
  {
    goodName: "Wool Blankets",
    domain: "textiles",
    inlandShare: 0.02,
    portShare: 0.02,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 2 / 5 / 8 / 100,
    fixtureLotsPerMonth: 0.375,
    laborPointsPerLotAtDefaultRate: 0.0151875,
    residualWeight: 0,
    sources: [
      "model: 100 blankets of 2.5 kg; two per five-person household, eight-year replacement; separate bedding orders"
    ]
  },
  {
    goodName: "Wool Cloth",
    domain: "textiles",
    inlandShare: 0.04,
    portShare: 0.04,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.1875,
    laborPointsPerLotAtDefaultRate: 0.259,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: ["model: same weaving labor as Cloth; Wool Garments recipe input"]
  },
  {
    goodName: "Undyed Wool Cloth",
    domain: "textiles",
    inlandShare: 0.04,
    portShare: 0.04,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.1875,
    laborPointsPerLotAtDefaultRate: 0.259,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: [
      "model: the weaving and fulling of Wool Cloth without the dyeing; Undyed Wool Garments and Wool Blankets input"
    ]
  },
  {
    goodName: "Undyed Wool Garments",
    domain: "textiles",
    inlandShare: 0.15,
    portShare: 0.12,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0.00025,
    fixtureLotsPerMonth: 0.1875,
    laborPointsPerLotAtDefaultRate: TAILORING_POINTS_PER_WARDROBE_LOT,
    residualWeight: 1,
    sources: ["model: shares the four-year wardrobe replacement ceiling with Wool Garments and Linen Garments"]
  },
  {
    goodName: "Linen",
    domain: "textiles",
    inlandShare: 0.04,
    portShare: 0.04,
    provenances: ["recipeDerived"],
    // Where linen is most of what the towns wear, their weavers make its cloth as well as the shrouds.
    fixtureLotsPerMonth: 2.25 * (needs.linenClothing.amount > needs.woolClothing.amount ? 2.2 : 1),
    laborPointsPerLotAtDefaultRate: 0.01295,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: ["model: Cloth weaving labor / 20 for a 200 kg bale; shared ceiling of 0.1875 wardrobes x 12 bales"]
  },
  {
    goodName: "Linen Garments",
    domain: "textiles",
    inlandShare: 0.15,
    portShare: 0.12,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0.00025,
    fixtureLotsPerMonth: 0.1875,
    // A wardrobe (tunic, hose, hood, shirts) in about 6.5 tailor-days (docs/plan/wage-multiple-1300.md §2).
    laborPointsPerLotAtDefaultRate: TAILORING_POINTS_PER_WARDROBE_LOT,
    residualWeight: 1,
    sources: ["four-year wardrobe replacement ceiling shared with Garments; never additive"]
  },
  {
    goodName: "Fine Wool Cloth",
    domain: "textiles",
    inlandShare: 0.02,
    portShare: 0.01,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.1,
    laborPointsPerLotAtDefaultRate: 0.019425,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: [
      "model: Cloth labor / 20 bales, with 50% extra finishing work; 0.1 bale/month per 9000 people is a provisional production ceiling"
    ]
  },
  {
    goodName: "Scarlet Cloth",
    domain: "textiles",
    inlandShare: 0.01,
    portShare: 0.01,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.05,
    // The dyeing of a fine bale in kermes: half again the fine cloth's finishing work (model).
    laborPointsPerLotAtDefaultRate: 0.019425 / 2,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: ["model: kermes grain dyeing of Fine Wool Cloth; 0.05 bale/month per 9000 people provisional ceiling"]
  },
  {
    goodName: "Fine Wool Garments",
    domain: "textiles",
    inlandShare: 0.02,
    portShare: 0.02,
    provenances: ["categoryResidual"],
    fixtureLotsPerMonth: 0.1,
    laborPointsPerLotAtDefaultRate: (TAILORING_POINTS_PER_WARDROBE_LOT / 20) * 1.5,
    residualWeight: 1,
    residualCategory: "luxury",
    sources: [
      "model: Garments labor / 20 wardrobe groups, with 50% extra tailoring work; 0.1 lot/month per 9000 people ceiling"
    ]
  },
  {
    goodName: "Sails",
    domain: "textiles",
    inlandShare: 0.05,
    portShare: 0.25,
    provenances: ["strategicOrder"],
    // The former floor of 0.05 one-ton sets, in 200 kg sets (docs/plan/ship-value.md §6.3).
    fixtureLotsPerMonth: 0.25,
    // A sailmaker's month a 200 kg set; no medieval record of the sewing was found (ship-value.md §3.4).
    laborPointsPerLotAtDefaultRate: 0.001,
    residualWeight: 0,
    sources: ["inland floor 0.25 set (50 kg)/month; port uses shipbuilding orders at runtime"]
  },
  {
    goodName: "Boots",
    domain: "leather",
    inlandShare: 0.7,
    portShare: 0.7,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0.0125,
    fixtureLotsPerMonth: 9.375,
    // The earlier authored rate; laborPointsForLots reads the setting `bootsLaborDaysPerPair`.
    laborPointsPerLotAtDefaultRate: 0.001,
    residualWeight: 0,
    householdPurchase: true,
    sources: [
      "0.25 pair/person/year ÷ itemsPerUnit 20, the towns only (footwearDemand townsOnly)",
      "footwearDemand everyone: footwearPairsPerPerson for the towns and their share of the countryside (docs/plan/leather-uses.md §4.1)"
    ]
  },
  {
    goodName: "Leather Goods",
    domain: "leather",
    inlandShare: 0.7,
    portShare: 0.7,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0,
    // The fixture's town people at the defaults (a pair a person, half the shoes' hides).
    fixtureLotsPerMonth: 37.5,
    laborPointsPerLotAtDefaultRate: 0.00025,
    residualWeight: 0,
    householdPurchase: true,
    sources: [
      "a lot is a hide; leatherGoodsShare of the shoes' hides a person (docs/plan/leather-uses.md §4.2)",
      "provisional: a week's work a hide for belts, purses, gloves and bottles (docs/plan/footwear-capacity.md §5.2)"
    ]
  },
  {
    goodName: "Leather",
    domain: "leather",
    inlandShare: 0.3,
    portShare: 0.3,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 9.375,
    laborPointsPerLotAtDefaultRate: 0.00005,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: [
      "Boots + Harnesses input",
      "provisional: 0.05 person-month a hide, about 240 hides a tanner a year; counted on the hides slaughter gives (urban-craft-staffing.md §10.4). It was 8.64 person-months"
    ]
  },
  {
    goodName: "Tools",
    domain: "metallurgy",
    inlandShare: 0.35,
    portShare: 0.35,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0.02,
    fixtureLotsPerMonth: 15,
    // Not used: the setting `smithIronLaborDaysPerKg` × the lot's kg sets this good's labour
    // (getLaborPointsPerLotAtDefaultRate). The value is the earlier authored one, kept for the row's shape.
    laborPointsPerLotAtDefaultRate: 0.00252,
    residualWeight: 0,
    sources: [
      "0.02 set/person/year replacement, authored before a set weighed 500 kg",
      "overridden by townToolsKgPerPerson ÷ TOOLS_KG_PER_SET (docs/plan/tools-iron-1300.md)"
    ]
  },
  {
    goodName: "Horseshoes",
    domain: "metallurgy",
    inlandShare: 0.3,
    portShare: 0.3,
    provenances: ["householdPerCapita"],
    // 0.8 kg a breeding or old horse a year, about 0.106 horses a person (docs/plan/iron-uses-1300.md §7.1). In a
    // market the floor counts the market's horses instead (horseshoeDemand.ts); this rate is the fallback.
    annualLotsPerPerson: (needs.horseshoes.amount / 100) * FALLBACK_GROWN_HORSES_PER_PERSON,
    fixtureLotsPerMonth: 0.07,
    // Not used: the setting `smithIronLaborDaysPerKg` × the lot's kg sets this good's labour
    // (getLaborPointsPerLotAtDefaultRate). The value is the earlier authored one, kept for the row's shape.
    laborPointsPerLotAtDefaultRate: 0.0126,
    residualWeight: 0,
    sources: ["model value: 0.8 kg a horse a year, docs/plan/iron-uses-1300.md §7.1 (not yet checked against a source)"]
  },
  {
    goodName: "Nails",
    domain: "metallurgy",
    inlandShare: 0.3,
    portShare: 0.3,
    // The State's yards order the hulls' iron too (docs/plan/ship-value.md §6.5).
    provenances: ["householdPerCapita", "strategicOrder"],
    // 0.05 kg a person a year (docs/plan/iron-uses-1300.md §7.1).
    annualLotsPerPerson: needs.nails.amount / 100,
    fixtureLotsPerMonth: 0.04,
    // Not used: the setting `smithIronLaborDaysPerKg` × the lot's kg sets this good's labour
    // (getLaborPointsPerLotAtDefaultRate). The value is the earlier authored one, kept for the row's shape.
    laborPointsPerLotAtDefaultRate: 0.0126,
    residualWeight: 0,
    sources: [
      "model value: 0.05 kg a person a year, docs/plan/iron-uses-1300.md §7.1 (not yet checked against a source)"
    ]
  },
  {
    goodName: "Cauldrons",
    domain: "metallurgy",
    inlandShare: 0.3,
    portShare: 0.3,
    provenances: ["householdPerCapita"],
    // The iron cookware a person a year by region, bronze or iron (docs/analytics/farm-ironware-20270101.md §4).
    annualLotsPerPerson: needs.cauldrons.amount / 100,
    fixtureLotsPerMonth: 0.03,
    // Not used: the setting `smithIronLaborDaysPerKg` × the lot's kg sets this good's labour
    // (getLaborPointsPerLotAtDefaultRate). The value is the earlier authored one, kept for the row's shape.
    laborPointsPerLotAtDefaultRate: 0.0126,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: [
      "provisional: the iron of the household inventories over 25 years, docs/analytics/farm-ironware-20270101.md §4; Japan 0.03 kg, docs/plan/iron-uses-1300.md §7.1"
    ]
  },
  {
    goodName: "Pewter",
    domain: "metallurgy",
    inlandShare: 0.2,
    portShare: 0.2,
    provenances: ["householdPerCapita"],
    // 0.02 kg a town person a year (setting townPewterKgPerPerson, docs/plan/dyes-lead-pewter-1300.md §3.2).
    annualLotsPerPerson: needs.townPewter.amount / 100,
    fixtureLotsPerMonth: 0.02,
    // Not used: the setting `smithIronLaborDaysPerKg` × the lot's kg sets this good's labour
    // (getLaborPointsPerLotAtDefaultRate). The value is the earlier authored one, kept for the row's shape.
    laborPointsPerLotAtDefaultRate: 0.0126,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    // The town households buy the target each month, and it prices the pewter (as Boots).
    householdPurchase: true,
    sources: ["model value: 0.02 kg a town person a year; casting labour as for the Cauldrons lot"]
  },
  {
    goodName: "Arms",
    domain: "metallurgy",
    inlandShare: 0.25,
    portShare: 0.25,
    // The households replace the militia arms they keep (docs/plan/arms-stockpile.md §4.2); the State armoury
    // orders its own (metallurgWork.ts). The per-person rate follows the settings (armsStockpile.ts); this one
    // is the defaults' (0.056 kg over 25 years, 500 kg a set).
    provenances: ["householdPerCapita", "militaryLedger"],
    annualLotsPerPerson: needs.militiaArms.amount / 500 / needs.militiaArms.lifetimeYears,
    fixtureLotsPerMonth: 0.4,
    laborPointsPerLotAtDefaultRate: 0.0675,
    residualWeight: 0,
    sources: ["militia arms: Devon musters c. 1584 (docs/plan/iron-supply.md §18.6); military ledger at runtime"]
  },
  {
    goodName: "Harnesses",
    // The saddlers' (occupationalCalibration.ts saddlery, docs/plan/arms-stockpile.md §9.11, decision H4).
    domain: "leather",
    inlandShare: 0.15,
    portShare: 0.15,
    // The grown horses' harness, bought by the state as their shoes (docs/plan/arms-stockpile.md §4.3); the
    // cavalry's comes by the State's orders. In a market the floor counts its horses; this rate is the fallback
    // (0.10625 horses a person, a set over 10 years).
    provenances: ["householdPerCapita", "militaryLedger"],
    annualLotsPerPerson: FALLBACK_GROWN_HORSES_PER_PERSON / 10 / HARNESS_SETS_PER_LOT,
    fixtureLotsPerMonth: 0.3,
    laborPointsPerLotAtDefaultRate: 0.054,
    residualWeight: 0,
    sources: ["a set a grown horse over 10 years (model value, docs/plan/arms-stockpile.md §3)"]
  },
  {
    goodName: "Bullets",
    domain: "metallurgy",
    inlandShare: 0.15,
    portShare: 0.15,
    provenances: ["militaryLedger", "categoryResidual"],
    fixtureLotsPerMonth: 0.3,
    laborPointsPerLotAtDefaultRate: 0.054,
    residualWeight: 0.4,
    residualCategory: "hunting",
    sources: ["military ledger + hunting residual 0.4"]
  },
  {
    goodName: "Bronze",
    domain: "metallurgy",
    inlandShare: 0.1,
    portShare: 0.1,
    provenances: ["householdPerCapita"],
    // In a market, bronzeCastingsKgPerPerson over the town and country people (getAnnualLotsPerTownPerson).
    annualLotsPerPerson: needs.bronzeCastings.amount / 1000,
    fixtureLotsPerMonth: (REFERENCE_FIXTURE_LABOR_PEOPLE * needs.bronzeCastings.amount) / 1000 / 12,
    laborPointsPerLotAtDefaultRate: 0.0054,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: [
      "the parish bells and the church and household castings, new metal only: 0.003 kg a person, town or country, a year, in 1 t lots; the households buy it (ironwareHouseholds.ts). It was 2 t a month for 9,000 town people (2.7 kg a town person), from the Tools and Arms bronze recipes the smiths no longer take (docs/plan/mineral-earth-composition.md §10)"
    ]
  },
  {
    goodName: "Roman Concrete",
    domain: "masonry",
    inlandShare: 0.55,
    portShare: 0.55,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.2,
    laborPointsPerLotAtDefaultRate: 0.0495,
    residualWeight: 0,
    sources: ["construction-op stone substitute; not house masons"]
  },
  {
    goodName: "Lime",
    domain: "masonry",
    inlandShare: 0.45,
    portShare: 0.45,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.2,
    // Burning and drawing a 50 kg sack: a kiln of 20-30 t takes a crew of 4-6 about a week with fuel
    // handling, about 2 person-days a tonne (docs/plan/wage-multiple-1300.md §2).
    laborPointsPerLotAtDefaultRate: (0.05 * 2) / CRAFT_WORK_DAYS_PER_MONTH / 1000,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: ["Roman Concrete input"]
  },
  {
    goodName: "Ceramics",
    domain: "glassware",
    inlandShare: 0.7,
    portShare: 0.7,
    provenances: ["householdPerCapita"],
    // Household earthenware ~2 kg/person/year (~10 kg/household/year), in goodMeasureCatalog.ts's WAIN_KG, not imported:
    // that module imports this one.
    annualLotsPerPerson: needs.ceramics.amount / (STAPLE_NEED_KG_PER_PERSON_YEAR / GROSS_FOOD_NEED),
    fixtureLotsPerMonth: 3.75,
    laborPointsPerLotAtDefaultRate: 0.000672,
    residualWeight: 0,
    // Made to the townspeople's need and bought by no one, the ware of the first year stood unsold at a quarter of its
    // value (docs/analytics/ceramics-buyers-20261229.md).
    householdPurchase: true,
    sources: ["~2 kg pottery/person/year in 465 kg wains (0.0043 wain/person/year)"]
  },
  {
    goodName: "Glass",
    domain: "glassware",
    inlandShare: 0.25,
    portShare: 0.25,
    provenances: ["categoryResidual"],
    fixtureLotsPerMonth: 1,
    laborPointsPerLotAtDefaultRate: 0.027,
    residualWeight: 1,
    residualCategory: "luxury",
    sources: ["luxury residual + liquor 0.25 derived"]
  },
  {
    goodName: "Lab Glassware",
    domain: "glassware",
    inlandShare: 0.05,
    portShare: 0.05,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.05,
    laborPointsPerLotAtDefaultRate: 0.108,
    residualWeight: 0,
    sources: ["authored floor 0.108 pt/lot; ratio misses when workshop consumption is 0"]
  },
  {
    goodName: "Books",
    domain: "printing",
    inlandShare: 0.6,
    portShare: 0.6,
    provenances: ["categoryResidual"],
    fixtureLotsPerMonth: 0.4,
    laborPointsPerLotAtDefaultRate: 0.0338,
    residualWeight: 1,
    residualCategory: "luxury",
    sources: ["luxury residual; capital ×2 applied by the caller"]
  },
  {
    goodName: "Paper",
    domain: "printing",
    inlandShare: 0.25,
    portShare: 0.25,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.4,
    laborPointsPerLotAtDefaultRate: 0.0141,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: ["Books input"]
  },
  {
    goodName: "Ink",
    domain: "printing",
    inlandShare: 0.15,
    portShare: 0.15,
    provenances: ["recipeDerived"],
    fixtureLotsPerMonth: 0.2 / 120,
    // Boiling iron-gall ink: about 2 person-days for 10 L, so 24 days a 120 L barrel
    // (docs/plan/wage-multiple-1300.md §2). The former 0.0169 × 120 counted a litre as a lot.
    laborPointsPerLotAtDefaultRate: 24 / CRAFT_WORK_DAYS_PER_MONTH / 1000,
    residualWeight: 0,
    typicalRecipeIndex: 0,
    sources: ["Books × 0.5 L, in 120 L barrels"]
  },
  {
    goodName: "Liquor",
    domain: "instruments",
    inlandShare: 1,
    portShare: 1,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: 0.000333,
    fixtureLotsPerMonth: 0.25,
    laborPointsPerLotAtDefaultRate: 0.036,
    residualWeight: 0,
    sources: ["provisional instruments map; annualLotsPerPerson authored, no vessel-liter contract"]
  },
  {
    goodName: "Preserved food",
    domain: "victualling",
    inlandShare: 0.6,
    portShare: 0.7,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: needs.preservedFood.amount / 900,
    fixtureLotsPerMonth: 8.333,
    laborPointsPerLotAtDefaultRate: 0.0005,
    residualWeight: 1,
    householdPurchase: true,
    sources: [
      "provisional: 10 kg of salted meat and fish a person a year in 0.9 t wains (urban-craft-staffing.md §10.2)",
      "0.5 person-month a wain: dressing, salting, packing at ~60 kg a day (guild-halls-and-urban-trades.md D1)"
    ]
  },
  {
    goodName: "Tallow Candles",
    domain: "victualling",
    inlandShare: 0.2,
    portShare: 0.15,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: needs.tallowCandles.amount / 100,
    fixtureLotsPerMonth: 7.5,
    laborPointsPerLotAtDefaultRate: 0.00015,
    residualWeight: 1,
    householdPurchase: true,
    sources: [
      "provisional: 1 kg of tallow candles a person a year in 100 kg blocks, the towns only (candleDemand townsOnly); the wax Candles are the church's and the great households' (docs/plan/candle-split.md)",
      "candleDemand everyone: candleKgPerPerson for the towns and their share of the countryside; England 1711 ~2.6 kg of tallow candles a person (docs/plan/candle-demand.md §2)",
      "0.15 person-month a block: dipping at ~25 kg a day (guild-halls-and-urban-trades.md D1)"
    ]
  },
  {
    goodName: "Candles",
    domain: "victualling",
    inlandShare: 0.2,
    portShare: 0.15,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: needs.waxCandles.amount / 100,
    fixtureLotsPerMonth: 0.75,
    laborPointsPerLotAtDefaultRate: 0.00015,
    residualWeight: 1,
    householdPurchase: true,
    sources: [
      "0.05 kg of wax a person a year in 100 kg blocks, the parish lights (waxCandleKgPerPerson; docs/plan/church-wax.md §2: a London parish ~170 lb a year)",
      "0.15 person-month a block, as the tallow dips"
    ]
  },
  {
    goodName: "Soap",
    domain: "victualling",
    inlandShare: 0.05,
    portShare: 0.05,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: needs.townSoap.amount / 2 / 120,
    floorFromTownSoap: true,
    fixtureLotsPerMonth: 6.25,
    laborPointsPerLotAtDefaultRate: 0.0002,
    residualWeight: 1,
    sources: [
      "town soap need: 2 kg a town person a year (townSoapSettings.ts; 1793 English excise, docs/plan/town-soap.md §2.1), half of it soft, in 120 kg barrels",
      "0.2 person-month a barrel: boiled down from lye and fat, then cast"
    ]
  },
  {
    goodName: "Castile Soap",
    domain: "victualling",
    inlandShare: 0.05,
    portShare: 0.05,
    provenances: ["householdPerCapita"],
    annualLotsPerPerson: needs.townSoap.amount / 2 / 120,
    floorFromTownSoap: true,
    fixtureLotsPerMonth: 6.25,
    laborPointsPerLotAtDefaultRate: 0.0002,
    residualWeight: 1,
    sources: ["town soap need: the better-off half of 2 kg a town person a year (docs/plan/town-soap.md §3.2)"]
  },
  {
    goodName: "Potash",
    domain: "victualling",
    inlandShare: 0.02,
    portShare: 0.02,
    provenances: ["recipeDerived"],
    annualLotsPerPerson: 0.15 / 120,
    floorFromSoapPotash: true,
    fixtureLotsPerMonth: 0.9375,
    laborPointsPerLotAtDefaultRate: 0.0001,
    residualWeight: 1,
    sources: [
      "soft soap ingredient: 0.15 barrel a barrel of soft soap (goods-generator.ts, docs/plan/soap-value-1300.md §3) over the town soap floor (docs/plan/town-soap.md §3.5)",
      "0.1 person-month a barrel: leached from 24 sacks of hearth ash and boiled down"
    ]
  },
  {
    goodName: "Charcoal",
    domain: null,
    inlandShare: 0,
    portShare: 0,
    provenances: ["recipeDerived", "militaryLedger"],
    annualLotsPerPerson: 0.0232,
    fixtureLotsPerMonth: 17.4,
    laborPointsPerLotAtDefaultRate: 0.00002,
    residualWeight: 1,
    sources: [
      "the towns' own forging: Tools 0.02 + Arms 0.0005 lots a person a year (Bronze ~0.00002 with its countryside since mineral-earth-composition.md §10), one 50 kg sack each; forge orders add at runtime. In a market, each forged good's floor there times its recipe's Charcoal (docs/plan/arms-stockpile.md §9.5 option S2)",
      "0.6 person-day a sack: an earth kiln of ~1 t takes two colliers about a week (urban-craft-staffing.md §10.3). It was 21.5 person-months, and at that a winning step made a town's colliers 1,000 strong"
    ]
  },
  {
    goodName: "Tar",
    domain: null,
    inlandShare: 0,
    portShare: 0,
    provenances: ["recipeDerived", "strategicOrder"],
    // The tar of the towns' rope floor (Ropes 0.05 coil a month at the fixture, 0.6 barrel a coil;
    // docs/plan/rope-demand-floor.md). Households are not a buyer: tar went to ships, whose orders
    // add at runtime, and the farms that tarred boats, roofs and sheep made their own
    // (docs/plan/town-demand-coverage.md §7).
    fixtureLotsPerMonth: 0.05 * 0.6,
    laborPointsPerLotAtDefaultRate: 0.0001,
    residualWeight: 0,
    sources: [
      "recipe-derived: the tar of the rope floor at 0.6 barrel a coil (1902 Britannica, Rope: a quarter of the yarn's weight); shipbuilding orders add at runtime",
      "0.1 person-month a barrel: tending the kiln and casking, the wood being the forester's"
    ]
  },
  {
    goodName: "Brick",
    // The brickyards stood outside the guilds, and their hands follow the brick asked for, not the occupational table.
    domain: null,
    inlandShare: 0,
    portShare: 0,
    provenances: ["recipeDerived"],
    // Without a market: the brick of a stable Generic town. In a market the floor is what its towns' masons lay
    // (townBrickFloor.ts, docs/plan/bulk-building-materials-1300.md §9, Decision 8A).
    annualLotsPerPerson: getFallbackBrickWainsPerPerson(needs),
    fixtureLotsPerMonth: (REFERENCE_FIXTURE_LABOR_PEOPLE * getFallbackBrickWainsPerPerson(needs)) / 12,
    // A 465 kg wain dug, moulded, dried and fired in about a person-day (Ely 1335 made 1,000 bricks for 12 d;
    // docs/plan/bulk-building-materials-1300.md §4.3).
    laborPointsPerLotAtDefaultRate: 1 / CRAFT_WORK_DAYS_PER_MONTH / 1000,
    // The builders buy it for the masonry; the towns do not also buy it for their construction category.
    residualWeight: 0,
    sources: ["the towns' masonry (setting townMasonryKgPerPerson) by the brick share of their housing recipes"]
  }
];

/** The rows of the live map's economy region. */
export const getGoodDemandCalibrations = byEconomyRegion((region): readonly GoodDemandCalibrationRow[] => {
  const rows = buildGoodDemandCalibrations(getPerPersonNeeds(region));
  const { laterGoods } = ECONOMY_REGION_DATA[region];
  return [
    // A region's own good takes the row of the good whose part it plays.
    ...rows.map(row => ({ ...row, goodName: goodInRole(row.goodName, region) })),
    // The shared good, where it came later beside that one, keeps a row too; its amount follows the period
    // (getAnnualLotsPerTownPerson).
    ...rows
      .filter(row => laterGoods?.[row.goodName])
      .map(row => ({ ...row, annualLotsPerPerson: 0, sources: ["laterGoods in economyRegionData.ts"] }))
  ];
});
const getCalibrationByGood = byEconomyRegion(
  region => new Map(getGoodDemandCalibrations(region).map(row => [row.goodName, row]))
);

export function getGoodDemandCalibration(goodName: string): GoodDemandCalibrationRow | undefined {
  return getCalibrationByGood().get(goodName);
}

export function goodsForDomain(domain: CraftKnowledgeDomain): readonly GoodDemandCalibrationRow[] {
  return getGoodDemandCalibrations().filter(row => row.domain === domain);
}

export function domainShare(goodName: string, port: boolean): number {
  const row = getGoodDemandCalibration(goodName);
  if (!row) return 0;
  return port ? row.portShare : row.inlandShare;
}

/**
 * Labour for recipe Goods that have no demand row, at the default population rate. Their demand
 * comes from recipes and forge orders, which a household lot target must not cap, so they keep
 * uncapped batching; without an entry here such a Good costs a whole labour point (1,000
 * person-months) a lot, and its wages alone exceed its price.
 *
 * Entries are person-months a lot ÷ 1,000 for the pre-industrial recipe Goods of a
 * 1300 map (docs/plan/urban-craft-staffing.md §6.3, guild-halls-and-urban-trades.md D1), from the
 * lot sizes in goodMeasureCatalog.ts. Raw material work (felling, herding, fishing, the vineyard)
 * stays in the ingredient.
 */
export const UNCALIBRATED_LABOR_POINTS_PER_LOT: Readonly<Record<string, number>> = {
  // Baking. 20 loaves of the ~250 a baker draws from the oven in a day.
  Bread: 0.000003,
  // Butchering a wain of the Meat slaughter.ts sells fresh to the towns: 2.5 person-months a tonne,
  // the butchers of Montpellier, Toulouse and the English towns (3.3-9.5 a thousand people) over
  // their 25-50 kg of meat a head a year (urban-craft-staffing.md §10.4). Meat has no recipe.
  // goodMeasureCatalog.ts's WAIN_KG, not imported: that module imports this one.
  Meat: (2.5 * (STAPLE_NEED_KG_PER_PERSON_YEAR / GROSS_FOOD_NEED)) / 1000 / 1000,
  // Victualling. 25 kg of split cod hung to dry on racks.
  Stockfish: 0.00001,
  // 0.6 t of cheese turned in the smokehouse.
  "Smoked Cheese": 0.0001,
  // 250 kg: cutting and turning fruit on the drying floor at ~20 kg a day; grapes dry whole.
  "Dried Fruits": 0.0004,
  Raisins: 0.00015,
  // 120 L of wine or honey water kept acetifying.
  Vinegar: 0.00005,
  // 120 L boiled down from lye and fat, then cast.
  Soap: 0.0002,
  "Castile Soap": 0.0002,
  // A 1,000 kg cheese from 10,000 L of milk: a dairy hand works ~170 L, ~17 kg of cheese, a day.
  Cheese: 0.002,
  // 30 kg of eggs gathered from the town's hens.
  Egg: 0.00001,
  // Brewing. 1,000 L from malting to casking, about five person-days; cider and perry need no malt.
  Beer: 0.0002,
  Cider: 0.00015,
  Perry: 0.00015,
  // Honey boiled in water, skimmed and casked: no malting, as cider.
  Mead: 0.00015,
  // Pressing and cellaring; the vine is the vineyard's.
  Wine: 0.00005,
  "Pomace Wine": 0.00003,
  // 120 L of oil pressed from olives or rendered from blubber.
  Oil: 0.0001,
  // Forest works: burning and sacking ash; the wood is the forester's.
  Ash: 0.00002,
  // 120 L leached from ash and boiled down.
  Potash: 0.0001,
  // A 1.2 t barrel of nitre scraped from the beds and refined.
  Saltpeter: 0.003,
  // Building materials: lime slaked and sacked.
  "Slaked Lime": 0.00002,
  // A 7.5 m³ beam hewn or pit-sawn by a pair of sawyers.
  Timber: 0.0005,
  // Woodwork: a wheel in about three days; a lute or harp set in a month.
  "Spinning Wheel": 0.0001,
  Instruments: 0.001,
  // A tusk cut from the carcass.
  Ivory: 0.00005,
  // Luxury pieces, by the work of one master and a journeyman.
  Jewelry: 0.0005,
  Artworks: 0.001,
  Sculptures: 0.003,
  Tapestries: 0.01,
  Relics: 0.002,
  Perfume: 0.0002,
  // One piece, at the Spinning Wheel scale (0.0001 is about three days).
  ...MEDIEVAL_ARMOUR_LABOR
};

/** Person-days in a labour point at the default rate: 1,000 person-months of craft work. */
const PERSON_DAYS_PER_LABOR_POINT = 1000 * CRAFT_WORK_DAYS_PER_MONTH;
/** The smiths' iron goods whose work the setting `smithIronLaborDaysPerKg` sets by weight (labor-per-good.md §8). */
const SMITH_IRON_GOODS: ReadonlySet<string> = new Set(["Tools", "Horseshoes", "Nails", "Cauldrons", "Pewter"]);
/**
 * Wardrobe lots the setting `tailorLaborDaysPerWardrobe` sets; a linen wardrobe at LINEN_WARDROBE_TAILORING_SHARE
 * of a wool one.
 */
const TAILORED_WARDROBE_GOODS: ReadonlySet<string> = new Set([
  "Garments",
  "Wool Garments",
  "Undyed Wool Garments",
  "Linen Garments",
  "Ramie Garments"
]);
const WARDROBES_PER_LOT = 1000;
/**
 * A linen wardrobe's tailoring and mending against a wool one: its 2.16 kg against the 4 kg wool wardrobe the
 * tailoring rate was set by. Fixed when the wool wardrobe became lighter cloth (docs/plan/labor-per-good.md
 * §10.15): the tunic, hood and hose take the same stitching.
 */
export const LINEN_WARDROBE_TAILORING_SHARE = 2.16 / 4;
/** Cloth whose fibre is prepared and spun before the weaving its row counts (setting `spinningLaborDaysPerKg`). */
export const SPUN_CLOTH_GOODS: ReadonlySet<string> = new Set([
  "Cloth",
  "Wool Cloth",
  "Undyed Wool Cloth",
  "Linen",
  "Ramie Cloth",
  "Fine Wool Cloth",
  "Scarlet Cloth"
]);

/**
 * Labour points a lot of the good takes at the default rate. The Simulation settings set the smiths' iron goods,
 * the wardrobes' tailoring, the shoes and the spinning (docs/plan/labor-per-good.md §8); for those goods the rows'
 * `laborPointsPerLotAtDefaultRate` is only the earlier authored value. Undefined for a good without labour.
 */
export function getLaborPointsPerLotAtDefaultRate(goodName: string): number | undefined {
  const settings = getMarketSettings();
  const kg = GOOD_MEASURES[goodName]?.kg ?? 0;
  if (goodName === "Boots") return (settings.bootsLaborDaysPerPair * BOOTS_PAIRS_PER_LOT) / PERSON_DAYS_PER_LABOR_POINT;
  if (SMITH_IRON_GOODS.has(goodName) && kg > 0)
    return (settings.smithIronLaborDaysPerKg * kg) / PERSON_DAYS_PER_LABOR_POINT;
  if (TAILORED_WARDROBE_GOODS.has(goodName) && kg > 0) {
    const share = goodName === "Linen Garments" || goodName === "Ramie Garments" ? LINEN_WARDROBE_TAILORING_SHARE : 1;
    return (settings.tailorLaborDaysPerWardrobe * WARDROBES_PER_LOT * share) / PERSON_DAYS_PER_LABOR_POINT;
  }
  const regionDays = ECONOMY_REGION_DATA[getEconomyRegionProfile()].laborDaysPerLot?.[goodName];
  if (regionDays !== undefined) return regionDays / PERSON_DAYS_PER_LABOR_POINT;
  const authored =
    getGoodDemandCalibration(goodName)?.laborPointsPerLotAtDefaultRate ??
    UNCALIBRATED_LABOR_POINTS_PER_LOT[goodName] ??
    UNCALIBRATED_LABOR_POINTS_PER_LOT[sharedGoodOf(goodName)];
  if (authored != null && SPUN_CLOTH_GOODS.has(goodName) && kg > 0)
    return authored + (settings.spinningLaborDaysPerKg * kg) / PERSON_DAYS_PER_LABOR_POINT;
  return authored;
}

export function laborPointsForLots(goodName: string, lots: number, populationRate: number): number {
  const perLot = getLaborPointsPerLotAtDefaultRate(goodName);
  if (perLot == null) return lots;
  const rate = Math.max(1, populationRate);
  return Math.max(0, lots) * perLot * (DEFAULT_PEOPLE_PER_POPULATION_POINT / rate);
}

/**
 * PR 1 household / floor lots. Military, shipbuilding, and hinterland fillings are added by
 * later PRs; they must not return 0 for a mapped good just because those ledgers are empty.
 */
/**
 * A per-head floor's lots a year for each town person: footwear and leather goods for everyone
 * count the town's share of its market's countryside too (docs/plan/leather-uses.md §4.1).
 */
/** Kilograms of tools in a set: the recipe's half tonne of Iron Ingot (docs/plan/goods-physical-units.md). */
export const TOOLS_KG_PER_SET = 500;
/** Tools sets a person a year in the Charcoal floor's authored 0.0232 sacks (one sack a set). */
const CHARCOAL_FLOOR_AUTHORED_TOOLS_SETS = 0.02;

/** Sets of Tools a town person wears out a year (setting `townToolsKgPerPerson`, docs/plan/tools-iron-1300.md). */
export function getTownToolsSetsPerPerson(): number {
  return getMarketSettings().townToolsKgPerPerson / TOOLS_KG_PER_SET;
}

/**
 * The lots a year of Horseshoes or Harnesses a town person of the market stands for: what the state's farm budget
 * buys for the market's horses (horseIronwareBudget.ts registers it, docs/plan/arms-stockpile.md §9.1 option Q).
 * Registered rather than imported: that module reads the goods and prices, whose modules read this one.
 */
type HorseGoodFloorProvider = (marketId: number, goodName: "Horseshoes" | "Harnesses") => number;
let horseGoodFloor: HorseGoodFloorProvider | undefined;

/** Sets of Tools a year the market's farms buy, per town person of the market (farmToolsDemand.ts registers it). */
type FarmToolsFloorProvider = (marketId: number) => number;
let farmToolsFloor: FarmToolsFloorProvider | undefined;

/** Wains of Brick a year the market's towns lay, per town person of the market (townBrickFloor.ts registers it). */
type TownBrickFloorProvider = (marketId: number) => number;
let townBrickFloor: TownBrickFloorProvider | undefined;

export function setTownBrickFloorProvider(provider: TownBrickFloorProvider | undefined): void {
  townBrickFloor = provider;
}

/** Tonnes of Stone a month the market's towns lay (townBrickFloor.ts registers it). */
type TownStoneNeedProvider = (marketId: number) => number;
let townStoneNeed: TownStoneNeedProvider | undefined;

export function setTownStoneNeedProvider(provider: TownStoneNeedProvider | undefined): void {
  townStoneNeed = provider;
}

/** Tonnes of Stone a month the market's towns lay: the quarries' order (quarryOperations.ts) and its price. */
export function getTownStoneMonthlyTonnes(marketId: number): number {
  return townStoneNeed?.(marketId) ?? 0;
}

/**
 * The share of the iron goods a market's people ask by their states' iron tools stage (ironToolsDemand.ts registers
 * it, docs/plan/iron-distribution.md §5 J-1 option D1). Registered, as the horse goods are; 1 until it is.
 */
type IronToolsShareProvider = (marketId: number) => number;
let ironToolsShare: IronToolsShareProvider | undefined;

export function setIronToolsShareProvider(provider: IronToolsShareProvider | undefined): void {
  ironToolsShare = provider;
}

/** The iron goods whose per-head floor takes the market's iron tools share; the horse goods carry their own. */
const IRON_TOOLS_SHARE_GOODS: ReadonlySet<string> = new Set(["Tools", "Nails", "Cauldrons", "Arms"]);

export function setFarmToolsFloorProvider(provider: FarmToolsFloorProvider | undefined): void {
  farmToolsFloor = provider;
}

export function setHorseGoodFloorProvider(provider: HorseGoodFloorProvider | undefined): void {
  horseGoodFloor = provider;
}

/** A calibrated good whose typical recipe burns Charcoal, and the sacks one lot of it takes. */
export interface ForgeCharcoalUse {
  goodName: string;
  sacksPerLot: number;
}

/**
 * The calibrated goods that burn Charcoal (forgeCharcoalFloor.ts registers them from the goods' recipes,
 * docs/plan/arms-stockpile.md §9.5 option S2). Registered rather than imported, as the horse goods are.
 */
type ForgeCharcoalProvider = () => readonly ForgeCharcoalUse[];
let forgeCharcoalUses: ForgeCharcoalProvider | undefined;

export function setForgeCharcoalProvider(provider: ForgeCharcoalProvider | undefined): void {
  forgeCharcoalUses = provider;
}

/**
 * Sacks of Charcoal a year a town person of the market stands for: each forged good's floor there times its
 * recipe's Charcoal. The smiths' fuel follows what they are set to make, the horseshoes the budget buys included.
 */
function getForgeCharcoalAnnualSacksPerTownPerson(
  market: Pick<Market, "i">,
  uses: readonly ForgeCharcoalUse[]
): number {
  let sacks = 0;
  for (const { goodName, sacksPerLot } of uses) {
    if (goodName === "Charcoal") continue;
    const monthly = getCalibratedMonthlyLots({ goodName, laborPeopleBurg: 1, port: false, market });
    sacks += monthly * 12 * sacksPerLot;
  }
  return sacks;
}

/**
 * Goods every household of the market wears out, the countryside's included: the cauldrons (ironwareHouseholds.ts)
 * and the building nails, set a person a year over the whole people (docs/plan/iron-uses-1300.md §7.1); the town
 * buys its nails and the farm families theirs (ironwareBuyers.ts, docs/plan/iron-supply.md §23).
 */
export const TOWN_AND_COUNTRY_HOUSEHOLD_GOODS: ReadonlySet<string> = new Set(["Cauldrons", "Nails"]);

export function getAnnualLotsPerTownPerson(
  row: Pick<GoodDemandCalibrationRow, "goodName" | "annualLotsPerPerson">,
  market?: Pick<Market, "i">
): number | undefined {
  if (row.annualLotsPerPerson == null) return undefined;
  // The smiths make the town's tools and, in a market, the farms' too (docs/plan/iron-distribution.md §5 J-1.6 step 1):
  // the farms buy from the same stock (ironwareBuyers.ts), and without them in the floor their tools were never made.
  // In a market, a people without iron tools asks a share of the iron goods by its state's stage (ironToolsDemand.ts,
  // docs/plan/iron-distribution.md §5 J-1 option D1); the farms' tools and the horses' iron carry their own share.
  const ironShare = market && ironToolsShare && IRON_TOOLS_SHARE_GOODS.has(row.goodName) ? ironToolsShare(market.i) : 1;
  // The four ordinary wardrobes share one ceiling: a town person's wool and linen wardrobes a year
  // (wardrobeNeeds.ts, docs/plan/labor-per-good.md §10.5), before the climate.
  if (TAILORED_WARDROBE_GOODS.has(row.goodName))
    return getWardrobesPerPersonYear().total / PEOPLE_PER_TEXTILE_MARKET_LOT;
  if (row.goodName === "Tools")
    return getTownToolsSetsPerPerson() * ironShare + (market && farmToolsFloor ? farmToolsFloor(market.i) : 0);
  // The brickmakers make what the market's builders lay (docs/plan/bulk-building-materials-1300.md §9, Decision 8A).
  if (row.goodName === "Brick" && market && townBrickFloor) return townBrickFloor(market.i);
  // A Pewter lot is 100 kg (docs/plan/dyes-lead-pewter-1300.md §3.2).
  if (row.goodName === "Pewter") return Math.max(0, getMarketSettings().townPewterKgPerPerson ?? 0) / 100;
  // Horseshoes and harness, in a market, are what the state's farm budget buys for the market's grown horses, the
  // shoes first (horseIronwareBudget.ts, docs/plan/arms-stockpile.md §9.1 option Q): the smiths make no more than is
  // bought. The rows' per-person rates are kept only where no market is given.
  if ((row.goodName === "Horseshoes" || row.goodName === "Harnesses") && market && horseGoodFloor)
    return horseGoodFloor(market.i, row.goodName);
  // Without a market (or before horseIronwareBudget.ts is loaded), the harness of the fallback horses (§4.3).
  if (row.goodName === "Harnesses") return FALLBACK_GROWN_HORSES_PER_PERSON * getHarnessAnnualLotsPerHorse();
  // The bells and castings of every parish, town or country (docs/plan/mineral-earth-composition.md §10): new metal
  // a person a year, a lot a tonne, which the market's households buy (ironwareHouseholds.ts).
  if (row.goodName === "Bronze")
    return (Math.max(0, getMarketSettings().bronzeCastingsKgPerPerson ?? 0) / 1000) * getMarketBuyerFactor(market);
  // Every household, town or country, keeps its militia arms (docs/plan/arms-stockpile.md §4.2).
  if (row.goodName === "Arms") return getMilitiaArmsAnnualSetsPerPerson() * getMarketBuyerFactor(market) * ironShare;
  // Every household, town or country, keeps a cauldron (docs/plan/iron-uses-1300.md §7.1): the towns' floor counts the
  // market's farm families too, as the footwear does, and ironwareHouseholds.ts has both pay their share.
  if (TOWN_AND_COUNTRY_HOUSEHOLD_GOODS.has(row.goodName))
    return row.annualLotsPerPerson * getMarketBuyerFactor(market) * ironShare;
  if (row.goodName === "Charcoal") {
    // In a market, the towns' forging fuel is what their forged goods' floors burn (arms-stockpile.md §9.5 S2).
    const uses = market && forgeCharcoalUses?.();
    if (market && uses?.length) return getForgeCharcoalAnnualSacksPerTownPerson(market, uses);
    // Without one, it follows their Tools floor, a sack a set.
    return Math.max(0, row.annualLotsPerPerson - CHARCOAL_FLOOR_AUTHORED_TOOLS_SETS + getTownToolsSetsPerPerson());
  }
  // Rural home-dipped tallow candles leave town workshops serving only town residents, still at the
  // effective era/setting per-person candle rate (not the countryside multiplier).
  if (row.goodName === "Tallow Candles" && isRuralTallowCandlesHomeDip())
    return getEffectiveCandleKgPerPerson() / CANDLE_KG_PER_LOT;
  if (!isCountrysideGood(row.goodName)) {
    const laterKg = getLaterGoodKgPerPerson(row.goodName);
    return laterKg === undefined ? row.annualLotsPerPerson : laterKg / GOOD_MEASURES[row.goodName].kg;
  }
  return (getCountrysideAnnualLotsPerPerson(row.goodName) ?? 0) * getMarketBuyerFactor(market);
}

export function getCalibratedMonthlyLots(args: {
  goodName: string;
  laborPeopleBurg: number;
  port: boolean;
  capital?: boolean;
  /** The town's market: footwear for everyone counts its countryside. */
  market?: Pick<Market, "i">;
}): number {
  void args.port;
  const row = getGoodDemandCalibration(args.goodName);
  if (!row) return 0;
  const people = Math.max(0, args.laborPeopleBurg);
  const annual = getAnnualLotsPerTownPerson(row, args.market);
  if (annual != null) {
    return (people * annual) / 12;
  }
  const scale = people / REFERENCE_FIXTURE_LABOR_PEOPLE;
  let lots = row.fixtureLotsPerMonth * scale;
  if (args.capital && row.goodName === "Books") lots *= 2;
  return lots;
}

/** Months of a market's per-head floor its stock may hold before its towns stop making more. */
export const CALIBRATED_RESERVE_MONTHS = 3;

/**
 * Share of a per-head floor a town still makes, given the market's stock of the good and the
 * floor summed over the market's towns. The floor alone is blind to what is unsold: a market kept
 * making 600 wains of Preserved food a month into a stock of 20,000 (urban-craft-staffing.md
 * §10.2). Full up to two months of stock, falling to none at three.
 */
export function calibratedReserveFactor(marketStock: number, marketMonthlyLots: number): number {
  if (!(marketMonthlyLots > 0)) return 1;
  const months = Math.max(0, marketStock) / marketMonthlyLots;
  return Math.max(0, Math.min(1, CALIBRATED_RESERVE_MONTHS - months));
}

/**
 * Consumer-category share used by `collectConsumerDemand`. When calibration is on, rows with
 * residualWeight 0 leave the denominator (Barrels, Ropes, Tools, …). Rows with a residualCategory
 * keep only that category (Arrows hunting 0.5, Books luxury 1).
 */
export function consumerCoverageForCategory(
  good: { name: string; demandCoverage?: Partial<Record<DemandCategory, number>> },
  category: DemandCategory,
  applyCalibration: boolean
): number {
  const catalogue = good.demandCoverage?.[category] ?? 0;
  if (!applyCalibration) return catalogue;
  const row = getGoodDemandCalibration(good.name);
  if (!row) return catalogue;
  if (row.residualWeight <= 0) return 0;
  if (row.residualCategory) return row.residualCategory === category ? row.residualWeight : 0;
  return catalogue;
}

/**
 * Recipes that drive industrial (ingredient) demand. Calibration uses one representative recipe
 * so Beer's four grain paths do not quadruple Barrels 0.08. Uncalibrated goods still collapse to
 * the cheapest enabled recipe when the flag is on.
 */
export function recipesForIndustrialDemand<T extends Record<string, number>>(
  good: { name: string; recipes?: readonly T[] },
  applyCalibration: boolean,
  recipeCost: (recipe: T) => number
): readonly T[] {
  const recipes = good.recipes;
  if (!recipes?.length) return [];
  if (!applyCalibration) return recipes;
  const row = getGoodDemandCalibration(good.name);
  if (row?.typicalRecipeIndex != null) {
    const picked = recipes[row.typicalRecipeIndex];
    if (picked) return [picked];
  }
  let best = recipes[0];
  let bestCost = Number.POSITIVE_INFINITY;
  for (const recipe of recipes) {
    const cost = recipeCost(recipe);
    if (cost < bestCost) {
      bestCost = cost;
      best = recipe;
    }
  }
  return [best];
}
