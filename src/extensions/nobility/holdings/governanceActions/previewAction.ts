/** Cost, eligibility and expected effect of an action, without doing it. */

import {
  getCurrentMonth,
  getCurrentYear,
  getHoldingGovernance,
  hasNobilityContext
} from "@/extensions/nobility/nobilityContext";
import type { GovernanceActionId } from "../governanceTypes";
import { createDefaultHoldingGovernanceState } from "../governanceTypes";
import {
  ACTION_CATEGORIES,
  ACTION_SUPPORTS_LABOR_MODE,
  getBaseCostAndDuration,
  INFRASTRUCTURE_ACTIONS
} from "./actionCatalog";
import { scaleActionCost } from "./actionCosts";
import { pickTargetBurg, pickTargetCell } from "./actionTargets";
import type { GovernanceActionOptions, GovernanceActionPreview, GovernanceLaborMode } from "./actionTypes";
import { findBlockReason } from "./blockReason";
import { ordinalMonth } from "./calendar";
import { getCellCoHolders } from "./holdingCells";
import { findActiveHolding } from "./ledgerSnapshot";
import { getLordBalance } from "./lordExpense";
import { getSentimentDeltas } from "./sentiment";

/** Preview cost, eligibility, duration, and expected sentiment deltas for a governance action. */
export function previewGovernanceAction(
  holdingId: number,
  actionId: GovernanceActionId,
  options: GovernanceActionOptions = {}
): GovernanceActionPreview | null {
  if (!hasNobilityContext()) return null;
  const holding = findActiveHolding(holdingId);
  if (!holding || holding.holderKind === "crown") return null;

  // A preview must not write: read the stored state, or the defaults a first action would create.
  const gov = getHoldingGovernance(holding.id) ?? createDefaultHoldingGovernanceState(holding.id);
  const currentYear = getCurrentYear();
  const currentMonth = getCurrentMonth();
  const supportsLaborMode = ACTION_SUPPORTS_LABOR_MODE.has(actionId);
  const laborMode: GovernanceLaborMode =
    actionId === "forced_reclamation"
      ? "corvee"
      : supportsLaborMode && options.laborMode === "corvee"
        ? "corvee"
        : "paid";

  const targetCellId = pickTargetCell(holding, actionId, options.targetCellId);
  const targetBurg = pickTargetBurg(holding, options.targetBurgId);
  const {
    baseCost,
    durationMonths: rawDurationMonths,
    cooldownMonths
  } = getBaseCostAndDuration(actionId, laborMode, options);
  const durationMonths =
    rawDurationMonths > 0 && gov.rebellionStage === "grumbling" && laborMode === "corvee"
      ? Math.ceil(rawDurationMonths * 1.25)
      : rawDurationMonths;
  const estimatedCost = scaleActionCost(baseCost, holding, targetCellId);
  const lordBalance = getLordBalance(holding);
  const coHolderCount =
    INFRASTRUCTURE_ACTIONS.has(actionId) && targetCellId !== undefined
      ? getCellCoHolders(holding.id, targetCellId).length
      : 0;
  const sentiment = getSentimentDeltas(actionId, holding, laborMode, options, targetCellId);

  const reason = findBlockReason({
    holding,
    gov,
    actionId,
    options,
    laborMode,
    currentYear,
    nowOrdinal: ordinalMonth(currentYear, currentMonth),
    targetCellId,
    targetBurg,
    durationMonths,
    estimatedCost,
    lordBalance
  });

  return {
    actionId,
    category: ACTION_CATEGORIES[actionId],
    canExecute: reason === undefined,
    reason,
    supportsLaborMode,
    laborMode,
    durationMonths,
    estimatedCost,
    lordBalance,
    targetCellId,
    targetBurgId: targetBurg?.i,
    coHolderCount,
    ...sentiment,
    cooldownMonths
  };
}
