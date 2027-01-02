/**
 * Per-cell agricultural model columns: land, yield, irrigation, flood/drainage, climate stress, and
the rural occupation worker splits.
 *
 * Split out of the former single 2,452-line `economyContext.ts`, which had grown into a
 * 410-export module every one of this extension's ~180 files imported. `economyContext.ts` is now
 * a re-export barrel over these domain modules, so the public API is unchanged and no call site
 * moved. docs/plan/economy-coupling-audit.md T3.
 */

/**
 * Module-level context holder for the economy extension.
 * Populated once by init(api) in index.tsx; read by all economy sub-modules.
 *
 * This avoids direct host imports in sub-modules, which would create separate
 * module instances when the extension is loaded via a blob URL.
 */

import {
  getEconomySlice,
  getSliceFloat32Column,
  registerContextFallbackReset,
  setSliceFloat32Column
} from "./economyApi";

let _foodPotentialFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _cultivableAreaFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _yieldPerAreaFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _ruralFoodCapacityFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _cultivatedAreaFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _floweringForageAreaFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _ruralHouseholdFoodStockFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _ruralBodyReserveFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _ruralPoorBodyReserveFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _farmLaborRequiredFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _migratableAdultsFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _ruralReleasePressureFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _seasonalLaborShortageFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _cropLaborCoverageFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _soilFertilityFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _irrigationSalinityFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _irrigationDevelopmentFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _irrigationConveyanceEfficiencyFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _irrigatedAreaFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _irrigationDeliveredWaterFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _irrigationWaterStressFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _riverResidualFlowFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _floodProtectionFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _fieldDrainageFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _settlementDevelopmentPotentialFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _huntingWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _fishingWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _fishingRequiredWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _viticultureWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _viticultureRequiredWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _ruralOffFieldWorkDaysFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _milkingMonthlyWorkDaysFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _householdTextileWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _villageMillerWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _husbandryWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _husbandryMonthlyWorkDaysFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _townHarvestHelperDaysFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _hayCatchUpDaysFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _restDayHayDaysFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _husbandryRequiredWorkersFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _stateAgriculturalProductivityFallback: Float32Array<ArrayBufferLike> = new Float32Array();

let _harvestWeatherFactorFallback: Float32Array<ArrayBufferLike> = new Float32Array();
let _harvestWeatherByZoneFallback: Float32Array<ArrayBufferLike> = new Float32Array();

/** Environment-derived annual food output at full agricultural labour coverage, keyed by cell id. */
export function getFoodPotential(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("foodPotential", _foodPotentialFallback);
}

export function setFoodPotential(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("foodPotential", value, next => {
    _foodPotentialFallback = next;
  });
}

/** Maximum environmental cropland, current cultivation, yield, and labour columns keyed by cell id. */
export function getCultivableArea(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("cultivableArea", _cultivableAreaFallback);
}

export function setCultivableArea(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("cultivableArea", value, next => {
    _cultivableAreaFallback = next;
  });
}

export function getYieldPerArea(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("yieldPerArea", _yieldPerAreaFallback);
}

export function setYieldPerArea(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("yieldPerArea", value, next => {
    _yieldPerAreaFallback = next;
  });
}

export function getRuralFoodCapacity(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("ruralFoodCapacity", _ruralFoodCapacityFallback);
}

export function setRuralFoodCapacity(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("ruralFoodCapacity", value, next => {
    _ruralFoodCapacityFallback = next;
  });
}

export function getCultivatedArea(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("cultivatedArea", _cultivatedAreaFallback);
}

export function setCultivatedArea(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("cultivatedArea", value, next => {
    _cultivatedAreaFallback = next;
  });
}

/** Clover-ley area created by four-course rotation, keyed by cell id. */
export function getFloweringForageArea(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("floweringForageArea", _floweringForageAreaFallback);
}

export function setFloweringForageArea(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("floweringForageArea", value, next => {
    _floweringForageAreaFallback = next;
  });
}

/** Staple food held by rural households, aggregated per cell in annual food units. */
export function getRuralHouseholdFoodStock(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("ruralHouseholdFoodStock", _ruralHouseholdFoodStockFallback);
}

