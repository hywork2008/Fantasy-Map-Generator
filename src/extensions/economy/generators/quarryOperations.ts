import {
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getQuarryOperations,
  getWorldContext,
  setQuarryOperations
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketValue, settleExtractionPayment } from "./extractionPayments";
import { isGoodEnabled } from "./goods-generator";
import { Markets } from "./markets-generator";
import {
  EXTRACTION_UNSOLD_PRICE_RATIO,
  getHiringShareAtPrices,
  getMarketPriceRatio,
  type HiringPrice,
  recordHiringPrices
} from "./mineOperations";
import type { QuarryOperation } from "./quarryOperationsTypes";

/** Mirrors goods-generator.ts's Stone `distribution` height gate (`minHeight(40)`). */
const STONE_QUARRY_MIN_HEIGHT = 40;
/** Mirrors goods-generator.ts's Marble `distribution` height gate (`minHeight(60)`). */
const MARBLE_QUARRY_MIN_HEIGHT = 60;
/** A burg needs at least this share of quarriable neighbor cells to host a quarry. */
const MIN_STONE_RATIO = 0.15;
/** Base headcount a quarry needs even at minimal site quality (hauling, site upkeep). */
const REQUIRED_WORKERS_BASE = 3;
/** Additional headcount per combined stone+marble ratio point to run at full extractionFactor. */
const REQUIRED_WORKERS_PER_RATIO = 12;
const BASE_ANNUAL_STONE_TONS_PER_WORKER = 12;
const BASE_ANNUAL_MARBLE_TONS_PER_WORKER = 3;
/** How much toolsInvestmentStock=1 (a future ConstructionTechInvestment) raises extractionFactor. */
const QUARRY_TECH_BONUS_MAX = 0.3;

export interface QuarryCandidate {
  burgId: number;
  /** Share of the burg's immediate neighbor cells tall/rocky enough for building stone, 0..1. */
  stoneRatio: number;
  /** Share of the burg's immediate neighbor cells tall enough for marble, 0..1. */
  marbleRatio: number;
}

export type { QuarryOperation } from "./quarryOperationsTypes";

/**
 * Headcount needed to run a quarry site at full capacity. Reused by `produceMonth()` and by
 * the annual Burg-anchored employment reconciliation in `basicEmployment.ts`
 * (docs/plan/urban-construction-industry.md §3.2, Phase 1).
 */
export function getQuarryRequiredWorkers(candidate: Pick<QuarryCandidate, "stoneRatio" | "marbleRatio">): number {
  return (
    REQUIRED_WORKERS_BASE + Math.round((candidate.stoneRatio + candidate.marbleRatio) * REQUIRED_WORKERS_PER_RATIO)
  );
}

/**
 * Candidate site scoring (docs/plan/urban-construction-industry.md §3.2, decision D3): unlike
 * ore's MineralDeposit/MineralGeologicalProvince, building stone is a continuous terrain-height
 * fact rather than a rare clustered vein, so this scores each burg's immediate neighbor ring
 * directly instead of running a separate geological-province classifier — the same lightweight
 * approach shipbuilding's computeShipyardCandidates() uses for forest/timber siting.
 *
 * The height gates mirror the Stone/Marble `distribution` predicates in goods-generator.ts
 * (`minHeight(40)`, `minHeight(60)`), but drop their `elevation()` half: that term is a random
 * per-cell "does this bonus-good scatter roll land here" gate for Goods.generate(), not a
 * geological viability check, and would make site scoring nondeterministic.
 *
 * Pure derived data — reads pack.burgs/cells, mutates nothing.
 */
export function computeQuarryCandidates(): QuarryCandidate[] {
  const { pack } = getWorldContext();
  if (!pack.burgs) return [];

  const candidates: QuarryCandidate[] = [];
  for (const burg of pack.burgs) {
    if (!burg.i || burg.removed) continue;

    const neighbors = pack.cells.c[burg.cell] ?? [];
    if (!neighbors.length) continue;

    const stoneCount = neighbors.filter(n => (pack.cells.h[n] ?? 0) >= STONE_QUARRY_MIN_HEIGHT).length;
    const marbleCount = neighbors.filter(n => (pack.cells.h[n] ?? 0) >= MARBLE_QUARRY_MIN_HEIGHT).length;
    const stoneRatio = stoneCount / neighbors.length;
    const marbleRatio = marbleCount / neighbors.length;
    if (stoneRatio < MIN_STONE_RATIO) continue;

    candidates.push({ burgId: burg.i, stoneRatio: rn(stoneRatio, 2), marbleRatio: rn(marbleRatio, 2) });
  }
  return candidates;
}

/** The goods a quarry hires its crew for, Stone and its Marble, weighted by a worker's yearly value, at this month's prices. */
export function getQuarryHiringPrices(operation: Pick<QuarryOperation, "marketId" | "marbleRatio">): HiringPrice[] {
  const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
  const stoneGood = goodsByName.get("stone");
  const marbleGood = operation.marbleRatio > 0 ? goodsByName.get("marble") : undefined;
  const prices: HiringPrice[] = [];
  if (stoneGood && isGoodEnabled(stoneGood) && stoneGood.value > 0) {
    prices.push({
      goodId: stoneGood.i,
      weight: BASE_ANNUAL_STONE_TONS_PER_WORKER * stoneGood.value,
      ratio: getMarketPriceRatio(operation.marketId, stoneGood)
    });
  }
  if (marbleGood && isGoodEnabled(marbleGood) && marbleGood.value > 0) {
    prices.push({
      goodId: marbleGood.i,
      weight: BASE_ANNUAL_MARBLE_TONS_PER_WORKER * operation.marbleRatio * marbleGood.value,
      ratio: getMarketPriceRatio(operation.marketId, marbleGood)
    });
  }
  return prices;
}

