/**
 * Grain milling (docs/plan/fmg-economy-to-city-editor.md §8.1, docs/plan/grain-milling-methods.md).
 *
 * Flour's catalog recipe is already `{ Grain: 1 }`. The worker loop cannot run it:
 * Grain is the Food Ledger, and buying the market mirror would not debit the reserve.
 * Each pair of stones applies that recipe `millSacksPerMonth` times per production month
 * (docs/plan/town-flour-share.md §2), and only to grain the ledger already marks tradeable
 * (exportable surplus and storage overflow). The famine reserve stays in the age buckets.
 *
 * Each market town's watermills, windmills and horse mills are planned from its bread (again when the
 * planning settings change and each year, villageMills.ts refreshMillPlans) and kept in
 * the save (grain-milling-methods.md §10, §14): watermills up to what its rivers turn
 * (`watermillStreamCapacity`, at the width FMG draws them; docs/plan/watermill-stream-capacity.md),
 * windmills from the high medieval period where the year's wind serves, horse mills for the rest in
 * towns big enough. A windmill grinds at the month's `windUtilization` (the share of the day inside the
 * windmill working range at the town's cell, docs/plan/wind-aspect-climate-variability.md §5.8), a horse
 * mill as far as its teams are kept.
 */

import { RiverConstants } from "@/data/constants";
import { getEconomySlice, peekEconomySlice } from "@/extensions/economy/context/economyApi";
import {
  getDamSites,
  getEconomicMonth,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getSimulationMonth,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getDailyWindStats } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getHoldingMillMultureShare } from "@/extensions/nobility/holdings/governanceActions";
import { HISTORICAL_TOWN_FULL_GRAIN_NEED_KG } from "@/generators/grainRation";
import { type RiverWidthPoint, riverWidthNear, riverWidthProfile } from "@/services/riverWidth";
import { getMarketSettings } from "@/simulation/marketSettings";
import { watermillStreamCapacity } from "@/utils/watermillStreamCapacity";
import { postMarketCash } from "./accounts";
import type { DamSite } from "./damTypes";
import { getCellFaunaHeadcounts, getRuralEcosystemDetail } from "./faunaPopulation";
import { recordFoodMarketIntake, recordFoodProcessingConsumption } from "./foodProcessingLedger";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { breadShareOfCrop, homeQuernShare, lordWouldForbidQuerns, openQuernRule } from "./grainDietForms";
import { trackGranary } from "./granaryMoves";
import { getLivestockHerdTargets } from "./husbandry";
import type { FoodLedger, Market } from "./marketTypes";
import { getTownRightAccount, getTownRightOwner } from "./rightsOwnership";
import { drawTradeableStapleCrops, getTradeableStapleCropUnits } from "./stapleCropInventory";
import { postStock, setStock } from "./stockMoves";

export interface MillCounts {
  wind: number;
  water: number;
  /** Horse mills (grain-milling-methods.md §10); absent when the town has none. */
  horse?: number;
  /**
   * 0–1 share of full output the windmill reaches this month (absent when there is no windmill
   * or the wind climate cannot be read, which means full output as before).
   */
  windUtilization?: number;
}

/**
 * Windmill working share (4–12 m/s) of a good mill site. A site at or above it mills a full
 * batch a month. Initial candidate: exposed coasts and open plains in the W2 field reach ~0.5.
 */
export const WINDMILL_REFERENCE_WORKING_SHARE = 0.5;

/** This month's windmill utilization at the burg's grid cell, or undefined when unreadable. */
export function windmillUtilization(burg: Burg, month = getEconomicMonth()): number | undefined {
  const world = getWorldContext();
  const gridCell = typeof burg.cell === "number" ? world.pack?.cells?.g?.[burg.cell] : undefined;
  if (gridCell === undefined || !world.grid?.cells?.h) return undefined;
  const stats = getDailyWindStats(world, gridCell, month);
  if (!stats) return undefined;
  return rn(Math.min(1, stats.windmillFraction / WINDMILL_REFERENCE_WORKING_SHARE), 3);
}