export function setRuralHouseholdFoodStock(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("ruralHouseholdFoodStock", value, next => {
    _ruralHouseholdFoodStockFallback = next;
  });
}

/** Body reserve of each cell's families with enough land (ruralHunger.ts); empty before the first month: all strong. */
export function getRuralBodyReserve(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("ruralBodyReserve", _ruralBodyReserveFallback);
}

export function setRuralBodyReserve(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("ruralBodyReserve", value, next => {
    _ruralBodyReserveFallback = next;
  });
}

/** The same for its families with too little land. */
export function getRuralPoorBodyReserve(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("ruralPoorBodyReserve", _ruralPoorBodyReserveFallback);
}

export function setRuralPoorBodyReserve(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("ruralPoorBodyReserve", value, next => {
    _ruralPoorBodyReserveFallback = next;
  });
}

export function getFarmLaborRequired(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("farmLaborRequired", _farmLaborRequiredFallback);
}

export function setFarmLaborRequired(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("farmLaborRequired", value, next => {
    _farmLaborRequiredFallback = next;
  });
}

export function getMigratableAdults(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("migratableAdults", _migratableAdultsFallback);
}

export function setMigratableAdults(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("migratableAdults", value, next => {
    _migratableAdultsFallback = next;
  });
}

export function getRuralReleasePressure(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("ruralReleasePressure", _ruralReleasePressureFallback);
}

export function setRuralReleasePressure(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("ruralReleasePressure", value, next => {
    _ruralReleasePressureFallback = next;
  });
}

/** Monthly unmet rural work demand, flattened as `cellId * 12 + month` in real work-days. */
export function getSeasonalLaborShortage(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("seasonalLaborShortage", _seasonalLaborShortageFallback);
}

export function setSeasonalLaborShortage(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("seasonalLaborShortage", value, next => {
    _seasonalLaborShortageFallback = next;
  });
}

/**
 * Share (0..1) of each cell's crop work-days its people can do once household help and neighbour
 * aid are counted; scales the harvest of the existing fields (docs/plan/farm-labour-calibration.md
 * §3 proposal 4). Empty on older saves until the annual agriculture refresh, which reads as fully worked.
 */
export function getCropLaborCoverage(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("cropLaborCoverage", _cropLaborCoverageFallback);
}

export function setCropLaborCoverage(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("cropLaborCoverage", value, next => {
    _cropLaborCoverageFallback = next;
  });
}

/** Dynamic field condition columns. A value of 1 fertility / 0 salinity is the fresh-map baseline. */
export function getSoilFertility(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("soilFertility", _soilFertilityFallback);
}

export function setSoilFertility(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("soilFertility", value, next => {
    _soilFertilityFallback = next;
  });
}

export function getIrrigationSalinity(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("irrigationSalinity", _irrigationSalinityFallback);
}

export function setIrrigationSalinity(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("irrigationSalinity", value, next => {
    _irrigationSalinityFallback = next;
  });
}

/** Irrigation, flood protection, and field drainage intentionally remain independent investments. */
export function getIrrigationDevelopment(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("irrigationDevelopment", _irrigationDevelopmentFallback);
}

export function setIrrigationDevelopment(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("irrigationDevelopment", value, next => {
    _irrigationDevelopmentFallback = next;
  });
}

export function getIrrigationConveyanceEfficiency(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("irrigationConveyanceEfficiency", _irrigationConveyanceEfficiencyFallback);
}

export function setIrrigationConveyanceEfficiency(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("irrigationConveyanceEfficiency", value, next => {
    _irrigationConveyanceEfficiencyFallback = next;
  });
}

export function getIrrigatedArea(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("irrigatedArea", _irrigatedAreaFallback);
}

export function setIrrigatedArea(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("irrigatedArea", value, next => {
    _irrigatedAreaFallback = next;
  });
}

export function getIrrigationDeliveredWater(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("irrigationDeliveredWater", _irrigationDeliveredWaterFallback);
}

