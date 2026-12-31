/**
 * Perennial horticulture. The historic filename and public viticulture exports
 * remain because the economy slice already persists the associated labour
 * columns under those names. Vines and orchards now share one climate-first,
 * land- and labour-gated production path.
 */

import type { MonthlyWeights } from "@/data/cropCalendars";
import { getPerennialCropSuitability, PERENNIAL_CROP_PROFILES, type PerennialCropProfile } from "@/data/perennialCrops";
import {
  getCultivatedArea,
  getGoods,
  getIrrigatedArea,
  getIrrigationDeliveredWater,
  getViticultureRequiredWorkers,
  getViticultureWorkers,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import {
  calculateBurgBuiltAreaHectares,
  calculatePhysicalAreaHectares,
  calculateTerrainWorkableShare,
  getCellSoilType,
  WORKABLE_DAYS_PER_ADULT
} from "./agriculturalLandUse";
import { type Good, isGoodEnabled } from "./goods-generator";
import { getPastureAreaUsedHectares } from "./husbandry";
import { getSeasonalCropPlan, readAgriculturalClimate } from "./seasonalCropClimate";

export const GRAPE_YIELD_PER_HECTARE_PER_MONTH = PERENNIAL_CROP_PROFILES.Grapes.yieldLotsPerHectarePerMonth;

export interface ViticultureDemand {
  readonly requiredWorkers: number;
  readonly value: number;
}

/** Monthly orchard/vineyard labour, in adult work-days, before worker allocation. */
export function getPerennialMonthlyLabourDays(cellId: number, month: number): number {
  const world = getWorldContext();
  return getPerennialCropMix(world, cellId).reduce((total, entry) => {
    const weight = getPerennialMonthlyLaborWeights(world, cellId, [entry])[month];
    return total + entry.areaHectares * entry.profile.laborDaysPerHectare * weight;
  }, 0);
}

export interface PerennialCropMixEntry {
  readonly good: Good;
  readonly profile: PerennialCropProfile;
  readonly suitability: number;
  /**
   * Distance from the lower viable climate bound, normalized to the crop's
   * complete viable range. These reserves make cold- and drought-tolerant
   * choices win when several crops are otherwise equally well suited.
   */
  readonly coldReserve: number;
  readonly waterReserve: number;
  readonly areaHectares: number;
}

function getPerennialProfile(good: Good): PerennialCropProfile | undefined {
  // The name fallback lets pre-migration Grapes participate as soon as the
  // feature is loaded, and preserves compatibility with focused unit fixtures.
  return good.perennialCrop ?? PERENNIAL_CROP_PROFILES[good.name as keyof typeof PERENNIAL_CROP_PROFILES];
}

function getPerennialCandidates(world: Readonly<WorldContext>, cellId: number): PerennialCropMixEntry[] {
  const cells = world.pack.cells;
  if ((cells.h[cellId] ?? 0) < 20) return [];
  const biomeCode = cells.biomeCode[cellId] ?? 0;
  if ((world.biomesData.habitability?.[biomeCode] ?? 0) <= 0) return [];

  const gridCellId = cells.g?.[cellId] ?? cellId;
  const climate = readAgriculturalClimate(world, cellId);
  const precipitation = world.grid?.cells?.prec?.[gridCellId] ?? 45;
  const soil = getCellSoilType(world, cellId);
  const irrigatedArea = getIrrigatedArea()[cellId] ?? 0;
  const irrigationSupplement = irrigatedArea > 0 ? (getIrrigationDeliveredWater()[cellId] ?? 0) / irrigatedArea : 0;
  const physicalHectares = calculatePhysicalAreaHectares(world, cellId);
  const unclaimedArea = Math.max(
    0,
    physicalHectares -
      (world.pack.landUse?.cells[cellId]?.allocatedAreaHa ?? getCultivatedArea()[cellId] ?? 0) -
      getPastureAreaUsedHectares(cellId) -
      (world.pack.landUse?.cells[cellId]?.patches
        .filter(p => p.kind === "hay_meadow" || p.kind === "agroforestry" || p.kind === "managed_forest")
        .reduce((s, p) => s + p.areaHa, 0) ?? 0) -
      calculateBurgBuiltAreaHectares(world, cellId)
  );
  if (unclaimedArea <= 0) return [];

  const terrainShare = calculateTerrainWorkableShare(cells.h[cellId] ?? 0);
  const realPopulation = Math.max(0, cells.pop[cellId] ?? 0) * Math.max(1, world.populationRate || 1);
  if (realPopulation <= 0) return [];

  const candidates: PerennialCropMixEntry[] = [];
  for (const good of getGoods()) {
    if (!isGoodEnabled(good)) continue;
    const profile = getPerennialProfile(good);
    if (!profile) continue;
    const plan = profile.calendar ? getSeasonalCropPlan(profile.calendar, climate, irrigatedArea > 0) : undefined;
    if (plan && !plan.calendar.cropCycles) continue;
    if (profile.minWinterTemperatureC !== undefined && climate.monthlyMeanTemperatureC.length > 0) {
      const coldestMonthC = Math.min(...Array.from(climate.monthlyMeanTemperatureC));
      if (coldestMonthC < profile.minWinterTemperatureC) continue;
    }
    const temperature = plan?.growingMeanTemperatureC ?? climate.monthlyMeanTemperatureC[0];
    const suitability = getPerennialCropSuitability(profile, temperature, precipitation, soil, irrigationSupplement);
    if (suitability <= 0.1) continue;
    const ceiling = unclaimedArea * terrainShare * profile.maximumLandShare * suitability;
    // The dyes' areas follow the dyers' use, from Simulation settings (docs/plan/dyes-lead-pewter-1300.md §9).
    const areaPerPerson =
      good.name === goodInRole("Woad")
        ? getMarketSettings().woadHectaresPerThousandPeople / 1000
        : good.name === "Madder"
          ? getMarketSettings().madderHectaresPerThousandPeople / 1000
          : profile.areaHectaresPerPerson;
    const desired = Math.min(ceiling, realPopulation * areaPerPerson);
    if (desired > 0) {
      const effectivePrecipitation = precipitation + Math.max(0, irrigationSupplement);
      candidates.push({
        good,
        profile,
        suitability,
        coldReserve: getLowerBoundReserve(temperature, profile.temperature.min, profile.temperature.max),
        waterReserve: getLowerBoundReserve(
          effectivePrecipitation,
          profile.precipitation.min,
          profile.precipitation.max
        ),
        areaHectares: desired
      });
    }
  }
  return candidates;
}

/**
 * Climate suitability rules out heat- or water-excess cases first. This
 * reserve then measures how far a viable crop is from failure through cold or
 * drought, without treating a higher market value as a planting preference.
 */
function getLowerBoundReserve(value: number, minimum: number, maximum: number): number {
  return Math.max(0, Math.min(1, (value - minimum) / Math.max(1e-6, maximum - minimum)));
}

function selectBetterPerennialCandidate(
  candidate: PerennialCropMixEntry,
  best: PerennialCropMixEntry,
  cellId: number
): PerennialCropMixEntry {
  // Suitability has the first say: a crop outside its optimum range must not
  // beat an optimum crop merely because it is farther from its lower bound.
  if (candidate.suitability !== best.suitability) return candidate.suitability > best.suitability ? candidate : best;

  const candidateLimitingReserve = Math.min(candidate.coldReserve, candidate.waterReserve);
  const bestLimitingReserve = Math.min(best.coldReserve, best.waterReserve);
  // Within equally suitable climates, favor the stronger limiting reserve,
  // then the overall reserve. Noise only resolves genuine local ties.
  if (candidateLimitingReserve !== bestLimitingReserve)
    return candidateLimitingReserve > bestLimitingReserve ? candidate : best;

  const candidateMeanReserve = (candidate.coldReserve + candidate.waterReserve) / 2;
  const bestMeanReserve = (best.coldReserve + best.waterReserve) / 2;
  if (candidateMeanReserve !== bestMeanReserve) return candidateMeanReserve > bestMeanReserve ? candidate : best;

  return stablePerennialNoise(cellId, candidate.good.i) > stablePerennialNoise(cellId, best.good.i) ? candidate : best;
}

function selectDominant(candidates: PerennialCropMixEntry[], cellId: number): PerennialCropMixEntry[] {
  if (!candidates.length) return [];
  return [
    candidates
      .slice(1)
      .reduce<PerennialCropMixEntry>(
        (best, candidate) => selectBetterPerennialCandidate(candidate, best, cellId),
        candidates[0]
      )
  ];
}

/**
 * One dominant perennial crop represents a cell's managed orchard/vineyard.
 * This avoids overlapping every climate-compatible orchard on the same land;
 * a stable tiny tie-break keeps neighbouring viable regions varied. The dye plants (woad, madder) are
 * chosen apart, one a cell, on a small share of the same land (docs/plan/dyes-lead-pewter-1300.md §2.1).
 */
export function getPerennialCropMix(world: Readonly<WorldContext>, cellId: number): readonly PerennialCropMixEntry[] {
  const candidates = getPerennialCandidates(world, cellId);
  if (!candidates.length) return [];
  return [
    ...selectDominant(
      candidates.filter(entry => entry.profile.kind !== "dye"),
      cellId
    ),
    ...selectDominant(
      candidates.filter(entry => entry.profile.kind === "dye"),
      cellId
    )
  ];
}

function stablePerennialNoise(cellId: number, goodId: number): number {
  let hash = (cellId + 1) * 1103515245 + (goodId + 1) * 12345;
  hash = (hash ^ (hash >>> 16)) * 2246822519;
  return (((hash ^ (hash >>> 13)) >>> 0) / 0xffffffff) * 0.02;
}

export function calculateViticultureDemand(world: Readonly<WorldContext>, cellId: number): ViticultureDemand {
  const mix = getPerennialCropMix(world, cellId);
  if (!mix.length) return { requiredWorkers: 0, value: 0 };
  const requiredWorkers = mix.reduce(
    (total, entry) => total + (entry.areaHectares * entry.profile.laborDaysPerHectare) / WORKABLE_DAYS_PER_ADULT,
    0
  );
  const value =
    mix.reduce((total, entry) => total + entry.good.value * entry.areaHectares, 0) /
    Math.max(
      1e-6,
      mix.reduce((total, entry) => total + entry.areaHectares, 0)
    );
  return { requiredWorkers, value };
}

/** Normalized orchard/vineyard work distribution for the cell's selected perennial crop. */
export function getPerennialMonthlyLaborWeights(
  world: Readonly<WorldContext>,
  cellId: number,
  mix = getPerennialCropMix(world, cellId)
): MonthlyWeights {
  if (!mix.length)
    return [1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12];
  const cells = world.pack.cells;
  const point = cells.p?.[cellId];
  const gridCellId = cells.g?.[cellId] ?? cellId;
  if (!point || gridCellId < 0) {
    return [1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12];
  }
  const weighted = Array.from({ length: 12 }, () => 0);
  const totalAnnualDays = mix.reduce(
    (total, entry) => total + entry.areaHectares * entry.profile.laborDaysPerHectare,
    0
  );
  for (const entry of mix) {
    const share = (entry.areaHectares * entry.profile.laborDaysPerHectare) / Math.max(1e-6, totalAnnualDays);
    const calendar = getSeasonalCropPlan(
      entry.profile.calendar,
      readAgriculturalClimate(world, cellId),
      (getIrrigatedArea()[cellId] ?? 0) > 0
    ).calendar;
    for (let month = 0; month < 12; month++) weighted[month] += share * calendar.labourWeights[month];
  }
  const total = weighted.reduce((sum, value) => sum + value, 0);
  if (!(total > 0))
    return [1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12, 1 / 12];
  return weighted.map(value => value / total) as unknown as MonthlyWeights;
}

export function getViticultureWorkerFactor(cellId: number): number {
  const required = getViticultureRequiredWorkers()[cellId] ?? 0;
  if (required <= 0) return 0;
  return Math.min(1, (getViticultureWorkers()[cellId] ?? 0) / required);
}

/** Total orchard and vineyard area currently maintained at this cell. */
export function getVineyardAreaUsedHectares(cellId: number): number {
  const mix = getPerennialCropMix(getWorldContext(), cellId);
  return mix.reduce((total, entry) => total + entry.areaHectares, 0) * getViticultureWorkerFactor(cellId);
}

export function getPerennialHarvestOutputs(cellId: number): readonly { goodId: number; amount: number }[] {
  const workerFactor = getViticultureWorkerFactor(cellId);
  if (workerFactor <= 0) return [];
  const world = getWorldContext();
  return getPerennialCropMix(world, cellId).map(entry => {
    // Retain the established minor river bonus for vineyards only; it is a
    // yield modifier, never a climate or biome eligibility shortcut.
    const riverBonus = entry.good.name === "Grapes" && world.pack.cells.r?.[cellId] ? 1.1 : 1;
    return {
      goodId: entry.good.i,
      amount: entry.areaHectares * workerFactor * entry.profile.yieldLotsPerHectarePerMonth * riverBonus
    };
  });
}

/** Compatibility wrapper retained for callers and tests that display grapes specifically. */
export function getGrapeHarvestOutput(cellId: number): number {
  const grapes = getGoods().find(good => good.name === "Grapes");
  if (!grapes) return 0;
  return getPerennialHarvestOutputs(cellId).find(output => output.goodId === grapes.i)?.amount ?? 0;
}
