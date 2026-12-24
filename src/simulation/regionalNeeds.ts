import { PER_PERSON_NEEDS, type PerPersonNeed, type PerPersonNeedId } from "@/data/perPersonNeeds";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { getEconomyRegionProfile } from "./economyRegion";
import { ECONOMY_REGION_DATA } from "./economyRegionData";

/**
 * The per-person needs of the live map's economy region (docs/plan/economy-region-profile.md §3.3):
 * PER_PERSON_NEEDS with the region's own values over them. Demand reads these, never the table itself,
 * which is the c.1300 European one.
 */
export type PerPersonNeeds = {
  readonly [Id in PerPersonNeedId]: PerPersonNeed &
    ((typeof PER_PERSON_NEEDS)[Id] extends { readonly lifetimeYears: number }
      ? { readonly lifetimeYears: number }
      : unknown);
};

/**
 * A value worked out once per economy region and returned for the live map's (or the one asked for). For
 * what would otherwise be a module constant: a constant is fixed when the module loads, before any map.
 */
export function byEconomyRegion<T>(build: (region: EconomyRegionProfile) => T): (region?: EconomyRegionProfile) => T {
  const values = new Map<EconomyRegionProfile, { readonly value: T }>();
  return (region = getEconomyRegionProfile()) => {
    let entry = values.get(region);
    if (!entry) {
      entry = { value: build(region) };
      values.set(region, entry);
    }
    return entry.value;
  };
}

export const getPerPersonNeeds = byEconomyRegion((region): PerPersonNeeds => {
  const needs: Partial<Record<PerPersonNeedId, PerPersonNeed>> = { ...PER_PERSON_NEEDS };
  for (const [id, override] of Object.entries(ECONOMY_REGION_DATA[region].needs) as [PerPersonNeedId, object][])
    needs[id] = { ...PER_PERSON_NEEDS[id], ...override };
  return needs as PerPersonNeeds;
});

/** `byEconomyRegion` for a value worked out from the region's needs. */
export function byRegionalNeeds<T>(build: (needs: PerPersonNeeds) => T): (region?: EconomyRegionProfile) => T {
  return byEconomyRegion(region => build(getPerPersonNeeds(region)));
}
