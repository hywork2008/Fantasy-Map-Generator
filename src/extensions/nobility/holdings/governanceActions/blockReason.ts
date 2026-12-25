/** Why an action cannot be taken now. */

import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";
import type { GovernanceActionId, NobleHoldingGovernanceState } from "../governanceTypes";
import type { NobleHolding } from "../types";
import { getCellHeadroom } from "./actionTargets";
import type { GovernanceActionOptions, GovernanceLaborMode } from "./actionTypes";
import { getGranaryReserveUnits } from "./granary";
import { getHoldingCellIds } from "./holdingCells";
import { findPrimaryMarketForHolding, getDisasterStageForHolding } from "./holdingSurroundings";

/** The action as it would be carried out. */
export interface PlannedAction {
  readonly holding: NobleHolding;
  readonly gov: NobleHoldingGovernanceState;
  readonly actionId: GovernanceActionId;
  readonly options: GovernanceActionOptions;
  readonly laborMode: GovernanceLaborMode;
  readonly currentYear: number;
  readonly nowOrdinal: number;
  readonly targetCellId: number | undefined;
  readonly targetBurg: Burg | undefined;
  readonly durationMonths: number;
  readonly estimatedCost: number;
  readonly lordBalance: number;
}

/** Remission may be granted again only after this many years have passed since the last one. */
const REMISSION_INTERVAL_YEARS = 2;

/** Rebellion, a charter of liberties, or labour services that were bought out. */
function findTenantObstacle(plan: PlannedAction): string | undefined {
  const { gov, actionId, options, laborMode, currentYear } = plan;
  if (gov.rebellionStage === "uprising") return "uprising_active";
  if (
    (gov.rebellionStage === "evasion" || gov.rebellionStage === "taxRefusal") &&
    (laborMode === "corvee" || actionId === "chartered_assart" || actionId === "forced_reclamation")
  )
    return "rebellion_blocked";

  if (gov.charterLockedUntilYear !== undefined && currentYear <= gov.charterLockedUntilYear) {
    const revokingCorvee = actionId === "set_corvee_commutation" && (options.burdenCorvee ?? 2) > 0;
    const revokingRent =
      actionId === "set_rent_and_remission" && !options.remission && (options.customaryRentDelta ?? 0) > -0.04;
    const revokingJustice = actionId === "set_manorial_justice" && options.justicePolicy !== "fair";
    if (revokingCorvee || revokingRent || revokingJustice) return "charter_locked";
  }

  if (laborMode === "corvee" && gov.burdenCorvee === 0) return "corvee_commuted";
  return undefined;
}

/** The land or the town does not suit the action. */
function findSiteObstacle(plan: PlannedAction): string | undefined {
  const { holding, actionId, targetCellId, targetBurg } = plan;
  if (targetCellId === undefined && getHoldingCellIds(holding).length === 0) return "no_cells";
  if ((actionId === "urban_sanitation_roads" || actionId === "grant_market_charter") && !targetBurg) return "no_burg";
  if (targetCellId === undefined) return undefined;

  const cells = getWorldContext().pack.cells;
  if (actionId === "build_levee") {
    const hasWater = (cells.fl?.[targetCellId] ?? 0) > 0 || (cells.r?.[targetCellId] ?? 0) > 0;
    if (!hasWater) return "no_river";
  }
  if (actionId === "chartered_assart" || actionId === "forced_reclamation") {
    const forest = cells.forestStock?.[targetCellId] ?? cells.forestCover?.[targetCellId] ?? 0;
    const minForest = actionId === "chartered_assart" ? 0.25 : 0.2;
    if (forest < minForest) return "insufficient_forest";
  }
  const headroom = getCellHeadroom(holding, actionId);
  if (headroom && headroom(targetCellId) <= 1e-6) return "fully_developed";
  return undefined;
}

/** Relief is for a crisis, and needs a market or grain in store. */
function findReliefObstacle(plan: PlannedAction): string | undefined {
  const { holding, gov, actionId, options, currentYear } = plan;
  if (actionId === "set_rent_and_remission" && options.remission) {
    if (gov.rentRemissionUntilYear !== undefined && currentYear - gov.rentRemissionUntilYear < REMISSION_INTERVAL_YEARS)
      return "remission_recent";
    if (getDisasterStageForHolding(holding) === "calm") return "no_crisis";
  }
  if (actionId !== "granary_relief") return undefined;
  if (isEconomyContextReady()) {
    const market = findPrimaryMarketForHolding(holding);
    if (!market?.foodLedger || !market.marketTreasury) return "no_market";
  }
  if (options.granaryMode === "release") {
    if (getGranaryReserveUnits(gov) <= 0) return "empty_granary";
    if (getDisasterStageForHolding(holding) === "calm") return "no_crisis";
  }
  return undefined;
}

/** The same work is already under way, or the lord cannot pay. */
function findWorkOrMoneyObstacle(plan: PlannedAction): string | undefined {
  const { gov, actionId, targetCellId, targetBurg, durationMonths, estimatedCost, lordBalance } = plan;
  if (durationMonths > 0) {
    const duplicate = gov.activeProjects.some(
      p => p.actionId === actionId && (p.targetCellId === targetCellId || p.targetBurgId === targetBurg?.i)
    );
    if (duplicate) return "project_in_progress";
  }
  if (estimatedCost > 0 && isEconomyContextReady() && lordBalance < estimatedCost) return "insufficient_funds";
  return undefined;
}

/** The first obstacle in the order the player is told about them; a running cooldown comes before all others. */
export function findBlockReason(plan: PlannedAction): string | undefined {
  const cooldownUntil = plan.gov.cooldownUntilMonth[plan.actionId];
  if (cooldownUntil !== undefined && plan.nowOrdinal < cooldownUntil) return "cooldown";
  return (
    findTenantObstacle(plan) ?? findSiteObstacle(plan) ?? findReliefObstacle(plan) ?? findWorkOrMoneyObstacle(plan)
  );
}
