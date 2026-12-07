import type React from "react";
import { useTranslation } from "react-i18next";
import { showElementLockTip } from "@/services/tooltipService";
import { useDialogState } from "@/store/dialogState";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const RouteEditorDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has("routeEditor"));
  const { t } = useTranslation();

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.routeEditor.title")} onClose={() => closeDialog("routeEditor")}>
      <div id="routeBody">
        <div>
          <div className="label">{t("dialogs.routeEditor.name")}</div>
          <input id="routeName" data-tip={t("dialogs.routeEditor.renameTip")} autoCorrect="off" spellCheck="false" />
          <span data-tip={t("dialogs.routeEditor.speak")} className="speaker">
            🔊
          </span>
          <span
            id="routeGenerateName"
            data-tip={t("dialogs.routeEditor.generateName")}
            className="icon-globe pointer"
          ></span>
        </div>

        <div data-tip={t("dialogs.routeEditor.groupTip")}>
          <div className="label">{t("dialogs.routeEditor.group")}</div>
          <select id="routeGroup"></select>
          <span
            id="routeGroupEdit"
            data-tip={t("dialogs.routeEditor.editGroups")}
            className="icon-pencil pointer"
          ></span>
          <span id="routeEditStyle" data-tip={t("dialogs.routeEditor.editStyle")} className="icon-brush pointer"></span>
        </div>

        <div data-tip={t("dialogs.routeEditor.lengthTip")}>
          <div className="label">{t("dialogs.routeEditor.length")}</div>
          <input id="routeLength" disabled />
        </div>
      </div>

      <div id="routeFooter">
        <button
          id="routeCreateSelectingCells"
          data-tip={t("dialogs.routeEditor.createCells")}
          className="icon-map-pin"
          type="button"
        ></button>
        <button id="routeJoin" data-tip={t("dialogs.routeEditor.join")} className="icon-link" type="button"></button>
        <button
          id="routeSplit"
          data-tip={t("dialogs.routeEditor.split")}
          className="icon-unlink"
          type="button"
        ></button>
        <button
          id="routeElevationProfile"
          data-tip={t("dialogs.routeEditor.elevation")}
          className="icon-chart-area"
          type="button"
        ></button>
        <button
          type="button"
          id="routeLegend"
          data-tip={t("dialogs.routeEditor.legend")}
          className="icon-edit"
        ></button>
        <button
          type="button"
          id="routeLock"
          className="icon-lock-open"
          onMouseOver={e => showElementLockTip(e.nativeEvent)}
        ></button>
        <button
          id="routeRemove"
          data-tip={t("dialogs.routeEditor.remove")}
          data-shortcut="Delete"
          className="icon-trash fastDelete"
          type="button"
        ></button>
      </div>
    </Dialog>
  );
};