export function setIrrigationDeliveredWater(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("irrigationDeliveredWater", value, next => {
    _irrigationDeliveredWaterFallback = next;
  });
}

export function getIrrigationWaterStress(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("irrigationWaterStress", _irrigationWaterStressFallback);
}

export function setIrrigationWaterStress(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("irrigationWaterStress", value, next => {
    _irrigationWaterStressFallback = next;
  });
}

export function getRiverResidualFlow(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("riverResidualFlow", _riverResidualFlowFallback);
}

export function setRiverResidualFlow(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("riverResidualFlow", value, next => {
    _riverResidualFlowFallback = next;
  });
}

export function getFloodProtection(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("floodProtection", _floodProtectionFallback);
}

export function setFloodProtection(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("floodProtection", value, next => {
    _floodProtectionFallback = next;
  });
}

/**
 * This year's harvest weather factor per cell (long-run mean 1) from ClimateDisasters.settleAnnual(),
 * applied to the year's field harvest in foodProduction.ts. Empty or mismatched means a normal year.
 * Design: docs/plan/harvest-weather-variability.md §4.4.
 */
export function getHarvestWeatherFactor(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("harvestWeatherFactor", _harvestWeatherFactorFallback);
}

export function setHarvestWeatherFactor(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("harvestWeatherFactor", value, next => {
    _harvestWeatherFactorFallback = next;
  });
}

/** Last year's weather value per climate zone (docs/plan/harvest-weather-variability.md §4.3). */
export function getHarvestWeatherByZone(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("harvestWeatherByZone", _harvestWeatherByZoneFallback);
}

export function setHarvestWeatherByZone(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("harvestWeatherByZone", value, next => {
    _harvestWeatherByZoneFallback = next;
  });
}

export function getFieldDrainage(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("fieldDrainage", _fieldDrainageFallback);
}

export function setFieldDrainage(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("fieldDrainage", value, next => {
    _fieldDrainageFallback = next;
  });
}

/**
 * Rural Occupation Allocator output (docs/plan/biome-goods-producer-ecosystem.md §3), keyed by
 * cell id. Hunting is a fixed subsistence headcount (no "required" counterpart — see
 * ruralOccupationAllocation.ts). Fishing/viticulture are gated the mineOperations way
 * (workerFactor = assigned/required); fishing's required/assigned columns are keyed by the
 * "holder" cell that actually carries the Fish bonus-good slot, which may be a water cell.
 */
export function getHuntingWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("huntingWorkers", _huntingWorkersFallback);
}

export function setHuntingWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("huntingWorkers", value, next => {
    _huntingWorkersFallback = next;
  });
}

export function getFishingWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("fishingWorkers", _fishingWorkersFallback);
}

export function setFishingWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("fishingWorkers", value, next => {
    _fishingWorkersFallback = next;
  });
}

export function getFishingRequiredWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("fishingRequiredWorkers", _fishingRequiredWorkersFallback);
}

export function setFishingRequiredWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("fishingRequiredWorkers", value, next => {
    _fishingRequiredWorkersFallback = next;
  });
}

export function getViticultureWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("viticultureWorkers", _viticultureWorkersFallback);
}

export function setViticultureWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("viticultureWorkers", value, next => {
    _viticultureWorkersFallback = next;
  });
}

export function getViticultureRequiredWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("viticultureRequiredWorkers", _viticultureRequiredWorkersFallback);
}

export function setViticultureRequiredWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("viticultureRequiredWorkers", value, next => {
    _viticultureRequiredWorkersFallback = next;
  });
}

/** Reserved household textile capacity, in real worker-months each production month. */
export function getHouseholdTextileWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("householdTextileWorkers", _householdTextileWorkersFallback);
}

export function setHouseholdTextileWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("householdTextileWorkers", value, next => {
    _householdTextileWorkersFallback = next;
  });
}

/** Milking days done, `cellId * 12 + month`, part of getHusbandryMonthlyWorkDays; empty in worlds saved before it. */
export function getMilkingMonthlyWorkDays(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("milkingMonthlyWorkDays", _milkingMonthlyWorkDaysFallback);
}

