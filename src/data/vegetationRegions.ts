/** Regional floras a city can be given: the trees of one biome differ from country to country. */
export const VEGETATION_REGIONS = ["japanSatoyama", "japanMountain", "japanScenic"] as const;
export type VegetationRegion = (typeof VEGETATION_REGIONS)[number];

export const isVegetationRegion = (value: unknown): value is VegetationRegion =>
  (VEGETATION_REGIONS as readonly unknown[]).includes(value);
