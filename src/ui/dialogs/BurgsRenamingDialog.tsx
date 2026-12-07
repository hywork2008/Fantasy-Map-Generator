import type React from "react";
import { useTranslation } from "react-i18next";
import { burgsRenamingDialogStore, useBurgsRenamingDialogState } from "@/store/burgsRenamingDialogState";
import { Dialog } from "./Dialog";

export const BurgsRenamingDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useBurgsRenamingDialogState(s => s.isOpen);
  const close = () => burgsRenamingDialogStore.getState().close();

  const download = () => {
    burgsRenamingDialogStore.getState().onDownload();
  };

  const upload = () => {
    burgsRenamingDialogStore.getState().onUpload();
  };

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.burgsRenaming")}
      onClose={close}
      buttons={[
        { label: t("dialogs.burgsRenaming.download"), onClick: download },
        { label: t("dialogs.burgsRenaming.upload"), onClick: upload },
        { label: t("common.cancel"), onClick: close }
      ]}
    >
      <p>{t("dialogs.burgsRenaming.downloadBurgsListText")}</p>
    </Dialog>
  );
};
