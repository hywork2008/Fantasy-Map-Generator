import {
  getDryFullYieldPrecipitation,
  getStapleCropSuitability,
  getWetPrecipitationSuitability,
  isStapleCropAvailable
} from "@/data/stapleCrops";
import { getRuralFoodCapacity } from "@/extensions/economy/context/agriculture";
import {
  allocateRiverWater,
  CHILD_COHORT_YEARS,
  compileRiverWaterNetwork,
  type RiverWaterAllocation,
  type RiverWithdrawal,
  type WorldContext
} from "@/extensions/hostCore";
import { type CultureType, DEFAULT_CULTURE_TYPE } from "@/extensions/hostTypes";
import { type GrainRation, getGrainRation, getTownRationRatio } from "@/generators/grainRation";
import { commitLandUsePlan, resolveStaticLandUseInputs, usesFantasyForestDefaults } from "@/generators/landUse";
import {
  ANNUAL_SOWN_SHARE,
  BASE_NET_YIELD_KG_PER_SOWN_HECTARE,
  CLEARANCE_LABOUR_DAYS_PER_HECTARE,
  type ClearanceCellInput,
  calculateBuiltAreaHa,
  FIELD_LABOUR_DAYS_PER_HECTARE,
  FIELD_WORK_DAYS_PER_ADULT,
  getFieldLabourFeasibility,
  getYieldScaledLabourMultiplier,
  planSettlementLandUse,
  resolveLandUseProfile,
  requiredFieldAreaHectares as sharedRequiredFieldAreaHectares
} from "@/generators/settlementClearance";
import { pow } from "@/simulation/deterministicMath";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { getMarketSettings } from "@/simulation/marketSettings";
import type { LandUseSnapshot } from "@/types/landUse";
import { getAnnualPrecipitationProxy } from "@/utils/precipitationUnits";
import { getCropClimateBand, getFieldCropping, getRegionalCropShares, hasFieldCropping } from "./cropAcreageShares";
import { FULL_FARM_TOOL_STOCK } from "./farmToolsDemand";
import { computeNaturalFloodRisk } from "./floodHazard";
import { getRuralNeedLots } from "./foodConstants";
import type { Good, SoilType } from "./goods-generator";
import { getRuralGrainDietShare, getWetPastoralDietShare } from "./ruralDiet";
import {
  type AgriculturalClimateReader,
  createAgriculturalClimateReader,
  getColdAnomalyYieldFactor,
  getSeasonalCropPlan,
  readAgriculturalClimate
} from "./seasonalCropClimate";

export {
  ANNUAL_SOWN_SHARE,
  BASE_NET_YIELD_KG_PER_SOWN_HECTARE,
  getYieldScaledLabourMultiplier,
  STAPLE_NEED_KG_PER_PERSON_YEAR
} from "@/generators/settlementClearance";
export const LABOUR_DAYS_PER_HECTARE = FIELD_LABOUR_DAYS_PER_HECTARE;
export const WORKABLE_DAYS_PER_ADULT = FIELD_WORK_DAYS_PER_ADULT;
/** Calendar capacity used by the shared rural labour allocator. */
export const WORKABLE_DAYS_PER_ADULT_PER_MONTH = WORKABLE_DAYS_PER_ADULT / 12;
/**
 * At the harvest and ploughing peaks every able hand worked from dawn to dusk on all but Sundays
 * and holy days — about 24 days, twice an ordinary month (docs/plan/farm-labour-calibration.md §1.2).
 */
export const PEAK_MONTH_WORK_MULTIPLIER = 2;

/** Area-weighted processing share of the cell's crop mix (0 for catalogues without calendars). */
function getCropMixProcessingShare(cropMix: readonly CropMixEntry[] | undefined): number {
  if (!cropMix) return 0;
  return cropMix.reduce((sum, entry) => {
    const stages = entry.good.crop?.calendar?.labourByStage;
    if (!stages) return sum;
    const total = stages.establishment + stages.maintenance + stages.harvestAndProcessing + (stages.processing ?? 0);
    return sum + (total > 0 ? (entry.share * (stages.processing ?? 0)) / total : 0);
  }, 0);
}

/**
 * Field labour a hectare of field takes in a year, before tools and rotation. Crops with days of their own
 * (StapleCropProfile `labourDaysPerHectare`) count every sowing of the year at their own yield; the shared
 * European days are for a hectare with its fallow, and their threshing grows with the yield.
 */
function getFieldLabour(
  mix: readonly CropMixEntry[] | undefined,
  sownShare: number
): { readonly daysPerHectare: number; readonly processingShare: number } {
  if (!hasOwnLabourDays(mix))
    return { daysPerHectare: LABOUR_DAYS_PER_HECTARE, processingShare: getCropMixProcessingShare(mix) };
  const daysPerSownHectare = mix!.reduce((sum, entry) => sum + entry.share * entry.good.crop!.labourDaysPerHectare!, 0);
  return { daysPerHectare: daysPerSownHectare * sownShare, processingShare: 0 };
}

function hasOwnLabourDays(mix: readonly CropMixEntry[] | undefined): boolean {
  return !!mix?.length && mix.every(entry => entry.good.crop?.labourDaysPerHectare !== undefined);
}

/**
 * Work-days one adult can give in each month of a cell's crop calendar: the ordinary month, raised up
 * to PEAK_MONTH_WORK_MULTIPLIER in months whose crop work exceeds the cell's monthly average. The
 * annual requirement (getAnnualRequiredAdults) still holds the year to WORKABLE_DAYS_PER_ADULT.
 */
export function getMonthlyWorkDaysPerAdult(cropDaysByMonth: ArrayLike<number>, offset = 0): number[] {
  let total = 0;
  for (let month = 0; month < 12; month++) total += Math.max(0, cropDaysByMonth[offset + month] ?? 0);
  const mean = total / 12;
  return Array.from({ length: 12 }, (_, month) => {
    const days = Math.max(0, cropDaysByMonth[offset + month] ?? 0);
    const multiplier = mean > 0 ? Math.min(PEAK_MONTH_WORK_MULTIPLIER, Math.max(1, days / mean)) : 1;
    return WORKABLE_DAYS_PER_ADULT_PER_MONTH * multiplier;
  });
}
export const FARM_LABOUR_SAFETY_MARGIN = 1.15;
/**
 * Local consumption plus a modest on-field reserve. This is the *floor* on cultivated area,
 * not the target: remaining farmable adults expand fields up to labour- and land-affordable
 * limits (docs/simulation/population-food-supply.md §4.2).
 */
export const SUBSISTENCE_FIELD_RESERVE = 1.1;
/**
 * Farm tool stock (Market.agTechStock, getFarmToolStock): the share of the iron-edged tools the land needs that the
 * farmers hold, kept by AgTechInvestment.settleAnnual(). FIELD_LABOUR_DAYS_PER_HECTARE is the
 * labour of fields worked with iron tools (Clark, England c.1300), so a full stock leaves it as it
 * is and a short stock adds `farmToolShortfallLabour` times the missing share
 * (docs/plan/iron-distribution.md §5 J-1.4). Short tools cost labour, not yield: the harvest falls
 * only where the extra days exceed the hands (cropLaborCoverage).
 */
/** Labour days a hectare needs with the given farm tool stock (0..1). */
export function getFarmToolLabourMultiplier(farmToolStock: number): number {
  const shortfall = 1 - Math.min(FULL_FARM_TOOL_STOCK, Math.max(0, farmToolStock));
  return 1 + Math.max(0, getMarketSettings().farmToolShortfallLabour) * shortfall;
}

/**
 * @deprecated Legacy ha/population-point coefficient. Current footprints use real people
 * and calculateBuiltAreaHa; retained only for external import compatibility.
 */
export const URBAN_AREA_HECTARES_PER_POPULATION_POINT = 0.02;

/**
 * State-funded public agricultural infrastructure (roads, irrigation), driven by
 * AgTechInvestment.settleAnnual()'s state-level settlement. See docs/plan/rural-agtech-investment.md §6.1.
 * Yield-only, with no labour term — infrastructure
 * helps crops grow but doesn't reduce any individual farmer's labor.
 */
export const STATE_YIELD_BONUS_MAX = 0.15;
/** Maximum crop-yield gain from replacing fallow with a clover-and-fodder course. */
export const FOUR_COURSE_YIELD_BONUS_MAX = 0.12;
/** Better fodder and a planned rotation reduce labour for the staple-field share. */
export const FOUR_COURSE_LABOR_SAVINGS_MAX = 0.08;
/**
 * Rural Phosphate Fertilizer adoption bonus, driven by FertilizerInvestment.settleAnnual().
 * Yield-only, no labor-savings term — chemical fertilizer raises output per hectare, it doesn't
 * reduce the labour a farmer spends working the field. calibration TBD, between FOUR_COURSE
 * (0.12, free/practice-based) and NITROGEN_FERTILIZER_YIELD_BONUS_MAX (0.3). See
 * docs/plan/phosphate-fertilizer-vertical-slice.md §3.9.
 */
export const PHOSPHATE_FERTILIZER_YIELD_BONUS_MAX = 0.2;
/**
 * Rural Nitrogen Fertilizer adoption bonus, driven by NitrogenFertilizerInvestment.settleAnnual().
 * Larger than PHOSPHATE_FERTILIZER_YIELD_BONUS_MAX(0.2) — nitrogen is the primary yield-limiting nutrient historically addressed by Haber-Bosch.
 * Yield-only, same reasoning as PHOSPHATE_FERTILIZER_YIELD_BONUS_MAX. calibration TBD.
 * See docs/plan/synthetic-ammonia-vertical-slice.md §3.8.
 */