const WINDMILL_PERIODS = new Set([
  "highMedieval",
  "lateMedieval",
  "ageOfExploration",
  "maritimeEra",
  "preIndustrialEra",
  "steamEra",
  "industrialChemistryEra",
  "petroleumEra",
  "rocketryEra"
]);

/** An unset backdrop is a legacy high-medieval map, which already has post mills. */
export function windmillsAllowed(period: string | undefined): boolean {
  if (!period) return true;
  return WINDMILL_PERIODS.has(period);
}

/**
 * Compass bearing the wind blows toward (0 = north, clockwise).
 * Same rule as `prevailingWindDegAt` in services/burgSiteDescriptor.ts.
 * Undefined when the belts or the latitude frame cannot be read.
 */
export function prevailingWindDeg(burgY: number | undefined): number | undefined {
  const world = getWorldContext();
  const winds = world.options?.winds;
  const latN = world.mapCoordinates?.latN;
  const latT = world.mapCoordinates?.latT;
  const { graphHeight } = world;
  if (!Array.isArray(winds) || winds.length !== 6) return undefined;
  if (typeof latN !== "number" || !Number.isFinite(latN)) return undefined;
  if (typeof latT !== "number" || !Number.isFinite(latT)) return undefined;
  if (!Number.isFinite(graphHeight) || graphHeight <= 0) return undefined;
  if (typeof burgY !== "number" || !Number.isFinite(burgY)) return undefined;
  const latitude = latN - (burgY / graphHeight) * latT;
  if (!Number.isFinite(latitude)) return undefined;
  const tier = Math.min(5, Math.max(0, Math.floor(Math.abs(latitude - 89) / 30)));
  const deg = winds[tier];
  if (typeof deg !== "number" || !Number.isFinite(deg)) return undefined;
  return ((deg % 360) + 360) % 360;
}

function liveBurgs(): Burg[] {
  return (getWorldContext().pack.burgs ?? []).filter((burg): burg is Burg => Boolean(burg?.i) && !burg.removed);
}

function nearestBurg(pool: readonly Burg[], x: number, y: number): Burg | undefined {
  let best: Burg | undefined;
  let bestDistance = Infinity;
  for (const burg of pool) {
    if (typeof burg.x !== "number" || typeof burg.y !== "number") continue;
    const distance = Math.hypot(burg.x - x, burg.y - y);
    if (distance < bestDistance || (distance === bestDistance && (burg.i ?? 0) < (best?.i ?? Infinity))) {
      best = burg;
      bestDistance = distance;
    }
  }
  return best;
}

/** The town that mills this site: the burg on the cell, else the nearest burg of that market. */
export function burgForDamSite(
  site: DamSite,
  burgs: readonly Burg[],
  marketOfCell: (cell: number) => number
): Burg | undefined {
  const marketId = marketOfCell(site.cell) || burgs.find(burg => burg.cell === site.cell)?.market || 0;
  const pool = marketId
    ? burgs.filter(burg => burg.market === marketId || burg.cell === site.cell)
    : burgs.filter(burg => burg.cell === site.cell);
  if (!pool.length) return undefined;
  return pool.find(burg => burg.cell === site.cell) ?? nearestBurg(pool, site.x, site.y);
}

/** The water's width along each river, read once per river while the map stands. */
let riverProfiles: { rivers: unknown; byRiver: Map<number, RiverWidthPoint[] | null> } | undefined;
function riverProfile(riverId: number): RiverWidthPoint[] | null {
  const rivers = getWorldContext().pack.rivers;
  if (!riverProfiles || riverProfiles.rivers !== rivers) riverProfiles = { rivers, byRiver: new Map() };
  let profile = riverProfiles.byRiver.get(riverId);
  if (profile === undefined) {
    const river = rivers?.find(r => r.i === riverId);
    profile = river ? riverWidthProfile(river) : null;
    riverProfiles.byRiver.set(riverId, profile);
  }
  return profile;
}

