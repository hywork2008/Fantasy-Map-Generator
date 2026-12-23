import { byEconomyRegion } from "@/simulation/regionalNeeds";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import type { GoodData } from "./goodsGeneratorTypes";
import { JAPAN_CROP_OVERRIDES } from "./japanCrops";

/**
 * What each economy region changes from the goods catalogue (docs/plan/economy-region-profile.md §3.3).
 * GOODS_DATA is the c.1300 European catalogue, so `europe1300` stays empty: another region's prices,
 * recipes and goods go here and never into GOODS_DATA, where they would change every European map.
 */
export interface RegionGoods {
  /** Fields that replace the shared good's, by its name. Each named field is replaced whole. */
  readonly overrides: Readonly<Record<string, Partial<Omit<GoodData, "name">>>>;
  /**
   * Goods only this region has, after the shared ones, so the shared ids stay. Such a row brings its own
   * `trade` and `tradeHeading`; its weight goes in GOOD_MEASURES (goodMeasureCatalog.ts), read by name.
   */
  readonly added: readonly GoodData[];
  /** Shared goods the region neither makes nor wants: in the catalogue, but never enabled (isGoodEnabled). */
  readonly disabled: readonly string[];
}

export const REGION_GOODS: Readonly<Record<EconomyRegionProfile, RegionGoods>> = {
  europe1300: { overrides: {}, added: [], disabled: [] },
  japanSengoku: { overrides: JAPAN_CROP_OVERRIDES, added: [], disabled: [] }
};

const getDisabledGoods = byEconomyRegion(region => new Set(REGION_GOODS[region].disabled));

/** Whether the live map's region neither makes nor wants the good. */
export function isGoodDisabledInRegion(name: string): boolean {
  return getDisabledGoods().has(name);
}