export const NITROGEN_FERTILIZER_YIELD_BONUS_MAX = 0.3;
/**
 * Potash (wood-ash-derived potassium carbonate) applied to fields as a market-purchased soil
 * amendment, driven by PotashFertilizerInvestment.settleAnnual(). Distinct from the ambient
 * household-scale ash return already implicit in BASE_NET_YIELD_KG_PER_SOWN_HECTARE. Potassium
 * mainly affects crop quality/disease resistance/water regulation rather than the
 * nitrogen-limited fallow cycle (see FOUR_COURSE_FALLOW_REDUCTION_MAX/
 * NITROGEN_FERTILIZER_FALLOW_REDUCTION_MAX below), so this stays yield-only and does not feed
 * calculateEffectiveSownShare(). Set below FOUR_COURSE_YIELD_BONUS_MAX(0.12) — the
 * pre-industrial, low-K-concentration (~3-7% K2O by mass) wood-ash source is smaller than either
 * the industrial fertilizers or a free adopted practice. calibration TBD. See
 * docs/plan/fallow-reduction-fertilizer-rotation.md §4.
 */
export const POTASH_FERTILIZER_YIELD_BONUS_MAX = 0.08;
/**
 * Ceiling on the fraction of cultivable land actively cropped in a given year. Even with full
 * rotation and chemical fertilizer, field margins, drainage, crop-calendar gaps, and equipment
 * access keep a residual share below 100% — this is not a claim that fallow fully disappears,
 * only that it shrinks toward a modern-agriculture floor. calibration TBD. See
 * docs/plan/fallow-reduction-fertilizer-rotation.md §3.2.
 */
export const EFFECTIVE_SOWN_SHARE_CEILING = 0.92;
/**
 * Norfolk-style four-course rotation replaces bare fallow with a fodder/legume course, so most
 * of the historical fallow gap closes on rotation alone, before any chemical input exists.
 * Smaller than NITROGEN_FERTILIZER_FALLOW_REDUCTION_MAX because it still relies on a course
 * being spent on non-staple fodder rather than staple crop. calibration TBD.
 */
export const FOUR_COURSE_FALLOW_REDUCTION_MAX = 0.1;
/**
 * Synthetic nitrogen replaces the biological nitrogen-fixation that fallow/legume rotation
 * exists to provide, so nitrogen fertilizer — not phosphate or potash — substitutes for the rest
 * of the fallow requirement. Phosphate's and potassium's historical roles were yield/quality
 * boosts unrelated to the soil nitrogen cycle, so PHOSPHATE_FERTILIZER_YIELD_BONUS_MAX and
 * POTASH_FERTILIZER_YIELD_BONUS_MAX stay yield-only and do not feed this lever. calibration TBD,
 * same order as FOUR_COURSE_FALLOW_REDUCTION_MAX.
 */
export const NITROGEN_FERTILIZER_FALLOW_REDUCTION_MAX = 0.15;
/** One course in the four-year plan is represented as a clover ley. */
export const FOUR_COURSE_CLOVER_LEY_SHARE = 0.25;
/** Extra organic-fertility recovery supplied by the clover ley and its livestock cycle. */
export const FOUR_COURSE_SOIL_RESTORATION_BONUS = 0.015;
/** Relative annual water supplied by one generated river-flux unit. Calibration is intentionally map-relative. */
export const IRRIGATION_ANNUAL_WATER_PER_FLUX = 30;
export const RIVER_ENVIRONMENTAL_FLOW_RESERVE = 0.55;
/**
 * calibration TBD — same order of magnitude as the salinity yield penalty below. Worst case (a
 * fully unprotected cell at maximum natural flood hazard) loses this share of yield every year as
 * a continuous background drag, not a discrete flood event. Dam/Levee/AgTechInvestment all raise
 * floodProtectionByCell and shrink this drag toward 0. See docs/plan/river-levee-and-flood-damage.md §3.4.
 */
export const FLOOD_YIELD_DAMAGE_SEVERITY = 0.35;
const MIN_SOIL_FERTILITY = 0.55;
const MAX_SOIL_FERTILITY = 1.1;

export interface CropMixEntry {
  readonly irrigated?: boolean;
  readonly good: Good;
  readonly share: number;
  readonly suitability: number;
}

export interface AgriculturalConditions {
  /** Real monthly climate, prepared once per agricultural pass; injectable for offline calibration. */
  readonly climateByCell?: AgriculturalClimateReader;
  /** Production reads the already allocated water for each maintained field. */
  readonly irrigationAtCell?: (cellId: number) => { irrigated: boolean; supplement: number; fraction?: number };
  /** Prepared by the economy adapter, in hectares and real labour days. */
  readonly landUseByCell?: Record<number, Partial<ClearanceCellInput>>;
  /** Market town cell serving each cell, for staple demand that cannot be met within a cell's reach. */
  readonly marketCenterCellByCell?: ArrayLike<number>;
  /** Staple crops available to the world. Omit for legacy/test callers' generic-Grain behavior. */
  readonly cropGoods?: readonly Good[];
  /** Persistent, cell-local soil organic fertility; 1 is the three-field baseline. */
  readonly soilFertilityByCell?: Float32Array;
  /** Persistent salt loading from irrigation; 0 is clean soil, 1 is severely saline. */
  readonly irrigationSalinityByCell?: Float32Array;
  /** State technology adoption resolved to cells by DevelopmentPotential. */
  readonly fourCourseRotationByCell?: Float32Array;
  /** 0..1 command-area and canal-maintenance development. */
  readonly irrigationDevelopmentByCell?: Float32Array;
  /** 0..1 share of diverted water that reaches fields. */
  readonly irrigationConveyanceEfficiencyByCell?: Float32Array;
  /** Separate from irrigation: controls salt leaching and waterlogging only. */
  readonly fieldDrainageByCell?: Float32Array;
  /**
   * 0..1 flood-control investment level (Dam/Levee/AgTechInvestment water works) that discounts
   * the background flood-hazard yield drag in calculateClimateYield(). See §3.4 of
   * docs/plan/river-levee-and-flood-damage.md.
   */
  readonly floodProtectionByCell?: Float32Array;
  /**
   * Market-purchased Phosphate Fertilizer adoption coverage, resolved to cells by
   * DevelopmentPotential from Market.fertilizerStock — same shape as fourCourseRotationByCell.
   * See docs/plan/phosphate-fertilizer-vertical-slice.md §3.8-3.9.
   */
  readonly fertilizerStockByCell?: Float32Array;
  /**
   * Market-purchased Nitrogen Fertilizer adoption coverage, resolved to cells by
   * DevelopmentPotential from Market.nitrogenFertilizerStock — same shape as fertilizerStockByCell.
   * See docs/plan/synthetic-ammonia-vertical-slice.md §3.7-3.8.
   */
  readonly nitrogenFertilizerStockByCell?: Float32Array;
  /**
   * Market-purchased Potash adoption coverage, resolved to cells by DevelopmentPotential from
   * Market.potashFertilizerStock — same shape as fertilizerStockByCell/nitrogenFertilizerStockByCell.
   * See docs/plan/fallow-reduction-fertilizer-rotation.md §4.
   */
  readonly potashFertilizerStockByCell?: Float32Array;
  /** Resolved once per agricultural pass; callers may provide a cached annual result. */
  readonly irrigation?: RiverIrrigationResults;
}

export interface RiverIrrigationResults {
  readonly irrigatedAreaHa: Float32Array;
  /** Rainfall-equivalent water delivered over the irrigated portion of a cell. */
  readonly irrigationSupplement: Float32Array;
  readonly irrigationDeliveredWater: Float32Array;
  readonly irrigationWaterStress: Float32Array;
  readonly residualFlowByCell: Float32Array;
  readonly allocation: RiverWaterAllocation;
}

export interface AgriculturalLandProfile {
  /** Maximum area that can become cropland under current terrain and biome constraints, in ha. */
  readonly cultivableArea: Float32Array;
  /** Climate- and globally-calibrated net grain yield, kg per sown ha. */
  readonly yieldPerArea: Float32Array;
  /** Food output with all cultivable land under crop, in the existing annual food unit. */
  readonly foodPotential: Float32Array;
  /** Rural people supportable without imports, expressed in rural population points. */
  readonly ruralFoodCapacity: Float32Array;
  /** Milk-and-meat diet share where rain is too heavy for grain (ruralDiet.ts getWetPastoralDietShare). */
  readonly wetPastoralDietShare: Float32Array;
  /**
   * `ruralFoodCapacity` limited to the fields the residents can work with their own labour
   * (getFieldLabourFeasibility); the agricultural part of the rural settlement capacity.
   */
  readonly labourLimitedFoodCapacity: Float32Array;
  /** Current planted and maintained field area, in ha. */
  readonly cultivatedArea: Float32Array;
  /** Flowering clover-ley area within cultivated land, in ha; future apiaries can use it as a nectar source. */
  readonly floweringForageArea: Float32Array;
  /** Adult rural labour required for the current field area, in rural population points. */
  readonly farmLaborRequired: Float32Array;
  /** Current staple-field work requirement, indexed as `cellId * 12 + month`, in real work-days. */
  readonly cropLaborDaysByMonth: Float32Array;
  /** Bare-subsistence staple-field work requirement, indexed as `cellId * 12 + month`, in real work-days. */
  readonly minimumCropLaborDaysByMonth: Float32Array;
  /** Adults that can leave after farm labour's safety margin, in rural population points. */
  readonly migratableAdults: Float32Array;
  /**
   * Adults reserved *before* extra fields were sized (this year's child→adult outflow).
   * The occupation allocator must not spend this cohort
   * on harvest peaks or mutual aid.
   */
  readonly reservedLaborExport: Float32Array;
  /**
   * Adults beyond what the cell's *minimum* food plan (local consumption only; committed
   * exports are not yet tracked) needs to keep farming, in rural population points. Looser
   * than `migratableAdults` when the cell cultivates a reserve beyond bare subsistence.
   * See docs/plan/megacity-food-import-economy.md §4.1 `ruralReleasePressure`.
   */
  readonly ruralReleasePressure: Float32Array;
  readonly irrigation: RiverIrrigationResults;
}

/**
 * Standard maps reserve fields for the burg population in the same cell as well as rural
 * residents. Megacity mode alone relaxes this local self-sufficiency rule so Food Ledger imports
 * can sustain a city whose own cell has no Grain production.
 */
export interface AgriculturalDemandOptions {
  readonly preserveLegacyStock?: boolean;
  readonly year?: number;
  readonly annual?: boolean;
  readonly includeUrbanFoodDemand?: boolean;
  /**
   * The world-birth plan: fields the settled people cleared in the world's past, sized to their need
   * with no yearly clearance limit (docs/plan/start-provisioning.md §4.2).
   */
  readonly worldBirth?: boolean;
}