/** Mills the river keeps turning at (x, y), in map units: unlimited where its width cannot be read. */
export function riverMillCapacity(riverId: number, x: number, y: number): number {
  const profile = riverProfile(riverId);
  return profile?.length ? watermillStreamCapacity(riverWidthNear(profile, x, y)) : Infinity;
}

/**
 * Pairs of stones each burg's rivers keep turning (grain-milling-methods.md §10.2): on each river it holds dam
 * sites on, what the widest of them allows (`watermillStreamCapacity`); unlimited where the width cannot be read.
 */
function waterCapacityByBurg(burgs: readonly Burg[]): Map<number, number> {
  const column = getMarketCellColumn();
  const byRiver = new Map<number, Map<number, number>>();
  for (const site of getDamSites()) {
    const owner = burgForDamSite(site, burgs, cell => column[cell] ?? 0);
    if (!owner?.i) continue;
    const rivers = byRiver.get(owner.i) ?? new Map<number, number>();
    byRiver.set(owner.i, rivers);
    rivers.set(site.riverId, Math.max(rivers.get(site.riverId) ?? 0, riverMillCapacity(site.riverId, site.x, site.y)));
  }
  const cells = getWorldContext().pack.cells;
  const capacity = new Map<number, number>();
  for (const burg of burgs) {
    const rivers = byRiver.get(burg.i!);
    let pairs = 0;
    if (rivers) for (const river of rivers.values()) pairs += river;
    // The town's own river, where it holds no dam site on it.
    const ownRiver = typeof burg.cell === "number" ? (cells?.r?.[burg.cell] ?? 0) : 0;
    if (ownRiver && !rivers?.has(ownRiver)) pairs += formedRiverCapacity(burg);
    if (pairs > 0) capacity.set(burg.i!, pairs);
  }
  return capacity;
}

/** Pairs of stones the formed river at the town's own cell keeps turning: none for a brook or no river. */
function formedRiverCapacity(burg: Burg): number {
  const cells = getWorldContext().pack.cells;
  const cell = burg.cell;
  if (!cells?.r || !cells.fl || typeof cell !== "number" || cell < 0) return 0;
  const height = cells.h?.[cell] ?? 0;
  if (!(Boolean(cells.r[cell]) && height >= 20 && (cells.fl[cell] ?? 0) >= RiverConstants.MIN_FLUX_TO_FORM_RIVER))
    return 0;
  if (typeof burg.x !== "number" || typeof burg.y !== "number") return Infinity;
  return riverMillCapacity(cells.r[cell], burg.x, burg.y);
}

/** A town's mills, pairs of stones each (grain-milling-methods.md §4.2, §10). */
export interface TownMillStock {
  water: number;
  wind: number;
  horse: number;
}

/** Horses one horse mill keeps, worked in turns (grain-milling-methods.md §7.2, provisional). */
export const HORSES_PER_HORSE_MILL = 2;

/**
 * Share of its teams a town's horse mills have: the horses at the town's cell against the cell's target, which
 * counts the mills' horses (decision 6). Where feed runs short the herd falls behind and the mills grind less.
 * Full where the herds are not tracked.
 */
function horseTeamShare(burg: Burg): number {
  if (typeof burg.cell !== "number" || getRuralEcosystemDetail() === "simplified") return 1;
  const target = getLivestockHerdTargets(getWorldContext(), burg.cell).Horses ?? 0;
  if (!(target > 0)) return 1;
  const herd = getCellFaunaHeadcounts(burg.cell).domesticated.find(entry => entry.name === "Horses")?.count ?? 0;
  return Math.min(1, herd / target);
}