export function setMilkingMonthlyWorkDays(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("milkingMonthlyWorkDays", value, next => {
    _milkingMonthlyWorkDaysFallback = next;
  });
}

/** Rural adults' days a year outside the field calendar, by cell; empty in worlds saved before it was kept. */
export function getRuralOffFieldWorkDays(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("ruralOffFieldWorkDays", _ruralOffFieldWorkDaysFallback);
}

export function setRuralOffFieldWorkDays(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("ruralOffFieldWorkDays", value, next => {
    _ruralOffFieldWorkDaysFallback = next;
  });
}

/** Village millers at work by farm cell, real headcount (docs/plan/grain-milling-methods.md §19). */
export function getVillageMillerWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("villageMillerWorkers", _villageMillerWorkersFallback);
}

export function setVillageMillerWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("villageMillerWorkers", value, next => {
    _villageMillerWorkersFallback = next;
  });
}

/** Husbandry (docs/plan/biome-goods-producer-ecosystem.md §5.4, Phase 3) — same workerFactor pattern as viticulture. */
export function getHusbandryWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("husbandryWorkers", _husbandryWorkersFallback);
}

export function setHusbandryWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("husbandryWorkers", value, next => {
    _husbandryWorkersFallback = next;
  });
  // Worker edits invalidate a prior calendar; the allocator publishes its new calendar afterwards.
  setHusbandryMonthlyWorkDays(new Float32Array());
}

/** Town adults' days in the fields and meadows, burgId * 12 + month (docs/plan/urban-harvest-help.md). */
export function getTownHarvestHelperDays(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("townHarvestHelperDays", _townHarvestHelperDaysFallback);
}

export function setTownHarvestHelperDays(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("townHarvestHelperDays", value, next => {
    _townHarvestHelperDaysFallback = next;
  });
}

/** Hay days carried from a short hay month to the regrowth, cell * 12 + month (docs/plan/hay-catch-up.md). */
export function getHayCatchUpDays(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("hayCatchUpDays", _hayCatchUpDaysFallback);
}

export function setHayCatchUpDays(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("hayCatchUpDays", value, next => {
    _hayCatchUpDaysFallback = next;
  });
}

/**
 * Off-field days left on rest days only after the year's allocation, cell * 12 + month: what a cell answering a
 * short year with work may still mow as work of necessity (docs/plan/livestock-feed-shortfall.md §9).
 */
export function getRestDayHayDays(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("restDayHayDays", _restDayHayDaysFallback);
}

export function setRestDayHayDays(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("restDayHayDays", value, next => {
    _restDayHayDaysFallback = next;
  });
}

/** Actual occupation reservation, cell * 12 + month. Empty on legacy saves without a calendar. */
export function getHusbandryMonthlyWorkDays(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("husbandryMonthlyWorkDays", _husbandryMonthlyWorkDaysFallback);
}

export function setHusbandryMonthlyWorkDays(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("husbandryMonthlyWorkDays", value, next => {
    _husbandryMonthlyWorkDaysFallback = next;
  });
}

export function getHusbandryRequiredWorkers(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("husbandryRequiredWorkers", _husbandryRequiredWorkersFallback);
}

export function setHusbandryRequiredWorkers(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("husbandryRequiredWorkers", value, next => {
    _husbandryRequiredWorkersFallback = next;
  });
}

/** Geographic and economic suitability for settlement growth, keyed by cell id. */
export function getSettlementDevelopmentPotential(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("settlementDevelopmentPotential", _settlementDevelopmentPotentialFallback);
}

export function setSettlementDevelopmentPotential(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("settlementDevelopmentPotential", value, next => {
    _settlementDevelopmentPotentialFallback = next;
  });
}

/**
 * 0..1 saturating EWMA of State-funded agricultural infrastructure investment, indexed by
 * state.i (docs/plan/rural-agtech-investment.md §6.1). Kept in the economy extension's own
 * slice rather than as a new `State` field, since `State` is a host type whose dynamic fields
 * require also updating StateSimulationState/SIMULATION_STATE_FIELDS
 * (src/runtime/simulationStateState.ts) — this value is purely an economy-extension artifact.
 */
