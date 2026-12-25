/** Actions that take effect at once. */

import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import { postBurgCash } from "@/extensions/economy/generators/accounts";
import { getRightOwnerAccount } from "@/extensions/economy/generators/rightsOwnership";
import { debitRuralHouseholdWealth } from "@/extensions/economy/generators/ruralHouseholdWealth";
import { rn } from "@/extensions/hostUtils";
import type { GovernanceActionId, NobleHoldingGovernanceState } from "../governanceTypes";
import type { NobleHolding } from "../types";
import { MILL_MULTURE_PRESETS } from "./actionCatalog";
import { estimateHoldingAnnualRent } from "./actionCosts";
import { pickTargetBurg } from "./actionTargets";
import type { GovernanceActionOptions, GovernanceActionPreview } from "./actionTypes";
import { releaseGranaryReserve } from "./granary";
import { findPrimaryMarketForHolding } from "./holdingSurroundings";
import { clamp, round3 } from "./numbers";
import { applySentimentDelta } from "./sentiment";

/** Half a year's rent, first from the peasants and then from the town. */
function levyTallage(holding: NobleHolding): void {
  const targetAmount = rn(estimateHoldingAnnualRent(holding) * 0.5, 2);
  if (isEconomyContextReady() && targetAmount > 0) {
    const market = findPrimaryMarketForHolding(holding);
    const lordAccount = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
    if (lordAccount) {
      let collected = 0;
      if (market) {
        collected += debitRuralHouseholdWealth(market, targetAmount * 0.7, "governance.tallage");
      }
      const burg = pickTargetBurg(holding);
      if (burg && (burg.treasury ?? 0) > 0 && collected < targetAmount) {
        const fromBurg = rn(Math.min(burg.treasury ?? 0, targetAmount - collected), 2);
        if (fromBurg > 0) {
          postBurgCash(burg, -fromBurg, "governance.tallage");
          collected = rn(collected + fromBurg, 2);
        }
      }
      if (collected > 0) lordAccount.change(collected, "governance.tallage");
    }
  }
}

export function applyImmediateAction(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState,
  actionId: GovernanceActionId,
  options: GovernanceActionOptions,
  preview: GovernanceActionPreview,
  currentYear: number
): NobleHoldingGovernanceState {
  let next = gov;
  switch (actionId) {
    case "granary_relief": {
      if (options.granaryMode === "release") {
        next = { ...releaseGranaryReserve(holding, next, 0.5), lastDisasterReliefYear: currentYear };
      }
      // The stockpile purchase itself ran in executeGovernanceAction, before the price was posted.
      next = applySentimentDelta(next, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
      break;
    }
    case "set_banality_mill": {
      const override =
        options.millMultureOverride === undefined ? MILL_MULTURE_PRESETS.customary : options.millMultureOverride;
      next = {
        ...next,
        millMultureOverride: override === null ? null : clamp(override, 0.01, 0.25)
      };
      break;
    }
    case "levy_extra_tallage": {
      levyTallage(holding);
      next = applySentimentDelta(next, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
      break;
    }
    case "set_rent_and_remission": {
      if (options.remission) {
        next = {
          ...next,
          rentRemissionUntilYear: Math.max(next.rentRemissionUntilYear ?? 0, currentYear),
          lastDisasterReliefYear: currentYear
        };
        next = applySentimentDelta(next, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
      } else if (options.customaryRentDelta !== undefined) {
        next = {
          ...next,
          customaryRentDelta: round3(clamp(options.customaryRentDelta, -0.08, 0.12))
        };
      }
      break;
    }
    case "set_corvee_commutation": {
      if (options.burdenCorvee !== undefined) {
        next = {
          ...next,
          burdenCorvee: options.burdenCorvee
        };
      }
      break;
    }
    case "set_forest_policy": {
      if (options.forestAccessPolicy) {
        next = {
          ...next,
          forestAccessPolicy: options.forestAccessPolicy
        };
      }
      break;
    }
    case "set_manorial_justice": {
      if (options.justicePolicy) {
        next = {
          ...next,
          justicePolicy: options.justicePolicy
        };
      }
      break;
    }
    default:
      break;
  }
  return next;
}
