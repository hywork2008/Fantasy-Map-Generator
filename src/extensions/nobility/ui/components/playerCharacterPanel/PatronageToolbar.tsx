import type React from "react";
import { useTranslation } from "react-i18next";
import { runEconomyCommand } from "./economyCommand";
import type { WorkStatus } from "./workStatus";

interface PatronageToolbarProps {
  playerCharacterId: number;
  workStatus: WorkStatus | null;
  isInTown: boolean;
  isTravelling: boolean;
}

/** Paying for a workshop, a researcher or the coal of a trial. */
export const PatronageToolbar: React.FC<PatronageToolbarProps> = ({
  playerCharacterId,
  workStatus,
  isInTown,
  isTravelling
}) => {
  const { t } = useTranslation();

  const fundWorkshop = () => {
    if (workStatus?.burgId == null) return;
    runEconomyCommand("patronage.fundWorkshop", { characterId: playerCharacterId, burgId: workStatus.burgId });
  };

  const hireResearchers = () => {
    if (workStatus?.burgId == null) return;
    runEconomyCommand("patronage.hireResearchers", {
      characterId: playerCharacterId,
      burgId: workStatus.burgId,
      count: 1
    });
  };

  const fuelTrial = () => {
    if (workStatus?.trialMineId == null) return;
    runEconomyCommand("patronage.fuelTrial", {
      characterId: playerCharacterId,
      mineOperationId: workStatus.trialMineId
    });
  };

  return (
    <div
      className="pcp-actions pcp-actions-patronage"
      role="toolbar"
      aria-label={t("extensions.playerCharacterPanel.researchPatronage")}
    >
      <span className="pcp-research-status">{t("extensions.playerCharacterPanel.patronage")}</span>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.pay16GoldToward")}
        disabled={!isInTown || isTravelling}
        onClick={fundWorkshop}
      >
        {t("extensions.playerCharacterPanel.fund")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.hireOneExtraWorkshop")}
        disabled={!workStatus?.hasWorkshop || isTravelling}
        onClick={hireResearchers}
      >
        {t("extensions.playerCharacterPanel.hire")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          workStatus?.hasTrial
            ? t("extensions.playerCharacterPanel.reserveCoalToolsIron")
            : t("extensions.playerCharacterPanel.requiresSteamPumpTrial")
        }
        disabled={!workStatus?.hasTrial || isTravelling}
        onClick={fuelTrial}
      >
        {t("extensions.playerCharacterPanel.fuel")}
      </button>
    </div>
  );
};
