import type React from "react";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { addGoogleFont, addLocalFont, addWebFont, fonts } from "@/services/fonts";
import { tip } from "@/services/tooltipService";
import { useDialogState } from "@/store/dialogState";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const FontDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("addFontDialog"));
  const [method, setMethod] = useState("googleFont");
  const [family, setFamily] = useState("");
  const [src, setSrc] = useState("");

  const handleAdd = () => {
    if (!family) return tip(t("messages.fontDialog.provideFontName"), false, "error");

    const existingFont =
      method === "fontURL"
        ? fonts.find(font => font.family === family && font.src === src)
        : fonts.find(font => font.family === family);
    if (existingFont) return tip(t("messages.fontDialog.fontAlreadyAdded"), false, "error");

    if (method === "fontURL") addWebFont(family, src);
    else if (method === "googleFont") addGoogleFont(family);
    else if (method === "localFont") addLocalFont(family);

    setFamily("");
    setSrc("");
    closeDialog("addFontDialog");
  };

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.fontDialog")}
      onClose={() => closeDialog("addFontDialog")}
      buttons={[
        { label: t("common.add"), onClick: handleAdd },
        { label: t("common.cancel"), onClick: () => closeDialog("addFontDialog") }
      ]}
    >
      <span>{t("dialogs.font.waysIntro")}</span>
      <p>
        <Trans
          i18nKey="dialogs.font.googleHelp"
          components={{
            strong: <strong />,
            // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
            google: <a href="https://fonts.google.com/" target="_blank" rel="noreferrer" />
          }}
        />
      </p>
      <p>
        <Trans
          i18nKey="dialogs.font.localHelp"
          components={{
            strong: <strong />,
            installed: (
              // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
              <a
                href="https://faqs.skillcrush.com/article/275-downloading-installing-a-font-on-your-computer"
                target="_blank"
                rel="noreferrer"
              />
            ),
            // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
            fontesk: <a href="https://fontesk.com" target="_blank" rel="noreferrer" />,
            // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
            dafont: <a href="https://www.dafont.com" target="_blank" rel="noreferrer" />
          }}
        />
      </p>
      <p>
        <Trans
          i18nKey="dialogs.font.urlHelp"
          components={{
            strong: <strong />,
            code: <code />,
            // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
            google: <a href="https://fonts.google.com/" target="_blank" rel="noreferrer" />,
            // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
            cdn: <a target="_blank" href="https://www.cdnfonts.com" rel="noreferrer" />
          }}
        />
      </p>
      <div data-tip={t("dialogs.font.selectFontAddingMethod")}>
        <select id="addFontMethod" value={method} onChange={e => setMethod(e.target.value)}>
          <option value="googleFont">{t("dialogs.font.googleFont")}</option>
          <option value="localFont">{t("dialogs.font.localFont")}</option>
          <option value="fontURL">{t("dialogs.font.fontUrl")}</option>
        </select>
        <input
          id="addFontNameInput"
          placeholder={t("dialogs.font.fontFamily")}
          value={family}
          onChange={e => setFamily(e.target.value)}
        />
        <div>
          <input
            id="addFontURLInput"
            placeholder={t("dialogs.font.fontFileUrl")}
            style={{ display: method === "fontURL" ? "inline" : "none" }}
            value={src}
            onChange={e => setSrc(e.target.value)}
          />
        </div>
      </div>
    </Dialog>
  );
};
