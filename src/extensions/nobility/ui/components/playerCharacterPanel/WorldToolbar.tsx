import type React from "react";
import { useTranslation } from "react-i18next";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { isSvgRenderMode, togglePlayerMoveMode } from "@/extensions/nobility/controllers/playerCharacterTravel";
import type { JobButtonsProps } from "./JobButtons";
import { JobButtons } from "./JobButtons";

/** World actions: travel, trade and jobs. Only the SVG map has Move, which picks its town by a click on the map. */
export const WorldToolbar: React.FC<JobButtonsProps & { canMove: boolean }> = ({ canMove, ...jobs }) => {
  const { t } = useTranslation();
  const { workStatus } = jobs;
  const isMoveMode = usePlayerCharacterState(state => state.isMoveMode);
  const pendingTravel = usePlayerCharacterState(state => state.pendingTravel);

  // Render mode is sticky session state; read live so a mid-session switch updates the toolbar.
  return isSvgRenderMode() ? (
    <div
      className="pcp-actions pcp-actions-world"
      role="toolbar"
      aria-label={t("extensions.playerCharacterPanel.playerCharacterActions")}
    >
      <button
        type="button"
        className={`pcp-action${isMoveMode ? " pcp-action-active" : ""}`}
        data-tip={
          isMoveMode
            ? t("extensions.playerCharacterPanel.cancelDestinationSelection")
            : pendingTravel
              ? t("extensions.playerCharacterPanel.travelAlreadyProgress")
              : workStatus?.cullContract
                ? t("extensions.playerCharacterPanel.cannotTravelWhileActive")
                : t("extensions.playerCharacterPanel.selectDestinationBurgMap")
        }
        disabled={!canMove && !isMoveMode}
        aria-pressed={isMoveMode}
        onClick={() => togglePlayerMoveMode()}
      >
        {isMoveMode ? t("extensions.playerCharacterPanel.cancelMove") : t("extensions.playerCharacterPanel.move")}
      </button>
      <JobButtons {...jobs} />
    </div>
  ) : (
    <div
      className="pcp-actions pcp-actions-world"
      role="toolbar"
      aria-label={t("extensions.playerCharacterPanel.playerCharacterWork")}
    >
      <JobButtons {...jobs} />
    </div>
  );
};
