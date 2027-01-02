import type { PerPersonNeed, PerPersonNeedId } from "@/data/perPersonNeeds";
import type { AcreageTable, CropClimateBand } from "@/types/cropAcreage";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import type { MarketSettings } from "./marketSettings";

/**
 * What each economy region changes from the shared tables (docs/plan/economy-region-profile.md §3.2). The
 * shared tables ARE the c.1300 European calibration, so `europe1300` stays empty: another region's values
 * go here and never into a shared table. A value a region does not list is the European one.
 */
export interface EconomyRegionData {
  /**
   * Overrides of DEFAULT_MARKET_SETTINGS. A need with a market `setting` of its own goes in `needs`, which
   * sets that setting's default too (getDefaultMarketSettings).
   */
  readonly marketSettings: Readonly<Partial<MarketSettings>>;
  /** Overrides of PER_PERSON_NEEDS (regionalNeeds.ts). */
  readonly needs: Readonly<Partial<Record<PerPersonNeedId, NeedOverride>>>;
  /** How the region prepares and drinks its grain. Absent = European bread and ale (grainRation.ts). */
  readonly grainUse?: GrainUse;
  /**
   * Whether the ration (`staple`, `grainUse`) is grain alone, so that country people who fish, herd or forage
   * eat no less of it. Absent = the European ration, all food as grain, less what those livelihoods give
   * (ruralDiet.ts).
   */
  readonly rationIsGrainOnly?: boolean;
  /** Whether towns with bad water drink more of the brewers' drink instead, as Europe's did ale. Absent = they do. */
  readonly drinkStandsInForWater?: boolean;
  /**
   * Whether its people grind grain for bread, on mills or querns. Absent = they do, each crop by its bread
   * share (grainDietForms.ts). A region without bread sets `townBreadDietShare` to 0 as well.
   */
  readonly eatsBread?: boolean;
  /** The crop its granaries start with and whose price stands for food (getMainStapleGood). Absent = Wheat. */
  readonly mainStaple?: string;
  /** The crops its brewers take. Absent = the European ale grains (cropAcreageShares.ts). */
  readonly brewingGrains?: readonly string[];
  /**
   * The crops a year on 100 ha of the region's fields, by climate band, in place of the European sown
   * shares and fallow (cropAcreageShares.ts, docs/plan/staple-crops-japan.md §4.2). A row adds up to
   * more than 100 where a second crop follows the first in the same field. Absent = the European tables.
   */
  readonly fieldCropping?: Readonly<Record<CropClimateBand, AcreageTable>>;
  /**
   * The herds kept beyond the working teams (livestockHerdTargetPolicy.ts). Absent = the European ones: cows
   * and beef cattle beside the oxen, and herds of cattle on open grassland and wet hills.
   */
  readonly herds?: RegionHerds;
  /**
   * The region's own good for what a shared good does in Europe, by the shared good's name: what the code asks of
   * the one it asks of the other (`goodInRole`), and shared recipes take it. The shared good is another thing, so
   * the region disables it, for good or until it came (regionGoods.ts).
   */
  readonly goodRoles?: Readonly<Record<string, string>>;
  /** Drinks that came beside the region's own (brewedDrinks.ts). */
  readonly laterDrinks?: Readonly<Record<string, LaterDrink>>;
  /**
   * Shared goods that came beside the region's own in their part (`goodRoles`): kilograms a person of town and
   * country a year, by period; none before the first one named (getLaterGoodKgPerPerson in regionGoodRoles.ts).
   */
  readonly laterGoods?: Readonly<Record<string, Readonly<Partial<Record<HistoricalPeriod, number>>>>>;
  /** Wains of grain in 1,000 L of the brewers' drink. Absent = ale's (foodLots.ts). */
  readonly grainLotsPerDrinkLot?: number;
  /**
   * Whether the towns drink more of it while grain is cheap and less while it is dear, by the square of the
   * grain's price (aleDemand.ts). Absent = the same every month, as small ale stood in for water.
   */
  readonly drinkFollowsGrainPrice?: boolean;
  /** The gun its soldiers carry, and what one of them takes (firearmSupply.ts). Absent = Muskets, by population point. */
  readonly firearms?: RegionFirearms;
  /** Saltpeter its ports buy abroad for the States' powder, from a year on, and the goods that pay for it (saltpeterImport.ts). */
  readonly saltpeterImport?: { readonly from: number; readonly paidWith: readonly string[] };
  /** Whether a State without a market of its own buys its army's goods on its capital's (militaryResources.ts). Absent = it buys none. */
  readonly statesBuyOnForeignMarkets?: boolean;
  /** Tonnes of sulfur a year from its volcanoes, whatever else the geology has (mineralResources.ts). Absent = none. */
  readonly volcanicSulfurTons?: number;
  /** Adult work days in a lot of a good, in place of the shared labour (craftDemandCalibration.ts). */
  readonly laborDaysPerLot?: Readonly<Record<string, number>>;
  /**
   * Tonnes of ore a year the iron sand districts of its own Earth region yield together, in place of the drawn iron
   * (mineralResources.ts, EarthRegion `ironSandDistricts`). Absent = the geology's draw everywhere.
   */
  readonly ironSandOreTons?: number;
  /**
   * Iron ore a person a year a new map's mines can dig in all; the generator adds mines up to it, wherever the rock
   * bears them (mineralResources.ts `topUpIronToPeople`). Absent = the geology's draw alone.
   */
  readonly ironOreKgPerPerson?: number;
  /**
   * Goods priced each month from their stock against the demand, no sale moving them (marketPricing.ts
   * `isPricedByStock`). Any other good rises by 1% of its value with every unit sold, whatever the stock.
   */
  readonly pricedByStock?: readonly string[];
  /** What a drawn iron sand deposit yields over the shared model's (mineralResources.ts). Absent = the same. */
  readonly ironSandCapacityFactor?: number;
  /** Honey a person eats a year, the default of householdHoneySettings.ts. Absent = the European one. */
  readonly householdHoneyKg?: number;
  /** The first period in which its mints strike gold and silver coin (minting.ts). Absent = always. */
  readonly mintsFrom?: HistoricalPeriod;
  /** The year from which pictures and sculptures sell again for a fair price (collectionSales.ts). Absent = always. */
  readonly picturesResaleFrom?: number;
}