/** The year's mean windmill utilization at the burg, 1 where the wind climate cannot be read. */
function meanWindmillUtilization(burg: Burg): number {
  let total = 0;
  let months = 0;
  for (let month = 1; month <= 12; month++) {
    const share = windmillUtilization(burg, month);
    if (share === undefined) continue;
    total += share;
    months++;
  }
  return months ? total / months : 1;
}

/** Grain in kg one flour sack takes; 0 where Flour or the staple grain is missing. */
function sackGrainKg(): number {
  const goods = getGoods();
  const flour = goods.find(good => good.name === "Flour");
  const grain = goods.find(good => good.tags?.includes("stapleFood"));
  return flour && grain ? grainPerFlourBatch(flour, grain) * WAIN_KG : 0;
}

/**
 * Bread grain in kg a year a town takes from its mills (§10.2, §14 option A): its people's bread less what the
 * households grind at home.
 */
function townMillBreadKgYear(burg: Burg, quernsForbidden = lordWouldForbidQuerns(burg.i)): number {
  const settings = getMarketSettings();
  const breadKg =
    HISTORICAL_TOWN_FULL_GRAIN_NEED_KG * settings.townGrainDietShare * Math.max(0, settings.townBreadDietShare);
  return townPeople(burg) * breadKg * (1 - homeQuernShare(quernsForbidden));
}

/** Pairs of stones the town's mill bread takes, each counted at `millPlanSacksPerMonth` (§14, option C). */
export function townMillDemandPairs(burg: Burg): number {
  const pairKgYear = Math.max(1, getMarketSettings().millPlanSacksPerMonth) * 12 * sackGrainKg();
  return pairKgYear > 0 ? townMillBreadKgYear(burg) / pairKgYear : 0;
}

function townPeople(burg: Burg): number {
  const world = getWorldContext();
  return Math.max(0, burg.population ?? 0) * Math.max(1, world.populationRate || 1) * (world.urbanization ?? 1);
}

/**
 * A town's mills from its bread and its sites (grain-milling-methods.md §10.2): water up to its rivers, then
 * windmills where the wind serves and the town can build them, then horse mills; querns grind the rest.
 */
export function planTownMills(burg: Burg, waterCapacity: number): TownMillStock {
  const settings = getMarketSettings();
  const demand = townMillDemandPairs(burg);
  // A river town keeps one watermill however small its bread (§10.2), but none where nobody buys milled bread.
  const grinds = townMillBreadKgYear(burg) > 0;
  const water = waterCapacity > 0 && grinds ? Math.min(waterCapacity, Math.max(1, Math.ceil(demand - 1e-9))) : 0;
  let left = Math.max(0, demand - water);
  const builds = townPeople(burg) >= settings.millMinTownPeople;
  let wind = 0;
  if (
    left > 0 &&
    builds &&
    windmillsAllowed(getWorldContext().options?.historicalPeriod) &&
    prevailingWindDeg(burg.y) !== undefined
  ) {
    const meanWind = meanWindmillUtilization(burg);
    if (meanWind >= settings.windmillMinMeanUtilization && meanWind > 0) {
      wind = Math.ceil(left / meanWind - 1e-9);
      left = Math.max(0, left - wind * meanWind);
    }
  }
  // Horse mills only where the town's cell keeps herds (husbandry.ts getLocalHerdTargets): with no farm
  // people there, no target would carry the mills' teams.
  const horses = getGoods().find(good => good.name === "Horses");
  const cells = getWorldContext().pack.cells;
  const keepsHerds = typeof burg.cell === "number" && (cells.pop?.[burg.cell] ?? 0) > 0;
  const horse = left > 0 && builds && keepsHerds && horses && isGoodEnabled(horses) ? Math.round(left) : 0;
  return { water, wind, horse };
}

function getStoredTownMills(): Record<string, TownMillStock> | null {
  const slice = getEconomySlice();
  if (!slice) return null;
  const existing = slice.townMills;
  if (existing && typeof existing === "object" && !Array.isArray(existing))
    return existing as Record<string, TownMillStock>;
  const stock: Record<string, TownMillStock> = {};
  slice.townMills = stock;
  return stock;
}

