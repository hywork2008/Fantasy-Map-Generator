import type { EconomyRegionProfile } from "@/types/economyRegion";
import type { MarketSettings } from "./marketSettings";

/**
 * What each economy region changes from the shared tables (docs/plan/economy-region-profile.md §3.2). The
 * shared tables ARE the c.1300 European calibration, so `europe1300` stays empty: another region's values
 * go here and never into a shared table. A value a region does not list is the European one.
 */
export interface EconomyRegionData {
  /** Overrides of DEFAULT_MARKET_SETTINGS. */
  readonly marketSettings: Readonly<Partial<MarketSettings>>;
}

export const ECONOMY_REGION_DATA: Readonly<Record<EconomyRegionProfile, EconomyRegionData>> = {
  europe1300: { marketSettings: {} },
  japanSengoku: { marketSettings: {} }
};
