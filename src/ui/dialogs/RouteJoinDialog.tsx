import type React from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { routeJoinDialogStore, useRouteJoinDialogState } from "@/store/routeJoinDialogState";
import { Dialog } from "./Dialog";
import { useDialogStoreEntry } from "./useDialogStoreEntry";

export const RouteJoinDialog: React.FC = () => {
  const isOpen = useRouteJoinDialogState(s => s.isOpen);
  const options = useRouteJoinDialogState(s => s.options);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const { t } = useTranslation();

  const close = () => routeJoinDialogStore.getState().close();
  useDialogStoreEntry("routeJoin", isOpen, close);

  const join = () => {
    const id = selectedId ?? options[0]?.id;
    if (id == null) return;
    routeJoinDialogStore.getState().onJoin(id);
    close();
  };

  const currentId = selectedId ?? options[0]?.id ?? null;

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.routeJoin.title")}
      onClose={close}
      buttons={[
        { label: t("common.cancel"), onClick: close },
        { label: t("dialogs.routeJoin.join"), onClick: join }
      ]}
    >
      <div>
        {t("dialogs.routeJoin.target")}
        <select value={currentId ?? ""} onChange={e => setSelectedId(Number(e.target.value))}>
          {options.map(opt => (
            <option key={opt.id} value={opt.id}>
              {opt.name} ({opt.length})
            </option>
          ))}
        </select>
      </div>
    </Dialog>
  );
};
