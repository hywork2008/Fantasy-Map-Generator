import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDebugSnapshotState } from "@/store/debugSnapshotState";
import { useToastStore } from "@/store/toastStore";
import { exportSnapshotsToAPI, restoreSnapshot } from "@/ui/helpers/aiDebugExporter";
import { Dialog } from "./Dialog";

export const DebugSnapshotDialog: React.FC = () => {
  const { t } = useTranslation();
  const { snapshots, isOpen, setIsOpen, toggleLock, removeSnapshot, clearUnlocked } = useDebugSnapshotState();
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [lastRestoredId, setLastRestoredId] = useState<number | null>(null);

  // Deleting a snapshot (single trash button or "Delete Unlocked") must also drop it from
  // the selection, otherwise "Export Selected (n)" keeps counting ids that no longer exist.
  useEffect(() => {
    setSelectedIds(prev => {
      const validIds = new Set(snapshots.map(s => s.id));
      const next = new Set([...prev].filter(id => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [snapshots]);

  if (!isOpen) return null;

  const handleToggleSelect = (id: number) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleExportSelected = async () => {
    const selected = snapshots.filter(s => selectedIds.has(s.id));
    if (selected.length === 0) return;
    const success = await exportSnapshotsToAPI(selected);
    const { addToast } = useToastStore.getState();
    if (success) {
      addToast(t("messages.debugSnapshotDialog.successfullyExportedTempDebug"), "success");
    } else {
      addToast(t("messages.debugSnapshotDialog.failedExportCheckConsole"), "error");
    }
  };

  const handleRestore = (id: number) => {
    const snapshot = snapshots.find(s => s.id === id);
    if (snapshot) {
      restoreSnapshot(snapshot.data);
      setLastRestoredId(id);
      useToastStore
        .getState()
        .addToast(
          t("messages.debugSnapshotDialog.restoredYear", { year: snapshot.year, label: snapshot.label }),
          "success"
        );
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.debugSnapshots")}
      onClose={() => setIsOpen(false)}
      style={{ width: "500px", maxWidth: "90vw" }}
      buttons={[
        { label: t("dialogs.debugSnapshot.exportSelected", { size: selectedIds.size }), onClick: handleExportSelected },
        { label: t("dialogs.debugSnapshot.deleteUnlocked"), onClick: clearUnlocked }
      ]}
    >
      <div style={{ overflowY: "auto", maxHeight: "60vh" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #555" }}>
              <th style={{ padding: "8px" }}>{t("dialogs.debugSnapshot.select")}</th>
              <th>{t("dialogs.debugSnapshot.yearTick")}</th>
              <th>{t("dialogs.debugSnapshot.label")}</th>
              <th>{t("dialogs.debugSnapshot.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {snapshots.map(s => (
              <tr
                key={s.id}
                style={{
                  borderBottom: "1px solid #444",
                  backgroundColor: s.id === lastRestoredId ? "rgba(76, 175, 80, 0.25)" : undefined
                }}
              >
                <td style={{ padding: "8px" }}>
                  <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => handleToggleSelect(s.id)} />
                </td>
                <td>
                  {s.year} ({s.tickCount})
                </td>
                <td>{s.label}</td>
                <td style={{ display: "flex", gap: "4px", padding: "4px 0" }}>
                  <button
                    type="button"
                    onClick={() => handleRestore(s.id)}
                    title={t("dialogs.debugSnapshot.restoreMapState")}
                  >
                    🔙
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleLock(s.id)}
                    title={s.isLocked ? t("dialogs.debugSnapshot.unlock") : t("dialogs.debugSnapshot.lock")}
                  >
                    {s.isLocked ? "🔒" : "🔓"}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSnapshot(s.id)}
                    title={t("dialogs.debugSnapshot.delete")}
                    disabled={s.isLocked}
                  >
                    🗑️
                  </button>
                </td>
              </tr>
            ))}
            {snapshots.length === 0 && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", padding: "16px" }}>
                  {t("dialogs.debugSnapshot.noSnapshotsYetGenerate")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
};
