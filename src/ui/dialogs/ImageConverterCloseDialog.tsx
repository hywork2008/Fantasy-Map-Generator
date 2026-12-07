import type React from "react";
import { Trans, useTranslation } from "react-i18next";
import { imageConverterCloseStore, useImageConverterCloseState } from "@/store/heightmapDialogState";
import { Dialog } from "./Dialog";

export const ImageConverterCloseDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useImageConverterCloseState(s => s.isOpen);
  const { onComplete, onClose } = imageConverterCloseStore.getState();

  const close = () => imageConverterCloseStore.getState().close();

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.imageConverterClose")}
      onClose={close}
      buttons={[
        { label: t("common.cancel"), onClick: close },
        {
          label: t("dialogs.imageConverterClose.complete"),
          onClick: () => {
            close();
            onComplete();
          }
        },
        {
          label: t("common.close"),
          onClick: () => {
            close();
            onClose();
          }
        }
      ]}
    >
      <p>
        <Trans i18nKey="dialogs.imageConverterClose.help" components={{ b: <b />, br: <br /> }} />
      </p>
    </Dialog>
  );
};
