import React, { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { downloadFile, getFileName } from "@/controllers/editors";
import {
  militaryRecalculate,
  militaryStateHighlightOff,
  militaryStateHighlightOn,
  updateStateWarAlert
} from "@/controllers/military-overview";
import { overviewRegiments } from "@/controllers/regiments-overview";
import { dialogStore, useDialogState } from "@/store/dialogState";
import { useMilitaryOverviewState } from "@/store/militaryOverviewState";
import { FillBox } from "@/ui/components/FillBox";
import { IconButton } from "@/ui/components/IconButton";
import { SortableHeader } from "@/ui/components/tables/SortableHeader";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { capitalize, rn, si, wiki } from "@/utils";
import { isGunpowderEraEnabled, isGunpowderEraMilitaryUnit } from "@/utils/gunpowderEra";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const MilitaryOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("militaryOverview"));
  const { sortBy, sortOrder, percentageMode, refreshCounter, toggleSortBy, togglePercentageMode, refresh } =
    useMilitaryOverviewState();

  useEffect(() => {
    const handleRefresh = () => refresh();
    document.addEventListener("fmg:refresh-military", handleRefresh);
    return () => document.removeEventListener("fmg:refresh-military", handleRefresh);
  }, [refresh]);

  const { militaryOptions, lines, totals } = useMemo(() => {
    void refreshCounter;
    const options = (worldContext.options?.military || []).filter(
      unit => isGunpowderEraEnabled(worldContext.options) || !isGunpowderEraMilitaryUnit(unit)
    );

    let processedLines = (worldContext.pack?.states || [])
      .filter(s => s.i && !s.removed)
      .map(s => {
        const population = rn(
          ((s.rural ?? 0) + (s.urban ?? 0) * worldContext.urbanization) * worldContext.populationRate
        );

        const getForces = (u: { name: string }) => s.military?.reduce((acc, r) => acc + (r.u[u.name] || 0), 0) || 0;
        const total = options.reduce((acc, u) => acc + getForces(u) * u.crew, 0);
        const rate = population > 0 ? (total / population) * 100 : 0;

        const unitsData: Record<string, number> = {};
        for (const u of options) {
          unitsData[u.name] = getForces(u);
        }

        return {
          id: s.i,
          name: s.name,
          fullName: s.fullName,
          color: s.color,
          alert: s.alert || 0,
          population,
          total,
          rate,
          unitsData
        };
      });

    // Calculate totals across all states for percentage mode
    const statesNumber = processedLines.length || 1;
    let sumTotal = 0;
    let sumPopulation = 0;
    let sumRate = 0;
    let sumAlert = 0;
    const sumUnits: Record<string, number> = {};

    for (const u of options) sumUnits[u.name] = 0;

    for (const l of processedLines) {
      sumTotal += l.total;
      sumPopulation += l.population;
      sumRate += l.rate;
      sumAlert += l.alert;
      for (const u of options) {
        sumUnits[u.name] += l.unitsData[u.name];
      }
    }

    // sort
    processedLines = [...processedLines].sort((a, b) => {
      let valA: string | number;
      let valB: string | number;

      if (sortBy === "state") {
        valA = a.name.toLowerCase();
        valB = b.name.toLowerCase();
      } else if (sortBy === "total") {
        valA = a.total;
        valB = b.total;
      } else if (sortBy === "population") {
        valA = a.population;
        valB = b.population;
      } else if (sortBy === "rate") {
        valA = a.rate;
        valB = b.rate;
      } else if (sortBy === "alert") {
        valA = a.alert;
        valB = b.alert;
      } else {
        // unit sorting
        valA = a.unitsData[sortBy] || 0;
        valB = b.unitsData[sortBy] || 0;
      }

      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });

    return {
      militaryOptions: options,
      lines: processedLines,
      totals: {
        statesNumber: processedLines.length,
        total: sumTotal,
        averageForces: sumTotal / statesNumber,
        averageRate: sumRate / statesNumber,
        averageAlert: sumAlert / statesNumber,
        sumUnits,
        sumPopulation
      }
    };
  }, [sortBy, sortOrder, refreshCounter]);

  const handleExport = () => {
    const units = militaryOptions.map(u => u.name);
    let data = `Id,State,${units.map(u => capitalize(u)).join(",")},Total,Population,Rate,War Alert\n`;

    lines.forEach(l => {
      data += `${l.id},`;
      data += `${l.name},`;
      data += `${units.map(u => l.unitsData[u]).join(",")},`;
      data += `${l.total},`;
      data += `${l.population},`;
      data += `${rn(l.rate, 2)}%,`;
      data += `${l.alert}\n`;
    });

    downloadFile(data, `${getFileName("Military")}.csv`);
  };

  const getDisplayValue = (val: number, total: number) => {
    if (percentageMode) {
      if (total === 0) return "0%";
      return `${rn((val / total) * 100)}%`;
    }
    return Math.round(val).toLocaleString();
  };

  const getDisplayValueSi = (val: number, total: number) => {
    if (percentageMode) {
      if (total === 0) return "0%";
      return `${rn((val / total) * 100)}%`;
    }
    return si(val);
  };

  const parentRef = React.useRef<HTMLDivElement>(null);

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.militaryOverview")}
      onClose={() => closeDialog("militaryOverview")}
      className="fmg-dialog--table"
    >
      <div id="militaryOverviewContainer">
        <div ref={parentRef} id="militaryBody" className="table" data-type={percentageMode ? "percentage" : "absolute"}>
          <table className="fmg-table">
            <thead>
              <tr id="militaryHeader">
                <SortableHeader
                  field="state"
                  label={t("dialogs.militaryOverview.state")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  tip={t("dialogs.militaryOverview.stateNameClickSort")}
                />
                {militaryOptions.map(u => (
                  <SortableHeader
                    key={u.name}
                    field={u.name}
                    label={capitalize(u.name.replace(/_/g, " "))}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={toggleSortBy}
                    numeric
                    tip={t("dialogs.militaryOverview.stateUnitsNumberClick", { name: u.name })}
                  />
                ))}
                <SortableHeader
                  field="total"
                  label={t("common.total")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                  tip={t("dialogs.militaryOverview.totalMilitaryPersonnelConsidering")}
                />
                <SortableHeader
                  field="population"
                  label={t("dialogs.militaryOverview.population")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                  tip={t("dialogs.militaryOverview.statePopulationClickSort")}
                />
                <SortableHeader
                  field="rate"
                  label={t("dialogs.militaryOverview.rate")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                  tip={t("dialogs.militaryOverview.militaryPersonnelRateState")}
                />
                <SortableHeader
                  field="alert"
                  label={t("dialogs.militaryOverview.warAlert")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                  tip={t("dialogs.militaryOverview.warAlertModifierMilitary")}
                />
                <th></th>
              </tr>
            </thead>
            <VirtualTableBody
              items={lines}
              scrollElementRef={parentRef}
              estimateSize={24}
              renderRow={l => (
                <tr
                  key={l.id}
                  className="states"
                  data-id={l.id}
                  onMouseEnter={() => militaryStateHighlightOn(l.id)}
                  onMouseLeave={() => militaryStateHighlightOff(l.id)}
                >
                  <td className="d-flex">
                    <FillBox data-tip={l.fullName} fill={l.color} disabled />
                    <input data-tip={l.fullName} value={l.name} readOnly />
                  </td>
                  {militaryOptions.map(u => (
                    <td
                      key={u.name}
                      className="numeric"
                      data-tip={t("dialogs.militaryOverview.stateUnitsNumber", { name: u.name })}
                    >
                      {getDisplayValue(l.unitsData[u.name], totals.sumUnits[u.name])}
                    </td>
                  ))}
                  <td className="numeric" data-tip={t("dialogs.militaryOverview.totalStateMilitaryPersonnel")}>
                    {getDisplayValueSi(l.total, totals.total)}
                  </td>
                  <td className="numeric" data-tip={t("dialogs.militaryOverview.statePopulation")}>
                    {getDisplayValueSi(l.population, totals.sumPopulation)}
                  </td>
                  <td className="numeric" data-tip={t("dialogs.militaryOverview.militaryPersonnelRateState2")}>
                    {rn(l.rate, 2)}%
                  </td>
                  <td className="numeric">
                    <input
                      data-tip={t("dialogs.militaryOverview.warAlertEditableModifier")}
                      type="number"
                      min="0"
                      step=".01"
                      value={l.alert}
                      onChange={e => updateStateWarAlert(l.id, Number(e.target.value))}
                    />
                  </td>
                  <td>
                    <IconButton
                      data-tip={t("dialogs.militaryOverview.showRegimentsList")}
                      className="icon-list-bullet pointer"
                      onClick={() => overviewRegiments(l.id)}
                    />
                  </td>
                </tr>
              )}
            />
          </table>
        </div>
        <div id="militaryTotal" className="totalLine">
          <div data-tip={t("dialogs.militaryOverview.statesNumber")}>
            {t("dialogs.militaryOverview.states")}
            <span>{totals.statesNumber}</span>
          </div>
          <div data-tip={t("dialogs.militaryOverview.totalMilitaryForces")}>
            {t("dialogs.militaryOverview.totalForces")}
            <span>{si(totals.total)}</span>
          </div>
          <div data-tip={t("dialogs.militaryOverview.averageMilitaryForcesPer")}>
            {t("dialogs.militaryOverview.averageForces")}
            <span>{si(totals.averageForces)}</span>
          </div>
          <div data-tip={t("dialogs.militaryOverview.averageForcesRatePer")}>
            {t("dialogs.militaryOverview.averageRate")}
            <span>{rn(totals.averageRate, 2)}%</span>
          </div>
          <div data-tip={t("dialogs.militaryOverview.averageWarAlert")}>
            {t("dialogs.militaryOverview.averageAlert")}
            <span>{rn(totals.averageAlert, 2)}</span>
          </div>
        </div>
        <div id="militaryFooter" className="footer">
          <button
            type="button"
            id="militaryOverviewRefresh"
            data-tip={t("dialogs.militaryOverview.refreshOverviewScreen")}
            className="icon-cw"
            onClick={refresh}
          />
          <button
            type="button"
            id="militaryOptionsButton"
            data-tip={t("dialogs.militaryOverview.editMilitaryUnits")}
            className="icon-cog"
            onClick={() => dialogStore.getState().openDialog("militaryOptions")}
          />
          <button
            type="button"
            id="militaryRegimentsList"
            data-tip={t("dialogs.militaryOverview.showRegimentsList")}
            className="icon-list-bullet"
            onClick={() => overviewRegiments(-1)}
          />
          <button
            type="button"
            id="militaryPercentage"
            data-tip={t("dialogs.militaryOverview.togglePercentageAbsoluteValues")}
            className="icon-percent"
            onClick={togglePercentageMode}
          />
          <button
            type="button"
            id="militaryOverviewRecalculate"
            data-tip={t("dialogs.militaryOverview.recalculateMilitaryForcesBased")}
            className="icon-retweet"
            onClick={militaryRecalculate}
          />
          <button
            type="button"
            id="militaryExport"
            data-tip={t("dialogs.militaryOverview.saveMilitaryRelatedData")}
            className="icon-download"
            onClick={handleExport}
          />
          <button
            type="button"
            id="militaryWiki"
            data-tip={t("dialogs.militaryOverview.openMilitaryForcesTutorial")}
            className="icon-info"
            onClick={() => wiki("Military-Forces")}
          />
        </div>
      </div>
    </Dialog>
  );
};
