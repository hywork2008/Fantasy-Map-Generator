/** Carry out one governance action. */

import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import {
  ensureHoldingGovernance,
  getCurrentMonth,
  getCurrentYear,
  getWorldContext,
  setHoldingGovernance
} from "@/extensions/nobility/nobilityContext";
import type { GovernanceActionId, HoldingProject, NobleHoldingGovernanceState } from "../governanceTypes";
import { INFRASTRUCTURE_ACTIONS } from "./actionCatalog";
import type { GovernanceActionOptions, GovernanceActionPreview, GovernanceActionResult } from "./actionTypes";
import { ordinalMonth } from "./calendar";
import { addGranaryReserve, purchaseGranaryGrain } from "./granary";
import { applyImmediateAction } from "./immediateActions";
import { findActiveHolding } from "./ledgerSnapshot";
import { collectCoHolderContributions, transferLordExpense } from "./lordExpense";
import { previewGovernanceAction } from "./previewAction";
import { applySentimentDelta } from "./sentiment";

/** Who earns the money that the lord spends. */
function expenseDestination(actionId: GovernanceActionId): "market" | "state" | "burg" | "rural" {
  if (actionId === "granary_relief" || actionId === "agtech_patronage") return "market";
  if (actionId === "grant_market_charter") return "state";
  if (actionId === "urban_sanitation_roads") return "burg";
  return "rural";
}

/** Opens the timed project; labour services are resented at once, paid work is thanked for when it is done. */
function startProject(
  gov: NobleHoldingGovernanceState,
  preview: GovernanceActionPreview,
  project: HoldingProject,
  currentYear: number
): NobleHoldingGovernanceState {
  let next: NobleHoldingGovernanceState = { ...gov, activeProjects: [...gov.activeProjects, project] };
  if (preview.actionId === "chartered_assart") {
    next = { ...next, rentRemissionUntilYear: Math.max(next.rentRemissionUntilYear ?? 0, currentYear + 3) };
  }
  if (preview.laborMode === "corvee" || preview.actionId === "forced_reclamation") {
    next = applySentimentDelta(next, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
  }
  return next;
}

/** Execute one of the 16 domain governance actions on `holdingId`. */
export function executeGovernanceAction(
  holdingId: number,
  actionId: GovernanceActionId,
  options: GovernanceActionOptions = {}
): GovernanceActionResult {
  const preview = previewGovernanceAction(holdingId, actionId, options);
  if (!preview) {
    return { ok: false, actionId, holdingId, message: "Holding not found.", spent: 0, coHolderContributed: 0 };
  }
  if (!preview.canExecute) {
    return {
      ok: false,
      actionId,
      holdingId,
      message: `Action unavailable (${preview.reason ?? "blocked"}).`,
      spent: 0,
      coHolderContributed: 0
    };
  }

  const holding = findActiveHolding(holdingId);
  if (!holding) {
    return { ok: false, actionId, holdingId, message: "Holding not found.", spent: 0, coHolderContributed: 0 };
  }

  let gov = ensureHoldingGovernance(holding.id);
  const currentYear = getCurrentYear();
  const currentMonth = getCurrentMonth();
  const nowOrdinal = ordinalMonth(currentYear, currentMonth);
  const targetBurg = preview.targetBurgId
    ? (getWorldContext().pack.burgs?.[preview.targetBurgId] as Burg | undefined)
    : undefined;

  // Co-holders share the cost of indivisible physical infrastructure.
  const coHolderContributed =
    preview.estimatedCost > 0 && INFRASTRUCTURE_ACTIONS.has(actionId) && options.requestCoHolderContribution
      ? collectCoHolderContributions(holding, preview, targetBurg)
      : 0;

  const initiatorCost = rn(Math.max(0, preview.estimatedCost - coHolderContributed), 2);
  let spent = 0;
  if (actionId === "granary_relief" && options.granaryMode !== "release") {
    // The reserve is bought out of the market's granary: grain leaves the market, the price reaches it.
    const purchase = purchaseGranaryGrain(holding, initiatorCost);
    if (!(purchase.units > 0)) {
      return {
        ok: false,
        actionId,
        holdingId,
        message: "Action unavailable (no grain to buy).",
        spent: 0,
        coHolderContributed: 0
      };
    }
    spent = purchase.paid;
    gov = addGranaryReserve(gov, purchase.byGood, purchase.unitCost);
  } else if (initiatorCost > 0) {
    spent = transferLordExpense(
      holding,
      initiatorCost,
      `governance.${actionId}`,
      expenseDestination(actionId),
      preview.targetCellId,
      targetBurg
    );
  }

  // Apply immediate policy / instant actions or enqueue timed projects.
  let projectStarted: HoldingProject | undefined;
  if (preview.durationMonths > 0) {
    projectStarted = {
      id: `${holding.id}:${actionId}:${nowOrdinal}:${gov.activeProjects.length + 1}`,
      actionId,
      targetCellId: preview.targetCellId,
      targetBurgId: preview.targetBurgId,
      laborMode: preview.laborMode,
      remainingMonths: preview.durationMonths,
      totalMonths: preview.durationMonths,
      spentPurse: rn(spent + coHolderContributed, 2)
    };
    gov = startProject(gov, preview, projectStarted, currentYear);
  } else {
    gov = applyImmediateAction(holding, gov, actionId, options, preview, currentYear);
  }

  if (preview.cooldownMonths > 0) {
    gov = {
      ...gov,
      cooldownUntilMonth: {
        ...gov.cooldownUntilMonth,
        [actionId]: nowOrdinal + preview.cooldownMonths
      }
    };
  }

  setHoldingGovernance(holding.id, gov);
  return {
    ok: true,
    actionId,
    holdingId: holding.id,
    message: projectStarted ? `Started ${actionId} (${projectStarted.totalMonths} months).` : `Applied ${actionId}.`,
    spent,
    coHolderContributed,
    projectStarted
  };
}
