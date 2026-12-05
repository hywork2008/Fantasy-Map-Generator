/**
 * Grain milling (docs/plan/fmg-economy-to-city-editor.md §8.1).
 *
 * Flour's catalog recipe is already `{ Grain: 1 }`. The worker loop cannot run it:
 * Grain is the Food Ledger, and buying the market mirror would not debit the reserve.
 * Each windmill or watermill applies that recipe `millSacksPerMonth` times per production month
 * (docs/plan/town-flour-share.md §2), and only
 * to grain the ledger already marks tradeable (exportable surplus and storage overflow).
 * The famine reserve stays in the age buckets.
 *
 * Wind count is 0 or 1 (post mills are a high-medieval machine). Its output is scaled by
 * `windUtilization`: the month's share of the day inside the windmill working range at the
 * town's grid cell (docs/plan/wind-aspect-climate-variability.md §5.8), relative to a good mill
 * site, so calm inland basins and lee sides mill less. Water count is one per dam site
 * in the town's market, plus one when the town cell itself is a formed river and no
 * dam site was counted. `RiverConstants.MIN_FLUX_TO_FORM_RIVER` (30) is that gate.
 * Each river turns no more mills than its water allows (`watermillStreamCapacity`, at the
 * width FMG draws it at the town's sites), as City Editor draws them: a headwater brook
 * turns none or one (docs/plan/watermill-stream-capacity.md).
 */

import { RiverConstants } from "../../../data/constants";
import { type RiverWidthPoint, riverWidthNear, riverWidthProfile } from "../../../services/riverWidth";
import { getMarketSettings } from "../../../simulation/marketSettings";
import { watermillStreamCapacity } from "../../../utils/watermillStreamCapacity";
import { getDailyWindStats } from "../../hostCore";
import type { Burg } from "../../hostTypes";
import { rn } from "../../hostUtils";
import {
  getDamSites,
  getEconomicMonth,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getWorldContext
} from "../economyContext";
import { postMarketCash } from "./accounts";
import type { DamSite } from "./damTypes";
import { recordFoodMarketIntake, recordFoodProcessingConsumption } from "./foodProcessingLedger";
import type { Good } from "./goods-generator";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { trackGranary } from "./granaryMoves";
import type { FoodLedger, Market } from "./marketTypes";
import { getTownRightAccount } from "./rightsOwnership";
import { drawTradeableStapleCrop } from "./stapleCropInventory";
import { postStock, setStock } from "./stockMoves";

