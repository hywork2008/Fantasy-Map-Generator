/**
 * Noble holding domain governance actions (16 medieval actions), project settlement,
 * persistent infrastructure floor composition, co-holder cost sharing, and AI lord selection.
 *
 * Design: docs/plan/nobility-roster-ui-and-domain-governance.md §4, §7.
 *
 * This file is the public entry and keeps the order of the monthly tick; the steps are in `governanceActions/`.
 */

import { getHoldingGovernance, hasNobilityContext, setHoldingGovernance } from "@/extensions/nobility/nobilityContext";
import { runAiHoldingGovernanceAnnual } from "./governanceActions/aiLords";
import { settleHoldingAnnualPolicies } from "./governanceActions/annualPolicies";
import { readLedger, withLedgerSnapshot } from "./governanceActions/ledgerSnapshot";
import { settleCompletedHoldingProjects } from "./governanceActions/projects";

export { MILL_MULTURE_PRESETS } from "./governanceActions/actionCatalog";
export type {
  CoHolderShare,
  GovernanceActionCategory,
  GovernanceActionOptions,
  GovernanceActionPreview,
  GovernanceActionResult,
  GovernanceLaborMode
} from "./governanceActions/actionTypes";
export { runAiHoldingGovernanceAnnual } from "./governanceActions/aiLords";
export { settleHoldingAnnualPolicies } from "./governanceActions/annualPolicies";
export { getHoldingEffectiveRentRate, getHoldingMillMultureShare } from "./governanceActions/effectiveRates";
export { executeGovernanceAction } from "./governanceActions/executeAction";
export { getGranaryReserveUnits, releaseGranaryReserve } from "./governanceActions/granary";
export { getCellCoHolders, getHoldingCellIds } from "./governanceActions/holdingCells";
export {
  applyHoldingInfrastructureFloors,
  applyHoldingSanitationFloors
} from "./governanceActions/infrastructureFloors";
export { withLedgerSnapshot } from "./governanceActions/ledgerSnapshot";
export { previewGovernanceAction } from "./governanceActions/previewAction";
export { settleCompletedHoldingProjects } from "./governanceActions/projects";

/**
 * Monthly/annual driver for governance projects, ongoing annual policies, and AI lord decisions.
 * Called right after `tickHoldingGovernance()` so remainingMonths decrements settle on the same tick.
 */
export function tickHoldingGovernanceActions(options: {
  isAnnualBoundary: boolean;
  playerCharacterId?: number | null;
}): boolean {
  if (!hasNobilityContext()) return false;
  return withLedgerSnapshot(() => tickHoldingGovernanceActionsPass(options));
}

function tickHoldingGovernanceActionsPass(options: {
  isAnnualBoundary: boolean;
  playerCharacterId?: number | null;
}): boolean {
  const holdings = readLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  let changed = false;
  for (const holding of holdings) {
    const current = getHoldingGovernance(holding.id);
    if (!current) continue;
    if (current.activeProjects.some(p => p.remainingMonths <= 0)) {
      const settled = settleCompletedHoldingProjects(holding, current);
      setHoldingGovernance(holding.id, settled);
      changed = true;
    }
    if (options.isAnnualBoundary) {
      settleHoldingAnnualPolicies(holding, getHoldingGovernance(holding.id) ?? current);
      changed = true;
    }
  }

  if (options.isAnnualBoundary) {
    if (runAiHoldingGovernanceAnnual(options.playerCharacterId ?? null) > 0) {
      changed = true;
    }
  }
  return changed;
}
