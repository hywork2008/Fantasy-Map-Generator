/** Money that lords pay for their actions. */

import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import { postBurgCash, postMarketCash, postStateCash } from "@/extensions/economy/generators/accounts";
import { getRightOwnerAccount } from "@/extensions/economy/generators/rightsOwnership";
import { creditRuralHouseholdWealth } from "@/extensions/economy/generators/ruralHouseholdWealth";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { ensureHoldingGovernance, getWorldContext, setHoldingGovernance } from "@/extensions/nobility/nobilityContext";
import type { NobleHolding } from "../types";
import type { GovernanceActionPreview } from "./actionTypes";
import { getCellCoHolders } from "./holdingCells";
import { findMarketForCell, findPrimaryMarketForHolding, getHolderCharacter } from "./holdingSurroundings";
import { applySentimentDelta } from "./sentiment";

export function getLordBalance(holding: NobleHolding): number {
  if (!isEconomyContextReady()) return 0;
  const account = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  return account?.balance ?? 0;
}

function decideCoHolderContribution(coHolding: NobleHolding, contribution: number): boolean {
  if (!(contribution > 0) || !isEconomyContextReady()) return false;
  const account = getRightOwnerAccount({ kind: "holding", id: coHolding.id }, coHolding.stateId);
  if (!account || account.balance < contribution * 1.25) return false;
  const character = getHolderCharacter(coHolding);
  const compassion = character?.personality?.compassion ?? 50;
  const greed = character?.personality?.greed ?? 50;
  const honor = character?.personality?.honor ?? 50;
  const score = compassion * 0.5 + honor * 0.35 - greed * 0.55;
  return score >= 5;
}

export function transferLordExpense(
  holding: NobleHolding,
  amount: number,
  channel: string,
  destination: "rural" | "market" | "burg" | "state",
  targetCellId?: number,
  targetBurg?: Burg
): number {
  if (!(amount > 0) || !isEconomyContextReady()) return 0;
  const account = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  if (!account) return 0;
  const paid = rn(Math.min(Math.max(0, account.balance), amount), 2);
  if (!(paid > 0)) return 0;

  const market =
    (targetCellId !== undefined ? findMarketForCell(targetCellId) : undefined) ?? findPrimaryMarketForHolding(holding);
  const state = getWorldContext().pack.states?.[holding.stateId];

  if (destination === "rural" && market?.foodLedger) {
    account.change(-paid, channel);
    creditRuralHouseholdWealth(market, paid, channel);
    return paid;
  }
  if (destination === "burg" && targetBurg) {
    account.change(-paid, channel);
    postBurgCash(targetBurg, paid, channel);
    return paid;
  }
  if (destination === "state" && state?.i && !state.removed) {
    account.change(-paid, channel);
    postStateCash(state, paid, channel);
    return paid;
  }
  if (market?.marketTreasury) {
    account.change(-paid, channel);
    postMarketCash(market.marketTreasury, paid, channel);
    return paid;
  }
  if (state?.i && !state.removed) {
    account.change(-paid, channel);
    postStateCash(state, paid, channel);
    return paid;
  }
  return 0;
}

/**
 * Asks the lords who share the target cell for their part of the work; returns what they paid.
 * Only for indivisible physical infrastructure.
 */
export function collectCoHolderContributions(
  holding: NobleHolding,
  preview: GovernanceActionPreview,
  targetBurg: Burg | undefined
): number {
  const { actionId, estimatedCost: totalCost, targetCellId } = preview;
  if (targetCellId === undefined) return 0;
  let coHolderContributed = 0;
  const coHolders = getCellCoHolders(holding.id, targetCellId);
  for (const { holding: coHolding, basisPoints } of coHolders) {
    const requested = rn(totalCost * (basisPoints / 10_000), 2);
    if (!decideCoHolderContribution(coHolding, requested)) continue;
    const paid = transferLordExpense(
      coHolding,
      requested,
      `governance.${actionId}.coholder`,
      actionId === "urban_sanitation_roads" ? "burg" : "rural",
      targetCellId,
      targetBurg
    );
    if (paid > 0) {
      coHolderContributed = rn(coHolderContributed + paid, 2);
      // Only contributing lords gain opinion / trust (§4 Economy contract #2).
      const coGov = ensureHoldingGovernance(coHolding.id);
      setHoldingGovernance(
        coHolding.id,
        applySentimentDelta(coGov, Math.max(0, preview.opinionDelta * 0.5), Math.max(0, preview.trustDelta * 0.5), 0)
      );
    }
  }
  return coHolderContributed;
}