/**
 * Calculates agriculture independently of `cells.capacity` on a per-cell basis.
 * It never reads population or carrying capacity while deriving environmental
 * production potential; those values are consumed only by current cultivation.
 *
 * `agTechStockByCell` is an optional per-cell resolution of Market.agTechStock (the farm tool
 * stock), and `stateProductivityByCell` of stateAgriculturalProductivity (the caller broadcasts each
 * market's/state's stock to its cells via marketCellColumn/cells.state — this function stays
 * unaware of Markets and States, matching its existing population-independent design). An omitted
 * tool stock is full and an omitted state stock is 0, so callers without AgTechInvestment wired up
 * (tests, legacy call sites) get the calibrated field labour. See docs/plan/rural-agtech-investment.md §3.4, §6.1.
 */
export function calculateAgriculturalLandProfile(
  world: Readonly<WorldContext>,
  agTechStockByCell?: Float32Array,
  stateProductivityByCell?: Float32Array,
  demandOptions: AgriculturalDemandOptions = {},
  conditions: AgriculturalConditions = {}
): AgriculturalLandProfile {
  conditions = {
    ...conditions,
    climateByCell: conditions.climateByCell ?? createAgriculturalClimateReader(world, demandOptions.year)
  };
  const ration = getGrainRation();
  const cells = world.pack.cells;
  const count = cells?.i?.length ?? 0;
  const cultivableArea = new Float32Array(count);
  const yieldPerArea = new Float32Array(count);
  const foodPotential = new Float32Array(count);
  const ruralFoodCapacity = new Float32Array(count);
  const wetPastoralDietShare = new Float32Array(count);
  const labourLimitedFoodCapacity = new Float32Array(count);
  const cultivatedArea = new Float32Array(count);
  const floweringForageArea = new Float32Array(count);
  const farmLaborRequired = new Float32Array(count);
  const cropLaborDaysByMonth = new Float32Array(count * 12);
  const minimumCropLaborDaysByMonth = new Float32Array(count * 12);
  const migratableAdults = new Float32Array(count);
  const reservedLaborExport = new Float32Array(count);
  const ruralReleasePressure = new Float32Array(count);
  const emptyIrrigation = createEmptyRiverIrrigationResults(count);
  if (!count) {
    return {
      cultivableArea,
      yieldPerArea,
      foodPotential,
      ruralFoodCapacity,
      wetPastoralDietShare,
      labourLimitedFoodCapacity,
      cultivatedArea,
      floweringForageArea,
      farmLaborRequired,
      cropLaborDaysByMonth,
      minimumCropLaborDaysByMonth,
      migratableAdults,
      reservedLaborExport,
      ruralReleasePressure,
      irrigation: emptyIrrigation
    };
  }

  const populationRate = Math.max(1, world.populationRate || 1);

  for (const cellId of cells.i) {
    const area = calculateCultivableAreaHectares(world, cellId);
    cultivableArea[cellId] = area;
  }

  const irrigation =
    conditions.irrigation ??
    calculateRiverIrrigationResults(
      world,
      conditions.cropGoods ?? [],
      cultivableArea,
      conditions.irrigationDevelopmentByCell,
      conditions.irrigationConveyanceEfficiencyByCell,
      conditions.climateByCell
    );

  for (const cellId of cells.i) {
    const area = cultivableArea[cellId];
    if (area <= 0) continue;

    const farmToolLabour = getFarmToolLabourMultiplier(agTechStockByCell?.[cellId] ?? FULL_FARM_TOOL_STOCK);
    const stateProductivity = stateProductivityByCell?.[cellId] ?? 0;
    const fourCourseRotation = conditions.fourCourseRotationByCell?.[cellId] ?? 0;
    const effectiveSownShare = calculateEffectiveSownShare(world, { ...conditions, irrigation }, cellId);

    const yieldKgPerHa = calculateYieldKgPerHectare(
      world,
      cellId,
      stateProductivity,
      { ...conditions, irrigation },
      area
    );
    yieldPerArea[cellId] = yieldKgPerHa;

    const supported = supportedPeople(area, yieldKgPerHa, effectiveSownShare, ration);
    ruralFoodCapacity[cellId] = supported / populationRate;
    foodPotential[cellId] = supported * getRuralNeedLots(ration);

    const cropMix = conditions.cropGoods
      ? getCropMix(world, cellId, conditions.cropGoods, { ...conditions, irrigation })
      : undefined;
    const { daysPerHectare, processingShare } = getFieldLabour(cropMix, effectiveSownShare);
    const effectiveLaborDaysPerHectare = daysPerHectare * farmToolLabour;
    if (cropMix?.length) {
      const precipitation = getAnnualPrecipitationProxy(world.grid?.cells ?? {}, cells.g?.[cellId] ?? cellId) ?? 0;
      wetPastoralDietShare[cellId] = getWetPastoralDietShare(
        cropMix.reduce(
          (sum, entry) =>
            sum + entry.share * getWetPrecipitationSuitability(precipitation, entry.good.crop!.precipitation),
          0
        )
      );
    }
    const currentPeople = getCellFoodDemandPeople(
      world,
      cellId,
      populationRate,
      demandOptions.includeUrbanFoodDemand !== false,
      getTownRationRatio(ration),
      getRuralGrainDietShare(
        {
          subsistenceNonAgriculturalCapacity: cells.subsistenceNonAgriculturalCapacity,
          wetPastoralDietShare,
          herdDietShare: cells.herdDietShare
        },
        cellId,
        ruralFoodCapacity
      )
    );
    const requiredArea = requiredFieldAreaHectares(currentPeople, yieldKgPerHa, effectiveSownShare, ration);
    const ruralAdults = Math.max(0, cells.maleAdults?.[cellId] ?? 0) + Math.max(0, cells.femaleAdults?.[cellId] ?? 0);
    const reservedLaborExportPoints = getReservedLaborExportPoints(cells, cellId);
    const fourCourseLaborMultiplier = 1 - FOUR_COURSE_LABOR_SAVINGS_MAX * fourCourseRotation;
    const cycles = cropMix
      ? cropMix.reduce(
          (sum, entry) =>
            sum +
            entry.share *
              (entry.good.crop?.calendar
                ? getSeasonalCropPlan(
                    entry.good.crop.calendar,
                    conditions.climateByCell!(cellId),
                    entry.irrigated ?? (irrigation.irrigatedAreaHa[cellId] ?? 0) > 0
                  ).calendar.cropCycles
                : 1),
          0
        )
      : 1;
    const annualLaborDaysPerHectare =
      effectiveLaborDaysPerHectare *
      fourCourseLaborMultiplier *
      Math.max(1, cycles) *
      getYieldScaledLabourMultiplier(yieldKgPerHa, processingShare);
    labourLimitedFoodCapacity[cellId] =
      ruralFoodCapacity[cellId] *
      getFieldLabourFeasibility(yieldKgPerHa, {
        ration,
        sownShare: effectiveSownShare,
        labourDaysPerHectare: effectiveLaborDaysPerHectare * fourCourseLaborMultiplier * Math.max(1, cycles),
        processingShare
      });
    const subsistenceArea = Math.min(area, requiredArea * SUBSISTENCE_FIELD_RESERVE);
    // Staple fields for the village only; spare adults herd and craft (wet-region-pastoral-economy.md §2.3).
    const currentArea =
      yieldKgPerHa > 0 ? Math.min(area, world.pack.landUse?.cells[cellId]?.allocatedAreaHa ?? subsistenceArea) : 0;
    cultivatedArea[cellId] = currentArea;
    floweringForageArea[cellId] =
      currentArea * FOUR_COURSE_CLOVER_LEY_SHARE * fourCourseRotation * getCloverSuitability(world, cellId);
    const currentMonthlyLaborDays = getCropMonthlyLabourDays(
      world,
      cellId,
      conditions,
      irrigation.irrigatedAreaHa[cellId] ?? 0,
      currentArea * annualLaborDaysPerHectare
    );
    const minimumMonthlyLaborDays = getCropMonthlyLabourDays(
      world,
      cellId,
      conditions,
      irrigation.irrigatedAreaHa[cellId] ?? 0,
      requiredArea * annualLaborDaysPerHectare
    );
    cropLaborDaysByMonth.set(currentMonthlyLaborDays, cellId * 12);
    minimumCropLaborDaysByMonth.set(minimumMonthlyLaborDays, cellId * 12);
    // Year-round resident farmers, not the harvest-month peak. Peak labour is a seasonal
    // shortage for mutual aid; counting it here made employment swing from ~0% (no
    // matching crop calendar) to well over 100% (concentrated harvest).
    const requiredAdults = getAnnualRequiredAdults(currentMonthlyLaborDays);
    const requiredAdultPoints = requiredAdults / populationRate;
    farmLaborRequired[cellId] = requiredAdultPoints;
    reservedLaborExport[cellId] = reservedLaborExportPoints;
    // Labour reserved before extra fields were sized stays migratable — extra planting
    // must not cancel the urban-bound outflow cohort.
    migratableAdults[cellId] = Math.max(
      reservedLaborExportPoints,
      ruralAdults - requiredAdultPoints * FARM_LABOUR_SAFETY_MARGIN
    );

    // minimumFood = localConsumption + committedExport; committedExport isn't tracked yet (0),
    // so this uses the bare pre-buffer requiredArea rather than the reserve-buffered currentArea.
    const minimumFarmAdults = getAnnualRequiredAdults(minimumMonthlyLaborDays);
    const minimumFarmAdultPoints = minimumFarmAdults / populationRate;
    ruralReleasePressure[cellId] = Math.max(0, ruralAdults - minimumFarmAdultPoints * FARM_LABOUR_SAFETY_MARGIN);
  }

  return {
    cultivableArea,
    yieldPerArea,
    foodPotential,
    ruralFoodCapacity,
    wetPastoralDietShare,
    labourLimitedFoodCapacity,
    cultivatedArea,
    floweringForageArea,
    farmLaborRequired,
    cropLaborDaysByMonth,
    minimumCropLaborDaysByMonth,
    migratableAdults,
    reservedLaborExport,
    ruralReleasePressure,
    irrigation
  };
}

