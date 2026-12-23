/**
 * The region and years a map's economy is calibrated to (docs/plan/economy-region-profile.md §3).
 * Chosen when the map is made and never changed after: herds, start stocks and start money are
 * settled once, at generation. It follows neither the heightmap template nor the Historical period.
 */
export const ECONOMY_REGION_PROFILES = ["europe1300", "japanSengoku"] as const;

export type EconomyRegionProfile = (typeof ECONOMY_REGION_PROFILES)[number];

/** Every map saved before the option existed was calibrated to it. */
export const DEFAULT_ECONOMY_REGION_PROFILE: EconomyRegionProfile = "europe1300";

/**
 * The profiles the Generation tab and an imported options file offer. `japanSengoku` is labelled as not yet
 * calibrated: what its tables do not list is still European (docs/plan/economy-region-profile.md §5.4).
 */
export const SELECTABLE_ECONOMY_REGION_PROFILES: readonly EconomyRegionProfile[] = ["europe1300", "japanSengoku"];

export function normalizeEconomyRegionProfile(value: unknown): EconomyRegionProfile {
  return typeof value === "string" && (ECONOMY_REGION_PROFILES as readonly string[]).includes(value)
    ? (value as EconomyRegionProfile)
    : DEFAULT_ECONOMY_REGION_PROFILE;
}
