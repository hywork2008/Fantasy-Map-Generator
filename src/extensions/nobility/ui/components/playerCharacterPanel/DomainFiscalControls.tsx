import type React from "react";
import { useTranslation } from "react-i18next";
import type { FiscalAuthorityView } from "@/extensions/economy/generators/fiscalAuthority";
import { DOMAIN_REMIT_ACTION_CAP, DOMAIN_SPEND_ACTION_CAP } from "@/extensions/economy/generators/fiscalAuthority";
import { openDialog } from "@/extensions/hostUi";
import {
  adjustDomainLevy,
  cycleDomainPolicy,
  cycleWorksTarget,
  fundWorks,
  remitDomain,
  spendDomain
} from "./domainFiscalActions";

/**
 * Seat-domain finances (`domainFiscalPolicy` / `domainLevyRate` / domain works). They are shown in the
 * Domain Governance section so every lord-of-a-seat control sits in one place.
 */
export const DomainFiscalControls: React.FC<{ playerCharacterId: number; fiscal: FiscalAuthorityView }> = ({
  playerCharacterId,
  fiscal
}) => {
  const { t } = useTranslation();
  return (
    <>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canSpendDomain
            ? t("extensions.playerCharacterPanel.spendUpSpDomain", { cap: DOMAIN_SPEND_ACTION_CAP })
            : t("extensions.playerCharacterPanel.noProvincialDomainSeat")
        }
        disabled={!fiscal.canSpendDomain}
        onClick={() => spendDomain(playerCharacterId, t)}
      >
        {t("extensions.playerCharacterPanel.spendDomain")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canRemitDomainToState
            ? t("extensions.playerCharacterPanel.remitUpSpDomain", { cap: DOMAIN_REMIT_ACTION_CAP })
            : t("extensions.playerCharacterPanel.noProvincialDomainSeat")
        }
        disabled={!fiscal.canRemitDomainToState}
        onClick={() => remitDomain(playerCharacterId, t)}
      >
        {t("extensions.playerCharacterPanel.remitDomain")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canSetDomainPolicy
            ? t("extensions.playerCharacterPanel.cycleDomainPolicyNow", {
                value: t(`extensions.playerCharacterPanel.domainPolicies.${fiscal.domainFiscalPolicy ?? "balanced"}`)
              })
            : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
        }
        disabled={!fiscal.canSetDomainPolicy}
        onClick={() => cycleDomainPolicy(playerCharacterId, t)}
      >
        {t("extensions.playerCharacterPanel.domain")}{" "}
        {fiscal.domainFiscalPolicy
          ? t(`extensions.playerCharacterPanel.domainPolicies.${fiscal.domainFiscalPolicy}`)
          : "—"}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canSetDomainPolicy
            ? t("extensions.playerCharacterPanel.raiseDomainLevyNow", { value: fiscal.domainLevyRate ?? 1 })
            : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
        }
        disabled={!fiscal.canSetDomainPolicy}
        onClick={() => adjustDomainLevy(playerCharacterId, t, 1)}
      >
        {t("extensions.playerCharacterPanel.levy")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canSetDomainPolicy
            ? t("extensions.playerCharacterPanel.lowerDomainLevyNow", { value: fiscal.domainLevyRate ?? 1 })
            : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
        }
        disabled={!fiscal.canSetDomainPolicy}
        onClick={() => adjustDomainLevy(playerCharacterId, t, -1)}
      >
        {t("extensions.playerCharacterPanel.levy2")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.openDomainPollDetail")}
        onClick={() => openDialog("domainPollDetail")}
      >
        {t("extensions.playerCharacterPanel.domainPoll")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canSetDomainPolicy
            ? t("extensions.playerCharacterPanel.cycleConstructionTargetNow", {
                value: t(`extensions.playerCharacterPanel.worksTargets.${fiscal.domainWorksTarget ?? "walls"}`)
              })
            : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
        }
        disabled={!fiscal.canSetDomainPolicy}
        onClick={() => cycleWorksTarget(playerCharacterId, t)}
      >
        {t("extensions.playerCharacterPanel.works")}{" "}
        {fiscal.domainWorksTarget ? t(`extensions.playerCharacterPanel.worksTargets.${fiscal.domainWorksTarget}`) : "—"}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canFundDomainWorks
            ? t("extensions.playerCharacterPanel.fundDomainWorksL3b", { value: fiscal.domainWorksProgress ?? 0 })
            : t("extensions.playerCharacterPanel.noDomainCashFund")
        }
        disabled={!fiscal.canFundDomainWorks}
        onClick={() => fundWorks(playerCharacterId, t)}
      >
        {t("extensions.playerCharacterPanel.fundWorks")}
      </button>
    </>
  );
};
