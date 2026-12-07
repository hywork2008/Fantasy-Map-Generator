import type React from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { filterAndSortBurgs } from "@/controllers/burgs-overview";
import { enterFocus } from "@/controllers/focus-view";
import { regeneratePopulationAndBurgs } from "@/controllers/population-editor";
import { computeProvinceRows, sortProvinceRows } from "@/controllers/provinces-editor";
import { computeStateRows } from "@/controllers/states-editor";
import { estimatePolityAgeForRace, FOUNDING_COUPLES_DEFAULT, formatPolityAgeYears } from "@/data/polityAgeEstimate";
import { HUMAN_RACE_ID } from "@/data/races";
import { Burgs } from "@/generators/burgs-generator";
import { getStateFormNameLabel } from "@/i18n/generatedNames";
import { legacyMutation, patchBurg } from "@/runtime/worldRuntime";
import { tip } from "@/services/tooltipService";
import { useDialogState } from "@/store/dialogState";
import { type ExtensionEditorTab, getEnabledEditorTabs, useExtensionState } from "@/store/extensionState";
import { type StateEditorTab, setStateEditorState, useStateEditorState } from "@/store/stateEditorState";
import { BurgsTable } from "@/ui/components/tables/BurgsTable";
import { ProvincesTable } from "@/ui/components/tables/ProvincesTable";
import { getAreaUnit } from "@/ui/helpers/domUtils";
import { si } from "@/utils";
import { Dialog } from "./Dialog";
import { closeDialog, openConfirm } from "./dialogService";
import { TableDialogLayout } from "./TableDialogLayout";

const TABS: { id: StateEditorTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "provinces", label: "Provinces" },
  { id: "burgs", label: "Burgs" }
];

