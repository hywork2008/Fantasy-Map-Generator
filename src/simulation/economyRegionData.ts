import type { PerPersonNeed, PerPersonNeedId } from "@/data/perPersonNeeds";
import type { AcreageTable, CropClimateBand } from "@/types/cropAcreage";
import type { EconomyRegionProfile } from "@/types/economyRegion";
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
  /** Honey a person eats a year, the default of householdHoneySettings.ts. Absent = the European one. */
  readonly householdHoneyKg?: number;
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
 * Sake in the Beer good's litres until sake has a good of its own: the ration's 11 kg of rice a head
 * (`grainUse` below) at the 465 kg a 1,000 L tun that every Beer recipe takes, among adults (65%).
 */
const JAPAN_SAKE_LITERS_PER_ADULT = 36.5;
const JAPAN_SAKE_REFERENCE = "the ration's 11 kg of sake rice a head; staple-crops-japan.md §4.4, §6.3";

/** A need Japan of 1500-1550 did not have. */
const NOT_USED = {
  amount: 0,
  certainty: "source",
  reference: "unused-goods-japan.md §3"
} as const satisfies NeedOverride;

export const ECONOMY_REGION_DATA: Readonly<Record<EconomyRegionProfile, EconomyRegionData>> = {
  europe1300: { marketSettings: {}, needs: {} },
  japanSengoku: {
    marketSettings: {
      townBreadDietShare: 0,
      // Kyoto's builders of 1500-45, skilled 35 and unskilled 65 in 100, earned 6.23 sho of rice a day, about
      // 5.9 kg: 7.3 times a person's 200 kg over 250 days (docs/plan/wages-rice-price-japan.md §2).
      wageSubsistenceMultiple: 7
    },
    needs: {
      staple: {
        goods: ["Rice", "Barley", "Wheat", "Millet", "Buckwheat"],
        amount: 1800,
        certainty: "model",
        reference:
          "about 1,660 kcal a head from grain and pulses in 1874-77, 1,850 in all by Kito's higher count (Shigematsu 2022); staple-crops-japan.md §4.4"
      },
      townAle: { amount: JAPAN_SAKE_LITERS_PER_ADULT, certainty: "model", reference: JAPAN_SAKE_REFERENCE },
      ruralAle: { amount: JAPAN_SAKE_LITERS_PER_ADULT, certainty: "model", reference: JAPAN_SAKE_REFERENCE },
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
      townSoap: NOT_USED,
      horseshoes: NOT_USED
    },
    // Rice was hulled and lightly polished, barley pounded; sake keeps about a third of the rice's calories.
    grainUse: { drinkShareOfKcal: 0.02, foodRetention: 0.92, drinkRetention: 0.35 },
    // The staple's sources count grain and pulses only: fish and wild food came on top (staple-crops-japan.md §6.8).
    rationIsGrainOnly: true,
    drinkStandsInForWater: false,
    // Rice, barley and millet were boiled whole; no source gives the wheat and buckwheat ground for noodles.
    eatsBread: false,
    mainStaple: "Rice",
    brewingGrains: ["Rice"],
    // The survey of 1886 has 95 cattle in 100 at farm work and the rest at carts (unused-goods-japan.md §2.2).
    herds: { cattleFollowersPerDraughtOx: 0, pastoralCattle: false },
    // Honey was a medicine and a gift, no everyday sweetener (model value).
    householdHoneyKg: 0,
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
