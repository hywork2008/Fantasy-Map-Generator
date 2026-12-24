import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";
import type { CropCalendarProfile } from "./cropCalendars";

/**
 * Climate and soil requirements shared by initial settlement and the economy
 * extension. These are deliberately host data: initial population is placed
 * before extensions are initialized.
 */
export type StapleCropKind = "cereal" | "tuber" | "legume";
export type StapleSoilType = "alluvial" | "clay" | "humus" | "loam" | "sandy" | "thin";

export interface StapleCropProfile {
  readonly kind: StapleCropKind;
  /** Net edible output relative to the shared agricultural baseline. */
  readonly yieldMultiplier: number;
  readonly temperature: ClimateRange;
  readonly precipitation: ClimateRange;
  readonly soils: readonly StapleSoilType[];
  /** Shared month-by-month planting, harvest, and labour profile. */
  readonly calendar: CropCalendarProfile;
  /**
   * First Historical period in which the crop was a field staple; earlier maps do not plant it
   * (docs/plan/crop-acreage-shares.md §4.3). Missing = every period.
   */
  readonly firstPeriod?: HistoricalPeriod;
  /**
   * Work-days a sown hectare takes from ploughing to threshing, counted at the crop's own yield. Missing =
   * the shared field labour of European grain (FIELD_LABOUR_DAYS_PER_HECTARE), which scales with the yield.
   */
  readonly labourDaysPerHectare?: number;
}

export interface ClimateRange {
  readonly min: number;
  readonly idealMin: number;
  readonly idealMax: number;
  readonly max: number;
}

/**
 * `grid.cells.prec` stores annual precipitation in a 100 mm proxy scale.
 * Staple-crop rainfall limits are physical annual-rainfall bands divided by
 * 100; source records and the turnip screening assumption are documented in
 * `docs/plan/staple-crop-climate.md`.
 */

