import type React from "react";
import { useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";
import { dialogStore } from "@/store/dialogState";
import { heightmapEditModeStore, useHeightmapEditModeState } from "@/store/heightmapDialogState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";

export const HeightmapEditModeDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useHeightmapEditModeState(s => s.isOpen);
  const { onErase, onKeep, onRisk, onCancel } = heightmapEditModeStore.getState();

  const close = () => heightmapEditModeStore.getState().close();

  useEffect(() => {
    if (!isOpen) return;
    dialogStore.getState().openDialog("heightmapEditMode", {
      onClose: () => {
        const { onCancel: cancel } = heightmapEditModeStore.getState();
        heightmapEditModeStore.getState().close();
        cancel();
      }
    });
    return () => {
      dialogStore.getState().closeDialog("heightmapEditMode");
    };
  }, [isOpen]);

  const handle = (action: () => void) => {
    close();
    action();
  };

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.editHeightmap")}
      onClose={() => handle(onCancel)}
      buttons={[
        { label: t("dialogs.heightmapEditMode.erase"), onClick: () => handle(onErase) },
        { label: t("dialogs.heightmapEditMode.keep"), onClick: () => handle(onKeep) },
        { label: t("dialogs.heightmapEditMode.risk"), onClick: () => handle(onRisk) },
        { label: t("common.cancel"), onClick: () => handle(onCancel) }
      ]}
    >
      <div>
        <Trans i18nKey="dialogs.heightmapEditMode.intro" components={{ i: <i /> }} />
        <p>
          <Trans i18nKey="dialogs.heightmapEditMode.eraseHelp" components={{ i: <i /> }} />
        </p>
        <p>
          <Trans i18nKey="dialogs.heightmapEditMode.keepHelp" components={{ i: <i /> }} />
        </p>
        <p>
          <Trans i18nKey="dialogs.heightmapEditMode.riskHelp" components={{ i: <i /> }} />
        </p>
        <p>
          <Trans
            i18nKey="dialogs.heightmapEditMode.save"
            components={{
              save: (
                <IconButton
                  className="pseudoLink"
                  onClick={() => (window as unknown as Record<string, (arg: string) => void>).saveMap?.("machine")}
                />
              )
            }}
          />
        </p>
        <p>
          <Trans
            i18nKey="dialogs.heightmapEditMode.wiki"
            components={{
              link: (
                // biome-ignore lint/a11y/useAnchorContent: Trans fills the link text
                <a
                  href="https://github.com/Azgaar/Fantasy-Map-Generator/wiki/Heightmap-viewContext.customization"
                  rel="noopener"
                  target="_blank"
                />
              )
            }}
          />
        </p>
      </div>
    </Dialog>
  );
};
