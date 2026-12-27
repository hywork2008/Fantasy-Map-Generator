export interface LandscapeClimate {
  biome?: import("./burgSiteDescriptor").BurgSiteBiome;
  temperatureC?: number;
  climateBiomeKey?: string;
  /** The regional flora chosen for the city; absent is the biome's own trees. */
  vegetation?: import("@/data/vegetationRegions").VegetationRegion;
}
