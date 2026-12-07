import type React from "react";
import { Trans, useTranslation } from "react-i18next";
import { useDialogState } from "@/store/dialogState";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const IconSelectorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("iconSelector"));

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.selectIcon")} onClose={() => closeDialog("iconSelector")}>
      <div>
        <b>{t("dialogs.iconSelector.unicodeEmojis")}</b>
        <div>
          <span>{t("dialogs.iconSelector.selectOrPaste")} </span>
          <input id="iconInput" />
          <span>
            <Trans
              i18nKey="dialogs.iconSelector.searchHint"
              components={{
                // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
                link: <a href="https://emojidb.org" target="_blank" rel="noreferrer" />
              }}
            />
          </span>
        </div>
        <table id="iconTable" className="table pointer"></table>
      </div>

      <div>
        <b>{t("dialogs.iconSelector.externalImages")}</b>
        <div>
          <span>{t("dialogs.iconSelector.pasteLink")} </span>
          <input id="imageInput" />
          <button id="addImage" type="button">
            {t("common.add")}
          </button>
        </div>
        <div id="addedIcons" className="pointer d-flex"></div>
      </div>
    </Dialog>
  );
};
