import type React from "react";
import { useTranslation } from "react-i18next";
import { useDialogState } from "@/store/dialogState";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const Preview3dDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has("preview3d"));
  const { t } = useTranslation();

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.preview3d.title")} onClose={() => closeDialog("preview3d")}>
      <div id="preview3d"></div>
    </Dialog>
  );
};