export function requiredFieldAreaHectares(
  people: number,
  yieldKgPerHa: number,
  sownShare: number = ANNUAL_SOWN_SHARE,
  ration: GrainRation = getGrainRation()
): number {
  // Compatibility: unavailable production is diagnosed in the shared planner.
  const area = sharedRequiredFieldAreaHectares(people, yieldKgPerHa, sownShare, ration);
  return Number.isFinite(area) ? area : 0;
}

/** Children→adult arrivals this year, in rural population points. */
export function getReservedAdultOutflowPoints(cells: WorldContext["pack"]["cells"], cellId: number): number {
  return Math.max(0, cells.children?.[cellId] ?? 0) / CHILD_COHORT_YEARS;
}

/**
 * Adults that must not be absorbed into extra ploughing: this year's child→adult outflow, the
 * cohort ruralLaborRelease.ts may send to the towns. Megacity used to keep a further 32% of adults
 * off the plough, but the release never draws more than this outflow, so that reserve sat idle in
 * the village and did not cut the fields either (docs/plan/rural-food-labor-audit.md, problem B).
 */
export function getReservedLaborExportPoints(cells: WorldContext["pack"]["cells"], cellId: number): number {
  return getReservedAdultOutflowPoints(cells, cellId);
}

/**
 * Hectares the remaining farmable adults can tend after the 15% safety margin.
 * Uses the annual (year-round resident) capacity, not the harvest-month peak —
 * harvest spikes are filled by household help and neighbour mutual aid.
 */
export function getLaborAffordableAreaHectares(
  farmableAdultPoints: number,
  populationRate: number,
  annualLaborDaysPerHectare: number,
  cultivableArea: number
): number {
  if (farmableAdultPoints <= 0 || annualLaborDaysPerHectare <= 0 || cultivableArea <= 0) return 0;
  return Math.min(
    cultivableArea,
    (farmableAdultPoints * Math.max(1, populationRate) * WORKABLE_DAYS_PER_ADULT) /
      (annualLaborDaysPerHectare * FARM_LABOUR_SAFETY_MARGIN)
  );
}

/**
 * Opens enough forest for each cell's resident population to maintain its initial (or newly
 * increased) grain field requirement. This is the only path from population demand to permanent
 * clearing: Wood production harvests the same stock, but does not itself create a field target.
 *
 * The map starts after this historical clearing has already happened, so the removed timber is not
 * inserted into an economy market inventory. Later annual calls make additional clearing as local
 * population grows. Standard maps include the burg population in this local field target;
 * Megacity mode is the only explicit opt-out and relies on the Food Ledger/import network instead.
 */
export function reconcileForestClearanceForAgriculture(
  world: WorldContext,
  agTechStockByCell?: Float32Array,
  stateProductivityByCell?: Float32Array,
  demandOptions: AgriculturalDemandOptions = {},
  conditions: AgriculturalConditions = {}
): boolean {
  conditions = {
    ...conditions,
    climateByCell: conditions.climateByCell ?? createAgriculturalClimateReader(world, demandOptions.year)
  };
  const ration = getGrainRation();
  const cells = world.pack.cells;
  const previous = world.pack.landUse;
  const year = demandOptions.year ?? previous?.year ?? 0;
  // Extension reload / OFF-ON toggles preserve the published revision.
  if (previous && (demandOptions.annual !== true || (previous.year === year && !previous.needsAnnualReconciliation)))
    return false;
  const populationRate = Math.max(1, world.populationRate || 1);
  const staticInputs = new Map(resolveStaticLandUseInputs(world).map(i => [i.id, i]));
  const inputs: ClearanceCellInput[] = [];
  for (const cellId of cells.i) {
    const constraints = getCroplandConstraints(world, cellId) ?? {
      physicalHectares: calculatePhysicalAreaHectares(world, cellId),
      terrainAndBiomeCeiling: 0,
      biomeTags: world.biomesData.tags?.[cells.biomeCode[cellId]] ?? []
    };
    if (constraints.physicalHectares <= 0) continue;
    const yieldKgPerHa = calculateYieldKgPerHectare(world, cellId, stateProductivityByCell?.[cellId] ?? 0, conditions);
    const ruralAdults = Math.max(0, cells.maleAdults?.[cellId] ?? 0) + Math.max(0, cells.femaleAdults?.[cellId] ?? 0);
    const farmableAdults = Math.max(0, ruralAdults - getReservedLaborExportPoints(cells, cellId));
    const fourCourseRotation = conditions.fourCourseRotationByCell?.[cellId] ?? 0;
    const annualSownShare = calculateEffectiveSownShare(world, conditions, cellId);
    const { daysPerHectare, processingShare } = getFieldLabour(
      conditions.cropGoods ? getCropMix(world, cellId, conditions.cropGoods, conditions) : undefined,
      annualSownShare
    );
    const laborDays =
      daysPerHectare *
      getFarmToolLabourMultiplier(agTechStockByCell?.[cellId] ?? FULL_FARM_TOOL_STOCK) *
      (1 - FOUR_COURSE_LABOR_SAVINGS_MAX * fourCourseRotation) *
      getYieldScaledLabourMultiplier(yieldKgPerHa, processingShare);
    const laborArea =
      yieldKgPerHa > 0
        ? getLaborAffordableAreaHectares(farmableAdults, populationRate, laborDays, constraints.terrainAndBiomeCeiling)
        : 0;
    const burg = world.pack.burgs?.[cells.burg?.[cellId] ?? 0];
    const culture = world.pack.cultures?.[cells.culture?.[cellId] ?? 0];
    const ruralPeople = Math.max(0, cells.pop[cellId] ?? 0) * populationRate;
    const urbanPeople =
      burg && !burg.removed
        ? Math.max(0, burg.population ?? 0) * populationRate * Math.max(0, world.urbanization ?? 1)
        : 0;
    const profile = resolveLandUseProfile({
      explicit: burg?.landUseProfile,
      cultural: culture?.landUseProfile,
      raceKey: culture?.raceKey,
      fantasy: usesFantasyForestDefaults(world)
    });
    const staticInput = staticInputs.get(cellId);
    const overrides = conditions.landUseByCell?.[cellId];
    // Herding, fishing and wet-land households eat less grain, so their fields are sized for the
    // grain part of their diet only (ruralDiet.ts). Embedded profiles keep their own unset share.
    const fedPeople = ruralPeople + (demandOptions.includeUrbanFoodDemand === false ? 0 : urbanPeople);
    const grainShare = getRuralGrainDietShare(cells, cellId, getRuralFoodCapacity());
    // Town eaters count at their ration against the country one (grain-ration-1300.md §3.1).
    const townRatio = getTownRationRatio(ration);
    const localStapleShare =
      profile !== "embedded" && fedPeople > 0 && (grainShare < 1 || townRatio !== 1)
        ? ((overrides?.localStapleShare ?? staticInput?.localStapleShare ?? 1) *
            (townRatio === 1
              ? ruralPeople * grainShare + fedPeople - ruralPeople
              : ruralPeople * grainShare + (fedPeople - ruralPeople) * townRatio)) /
          fedPeople
        : (overrides?.localStapleShare ?? staticInput?.localStapleShare);
    inputs.push({
      ...staticInputs.get(cellId),
      ...conditions.landUseByCell?.[cellId],
      id: cellId,
      anchor: cells.p?.[cellId] ?? [0, 0],
      physicalLandAreaHa: constraints.physicalHectares,
      forestCover: getForestCapacityForCell(cells, cellId, constraints.biomeTags),
      ruralPeople,
      urbanPeople,
      profile,
      localStapleShare,
      cultivableAreaHa:
        constraints.biomeTags.includes("wetland") && !((conditions.fieldDrainageByCell?.[cellId] ?? 0) > 0)
          ? constraints.terrainAndBiomeCeiling * UNDRAINED_WETLAND_ARABLE_SHARE
          : constraints.terrainAndBiomeCeiling,
      yieldKgPerSownHa: yieldKgPerHa,
      annualSownShare,
      laborAffordableAreaHa: laborArea,
      subsistenceReserve: SUBSISTENCE_FIELD_RESERVE,
      includeUrbanFoodDemand: demandOptions.includeUrbanFoodDemand,
      workforce: {
        ...staticInputs.get(cellId)!.workforce!,
        adultPeople: farmableAdults * populationRate,
        maintenanceDaysPerHa: laborDays * FARM_LABOUR_SAFETY_MARGIN,
        otherOccupationDays:
          conditions.landUseByCell?.[cellId]?.workforce?.otherOccupationDays ??
          staticInputs.get(cellId)!.workforce!.otherOccupationDays
      },
      newClearanceAreaHa: Math.min(
        Math.max(
          0,
          farmableAdults * populationRate * WORKABLE_DAYS_PER_ADULT -
            (previous?.cells[cellId]?.allocatedAreaHa ?? 0) * laborDays * FARM_LABOUR_SAFETY_MARGIN
        ) / CLEARANCE_LABOUR_DAYS_PER_HECTARE,
        constraints.physicalHectares * 0.02
      ),
      neighbors: cells.c?.[cellId]?.filter(n => cells.state?.[n] === cells.state?.[cellId]),
      diagnostics: [...(staticInputs.get(cellId)?.diagnostics ?? []), "estimated-clearance-labour"]
    });
  }
  // The world's past is not bound by one year's clearance; later years grow from these fields.
  const clearanceBase = demandOptions.worldBirth ? undefined : previous;
  routeUnreachableStapleDemandToMarkets(inputs, conditions.marketCenterCellByCell, clearanceBase, ration);
  const plan = planSettlementLandUse(inputs, {
    ration,
    seed: world.seed ?? "legacy",
    year,
    provenance: "authoritative",
    previous,
    annual: demandOptions.annual === true && !!clearanceBase
  });
  if (demandOptions.preserveLegacyStock)
    for (const budget of Object.values(plan.cells)) budget.diagnostics.push("legacy-timber-stock-preserved");
  return commitLandUsePlan(world, plan, {
    preserveStock: demandOptions.preserveLegacyStock,
    annual: demandOptions.annual
  });
}

