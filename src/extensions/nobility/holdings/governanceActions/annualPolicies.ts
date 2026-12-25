/** The yearly effects of a holding's justice and forest policy. */

import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import { getRightOwnerAccount } from "@/extensions/economy/generators/rightsOwnership";
import { debitRuralHouseholdWealth } from "@/extensions/economy/generators/ruralHouseholdWealth";
import { rn } from "@/extensions/hostUtils";
import type { NobleHoldingGovernanceState } from "../governanceTypes";
import type { NobleHolding } from "../types";
import { estimateHoldingAnnualRent } from "./actionCosts";
import { changeBurgSecurity, findPrimaryMarketForHolding, getHolderCharacter } from "./holdingSurroundings";
import { transferLordExpense } from "./lordExpense";

/**
 * Annual settlement of ongoing justice/forest fiscal & security effects for a holding.
 */
export function settleHoldingAnnualPolicies(holding: NobleHolding, gov: NobleHoldingGovernanceState): void {
  const annualRent = estimateHoldingAnnualRent(holding);
  const holder = getHolderCharacter(holding);

  if (gov.forestAccessPolicy === "enclosed" && holder) {
    holder.prestige = (holder.prestige ?? 0) + 1;
  }

  if (gov.justicePolicy === "fair") {
    transferLordExpense(holding, rn(annualRent * 0.05, 2), "governance.justice.fair", "rural");
    changeBurgSecurity(holding, 3, 85);
  } else if (gov.justicePolicy === "extortive") {
    const fineTarget = rn(annualRent * 0.12, 2);
    if (isEconomyContextReady() && fineTarget > 0) {
      const market = findPrimaryMarketForHolding(holding);
      const lordAccount = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
      if (market && lordAccount) {
        const collected = debitRuralHouseholdWealth(market, fineTarget, "governance.justice.extortive");
        if (collected > 0) lordAccount.change(collected, "governance.justice.extortive");
      }
    }
    changeBurgSecurity(holding, -2, 100);
  }
}