/**
 * Every market town's mills, planned and kept in the save (decision 4; replanned by refreshMillPlans, §20): a new map's on its first milling
 * month, an older save's on its first month after loading, a town founded later on its first read. A town with
 * no market is not planned yet: its dam sites are given out by market.
 */
export function getTownMillStocks(burgs: readonly Burg[] = liveBurgs()): Record<string, TownMillStock> {
  const stored = getStoredTownMills();
  if (!stored) return {};
  const missing = burgs.filter(burg => burg.market && !stored[burg.i!]);
  if (missing.length) {
    const capacity = waterCapacityByBurg(burgs);
    for (const burg of missing) stored[burg.i!] = planTownMills(burg, capacity.get(burg.i!) ?? 0);
    townMillsVersion++;
  }
  return stored;
}

/** Pairs of stones of a planned stock, for comparing plans (§20). */
export function millPairs(stock: { water: number; wind: number; horse?: number } | null | undefined): number {
  return stock ? stock.water + stock.wind + (stock.horse ?? 0) : 0;
}

/** Whether a new plan strays from the mills that stand by more than `tolerance` of their pairs (§20). */
export function millPlanStrays(
  built: { water: number; wind: number; horse?: number } | null | undefined,
  plan: { water: number; wind: number; horse?: number } | null | undefined,
  tolerance: number
): boolean {
  const before = millPairs(built);
  return Math.abs(millPairs(plan) - before) > Math.max(0, tolerance) * before;
}

/**
 * Plans every market town's mills again (grain-milling-methods.md §20): a town keeps the mills it has unless the
 * new plan strays from them by more than `tolerance`; a town no longer in a market is dropped.
 */
export function replanTownMills(tolerance: number, burgs: readonly Burg[] = liveBurgs()): void {
  const slice = getEconomySlice();
  if (!slice) return;
  const built = (slice.townMills ?? {}) as Record<string, TownMillStock>;
  const capacity = waterCapacityByBurg(burgs);
  const next: Record<string, TownMillStock> = {};
  for (const burg of burgs) {
    if (!burg.market) continue;
    const plan = planTownMills(burg, capacity.get(burg.i!) ?? 0);
    const old = built[burg.i!];
    next[burg.i!] = old && !millPlanStrays(old, plan, tolerance) ? old : plan;
  }
  slice.townMills = next;
  townMillsVersion++;
}

/** Forgets every planned town mill, so the next read plans them again from the map and the settings. */
export function resetTownMillStocks(): void {
  const slice = getEconomySlice();
  if (slice) delete slice.townMills;
  townMillsVersion++;
}

/** Bumped whenever towns are planned or the plan is forgotten, so the horses by cell are read again. */
let townMillsVersion = 0;
let horsesByCell: { stored: object; version: number; byCell: Map<number, number> } | undefined;

/** Horses the horse mills keep, by cell: what the planned stock asks; nothing before the mills are planned. */
export function getHorseMillHorsesAtCell(cellId: number): number {
  const stored = peekEconomySlice()?.townMills as Record<string, TownMillStock> | undefined;
  if (!stored) return 0;
  if (!horsesByCell || horsesByCell.stored !== stored || horsesByCell.version !== townMillsVersion) {
    const byCell = new Map<number, number>();
    const burgs = getWorldContext().pack.burgs;
    for (const [burgId, stock] of Object.entries(stored)) {
      const burg = stock.horse > 0 ? burgs?.[Number(burgId)] : undefined;
      if (burg && !burg.removed && typeof burg.cell === "number")
        byCell.set(burg.cell, (byCell.get(burg.cell) ?? 0) + stock.horse * HORSES_PER_HORSE_MILL);
    }
    horsesByCell = { stored, version: townMillsVersion, byCell };
  }
  return horsesByCell.byCell.get(cellId) ?? 0;
}