/**
 * Rural cells reach fields only within their own short transport limit, often less than one
 * neighbouring cell on coarse maps. Households beyond that reach buy grain in their market town,
 * so the part of their demand their own reachable cropland cannot feed is planned at the market
 * town, whose wider catchment reaches the grain-growing cells (E1-6, §7.44). Without this, wetland
 * villages had fields nowhere and grain growers planted only for themselves.
 */
function routeUnreachableStapleDemandToMarkets(
  inputs: ClearanceCellInput[],
  marketCenterCellByCell: ArrayLike<number> | undefined,
  previous: Readonly<LandUseSnapshot> | undefined,
  ration: GrainRation
): void {
  if (!marketCenterCellByCell) return;
  const byId = new Map(inputs.map(input => [input.id, input]));
  // This year's fields can only grow by the clearance the cell can do; potential land is not food.
  const reachableFieldHa = (input: ClearanceCellInput) => {
    const fields =
      previous?.cells[input.id]?.patches.filter(p => p.kind === "cultivation").reduce((s, p) => s + p.areaHa, 0) ??
      input.cultivableAreaHa;
    return Math.min(Math.max(0, input.cultivableAreaHa), fields + Math.max(0, input.newClearanceAreaHa ?? 0));
  };
  const supportedPeople = (input: ClearanceCellInput) =>
    input.yieldKgPerSownHa > 0
      ? (reachableFieldHa(input) * (input.annualSownShare ?? ANNUAL_SOWN_SHARE) * input.yieldKgPerSownHa) /
        ration.ruralNeedKg /
        (input.subsistenceReserve ?? SUBSISTENCE_FIELD_RESERVE)
      : 0;
  for (const input of inputs) {
    const center = byId.get(marketCenterCellByCell[input.id] ?? -1);
    if (!center || center.id === input.id) continue;
    const people =
      Math.max(0, input.ruralPeople) +
      (input.includeUrbanFoodDemand === false ? 0 : Math.max(0, input.urbanPeople)) -
      Math.max(0, input.importedStaplePeople ?? 0);
    const reachable = [input, ...(input.neighbors ?? []).map(id => byId.get(id))].filter(
      (cell): cell is ClearanceCellInput =>
        !!cell &&
        (cell.id === input.id ||
          (input.access ?? []).some(
            edge => edge.cellId === cell.id && edge.allowed !== false && edge.cost <= (input.maxTransportCost ?? 30)
          ))
    );
    const deficit = Math.max(
      0,
      people * (input.localStapleShare ?? 1) - reachable.reduce((s, c) => s + supportedPeople(c), 0)
    );
    if (!(deficit > 0)) continue;
    input.importedStaplePeople = Math.max(0, input.importedStaplePeople ?? 0) + deficit;
    center.marketStaplePeople = Math.max(0, center.marketStaplePeople ?? 0) + deficit;
  }
  // A market town buys from its whole region; members beyond its road catchment rank last.
  const membersByCenter = new Map<number, number[]>();
  for (const input of inputs) {
    const centerId = marketCenterCellByCell[input.id] ?? -1;
    if (centerId >= 0 && centerId !== input.id)
      membersByCenter.set(centerId, [...(membersByCenter.get(centerId) ?? []), input.id]);
  }
  for (const [centerId, members] of membersByCenter) {
    const center = byId.get(centerId);
    if (!center) continue;
    const limit = center.maxTransportCost ?? 30;
    const linked = new Set((center.access ?? []).map(edge => edge.cellId));
    center.access = [
      ...(center.access ?? []),
      ...members.filter(id => !linked.has(id)).map(cellId => ({ cellId, cost: limit }))
    ];
  }
}

function getCellFoodDemandPeople(
  world: Readonly<WorldContext>,
  cellId: number,
  populationRate: number,
  includeUrbanFoodDemand: boolean,
  townRationRatio: number,
  ruralGrainDietShare = 1
): number {
  const cells = world.pack.cells;
  const ruralPeople = Math.max(0, cells.pop[cellId] ?? 0) * populationRate * ruralGrainDietShare;
  if (!includeUrbanFoodDemand) return ruralPeople;

  const burgId = cells.burg?.[cellId] ?? 0;
  const burg = burgId ? world.pack.burgs?.[burgId] : undefined;
  const urbanization = Math.max(0, world.urbanization ?? 1);
  const urbanPeople = burg && !burg.removed ? Math.max(0, burg.population ?? 0) * populationRate * urbanization : 0;
  return ruralPeople + urbanPeople * townRationRatio;
}

/** Country grain eaters (at a grain diet share of 1) the fields feed. */
function supportedPeople(
  cultivableHectares: number,
  yieldKgPerHa: number,
  sownShare: number,
  ration: GrainRation
): number {
  return (cultivableHectares * sownShare * yieldKgPerHa) / ration.ruralNeedKg;
}

/**
 * Raw physical cell area in hectares, independent of habitability/biome/terrain suitability.
 * Exported so faunaPopulation.ts's wildHabitatArea (docs/plan/biome-goods-producer-ecosystem.md
 * §4.2) can subtract cultivatedArea from the same physical footprint calculateCultivableAreaHectares
 * itself starts from, instead of re-deriving a slightly different figure.
 */
export function calculatePhysicalAreaHectares(world: Readonly<WorldContext>, cellId: number): number {
  const cells = world.pack.cells;
  if ((cells.h[cellId] ?? 0) < 20) return 0;
  const rawArea = Math.max(0, cells.area?.[cellId] ?? 0);
  return rawArea * pow(Math.max(0, world.distanceScale || 1), 2) * 100;
}

/**
 * Fraction of a cell's land that's workable given its elevation, independent of what it's being
 * worked for — cropland (below) and husbandry.ts's pasture ceiling both use this same "steeper
 * terrain is harder to farm/graze" curve.
 */
export function calculateTerrainWorkableShare(height: number): number {
  return height <= 50 ? 0.9 : Math.max(0.2, 0.9 - (height - 50) / 90);
}

/**
 * A settlement's own built-up footprint, in hectares — excluded from both cropland/pasture and
 * wildHabitatArea accounting (docs/plan/biome-goods-producer-ecosystem.md §4.2). Exported so
 * faunaPopulation.ts and husbandry.ts share one figure instead of re-deriving it.
 */
export function calculateBurgBuiltAreaHectares(world: Readonly<WorldContext>, cellId: number): number {
  const burgId = world.pack.cells.burg?.[cellId];
  if (!burgId) return 0;
  const burg = world.pack.burgs?.[burgId];
  if (!burg || burg.removed) return 0;
  const people =
    Math.max(0, burg.population ?? 0) * Math.max(1, world.populationRate || 1) * Math.max(0, world.urbanization ?? 1);
  const culture = world.pack.cultures?.[world.pack.cells.culture?.[cellId] ?? 0];
  return calculateBuiltAreaHa(
    people,
    resolveLandUseProfile({
      explicit: burg.landUseProfile,
      cultural: culture?.landUseProfile,
      raceKey: culture?.raceKey,
      fantasy: usesFantasyForestDefaults(world)
    })
  );
}

/**
 * Share of a wetland cell's drained ceiling that can be ploughed before field drainage: islands,
 * silt ridges, levees and fen edges (E1-6, historical-economy plan §7.41). Medieval fenland and
 * floodplain parishes kept arable on such ground before large-scale drainage (Darby 1940, The
 * Medieval Fenland; Hallam 1965 on the Lincolnshire siltlands). Previously 0 left wetland residents
 * with no fields of their own. Model policy, not a measured share.
 */
export const UNDRAINED_WETLAND_ARABLE_SHARE = 0.3;

function calculateCultivableAreaHectares(world: Readonly<WorldContext>, cellId: number): number {
  const cells = world.pack.cells;
  const constraints = getCroplandConstraints(world, cellId);
  if (!constraints) return 0;
  const budget = world.pack.landUse?.cells[cellId];
  if (budget) return Math.min(constraints.terrainAndBiomeCeiling, budget.allocatedAreaHa);
  // Legacy fallback never treats logging scars as newly established fields.
  const forestCapacity = getForestCapacityForCell(cells, cellId, constraints.biomeTags);
  return Math.min(constraints.terrainAndBiomeCeiling, constraints.physicalHectares * (1 - forestCapacity));
}

export function getCroplandConstraints(
  world: Readonly<WorldContext>,
  cellId: number
): {
  readonly physicalHectares: number;
  readonly terrainAndBiomeCeiling: number;
  readonly biomeTags: readonly string[];
} | null {
  const cells = world.pack.cells;
  const physicalHectares = calculatePhysicalAreaHectares(world, cellId);
  if (physicalHectares <= 0) return null;

  const height = cells.h[cellId] ?? 0;
  const biomeCode = cells.biomeCode[cellId] ?? 0;
  const habitability = Math.max(0, world.biomesData.habitability[biomeCode] ?? 0);
  if (habitability <= 0) return null;
  const biomeTags = world.biomesData.tags?.[biomeCode] ?? [];
  const terrainShare = calculateTerrainWorkableShare(height);
  const biomeCeiling = biomeTags.includes("wetland")
    ? 0.35
    : biomeTags.includes("desert")
      ? 0.2
      : biomeTags.includes("mountain")
        ? 0.3
        : biomeTags.includes("grassland") || biomeTags.includes("arable")
          ? 0.8
          : 0.7;
  return {
    physicalHectares,
    terrainAndBiomeCeiling: Math.max(
      0,
      physicalHectares * terrainShare * biomeCeiling - calculateBurgBuiltAreaHectares(world, cellId)
    ),
    biomeTags
  };
}

function getForestCapacityForCell(
  cells: WorldContext["pack"]["cells"],
  cellId: number,
  biomeTags: readonly string[]
): number {
  return Math.max(0, Math.min(1, cells.forestCover?.[cellId] ?? (biomeTags.includes("forest") ? 0.7 : 0)));
}

