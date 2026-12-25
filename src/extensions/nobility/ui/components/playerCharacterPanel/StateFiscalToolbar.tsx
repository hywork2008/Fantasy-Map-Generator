import type React from "react";
import { useTranslation } from "react-i18next";
import type { FiscalAuthorityView } from "@/extensions/economy/generators/fiscalAuthority";
import { HOUSEHOLD_DRAW_ACTION_CAP, PUBLIC_SEIZE_ACTION_CAP } from "@/extensions/economy/generators/fiscalAuthority";
import { openDialog } from "@/extensions/hostUi";
import { formatPrice } from "@/extensions/hostUtils";
import type { PlayerCharacterSummary } from "@/extensions/nobility/controllers/playerCharacter";
import {
  drawHousehold,
  issueDebt,
  issueForeignDebt,
  negotiateRate,
  repayDebt,
  seizePublic,
  toggleWarFooting
} from "./stateFiscalActions";

/** Multi-ledger PR-4: the spending, war-footing and debt actions that the form of government allows. */
export const StateFiscalToolbar: React.FC<{ summary: PlayerCharacterSummary; fiscal: FiscalAuthorityView }> = ({
  summary,
  fiscal
}) => {
  const { t } = useTranslation();
  return (
    <div
      className="pcp-actions pcp-actions-fiscal"
      role="toolbar"
      aria-label={t("extensions.playerCharacterPanel.fiscalAuthorityActions")}
    >
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canDrawHouseholdToPersonal
            ? t("extensions.playerCharacterPanel.drawUpSpCrown", { cap: HOUSEHOLD_DRAW_ACTION_CAP })
            : fiscal.notes.join(" ")
        }
        disabled={!fiscal.canDrawHouseholdToPersonal || fiscal.householdPurse <= 0 || !summary.isLandedRuler}
        onClick={() => drawHousehold(summary, t)}
      >
        {t("extensions.playerCharacterPanel.drawHousehold")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canSpendPublicDirectly
            ? t("extensions.playerCharacterPanel.seizeUpSpPublic", { cap: PUBLIC_SEIZE_ACTION_CAP })
            : t("extensions.playerCharacterPanel.thisPolityDoesNot")
        }
        disabled={!fiscal.canSpendPublicDirectly || fiscal.publicTreasury <= 0 || !summary.isLandedRuler}
        onClick={() => seizePublic(summary, t)}
      >
        {t("extensions.playerCharacterPanel.seizePublic")}
      </button>
      <button
        type="button"
        className={`pcp-action${fiscal.warFooting ? " pcp-action-active" : ""}`}
        data-tip={
          fiscal.canToggleWarFooting
            ? fiscal.warFooting
              ? t("extensions.playerCharacterPanel.disableWarFootingRestore")
              : t("extensions.playerCharacterPanel.enableWarFootingReweights")
            : t("extensions.playerCharacterPanel.onlyLivingRulerMay")
        }
        disabled={!fiscal.canToggleWarFooting}
        aria-pressed={fiscal.warFooting}
        onClick={() => toggleWarFooting(summary, t)}
      >
        {fiscal.warFooting
          ? t("extensions.playerCharacterPanel.warFooting")
          : t("extensions.playerCharacterPanel.warFooting2")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canIssuePublicDebt
            ? t("extensions.playerCharacterPanel.borrowCreditPoolInto", {
                price: formatPrice(fiscal.creditPoolBalance),
                support: fiscal.councilSupport
              })
            : t("extensions.playerCharacterPanel.cannotIssueDebtNeed")
        }
        disabled={!fiscal.canIssuePublicDebt}
        onClick={() => issueDebt(summary, t)}
      >
        {t("extensions.playerCharacterPanel.issueDebt")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canRepayPublicDebt
            ? t("extensions.playerCharacterPanel.repayPublicDebtL2", { price: formatPrice(fiscal.publicDebt) })
            : t("extensions.playerCharacterPanel.noDebtRepayEmpty")
        }
        disabled={!fiscal.canRepayPublicDebt}
        onClick={() => repayDebt(summary, t)}
      >
        {t("extensions.playerCharacterPanel.repayDebt")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canNegotiateDebtRate
            ? t("extensions.playerCharacterPanel.pressCheaperCreditCosts", {
                lender: fiscal.primaryMoneylenderName
              })
            : fiscal.debtInDefault
              ? t("extensions.playerCharacterPanel.cannotRenegotiateWhileDefault")
              : t("extensions.playerCharacterPanel.onlyLivingRulerMay2")
        }
        disabled={!fiscal.canNegotiateDebtRate}
        onClick={() => negotiateRate(summary, t, -1)}
      >
        {t("extensions.playerCharacterPanel.rate")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canNegotiateDebtRate
            ? t("extensions.playerCharacterPanel.acceptHarsherCreditTerms")
            : t("extensions.playerCharacterPanel.onlyLivingRulerMay2")
        }
        disabled={!fiscal.canNegotiateDebtRate}
        onClick={() => negotiateRate(summary, t, 1)}
      >
        {t("extensions.playerCharacterPanel.rate2")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canNegotiateDebtRate || fiscal.publicDebt > 0 || fiscal.creditPoolBalance > 0
            ? t("extensions.playerCharacterPanel.openDebtNegotiation", { lender: fiscal.primaryMoneylenderName })
            : t("extensions.playerCharacterPanel.openDebtNegotiationDialog")
        }
        onClick={() => openDialog("debtNegotiation")}
      >
        {t("extensions.playerCharacterPanel.terms")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.canIssueForeignDebt
            ? t("extensions.playerCharacterPanel.borrowAllyFriendlyForeign", {
                price: formatPrice(fiscal.foreignDebt)
              })
            : t("extensions.playerCharacterPanel.cannotIssueForeignDebt")
        }
        disabled={!fiscal.canIssueForeignDebt}
        onClick={() => issueForeignDebt(summary, t)}
      >
        {t("extensions.playerCharacterPanel.foreignDebt")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          fiscal.councilSessionNumber
            ? t("extensions.playerCharacterPanel.openCouncilLogSessions", { count: fiscal.councilSessionNumber })
            : t("extensions.playerCharacterPanel.openCouncilLog")
        }
        onClick={() => openDialog("councilSession")}
      >
        {t("extensions.playerCharacterPanel.councilLog")}
      </button>
    </div>
  );
};
