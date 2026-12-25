/** What a ruler does with the money and the credit of the state. */

import type { TFunction } from "i18next";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import {
  drawHouseholdPurseToPersonal,
  HOUSEHOLD_DRAW_ACTION_CAP,
  issueForeignDebtForRuler,
  issuePublicDebtForRuler,
  negotiateDebtRateForRuler,
  PUBLIC_SEIZE_ACTION_CAP,
  repayPublicDebtForRuler,
  seizePublicTreasuryToPersonal,
  toggleWarFootingForRuler
} from "@/extensions/economy/generators/fiscalAuthority";
import { tip } from "@/extensions/hostServices";
import type { State } from "@/extensions/hostTypes";
import { formatPrice } from "@/extensions/hostUtils";
import type { PlayerCharacterSummary } from "@/extensions/nobility/controllers/playerCharacter";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";
import { translateActionResult } from "@/i18n/simulationText";

/** Runs an action on the ledger of the character's state and re-reads the panel. */
function withStateLedger(summary: PlayerCharacterSummary, t: TFunction, action: (state: State) => void): void {
  const { pack } = getWorldContext();
  const state = pack.states?.[summary.stateId];
  if (!state?.i) {
    tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
    return;
  }
  action(state);
  usePlayerCharacterState.getState().bumpRefreshToken();
}

export function drawHousehold(summary: PlayerCharacterSummary, t: TFunction): void {
  withStateLedger(summary, t, state => {
    const result = drawHouseholdPurseToPersonal(state, summary.id, HOUSEHOLD_DRAW_ACTION_CAP);
    if (result.ok)
      tip(t("messages.playerCharacterPanel.drewHouseholdPurse", { paid: formatPrice(result.paid) }), false, "success");
    else
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldDrawHouseholdFunds"), false, "error");
  });
}

export function seizePublic(summary: PlayerCharacterSummary, t: TFunction): void {
  withStateLedger(summary, t, state => {
    const result = seizePublicTreasuryToPersonal(state, summary.id, PUBLIC_SEIZE_ACTION_CAP);
    if (result.ok)
      tip(
        t("messages.playerCharacterPanel.seizedPublicTreasury", { paid: formatPrice(result.paid) }),
        false,
        "success"
      );
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldSeizePublicFunds"), false, "error");
  });
}

export function toggleWarFooting(summary: PlayerCharacterSummary, t: TFunction): void {
  withStateLedger(summary, t, state => {
    const result = toggleWarFootingForRuler(state, summary.id);
    if (result.ok) {
      tip(
        result.warFooting
          ? t("messages.playerCharacterPanel.warFootingEnabledNext")
          : t("messages.playerCharacterPanel.warFootingDisabled"),
        false,
        "success"
      );
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeWarFooting"), false, "error");
    }
  });
}

export function issueDebt(summary: PlayerCharacterSummary, t: TFunction): void {
  withStateLedger(summary, t, state => {
    const result = issuePublicDebtForRuler(state, summary.id);
    if (result.ok)
      tip(
        t("messages.playerCharacterPanel.issuedPublicDebtInto", { paid: formatPrice(result.paid) }),
        false,
        "success"
      );
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldIssueDebt"), false, "error");
  });
}

export function repayDebt(summary: PlayerCharacterSummary, t: TFunction): void {
  withStateLedger(summary, t, state => {
    const result = repayPublicDebtForRuler(state, summary.id);
    if (result.ok)
      tip(t("messages.playerCharacterPanel.repaidPublicDebt", { paid: formatPrice(result.paid) }), false, "success");
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldRepayDebt"), false, "error");
  });
}

export function negotiateRate(summary: PlayerCharacterSummary, t: TFunction, direction: 1 | -1): void {
  withStateLedger(summary, t, state => {
    const result = negotiateDebtRateForRuler(state, summary.id, direction);
    if (result.ok && result.rate != null) {
      tip(
        direction < 0
          ? t("messages.playerCharacterPanel.negotiatedCheaperCreditCycle", { value: (result.rate * 100).toFixed(2) })
          : t("messages.playerCharacterPanel.acceptedHarsherTermsCycle", { value: (result.rate * 100).toFixed(2) }),
        false,
        "success"
      );
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldRenegotiate"), false, "error");
    }
  });
}

export function issueForeignDebt(summary: PlayerCharacterSummary, t: TFunction): void {
  withStateLedger(summary, t, state => {
    const result = issueForeignDebtForRuler(state, summary.id);
    if (result.ok) {
      tip(
        t("messages.playerCharacterPanel.borrowedFrom", {
          paid: formatPrice(result.paid),
          creditor: result.creditorName || t("messages.playerCharacterPanel.foreignCreditor")
        }),
        false,
        "success"
      );
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldIssueForeignDebt"), false, "error");
    }
  });
}