function calculateYieldKgPerHectare(
  world: Readonly<WorldContext>,
  cellId: number,
  stateProductivity: number,
  conditions: AgriculturalConditions = {},
  cultivableArea?: number
): number {
  const effectiveClimateYield = calculateClimateYield(world, cellId, conditions, cultivableArea);
  return (
    BASE_NET_YIELD_KG_PER_SOWN_HECTARE *
    effectiveClimateYield *
    (1 + STATE_YIELD_BONUS_MAX * stateProductivity) *
    (1 + FOUR_COURSE_YIELD_BONUS_MAX * (conditions.fourCourseRotationByCell?.[cellId] ?? 0)) *
    (1 + PHOSPHATE_FERTILIZER_YIELD_BONUS_MAX * (conditions.fertilizerStockByCell?.[cellId] ?? 0)) *
    (1 + NITROGEN_FERTILIZER_YIELD_BONUS_MAX * (conditions.nitrogenFertilizerStockByCell?.[cellId] ?? 0)) *
    (1 + POTASH_FERTILIZER_YIELD_BONUS_MAX * (conditions.potashFertilizerStockByCell?.[cellId] ?? 0))
  );
}

/**
 * Fraction of cultivable land actively cropped this year. Four-course rotation and nitrogen
 * fertilizer both substitute for the biological nitrogen-fixation that bare fallow/legume
 * rotation exists to provide, so they shrink the fallow share; phosphate and potash address other
 * nutrients and stay yield-only (see POTASH_FERTILIZER_YIELD_BONUS_MAX above). Distinct from
 * soilFertility (advanceAgriculturalSoils()), which tracks *what* is grown on already-cultivated
 * land, not *how much* of the cultivable land is cultivated. See
 * docs/plan/fallow-reduction-fertilizer-rotation.md §3.
 */
export function calculateEffectiveSownShareFromFactors(fourCourseRotation: number, nitrogenFertilizer: number): number {
  return Math.min(
    EFFECTIVE_SOWN_SHARE_CEILING,
    ANNUAL_SOWN_SHARE +
      FOUR_COURSE_FALLOW_REDUCTION_MAX * Math.max(0, Math.min(1, fourCourseRotation)) +
      NITROGEN_FERTILIZER_FALLOW_REDUCTION_MAX * Math.max(0, Math.min(1, nitrogenFertilizer))
  );
}

/**
 * Hectares sown in a year per hectare of field, where the economy region gives its crops by the field
 * (cropAcreageShares.ts `fieldCropping`); undefined where fields lie fallow as in Europe.
 */
export function getFieldSownShare(
  world: Readonly<WorldContext>,
  cellId: number,
  cropGoods: readonly Good[],
  conditions: AgriculturalConditions = {}
): number | undefined {
  if (!hasFieldCropping(getEconomyRegionProfile(world))) return undefined;
  return planCellCrops(world, cellId, cropGoods, conditions).sownShare;
}

function calculateEffectiveSownShare(
  world: Readonly<WorldContext>,
  conditions: AgriculturalConditions,
  cellId: number
): number {
  const fieldSownShare = conditions.cropGoods && getFieldSownShare(world, cellId, conditions.cropGoods, conditions);
  if (fieldSownShare !== undefined) return fieldSownShare;
  const fourCourseRotation = conditions.fourCourseRotationByCell?.[cellId] ?? 0;
  const nitrogenFertilizer = conditions.nitrogenFertilizerStockByCell?.[cellId] ?? 0;
  return calculateEffectiveSownShareFromFactors(fourCourseRotation, nitrogenFertilizer);
}

function getCloverSuitability(world: Readonly<WorldContext>, cellId: number): number {
  const gridCellId = world.pack.cells.g?.[cellId] ?? cellId;
  const temperature = world.grid?.cells.temp?.[gridCellId] ?? 12;
  const precipitation = getAnnualPrecipitationProxy(world.grid?.cells ?? {}, gridCellId) ?? 45;
  return (
    rangeSuitability(temperature, { min: 0, idealMin: 10, idealMax: 22, max: 30 }) *
    rangeSuitability(precipitation, { min: 15, idealMin: 30, idealMax: 70, max: 90 })
  );
}

function rangeSuitability(
  value: number,
  range: { readonly min: number; readonly idealMin: number; readonly idealMax: number; readonly max: number }
): number {
  if (value <= range.min || value >= range.max) return 0;
  if (value >= range.idealMin && value <= range.idealMax) return 1;
  if (value < range.idealMin) return (value - range.min) / (range.idealMin - range.min);
  return (range.max - value) / (range.max - range.idealMax);
}

const CULTURE_CROP_PREFERENCES: Record<CultureType, Partial<Record<string, number>>> = {
  Generic: { Wheat: 1.35, Barley: 1.15, Peas: 1.25, "Broad Beans": 1.15 },
  Hunting: { Oats: 1.35, Buckwheat: 1.45, Turnips: 1.2, Peas: 1.2 },
  Highland: { Rye: 1.5, Oats: 1.25, Buckwheat: 1.4, Peas: 1.2 },
  River: { Rice: 1.55, Wheat: 1.45, Barley: 1.2, "Broad Beans": 1.4, Peas: 1.2, Soybeans: 1.25 },
  Lake: { Oats: 1.4, Barley: 1.2, Peas: 1.4, "Broad Beans": 1.25 },
  Naval: { Wheat: 1.3, Barley: 1.25, Peas: 1.3, "Broad Beans": 1.2 },
  Nomadic: { Millet: 1.65, Barley: 1.2, Lentils: 1.4, Chickpeas: 1.4 },
  // Added 2026-08-23 alongside docs/plan/modern-urban-water-treatment-and-governance.md.
  Desert: { Barley: 1.5, Millet: 1.3, Chickpeas: 1.35, Lentils: 1.3 }, // drought-hardy Fertile-Crescent staples, oasis-irrigated
  Marsh: { Rice: 1.7, Soybeans: 1.35, "Broad Beans": 1.3, Peas: 1.15 }, // paddy/polder staples
  Industrial: { Wheat: 1.3, Turnips: 1.35, Peas: 1.2, Barley: 1.15 }, // Agricultural-Revolution root-crop rotation feeding factory towns
  Colonial: { Wheat: 1.35, Barley: 1.2, Peas: 1.25, "Broad Beans": 1.2 } // transplanted metropole staples, mirrors Naval
};

const MAIN_CROP_SHARE_WITH_LEGUME = 2 / 3;

/**
 * Returns the cell's crop plan: the sown shares of its climate band's regional table, among the
 * crops that fit this cell's temperature, rainfall and soil (docs/plan/crop-acreage-shares.md
 * §4.1). Bands without sources plant the best brewing grain and staples in proportion to their
 * scores, the culture type ranking them (§4.2); it never makes a too-cold or too-dry crop grow.
 * Shares represent the rotation plan, not a claim that every field holds every crop each season.
 */
export function getCropMix(
  world: Readonly<WorldContext>,
  cellId: number,
  cropGoods: readonly Good[],
  conditions: AgriculturalConditions = {}
): readonly CropMixEntry[] {
  return planCellCrops(world, cellId, cropGoods, conditions).mix;
}

interface CellCropPlan {
  readonly mix: readonly CropMixEntry[];
  /** See getFieldSownShare(); undefined in a region without a field table. */
  readonly sownShare?: number;
}

function planCellCrops(
  world: Readonly<WorldContext>,
  cellId: number,
  cropGoods: readonly Good[],
  conditions: AgriculturalConditions
): CellCropPlan {
  conditions = { ...conditions, climateByCell: conditions.climateByCell ?? (id => readAgriculturalClimate(world, id)) };
  const supplied = conditions.irrigationAtCell?.(cellId);
  const irrigated = supplied?.irrigated ?? (conditions.irrigation?.irrigatedAreaHa[cellId] ?? 0) > 0;
  const fraction =
    supplied?.fraction ??
    Math.min(
      1,
      (conditions.irrigation?.irrigatedAreaHa[cellId] ?? 0) /
        Math.max(calculateCultivableAreaHectares(world, cellId), 1e-6)
    );
  const supplement = supplied?.supplement ?? conditions.irrigation?.irrigationSupplement[cellId] ?? 0;
  if (fraction > 0 && fraction < 1) {
    const dry = planCellCrops(world, cellId, cropGoods, {
      ...conditions,
      irrigationAtCell: () => ({ irrigated: false, supplement: 0, fraction: 0 })
    });
    const wet = planCellCrops(world, cellId, cropGoods, {
      ...conditions,
      irrigationAtCell: () => ({ irrigated: true, supplement, fraction: 1 })
    });
    const blend = (dryShare: number, wetShare: number) => [
      ...dry.mix.map(e => ({ ...e, share: e.share * dryShare })),
      ...wet.mix.map(e => ({ ...e, share: e.share * wetShare }))
    ];
    if (dry.sownShare === undefined || wet.sownShare === undefined) return { mix: blend(1 - fraction, fraction) };
    const sownShare = dry.sownShare * (1 - fraction) + wet.sownShare * fraction;
    return {
      mix:
        sownShare > 0
          ? blend((dry.sownShare * (1 - fraction)) / sownShare, (wet.sownShare * fraction) / sownShare)
          : [],
      sownShare
    };
  }
  // A zero-area irrigation allocation supplies no water to rain-fed crops.
  conditions = {
    ...conditions,
    irrigationAtCell: () => ({ irrigated, supplement: irrigated ? supplement : 0, fraction: irrigated ? 1 : 0 })
  };
  const candidates = cropGoods
    .filter(good => good.crop)
    .map(good => ({ good, suitability: getCropSuitability(world, cellId, good, conditions) }))
    .filter(candidate => candidate.suitability > 0);
  if (!candidates.length) return { mix: [], ...(hasFieldCropping(getEconomyRegionProfile(world)) && { sownShare: 0 }) };

  const cultureType = getCellCultureType(world, cellId);
  const preferences = CULTURE_CROP_PREFERENCES[cultureType];
  const temperatures = Array.from(conditions.climateByCell!(cellId).monthlyMeanTemperatureC);
  const band = getCropClimateBand(
    Math.min(...temperatures),
    Math.max(...temperatures),
    getAnnualPrecipitationProxy(world.grid?.cells ?? {}, world.pack.cells.g?.[cellId] ?? cellId) ?? 45
  );
  const acreage = candidates.map(candidate => ({
    name: candidate.good.name,
    legume: candidate.good.crop!.kind === "legume",
    suitability: candidate.suitability,
    score: getCropSelectionScore(candidate, preferences, cellId, candidate.good.crop!.kind === "legume" ? 31 : 17)
  }));
  const field = getFieldCropping(band, acreage, getEconomyRegionProfile(world));
  const shares = field?.shares ?? getRegionalCropShares(band, acreage);
  return {
    mix: candidates
      .filter(candidate => (shares.get(candidate.good.name) ?? 0) > 0)
      .map(candidate => ({ ...candidate, share: shares.get(candidate.good.name)!, irrigated })),
    ...(field && { sownShare: field.sownShare })
  };
}

