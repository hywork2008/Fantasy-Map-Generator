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
  /**
   * The crops a year on 100 ha of the region's fields, by climate band, in place of the European sown
   * shares and fallow (cropAcreageShares.ts, docs/plan/staple-crops-japan.md §4.2). A row adds up to
   * more than 100 where a second crop follows the first in the same field. Absent = the European tables.
   */
  readonly fieldCropping?: Readonly<Record<CropClimateBand, AcreageTable>>;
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

export const ECONOMY_REGION_DATA: Readonly<Record<EconomyRegionProfile, EconomyRegionData>> = {
  europe1300: { marketSettings: {}, needs: {} },
  japanSengoku: {
    marketSettings: {},
    needs: {},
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
