import i18n, { type PostProcessorModule } from "i18next";
import { DEFAULT_ECONOMY_REGION_PROFILE, type EconomyRegionProfile } from "@/types/economyRegion";

const NAMES = "economy.goods.names.";

let readRegion: () => EconomyRegionProfile = () => DEFAULT_ECONOMY_REGION_PROFILE;

/** Set by the app at start: the live map's region. Injected, since this layer does not know the map. */
export function setGoodNameRegion(read: () => EconomyRegionProfile): void {
  readRegion = read;
}

/**
 * A good that stands for another thing in the live map's economy region is shown by that name: the Beer of a
 * Japanese map is its sake (`economy.goods.regionNames`, docs/plan/clothing-light-sake-japan.md §4.5). The
 * catalogue name, which saves and recipes use, stays. Read at each lookup, so another map needs no reset.
 */
export const regionGoodNames: PostProcessorModule = {
  type: "postProcessor",
  name: "regionGoodNames",
  process(value: string, key: string | string[], options: { lng?: string }) {
    const path = Array.isArray(key) ? key[0] : key;
    if (!path?.startsWith(NAMES)) return value;
    const region = readRegion();
    if (region === DEFAULT_ECONOMY_REGION_PROFILE) return value;
    const own = `economy.goods.regionNames.${region}.${path.slice(NAMES.length)}`;
    return i18n.exists(own) ? i18n.t(own, { lng: options.lng }) : value;
  }
};
