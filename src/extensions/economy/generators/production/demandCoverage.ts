import { isWinterSlaughterExperimentEnabled } from "@/extensions/economy/context/winterSlaughter";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { consumerCoverageForCategory } from "../craftDemandCalibration";
import { DEMAND_PRIORITY, type DemandCategory, type Good } from "../goods-generator";
import { type LuxuryTier, luxuryTierOf } from "../luxuryTiers";
import { isTownSoapDemandGood } from "../townSoap";
import type { DemandEffect, DemandFocus, DemandGoodCandidate, ProductionIndex } from "./productionTypes";

/**
 * What each good covers of the towns' demand categories, read by their purchases and their crafts
 * alike. Under calibration it is the calibrated coverage the market prices use
 * (consumerCoverageForCategory, docs/plan/town-demand-coverage.md): a good another ledger
 * accounts for (Sails by the shipwrights' orders, Arms by the military ledger, Boots by the
 * household floor) is not also bought or made for a category.
 */
export function buildDemandCoverageByGood(goods: Good[]): number[][] {
  const demandCoverageByGood: number[][] = [];
  const applyCalibration = getEconomyCalibrationState().applyCalibration;

  for (const good of goods) {
    const coverage: number[] = Array(DEMAND_PRIORITY.length).fill(0);
    // The towns' soap is drawn by their households' own need (townSoap.ts), not a category's.
    if (isTownSoapDemandGood(good)) {
      demandCoverageByGood[good.i] = coverage;
      continue;
    }
    for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
      coverage[category] = consumerCoverageForCategory(
        good,
        DEMAND_PRIORITY[category] as DemandCategory,
        applyCalibration
      );
    }
    demandCoverageByGood[good.i] = coverage;
  }

  return demandCoverageByGood;
}

/**
 * The share of each category's per-head target still left to the towns' category purchases: the
 * calibrated coverage over the catalogue's. The goods another ledger accounts for take their part
 * of the target with them, so it does not fall on the few goods left in the category (Tar alone in
 * military, docs/plan/town-demand-coverage.md §4). 1 with calibration off.
 */
export function buildDemandTargetScale(goods: Good[], demandCoverageByGood: number[][]): number[] {
  const calibrated = Array(DEMAND_PRIORITY.length).fill(0);
  const catalogue = Array(DEMAND_PRIORITY.length).fill(0);
  for (const good of goods) {
    if (isTownSoapDemandGood(good)) continue;
    for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
      catalogue[category] += good.demandCoverage?.[DEMAND_PRIORITY[category] as DemandCategory] || 0;
      calibrated[category] += demandCoverageByGood[good.i]?.[category] || 0;
    }
  }
  return catalogue.map((total, category) => (total > 0 ? Math.min(1, calibrated[category] / total) : 1));
}

export function scaleDemandTargets(targets: number[], index: ProductionIndex): number[] {
  return targets.map((target, category) => target * (index.demandTargetScale[category] ?? 1));
}

export function buildDemandGoodsByCategory(goods: Good[], demandCoverageByGood: number[][]): DemandGoodCandidate[][] {
  const demandGoodsByCategory: DemandGoodCandidate[][] = Array.from({ length: DEMAND_PRIORITY.length }, () => []);

  for (const good of goods) {
    const coverage = demandCoverageByGood[good.i];
    if (isWinterSlaughterExperimentEnabled() && good.tags.includes("liveAnimal") && good.tags.includes("food"))
      continue;
    if (!coverage) continue;

    for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
      const coverageWeight = coverage[category] || 0;
      if (coverageWeight <= 0) continue;
      demandGoodsByCategory[category].push({ good, goodId: good.i, coverageWeight });
    }
  }

  for (const candidates of demandGoodsByCategory) {
    candidates.sort(
      (a, b) => b.coverageWeight - a.coverageWeight || a.good.value - b.good.value || a.goodId - b.goodId
    );
  }

  return demandGoodsByCategory;
}

export function calculateDemandCoverage(
  inventory: Record<number, number> | number[],
  demandCoverageByGood: number[][]
): number[] {
  const demandCoverage: number[] = Array(DEMAND_PRIORITY.length).fill(0);

  for (const goodIdStr in inventory) {
    const goodId = +goodIdStr;
    const amount = inventory[goodId] || 0;
    if (amount <= 0) continue;

    addDemandCoverage(demandCoverage, goodId, amount, demandCoverageByGood);
  }

  return demandCoverage;
}

export function addDemandCoverage(
  demandCoverage: number[],
  goodId: number,
  amount: number,
  demandCoverageByGood: number[][]
): void {
  if (!amount) return;

  const coverage = demandCoverageByGood[goodId];
  if (!coverage) return;
  for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
    const coveredAmount = coverage[category] || 0;
    if (!coveredAmount) continue;
    demandCoverage[category] += amount * coveredAmount;
  }
}

export function getDemandFocus(demandTargets: number[], demandCoverage: number[]): DemandFocus | null {
  for (let categoryIndex = 0; categoryIndex < DEMAND_PRIORITY.length; categoryIndex++) {
    const shortage = Math.max(0, demandTargets[categoryIndex] - demandCoverage[categoryIndex]);
    if (shortage <= 0.001) continue;

    return {
      category: DEMAND_PRIORITY[categoryIndex] as DemandCategory,
      categoryIndex,
      shortage
    };
  }

  return null;
}

export function getDemandEffect(
  good: Good,
  demandFocus: DemandFocus | null,
  demandCoverageByGood: number[][],
  luxuryWeights: Record<LuxuryTier, number> | null = null
): DemandEffect {
  if (!demandFocus) return { multiplier: 1, category: null };

  let coverageWeight = demandCoverageByGood[good.i]?.[demandFocus.categoryIndex] || 0;
  // A town's luxury shortage favours the price tiers it buys (docs/plan/luxury-value-demand.md §3.4).
  if (luxuryWeights && demandFocus.category === "luxury") coverageWeight *= luxuryWeights[luxuryTierOf(good)];
  if (!coverageWeight) return { multiplier: 1, category: null };

  const multiplier = 1 + coverageWeight * demandFocus.shortage;
  return {
    multiplier,
    category: demandFocus.category
  };
}
