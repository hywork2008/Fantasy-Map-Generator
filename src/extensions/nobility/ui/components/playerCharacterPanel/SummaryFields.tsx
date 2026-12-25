import type React from "react";
import { useTranslation } from "react-i18next";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import type { CharacterReadiness } from "@/extensions/economy/generators/characterReadiness";
import type { FiscalAuthorityView } from "@/extensions/economy/generators/fiscalAuthority";
import { isDialogOpen } from "@/extensions/hostUi";
import { formatPrice } from "@/extensions/hostUtils";
import type { PlayerCharacterSummary } from "@/extensions/nobility/controllers/playerCharacter";
import { selectRandomPlayerCharacter } from "@/extensions/nobility/controllers/playerCharacter";
import { getViewApi } from "@/extensions/nobility/nobilityContext";
import { getStateFormLabel } from "@/i18n/generatedNames";
import { describeWork, describeWorkTip } from "./workLabels";
import type { WorkStatus } from "./workStatus";

interface SummaryFieldsProps {
  summary: PlayerCharacterSummary;
  fiscal: FiscalAuthorityView | null;
  /** Days left of a journey under way. */
  pendingLabel: string | null;
  workStatus: WorkStatus | null;
  readiness: CharacterReadiness | null;
}

/** Name, purses, place, office, work and readiness of the player character. */
export const SummaryFields: React.FC<SummaryFieldsProps> = ({
  summary,
  fiscal,
  pendingLabel,
  workStatus,
  readiness
}) => {
  const { t } = useTranslation();
  const openCharacterDetails = useCharactersUiState(state => state.openCharacterDetails);
  const workLabel = describeWork(workStatus, t);
  const workTip = describeWorkTip(workStatus, workLabel, t);

  const handleReroll = () => {
    const newId = selectRandomPlayerCharacter({ excludeCurrent: true });
    // Keep Character Details in sync when it is already open, so the user sees the new pick.
    if (newId !== null && isDialogOpen("characterDetails")) {
      openCharacterDetails(newId);
    }
  };

  const handleZoomToLocation = () => {
    if (!summary.location) return;
    getViewApi().zoomTo(summary.location.x, summary.location.y, 20, 2000);
  };

  return (
    <div className="pcp-content">
      <div className="pcp-name-row">
        <h2 className="pcp-name">{summary.name}</h2>
        <button
          type="button"
          className="icon-cw"
          data-tip={t("extensions.playerCharacterPanel.selectDifferentRandomCharacter")}
          aria-label={t("extensions.playerCharacterPanel.selectDifferentRandomCharacter")}
          onClick={handleReroll}
        />
      </div>
      <dl className="pcp-fields">
        <dt>{t("extensions.playerCharacterPanel.personal")}</dt>
        <dd title={t("extensions.playerCharacterPanel.l0PersonalWealthCharacter")}>{formatPrice(summary.wealth)}</dd>
        <dt>{t("extensions.playerCharacterPanel.publicTreasury")}</dt>
        <dd
          title={
            summary.isLandedRuler
              ? t("extensions.playerCharacterPanel.l2StateTreasuryInstitutional")
              : t("extensions.playerCharacterPanel.l2StateTreasuryCharacter")
          }
        >
          {formatPrice(summary.publicTreasury)}
        </dd>
        <dt>{t("extensions.playerCharacterPanel.householdPurse")}</dt>
        <dd
          title={
            summary.isLandedRuler
              ? t("extensions.playerCharacterPanel.l1CrownHouseholdPurse")
              : t("extensions.playerCharacterPanel.l1CrownHouseholdPurse2")
          }
        >
          {formatPrice(summary.householdPurse)}
        </dd>
        {summary.domainTreasury !== null ? (
          <>
            <dt>{t("extensions.playerCharacterPanel.domainTreasury")}</dt>
            <dd title={t("extensions.playerCharacterPanel.l3bBurgTreasuryLord")}>
              {formatPrice(summary.domainTreasury)}
            </dd>
          </>
        ) : null}
        {fiscal ? (
          <>
            <dt>{t("extensions.playerCharacterPanel.spendable")}</dt>
            <dd
              title={[
                t("extensions.playerCharacterPanel.status.spendPersonal", {
                  amount: formatPrice(fiscal.spendableBreakdown.personal)
                }),
                t("extensions.playerCharacterPanel.status.spendHousehold", {
                  amount: formatPrice(fiscal.spendableBreakdown.household)
                }),
                t("extensions.playerCharacterPanel.status.spendPublic", {
                  amount: formatPrice(fiscal.spendableBreakdown.public)
                }),
                t("extensions.playerCharacterPanel.status.spendDomain", {
                  amount: formatPrice(fiscal.spendableBreakdown.domain)
                }),
                ...fiscal.notes
              ].join(" · ")}
            >
              {formatPrice(fiscal.spendableAsRuler)}
              <span className="dim" style={{ marginLeft: "0.35em", fontSize: "0.9em" }}>
                ({getStateFormLabel(fiscal.form)})
              </span>
            </dd>
          </>
        ) : null}
        <dt>{t("extensions.playerCharacterPanel.location")}</dt>
        <dd className="pcp-location" title={summary.location?.label ?? t("extensions.playerCharacterPanel.unknown")}>
          {summary.location ? (
            <>
              <span
                data-tip={t("extensions.playerCharacterPanel.clickZoomIntoView")}
                className="icon-dot-circled pointer"
                onClick={handleZoomToLocation}
              />
              <span className="pcp-location-label">{summary.location.label}</span>
            </>
          ) : (
            t("extensions.playerCharacterPanel.unknown")
          )}
        </dd>
        {pendingLabel ? (
          <>
            <dt>{t("extensions.playerCharacterPanel.travel")}</dt>
            <dd title={pendingLabel}>{pendingLabel}</dd>
          </>
        ) : null}
        <dt>{t("extensions.playerCharacterPanel.title")}</dt>
        <dd title={summary.title}>{summary.title}</dd>
        <dt>{t("extensions.playerCharacterPanel.state")}</dt>
        <dd title={summary.stateName}>{summary.stateName}</dd>
        <dt>{t("extensions.playerCharacterPanel.organization")}</dt>
        <dd title={summary.organization}>{summary.organization}</dd>
        <dt>{t("extensions.playerCharacterPanel.work")}</dt>
        <dd title={workTip}>{workLabel}</dd>
        {readiness ? (
          <>
            <dt>{t("extensions.playerCharacterPanel.readiness")}</dt>
            <dd
              title={[readiness.summaryLine, ...readiness.readinessTips].join("\n")}
              data-tip={[readiness.summaryLine, ...readiness.readinessTips].join(" · ")}
            >
              {readiness.summaryLine}
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
};