export interface MillCounts {
  wind: number;
  water: number;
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

/** Each burg's watermills: its dam sites on each river, no more than the widest of them keeps turning. */
function damCountsByBurg(burgs: readonly Burg[]): Map<number, number> {
  const column = getMarketCellColumn();
  const byRiver = new Map<number, Map<number, { sites: number; capacity: number }>>();
  for (const site of getDamSites()) {
    const owner = burgForDamSite(site, burgs, cell => column[cell] ?? 0);
    if (!owner?.i) continue;
    const rivers = byRiver.get(owner.i) ?? new Map<number, { sites: number; capacity: number }>();
    byRiver.set(owner.i, rivers);
    const entry = rivers.get(site.riverId) ?? { sites: 0, capacity: 0 };
    entry.sites++;
    entry.capacity = Math.max(entry.capacity, riverMillCapacity(site.riverId, site.x, site.y));
    rivers.set(site.riverId, entry);
  }
  const counts = new Map<number, number>();
  for (const [burgId, rivers] of byRiver) {
    let mills = 0;
    for (const { sites, capacity } of rivers.values()) mills += Math.min(sites, capacity);
    counts.set(burgId, mills);
  }
  return counts;
}

function formedRiverAt(burg: Burg): boolean {
  const cells = getWorldContext().pack.cells;
  const cell = burg.cell;
  if (!cells?.r || !cells.fl || typeof cell !== "number" || cell < 0) return false;
  const height = cells.h?.[cell] ?? 0;
  if (!(Boolean(cells.r[cell]) && height >= 20 && (cells.fl[cell] ?? 0) >= RiverConstants.MIN_FLUX_TO_FORM_RIVER))
    return false;
  // A brook too narrow to turn a wheel at the town turns none.
  return (
    typeof burg.x !== "number" || typeof burg.y !== "number" || riverMillCapacity(cells.r[cell], burg.x, burg.y) > 0
  );
}

/** Wind and water mills for one burg. Both are zero when the geography cannot be read. */
export function millCountsForBurg(burgId: number, burgs = liveBurgs(), dams = damCountsByBurg(burgs)): MillCounts {
  const burg = burgs.find(candidate => candidate.i === burgId);
  if (!burg) return { wind: 0, water: 0 };
  const wind =
    windmillsAllowed(getWorldContext().options?.historicalPeriod) && prevailingWindDeg(burg.y) !== undefined ? 1 : 0;
  const damMills = dams.get(burgId) ?? 0;
  const water = damMills > 0 ? damMills : formedRiverAt(burg) ? 1 : 0;
  const windUtilization = wind ? windmillUtilization(burg) : undefined;
  return windUtilization === undefined ? { wind, water } : { wind, water, windUtilization };
}

/** Grain wains one Flour batch consumes. Zero when the catalog recipe is gone. */
export function grainPerFlourBatch(flour: Good, grain: Good): number {
  const recipe = flour.recipes?.find(candidate => (candidate[grain.i] ?? 0) > 0);
  const amount = recipe?.[grain.i] ?? 0;
  return Math.max(amount, 0);
}

/**
 * Draws grain the ledger will sell. Crop lots are debited through the tradeable-crop
 * path. A legacy aggregate ledger gives up overflow first, then oldest buckets, and
 * never more than `exportable` from those buckets.
 */
export function drawTradeableGrain(ledger: FoodLedger, units: number): number {
  return trackGranary(ledger, "granary.milling", () => drawTradeableGrainNow(ledger, units));
}

function drawTradeableGrainNow(ledger: FoodLedger, units: number): number {
  if (!(units > 0)) return 0;
  const crops = ledger.stapleCropInventories;
  const cropIds = crops
    ? Object.keys(crops)
        .map(Number)
        .sort((a, b) => a - b)
    : [];
  if (cropIds.length) {
    let left = units;
    let drawn = 0;
    for (const goodId of cropIds) {
      if (!(left > 1e-9)) break;
      const took = drawTradeableStapleCrop(ledger, goodId, left);
      drawn += took;
      left -= took;
    }
    return rn(drawn, 2);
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
  const share = getMarketSettings().millMultureShare;
  const treasury = market.marketTreasury;
  if (!(share > 0) || !(groundValue > 0) || !treasury || !(treasury.balance > 0)) return;
  const due = Math.min(treasury.balance, groundValue * share);
  for (const { burgId, mills: own } of millsByBurg) {
    const account = getTownRightAccount("mill", burgId);
    const fee = rn((due * own) / mills, 2);
    if (!account || !(fee > 0)) continue;
    postMarketCash(treasury, -fee, "mill.multure");
    account.change(fee);
  }
}

/** Cap Flour market stock at this many months of local mill capacity so mills do not stockpile indefinitely. */
const FLOUR_STOCK_CAP_MONTHS = 3;

/**
 * Mills every market's tradeable grain, up to `millSacksPerMonth` Flour sacks per mill and the market's Flour
 * stock cap (docs/plan/town-flour-share.md §2). Returns Flour sacks made.
 */
export function settleMilling(): number {
  const goods = getGoods();
  const flour = goods.find(good => good.name === "Flour");
  const grain = goods.find(good => good.tags?.includes("stapleFood"));
  if (!flour || !grain || !isGoodEnabled(flour)) return 0;
  const perBatch = grainPerFlourBatch(flour, grain);
  if (!(perBatch > 0)) return 0;

  const burgs = liveBurgs();
  const dams = damCountsByBurg(burgs);
  const sacksPerMill = Math.max(1, getMarketSettings().millSacksPerMonth);
  let produced = 0;
  for (const market of getMarkets()) {
    const ledger = market.foodLedger;
    if (!ledger) continue;
    const millsByBurg = burgs
      .filter(burg => burg.market === market.i)
      .map(burg => {
        const counts = millCountsForBurg(burg.i!, burgs, dams);
        return { burgId: burg.i!, mills: counts.wind * (counts.windUtilization ?? 1) + counts.water };
      })
      .filter(entry => entry.mills > 0);
    const mills = millsByBurg.reduce((sum, entry) => sum + entry.mills, 0);
    if (mills <= 0) continue;
    const currentFlourStock = Math.max(0, market.goods[flour.i]?.stock ?? 0);
    const capacity = mills * sacksPerMill;
    const stockCap = capacity * FLOUR_STOCK_CAP_MONTHS;
    const maxBatches = Math.min(capacity, Math.max(0, stockCap - currentFlourStock));
    if (!(maxBatches > 0)) continue;
    const drawn = drawTradeableGrain(ledger, maxBatches * perBatch);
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
  }
  return rn(produced, 2);
}
