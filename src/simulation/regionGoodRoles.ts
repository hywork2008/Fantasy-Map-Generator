import { worldContext } from "@/context/worldContext";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { getEconomyRegionProfile } from "./economyRegion";
import { ECONOMY_REGION_DATA } from "./economyRegionData";

/**
 * The good that does in the live map's economy region what `name` does in the shared catalogue
 * (`goodRoles`, docs/plan/clothing-light-sake-japan.md §3): the townspeople's drink is Beer in Europe and Sake in
 * Japan, two goods with their own recipes and names. `name` itself where the region has no other.
 */
export function goodInRole(name: string, region: EconomyRegionProfile = getEconomyRegionProfile()): string {
  return ECONOMY_REGION_DATA[region].goodRoles?.[name] ?? name;
}

/** The shared good whose part a region's own good plays (the reverse of goodInRole), whichever region it is of. */
export function sharedGoodOf(name: string): string {
  for (const { goodRoles } of Object.values(ECONOMY_REGION_DATA))
    for (const [shared, own] of Object.entries(goodRoles ?? {})) if (own === name) return shared;
  return name;
}

/**
 * Kilograms a person uses a year of a shared good that came beside the region's own (`laterGoods`): 0 before its
 * time, undefined for any other good.
 */
export function getLaterGoodKgPerPerson(name: string): number | undefined {
  const byPeriod = ECONOMY_REGION_DATA[getEconomyRegionProfile()].laterGoods?.[name];
  if (!byPeriod) return undefined;
  const period = worldContext.options?.historicalPeriod;
  return (period && byPeriod[period]) || 0;
}