const COOL_CEREAL_CALENDAR = {
  // Spring-crop alternative to the historical 240-day autumn-to-summer calendar.
  // Thermal requirements are provisional game coefficients, not cultivar measurements.
  minimumSeasonDays: 120,
  minimumGrowingDegreeDays: 500,
  annualCycleDays: 240,
  turnaroundDays: 30,
  minimumGrowingTemperatureC: 3,
  harvestWindows: [{ startAfterPlantingDays: 210, durationDays: 30 }],
  // Reaping and carting in the harvest window; threshing in the barn over the winter after it
  // (docs/plan/farm-labour-calibration.md §1.3).
  labourByStage: { establishment: 0.2, maintenance: 0.25, harvestAndProcessing: 0.3, processing: 0.25 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

const WARM_CEREAL_CALENDAR = {
  minimumGrowingDegreeDays: 900,
  annualCycleDays: 120,
  turnaroundDays: 30,
  minimumGrowingTemperatureC: 10,
  harvestWindows: [{ startAfterPlantingDays: 105, durationDays: 30 }],
  labourByStage: { establishment: 0.22, maintenance: 0.28, harvestAndProcessing: 0.28, processing: 0.22 },
  canProduceContinuously: false,
  maximumCropsPerYear: 2
} as const satisfies CropCalendarProfile;

const LEGUME_CALENDAR = {
  minimumGrowingDegreeDays: 550,
  annualCycleDays: 150,
  turnaroundDays: 30,
  minimumGrowingTemperatureC: 5,
  harvestWindows: [{ startAfterPlantingDays: 135, durationDays: 30 }],
  labourByStage: { establishment: 0.22, maintenance: 0.28, harvestAndProcessing: 0.28, processing: 0.22 },
  canProduceContinuously: false,
  maximumCropsPerYear: 2
} as const satisfies CropCalendarProfile;

const ROOT_CALENDAR = {
  minimumGrowingDegreeDays: 500,
  annualCycleDays: 150,
  turnaroundDays: 30,
  minimumGrowingTemperatureC: 2,
  harvestWindows: [{ startAfterPlantingDays: 135, durationDays: 45 }],
  labourByStage: { establishment: 0.2, maintenance: 0.3, harvestAndProcessing: 0.5 },
  canProduceContinuously: false,
  maximumCropsPerYear: 2
} as const satisfies CropCalendarProfile;

/**
 * Main medieval staples and companion legumes. Crops of later periods carry `firstPeriod`;
 * isStapleCropAvailable() applies it.
 *
 * yieldMultiplier is each crop's net yield over BASE_NET_YIELD's reference, the sown-area weighted
 * net yield of England c.1300 (432 kg/sown ha, Broadberry et al. 2010 Table 2), so that mix averages
 * 1. Wheat, rye, barley and oats are that table's net yields (7.99, 10.49, 9.63, 6.08 bu/acre at
 * 27.2, 25.4, 21.8, 17.2 kg/bu: 537, 658, 519, 258 kg/ha) over 432. Other crops have no figure there
 * and keep their earlier ratio to wheat (docs/analytics/e1-yield-factors-20261029.md).
 */
export const STAPLE_CROP_PROFILES = {
  Wheat: {
    kind: "cereal",
    yieldMultiplier: 1.24,
    temperature: { min: 2, idealMin: 8, idealMax: 18, max: 24 },
    // ECOCROP's 300 mm floor is lowered to 250 mm: Syria's stability zone 2 (250-350 mm) sows as much
    // wheat as barley (docs/plan/dry-side-crop-yield.md §4.2).
    precipitation: { min: 2.5, idealMin: 7.5, idealMax: 9, max: 16 },
    soils: ["loam", "alluvial", "clay"],
    calendar: COOL_CEREAL_CALENDAR
  },
  Spelt: {
    kind: "cereal",
    // Net edible yield includes the additional husk/dehulling loss (game calibration).
    yieldMultiplier: 1,
    temperature: { min: 4, idealMin: 10, idealMax: 17, max: 24 },
    precipitation: { min: 3, idealMin: 7, idealMax: 10, max: 16 },
    soils: ["loam", "clay", "sandy"],
    calendar: COOL_CEREAL_CALENDAR
  },
  Rye: {
    kind: "cereal",
    yieldMultiplier: 1.52,
    temperature: { min: -2, idealMin: 4, idealMax: 14, max: 21 },
    precipitation: { min: 4, idealMin: 6, idealMax: 10, max: 20 },
    soils: ["loam", "sandy", "thin"],
    calendar: COOL_CEREAL_CALENDAR
  },
  Barley: {
    kind: "cereal",
    yieldMultiplier: 1.2,
    temperature: { min: -2, idealMin: 5, idealMax: 16, max: 23 },
    precipitation: { min: 2, idealMin: 5, idealMax: 10, max: 20 },
    soils: ["loam", "alluvial", "sandy"],
    calendar: COOL_CEREAL_CALENDAR
  },
  Oats: {
    kind: "cereal",
    yieldMultiplier: 0.6,
    temperature: { min: 0, idealMin: 6, idealMax: 16, max: 21 },
    // EcoPort and Duke's Handbook report oats up to 1,800 mm a year, the wettest places they grow
    // (western Scotland, Ireland); Ecocrop's 1,500 mm left the wet west without oats (crop-acreage-shares.md §3.8).
    precipitation: { min: 2.5, idealMin: 6, idealMax: 10, max: 18 },
    soils: ["humus", "loam", "clay"],
    calendar: COOL_CEREAL_CALENDAR
  },
  Millet: {
    kind: "cereal",
    yieldMultiplier: 0.92,
    temperature: { min: 10, idealMin: 16, idealMax: 27, max: 34 },
    precipitation: { min: 2, idealMin: 5, idealMax: 7.5, max: 10 },
    soils: ["loam", "sandy", "alluvial"],
    calendar: WARM_CEREAL_CALENDAR
  },
  Maize: {
    kind: "cereal",
    // A warm, relatively high-yield staple. It remains climate-gated like the
    // other physical crops, rather than appearing as a random bonus good.
    yieldMultiplier: 1.32,
    temperature: { min: 10, idealMin: 18, idealMax: 30, max: 36 },
    precipitation: { min: 4, idealMin: 8, idealMax: 15, max: 25 },
    soils: ["loam", "alluvial", "humus"],
    calendar: WARM_CEREAL_CALENDAR,
    // A field crop of Iberia and Italy from the sixteenth century.
    firstPeriod: "ageOfExploration"
  },
  Rice: {
    kind: "cereal",
    yieldMultiplier: 1.3,
    temperature: { min: 10, idealMin: 20, idealMax: 30, max: 36 },
    precipitation: { min: 10, idealMin: 15, idealMax: 20, max: 40 },
    // ECOCROP records wide soil texture and permanently wet drainage. These
    // soil types represent the map's floodplain and water-retaining paddy land.
    soils: ["alluvial", "clay", "loam"],
    calendar: WARM_CEREAL_CALENDAR
  },
  Buckwheat: {
    kind: "cereal",
    yieldMultiplier: 0.85,
    temperature: { min: 2, idealMin: 9, idealMax: 18, max: 25 },
    precipitation: { min: 4, idealMin: 7, idealMax: 10, max: 13 },
    soils: ["thin", "sandy", "loam"],
    calendar: COOL_CEREAL_CALENDAR
  },
  Peas: {
    kind: "legume",
    yieldMultiplier: 0.87,
    temperature: { min: 1, idealMin: 7, idealMax: 18, max: 23 },
    precipitation: { min: 3.5, idealMin: 8, idealMax: 12, max: 25 },
    soils: ["loam", "alluvial", "clay"],
    calendar: LEGUME_CALENDAR
  },
  "Broad Beans": {
    kind: "legume",
    yieldMultiplier: 0.92,
    temperature: { min: 3, idealMin: 8, idealMax: 18, max: 23 },
    precipitation: { min: 2.5, idealMin: 6.5, idealMax: 10, max: 26 },
    soils: ["clay", "loam", "alluvial"],
    calendar: LEGUME_CALENDAR
  },
  Lentils: {
    kind: "legume",
    yieldMultiplier: 0.83,
    temperature: { min: 6, idealMin: 13, idealMax: 24, max: 30 },
    precipitation: { min: 2.5, idealMin: 6, idealMax: 10, max: 25 },
    soils: ["sandy", "loam", "thin"],
    calendar: LEGUME_CALENDAR
  },
  Chickpeas: {
    kind: "legume",
    yieldMultiplier: 0.85,
    temperature: { min: 8, idealMin: 16, idealMax: 27, max: 33 },
    precipitation: { min: 3, idealMin: 6, idealMax: 10, max: 18 },
    soils: ["sandy", "loam", "alluvial"],
    calendar: LEGUME_CALENDAR
  },
  Soybeans: {
    kind: "legume",
    yieldMultiplier: 0.94,
    temperature: { min: 10, idealMin: 20, idealMax: 33, max: 38 },
    precipitation: { min: 4.5, idealMin: 6, idealMax: 15, max: 18 },
    soils: ["humus", "loam", "clay", "sandy"],
    calendar: LEGUME_CALENDAR
  },
  Turnips: {
    kind: "tuber",
    yieldMultiplier: 1.06,
    temperature: { min: -1, idealMin: 5, idealMax: 16, max: 22 },
    precipitation: { min: 2.5, idealMin: 5, idealMax: 8, max: 15 },
    soils: ["loam", "sandy", "humus"],
    calendar: ROOT_CALENDAR
  },
  Potatoes: {
    kind: "tuber",
    yieldMultiplier: 1.36,
    temperature: { min: 3, idealMin: 8, idealMax: 18, max: 24 },
    precipitation: { min: 2.5, idealMin: 5, idealMax: 8, max: 20 },
    soils: ["loam", "sandy", "humus"],
    calendar: ROOT_CALENDAR,
    // A field staple first in seventeenth-century Ireland, across the continent in the eighteenth.
    firstPeriod: "maritimeEra"
  }
} as const satisfies Record<string, StapleCropProfile>;

export const STAPLE_CROP_LIST = Object.values(STAPLE_CROP_PROFILES);

/**
 * Waterlogging is not a hard ban (docs/simulation/population-food-supply.md §3.5;
 * docs/plan/staple-crop-climate.md): wet cells must still choose a rain-tolerant staple.
 * Suitability left at a crop's ECOCROP rainfall max (§2, 2026-10-24). ECOCROP's absolute max is a
 * screening limit, not a yield of zero for ridged, drained fields: oats, bere barley and rye were
 * the staples of 1,500-3,000 mm Atlantic Britain, Ireland and western Norway. Model policy: yields
 * there were poorer, not a fifth of lowland yields. Beyond max, suitability falls with the square
 * root of the excess so the more rain-tolerant crop is still preferred.
 */
export const WET_TOLERANCE_AT_MAX = 0.6;

/**
 * Share of ECOCROP's dry ramp (min to idealMin) after which a low-input field reaches full yield.
 * ECOCROP's optimum is where water stops limiting a well-fertilised modern crop; a pre-modern field
 * ran out of nitrogen first, so it reached its own full yield on less rain. One third matches the
 * dry-farmed sources: wheat full at ~417 mm (Attica ~400 mm, Castile 350-430 mm) and barley at
 * 300 mm (northern Mesopotamia and Syria 200-350 mm) (docs/plan/dry-side-crop-yield.md §3, §4.1).
 */
export const LOW_INPUT_DRY_FULL_YIELD_SHARE = 1 / 3;

/** Annual rain (100 mm proxy) at which a crop's low-input yield stops rising on the dry side. */
export function getDryFullYieldPrecipitation(range: ClimateRange): number {
  return range.min + (range.idealMin - range.min) * LOW_INPUT_DRY_FULL_YIELD_SHARE;
}

/** Returns climate-and-soil suitability on a 0–1 scale. */
export function getStapleCropSuitability(
  profile: StapleCropProfile,
  temperature: number,
  precipitation: number,
  soil: StapleSoilType,
  irrigationSupplement: number | boolean = 0
): number {
  // Boolean true remains a compatibility adapter for old callers. New callers
  // pass the actual delivered rainfall-equivalent supplement.
  const effectivePrecipitation =
    typeof irrigationSupplement === "number"
      ? precipitation + Math.max(0, irrigationSupplement)
      : irrigationSupplement
        ? Math.max(precipitation, getDryFullYieldPrecipitation(profile.precipitation))
        : precipitation;
  const soilFactor = profile.soils.includes(soil) ? 1 : 0.55;
  return (
    rangeSuitability(temperature, profile.temperature) *
    precipitationSuitability(effectivePrecipitation, profile.precipitation) *
    soilFactor
  );
}

function rangeSuitability(value: number, range: ClimateRange): number {
  if (value <= range.min || value >= range.max) return 0;
  if (value >= range.idealMin && value <= range.idealMax) return 1;
  if (value < range.idealMin) return (value - range.min) / (range.idealMin - range.min);
  return (range.max - value) / (range.max - range.idealMax);
}

/**
 * Rainfall suitability on the wet side only (1 up to the ideal band): how far too much rain keeps a
 * crop from grain, ignoring drought, which irrigation and dry-land crops answer separately.
 */
export function getWetPrecipitationSuitability(value: number, range: ClimateRange): number {
  return value > range.idealMax ? precipitationSuitability(value, range) : 1;
}

function precipitationSuitability(value: number, range: ClimateRange): number {
  if (value <= range.min) return 0;
  const dryFullYield = getDryFullYieldPrecipitation(range);
  if (value < dryFullYield) return (value - range.min) / (dryFullYield - range.min);
  if (value <= range.idealMax) return 1;
  if (value < range.max)
    return 1 - ((1 - WET_TOLERANCE_AT_MAX) * (value - range.idealMax)) / (range.max - range.idealMax);
  // Prefer the crop whose documented rain band reaches further into the wet side.
  return WET_TOLERANCE_AT_MAX * Math.sqrt(range.max / value);
}

/** Whether a map of `period` plants the crop. Unknown periods keep every crop (legacy maps). */
export function isStapleCropAvailable(
  crop: Pick<StapleCropProfile, "firstPeriod">,
  period: string | undefined
): boolean {
  if (!crop.firstPeriod) return true;
  const index = historicalPeriodIndex(period);
  return index < 0 || index >= historicalPeriodIndex(crop.firstPeriod);
}