export interface RegionFirearms {
  /** The region's own gun, one a soldier. */
  readonly good: "Matchlock";
  /** The period from which its soldiers carry Muskets instead. */
  readonly until: HistoricalPeriod;
  readonly powderKgPerSoldierYear: number;
  readonly shotKgPerSoldierYear: number;
}

/** A drink the towns took up beside the region's own, and when. */
export interface LaterDrink {
  /** The crops its brewers take. */
  readonly grains: readonly string[];
  /** Litres an adult of the towns a year, by period; none before the first one named. */
  readonly litersPerAdult: Readonly<Partial<Record<HistoricalPeriod, number>>>;
}

export interface RegionHerds {
  /** Cows, calves and beef cattle per draught ox. */
  readonly cattleFollowersPerDraughtOx: number;
  /** Whether country people on grassland and wet hills live off herds of cattle. */
  readonly pastoralCattle: boolean;
}

/** What becomes of the staple grain: how it is prepared, and how much of it is drunk. */
export interface GrainUse {
  /** Share of the grain calories drunk rather than eaten. */
  readonly drinkShareOfKcal: number;
  /** Grain left after it is made ready to eat: milled and baked, or hulled, polished and boiled. */
  readonly foodRetention: number;
  /** Grain calories left in the drink. */
  readonly drinkRetention: number;
}

/** A region's own amount, with how it is known. */
export type NeedOverride = Pick<PerPersonNeed, "amount" | "certainty" | "reference"> &
  Partial<Pick<PerPersonNeed, "goods" | "lifetimeYears">>;

/**
 * Japan 1500-1550, warm: paddy 62 and dry fields 38. A quarter of the paddy bears winter barley or wheat
 * after the rice (1884: 24% of all paddy, 38% in the west; three of ten in the Shinmin Kangetsushu of
 * Iyo), and the dry fields two crops a year, winter grain and then millet, beans or buckwheat.
 */
const JAPAN_WARM: AcreageTable = { Rice: 62, Barley: 26, Wheat: 13, Millet: 16, Soybeans: 14, Buckwheat: 5 };
/** Colder Japan: paddy 52, one in twenty with a winter crop, and dry fields mostly under one crop. */
const JAPAN_COLD: AcreageTable = { Rice: 52, Barley: 11, Wheat: 4, Millet: 24, Soybeans: 12, Buckwheat: 6 };