/**
 * Share of its crew a quarry keeps hired at its market's prices, mirroring `getMineHiringShare()`, at the mean
 * price of the months it recorded (`getHiringPriceRatio()`, docs/plan/iron-supply.md §26.11).
 * Keeps a minimal skeleton crew (`MINE_MIN_HIRING_SHARE`) even at the price floor so monthly
 * `produceMonth()` can resume quarrying immediately once Stone prices recover instead of stalling
 * for up to a full year between annual employment reconciliations.
 */
export function getQuarryHiringShare(
  operation: Pick<QuarryOperation, "marketId" | "marbleRatio" | "priceRatioMonths">
): number {
  return getHiringShareAtPrices(operation, getQuarryHiringPrices(operation), true);
}

/**
 * Persistent, Burg-anchored quarry sites feeding Stone/Marble supply alongside (not replacing —
 * §7 未決定事項 1 decision "併存させる") the legacy chance/distribution scatter those Goods
 * already carry. Mirrors MineOperationsModule's generate()/clear()/produceMonth() shape, but
 * without reserve depletion: unlike rare ore veins, building stone is deliberately common and
 * is not modeled as an exhaustible deposit in Phase 1.
 */
export class QuarryOperationsModule {
  generate(): void {
    const marketColumn = getMarketCellColumn();
    const marketById = new Set(getMarkets().map(market => market.i));
    const previousByBurg = new Map(getQuarryOperations().map(operation => [operation.burgId, operation]));
    const operations: QuarryOperation[] = [];

    for (const candidate of computeQuarryCandidates()) {
      const burg = getWorldContext().pack.burgs[candidate.burgId];
      if (!burg || burg.removed) continue;
      const marketId = marketColumn[burg.cell] || burg.market || 0;
      if (!marketId || !marketById.has(marketId)) continue;

      const previous = previousByBurg.get(candidate.burgId);
      operations.push({
        i: operations.length + 1,
        burgId: candidate.burgId,
        marketId,
        // Newly opened quarries staff up immediately; annual reconciliation
        // (basicEmployment.ts) pulls this back toward the Burg's actually-available adults.
        quarryWorkers: previous?.quarryWorkers ?? getQuarryRequiredWorkers(candidate),
        stoneRatio: candidate.stoneRatio,
        marbleRatio: candidate.marbleRatio,
        toolsInvestmentStock: previous?.toolsInvestmentStock ?? 0,
        ...(previous?.priceRatioMonths && previous.marketId === marketId
          ? { priceRatioMonths: previous.priceRatioMonths }
          : {}),
        annualOutputTons: {},
        active: true
      });
    }

    setQuarryOperations(operations);
  }

  clear(): void {
    setQuarryOperations([]);
  }

  /** Settles one Economy production month into market stock, mirroring MineOperations.produceMonth(). */
  produceMonth(): void {
    const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
    const stoneGood = goodsByName.get("stone");
    const marbleGood = goodsByName.get("marble");

    for (const operation of getQuarryOperations()) {
      if (!operation.active) continue;
      recordHiringPrices(operation, getQuarryHiringPrices(operation));

      const requiredWorkers = getQuarryRequiredWorkers(operation);
      const workerFactor = Math.min(1, operation.quarryWorkers / requiredWorkers);
      const investmentBonus = 1 + QUARRY_TECH_BONUS_MAX * (operation.toolsInvestmentStock ?? 0);
      const extractionFactor = Math.max(0, Math.min(1, workerFactor * investmentBonus));

      const annualOutputTons: QuarryOperation["annualOutputTons"] = {};
      let outputValue = 0;

      if (
        stoneGood &&
        isGoodEnabled(stoneGood) &&
        getMarketPriceRatio(operation.marketId, stoneGood) > EXTRACTION_UNSOLD_PRICE_RATIO
      ) {
        const monthlyStone = (BASE_ANNUAL_STONE_TONS_PER_WORKER * operation.quarryWorkers * extractionFactor) / 12;
        const supplied = Markets.addMineSupply(operation.marketId, stoneGood.i, monthlyStone);
        if (supplied > 0) annualOutputTons.stone = rn(supplied * 12, 2);
        outputValue += getMarketValue(operation.marketId, stoneGood.i, supplied, stoneGood.value);
      }

      if (
        marbleGood &&
        isGoodEnabled(marbleGood) &&
        operation.marbleRatio > 0 &&
        getMarketPriceRatio(operation.marketId, marbleGood) > EXTRACTION_UNSOLD_PRICE_RATIO
      ) {
        const monthlyMarble =
          (BASE_ANNUAL_MARBLE_TONS_PER_WORKER * operation.quarryWorkers * operation.marbleRatio * extractionFactor) /
          12;
        const supplied = Markets.addMineSupply(operation.marketId, marbleGood.i, monthlyMarble);
        if (supplied > 0) annualOutputTons.marble = rn(supplied * 12, 2);
        outputValue += getMarketValue(operation.marketId, marbleGood.i, supplied, marbleGood.value);
      }

      operation.annualOutputTons = annualOutputTons;
      settleExtractionPayment({
        marketId: operation.marketId,
        burgId: operation.burgId,
        // Output is per head (BASE_ANNUAL_STONE_TONS_PER_WORKER), so the slots read as people here.
        people: operation.quarryWorkers,
        outputValue
      });
    }
  }
}

export const QuarryOperations = new QuarryOperationsModule();
