import React, { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import {
  addRegimentOnMap,
  clearAddRegimentClickHandler,
  downloadRegimentsData,
  regimentHighlightOff,
  regimentHighlightOn
} from "@/controllers/regiments-overview";
import { useDialogState } from "@/store/dialogState";
import { useRegimentsOverviewState } from "@/store/regimentsOverviewState";
import { FillBox } from "@/ui/components/FillBox";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { capitalize, si } from "@/utils";
import { isGunpowderEraEnabled, isGunpowderEraMilitaryUnit } from "@/utils/gunpowderEra";
import { integerizeToTotal } from "@/utils/numberUtils";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

function SortHeader({
  field,
  label,
  numeric,
  sortBy,
  sortOrder,
  toggleSortBy
}: {
  field: string;
  label: string;
  numeric?: boolean;
  sortBy: string;
  sortOrder: "asc" | "desc";
  toggleSortBy: (field: string) => void;
}) {
  const { t } = useTranslation();
  let sortClass = "";
  if (sortBy === field) {
    sortClass =
      sortOrder === "asc"
        ? numeric
          ? "icon-sort-number-up"
          : "icon-sort-name-up"
        : numeric
          ? "icon-sort-number-down"
          : "icon-sort-name-down";
  }
  return (
    <th
      data-tip={t("dialogs.regimentsOverview.clickSort", { label })}
      className={`sortable ${numeric ? "" : "alphabetically"} ${sortClass}`}
      onClick={() => toggleSortBy(field)}
      data-sortby={field}
    >
      {label}
    </th>
  );
}

export const RegimentsOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("regimentsOverview"));
  const {
    sortBy,
    sortOrder,
    percentageMode,
    filterStateId,
    addMode,
    refreshCounter,
    toggleSortBy,
    togglePercentageMode,
    setFilterStateId,
    setAddMode,
    refresh
  } = useRegimentsOverviewState();

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshCounter intentionally triggers recompute of external worldContext data
  const unitTypes = useMemo(
    () =>
      (worldContext.options?.military ?? []).filter(
        unit =>
          unit.enabled !== false && (isGunpowderEraEnabled(worldContext.options) || !isGunpowderEraMilitaryUnit(unit))
      ),
    [refreshCounter]
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshCounter intentionally triggers recompute of external worldContext data
  const states = useMemo(() => (worldContext.pack?.states ?? []).filter(s => s.i && !s.removed), [refreshCounter]);

  const { rows, totals } = useMemo(() => {
    void refreshCounter;
    const military = unitTypes;
    type RowItem = {
      stateId: number;
      stateName: string;
      stateFullName: string;
      stateColor: string;
      regiment: NonNullable<(typeof worldContext.pack.states)[0]["military"]>[0];
    };
    const rawRows: RowItem[] = [];

    for (const s of worldContext.pack?.states ?? []) {
      if (!s.i || s.removed || !s.military?.length) continue;
      if (filterStateId !== -1 && s.i !== filterStateId) continue;
      for (const r of s.military) {
        rawRows.push({
          stateId: s.i,
          stateName: s.name,
          stateFullName: s.fullName ?? s.name,
          stateColor: s.color ?? "#999",
          regiment: r
        });
      }
    }

    const sorted = [...rawRows].sort((a, b) => {
      let valA: string | number = 0;
      let valB: string | number = 0;

      if (sortBy === "state") {
        valA = a.stateName;
        valB = b.stateName;
      } else if (sortBy === "name") {
        valA = a.regiment.name;
        valB = b.regiment.name;
      } else if (sortBy === "total") {
        valA = a.regiment.a;
        valB = b.regiment.a;
      } else {
        valA = a.regiment.u[sortBy] ?? 0;
        valB = b.regiment.u[sortBy] ?? 0;
      }

      const cmp = typeof valA === "string" ? valA.localeCompare(valB as string) : valA - (valB as number);
      return sortOrder === "asc" ? cmp : -cmp;
    });

    const sumUnits: Record<string, number> = {};
    for (const u of military) sumUnits[u.name] = 0;
    let sumTotal = 0;
    for (const { regiment: r } of sorted) {
      sumTotal += r.a;
      for (const u of military) sumUnits[u.name] = (sumUnits[u.name] ?? 0) + (r.u[u.name] ?? 0);
    }
    // Same drift/rounding problem as the per-row cells (see integerizeToTotal usage in
    // renderRow), aggregated across every displayed regiment for the footer line.
    const integerUnitTotals = integerizeToTotal(
      military.map(u => sumUnits[u.name] ?? 0),
      sumTotal
    );

    return { rows: sorted, totals: { units: sumUnits, total: sumTotal, integerUnits: integerUnitTotals } };
  }, [refreshCounter, filterStateId, sortBy, sortOrder, unitTypes]);

  // Manage add-regiment map interaction
  useEffect(() => {
    if (!isOpen) return;
    if (addMode) {
      addRegimentOnMap(filterStateId, () => {
        setAddMode(false);
        refresh();
      });
    } else {
      clearAddRegimentClickHandler();
    }
    return () => clearAddRegimentClickHandler();
  }, [addMode, isOpen, filterStateId, setAddMode, refresh]);

  useEffect(() => {
    const handleRefresh = () => refresh();
    document.addEventListener("fmg:refresh-military", handleRefresh);
    return () => document.removeEventListener("fmg:refresh-military", handleRefresh);
  }, [refresh]);

  // Clean up add mode when dialog closes
  useEffect(() => {
    if (!isOpen && addMode) {
      setAddMode(false);
      clearAddRegimentClickHandler();
    }
  }, [isOpen, addMode, setAddMode]);

  // Percentage mode reads raw fractional values (accuracy matters more than sum-matching
  // for a rounded percentage). Absolute mode is handled per-row in renderRow instead: unit
  // counts are continuously-simulated floats (see src/generators/manpower.ts), so rounding
  // each independently would both show decimals and let a row's unit columns fail to add up
  // to its Total column — integerizeToTotal keeps them consistent.
  const displayPercentage = (value: number, type: string): string => {
    const total = type === "total" ? totals.total : (totals.units[type] ?? 0);
    return total ? `${Math.round((value / total) * 100)}%` : "0%";
  };

  const sortedStates = useMemo(() => [...states].sort((a, b) => (a.name > b.name ? 1 : -1)), [states]);

  const parentRef = React.useRef<HTMLDivElement>(null);

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.regimentsOverview")}
      className="fmg-dialog--table"
      onClose={() => closeDialog("regimentsOverview")}
    >
      <div id="regimentsOverviewContainer">
        <div
          ref={parentRef}
          id="regimentsBody"
          className="table"
          data-type={percentageMode ? "percentage" : "absolute"}
        >
          <table className="fmg-table states-table">
            <colgroup>
              <col />
              <col />
              {unitTypes.map(u => (
                <col key={u.name} />
              ))}
              <col />
            </colgroup>
            <thead id="regimentsHeader">
              <tr className="header">
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  toggleSortBy={toggleSortBy}
                  field="state"
                  label={t("dialogs.regimentsOverview.state")}
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  toggleSortBy={toggleSortBy}
                  field="name"
                  label={t("dialogs.regimentsOverview.name")}
                />
                {unitTypes.map(u => (
                  <SortHeader
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    toggleSortBy={toggleSortBy}
                    key={u.name}
                    field={u.name}
                    label={capitalize(u.name.replace(/_/g, " "))}
                    numeric
                  />
                ))}
                <th
                  id="regimentsTotal"
                  data-tip={t("dialogs.regimentsOverview.totalMilitaryPersonnelNot")}
                  className={`sortable ${sortBy === "total" ? (sortOrder === "asc" ? "icon-sort-number-up" : "icon-sort-number-down") : ""}`}
                  data-sortby="total"
                  onClick={() => toggleSortBy("total")}
                >
                  {t("common.total")}
                </th>
              </tr>
            </thead>
            <VirtualTableBody
              items={rows}
              scrollElementRef={parentRef}
              renderRow={({ stateId, stateName, stateFullName, stateColor, regiment: r }) => {
                const rawUnits = unitTypes.map(u => r.u[u.name] ?? 0);
                // Integerize once per row so the displayed unit columns always sum to the
                // displayed Total column, instead of each cell rounding independently.
                const integerUnits = integerizeToTotal(rawUnits, r.a);
                return (
                  <tr
                    key={`${stateId}-${r.i}`}
                    className="states"
                    data-id={r.i}
                    data-s={stateId}
                    data-state={stateName}
                    data-name={r.name}
                    data-total={Math.round(r.a)}
                    onMouseEnter={() => regimentHighlightOn(stateId, r.i)}
                    onMouseLeave={() => regimentHighlightOff(stateId, r.i)}
                    onClick={() =>
                      import("@/controllers/regiment-editor").then(m => m.editRegiment(`#regiment${stateId}-${r.i}`))
                    }
                  >
                    <td>
                      <FillBox data-tip={stateFullName} fill={stateColor} disabled />
                      <input data-tip={stateFullName} value={stateName} readOnly />
                    </td>
                    <td>
                      {r.icon && (r.icon.startsWith("http") || r.icon.startsWith("data:image")) ? (
                        <img
                          src={r.icon}
                          data-tip={t("dialogs.regimentsOverview.regimentSEmblem")}
                          alt={t("dialogs.regimentsOverview.emblem")}
                        />
                      ) : (
                        <span data-tip={t("dialogs.regimentsOverview.regimentSEmblem")}>{r.icon ?? ""}</span>
                      )}
                      <input data-tip={t("dialogs.regimentsOverview.regimentSName")} value={r.name} readOnly />
                    </td>
                    {unitTypes.map((u, idx) => (
                      <td
                        key={u.name}
                        className="numeric"
                        data-type={u.name}
                        data-tip={t("dialogs.regimentsOverview.unitsNumber", { name: capitalize(u.name) })}
                      >
                        {percentageMode ? displayPercentage(rawUnits[idx], u.name) : integerUnits[idx]}
                      </td>
                    ))}
                    <td
                      className="numeric"
                      data-type="total"
                      data-tip={t("dialogs.regimentsOverview.totalMilitaryPersonnelNot2")}
                    >
                      {percentageMode ? displayPercentage(r.a, "total") : Math.round(r.a)}
                    </td>
                  </tr>
                );
              }}
            />
            <tfoot>
              <tr
                id="regimentsTotalLine"
                className="totalLine"
                data-tip={t("dialogs.regimentsOverview.totalAllDisplayedRegiments")}
              >
                <td colSpan={2}>
                  {t("dialogs.regimentsOverview.regiments")} {rows.length}
                </td>
                {unitTypes.map((u, idx) => (
                  <td key={u.name} className="numeric">
                    {si(totals.integerUnits[idx])}
                  </td>
                ))}
                <td className="numeric">{si(totals.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div id="regimentsFooter" className="footer">
          <button
            type="button"
            data-tip={t("dialogs.regimentsOverview.refreshOverviewScreen")}
            className="icon-cw"
            onClick={refresh}
          />
          <button
            type="button"
            data-tip={t("dialogs.regimentsOverview.togglePercentageAbsoluteValues")}
            className={`icon-percent${percentageMode ? " pressed" : ""}`}
            onClick={togglePercentageMode}
          />
          <button
            type="button"
            data-tip={t("dialogs.regimentsOverview.addNewRegiment")}
            className={`icon-user-plus${addMode ? " pressed" : ""}`}
            onClick={() => setAddMode(!addMode)}
          />
          <div data-tip={t("dialogs.regimentsOverview.selectState")} className="d-inline-block">
            <span>{t("dialogs.regimentsOverview.state2")} </span>
            <select value={filterStateId} onChange={e => setFilterStateId(+e.target.value)}>
              <option value="-1">{t("dialogs.regimentsOverview.all")}</option>
              {sortedStates.map(s => (
                <option key={s.i} value={s.i}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            data-tip={t("dialogs.regimentsOverview.saveMilitaryRelatedData")}
            className="icon-download"
            onClick={downloadRegimentsData}
          />
        </div>
      </div>
    </Dialog>
  );
};
