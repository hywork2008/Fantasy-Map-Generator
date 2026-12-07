import type React from "react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { checkStyleName, downloadStylePreset, handleStyleFileLoad, saveStylePreset } from "@/controllers/style";
import { useDialogState } from "@/store/dialogState";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const StyleSaverDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("styleSaver"));
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.styleSaver")} onClose={() => closeDialog("styleSaver")}>
      <div id="styleSaverContainer">
        <div>
          <div id="styleSaverHeader">
            <span>{t("dialogs.styleSaver.presetName")}</span>
            <input
              id="styleSaverName"
              data-tip={t("dialogs.styleSaver.enterStylePresetName")}
              placeholder={t("dialogs.styleSaver.presetName2")}
              required
              onInput={checkStyleName}
            />
            <span id="styleSaverTip" data-tip={t("dialogs.styleSaver.showsWhetherThereAlready")} className="italic" />
          </div>
          <div id="styleSaverBody">
            <span>{t("dialogs.styleSaver.styleJson")}</span>
            <textarea
              id="styleSaverJSON"
              rows={18}
              data-tip={t("dialogs.styleSaver.styleJsonGettingFormed")}
              placeholder={t("dialogs.styleSaver.pasteAnyValidStyle")}
              autoCorrect="off"
              spellCheck={false}
              defaultValue={""}
            />
          </div>
          <div id="styleSaverFooter">
            <button
              type="button"
              id="styleSaverSave"
              data-tip={t("dialogs.styleSaver.saveCurrentJsonNew")}
              className="icon-check"
              onClick={saveStylePreset}
            />
            <button
              type="button"
              id="styleSaverDownload"
              data-tip={t("dialogs.styleSaver.downloadStyleJsonFile")}
              className="icon-download"
              onClick={downloadStylePreset}
            />
            <button
              type="button"
              id="styleSaverLoad"
              data-tip={t("dialogs.styleSaver.openPreviouslyDownloadedStyle")}
              className="icon-upload"
              onClick={() => fileInputRef.current?.click()}
            />
            <input
              ref={fileInputRef}
              id="styleToLoad"
              type="file"
              accept=".json"
              className="d-none"
              onChange={handleStyleFileLoad}
            />
            <button
              type="button"
              id="styleSaverCA"
              data-tip={t("dialogs.styleSaver.findShareCustomStyle")}
              className="icon-drafting-compass"
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
};