/** Towns with a mill of their own, of any kind, whatever this month's wind (grain-milling-methods.md §4.2). */
export function getMillTownIds(): Set<number> {
  const ids = new Set<number>();
  for (const [burgId, stock] of Object.entries(getTownMillStocks()))
    if (stock.water + stock.wind + stock.horse > 0) ids.add(Number(burgId));
  return ids;
}

/** A town's mills and this month's wind at its windmills. All zero when it has none or no market yet. */
export function millCountsForBurg(burgId: number, burgs = liveBurgs()): MillCounts {
  const burg = burgs.find(candidate => candidate.i === burgId);
  if (!burg) return { wind: 0, water: 0 };
  const stock = getTownMillStocks(burgs)[burgId];
  if (!stock) return { wind: 0, water: 0 };
  const windUtilization = stock.wind ? windmillUtilization(burg) : undefined;
  return {
    wind: stock.wind,
    water: stock.water,
    ...(stock.horse ? { horse: stock.horse } : {}),
    ...(windUtilization === undefined ? {} : { windUtilization })
  };
}

/** Grain wains one Flour batch consumes. Zero when the catalog recipe is gone. */
export function grainPerFlourBatch(flour: Good, grain: Good): number {
  const recipe = flour.recipes?.find(candidate => (candidate[grain.i] ?? 0) > 0);
  const amount = recipe?.[grain.i] ?? 0;
  return Math.max(amount, 0);
}

/**
 * Draws up to `units` of the tradeable grain for the mills. With crop lots, each crop gives in proportion to
 * its tradeable stock weighted by `breadShareOf` (grain-milling-methods.md §4.1): pulses, roots and rice are
 * not ground into bread flour. Without a weight every crop counts in full. A legacy aggregate ledger gives up
 * overflow first, then oldest buckets, and never more than `exportable` from those buckets.
 */
export function drawTradeableGrain(
  ledger: FoodLedger,
  units: number,
  breadShareOf: (goodId: number) => number = () => 1
): number {
  return trackGranary(ledger, "granary.milling", () => drawTradeableGrainNow(ledger, units, breadShareOf));
}

function drawTradeableGrainNow(ledger: FoodLedger, units: number, breadShareOf: (goodId: number) => number): number {
  if (!(units > 0)) return 0;
  const crops = ledger.stapleCropInventories;
  const cropIds = crops
    ? Object.keys(crops)
        .map(Number)
        .sort((a, b) => a - b)
    : [];
  if (cropIds.length) {
    const millable = cropIds.map(goodId => {
      const share = Math.max(0, Math.min(1, breadShareOf(goodId)));
      return { goodId, units: share > 0 ? Math.max(0, getTradeableStapleCropUnits(ledger, goodId) ?? 0) * share : 0 };
    });
    const total = millable.reduce((sum, crop) => sum + crop.units, 0);
    if (!(total > 0)) return 0;
    const scale = Math.min(1, units / total);
    const draws = millable
      .filter(crop => crop.units > 0)
      .map(crop => ({ goodId: crop.goodId, units: crop.units * scale }));
    return drawTradeableStapleCrops(ledger, draws);
  }

  let remaining = units;
  const fromOverflow = Math.min(Math.max(0, ledger.storageOverflow), remaining);
  ledger.storageOverflow = rn(Math.max(0, ledger.storageOverflow - fromOverflow), 2);
  remaining -= fromOverflow;

  const bucketBudget = Math.min(remaining, Math.max(0, ledger.exportable));
  let bucketsLeft = bucketBudget;
  for (const age of ["foodStockAge3", "foodStockAge2", "foodStockAge1", "foodStockAge0"] as const) {
    if (!(bucketsLeft > 0)) break;
    const take = Math.min(Math.max(0, ledger[age] ?? 0), bucketsLeft);
    ledger[age] = rn(Math.max(0, (ledger[age] ?? 0) - take), 2);
    bucketsLeft -= take;
  }
  const bucketDrawn = bucketBudget - bucketsLeft;
  ledger.exportable = rn(Math.max(0, ledger.exportable - bucketDrawn), 2);
  return rn(fromOverflow + bucketDrawn, 2);
}

