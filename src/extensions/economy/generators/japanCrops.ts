import type { CropCalendarProfile } from "@/data/cropCalendars";
import { type ClimateRange, STAPLE_CROP_PROFILES, type StapleCropProfile } from "@/data/stapleCrops";

/**
 * The staple crops as Japan grew them around 1500-1550 (docs/plan/staple-crops-japan.md §4.3), in place
 * of the shared profiles on `japanSengoku` maps. Yields are net of seed, over the same 450 kg/ha base.
 * They were measured under Japan's rain, so the wet side starts later than in the shared profiles,
 * which would count the same rain against the crop twice. The sources give means of all the land, floods and
 * cold ground included, and the game takes both off again: the values stand 12% over §4.3's, what the
 * European clover rotation had been adding until Japan's own technology path took it away
 * (docs/plan/technology-path-japan.md §5.5).
 *
 * The labour is about 0.65 of the man- and woman-days the Shinmin Kangetsushu of Iyo reckons a tan (rice 40,
 * winter grain 26-27, two dry crops 25 without the women's work), which says itself that half to two
 * thirds of it will do (§2.4, §4.5).
 */
function japanese(
  name: keyof typeof STAPLE_CROP_PROFILES,
  changes: Partial<Omit<StapleCropProfile, "calendar" | "precipitation">> & {
    readonly precipitation: Partial<ClimateRange>;
    readonly calendar?: Partial<CropCalendarProfile>;
  }
): { readonly crop: StapleCropProfile } {
  const shared: StapleCropProfile = STAPLE_CROP_PROFILES[name];
  return {
    crop: {
      ...shared,
      ...changes,
      precipitation: { ...shared.precipitation, ...changes.precipitation },
      // Two crops a year are two different crops here, listed side by side in the field table
      // (economyRegionData.ts `fieldCropping`), never the same crop twice.
      calendar: { ...shared.calendar, ...changes.calendar, maximumCropsPerYear: 1 }
    }
  };
}

/** Of 26-27 days a tan: ploughing, sowing and manure 13, hoeing 6, reaping 3, threshing 4-5. */
const WINTER_GRAIN_LABOUR = {
  labourByStage: { establishment: 0.49, maintenance: 0.23, harvestAndProcessing: 0.11, processing: 0.17 }
} as const satisfies Partial<CropCalendarProfile>;

export const JAPAN_CROP_OVERRIDES = {
  Rice: japanese("Rice", {
    yieldMultiplier: 3.8,
    labourDaysPerHectare: 250,
    temperature: { min: 14, idealMin: 19, idealMax: 27, max: 34 },
    // Paddies are watered from streams and ponds, so rice needs less rain than the shared, rain-fed profile.
    precipitation: { min: 7, idealMin: 10, idealMax: 30, max: 45 },
    calendar: {
      minimumGrowingTemperatureC: 13,
      minimumSeasonDays: 120,
      annualCycleDays: 140,
      minimumGrowingDegreeDays: 600,
      // Of about 40 days a tan: ploughing, manuring, seedbed, puddling and planting 18, weeding and water 7,
      // reaping and carting 3, threshing and hulling 12.
      labourByStage: { establishment: 0.45, maintenance: 0.175, harvestAndProcessing: 0.075, processing: 0.3 }
    }
  }),
  Barley: japanese("Barley", {
    yieldMultiplier: 2.36,
    labourDaysPerHectare: 175,
    precipitation: { idealMax: 24, max: 35 },
    calendar: WINTER_GRAIN_LABOUR
  }),
  Wheat: japanese("Wheat", {
    yieldMultiplier: 1.87,
    labourDaysPerHectare: 175,
    precipitation: { idealMax: 22, max: 32 },
    calendar: WINTER_GRAIN_LABOUR
  }),
  /** Foxtail, barnyard and broomcorn millet together. */
  Millet: japanese("Millet", {
    yieldMultiplier: 2.12,
    labourDaysPerHectare: 100,
    temperature: { min: 9, idealMin: 15, idealMax: 27, max: 34 },
    precipitation: { idealMax: 24, max: 35 }
  }),
  /** Soybeans and azuki. */
  Soybeans: japanese("Soybeans", {
    yieldMultiplier: 1.75,
    labourDaysPerHectare: 100,
    temperature: { min: 9, idealMin: 15, idealMax: 30, max: 38 },
    precipitation: { idealMax: 24, max: 35 },
    soils: ["humus", "loam", "clay", "sandy", "alluvial"]
  }),
  Buckwheat: japanese("Buckwheat", {
    yieldMultiplier: 1.24,
    labourDaysPerHectare: 60,
    precipitation: { idealMax: 22, max: 30 }
  })
} as const;
