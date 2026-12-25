/** What a lord does with the finances of the seat's domain. */

import type { TFunction } from "i18next";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import {
  adjustDomainLevyForLord,
  cycleDomainPolicyForLord,
  cycleDomainWorksTargetForLord,
  DOMAIN_REMIT_ACTION_CAP,
  DOMAIN_SPEND_ACTION_CAP,
  fundDomainWorksForLord,
  remitDomainToStateTreasury,
  spendDomainTreasury
} from "@/extensions/economy/generators/fiscalAuthority";
import { tip } from "@/extensions/hostServices";
import { formatPrice } from "@/extensions/hostUtils";
import { translateActionResult } from "@/i18n/simulationText";

export function spendDomain(playerCharacterId: number, t: TFunction): void {
  const result = spendDomainTreasury(playerCharacterId, DOMAIN_SPEND_ACTION_CAP);
  if (result.ok)
    tip(t("messages.playerCharacterPanel.spentDomainTreasury", { paid: formatPrice(result.paid) }), false, "success");
  else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldSpendDomainFunds"), false, "error");
  usePlayerCharacterState.getState().bumpRefreshToken();
}

export function remitDomain(playerCharacterId: number, t: TFunction): void {
  const result = remitDomainToStateTreasury(playerCharacterId, DOMAIN_REMIT_ACTION_CAP);
  if (result.ok)
    tip(
      t("messages.playerCharacterPanel.remittedDomainStateTreasury", { paid: formatPrice(result.paid) }),
      false,
      "success"
    );
  else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldRemitDomainFunds"), false, "error");
  usePlayerCharacterState.getState().bumpRefreshToken();
}

export function cycleDomainPolicy(playerCharacterId: number, t: TFunction): void {
  const result = cycleDomainPolicyForLord(playerCharacterId);
  if (result.ok && result.policy) {
    tip(
      t("messages.playerCharacterPanel.domainPolicySet", {
        policy: t(`extensions.playerCharacterPanel.domainPolicies.${result.policy}`)
      }),
      false,
      "success"
    );
  } else {
    tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeDomainPolicy"), false, "error");
  }
  usePlayerCharacterState.getState().bumpRefreshToken();
}

export function adjustDomainLevy(playerCharacterId: number, t: TFunction, direction: 1 | -1): void {
  const result = adjustDomainLevyForLord(playerCharacterId, direction);
  if (result.ok && result.levyRate != null) {
    tip(t("messages.playerCharacterPanel.domainLevySet", { levyRate: result.levyRate }), false, "success");
  } else {
    tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeDomainLevy"), false, "error");
  }
  usePlayerCharacterState.getState().bumpRefreshToken();
}

export function cycleWorksTarget(playerCharacterId: number, t: TFunction): void {
  const result = cycleDomainWorksTargetForLord(playerCharacterId);
  if (result.ok && result.target)
    tip(
      t("messages.playerCharacterPanel.domainWorksTarget", {
        target: t(`extensions.playerCharacterPanel.worksTargets.${result.target}`)
      }),
      false,
      "success"
    );
  else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeWorksTarget"), false, "error");
  usePlayerCharacterState.getState().bumpRefreshToken();
}

export function fundWorks(playerCharacterId: number, t: TFunction): void {
  const result = fundDomainWorksForLord(playerCharacterId, 5);
  if (result.ok) {
    if (result.completed) {
      tip(
        t("messages.playerCharacterPanel.worksCompletedBuilt", {
          target: result.target
            ? t(`extensions.playerCharacterPanel.worksTargets.${result.target}`)
            : t("messages.playerCharacterPanel.structure")
        }),
        false,
        "success"
      );
    } else {
      tip(
        t("messages.playerCharacterPanel.fundedWorksProgress100", {
          paid: formatPrice(result.paid),
          value: result.progress ?? 0
        }),
        false,
        "success"
      );
    }
  } else {
    tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldFundWorks"), false, "error");
  }
  usePlayerCharacterState.getState().bumpRefreshToken();
}