export function getStateAgriculturalProductivity(): Float32Array<ArrayBufferLike> {
  return getSliceFloat32Column("stateAgriculturalProductivity", _stateAgriculturalProductivityFallback);
}

export function setStateAgriculturalProductivity(value: Float32Array<ArrayBufferLike>): void {
  setSliceFloat32Column("stateAgriculturalProductivity", value, next => {
    _stateAgriculturalProductivityFallback = next;
  });
}

/**
 * Sparse "burgId:goodName" → smoothed 0..1 preference share, owned by the economy slice
 * (docs/plan/biome-goods-producer-ecosystem.md §9.4, Phase 5). Tracks how a Burg's craft output is
 * currently leaning between Grapes-derived conversion goods (Wine/Raisins) that compete for the
 * same harvested Grapes stock and craft labour, so production-generator.ts's per-cycle winner-take-
 * all decision doesn't flip abruptly — see viticultureAllocation.ts.
 */
export function getOrCreateViticultureAllocationShares(): Record<string, number> | null {
  const slice = getEconomySlice();
  if (!slice) return null;
  const existing = slice.viticultureAllocationShares;
  if (existing && typeof existing === "object" && !Array.isArray(existing)) {
    return existing as Record<string, number>;
  }
  const table: Record<string, number> = {};
  slice.viticultureAllocationShares = table;
  return table;
}

registerContextFallbackReset(() => {
  _foodPotentialFallback = new Float32Array();
  _cultivableAreaFallback = new Float32Array();
  _yieldPerAreaFallback = new Float32Array();
  _ruralFoodCapacityFallback = new Float32Array();
  _cultivatedAreaFallback = new Float32Array();
  _floweringForageAreaFallback = new Float32Array();
  _ruralHouseholdFoodStockFallback = new Float32Array();
  _ruralBodyReserveFallback = new Float32Array();
  _ruralPoorBodyReserveFallback = new Float32Array();
  _farmLaborRequiredFallback = new Float32Array();
  _migratableAdultsFallback = new Float32Array();
  _ruralReleasePressureFallback = new Float32Array();
  _seasonalLaborShortageFallback = new Float32Array();
  _cropLaborCoverageFallback = new Float32Array();
  _soilFertilityFallback = new Float32Array();
  _irrigationSalinityFallback = new Float32Array();
  _irrigationDevelopmentFallback = new Float32Array();
  _irrigationConveyanceEfficiencyFallback = new Float32Array();
  _irrigatedAreaFallback = new Float32Array();
  _irrigationDeliveredWaterFallback = new Float32Array();
  _irrigationWaterStressFallback = new Float32Array();
  _riverResidualFlowFallback = new Float32Array();
  _floodProtectionFallback = new Float32Array();
  _fieldDrainageFallback = new Float32Array();
  _settlementDevelopmentPotentialFallback = new Float32Array();
  _huntingWorkersFallback = new Float32Array();
  _fishingWorkersFallback = new Float32Array();
  _fishingRequiredWorkersFallback = new Float32Array();
  _viticultureWorkersFallback = new Float32Array();
  _viticultureRequiredWorkersFallback = new Float32Array();
  _husbandryWorkersFallback = new Float32Array();
  _husbandryMonthlyWorkDaysFallback = new Float32Array();
  _townHarvestHelperDaysFallback = new Float32Array();
  _hayCatchUpDaysFallback = new Float32Array();
  _restDayHayDaysFallback = new Float32Array();
  _ruralOffFieldWorkDaysFallback = new Float32Array();
  _milkingMonthlyWorkDaysFallback = new Float32Array();
  _householdTextileWorkersFallback = new Float32Array();
  _villageMillerWorkersFallback = new Float32Array();
  _husbandryRequiredWorkersFallback = new Float32Array();
  _stateAgriculturalProductivityFallback = new Float32Array();
  _harvestWeatherFactorFallback = new Float32Array();
  _harvestWeatherByZoneFallback = new Float32Array();
});
