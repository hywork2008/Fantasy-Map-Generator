/**
 * The countryside's mills (docs/plan/grain-milling-methods.md §12): village watermills on the rivers the farm
 * families live by, and windmills for the rest where the wind serves. They grind the households' own grain, so no
 * grain or money moves: the lords take their banalities inside the rent (`lordsRentIncomeShare`, lordsDues.ts),
 * and the grain is the same whether eaten as bread or pottage (decision 5). What they change is how the
 * countryside eats its staple (grainDietForms.ts), and the millers they keep, who work off the farm cells' fields
 * (getVillageMillersByCell, §19).
 */
import { RiverConstants } from "@/data/constants";
import { getEconomySlice, getSimulationYear } from "@/extensions/economy/context/economyApi";
import {
  getGoods,
  getMarketById,
  getMarketCellColumn,
  getMarkets,
  getRuralFoodCapacity,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getFullGrainNeeds, getRuralStapleShare } from "@/generators/grainRation";
import { getMarketSettings } from "@/simulation/marketSettings";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import { millersForSacks } from "./millCapacity";
import { getCurrentCropMix } from "./production-utils";
import { breadShareOfCrop, homeQuernShare, lordWouldForbidQuerns } from "./quernRules";
import { getRuralGrainDietShare } from "./ruralDiet";
import {
  grainPerFlourBatch,
  millPlanStrays,
  replanTownMills,
  resetTownMillStocks,
  riverMillCapacity,
  windmillsAllowed,
  windmillUtilization
} from "./townMills";

/** One market's village mills, pairs of stones each, with what the monthly settlement reads of its countryside. */
export interface VillageMillStock {
  water: number;
  wind: number;
  /** The countryside's windmill utilization of each calendar month (index 0 = month 1), weighted by its people. */
  windByMonth: number[];
  /** Share of the countryside's staple, ale left out, its crops would make bread (§7.1), weighted by grain. */
  breadShare: number;
}

interface CountrysideSurvey {
  breadPairs: number;
  riverBreadPairs: number;
  riverPairs: number;
  breadShare: number;
  windByMonth: number[];
  meanWind: number;
}

/** A farm cell's staple grain a year, ale left out, and the bread part of it (§12.2), in kg; null where none. */
function cellBreadKg(
  world: ReturnType<typeof getWorldContext>,
  cell: number,
  crops: readonly Good[],
  foodCapacity: ReturnType<typeof getRuralFoodCapacity>
): { grainKg: number; breadKg: number } | null {
  const cells = world.pack.cells;
  const pop = cells.pop[cell] ?? 0;
  if (!(pop > 0) || (cells.h[cell] ?? 0) < 20) return null;
  const people = pop * Math.max(1, world.populationRate || 1);
  const mix = getCurrentCropMix(world, cell, crops);
  const share = mix.length
    ? mix.reduce((sum, entry) => sum + entry.share * breadShareOfCrop(entry.good.name), 0)
    : breadShareOfCrop(undefined);
  const grainKg =
    people *
    getFullGrainNeeds().ruralKg *
    getRuralStapleShare() *
    getRuralGrainDietShare(cells as never, cell, foodCapacity);
  return { grainKg, breadKg: grainKg * share };
}

/** Share of a market's countryside bread its village mills are planned to grind, the home querns' left out (§14). */
function villageMillShare(marketId: number): number {
  return 1 - homeQuernShare(lordWouldForbidQuerns(getMarketById(marketId)?.centerBurgId));
}

