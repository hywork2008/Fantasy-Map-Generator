import { worldContext } from "@/context/worldContext";
import { type EconomyRegionProfile, normalizeEconomyRegionProfile } from "@/types/economyRegion";

/**
 * The live map's economy region (docs/plan/economy-region-profile.md §3.1). The one place that reads the
 * option: a map without it, or with an unknown value, runs on the European calibration.
 */
export function getEconomyRegionProfile(
  world: { readonly options?: { readonly economyRegionProfile?: unknown } } = worldContext
): EconomyRegionProfile {
  return normalizeEconomyRegionProfile(world.options?.economyRegionProfile);
}
