import type React from "react";
import { useTranslation } from "react-i18next";
import type { ResearchPlayerHireRole } from "@/extensions/economy/generators/technologyResearchHire";
import { RESEARCH_PLAYER_HIRE_LAG_DAYS } from "@/extensions/economy/generators/technologyResearchHire";
import { runEconomyCommand } from "./economyCommand";
import { describeResearch } from "./workLabels";
import type { WorkStatus } from "./workStatus";
import { hasResearchCommitment } from "./workStatus";

export type ResearchAction = ResearchPlayerHireRole | "teach" | "copy";

interface ResearchToolbarProps {
  playerCharacterId: number;
  workStatus: WorkStatus | null;
  /** In a town, not travelling and bound to no other work. */
  isFree: boolean;
  researchRole: ResearchAction;
  onRoleChange: (role: ResearchAction) => void;
  /** Technologies to teach, or the one whose notes are copied. */
  technologyIds: string[];
  onTechnologyIdsChange: (ids: string[]) => void;
}

/** Research jobs in workshops, mines and trials, teaching, and copying notes. */
export const ResearchToolbar: React.FC<ResearchToolbarProps> = ({
  playerCharacterId,
  workStatus,
  isFree,
  researchRole,
  onRoleChange,
  technologyIds,
  onTechnologyIdsChange
}) => {
  const { t } = useTranslation();
  const researchStatusLabel = describeResearch(workStatus, t);
  const isSelectedOpen =
    researchRole === "workshopResearcher"
      ? Boolean(workStatus?.hasWorkshop)
      : researchRole === "mineLaborer"
        ? Boolean(workStatus?.hasMine)
        : researchRole === "trialMachinist"
          ? Boolean(workStatus?.hasTrial)
          : researchRole === "teach"
            ? technologyIds.length > 0
            : technologyIds.length === 1;

  const applyResearch = () => {
    if (workStatus?.burgId == null) return;
    const place = { characterId: playerCharacterId, burgId: workStatus.burgId };
    if (researchRole === "teach") runEconomyCommand("jobs.instruct", { ...place, technologyIds });
    else if (researchRole === "copy") runEconomyCommand("jobs.copyNotes", { ...place, technologyId: technologyIds[0] });
    else
      runEconomyCommand(
        "jobs.applyResearch",
        { ...place, role: researchRole, mineOperationId: workStatus.trialMineId ?? undefined },
        () => t("messages.playerCharacterPanel.enableEconomyExtensionApply4")
      );
  };

  const cancelResearch = () =>
    runEconomyCommand(workStatus?.instructMission ? "jobs.cancelInstruct" : "jobs.cancelResearchApplication", {
      characterId: playerCharacterId
    });

  return (
    <div
      className="pcp-actions pcp-actions-research"
      role="toolbar"
      aria-label={t("extensions.playerCharacterPanel.researchWork")}
    >
      <span className="pcp-research-status" title={researchStatusLabel}>
        {t("extensions.playerCharacterPanel.research")} {researchStatusLabel}
      </span>
      <select
        className="pcp-action"
        aria-label={t("extensions.playerCharacterPanel.researchJobRole")}
        data-tip={t("extensions.playerCharacterPanel.chooseWorkshopResearchEngineering")}
        value={researchRole}
        disabled={hasResearchCommitment(workStatus)}
        onChange={event => onRoleChange(event.target.value as ResearchAction)}
      >
        <option value="workshopResearcher">{t("extensions.playerCharacterPanel.workshop")}</option>
        <option value="mineLaborer">{t("extensions.playerCharacterPanel.mineLabor")}</option>
        <option value="trialMachinist">{t("extensions.playerCharacterPanel.trial")}</option>
        <option value="teach">{t("extensions.playerCharacterPanel.teach")}</option>
        <option value="copy">{t("extensions.playerCharacterPanel.copyNotes")}</option>
      </select>
      {researchRole === "teach" || researchRole === "copy" ? (
        <input
          className="pcp-action"
          aria-label={t("extensions.playerCharacterPanel.technologyIds")}
          data-tip={t("extensions.playerCharacterPanel.commaSeparatedTechnologyIds")}
          value={technologyIds.join(",")}
          onChange={event => {
            const ids = event.target.value
              .split(/[\s,]+/)
              .map(id => id.trim())
              .filter(Boolean);
            onTechnologyIdsChange(ids.slice(0, researchRole === "copy" ? 1 : 3));
          }}
          // i18n-ignore: technology ids are typed as written
          placeholder={researchRole === "copy" ? "technologyId" : "id,id,id"}
        />
      ) : null}
      <button
        type="button"
        className="pcp-action"
        data-tip={
          researchRole === "workshopResearcher"
            ? t("extensions.playerCharacterPanel.applyWorkshopResearcherHere", {
                days: RESEARCH_PLAYER_HIRE_LAG_DAYS
              })
            : t("extensions.playerCharacterPanel.applyMineLaborHere", { days: RESEARCH_PLAYER_HIRE_LAG_DAYS })
        }
        disabled={!isFree || !isSelectedOpen}
        onClick={applyResearch}
      >
        {t("common.apply")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.withdrawPendingResearchApplication")}
        disabled={!workStatus?.researchPendingApp && !workStatus?.instructMission}
        onClick={cancelResearch}
      >
        {t("common.cancel")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.leaveResearchMineLabor")}
        disabled={!workStatus?.researchSeat}
        onClick={() => runEconomyCommand("jobs.resignResearch", { characterId: playerCharacterId })}
      >
        {t("extensions.playerCharacterPanel.resign")}
      </button>
    </div>
  );
};
