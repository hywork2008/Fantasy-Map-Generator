import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cellsDensityMap, getCellsDensityColor } from "@/controllers/options";
import { submapToolActions } from "@/controllers/submap-tool";
import { useDialogState } from "@/store/dialogState";
import { useGenerationRequest } from "@/store/generationRequestState";
import { Dialog } from "./Dialog";
import { closeAllDialogs, closeDialog } from "./dialogService";

export const SubmapToolDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("submapTool"));
  const defaultPoints = useGenerationRequest(state => state.points);

  const [pointsValue, setPointsValue] = useState<number>(defaultPoints);
  const [rescaleBurgStyles, setRescaleBurgStyles] = useState<boolean>(true);

  // Sync pointsValue when dialog opens if needed
  useEffect(() => {
    if (isOpen) {
      setPointsValue(defaultPoints);
      setRescaleBurgStyles(true);
    }
  }, [isOpen, defaultPoints]);

  const handleGenerate = () => {
    closeAllDialogs();
    submapToolActions.generateSubmap(pointsValue, rescaleBurgStyles);
  };

  const cells = cellsDensityMap[pointsValue] || 10000;
  const cellsColor = getCellsDensityColor(cells);

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.submap")}
      onClose={() => closeDialog("submapTool")}
      buttons={[
        { label: t("dialogs.submapTool.submap"), onClick: handleGenerate },
        { label: t("common.cancel"), onClick: () => closeDialog("submapTool") }
      ]}
    >
      <p>{t("dialogs.submapTool.thisOperationDestructiveIrreversible")}</p>

      <div className="d-flex">
        <div data-tip={t("dialogs.submapTool.setPointsCellsNumber")} className="d-flex">
          <div>{t("dialogs.submapTool.pointsNumber")}</div>
          <div>
            <input
              id="submapPointsInput"
              type="range"
              min="1"
              max="13"
              value={pointsValue}
              onChange={e => setPointsValue(Number(e.target.value))}
            />
            <output id="submapPointsFormatted" style={{ color: cellsColor }}>
              {cells / 1000}K
            </output>
          </div>
        </div>

        <div data-tip={t("dialogs.submapTool.checkFitBurgStyles")}>
          <input
            type="checkbox"
            className="checkbox"
            id="submapRescaleBurgStyles"
            checked={rescaleBurgStyles}
            onChange={e => setRescaleBurgStyles(e.target.checked)}
          />
          <label htmlFor="submapRescaleBurgStyles" className="checkbox-label">
            {t("dialogs.submapTool.rescaleBurgStyles")}
          </label>
        </div>
      </div>
    </Dialog>
  );
};