/** A market's countryside as its mills see it (§12.2): its bread in pairs of stones, its rivers and its wind. */
function surveyCountryside(marketId: number): CountrysideSurvey | null {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const goods = getGoods();
  const flour = goods.find(good => good.name === "Flour");
  const grain = goods.find(good => good.tags?.includes("stapleFood"));
  if (!flour || !grain || !cells?.i) return null;
  // Pairs counted at the planning rate (§14, option C); the households' home share is left to their querns (option A).
  const pairKgYear =
    Math.max(1, getMarketSettings().millPlanSacksPerMonth) * 12 * grainPerFlourBatch(flour, grain) * WAIN_KG;
  const millShare = villageMillShare(marketId);
  if (!(pairKgYear > 0)) return null;
  const crops = goods.filter(good => good.tags?.includes("stapleCrop"));
  const column = getMarketCellColumn();
  const foodCapacity = getRuralFoodCapacity();
  const formed = (cell: number) =>
    Boolean(cells.r?.[cell]) &&
    (cells.h[cell] ?? 0) >= 20 &&
    (cells.fl?.[cell] ?? 0) >= RiverConstants.MIN_FLUX_TO_FORM_RIVER;
  // Brooks FMG does not draw turn the village mills too (§18): the strongest such flow on or next to the cell.
  const brookFlux = Math.min(RiverConstants.MIN_FLUX_TO_FORM_RIVER, getMarketSettings().villageBrookMinFlux);
  const brookSites = new Set<number>();
  let grainKg = 0;
  let breadKg = 0;
  let riverBreadKg = 0;
  const riverCapacity = new Map<number, number>();
  const wind = new Array<number>(12).fill(0);
  let windPeople = 0;
  const windmills = windmillsAllowed(world.options?.historicalPeriod);
  for (const cell of cells.i) {
    if (column[cell] !== marketId) continue;
    const bread = cellBreadKg(world, cell, crops, foodCapacity);
    if (!bread) continue;
    const people = (cells.pop[cell] ?? 0) * Math.max(1, world.populationRate || 1);
    grainKg += bread.grainKg;
    breadKg += bread.breadKg;
    const rivers = [cell, ...(cells.c?.[cell] ?? [])].filter(formed);
    if (rivers.length) {
      riverBreadKg += bread.breadKg;
      for (const near of rivers) {
        const point = cells.p?.[near];
        if (!point) continue;
        const river = cells.r[near];
        riverCapacity.set(river, Math.max(riverCapacity.get(river) ?? 0, riverMillCapacity(river, point[0], point[1])));
      }
    } else if (brookFlux < RiverConstants.MIN_FLUX_TO_FORM_RIVER) {
      let site = -1;
      for (const near of [cell, ...(cells.c?.[cell] ?? [])]) {
        const flux = (cells.h[near] ?? 0) >= 20 ? (cells.fl?.[near] ?? 0) : 0;
        if (flux >= brookFlux && (site < 0 || flux > (cells.fl?.[site] ?? 0))) site = near;
      }
      if (site >= 0) {
        riverBreadKg += bread.breadKg;
        brookSites.add(site);
      }
    }
    if (!windmills) continue;
    const y = cells.p?.[cell]?.[1];
    const monthly: number[] = [];
    for (let month = 1; month <= 12; month++) {
      const value = windmillUtilization({ cell, y } as never, month);
      if (value === undefined) break;
      monthly.push(value);
    }
    if (monthly.length !== 12) continue;
    for (let month = 0; month < 12; month++) wind[month] += monthly[month] * people;
    windPeople += people;
  }
  if (!(grainKg > 0)) return null;
  let riverPairs = 0;
  for (const pairs of riverCapacity.values()) riverPairs += pairs;
  // A brook turns one wheel at each cell it serves (watermill-stream-capacity.md: a headwater brook turns one).
  riverPairs += brookSites.size;
  // No wind climate to read: windmills grind in full, as for the towns.
  const windByMonth = wind.map(total => (windPeople > 0 ? total / windPeople : 1));
  return {
    breadPairs: (breadKg * millShare) / pairKgYear,
    riverBreadPairs: (riverBreadKg * millShare) / pairKgYear,
    riverPairs,
    breadShare: breadKg / grainKg,
    windByMonth: windByMonth.map(value => Math.round(value * 1000) / 1000),
    meanWind: windByMonth.reduce((sum, value) => sum + value, 0) / 12
  };
}