/** Annual output shares differ from rotation area shares when crops have different yields or cycles. */
export function getCropOutputMix(
  world: Readonly<WorldContext>,
  cellId: number,
  crops: readonly Good[],
  conditions: AgriculturalConditions = {}
): readonly CropMixEntry[] {
  const climateByCell = conditions.climateByCell ?? (id => readAgriculturalClimate(world, id));
  const mix = getCropMix(world, cellId, crops, { ...conditions, climateByCell });
  if (!mix.length) return [];
  const weighted = mix.map(entry => ({
    ...entry,
    share:
      entry.share *
      entry.suitability *
      (entry.good.crop?.yieldMultiplier ?? 1) *
      (entry.good.crop?.calendar
        ? getSeasonalCropPlan(entry.good.crop.calendar, climateByCell(cellId), entry.irrigated).calendar.cropCycles
        : 1)
  }));
  const total = weighted.reduce((sum, e) => sum + e.share, 0);
  return total > 0 ? weighted.map(e => ({ ...e, share: e.share / total })) : [];
}

/**
 * Converts annual field labour into the resident workforce required in its busiest calendar
 * month. The crop plan remains a rotation representation, so shares are aggregated before the
 * peak is selected. Legacy callers without a crop catalogue retain the former annual factor.
 */
function getCropMonthlyLabourDays(
  world: Readonly<WorldContext>,
  cellId: number,
  conditions: AgriculturalConditions,
  irrigatedArea: number,
  annualLaborDays: number
): Float32Array {
  const monthlyDays = new Float32Array(12);
  if (annualLaborDays <= 0) return monthlyDays;
  const cropGoods = conditions.cropGoods;
  if (!cropGoods?.length) {
    monthlyDays.fill(annualLaborDays / 12);
    return monthlyDays;
  }
  const mix = getCropMix(world, cellId, cropGoods, conditions);
  if (!mix.length) {
    monthlyDays.fill(annualLaborDays / 12);
    return monthlyDays;
  }
  // The year's days fall to each crop by its land, or by its own days where the crops bring them.
  const ownDays = hasOwnLabourDays(mix);
  const daysOf = (entry: CropMixEntry) => entry.share * (ownDays ? entry.good.crop!.labourDaysPerHectare! : 1);
  const mixDays = ownDays ? mix.reduce((sum, entry) => sum + daysOf(entry), 0) : 1;
  for (const entry of mix) {
    const calendarProfile = entry.good.crop?.calendar;
    if (!calendarProfile) continue;
    const climate = conditions.climateByCell!(cellId);
    const calendar = getSeasonalCropPlan(calendarProfile, climate, entry.irrigated ?? irrigatedArea > 0).calendar;
    for (let month = 0; month < 12; month++) {
      monthlyDays[month] += ((annualLaborDays * daysOf(entry)) / mixDays) * calendar.labourWeights[month];
    }
  }
  // Too-short growing seasons return all-zero labour weights. Keep the annual work
  // so employment does not collapse to "everyone surplus" on those cells.
  const allocated = monthlyDays.reduce((sum, days) => sum + days, 0);
  if (allocated <= 0) monthlyDays.fill(annualLaborDays / 12);
  return monthlyDays;
}

/** Year-round resident adults implied by the month-by-month work plan. */
export function getAnnualRequiredAdults(monthlyLaborDays: ArrayLike<number>): number {
  let totalDays = 0;
  for (let index = 0; index < monthlyLaborDays.length; index++) totalDays += monthlyLaborDays[index] ?? 0;
  return totalDays / WORKABLE_DAYS_PER_ADULT;
}

function getCropSelectionScore(
  candidate: Omit<CropMixEntry, "share">,
  preferences: Partial<Record<string, number>>,
  cellId: number,
  salt: number
): number {
  const culturalWeight = preferences[candidate.good.name] ?? 1;
  // A stable, small local variation prevents every equally suited cell in one culture from
  // displaying the same crop while keeping the result deterministic across redraws and saves.
  const variation = 0.93 + stableCropNoise(cellId, candidate.good.i, salt) * 0.14;
  return candidate.suitability * culturalWeight * variation;
}

function stableCropNoise(cellId: number, goodId: number, salt: number): number {
  let hash = (cellId + 1) * 374761393 + (goodId + 1) * 668265263 + salt * 1442695041;
  hash = (hash ^ (hash >>> 13)) * 1274126177;
  return ((hash ^ (hash >>> 16)) >>> 0) / 0xffffffff;
}

function getCellCultureType(world: Readonly<WorldContext>, cellId: number): CultureType {
  const cultureId = world.pack.cells.culture?.[cellId] ?? 0;
  return world.pack.cultures?.[cultureId]?.type ?? DEFAULT_CULTURE_TYPE;
}

/** Returns 0..1 crop suitability from the catalogued climate range and the cell's soil class. */
export function getCropSuitability(
  world: Readonly<WorldContext>,
  cellId: number,
  good: Good,
  conditions: AgriculturalConditions = {}
): number {
  const crop = good.crop;
  if (!crop || !isStapleCropAvailable(crop, world.options?.historicalPeriod)) return 0;
  const gridCellId = world.pack.cells.g?.[cellId] ?? cellId;
  const climate = (conditions.climateByCell ?? (id => readAgriculturalClimate(world, id)))(cellId);
  const water = conditions.irrigationAtCell?.(cellId);
  const plan = crop.calendar
    ? getSeasonalCropPlan(
        crop.calendar,
        climate,
        water?.irrigated ?? (conditions.irrigation?.irrigatedAreaHa[cellId] ?? 0) > 0
      )
    : undefined;
  if (plan && !plan.calendar.cropCycles) return 0;
  const temperature = plan?.growingMeanTemperatureC ?? climate.monthlyMeanTemperatureC[0];
  const precipitation = getAnnualPrecipitationProxy(world.grid?.cells ?? {}, gridCellId) ?? 45;
  const soil = getCellSoilType(world, cellId);
  const irrigationSupplement = water?.supplement ?? conditions.irrigation?.irrigationSupplement[cellId] ?? 0;
  return (
    getStapleCropSuitability(crop, temperature, precipitation, soil, irrigationSupplement) *
    getColdAnomalyYieldFactor(climate, plan)
  );
}

/**
 * Resolves cell-level irrigation from the whole year's requests in one pass.
 * It is intentionally crop/market-neutral once the demand list has been built.
 */
export function calculateRiverIrrigationResults(
  world: Readonly<WorldContext>,
  cropGoods: readonly Good[],
  cultivableArea: Float32Array,
  irrigationDevelopmentByCell?: Float32Array,
  conveyanceEfficiencyByCell?: Float32Array,
  climateByCell = createAgriculturalClimateReader(world)
): RiverIrrigationResults {
  const count = world.pack.cells.i.length;
  const empty = createEmptyRiverIrrigationResults(count);
  if (!irrigationDevelopmentByCell?.length || !cropGoods.length) return empty;

  const network = compileRiverWaterNetwork({
    pack: world.pack,
    annualWaterPerFlux: IRRIGATION_ANNUAL_WATER_PER_FLUX
  });
  const demands: RiverWithdrawal[] = [];
  const commandAreaByCell = new Float32Array(count);
  const deficitByCell = new Float32Array(count);

  for (const cellId of world.pack.cells.i) {
    const development = clamp01(irrigationDevelopmentByCell[cellId] ?? 0);
    const area = cultivableArea[cellId] ?? 0;
    const intake = network.intakeByFieldCell[cellId];
    if (development <= 0 || area <= 0 || !intake) continue;

    const gridCellId = world.pack.cells.g?.[cellId] ?? cellId;
    const rainfall = getAnnualPrecipitationProxy(world.grid.cells ?? {}, gridCellId) ?? 45;
    const target = getCropWaterTarget(world, cellId, cropGoods, rainfall, climateByCell);
    const deficit = Math.max(0, target - rainfall);
    const commandArea = area * development;
    if (deficit <= 0 || commandArea <= 0) continue;

    const efficiency = clamp(conveyanceEfficiencyByCell?.[cellId] ?? 0.35 + development * 0.5, 0.1, 0.95);
    const requestedDelivered = commandArea * deficit;
    demands.push({
      id: `irrigation:${cellId}`,
      intake,
      beneficiaryCellId: cellId,
      requestedWithdrawal: requestedDelivered / efficiency,
      maximumWithdrawal: requestedDelivered / efficiency,
      conveyanceEfficiency: efficiency,
      priority: 100
    });
    commandAreaByCell[cellId] = commandArea;
    deficitByCell[cellId] = deficit;
  }

  const allocation = allocateRiverWater(network, demands, {
    environmentalFlowReserve: RIVER_ENVIRONMENTAL_FLOW_RESERVE
  });
  const irrigatedAreaHa = new Float32Array(count);
  const irrigationSupplement = new Float32Array(count);
  const irrigationDeliveredWater = new Float32Array(count);
  const irrigationWaterStress = new Float32Array(count);
  for (const result of allocation.allocations) {
    const cellId = result.beneficiaryCellId;
    const deficit = deficitByCell[cellId] ?? 0;
    const commandArea = commandAreaByCell[cellId] ?? 0;
    if (deficit <= 0 || commandArea <= 0) continue;
    const delivered = Math.max(0, result.deliveredWater);
    const irrigatedArea = Math.min(commandArea, delivered / deficit);
    irrigatedAreaHa[cellId] = irrigatedArea;
    irrigationSupplement[cellId] = irrigatedArea > 0 ? delivered / irrigatedArea : 0;
    irrigationDeliveredWater[cellId] = delivered;
    irrigationWaterStress[cellId] = Math.max(
      0,
      Math.min(1, result.unmetWater / Math.max(result.requestedWithdrawal, 1e-6))
    );
  }

  return {
    irrigatedAreaHa,
    irrigationSupplement,
    irrigationDeliveredWater,
    irrigationWaterStress,
    residualFlowByCell: allocation.residualFlowByCell,
    allocation
  };
}

