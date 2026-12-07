import type React from "react";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { editBurgGroups } from "@/controllers/burg-group-editor";
import {
  downloadBurgsData,
  filterAndSortBurgs,
  importBurgNames,
  regenerateBurgNames,
  renameBurgsInBulk,
  showBurgsChart,
  startAddBurgMode,
  stopAddBurgMode
} from "@/controllers/burgs-overview";
import { uploadFile } from "@/controllers/editors";
import { Burgs } from "@/generators/burgs-generator";
import { legacyMutation, patchBurg } from "@/runtime/worldRuntime";
import { tip } from "@/services/tooltipService";
import { useBurgsOverviewState } from "@/store/burgsOverviewState";
import { useDialogState } from "@/store/dialogState";
import { useExtensionState } from "@/store/extensionState";
import { BurgsTable } from "@/ui/components/tables/BurgsTable";
import { si } from "@/utils";
import { type BurgFeature, burgFeatures } from "@/utils/burgFeatures";
import { Dialog } from "./Dialog";
import { closeDialog, openConfirm } from "./dialogService";

export const BurgsOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("burgsOverview"));
  const {
    sortBy,
    sortOrder,
    searchText,
    filterStateId,
    filterCultureId,
    filterProvinceId,
    filterGroup,
    filterFeature,
    addMode,
    refreshCounter,
    toggleSortBy,
    setSearchText,
    setFilterStateId,
    setFilterCultureId,
    setFilterProvinceId,
    setFilterGroup,
    setFilterFeature,
    setAddMode,
    refresh
  } = useBurgsOverviewState();

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Manage add-burg map interaction
  useEffect(() => {
    if (!isOpen) return;
    if (addMode) {
      startAddBurgMode(() => {
        setAddMode(false);
        refresh();
      });
    } else {
      stopAddBurgMode();
    }
    return () => stopAddBurgMode();
  }, [addMode, isOpen, setAddMode, refresh]);

  // Cleanup on close
  useEffect(() => {
    if (!isOpen && addMode) {
      setAddMode(false);
      stopAddBurgMode();
    }
  }, [isOpen, addMode, setAddMode]);

  const sortedStates = useMemo(() => {
    void refreshCounter;
    return (worldContext.pack?.states ?? []).filter(s => !s.removed).sort((a, b) => (a.name > b.name ? 1 : -1));
  }, [refreshCounter]);

  const sortedCultures = useMemo(() => {
    void refreshCounter;
    return (worldContext.pack?.cultures ?? [])
      .filter(c => c.i && !c.removed)
      .sort((a, b) => (a.name > b.name ? 1 : -1));
  }, [refreshCounter]);

  const sortedProvinces = useMemo(() => {
    void refreshCounter;
    return (worldContext.pack?.provinces ?? [])
      .filter(p => p.i && !p.removed)
      .sort((a, b) => (a.name > b.name ? 1 : -1));
  }, [refreshCounter]);

  const uniqueGroups = useMemo(() => {
    void refreshCounter;
    const groups = new Set<string>();
    (worldContext.pack?.burgs ?? []).forEach(b => {
      if (b.i && !b.removed && b.group) groups.add(b.group);
    });
    return Array.from(groups).sort();
  }, [refreshCounter]);

  const overviewColumns = useExtensionState(state => state.burgOverviewColumns);

  const { filteredBurgs, totalPopulation, columnTotals, validCount } = useMemo(() => {
    void refreshCounter;
    const { rows, totalPopulation, columnTotals, validCount } = filterAndSortBurgs(worldContext.pack?.burgs ?? [], {
      searchText,
      filterStateId,
      filterCultureId,
      filterProvinceId,
      filterGroup,
      filterFeature,
      sortBy,
      sortOrder
    });
    return { filteredBurgs: rows, totalPopulation, columnTotals, validCount };
  }, [
    refreshCounter,
    searchText,
    filterStateId,
    filterCultureId,
    filterProvinceId,
    filterGroup,
    filterFeature,
    sortBy,
    sortOrder
  ]);

  const allLocked = useMemo(() => {
    void refreshCounter;
    const active = (worldContext.pack?.burgs ?? []).filter(b => b.i && !b.removed);
    return active.length > 0 && active.every(b => b.lock);
  }, [refreshCounter]);

  function handleToggleLockAll(): void {
    const activeBurgs = (worldContext.pack?.burgs ?? []).filter(b => b.i && !b.removed);
    const locked = activeBurgs.every(b => b.lock);
    activeBurgs.forEach(b => {
      b.lock = !locked;
    });
    refresh();
  }

  function handleToggleLock(burgId: number): void {
    const burg = worldContext.pack.burgs[burgId];
    if (!burg) return;
    patchBurg({ burgId, lock: !burg.lock });
    refresh();
  }

  function handleRemoveBurg(burgId: number): void {
    if (worldContext.pack.burgs[burgId]?.capital) {
      tip("You cannot remove the capital. Please change the state capital first", false, "error");
      return;
    }
    openConfirm("Are you sure you want to remove the burg? This action cannot be reverted", {
      title: "Remove burg",
      confirm: "Remove",
      onConfirm: () => {
        legacyMutation(() => {
          Burgs.remove(burgId);
          return { result: undefined, topics: ["map.settlements", "map.annotations", "simulation.burgs"] };
        });
        refresh();
      }
    });
  }

  function handleRemoveAll(): void {
    const count = (worldContext.pack?.burgs ?? []).filter(b => b.i && !b.removed && !b.capital && !b.lock).length;
    openConfirm(
      `Are you sure you want to remove all <i>unlocked</i> burgs except for capitals?<br><i>To remove a capital you have to remove its state first</i>`,
      {
        title: `Remove ${count} burgs`,
        confirm: "Remove",
        onConfirm: () => {
          legacyMutation(() => {
            for (const b of (worldContext.pack?.burgs ?? []).filter(b => b.i && !(b.capital || b.lock))) {
              Burgs.remove(b.i!);
            }
            return { result: undefined, topics: ["map.settlements", "map.annotations", "simulation.burgs"] };
          });
          refresh();
        }
      }
    );
  }

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.burgsOverview")}
      onClose={() => closeDialog("burgsOverview")}
      className="fmg-dialog--table"
    >
      <div id="burgsOverviewContainer">
        <BurgsTable
          rows={filteredBurgs}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSort={toggleSortBy}
          onRemoveBurg={handleRemoveBurg}
          onToggleLock={handleToggleLock}
          showProvinceColumn={false}
          showCultureColumn={false}
        />

        <div
          id="burgsFilters"
          data-tip={t("dialogs.burgsOverview.applyFilter")}
          className="d-flex"
          style={{ flexWrap: "wrap" }}
        >
          <label htmlFor="burgsSearch" data-tip={t("dialogs.burgsOverview.filterNameProvinceState")}>
            {t("dialogs.burgsOverview.search")}{" "}
            <input id="burgsSearch" type="search" value={searchText} onChange={e => setSearchText(e.target.value)} />
          </label>
          <label htmlFor="burgsFilterState">
            {t("dialogs.burgsOverview.state")}
            <select id="burgsFilterState" value={filterStateId} onChange={e => setFilterStateId(+e.target.value)}>
              <option value="-1">{t("dialogs.burgsOverview.all")}</option>
              <option value="0">{worldContext.pack?.states?.[0]?.name ?? t("dialogs.burgsOverview.neutral")}</option>
              {sortedStates
                .filter(s => s.i)
                .map(s => (
                  <option key={s.i} value={s.i}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <label htmlFor="burgsFilterCulture">
            {t("dialogs.burgsOverview.culture")}
            <select id="burgsFilterCulture" value={filterCultureId} onChange={e => setFilterCultureId(+e.target.value)}>
              <option value="-1">{t("dialogs.burgsOverview.all")}</option>
              <option value="0">
                {worldContext.pack?.cultures?.[0]?.name ?? t("dialogs.burgsOverview.wildlands")}
              </option>
              {sortedCultures.map(c => (
                <option key={c.i} value={c.i}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="burgsFilterProvince">
            {t("dialogs.burgsOverview.province")}
            <select
              id="burgsFilterProvince"
              value={filterProvinceId}
              onChange={e => setFilterProvinceId(+e.target.value)}
            >
              <option value="-1">{t("dialogs.burgsOverview.all")}</option>
              {sortedProvinces.map(p => (
                <option key={p.i} value={p.i}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="burgsFilterGroup">
            {t("dialogs.burgsOverview.group")}
            <select id="burgsFilterGroup" value={filterGroup} onChange={e => setFilterGroup(e.target.value)}>
              <option value="">{t("dialogs.burgsOverview.all")}</option>
              {uniqueGroups.map(g => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="burgsFilterFeature">
            {t("dialogs.burgsOverview.feature")}
            <select
              id="burgsFilterFeature"
              value={filterFeature}
              onChange={e => setFilterFeature(e.target.value as BurgFeature | "")}
            >
              <option value="">{t("dialogs.burgsOverview.all")}</option>
              {burgFeatures.map(feature => (
                <option key={feature.id} value={feature.id}>
                  {feature.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div id="burgsTotal" className="totalLine">
          <div data-tip={t("dialogs.burgsOverview.burgsDisplayed")}>
            {t("dialogs.burgsOverview.burgs")}
            {filteredBurgs.length} of {validCount}
          </div>
          <div data-tip={t("dialogs.burgsOverview.averagePopulation")}>
            {t("dialogs.burgsOverview.averagePopulation2")}
            {filteredBurgs.length ? si(totalPopulation / filteredBurgs.length) : "0"}
          </div>
          {overviewColumns.map(column => (
            <div key={column.id} data-tip={column.tip}>
              {t("dialogs.burgsOverview.avg")} {column.label}:
              {column.format(filteredBurgs.length ? (columnTotals[column.id] ?? 0) / filteredBurgs.length : 0)}
            </div>
          ))}
        </div>

        <div id="burgsFooter" className="footer">
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.refreshEditor")}
            className="icon-cw"
            onClick={refresh}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.editBurgGroups")}
            className="icon-cog"
            onClick={() => editBurgGroups()}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.showBurgsBubbleChart")}
            className="icon-chart-area"
            onClick={showBurgsChart}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.regenerateBurgNamesBased")}
            className="icon-retweet"
            onClick={() => regenerateBurgNames(refresh)}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.addNewBurgHold")}
            className={`icon-plus${addMode ? " pressed" : ""}`}
            onClick={() => setAddMode(!addMode)}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.saveBurgsRelatedData")}
            className="icon-download"
            onClick={() => downloadBurgsData()}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.renameBurgsBulk")}
            className="icon-upload"
            onClick={() => renameBurgsInBulk(() => fileInputRef.current?.click())}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.lockUnlockAllBurgs")}
            className={allLocked ? "icon-lock-open" : "icon-lock"}
            onClick={handleToggleLockAll}
          />
          <button
            type="button"
            data-tip={t("dialogs.burgsOverview.removeAllUnlockedBurgs")}
            className="icon-trash"
            onClick={handleRemoveAll}
          />
          <input
            ref={fileInputRef}
            type="file"
            id="burgsListToLoad"
            className="d-none"
            onChange={e => {
              if (e.target.files?.[0]) uploadFile(e.target as HTMLInputElement, data => importBurgNames(data, refresh));
            }}
          />
        </div>
      </div>
    </Dialog>
  );
};
