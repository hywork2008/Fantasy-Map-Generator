/**
 * What a person, an adult, a household or a horse needs a year: the one table the economy's per-person
 * demand reads its defaults from (docs/plan/labor-per-good.md §6.4, docs/plan/per-person-needs.md §2).
 * The modules that count the demand keep their own conversions (lots, wains, wood units); a value with a
 * `setting` is only that setting's default, and the Simulation settings value (or an economy preset)
 * replaces it at run time. These are the c.1300 European values: demand reads them through getPerPersonNeeds
 * (src/simulation/regionalNeeds.ts), where another economy region has its own. Authored data only.
 */

/** Whose need it is: the town's people, the countryside's, or everyone in the market. */
export type NeedWhose = "town" | "rural" | "market";
/** What the amount is counted against. */
export type NeedPer = "person" | "adult" | "household" | "horse";
/**
 * How the amount is known (per-person-needs.md §5): read in a source, chosen for the model from a
 * source's range or another value, or provisional until a source is found.
 */
export type NeedCertainty = "source" | "model" | "provisional";

export interface PerPersonNeed {
  readonly goods: readonly string[];
  /** A year, unless `unit` says otherwise; for a stock with `lifetimeYears`, what is held. */
  readonly amount: number;
  readonly unit: "kg" | "L" | "m3" | "pair" | "blanket" | "set" | "piece" | "visit" | "kcal/day" | "L/day";
  readonly per: NeedPer;
  readonly whose: NeedWhose;
  /** Years a held stock lasts: a year's need is `amount / lifetimeYears`. */
  readonly lifetimeYears?: number;
  readonly certainty: NeedCertainty;
  /** The Simulation setting (market setting, or `fmg-` world setting) that replaces `amount`. */
  readonly setting?: string;
  /** The setting that replaces `lifetimeYears`. */
  readonly lifetimeSetting?: string;
  readonly reference: string;
}

/** Adults in a population, for the needs counted per adult (ale, wine, cider). */
export const NEEDS_ADULT_SHARE = 0.65;
/** People in a household, for the needs counted per household (bedding). */
export const NEEDS_HOUSEHOLD_PEOPLE = 5;
/** A child's new clothes over an adult's: size and hand-me-downs (per-person-needs.md §7.2; provisional). */
export const WARDROBE_CHILD_FACTOR = 0.45;
/** A poor household's new clothes over an ordinary one's (per-person-needs.md §7.2, 0.3-0.5; provisional). */
export const WARDROBE_POOR_FACTOR = 0.4;

