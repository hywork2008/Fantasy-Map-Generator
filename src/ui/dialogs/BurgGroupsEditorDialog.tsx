import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { appServices } from "@/context/appServices";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { Burgs } from "@/generators/burgs-generator";
import { getBiomeNameLabel } from "@/i18n/generatedNames";
import { BurgIconsRenderer, BurgLabelsRenderer } from "@/renderers";
import { tip } from "@/services/tooltipService";
import { writeStoredOption } from "@/state/optionLocks";
import { burgGroupSelectionStore, useBurgGroupSelectionState } from "@/store/burgGroupSelectionState";
import { useBurgsOverviewState } from "@/store/burgsOverviewState";
import { dialogStore, useDialogState } from "@/store/dialogState";
import { layerIsOn } from "@/store/layerUtils";
import type { Burg, BurgGroup } from "@/types/models";
import { Dialog } from "./Dialog";
import { closeDialog, openConfirm } from "./dialogService";
import { FeaturesSelectionDialog } from "./FeaturesSelectionDialog";
import { SelectionDialog } from "./SelectionDialog";

const GROUP_NAME_REGEXP = /^[\p{L}_][\p{L}\p{N}_-]*$/u;

export const BurgGroupsEditorDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has("burgGroupsEditor"));
  const selDialog = useBurgGroupSelectionState(s => s.dialog);
  const closeSelDialog = useBurgGroupSelectionState(s => s.close);
  const [groups, setGroups] = useState<(BurgGroup & { _id?: string })[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { t } = useTranslation();

  useEffect(() => {
    if (isOpen) {
      const initialGroups = JSON.parse(JSON.stringify(worldContext.options.burgs.groups));
      setGroups(initialGroups.map((g: BurgGroup) => ({ ...g, _id: crypto.randomUUID() })));
      setErrorMsg(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAdd = () => {
    setGroups(prev => [
      ...prev,
      {
        name: "",
        active: true,
        order: 1,
        isDefault: prev.length === 0,
        _id: crypto.randomUUID()
      } as BurgGroup & { _id?: string }
    ]);
  };

  const handleRestore = () => {
    const defaultGroups = JSON.parse(JSON.stringify(Burgs.getDefaultGroups()));
    setGroups(defaultGroups.map((g: BurgGroup) => ({ ...g, _id: crypto.randomUUID() })));
  };

  const handleApply = () => {
    if (groups.length === 0) {
      setErrorMsg(t("dialogs.burgGroupsEditor.errors.noGroups"));
      return;
    }
    const names = groups.map(g => g.name);
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (!GROUP_NAME_REGEXP.test(g.name)) {
        setErrorMsg(t("dialogs.burgGroupsEditor.errors.invalidName", { index: i + 1 }));
        return;
      }
      if (names.filter(n => n === g.name).length > 1) {
        setErrorMsg(t("dialogs.burgGroupsEditor.errors.duplicateName", { name: g.name }));
        return;
      }
    }
    if (!groups.some(g => g.active)) {
      setErrorMsg(t("dialogs.burgGroupsEditor.errors.noActive"));
      return;
    }
    if (!groups.some(g => g.isDefault)) {
      setErrorMsg(t("dialogs.burgGroupsEditor.errors.noDefault"));
      return;
    }

    worldContext.options.burgs.groups = JSON.parse(JSON.stringify(groups));
    writeStoredOption("burg-groups", JSON.stringify(worldContext.options.burgs.groups));

    // put burgs to new groups
    const validBurgs = worldContext.pack.burgs.filter((b: Burg) => b.i && !b.removed);
    const populations = validBurgs
      .map((b: Burg) => b.population)
      .filter((p): p is number => p !== undefined)
      .sort((a, b) => a - b);

    validBurgs.forEach((burg: Burg) => {
      Burgs.defineGroup(burg, populations);
    });

    if (layerIsOn("toggleBurgIcons")) BurgIconsRenderer.render(worldContext, viewContext, appServices);
    if (layerIsOn("toggleLabels")) BurgLabelsRenderer.render(worldContext, viewContext, appServices);

    if (dialogStore.getState().openDialogs.has("burgsOverview")) useBurgsOverviewState.getState().refresh();

    closeDialog("burgGroupsEditor");
  };

  const updateGroup = (index: number, changes: Partial<BurgGroup>) => {
    setGroups(prev => {
      const next = [...prev];
      if ("isDefault" in changes && changes.isDefault) {
        for (const g of next) {
          g.isDefault = false;
        }
      }
      next[index] = { ...next[index], ...changes };
      return next;
    });
  };

  const moveUp = (index: number) => {
    if (index === 0) return;
    setGroups(prev => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const moveDown = (index: number) => {
    if (index === groups.length - 1) return;
    setGroups(prev => {
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const removeGroup = (index: number) => {
    if (groups.length < 2) {
      tip(t("dialogs.burgGroupsEditor.errors.noGroups"), false, "error");
      return;
    }
    openConfirm(t("dialogs.burgGroupsEditor.removeConfirm"), {
      title: t("dialogs.burgGroupsEditor.tips.remove"),
      confirm: t("common.remove"),
      onConfirm: () => {
        setGroups(prev => prev.filter((_, i) => i !== index));
      }
    });
  };

  const selectLimitation = (
    index: number,
    byLabel: string,
    data: { i?: number; name?: string; color?: string; removed?: boolean }[],
    initial: number[] | undefined,
    field: "biomes" | "states" | "cultures" | "religions"
  ) => {
    burgGroupSelectionStore.getState().open({
      kind: "items",
      title: t("dialogs.burgGroupsEditor.limitGroup"),
      byLabel,
      items: data,
      initial,
      onApply: selected => {
        updateGroup(index, { [field]: selected && selected.length > 0 ? selected : undefined } as Partial<BurgGroup>);
      }
    });
  };

  const selectFeaturesLimitation = (index: number, initial: Record<string, boolean> = {}) => {
    burgGroupSelectionStore.getState().open({
      kind: "features",
      initial,
      onApply: values => {
        updateGroup(index, { features: Object.keys(values).length ? values : undefined });
      }
    });
  };

  const burgCounts = groups.map(g => {
    return worldContext.pack?.burgs?.filter((burg: Burg) => !burg.removed && burg.group === g.name).length ?? 0;
  });

  return (
    <>
      <Dialog
        isOpen={isOpen}
        title={t("dialogs.burgGroupsEditor.title")}
        onClose={() => closeDialog("burgGroupsEditor")}
        buttons={[
          { label: t("common.apply"), onClick: handleApply },
          { label: t("common.add"), onClick: handleAdd },
          { label: t("common.restore"), onClick: handleRestore },
          { label: t("common.cancel"), onClick: () => closeDialog("burgGroupsEditor") }
        ]}
        className="fmg-dialog--auto-width overflow-hidden"
      >
        <div id="burgGroupsEditorContainer">
          {errorMsg && <div>{errorMsg}</div>}
          <table id="burgGroupsTable" className="table">
            <thead>
              <tr>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.order")}>
                  {t("dialogs.burgGroupsEditor.columns.order")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.name")}>{t("dialogs.burgGroupsEditor.columns.name")}</th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.preview")}>
                  {t("dialogs.burgGroupsEditor.columns.preview")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.min")}>{t("dialogs.burgGroupsEditor.columns.min")}</th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.max")}>{t("dialogs.burgGroupsEditor.columns.max")}</th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.percentile")}>
                  {t("dialogs.burgGroupsEditor.columns.percentile")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.biomes")}>
                  {t("dialogs.burgGroupsEditor.columns.biomes")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.states")}>
                  {t("dialogs.burgGroupsEditor.columns.states")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.cultures")}>
                  {t("dialogs.burgGroupsEditor.columns.cultures")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.religions")}>
                  {t("dialogs.burgGroupsEditor.columns.religions")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.features")}>
                  {t("dialogs.burgGroupsEditor.columns.features")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.count")}>
                  {t("dialogs.burgGroupsEditor.columns.count")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.active")}>
                  {t("dialogs.burgGroupsEditor.columns.active")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.default")}>
                  {t("dialogs.burgGroupsEditor.columns.default")}
                </th>
                <th data-tip={t("dialogs.burgGroupsEditor.tips.up")} />
                <th data-tip={t("dialogs.burgGroupsEditor.tips.down")} />
                <th data-tip={t("dialogs.burgGroupsEditor.tips.remove")} />
              </tr>
            </thead>
            <tbody id="burgGroupsBody">
              {groups.map((group, index) => (
                <tr key={group._id}>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.order")}>
                    <input
                      type="number"
                      min="1"
                      max="999"
                      step="1"
                      required
                      value={group.order || ""}
                      onChange={e => updateGroup(index, { order: e.target.valueAsNumber || 0 })}
                    />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.name")}>
                    <input
                      type="text"
                      required
                      value={group.name}
                      onChange={e => updateGroup(index, { name: e.target.value })}
                    />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.preview")}>
                    <select
                      value={group.preview || ""}
                      onChange={e => updateGroup(index, { preview: e.target.value || undefined })}
                    >
                      <option value="">{t("dialogs.burgGroupsEditor.previewNone")}</option>
                      <option value="watabou-city">{t("dialogs.burgGroupsEditor.previewCity")}</option>
                      <option value="watabou-village">{t("dialogs.burgGroupsEditor.previewVillage")}</option>
                      <option value="watabou-dwelling">{t("dialogs.burgGroupsEditor.previewDwelling")}</option>
                    </select>
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.min")}>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={group.min ?? ""}
                      onChange={e => updateGroup(index, { min: e.target.value ? e.target.valueAsNumber : undefined })}
                    />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.max")}>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={group.max ?? ""}
                      onChange={e => updateGroup(index, { max: e.target.value ? e.target.valueAsNumber : undefined })}
                    />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.percentile")}>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={group.percentile ?? ""}
                      onChange={e =>
                        updateGroup(index, { percentile: e.target.value ? e.target.valueAsNumber : undefined })
                      }
                    />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.biomes")}>
                    <button
                      type="button"
                      onClick={() => {
                        const biomes = Array(worldContext.biomesData.i.length)
                          .fill(null)
                          .map((_, i) => ({
                            i,
                            name: getBiomeNameLabel(worldContext.biomesData.name[i]),
                            color: worldContext.biomesData.color[i]
                          }));
                        selectLimitation(index, t("dialogs.selection.targets.biomes"), biomes, group.biomes, "biomes");
                      }}
                    >
                      {group.biomes?.length ? t("dialogs.burgGroupsEditor.some") : t("dialogs.burgGroupsEditor.all")}
                    </button>
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.states")}>
                    <button
                      type="button"
                      onClick={() =>
                        selectLimitation(
                          index,
                          t("dialogs.selection.targets.states"),
                          worldContext.pack.states,
                          group.states,
                          "states"
                        )
                      }
                    >
                      {group.states?.length ? t("dialogs.burgGroupsEditor.some") : t("dialogs.burgGroupsEditor.all")}
                    </button>
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.cultures")}>
                    <button
                      type="button"
                      onClick={() =>
                        selectLimitation(
                          index,
                          t("dialogs.selection.targets.cultures"),
                          worldContext.pack.cultures,
                          group.cultures,
                          "cultures"
                        )
                      }
                    >
                      {group.cultures?.length ? t("dialogs.burgGroupsEditor.some") : t("dialogs.burgGroupsEditor.all")}
                    </button>
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.religions")}>
                    <button
                      type="button"
                      onClick={() =>
                        selectLimitation(
                          index,
                          t("dialogs.selection.targets.religions"),
                          worldContext.pack.religions ?? [],
                          group.religions,
                          "religions"
                        )
                      }
                    >
                      {group.religions?.length ? t("dialogs.burgGroupsEditor.some") : t("dialogs.burgGroupsEditor.all")}
                    </button>
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.features")}>
                    <button
                      type="button"
                      onClick={() =>
                        selectFeaturesLimitation(index, group.features as Record<string, boolean> | undefined)
                      }
                    >
                      {group.features && Object.keys(group.features).length
                        ? t("dialogs.burgGroupsEditor.some")
                        : t("dialogs.burgGroupsEditor.any")}
                    </button>
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.count")}>{burgCounts[index]}</td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.active")}>
                    <input
                      type="checkbox"
                      className="native"
                      checked={group.active}
                      onChange={e => updateGroup(index, { active: e.target.checked })}
                    />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.default")}>
                    <input
                      type="radio"
                      checked={!!group.isDefault}
                      onChange={e => updateGroup(index, { isDefault: e.target.checked })}
                    />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.up")}>
                    <button type="button" className="icon-up-big" onClick={() => moveUp(index)} />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.down")}>
                    <button type="button" className="icon-down-big" onClick={() => moveDown(index)} />
                  </td>
                  <td data-tip={t("dialogs.burgGroupsEditor.tips.remove")}>
                    <button type="button" className="icon-trash" onClick={() => removeGroup(index)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Dialog>

      {selDialog?.kind === "items" && (
        <SelectionDialog
          isOpen={true}
          title={selDialog.title}
          byLabel={selDialog.byLabel}
          items={selDialog.items}
          initial={selDialog.initial}
          onApply={selDialog.onApply}
          onClose={closeSelDialog}
        />
      )}
      {selDialog?.kind === "features" && (
        <FeaturesSelectionDialog
          isOpen={true}
          initial={selDialog.initial}
          onApply={selDialog.onApply}
          onClose={closeSelDialog}
        />
      )}
    </>
  );
};
