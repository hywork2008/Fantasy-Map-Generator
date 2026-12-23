import type { PerPersonNeed, PerPersonNeedId } from "@/data/perPersonNeeds";
import type { AcreageByBand } from "@/types/cropAcreage";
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
   * The region's sown shares by climate band, in place of the European tables: a band it does not list has
   * no source and plants by suitability (cropAcreageShares.ts). Absent = the European tables.
   */
  readonly cropAcreage?: AcreageByBand;
}

/** A region's own amount, with how it is known. */
export type NeedOverride = Pick<PerPersonNeed, "amount" | "certainty" | "reference"> &
  Partial<Pick<PerPersonNeed, "goods" | "lifetimeYears">>;

export const ECONOMY_REGION_DATA: Readonly<Record<EconomyRegionProfile, EconomyRegionData>> = {
  europe1300: { marketSettings: {}, needs: {} },
  japanSengoku: { marketSettings: {}, needs: {}, cropAcreage: {} }
};