/** A market's village mills from its countryside's bread and sites (grain-milling-methods.md §12.3). */
export function planVillageMills(marketId: number): VillageMillStock | null {
  const survey = surveyCountryside(marketId);
  if (!survey) return null;
  const water =
    survey.riverPairs > 0 && survey.riverBreadPairs > 0
      ? Math.min(survey.riverPairs, Math.ceil(survey.riverBreadPairs - 1e-9))
      : 0;
  const left = Math.max(0, survey.breadPairs - water);
  const windmills = windmillsAllowed(getWorldContext().options?.historicalPeriod);
  const wind =
    left > 0 && windmills && survey.meanWind > 0 && survey.meanWind >= getMarketSettings().windmillMinMeanUtilization
      ? Math.ceil(left / survey.meanWind - 1e-9)
      : 0;
  return { water, wind, windByMonth: survey.windByMonth, breadShare: survey.breadShare };
}

/**
 * A market's village mills, planned and kept in the save (decision 4; planned again by refreshMillPlans, §20),
 * like the towns' (millCapacity.ts getTownMillStocks). Null where the market has no countryside to plan for.
 */
export function getVillageMillStock(marketId: number): VillageMillStock | null {
  const slice = getEconomySlice();
  if (!slice) return null;
  let stored = slice.villageMills as Record<string, VillageMillStock | null> | undefined;
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    stored = {};
    slice.villageMills = stored;
  }
  if (!(marketId in stored)) {
    stored[marketId] = planVillageMills(marketId);
    villageMillsVersion++;
  }
  return stored[marketId] ?? null;
}

/** Forgets every planned village mill, so the next read plans them again. */
export function resetVillageMillStocks(): void {
  const slice = getEconomySlice();
  if (slice) delete slice.villageMills;
  villageMillsVersion++;
}

/**
 * Plans every market's village mills again (§20): a market keeps the mills it has unless the new plan strays from
 * them by more than `tolerance`. A new record, so what was read from the old one is read again.
 */
export function replanVillageMills(tolerance: number): void {
  const slice = getEconomySlice();
  if (!slice) return;
  const built = (slice.villageMills ?? {}) as Record<string, VillageMillStock | null>;
  const next: Record<string, VillageMillStock | null> = {};
  for (const market of getMarkets()) {
    const plan = planVillageMills(market.i);
    const old = built[market.i];
    next[market.i] = plan && old && !millPlanStrays(old, plan, tolerance) ? old : plan;
  }
  slice.villageMills = next;
  villageMillsVersion++;
}

/** The settings and world options the mills are planned from (§20); a change of any replans every mill. */
function millPlanSignature(): string {
  const settings = getMarketSettings();
  return JSON.stringify([
    settings.townGrainDietShare,
    settings.townBreadDietShare,
    settings.homeQuernShare,
    settings.handQuernSuppression,
    settings.handQuernSuppressedShare,
    settings.millPlanSacksPerMonth,
    settings.millMinTownPeople,
    settings.windmillMinMeanUtilization,
    settings.villageBrookMinFlux,
    getWorldContext().options?.historicalPeriod ?? null
  ]);
}

/**
 * Keeps the planned town and village mills in step with the settings and the years (grain-milling-methods.md
 * §20). Run before each month's milling. A change of the planning settings forgets every mill, to be planned
 * afresh on the next read; a new year plans them again, each town and market rebuilt only where the new plan
 * strays from its mills by more than `millReplanTolerance`. A save without the record keeps its mills as planned
 * under the settings it now has.
 */
export function refreshMillPlans(): void {
  const slice = getEconomySlice();
  if (!slice) return;
  const signature = millPlanSignature();
  const year = getSimulationYear();
  const state = slice.millPlan as { signature: string; year: number } | undefined;
  if (!state || typeof state !== "object") {
    slice.millPlan = { signature, year };
    return;
  }
  if (state.signature !== signature) {
    resetTownMillStocks();
    resetVillageMillStocks();
    slice.millPlan = { signature, year };
    return;
  }
  if (year > state.year) {
    const tolerance = getMarketSettings().millReplanTolerance;
    if (slice.townMills) replanTownMills(tolerance);
    if (slice.villageMills) replanVillageMills(tolerance);
    slice.millPlan = { signature, year };
  }
}