function creditOutput(market: Market, good: Good, units: number, burgId: number | undefined): void {
  const row = market.goods[good.i] ?? { stock: 0, price: good.value };
  market.goods[good.i] = row;
  postStock(row, good.i, units, "mill.output", 2);
  recordGoodFlow({
    direction: "source",
    category: "burgCraft",
    goodId: good.i,
    units,
    marketId: market.i,
    burgId
  });
  recordFoodMarketIntake(market, good.name, units);
  const sales = getOrCreateCumulativeGoodsSales();
  if (sales) sales[good.i] = rn((sales[good.i] ?? 0) + units, 2);
  const produced = getOrCreateMarketGoodProductionTotals();
  if (produced) {
    const key = `${market.i}:${good.i}`;
    produced[key] = rn((produced[key] ?? 0) + units, 2);
  }
}

/**
 * The market pays multure on the grain it had ground, out of its cash, to the owners of the mill
 * rights, split by each town's mills (docs/plan/lords-domain.md §4.4). Created no money.
 */
function payMulture(
  market: Market,
  groundValue: number,
  millsByBurg: readonly { burgId: number; mills: number }[],
  mills: number
): void {
  const baseShare = getMarketSettings().millMultureShare;
  const treasury = market.marketTreasury;
  if (!(baseShare > 0) || !(groundValue > 0) || !treasury || !(treasury.balance > 0) || !(mills > 0)) return;
  for (const { burgId, mills: own } of millsByBurg) {
    const account = getTownRightAccount("mill", burgId);
    if (!account) continue;
    const owner = getTownRightOwner("mill", burgId);
    const effectiveShare = owner?.kind === "holding" ? getHoldingMillMultureShare(owner.id, baseShare) : baseShare;
    const rawFee = groundValue * (own / mills) * effectiveShare;
    const fee = rn(Math.min(Math.max(0, treasury.balance), rawFee), 2);
    if (!(fee > 0)) continue;
    postMarketCash(treasury, -fee, "mill.multure");
    account.change(fee);
  }
}

/**
 * Millers and their men working one pair of stones at its full monthly grind (grain-milling-methods.md
 * §4.6, decision 10, provisional): 1-1.3 people, the operators only. Building and repair belong to the
 * construction pools. E1 counts 1.8 town millers per 1,000 townspeople.
 */
export const MILL_OPERATORS_PER_PAIR = 1.15;

/** One market's milling in a month (grain-milling-methods.md §4.6); a record, read by the employment step. */
export interface MonthlyMillingRecord {
  month: number;
  /** Flour sacks ground. */
  sacks: number;
  /** Pairs of stones at work: wind ones weighted by the month's usable wind. */
  millsAtWork: number;
  /** Operators the grind kept busy: sacks / millSacksPerMonth × MILL_OPERATORS_PER_PAIR. */
  millers: number;
  /** Sacks by the town whose mills ground them. */
  sacksByBurg: Record<number, number>;
}

/** People working the mills for `sacks` ground in a month. */
export function millersForSacks(sacks: number, sacksPerMill = getMarketSettings().millSacksPerMonth): number {
  return sacks > 0 ? (sacks / Math.max(1, sacksPerMill)) * MILL_OPERATORS_PER_PAIR : 0;
}

/** Flour sacks a month the bread of a market's towns takes at the current settings (§10.2 step 1). */
export function marketTownFlourSacksPerMonth(marketId: number, burgs: readonly Burg[] = liveBurgs()): number {
  const sackKg = sackGrainKg();
  if (!(sackKg > 0)) return 0;
  // The ban as the towns buy their flour (foodLedgerConsumption.ts): only towns with mills of their own forbid.
  const quernTown = openQuernRule();
  let kg = 0;
  for (const burg of burgs) if (burg.market === marketId) kg += townMillBreadKgYear(burg, quernTown(burg.i ?? 0));
  return kg / 12 / sackKg;
}