/**
 * Sake: the Goshu no Nikki's yanagi-zake took water of 75% of its rice's weight, about 0.8 L of
 * sake a kilogram of polished rice, so 1,000 L took about 3 wains of brown rice (clothing-light-sake-japan.md §2.3).
 */
const JAPAN_SAKE_RICE_LOTS = 3;
/** Litres an adult: the ration's 11 kg of sake rice a head (`grainUse` below) at that rate, among adults (65%). */
const JAPAN_SAKE_LITERS_PER_ADULT = 12.1;
const JAPAN_SAKE_REFERENCE = "the ration's 11 kg of sake rice a head; clothing-light-sake-japan.md §4.3";

/** A need Japan of 1500-1550 did not have. */
const NOT_USED = {
  amount: 0,
  certainty: "source",
  reference: "unused-goods-japan.md §3"
} as const satisfies NeedOverride;

export const ECONOMY_REGION_DATA: Readonly<Record<EconomyRegionProfile, EconomyRegionData>> = {
  europe1300: {
    marketSettings: {},
    needs: {},
    // Our Lady's Pand at Antwerp sold pictures all the year round from 1460 (docs/plan/artworks-patronage.md §2).
    picturesResaleFrom: 1460,
    // 0.2 kg of iron a head at a yield of 0.8, from mines that dig about 0.78 of what they could: England about 1300
    // made 0.17-0.22 kg and imported more (docs/analytics/iron-price-europe-20261226.md §4, iron-price-2104-20261227.md §9).
    ironOreKgPerPerson: 0.32,
    // The greatest iron town sold its iron at 1.9 times the value on five months' stock, and its price plus the
    // carriage was the least the towns without furnaces paid (docs/analytics/iron-supply-20270102.md).
    pricedByStock: ["Iron Ingot", "Charcoal"]
  },
  japanSengoku: {
    marketSettings: {
      townBreadDietShare: 0,
      // Kyoto's builders of 1500-45, skilled 35 and unskilled 65 in 100, earned 6.23 sho of rice a day, about
      // 5.9 kg: 7.3 times a person's 200 kg over 250 days (docs/plan/wages-rice-price-japan.md §2).
      wageSubsistenceMultiple: 7,
      // Every farm its hemp or ramie plot: 30 kg of fibre from 1,000 m2 (Showa-mura), 0.84 kg a person.
      gardenFibreSquareMetresPerPerson: 28,
      gardenFibreKgPerSquareMetre: 0.03,
      // Half the ramie clothes dyed with indigo. Dyers' guilds are known from Nagato and Kai, but no source gives the
      // share (model value, docs/plan/clothing-light-sake-japan.md §4.1.1).
      dyedLinenWardrobeShare: 0.5,
      // The fields for that much dye in each market (docs/analytics/ramie-dyeing-20270101.md).
      woadHectaresPerThousandPeople: 0.1,
      // Dyeing with madder died out in the Muromachi period (docs/plan/dyes-lead-pewter-1300.md §10).
      madderHectaresPerThousandPeople: 0,
      madderDyeShare: 0,
      // Twisted by hand, not spun: the setting's most, and still well under the sources (§2.1).
      spinningLaborDaysPerKg: 3,
      // One need for every market, near the mean of what the start purses gave three maps (11, 16 and 34 kg).
      ruralTownNeedStapleKg: 20,
      // A hoe to each farm of about 1 ha: its edge of some 1.3 kg cost a third of a new hoe a year to keep in Ushioe
      // in 1716. Sickles and plough tips are left out (docs/plan/tools-iron-japan.md §3).
      farmToolKgPerHectare: 0.4,
      // The land tax instead of a tithe: 5 to of rice a tan in Yamaguni (1504-62), 500 mon of the Hojo, of some 1.5
      // koku; what the villages' own rentiers took stays in the villages (docs/plan/money-nengu-japan.md §2.1).
      harvestTithe: "off",
      landTaxHarvestShare: 0.33,
      // The unskilled were 65 in 100 of Kyoto's builders, and Edo counted some 380,000 people living by the day in the
      // 1850s: half of a town, for 1550 (model value, docs/plan/famine-mortality-japan.md §4).
      // The shores sprinkled brine on sand under the sun and boiled it after: half the swing of pans that let the sun do
      // all of it. No Japanese series of yields was found (docs/analytics/price-drivers-20270103.md §4).
      solarSaltVariability: 0.25,
      townPoorShare: 0.5
    },
    needs: {
      staple: {
        goods: ["Rice", "Barley", "Wheat", "Millet", "Buckwheat"],
        amount: 1800,
        certainty: "model",
        reference:
          "about 1,660 kcal a head from grain and pulses in 1874-77, 1,850 in all by Kito's higher count (Shigematsu 2022); staple-crops-japan.md §4.4"
      },
      townAle: {
        goods: ["Sake"],
        amount: JAPAN_SAKE_LITERS_PER_ADULT,
        certainty: "model",
        reference: JAPAN_SAKE_REFERENCE
      },
      ruralAle: {
        goods: ["Sake"],
        amount: JAPAN_SAKE_LITERS_PER_ADULT,
        certainty: "model",
        reference: JAPAN_SAKE_REFERENCE
      },
      // Goods Japan did not use (regionGoods.ts JAPAN_UNUSED_GOODS); what stands in their place comes later.
      urbanMeat: NOT_USED,
      fixedCheese: NOT_USED,
      fixedFreshMilk: NOT_USED,
      freshApples: NOT_USED,
      freshGrapes: NOT_USED,
      raisins: NOT_USED,
      regionalWine: NOT_USED,
      importedWine: NOT_USED,
      cider: NOT_USED,
      perry: NOT_USED,
      blankets: NOT_USED,
      footwear: NOT_USED,
      tallowCandles: NOT_USED,
      // Hemp and ramie cloth for nearly all: about one tan of 750 g a person a year with the cotton.
      linenClothing: {
        goods: ["Ramie Garments"],
        amount: 0.54,
        certainty: "model",
        reference: "about a tan of cloth a head, three being thought too many; clothing-light-sake-japan.md §4.1"
      },
      woolClothing: {
        amount: 0.05,
        certainty: "model",
        reference: "the few in cotton before it spread; clothing-light-sake-japan.md §4.1"
      },
      // Temples, halls and towns; country people burned pine and slept early.
      waxCandles: {
        goods: ["Lamp Oil"],
        amount: 0.2,
        certainty: "model",
        reference: "under the 0.46 L a head Osaka alone shipped in 1698; clothing-light-sake-japan.md §4.2"
      },
      townSoap: NOT_USED,
      horseshoes: NOT_USED,
      // Pots and kettles were cast iron; the amount is not yet checked against a source.
      cauldrons: {
        amount: 0.03,
        certainty: "provisional",
        reference: "iron-uses-1300.md §7.1; tools-iron-japan.md §6"
      },
      // What the 0.165 kg of iron a head leaves the craftsmen after the farms' tools, nails, pots and arms.
      townTools: {
        amount: 0.3,
        certainty: "model",
        reference: "the remainder of about 2,400 t of iron a year in 1550; tools-iron-japan.md §3"
      },
      // Roofs were thatch, board, bark and tile, and tableware wood, lacquer and clay.
      townLead: NOT_USED,
      parishLead: NOT_USED,
      townPewter: NOT_USED,
      // With what went into miso, pickles and salted fish: half of the 20 kg or so a head made in the 1800s.
      householdSalt: {
        amount: 10,
        certainty: "model",
        reference:
          "4.7-5 million koku a year at the end of Edo, before the great salt fields half; salt-iron-fuel-japan.md §2.1"
      },
      // Iwate burned 2.6 tana a household of 5.8 in 1881, about 0.85 m3 a head at 9 C: 0.35 for the hearth's cooking
      // and half of 1.0 for the cold. No bread is baked.
      cookingFuel: {
        amount: 0.35,
        certainty: "model",
        reference: "Iwate 1881 by the shared hearth's share; salt-iron-fuel-japan.md §2.3"
      },
      heatingFuel: {
        amount: 1,
        certainty: "model",
        reference: "Iwate 1881 less the cooking; salt-iron-fuel-japan.md §2.3"
      }
    },
    // Rice was hulled and lightly polished, barley pounded; sake keeps about a third of the rice's calories.
    grainUse: { drinkShareOfKcal: 0.02, foodRetention: 0.92, drinkRetention: 0.35 },
    // The staple's sources count grain and pulses only: fish and wild food came on top (staple-crops-japan.md §6.8).
    rationIsGrainOnly: true,
    goodRoles: {
      Beer: "Sake",
      Flax: "Ramie",
      Linen: "Ramie Cloth",
      "Linen Garments": "Ramie Garments",
      Woad: "Indigo",
      Candles: "Lamp Oil"
    },
    // Beer brewed in Japan over its adults: 5,900 kL in 1896, 312,000 in 1939, 7.1 million in 1994; rough means of
    // the periods (clothing-light-sake-japan.md §4.4).
    laterDrinks: {
      Beer: {
        grains: ["Barley"],
        litersPerAdult: { industrialChemistryEra: 0.5, petroleumEra: 4, rocketryEra: 55 }
      }
    },
    // Haze-wax candles, for temples, theatres and the rich beside the oil lamps. Model values: Osaka shipped few in
    // 1714, and two of the wax domains, Uwajima and Kurume, made about 1,100 t about 1870, for some 33 million people
    // (clothing-light-sake-japan.md §4.5). Nothing was found on the later periods, which keep the last amount.
    laterGoods: {
      Candles: {
        maritimeEra: 0.01,
        preIndustrialEra: 0.05,
        steamEra: 0.05,
        industrialChemistryEra: 0.05,
        petroleumEra: 0.05,
        rocketryEra: 0.05
      }
    },
    drinkStandsInForWater: false,
    grainLotsPerDrinkLot: JAPAN_SAKE_RICE_LOTS,
    drinkFollowsGrainPrice: true,
    // Rice, barley and millet were boiled whole; no source gives the wheat and buckwheat ground for noodles.
    eatsBread: false,
    mainStaple: "Rice",
    brewingGrains: ["Rice"],
    // The survey of 1886 has 95 cattle in 100 at farm work and the rest at carts (unused-goods-japan.md §2.2).
    herds: { cattleFollowersPerDraughtOx: 0, pastoralCattle: false },
    // Half a kilogram of powder and one of shot a gunner a year in peace: some 45 shots of a 6 momme ball (22.5 g) with
    // about half its weight of powder (model values).
    firearms: { good: "Matchlock", until: "steamEra", powderKgPerSoldierYear: 0.5, shotKgPerSoldierYear: 1 },
    // Three markets served twenty States on the calibration maps, and seventeen of them ordered no arms at all.
    statesBuyOnForeignMarkets: true,
    // It came with the guns, from China and Siam through Sakai and Kyushu, for what Japan shipped: sulfur, silver, copper.
    saltpeterImport: { from: 1543, paidWith: ["Sulfur", "Copper Ingot", "Silver Ingot"] },
    // The nine ships of 1451 took 397,500 kin of sulfur, about 240 t, to Ming China: that much a year here (model value).
    volcanicSulfurTons: 240,
    // technology-path-japan.md §5.3. A matchlock at 192 days, what is left of its price at the town wage; saltpeter at
    // some 10 days for the 19 kg of one old house's soil, dug, leached and boiled; powder and shot by hand.
    laborDaysPerLot: { Matchlock: 19_200, Saltpeter: 530, Gunpowder: 20, Bullets: 40 },
    // Some 2,400 t of iron about 1550, between the 1,000 and 3,000 t of Arai (1999), at the furnaces' yield of 0.8.
    ironSandOreTons: 3000,
    // Four markets serve the country: at 60 t of iron sold a month the Kinai paid 1.7 times the value on five months'
    // stock, and the sacks the smiths bought held charcoal at the ceiling, so the furnaces could not bid for ore.
    pricedByStock: ["Iron Ingot", "Charcoal"],
    // On other terrain than Japan's own, sand from the drawn rivers and hills gives as much.
    ironSandCapacityFactor: 3,
    // Honey was a medicine and a gift, no everyday sweetener (model value).
    householdHoneyKg: 0,
    // China's coin served until the Keicho gold and silver of 1601.
    mintsFrom: "maritimeEra",
    fieldCropping: {
      tropical: JAPAN_WARM,
      mediterranean: JAPAN_WARM,
      humidSubtropical: JAPAN_WARM,
      temperateWarm: JAPAN_WARM,
      temperateCool: JAPAN_COLD,
      wetMaritime: JAPAN_COLD,
      continental: JAPAN_COLD,
      boreal: JAPAN_COLD,
      polar: JAPAN_COLD,
      arid: JAPAN_COLD
    }
  }
};
