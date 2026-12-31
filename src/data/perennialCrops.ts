import type { CropCalendarProfile } from "./cropCalendars";
import type { ClimateRange, StapleSoilType } from "./stapleCrops";

/**
 * Climate, land, and labour requirements for perennial food crops. These are
 * intentionally separate from `StapleCropProfile`: orchards and vineyards are
 * not part of the cereal/legume rotation or the staple-food ledger.
 */
export type PerennialCropKind = "orchard" | "vine" | "dye";

export interface PerennialCropProfile {
  readonly kind: PerennialCropKind;
  readonly temperature: ClimateRange;
  readonly precipitation: ClimateRange;
  readonly soils: readonly StapleSoilType[];
  /** Maximum share of suitable, unclaimed land that this crop may occupy. */
  readonly maximumLandShare: number;
  /** Desired planted area per local resident, in hectares. */
  readonly areaHectaresPerPerson: number;
  /** Annual work distributed across the year, in adult work days per hectare. */
  readonly laborDaysPerHectare: number;
  /** Market lots harvested from one fully staffed hectare in a month. */
  readonly yieldLotsPerHectarePerMonth: number;
  /** One annual harvest, plus pruning and maintenance labour distributed by month. */
  readonly calendar: CropCalendarProfile;
  /** Minimum coldest-month mean temperature (°C) required for frost-sensitive perennials (e.g. Olives, Dates). */
  readonly minWinterTemperatureC?: number;
}