function createEmptyRiverIrrigationResults(count: number): RiverIrrigationResults {
  const allocation: RiverWaterAllocation = {
    status: "complete",
    allocations: [],
    residualFlowByCell: new Float32Array(count),
    withdrawnFlowByCell: new Float32Array(count),
    diagnostics: []
  };
  return {
    irrigatedAreaHa: new Float32Array(count),
    irrigationSupplement: new Float32Array(count),
    irrigationDeliveredWater: new Float32Array(count),
    irrigationWaterStress: new Float32Array(count),
    residualFlowByCell: allocation.residualFlowByCell,
    allocation
  };
}

function getCropWaterTarget(
  world: Readonly<WorldContext>,
  cellId: number,
  cropGoods: readonly Good[],
  rainfall: number,
  climateByCell: AgriculturalClimateReader
): number {
  const soil = getCellSoilType(world, cellId);
  const candidates = cropGoods
    .map(good => good.crop)
    .filter((crop): crop is NonNullable<Good["crop"]> => Boolean(crop))
    .filter(crop => {
      const climate = climateByCell(cellId);
      const plan = crop.calendar ? getSeasonalCropPlan(crop.calendar, climate, true) : undefined;
      return (
        (!plan || plan.calendar.cropCycles > 0) &&
        getStapleCropSuitability(
          crop,
          plan?.growingMeanTemperatureC ?? climate.monthlyMeanTemperatureC[0],
          getDryFullYieldPrecipitation(crop.precipitation),
          soil
        ) > 0.1
      );
    })
    .map(crop => getDryFullYieldPrecipitation(crop.precipitation))
    .filter(target => target > rainfall);
  return candidates.length ? Math.min(...candidates) : rainfall;
}

export function getCellSoilType(world: Readonly<WorldContext>, cellId: number): SoilType {
  const tags = world.biomesData.tags?.[world.pack.cells.biomeCode[cellId] ?? 0] ?? [];
  if (world.pack.cells.r?.[cellId]) return "alluvial";
  if (tags.includes("wetland")) return "clay";
  // Cleared temperate forest gives brown-earth loams, the cereal soils of medieval Europe.
  // Boreal forest keeps the acid, organic soils where oats, turnips and potatoes did best.
  if (tags.includes("forest")) return tags.includes("cold") ? "humus" : "loam";
  if (tags.includes("desert")) return "sandy";
  if (tags.includes("mountain")) return "thin";
  return "loam";
}

/** Applies one annual crop cycle to the persistent soil columns, without mutating world data. */
export function advanceAgriculturalSoils(
  world: Readonly<WorldContext>,
  cropGoods: readonly Good[],
  currentFertility: Float32Array | undefined,
  currentSalinity: Float32Array | undefined,
  conditions: AgriculturalConditions = {}
): { soilFertility: Float32Array; irrigationSalinity: Float32Array } {
  const count = world.pack.cells.i.length;
  const soilFertility = new Float32Array(count);
  const irrigationSalinity = new Float32Array(count);

  for (const cellId of world.pack.cells.i) {
    const previousFertility = currentFertility?.[cellId] || 1;
    const previousSalinity = currentSalinity?.[cellId] || 0;
    const mix = getCropMix(world, cellId, cropGoods, conditions);
    const mainCropShare = mix
      .filter(entry => entry.good.crop?.kind !== "legume")
      .reduce((sum, entry) => sum + entry.share, 0);
    const legumeShare = mix
      .filter(entry => entry.good.crop?.kind === "legume")
      .reduce((sum, entry) => sum + entry.share, 0);
    // A plan with a legume is a rotation with fallow, as the regional tables are
    // (crop-acreage-shares.md §3). Only a cell that cannot grow any legume is forced into
    // continuous main-crop cultivation.
    const exhaustion = legumeShare > 0 ? 0 : Math.max(0, mainCropShare - MAIN_CROP_SHARE_WITH_LEGUME) * 0.08;
    const fourCourseRotation = conditions.fourCourseRotationByCell?.[cellId] ?? 0;
    const restoration = legumeShare * 0.025 + fourCourseRotation * FOUR_COURSE_SOIL_RESTORATION_BONUS;
    soilFertility[cellId] = Math.max(
      MIN_SOIL_FERTILITY,
      Math.min(MAX_SOIL_FERTILITY, previousFertility - exhaustion + restoration)
    );

    const gridCellId = world.pack.cells.g?.[cellId] ?? cellId;
    const precipitation = getAnnualPrecipitationProxy(world.grid?.cells ?? {}, gridCellId) ?? 45;
    const irrigationSupplement = conditions.irrigation?.irrigationSupplement[cellId] ?? 0;
    const irrigationShare = Math.min(
      1,
      (conditions.irrigation?.irrigatedAreaHa[cellId] ?? 0) /
        Math.max(calculateCultivableAreaHectares(world, cellId), 1e-6)
    );
    const drainage = clamp01(conditions.fieldDrainageByCell?.[cellId] ?? 0);
    const saltAccumulation =
      irrigationShare > 0
        ? 0.014 *
          irrigationShare *
          Math.min(1, irrigationSupplement / 20) *
          Math.max(0, 1 - precipitation / 20) *
          (1 - drainage * 0.75)
        : 0;
    const leaching = (precipitation >= 20 ? 0.05 : precipitation >= 10 ? 0.015 : 0) + drainage * 0.03;
    irrigationSalinity[cellId] = Math.max(0, Math.min(1, previousSalinity + saltAccumulation - leaching));
  }

  return { soilFertility, irrigationSalinity };
}

function calculateClimateYield(
  world: Readonly<WorldContext>,
  cellId: number,
  conditions: AgriculturalConditions = {},
  cultivableArea = calculateCultivableAreaHectares(world, cellId)
): number {
  const gridCellId = world.pack.cells.g?.[cellId] ?? cellId;
  const temperature = world.grid?.cells.temp?.[gridCellId] ?? 12;
  const precipitation = getAnnualPrecipitationProxy(world.grid?.cells ?? {}, gridCellId) ?? 45;
  const temperatureFactor =
    temperature <= -5
      ? 0
      : temperature < 2
        ? 0.15 + ((temperature + 5) / 7) * 0.3
        : temperature < 7
          ? 0.45 + ((temperature - 2) / 5) * 0.55
          : temperature <= 18
            ? 1
            : temperature <= 28
              ? 1 - ((temperature - 18) / 10) * 0.35
              : 0.3;
  const precipitationFactor = getPrecipitationFactor(precipitation);
  const irrigationSupplement = conditions.irrigation?.irrigationSupplement[cellId] ?? 0;
  const irrigatedShare = Math.min(
    1,
    (conditions.irrigation?.irrigatedAreaHa[cellId] ?? 0) / Math.max(cultivableArea, 1e-6)
  );
  const irrigatedPrecipitationFactor = getPrecipitationFactor(precipitation + irrigationSupplement);
  const areaWeightedPrecipitationFactor =
    precipitationFactor * (1 - irrigatedShare) + irrigatedPrecipitationFactor * irrigatedShare;
  const cropMix = conditions.cropGoods ? getCropMix(world, cellId, conditions.cropGoods, conditions) : [];
  const cropFactor = conditions.cropGoods
    ? cropMix.length
      ? cropMix.reduce(
          (sum, entry) =>
            sum +
            entry.share *
              // Crop suitability already scores this cell's rainfall and irrigation against the
              // crop's own range (stapleCrops.ts), so the generic rainfall factor is not applied
              // again (docs/plan/rural-food-labor-audit.md, problem D).
              entry.suitability *
              (entry.good.crop?.yieldMultiplier ?? 1) *
              (entry.good.crop?.calendar
                ? getSeasonalCropPlan(
                    entry.good.crop.calendar,
                    conditions.climateByCell!(cellId),
                    entry.irrigated ?? irrigatedShare > 0
                  ).calendar.cropCycles
                : 1),
          0
        )
      : 0
    : temperatureFactor * areaWeightedPrecipitationFactor;
  const fertility = conditions.soilFertilityByCell?.[cellId] ?? 1;
  const salinity = conditions.irrigationSalinityByCell?.[cellId] ?? 0;
  const soilFertilityFactor = Math.max(0.7, 1 - (1 - fertility) * 0.5);
  const salinityFactor = Math.max(0.35, 1 - salinity * 0.65);
  const floodHazard = computeNaturalFloodRisk({
    cellId,
    cells: world.pack.cells,
    biomesTags: world.biomesData?.tags,
    gridPrec: world.grid?.cells.prec
  });
  const floodProtection = conditions.floodProtectionByCell?.[cellId] ?? 0;
  const floodFactor = 1 - floodHazard * (1 - floodProtection) * FLOOD_YIELD_DAMAGE_SEVERITY;
  // The year's weather is not part of the normal yield: it scales only the year's harvest
  // (docs/plan/harvest-weather-variability.md §4.1).
  return Math.max(0, cropFactor * soilFertilityFactor * salinityFactor * floodFactor);
}

/**
 * Generic rainfall yield factor for catalogues without crop profiles. `precipitation` is the map's
 * 100 mm proxy (precipitationUnits.ts): 0.75 at 800 mm, saturating at 2,400 mm.
 */
function getPrecipitationFactor(precipitation: number): number {
  if (precipitation < 3.2) return Math.max(0, precipitation) * (0.4 / 3.2);
  if (precipitation < 8) return 0.4 + ((precipitation - 3.2) / 4.8) * 0.35;
  if (precipitation < 24) return 0.75 + ((precipitation - 8) / 16) * 0.25;
  return 1;
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
