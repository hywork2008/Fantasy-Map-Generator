import i18n from "@/i18n";
import { tip } from "@/services/tooltipService";
import { confirmationDialog } from "./editorHelpers";

export interface ConfirmMergeConfig {
  entityType: "state" | "province";
  rulingId: number | null;
  selectedIds: number[];
  getEntityName: (id: number) => string;
  onConfirm: (mergeList: number[], rulingId: number) => void;
}

export function confirmMergeDialog({
  entityType,
  rulingId,
  selectedIds,
  getEntityName,
  onConfirm
}: ConfirmMergeConfig): void {
  if (!rulingId) {
    tip(i18n.t(`messages.mergeHelpers.${entityType}.selectRuling`), false, "error");
    return;
  }
  const mergeList = selectedIds.filter(id => id !== rulingId);
  if (!mergeList.length) {
    tip(i18n.t(`messages.mergeHelpers.${entityType}.selectSeveral`), false, "error");
    return;
  }
  const coaPrefix = entityType === "state" ? "stateCOA" : "provinceCOA";

  const emblem = (i: number) => `<svg class="coaIcon" viewBox="0 0 200 200"><use href="#${coaPrefix}${i}"></use></svg>`;

  confirmationDialog({
    title: i18n.t(`messages.mergeHelpers.${entityType}.title`),
    message: i18n.t(`messages.mergeHelpers.${entityType}.message`, {
      removed: mergeList.map(id => `${emblem(id)}${getEntityName(id)}`).join(", "),
      ruling: `${emblem(rulingId)}${getEntityName(rulingId)}`
    }),
    confirm: i18n.t("messages.mergeHelpers.merge"),
    onConfirm: () => onConfirm(mergeList, rulingId)
  });
}
