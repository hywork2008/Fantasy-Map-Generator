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

import {
  getGoods,
  getMarkets,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getSimulationMonth,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getHoldingMillMultureShare } from "@/extensions/nobility/holdings/governanceActions";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postMarketCash } from "./accounts";
import { getCellFaunaHeadcounts, getRuralEcosystemDetail } from "./faunaPopulation";
import { recordFoodMarketIntake, recordFoodProcessingConsumption } from "./foodProcessingLedger";
import { type Good, isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { openQuernRule } from "./grainDietForms";
import { trackGranary } from "./granaryMoves";
import { getLivestockHerdTargets } from "./husbandry";
import type { FoodLedger, Market } from "./marketTypes";
import { breadShareOfCrop } from "./quernRules";
import { getTownRightAccount, getTownRightOwner } from "./rightsOwnership";
import { drawTradeableStapleCrops, getTradeableStapleCropUnits } from "./stapleCropInventory";
import { postStock, setStock } from "./stockMoves";
import {
  getTownMillStocks,
  grainPerFlourBatch,
  liveBurgs,
  sackGrainKg,
  townMillBreadKgYear,
  windmillUtilization
} from "./townMills";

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