const VINE_CALENDAR = {
  annualCycleDays: 365,
  turnaroundDays: 0,
  isPerennial: true,
  minimumSeasonDays: 180,
  minimumGrowingDegreeDays: 1000,
  minimumGrowingTemperatureC: 5,
  harvestWindows: [{ startAfterPlantingDays: 240, durationDays: 45 }],
  labourByStage: { establishment: 0.2, maintenance: 0.45, harvestAndProcessing: 0.35 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

const MEDITERRANEAN_ORCHARD_CALENDAR = {
  annualCycleDays: 365,
  turnaroundDays: 0,
  isPerennial: true,
  minimumSeasonDays: 180,
  minimumGrowingDegreeDays: 1000,
  minimumGrowingTemperatureC: 5,
  harvestWindows: [{ startAfterPlantingDays: 285, durationDays: 60 }],
  labourByStage: { establishment: 0.2, maintenance: 0.35, harvestAndProcessing: 0.45 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

const TEMPERATE_ORCHARD_CALENDAR = {
  annualCycleDays: 365,
  turnaroundDays: 0,
  isPerennial: true,
  minimumSeasonDays: 180,
  minimumGrowingDegreeDays: 1000,
  minimumGrowingTemperatureC: 6,
  harvestWindows: [{ startAfterPlantingDays: 240, durationDays: 45 }],
  labourByStage: { establishment: 0.25, maintenance: 0.4, harvestAndProcessing: 0.35 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

const DATE_PALM_CALENDAR = {
  annualCycleDays: 365,
  turnaroundDays: 0,
  isPerennial: true,
  minimumSeasonDays: 180,
  minimumGrowingDegreeDays: 1000,
  minimumGrowingTemperatureC: 7,
  harvestWindows: [{ startAfterPlantingDays: 270, durationDays: 60 }],
  labourByStage: { establishment: 0.2, maintenance: 0.4, harvestAndProcessing: 0.4 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

const TROPICAL_ORCHARD_CALENDAR = {
  annualCycleDays: 365,
  turnaroundDays: 0,
  isPerennial: true,
  minimumSeasonDays: 180,
  minimumGrowingDegreeDays: 1000,
  minimumGrowingTemperatureC: 16,
  harvestWindows: [{ startAfterPlantingDays: 240, durationDays: 90 }],
  labourByStage: { establishment: 0.22, maintenance: 0.43, harvestAndProcessing: 0.35 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

/**
 * Woad was sown in spring and its leaves picked several times from midsummer into autumn, then milled
 * and couched (docs/plan/dyes-lead-pewter-1300.md §2.1). Model calendar.
 */
const WOAD_CALENDAR = {
  annualCycleDays: 365,
  turnaroundDays: 0,
  isPerennial: true,
  minimumSeasonDays: 150,
  minimumGrowingDegreeDays: 800,
  minimumGrowingTemperatureC: 5,
  harvestWindows: [{ startAfterPlantingDays: 120, durationDays: 100 }],
  labourByStage: { establishment: 0.25, maintenance: 0.3, harvestAndProcessing: 0.45 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

/** Madder roots were lifted in autumn after two or three summers and dried (model calendar). */
const MADDER_CALENDAR = {
  annualCycleDays: 365,
  turnaroundDays: 0,
  isPerennial: true,
  minimumSeasonDays: 170,
  minimumGrowingDegreeDays: 1000,
  minimumGrowingTemperatureC: 6,
  harvestWindows: [{ startAfterPlantingDays: 210, durationDays: 45 }],
  labourByStage: { establishment: 0.3, maintenance: 0.3, harvestAndProcessing: 0.4 },
  canProduceContinuously: false,
  maximumCropsPerYear: 1
} as const satisfies CropCalendarProfile;

/**
 * Dye plants grown in the fields (docs/plan/dyes-lead-pewter-1300.md §2.1). A cell grows at most one of
 * them, besides its orchard or vineyard. Climate ranges are of the growing-season mean, like the
 * orchards'; area, labour and yield are model values.
 */
export const DYE_CROP_PROFILES = {
  Woad: {
    kind: "dye",
    temperature: { min: 8, idealMin: 12, idealMax: 22, max: 30 },
    precipitation: { min: 4, idealMin: 6, idealMax: 10, max: 16 },
    soils: ["loam", "alluvial", "clay", "humus"],
    maximumLandShare: 0.05,
    // The woadHectaresPerThousandPeople setting (default 0.03 ha) sets the area; this is its default.
    areaHectaresPerPerson: 0.00003,
    laborDaysPerHectare: 80,
    // About 0.6 t of couched woad a hectare a year: 10 bags of 60 kg.
    yieldLotsPerHectarePerMonth: 10 / 12,
    calendar: WOAD_CALENDAR
  },
  Madder: {
    kind: "dye",
    temperature: { min: 10, idealMin: 15, idealMax: 26, max: 32 },
    precipitation: { min: 3, idealMin: 5, idealMax: 9, max: 14 },
    soils: ["loam", "sandy", "alluvial"],
    maximumLandShare: 0.04,
    // The madderHectaresPerThousandPeople setting (default 0.02 ha) sets the area; this is its default.
    areaHectaresPerPerson: 0.00002,
    laborDaysPerHectare: 60,
    // About 0.45 t of dried root a hectare a year over the two or three years: 7.5 bags.
    yieldLotsPerHectarePerMonth: 7.5 / 12,
    calendar: MADDER_CALENDAR
  }
} as const satisfies Record<string, PerennialCropProfile>;

/**
 * `grid.cells.prec` stores annual precipitation in a 100 mm proxy scale.
 * These boundaries are the FAO ECOCROP annual-rainfall bands divided by 100,
 * so suitability calculations and user-facing millimetre labels use the same
 * physical scale. Sources are documented in `docs/plan/perennial-fruit-crops.md`.
 */
export const PERENNIAL_CROP_PROFILES = {
  Grapes: {
    kind: "vine",
    temperature: { min: 5, idealMin: 10, idealMax: 25, max: 34 },
    precipitation: { min: 4, idealMin: 7, idealMax: 8.5, max: 12 },
    soils: ["loam", "alluvial", "sandy", "thin"],
    maximumLandShare: 0.5,
    areaHectaresPerPerson: 0.04,
    laborDaysPerHectare: 20,
    // About 1.56 t of grapes a hectare a year, some 12 hL of wine: France's average about 1800 was
    // 12-15 hL (docs/plan/vintage-and-orchard-yield.md).
    yieldLotsPerHectarePerMonth: 0.13,
    calendar: VINE_CALENDAR
  },
  Olives: {
    kind: "orchard",
    temperature: { min: 5, idealMin: 20, idealMax: 34, max: 40 },
    precipitation: { min: 2, idealMin: 4, idealMax: 7, max: 12 },
    soils: ["loam", "sandy", "thin", "alluvial"],
    maximumLandShare: 0.35,
    areaHectaresPerPerson: 0.018,
    laborDaysPerHectare: 16,
    yieldLotsPerHectarePerMonth: 0.018,
    calendar: MEDITERRANEAN_ORCHARD_CALENDAR,
    minWinterTemperatureC: 3
  },
  Dates: {
    kind: "orchard",
    temperature: { min: 10, idealMin: 26, idealMax: 45, max: 52 },
    precipitation: { min: 1, idealMin: 2, idealMax: 3, max: 4 },
    soils: ["loam", "sandy", "alluvial"],
    maximumLandShare: 0.25,
    areaHectaresPerPerson: 0.015,
    laborDaysPerHectare: 25,
    yieldLotsPerHectarePerMonth: 0.04,
    calendar: DATE_PALM_CALENDAR,
    minWinterTemperatureC: 8
  },
  Chestnuts: {
    kind: "orchard",
    temperature: { min: 7, idealMin: 15, idealMax: 25, max: 30 },
    precipitation: { min: 5, idealMin: 9, idealMax: 13, max: 16 },
    soils: ["loam", "sandy", "humus"],
    // Area, labour and output are game calibrations, as for other orchards.
    maximumLandShare: 0.35,
    areaHectaresPerPerson: 0.025,
    laborDaysPerHectare: 20,
    yieldLotsPerHectarePerMonth: 0.025,
    calendar: TEMPERATE_ORCHARD_CALENDAR
  },
  Apples: {
    kind: "orchard",
    temperature: { min: 8, idealMin: 14, idealMax: 27, max: 33 },
    precipitation: { min: 5, idealMin: 7, idealMax: 25, max: 32 },
    soils: ["loam", "humus", "alluvial"],
    maximumLandShare: 0.3,
    areaHectaresPerPerson: 0.02,
    laborDaysPerHectare: 24,
    // About 3 t a hectare a year, half the 6-7.5 t of Herefordshire's standard orchards in 1970
    // (docs/plan/vintage-and-orchard-yield.md).
    yieldLotsPerHectarePerMonth: 0.25,
    calendar: TEMPERATE_ORCHARD_CALENDAR
  },
  Pears: {
    kind: "orchard",
    temperature: { min: 10, idealMin: 20, idealMax: 32, max: 37 },
    precipitation: { min: 4, idealMin: 6, idealMax: 9, max: 21 },
    soils: ["loam", "clay", "alluvial"],
    maximumLandShare: 0.24,
    areaHectaresPerPerson: 0.014,
    laborDaysPerHectare: 22,
    // Kept at the apples' ratio of the earlier values (0.8).
    yieldLotsPerHectarePerMonth: 0.2,
    calendar: TEMPERATE_ORCHARD_CALENDAR
  },
  Plums: {
    kind: "orchard",
    temperature: { min: 6, idealMin: 18, idealMax: 33, max: 36 },
    precipitation: { min: 6, idealMin: 9, idealMax: 15, max: 18 },
    soils: ["loam", "clay", "alluvial"],
    maximumLandShare: 0.2,
    areaHectaresPerPerson: 0.012,
    laborDaysPerHectare: 22,
    yieldLotsPerHectarePerMonth: 0.03,
    calendar: TEMPERATE_ORCHARD_CALENDAR
  },
  Figs: {
    kind: "orchard",
    temperature: { min: 4, idealMin: 16, idealMax: 26, max: 38 },
    precipitation: { min: 3, idealMin: 7, idealMax: 15, max: 27 },
    soils: ["loam", "sandy", "thin", "alluvial"],
    maximumLandShare: 0.22,
    areaHectaresPerPerson: 0.012,
    laborDaysPerHectare: 18,
    yieldLotsPerHectarePerMonth: 0.028,
    calendar: MEDITERRANEAN_ORCHARD_CALENDAR
  },
  Lemons: {
    kind: "orchard",
    temperature: { min: 12, idealMin: 15, idealMax: 28, max: 36 },
    precipitation: { min: 3, idealMin: 10, idealMax: 23, max: 40 },
    soils: ["loam", "sandy", "alluvial"],
    maximumLandShare: 0.18,
    areaHectaresPerPerson: 0.008,
    laborDaysPerHectare: 26,
    yieldLotsPerHectarePerMonth: 0.025,
    calendar: MEDITERRANEAN_ORCHARD_CALENDAR
  },
  Cocoa: {
    kind: "orchard",
    temperature: { min: 18, idealMin: 24, idealMax: 30, max: 36 },
    precipitation: { min: 10, idealMin: 15, idealMax: 30, max: 45 },
    soils: ["loam", "humus", "alluvial"],
    maximumLandShare: 0.12,
    areaHectaresPerPerson: 0.006,
    laborDaysPerHectare: 42,
    yieldLotsPerHectarePerMonth: 0.025,
    calendar: TROPICAL_ORCHARD_CALENDAR
  },
  Coffee: {
    kind: "orchard",
    temperature: { min: 12, idealMin: 18, idealMax: 26, max: 32 },
    precipitation: { min: 8, idealMin: 12, idealMax: 25, max: 40 },
    soils: ["loam", "humus", "alluvial", "thin"],
    maximumLandShare: 0.15,
    areaHectaresPerPerson: 0.008,
    laborDaysPerHectare: 38,
    yieldLotsPerHectarePerMonth: 0.022,
    calendar: TROPICAL_ORCHARD_CALENDAR
  },
  Rubber: {
    kind: "orchard",
    temperature: { min: 20, idealMin: 25, idealMax: 32, max: 38 },
    precipitation: { min: 15, idealMin: 20, idealMax: 35, max: 50 },
    soils: ["loam", "humus", "alluvial"],
    maximumLandShare: 0.08,
    areaHectaresPerPerson: 0.004,
    laborDaysPerHectare: 30,
    yieldLotsPerHectarePerMonth: 0.02,
    calendar: TROPICAL_ORCHARD_CALENDAR
  }
} as const satisfies Record<string, PerennialCropProfile>;

export function getPerennialCropSuitability(
  profile: PerennialCropProfile,
  temperature: number,
  precipitation: number,
  soil: StapleSoilType,
  irrigationSupplement = 0
): number {
  const effectivePrecipitation = precipitation + Math.max(0, irrigationSupplement);
  const soilFactor = profile.soils.includes(soil) ? 1 : 0.55;
  return (
    rangeSuitability(temperature, profile.temperature) *
    rangeSuitability(effectivePrecipitation, profile.precipitation) *
    soilFactor
  );
}

function rangeSuitability(value: number, range: ClimateRange): number {
  if (value <= range.min || value >= range.max) return 0;
  if (value >= range.idealMin && value <= range.idealMax) return 1;
  if (value < range.idealMin) return (value - range.min) / (range.idealMin - range.min);
  return (range.max - value) / (range.max - range.idealMax);
}