export const PER_PERSON_NEEDS = {
  // Food
  staple: {
    goods: ["Wheat", "Rye", "Barley", "Oats"],
    amount: 2000,
    unit: "kcal/day",
    per: "person",
    whose: "market",
    certainty: "model",
    reference: "grainRation.ts; per-person-needs.md §2.1"
  },
  urbanMeat: {
    goods: ["Meat"],
    amount: 25,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "provisional",
    reference: "livestock-meat-sales.md §2.1; per-person-needs.md §7.4"
  },
  preservedFood: {
    goods: ["Preserved food"],
    amount: 10,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "provisional",
    reference: "urban-craft-staffing.md; per-person-needs.md §2.1"
  },
  fixedCheese: {
    goods: ["Cheese"],
    amount: 25,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "provisional",
    reference: "the fixed dairy modes only (`dairyDemand` other than tradition); dairyHistoricalReferences.ts"
  },
  fixedFreshMilk: {
    goods: ["Milk"],
    amount: 20,
    unit: "L",
    per: "person",
    whose: "market",
    certainty: "provisional",
    reference: "the fixed dairy modes only; dairyHistoricalReferences.ts"
  },
  freshApples: {
    goods: ["Apples"],
    amount: 6,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "model",
    reference: "vintage-and-orchard-yield.md"
  },
  freshPears: {
    goods: ["Pears"],
    amount: 3,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "model",
    reference: "vintage-and-orchard-yield.md"
  },
  freshGrapes: {
    goods: ["Grapes"],
    amount: 2,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "model",
    reference: "grape-season-and-wine-country.md"
  },
  raisins: {
    goods: ["Raisins"],
    amount: 0.5,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "model",
    reference: "raisin-trade.md"
  },
  householdSalt: {
    goods: ["Salt"],
    amount: 3.6,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "model",
    reference: "10 g a day planning baseline (Salt S0)"
  },
  // Drink
  townAle: {
    goods: ["Beer"],
    amount: 300,
    unit: "L",
    per: "adult",
    whose: "town",
    certainty: "source",
    reference:
      "Unger 2004, Bennett 1996; urban-craft-staffing.md §10.11. The poorer households' share drinks less (townAleSettings.ts)"
  },
  ruralAle: {
    goods: ["Beer"],
    amount: 48,
    unit: "L",
    per: "adult",
    whose: "rural",
    certainty: "model",
    reference: "England's 1300 malt, Cornell 2022 after Slavin; urban-craft-staffing.md §10.11"
  },
  regionalWine: {
    goods: ["Wine"],
    amount: 8,
    unit: "L",
    per: "adult",
    whose: "market",
    certainty: "model",
    reference: "wine country: every townsman, and the vineyard cells' people from their own vines; wine-buyers.md §3.1"
  },
  importedWine: {
    goods: ["Wine"],
    amount: 30,
    unit: "L",
    per: "adult",
    whose: "town",
    certainty: "provisional",
    setting: "wineBuyerLiters",
    reference:
      "The wine-buying households (wineBuyerShare) of towns outside the wine country: England's 2.4-4.2 L a head of c.1300 drunk by them alone; wine-buyers.md §3.1"
  },
  cider: {
    goods: ["Cider"],
    amount: 6,
    unit: "L",
    per: "adult",
    whose: "market",
    certainty: "model",
    reference:
      "the towns, and the orchard cells' people from their own fruit; vintage-and-orchard-yield.md, wine-buyers.md §8"
  },
  perry: {
    goods: ["Perry"],
    amount: 3,
    unit: "L",
    per: "adult",
    whose: "market",
    certainty: "model",
    reference:
      "the towns, and the orchard cells' people from their own fruit; vintage-and-orchard-yield.md, wine-buyers.md §8"
  },
  // Clothing, footwear and bedding
  // An adult of an ordinary household; children and poor households by WARDROBE_CHILD_FACTOR and
  // WARDROBE_POOR_FACTOR (getWardrobesPerPersonYear, textileHouseholdPolicy.ts).
  woolClothing: {
    goods: ["Wool Garments", "Undyed Wool Garments", "Garments"],
    amount: 0.625,
    unit: "set",
    per: "adult",
    whose: "market",
    certainty: "model",
    setting: "woolWardrobesPerAdultYear",
    reference:
      "a coat a year in the allowances less the old-clothes dealers' part, the middle of 0.5-0.75: the top outran the clip (per-person-needs.md §7.2, labor-per-good.md §8 item 2, §10.13)"
  },
  linenClothing: {
    goods: ["Linen Garments"],
    amount: 0.46,
    unit: "set",
    per: "adult",
    whose: "market",
    certainty: "provisional",
    setting: "linenWardrobesPerAdultYear",
    reference: "the earlier linen to wool (0.15 kg to 0.45 kg a person) kept (per-person-needs.md §7.2)"
  },
  blankets: {
    goods: ["Wool Blankets"],
    amount: 2,
    unit: "blanket",
    per: "household",
    whose: "market",
    lifetimeYears: 8,
    certainty: "model",
    reference: "a blanket more below 5 °C and another below freezing (textileHouseholdPolicy.ts)"
  },
  footwear: {
    goods: ["Boots"],
    amount: 1,
    unit: "pair",
    per: "person",
    whose: "market",
    certainty: "source",
    setting: "footwearPairsPerPerson",
    reference: "the low end of 1-4 pairs (per-person-needs.md §5.2); footwear-capacity.md"
  },
  // Fuel, light and washing
  cookingFuel: {
    goods: ["Wood"],
    amount: 0.5,
    unit: "m3",
    per: "person",
    whose: "market",
    certainty: "model",
    reference: "hearth 0.35, shared oven 0.1, brewing 0.05; farm-labour-calibration.md §21.2, §22"
  },
  heatingFuel: {
    goods: ["Wood"],
    amount: 2.4,
    unit: "m3",
    per: "person",
    whose: "market",
    certainty: "model",
    reference: "a year in which every month averages 0 °C; farm-labour-calibration.md §21.2, §22"
  },
  tallowCandles: {
    goods: ["Tallow Candles"],
    amount: 1,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "model",
    setting: "candleKgPerPerson",
    reference: "candle-demand.md"
  },
  waxCandles: {
    goods: ["Candles"],
    amount: 0.05,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "model",
    setting: "waxCandleKgPerPerson",
    reference: "the parish lights; church-wax.md"
  },
  townSoap: {
    goods: ["Soap", "Castile Soap"],
    amount: 2,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "model",
    setting: "fmg-town-soap-kg",
    reference: "townSoapSettings.ts"
  },
  // Tools, vessels and ironware
  townTools: {
    goods: ["Tools"],
    // What about 0.2 kg of iron a head leaves the craftsmen after the farms' tools, nails, pots and the horses' iron.
    amount: 0.3,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "model",
    setting: "townToolsKgPerPerson",
    reference: "tools-iron-1300.md; docs/analytics/farm-ironware-20270101.md §4"
  },
  // Iron pans, trivets and gridirons only: the pots were mostly copper alloy, recast, whose new metal is bronzeCastings.
  cauldrons: {
    goods: ["Cauldrons"],
    amount: 0.01,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "provisional",
    reference: "the iron of the escheators' inventories over 25 years; docs/analytics/farm-ironware-20270101.md §4"
  },
  nails: {
    goods: ["Nails"],
    amount: 0.05,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "provisional",
    reference: "iron-uses-1300.md §7.1; the shipyards' orders come on top"
  },
  // The bronze of the parish bells and the church and household castings, new metal only: the old bell's metal is
  // recast. Under the ~0.005 kg of new copper a person a year of the fourteenth-century world (Hong et al. 1996).
  bronzeCastings: {
    goods: ["Bronze"],
    amount: 0.003,
    unit: "kg",
    per: "person",
    whose: "market",
    certainty: "model",
    setting: "bronzeCastingsKgPerPerson",
    reference: "mineral-earth-composition.md §10"
  },
  townPewter: {
    goods: ["Pewter"],
    amount: 0.02,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "model",
    setting: "townPewterKgPerPerson",
    reference: "dyes-lead-pewter-1300.md §3.2"
  },
  townLead: {
    goods: ["Lead"],
    amount: 0.1,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "model",
    setting: "townLeadKgPerPerson",
    reference: "dyes-lead-pewter-1300.md"
  },
  // The roofs, gutters and window leads of the village churches and manor houses, which the parish pays for out of
  // its tithe (docs/plan/mineral-earth-composition.md §13). Half the town's rate: around 1300 most village
  // churches were thatched or tiled, lead on their chancels and aisles.
  parishLead: {
    goods: ["Lead"],
    amount: 0.05,
    unit: "kg",
    per: "person",
    whose: "rural",
    certainty: "model",
    setting: "parishLeadKgPerPerson",
    reference: "mineral-earth-composition.md §13"
  },
  // The stone and brick a town lays a year for its churches, walls, bridges, quays and the stone parts of its
  // houses (docs/plan/bulk-building-materials-1300.md §2.4, §4.4): the great town churches alone took about
  // 7.5 kg a townsperson in 13th-century England, Norwich's walls about 70 kg while they were built.
  townMasonry: {
    goods: ["Stone", "Brick"],
    amount: 25,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "model",
    setting: "townMasonryKgPerPerson",
    reference: "bulk-building-materials-1300.md §4.4"
  },
  ceramics: {
    goods: ["Ceramics"],
    amount: 2,
    unit: "kg",
    per: "person",
    whose: "town",
    certainty: "provisional",
    reference: "about 10 kg a household a year"
  },
  // At least 362 pots kept 19 in use at two house sites of Wharram Percy from 1300 to 1400: 2-4 a house a year, at about
  // 1.5 kg a pot and 5 people a house 0.5-1.1 kg a head, before the sherds not found.
  ruralPottery: {
    goods: ["Ceramics"],
    amount: 1,
    unit: "kg",
    per: "person",
    whose: "rural",
    certainty: "provisional",
    setting: "ruralPotteryKgPerPerson",
    reference: "docs/analytics/village-pottery-20270102.md §3"
  },
  militiaArms: {
    goods: ["Arms"],
    amount: 0.056,
    unit: "kg",
    per: "person",
    whose: "market",
    lifetimeYears: 25,
    certainty: "model",
    setting: "militiaArmsKgPerPerson",
    lifetimeSetting: "armsLifetimeYears",
    reference: "arms-stockpile.md §4.2"
  },
  horseshoes: {
    goods: ["Horseshoes"],
    amount: 0.8,
    unit: "kg",
    per: "horse",
    whose: "market",
    certainty: "provisional",
    reference: "a breeding or old horse; iron-uses-1300.md §7.1"
  },
  harness: {
    goods: ["Harnesses"],
    amount: 1,
    unit: "set",
    per: "horse",
    whose: "market",
    lifetimeYears: 10,
    certainty: "model",
    lifetimeSetting: "harnessLifetimeYears",
    reference: "arms-stockpile.md §9.1"
  },
  // Services (labor-per-good.md §6.3, §10 L5): no Good, only the work the town's service trades do
  laundry: {
    goods: [],
    amount: 72,
    unit: "piece",
    per: "person",
    whose: "town",
    certainty: "source",
    reference:
      "a Percy household squire's washing at 2s a year, three pieces a penny (1512); Barnwell washes linen every 2-3 weeks (c.1295); labor-per-good.md §3.2"
  },
  bloodletting: {
    goods: [],
    amount: 6.5,
    unit: "visit",
    per: "adult",
    whose: "town",
    certainty: "model",
    reference: "the monasteries bled 4-9 times a year (Observances, Ely 1388); labor-per-good.md §3.2"
  },
  shaving: {
    goods: [],
    amount: 8.5,
    unit: "visit",
    per: "adult",
    whose: "town",
    certainty: "model",
    reference: "the monks' tonsure every three weeks, 17 a year, for the men, half the adults (Gasquet 1904)"
  },
  carriedWater: {
    goods: [],
    amount: 1,
    unit: "L/day",
    per: "person",
    whose: "town",
    certainty: "provisional",
    setting: "waterCarriedLitersPerPersonDay",
    reference: "the water carriers' share of a townsperson's water; fitted to Paris 1292's water carriers"
  }
} as const satisfies Record<string, PerPersonNeed>;

export type PerPersonNeedId = keyof typeof PER_PERSON_NEEDS;