/**
 * Mills every market's tradeable grain, up to `millSacksPerMonth` Flour sacks per mill, while the market's Flour
 * stock is below `flourStockDemandMonths` of its towns' bread (docs/plan/town-flour-share.md §2,
 * grain-milling-methods.md §11). Returns Flour sacks made.
 */
export function settleMilling(): number {
  const goods = getGoods();
  const flour = goods.find(good => good.name === "Flour");
  const grain = goods.find(good => good.tags?.includes("stapleFood"));
  if (!flour || !grain || !isGoodEnabled(flour)) return 0;
  const perBatch = grainPerFlourBatch(flour, grain);
  if (!(perBatch > 0)) return 0;

  const burgs = liveBurgs();
  const sacksPerMill = Math.max(1, getMarketSettings().millSacksPerMonth);
  const stockMonths = Math.max(0, getMarketSettings().flourStockDemandMonths);
  const breadShareOf = (goodId: number) => breadShareOfCrop(goods.find(good => good.i === goodId)?.name);
  let produced = 0;
  const month = getSimulationMonth();
  for (const market of getMarkets()) {
    const ledger = market.foodLedger;
    if (!ledger) continue;
    ledger.monthlyMilling = undefined;
    const millsByBurg = burgs
      .filter(burg => burg.market === market.i)
      .map(burg => {
        const counts = millCountsForBurg(burg.i!, burgs);
        const horse = counts.horse ? counts.horse * horseTeamShare(burg) : 0;
        return { burgId: burg.i!, mills: counts.wind * (counts.windUtilization ?? 1) + counts.water + horse };
      })
      .filter(entry => entry.mills > 0);
    const mills = millsByBurg.reduce((sum, entry) => sum + entry.mills, 0);
    if (mills <= 0) continue;
    const currentFlourStock = Math.max(0, market.goods[flour.i]?.stock ?? 0);
    const capacity = mills * sacksPerMill;
    // The mills grind ahead of the towns' bread, not of their own capacity (grain-milling-methods.md §11).
    const stockCap = marketTownFlourSacksPerMonth(market.i, burgs) * stockMonths;
    const maxBatches = Math.min(capacity, Math.max(0, stockCap - currentFlourStock));
    if (!(maxBatches > 0)) continue;
    const drawn = drawTradeableGrain(ledger, maxBatches * perBatch, breadShareOf);
    if (!(drawn > 0)) continue;
    payMulture(market, drawn * (market.goods[grain.i]?.price ?? grain.value), millsByBurg, mills);
    const batches = rn(drawn / perBatch, 2);
    const grainRow = market.goods[grain.i] ?? { stock: 0, price: grain.value };
    market.goods[grain.i] = grainRow;
    setStock(grainRow, grain.i, rn(Math.max(0, ledger.exportable), 2), "food.granarySync");
    recordGoodFlow({
      direction: "sink",
      category: "recipeInput",
      goodId: grain.i,
      units: drawn,
      marketId: market.i,
      burgId: market.centerBurgId,
      relatedGoodId: flour.i
    });
    recordFoodProcessingConsumption(market, grain.name, drawn);
    creditOutput(market, flour, batches, market.centerBurgId);
    produced += batches;
    const sacksByBurg: Record<number, number> = {};
    for (const entry of millsByBurg) sacksByBurg[entry.burgId] = rn((batches * entry.mills) / mills, 2);
    ledger.monthlyMilling = {
      month,
      sacks: batches,
      millsAtWork: rn(mills, 2),
      millers: rn(millersForSacks(batches, sacksPerMill), 2),
      sacksByBurg
    };
  }
  return rn(produced, 2);
}