const StateEditorTabBar: React.FC<{
  tabs: readonly ExtensionEditorTab[];
  activeTab: string;
  onSelect: (tabId: string) => void;
}> = ({ tabs, activeTab, onSelect }) => {
  const { t } = useTranslation();
  return (
    <div className="tab-row d-flex" role="tablist" aria-label={t("dialogs.stateEditor.stateEditorSections")}>
      {TABS.map(tab => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          className={activeTab === tab.id ? "pressed" : ""}
          onClick={() => onSelect(tab.id)}
        >
          {t(`extensions.editorTabs.${tab.id}`, { defaultValue: tab.label })}
        </button>
      ))}
      {tabs.map(tab => (
        <button
          key={tab.id}
          id={`stateEditorTab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          className={activeTab === tab.id ? "pressed" : ""}
          onClick={() => onSelect(tab.id)}
        >
          {t(`extensions.editorTabs.${tab.id}`, { defaultValue: tab.label })}
        </button>
      ))}
    </div>
  );
};

export const StateEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("stateEditor"));
  const { stateId, activeTab } = useStateEditorState();
  const allEditorTabs = useExtensionState(state => state.editorTabs);
  const enabledExtensions = useExtensionState(state => state.enabledExtensions);
  const editorTabs = useMemo(
    () => getEnabledEditorTabs(allEditorTabs, enabledExtensions, "stateEditor"),
    [allEditorTabs, enabledExtensions]
  );
  const [refreshTick, setRefreshTick] = useState(0);
  const refresh = () => setRefreshTick(t => t + 1);

  const [provinceSort, setProvinceSort] = useState({ sortBy: "name", sortDirection: 1 });
  const [burgSort, setBurgSort] = useState<{ sortBy: string; sortOrder: "asc" | "desc" }>({
    sortBy: "name",
    sortOrder: "asc"
  });

  // Guarded on isOpen: these read/recompute from worldContext.pack, which is only populated
  // once a map exists. The dialog is only ever opened via a pencil icon on an existing
  // state/province row, but it's always mounted (see DialogsContainer), so the hooks below
  // must stay cheap/no-op while closed rather than touching pack before it's ready.
  const stateRow = useMemo(() => {
    void refreshTick;
    if (!isOpen) return null;
    return computeStateRows().rows.find(s => s.i === stateId) ?? null;
  }, [isOpen, stateId, refreshTick]);

  const provincesData = useMemo(() => {
    void refreshTick;
    if (!isOpen)
      return { rows: [], stateOptions: [], totalProvinces: 0, totalBurgs: 0, totalArea: 0, totalPopulation: 0 };
    return computeProvinceRows(stateId);
  }, [isOpen, stateId, refreshTick]);

  const sortedProvinces = useMemo(
    () => sortProvinceRows(provincesData.rows, provinceSort.sortBy, provinceSort.sortDirection),
    [provincesData.rows, provinceSort]
  );

  const burgsData = useMemo(() => {
    void refreshTick;
    if (!isOpen) return { rows: [], totalPopulation: 0, validCount: 0 };
    return filterAndSortBurgs(worldContext.pack?.burgs ?? [], {
      filterStateId: stateId,
      sortBy: burgSort.sortBy,
      sortOrder: burgSort.sortOrder
    });
  }, [isOpen, stateId, burgSort, refreshTick]);

  /** Demographic “how old could this realm be?” from race fertility + population. */
  const polityAge = useMemo(() => {
    void refreshTick;
    if (!isOpen || stateRow == null || !stateRow.i) return null;
    const culture = worldContext.pack?.cultures?.[stateRow.culture];
    const raceId = culture?.race ?? HUMAN_RACE_ID;
    return estimatePolityAgeForRace(stateRow.population, worldContext.pack?.races, raceId, FOUNDING_COUPLES_DEFAULT);
  }, [isOpen, stateRow, refreshTick]);

  function handleSortProvinces(field: string): void {
    setProvinceSort(prev =>
      prev.sortBy === field
        ? { sortBy: field, sortDirection: -prev.sortDirection }
        : { sortBy: field, sortDirection: -1 }
    );
  }

  function handleSortBurgs(field: string): void {
    setBurgSort(prev =>
      prev.sortBy === field
        ? { sortBy: field, sortOrder: prev.sortOrder === "asc" ? "desc" : "asc" }
        : { sortBy: field, sortOrder: "desc" }
    );
  }

  function handleRemoveBurg(burgId: number): void {
    if (worldContext.pack.burgs[burgId]?.capital) {
      tip(t("messages.stateEditorDialog.cannotRemoveCapitalChange"), false, "error");
      return;
    }
    openConfirm(t("messages.stateEditorDialog.sureWantRemoveBurg"), {
      title: t("messages.stateEditorDialog.removeBurg"),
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
    openConfirm(t("messages.stateEditorDialog.repositionNonCapitalNon"), {
      title: t("messages.stateEditorDialog.regenerateBurgsPopulation"),
      confirm: t("messages.stateEditorDialog.regenerate"),
      onConfirm: () => {
        const { cells } = worldContext.pack;
        regeneratePopulationAndBurgs(cells.i.filter(i => cells.state[i] === stateId));
        refresh();
      }
    });
  }

  if (!isOpen || !stateRow) return null;

  const areaUnit = getAreaUnit();
  const ActiveExtensionComponent = editorTabs.find(tab => tab.id === activeTab)?.component;

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.editState", { name: stateRow.name })}
      onClose={() => closeDialog("stateEditor")}
      className="fmg-dialog--table"
    >
      <TableDialogLayout
        className="state-editor-dialog"
        header={
          <StateEditorTabBar
            tabs={editorTabs}
            activeTab={activeTab}
            onSelect={tabId => setStateEditorState({ activeTab: tabId })}
          />
        }
        footer={
          activeTab === "overview" ? (
            <>
              <button
                type="button"
                className="icon-target"
                data-tip={t("dialogs.stateEditor.narrowMapViewOnly")}
                onClick={() => enterFocus("state", stateId)}
              >
                {t("dialogs.stateEditor.focusState")}
              </button>
              <button
                type="button"
                className="icon-shuffle"
                data-tip={t("dialogs.stateEditor.regenerateNonCapitalBurgs")}
                onClick={handleRegenerate}
              >
                {t("dialogs.stateEditor.regenerateBurgsPopulation")}
              </button>
            </>
          ) : undefined
        }
      >
        {activeTab === "overview" && (
          <div id="stateEditorOverview">
            <table className="fmg-table fmg-property-table">
              <tbody>
                <tr>
                  <th scope="row">ID:</th>
                  <td id="stateId">{stateId}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.form")}</th>
                  <td>{getStateFormNameLabel(stateRow.formName)}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.capital")}</th>
                  <td>{stateRow.capitalName}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.culture")}</th>
                  <td>{stateRow.cultureName}</td>
                </tr>
                {polityAge && (
                  <tr
                    data-tip={
                      polityAge.status === "ok"
                        ? t("dialogs.stateEditor.assumesClosedBirthGrowth", { note: polityAge.note })
                        : polityAge.note
                    }
                  >
                    <th scope="row">{t("dialogs.stateEditor.dominantRace")}</th>
                    <td>{polityAge.raceName}</td>
                  </tr>
                )}
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.type")}</th>
                  <td>{stateRow.type}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.provinces")}</th>
                  <td>{provincesData.totalProvinces}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.burgs")}</th>
                  <td>{stateRow.burgs}</td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.area")}</th>
                  <td>
                    {si(stateRow.area)} {areaUnit}
                  </td>
                </tr>
                <tr>
                  <th scope="row">{t("dialogs.stateEditor.population")}</th>
                  <td>{si(stateRow.population)}</td>
                </tr>
                {polityAge && (
                  <tr
                    data-tip={
                      polityAge.status === "ok"
                        ? t("dialogs.stateEditor.estimatedYearsIfRealm", {
                            couples: FOUNDING_COUPLES_DEFAULT,
                            raceName: polityAge.raceName,
                            foundingPopulation: polityAge.foundingPopulation,
                            rMax: polityAge.rMax.toFixed(2),
                            generationYears: Math.round(polityAge.generationYears),
                            note: polityAge.note
                          })
                        : polityAge.note
                    }
                  >
                    <th scope="row">{t("dialogs.stateEditor.estPolityAge")}</th>
                    <td>
                      {polityAge.status === "ok" ? (
                        <>
                          {formatPolityAgeYears(polityAge.years)}
                          {polityAge.generations !== null && (
                            <span style={{ opacity: 0.75 }}>
                              {" "}
                              {t("dialogs.stateEditor.generationsFrom", {
                                generations: polityAge.generations,
                                couples: FOUNDING_COUPLES_DEFAULT
                              })}
                            </span>
                          )}
                        </>
                      ) : polityAge.status === "too_small" ? (
                        t("dialogs.stateEditor.recentFounding", { years: formatPolityAgeYears(0) })
                      ) : (
                        <>
                          — <span style={{ opacity: 0.8 }}>{polityAge.note}</span>
                        </>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {ActiveExtensionComponent && <ActiveExtensionComponent />}

        {activeTab === "provinces" && (
          <ProvincesTable
            provinces={sortedProvinces}
            sortBy={provinceSort.sortBy}
            sortDirection={provinceSort.sortDirection}
            onSort={handleSortProvinces}
            isPercentageMode={false}
            totalArea={provincesData.totalArea}
            totalPopulation={provincesData.totalPopulation}
            totalBurgs={provincesData.totalBurgs}
            hideStateColumn
          />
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
