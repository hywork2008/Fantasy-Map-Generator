import type React from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { filterAndSortBurgs } from "@/controllers/burgs-overview";
import { enterFocus, exitFocus } from "@/controllers/focus-view";
import { regeneratePopulationAndBurgs } from "@/controllers/population-editor";
import { computeProvinceRows } from "@/controllers/provinces-editor";
import { openRegionEditor } from "@/controllers/region-editor-handshake";
import { Burgs } from "@/generators/burgs-generator";
import { getProvinceFormNameLabel } from "@/i18n/generatedNames";
import { legacyMutation, patchBurg } from "@/runtime/worldRuntime";
import { tip } from "@/services/tooltipService";
import { useDialogState } from "@/store/dialogState";
import { useFocusViewState } from "@/store/focusViewState";
import { type ProvinceEditorTab, setProvinceEditorState, useProvinceEditorState } from "@/store/provinceEditorState";
import { BurgsTable } from "@/ui/components/tables/BurgsTable";
import { getAreaUnit } from "@/ui/helpers/domUtils";
import { si } from "@/utils";
import { Dialog } from "./Dialog";
import { closeDialog, openConfirm } from "./dialogService";
import { TableDialogLayout } from "./TableDialogLayout";

const TABS: { id: ProvinceEditorTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "burgs", label: "Burgs" }
];

export const ProvinceEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("provinceEditor"));
  const { provinceId, activeTab } = useProvinceEditorState();
  const isProvinceFocused = useFocusViewState(
    state => state.isActive && state.kind === "province" && state.id === provinceId
  );
  const [refreshTick, setRefreshTick] = useState(0);
  const refresh = () => setRefreshTick(t => t + 1);

  const [burgSort, setBurgSort] = useState<{ sortBy: string; sortOrder: "asc" | "desc" }>({
    sortBy: "name",
    sortOrder: "asc"
  });

  // Guarded on isOpen: these read/recompute from worldContext.pack, which is only populated
  // once a map exists. The dialog is always mounted (see DialogsContainer) but only opened
  // via a pencil icon on an existing province row, so the hooks below must stay cheap/no-op
  // while closed rather than touching pack before it's ready.
  const provinceRow = useMemo(() => {
    void refreshTick;
    if (!isOpen) return null;
    return computeProvinceRows(-1).rows.find(p => p.i === provinceId) ?? null;
  }, [isOpen, provinceId, refreshTick]);

  const burgsData = useMemo(() => {
    void refreshTick;
    if (!isOpen) return { rows: [], totalPopulation: 0, validCount: 0 };
    return filterAndSortBurgs(worldContext.pack?.burgs ?? [], {
      filterProvinceId: provinceId,
      sortBy: burgSort.sortBy,
      sortOrder: burgSort.sortOrder
    });
  }, [isOpen, provinceId, burgSort, refreshTick]);

  function handleSortBurgs(field: string): void {
    setBurgSort(prev =>
      prev.sortBy === field
        ? { sortBy: field, sortOrder: prev.sortOrder === "asc" ? "desc" : "asc" }
        : { sortBy: field, sortOrder: "desc" }
    );
  }

  function handleRemoveBurg(burgId: number): void {
    if (worldContext.pack.burgs[burgId]?.capital) {
      tip(t("messages.provinceEditorDialog.cannotRemoveCapitalChange"), false, "error");
      return;
    }
    openConfirm(t("messages.provinceEditorDialog.sureWantRemoveBurg"), {
      title: t("messages.provinceEditorDialog.removeBurg"),
      confirm: t("common.remove"),
      onConfirm: () => {
        legacyMutation(() => {
          Burgs.remove(burgId);
          return { result: undefined, topics: ["map.settlements", "map.annotations", "simulation.burgs"] };
        });
        refresh();
      }
    });
  }

  function handleToggleLock(burgId: number): void {
    const burg = worldContext.pack.burgs[burgId];
    if (!burg) return;
    patchBurg({ burgId, lock: !burg.lock });
    refresh();
  }

  function handleRegenerate(): void {
    openConfirm(t("messages.provinceEditorDialog.repositionNonCapitalNon"), {
      title: t("messages.provinceEditorDialog.regenerateBurgsPopulation"),
      confirm: t("messages.provinceEditorDialog.regenerate"),
      onConfirm: () => {
        const { cells } = worldContext.pack;
        regeneratePopulationAndBurgs(cells.i.filter(i => cells.province[i] === provinceId));
        refresh();
      }
    });
  }

  if (!isOpen || !provinceRow) return null;

  const areaUnit = getAreaUnit();

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.editProvince", { name: provinceRow.name })}
      onClose={() => closeDialog("provinceEditor")}
      className="fmg-dialog--table"
    >
      <TableDialogLayout
        className="province-editor-dialog"
        header={
          <div className="tab-row d-flex">
            {TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                className={activeTab === tab.id ? "pressed" : ""}
                onClick={() => setProvinceEditorState({ activeTab: tab.id })}
              >
                {tab.label}
              </button>
            ))}
          </div>
        }
        footer={
          activeTab === "overview" ? (
            <>
              <button
                type="button"
                className={`icon-target${isProvinceFocused ? " pressed" : ""}`}
                aria-pressed={isProvinceFocused}
                data-tip={
                  isProvinceFocused
                    ? t("dialogs.provinceEditor.restoreFullMapView")
                    : t("dialogs.provinceEditor.narrowMapViewOnly")
                }
                onClick={() => (isProvinceFocused ? exitFocus() : enterFocus("province", provinceId))}
              >
                {t("dialogs.provinceEditor.focusProvince")}
              </button>
              <button
                type="button"
                className="icon-map"
                data-tip={t("dialogs.provinceEditor.openEditRegionRegion")}
                onClick={e => openRegionEditor(provinceId, { freshLandUse: e.shiftKey })}
              >
                {t("dialogs.provinceEditor.openRegionEditor")}
              </button>
              <button
                type="button"
                className="icon-shuffle"
                data-tip={t("dialogs.provinceEditor.regenerateNonCapitalBurgs")}
                onClick={handleRegenerate}
              >
                {t("dialogs.provinceEditor.regenerateBurgsPopulation")}
              </button>
            </>
          ) : undefined
        }
      >
        {activeTab === "overview" && (
          <div id="provinceEditorOverview">
            <table className="fmg-table fmg-property-table">
              <tbody>
                <tr>
                  <th scope="row">ID:</th>
                  <td id="provinceId">{provinceId}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.provinceEditor.form")}</th>
                  <td>{getProvinceFormNameLabel(provinceRow.formName)}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.provinceEditor.state")}</th>
                  <td>{provinceRow.stateName}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.provinceEditor.capital")}</th>
                  <td>{provinceRow.capitalName}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.provinceEditor.burgs")}</th>
                  <td>{provinceRow.burgCount}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.provinceEditor.area")}</th>
                  <td>
                    {si(provinceRow.area)} {areaUnit}
                  </td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.provinceEditor.population")}</th>
                  <td>{si(provinceRow.population)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {activeTab === "burgs" && (
          <BurgsTable
            rows={burgsData.rows}
            sortBy={burgSort.sortBy}
            sortOrder={burgSort.sortOrder}
            onSort={handleSortBurgs}
            onRemoveBurg={handleRemoveBurg}
            onToggleLock={handleToggleLock}
          />
        )}
      </TableDialogLayout>
    </Dialog>
  );
};