/** Pairs of stones the market's village mills turn in a calendar month (1-12): windmills at that month's wind. */
export function villageMillsAtWork(stock: VillageMillStock, month: number): number {
  const index = (((Math.round(month) - 1) % 12) + 12) % 12;
  return stock.water + stock.wind * (stock.windByMonth[index] ?? 1);
}

/** Bumped whenever a market's village mills are planned or the plans are forgotten, so the millers are read again. */
let villageMillsVersion = 0;
let millersCache: { stored: object; version: number; sacksPerMill: number; millers: Float32Array } | undefined;

/**
 * Village millers by farm cell, real headcount (grain-milling-methods.md §19): each market's village mills grind the
 * mill share of its countryside's bread as far as they turn at the year's mean wind, at `millSacksPerMonth` a pair,
 * and keep `MILL_OPERATORS_PER_PAIR` a pair at work (`millersForSacks`). The millers live among the farm families
 * they grind for, shared out by bread. Brings the plans up to the year and the settings first (refreshMillPlans),
 * since the year's farm labour is shared out before the first month's milling. Worked out once per planned set of
 * village mills and `millSacksPerMonth`.
 */
export function getVillageMillersByCell(): Float32Array {
  refreshMillPlans();
  const world = getWorldContext();
  const cells = world.pack.cells;
  const count = cells?.i?.length ?? 0;
  const slice = getEconomySlice();
  const goods = getGoods();
  const flour = goods.find(good => good.name === "Flour");
  const grain = goods.find(good => good.tags?.includes("stapleFood"));
  const sackKg = flour && grain ? grainPerFlourBatch(flour, grain) * WAIN_KG : 0;
  if (!slice || !count || !(sackKg > 0)) return new Float32Array(count);
  const markets = getMarkets();
  for (const market of markets) getVillageMillStock(market.i);
  const stored = slice.villageMills as Record<string, VillageMillStock | null> | undefined;
  if (!stored) return new Float32Array(count);
  const sacksPerMill = Math.max(1, getMarketSettings().millSacksPerMonth);
  if (
    millersCache?.stored === stored &&
    millersCache.version === villageMillsVersion &&
    millersCache.sacksPerMill === sacksPerMill &&
    millersCache.millers.length === count
  )
    return millersCache.millers;

  const crops = goods.filter(good => good.tags?.includes("stapleCrop"));
  const column = getMarketCellColumn();
  const foodCapacity = getRuralFoodCapacity();
  const breadByCell = new Float32Array(count);
  const breadByMarket = new Map<number, number>();
  for (const cell of cells.i) {
    const marketId = column[cell];
    if (!marketId || !stored[marketId]) continue;
    const bread = cellBreadKg(world, cell, crops, foodCapacity);
    if (!bread || !(bread.breadKg > 0)) continue;
    breadByCell[cell] = bread.breadKg;
    breadByMarket.set(marketId, (breadByMarket.get(marketId) ?? 0) + bread.breadKg);
  }
  const millersPerKg = new Map<number, number>();
  for (const [marketId, breadKg] of breadByMarket) {
    const stock = stored[marketId];
    if (!stock) continue;
    const meanWind = stock.windByMonth.reduce((sum, value) => sum + value, 0) / Math.max(1, stock.windByMonth.length);
    const capacitySacks = (stock.water + stock.wind * meanWind) * sacksPerMill;
    const demandSacks = (breadKg * villageMillShare(marketId)) / 12 / sackKg;
    millersPerKg.set(marketId, millersForSacks(Math.min(demandSacks, capacitySacks)) / breadKg);
  }
  const millers = new Float32Array(count);
  for (const cell of cells.i) {
    const perKg = millersPerKg.get(column[cell]);
    if (perKg && breadByCell[cell] > 0) millers[cell] = breadByCell[cell] * perKg;
  }
  millersCache = { stored, version: villageMillsVersion, sacksPerMill, millers };
  return millers;
}
