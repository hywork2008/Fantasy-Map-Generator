import type React from "react";
import { useTranslation } from "react-i18next";
import { openCharacterMarket } from "@/extensions/economy/controllers/characterMarket";
import { ESCORT_PLAYER_HIRE_LAG_DAYS } from "@/extensions/economy/generators/escortJobPostings";
import { CULL_PLAYER_HIRE_LAG_DAYS } from "@/extensions/economy/generators/threatCullJobPostings";
import { openOutfitter } from "@/extensions/economy/ui/outfitterActions";
import { runEconomyCommand } from "./economyCommand";
import type { WorkStatus } from "./workStatus";

export interface JobButtonsProps {
  playerCharacterId: number | null;
  workStatus: WorkStatus | null;
  canTrade: boolean;
  /** In a town, not travelling and bound to no other work. */
  isFree: boolean;
  /** Warning that the character is poorly armed for the first hunt on the board. */
  huntAdvisory: string | null;
}

/** Trade, and the building, hunting and escort jobs of the current town. */
export const JobButtons: React.FC<JobButtonsProps> = ({
  playerCharacterId,
  workStatus,
  canTrade,
  isFree,
  huntAdvisory
}) => {
  const { t } = useTranslation();

  const withPlayer = (action: (characterId: number) => void) => {
    if (playerCharacterId !== null) action(playerCharacterId);
  };
  const sendForPlayer = (name: string) => withPlayer(characterId => runEconomyCommand(name, { characterId }));

  const applyConstruction = () => {
    if (playerCharacterId === null || workStatus?.burgId == null) return;
    runEconomyCommand("jobs.applyConstruction", { characterId: playerCharacterId, burgId: workStatus.burgId }, () =>
      t("messages.playerCharacterPanel.enableEconomyExtensionApply")
    );
  };

  const applyCull = () => {
    if (playerCharacterId === null || !workStatus?.openCullPosts.length) return;
    const postingId = workStatus.openCullPosts[0].i;
    runEconomyCommand("jobs.applyCull", { characterId: playerCharacterId, postingId }, () =>
      t("messages.playerCharacterPanel.enableEconomyExtensionApply2")
    );
  };

  const applyEscort = () => {
    if (playerCharacterId === null || !workStatus?.openEscortPosts.length) return;
    const postingId = workStatus.openEscortPosts[0].i;
    runEconomyCommand("jobs.applyEscort", { characterId: playerCharacterId, postingId }, () =>
      t("messages.playerCharacterPanel.enableEconomyExtensionApply3")
    );
  };

  return (
    <>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.buySellGoodsAvailable")}
        disabled={!canTrade}
        onClick={() => withPlayer(openCharacterMarket)}
      >
        {t("extensions.playerCharacterPanel.trade")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.buySinglePiecesRecorded")}
        disabled={!canTrade}
        onClick={() => withPlayer(openOutfitter)}
      >
        {t("extensions.playerCharacterPanel.outfitter")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.applyConstructionJobBurg")}
        disabled={!isFree || !((workStatus?.posting?.openSeats ?? 0) > 0)}
        onClick={applyConstruction}
      >
        {t("extensions.playerCharacterPanel.applyConstruction")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.withdrawPendingConstructionApplication")}
        disabled={!workStatus?.pendingApp}
        onClick={() => sendForPlayer("jobs.cancelConstructionApplication")}
      >
        {t("extensions.playerCharacterPanel.cancelApplication")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.leaveConstructionWorkBurg")}
        disabled={!workStatus?.seat}
        onClick={() => sendForPlayer("jobs.resignConstruction")}
      >
        {t("extensions.playerCharacterPanel.resignConstruction")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          workStatus?.openCullPosts?.[0]
            ? t("extensions.playerCharacterPanel.applyTopHuntPest", {
                days: CULL_PLAYER_HIRE_LAG_DAYS,
                pestNote:
                  workStatus.openCullPosts[0].target.kind === "pest" ||
                  workStatus.openCullPosts[0].target.kind === "biomePredator"
                    ? ` ${t("extensions.playerCharacterPanel.pestHuntTip")}`
                    : "",
                advisory: huntAdvisory ? ` ${huntAdvisory}` : ""
              })
            : t("extensions.playerCharacterPanel.applyHuntPestControl")
        }
        disabled={!isFree || !workStatus?.openCullPosts.length}
        onClick={applyCull}
      >
        {t("extensions.playerCharacterPanel.applyHunt")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.withdrawPendingHuntApplication")}
        disabled={!workStatus?.cullPendingApp}
        onClick={() => sendForPlayer("jobs.cancelCullApplication")}
      >
        {t("extensions.playerCharacterPanel.cancelHuntApp")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.resignActiveHuntMission")}
        disabled={!workStatus?.cullContract}
        onClick={() => sendForPlayer("jobs.resignCull")}
      >
        {t("extensions.playerCharacterPanel.resignHunt")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={
          workStatus?.openEscortPosts?.[0]
            ? t("extensions.playerCharacterPanel.applyTopEscortContract", {
                days: ESCORT_PLAYER_HIRE_LAG_DAYS,
                fee: workStatus.openEscortPosts[0].fee,
                marketRate: workStatus.openEscortPosts[0].marketRate
              })
            : t("extensions.playerCharacterPanel.applyEscortJobBurg")
        }
        disabled={!isFree || !workStatus?.openEscortPosts.length}
        onClick={applyEscort}
      >
        {t("extensions.playerCharacterPanel.applyEscort")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.withdrawPendingEscortApplication")}
        disabled={!workStatus?.escortPendingApp}
        onClick={() => sendForPlayer("jobs.cancelEscortApplication")}
      >
        {t("extensions.playerCharacterPanel.cancelEscortApp")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.resignActiveEscortMission")}
        disabled={!workStatus?.escortContract}
        onClick={() => sendForPlayer("jobs.resignEscort")}
      >
        {t("extensions.playerCharacterPanel.resignEscort")}
      </button>
    </>
  );
};
