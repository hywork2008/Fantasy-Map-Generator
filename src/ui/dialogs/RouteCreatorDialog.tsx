import type React from "react";
import { useTranslation } from "react-i18next";
import { useDialogState } from "@/store/dialogState";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const RouteCreatorDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has("routeCreator"));
  const { t } = useTranslation();

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.routeCreator.title")} onClose={() => closeDialog("routeCreator")}>
      <div>{t("dialogs.routeCreator.help")}</div>
      <div id="routeCreatorBody" className="table -route-creator-dialog__margin-0-3em-0"></div>
      <div id="routeCreatorFooter">
        <button
          type="button"
          id="routeCreatorComplete"
          data-tip={t("dialogs.routeCreator.complete")}
          className="icon-check"
        ></button>
        <button
          type="button"
          id="routeCreatorCancel"
          data-tip={t("dialogs.routeCreator.cancel")}
          className="icon-cancel"
        ></button>
        <div className="d-inline-block">
          {t("dialogs.routeCreator.group")}
          <select id="routeCreatorGroupSelect"></select>
          <span
            id="routeCreatorGroupEdit"
            data-tip={t("dialogs.routeCreator.editGroups")}
            className="icon-pencil pointer"
          ></span>
        </div>
      </div>
    </Dialog>
  );
};
