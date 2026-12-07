import { mean } from "d3";
import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { getFileName, highlightElement } from "@/controllers/editors";
import { toggleRivers } from "@/controllers/layers";
import { createRiver } from "@/controllers/rivers-creator";
import { editRiver } from "@/controllers/rivers-editor";
import { toggleAddRiver } from "@/controllers/tools";
import i18n from "@/i18n";
import { getRiverTypeLabel } from "@/i18n/generatedNames";
import { removeRivers } from "@/renderers/draw-rivers";
import { clearRivers, removeRiver } from "@/runtime/worldRuntime";
import { viewLayerService as view } from "@/services/viewLayerService";
import { useDialogState } from "@/store/dialogState";
import { layerIsOn } from "@/store/layerUtils";
import { useMapSetting } from "@/store/mapOptionsState";
import { useRiversOverviewState } from "@/store/riversOverviewState";
import { IconButton } from "@/ui/components/IconButton";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { rn } from "@/utils";
import { Dialog } from "./Dialog";
import { closeDialog, openConfirm } from "./dialogService";

function riverHighlightOn(id: number): void {
  if (!layerIsOn("toggleRivers")) toggleRivers();
  view.rivers.select(`#river${id}`).attr("stroke", "red").attr("stroke-width", 1);
}

function riverHighlightOff(id: number): void {
  view.rivers.select(`#river${id}`).attr("stroke", null).attr("stroke-width", null);
}

function zoomToRiver(id: number): void {
  const river = view.rivers.select(`#river${id}`).node() as Element;
  highlightElement(river, 3);
}

function triggerRiverRemove(id: number, refresh: () => void): void {
  openConfirm(i18n.t("messages.riversOverviewDialog.sureWantRemoveRiver"), {
    title: i18n.t("messages.riversOverviewDialog.removeRiver"),
    confirm: i18n.t("common.remove"),
    onConfirm: () => {
      const commit = removeRiver({ riverId: id });
      if (commit) removeRivers(viewContext, [...commit.result.riverIds]);
      refresh();
    }
  });
}

function triggerAllRiversRemove(refresh: () => void): void {
  openConfirm(i18n.t("messages.riversOverviewDialog.sureWantRemoveAll"), {
    title: i18n.t("messages.riversOverviewDialog.removeAllRivers"),
    confirm: i18n.t("common.remove"),
    onConfirm: () => {
      const commit = clearRivers();
      if (commit) removeRivers(viewContext, [...commit.result.riverIds]);
      refresh();
    }
  });
}

function toggleBasinsHightlight(): void {
  if (view.rivers.attr("data-basin") === "hightlighted") {
    view.rivers.selectAll("*").attr("fill", null);
    view.rivers.attr("data-basin", null);
  } else {
    view.rivers.attr("data-basin", "hightlighted");
    const basins = [...new Set(worldContext.pack.rivers.map(r => r.basin))];
    const colors = [
      "#1f77b4",
      "#ff7f0e",
      "#2ca02c",
      "#d62728",
      "#9467bd",
      "#8c564b",
      "#e377c2",
      "#7f7f7f",
      "#bcbd22",
      "#17becf"
    ];

    basins.forEach((b, i) => {
      const color = colors[i % colors.length];
      worldContext.pack.rivers
        .filter(r => r.basin === b)
        .forEach(r => {
          view.rivers.select(`#river${r.i}`).attr("fill", color);
        });
    });
  }
}

export const RiversOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("riversOverview"));
  const { search, sortBy, sortOrder, refreshCounter, setSearch, toggleSortBy, refresh } = useRiversOverviewState();
  const unit = useMapSetting("distanceUnit");

  // biome-ignore lint/correctness/useExhaustiveDependencies: We explicitly depend on refreshCounter to force a re-calculation when data mutates externally
  const { filteredRivers, riversById } = useMemo(() => {
    const rivers = worldContext.pack?.rivers || [];
    const riversById = new Map(rivers.map(river => [river.i, river]));
    let filteredRivers = rivers;
    const text = search.toLowerCase().trim();

    if (text) {
      filteredRivers = filteredRivers.filter(r => {
        const name = (r.name || "").toLowerCase();
        const type = getRiverTypeLabel(r.type).toLowerCase();
        const basin = riversById.get(r.basin);
        const basinName = basin ? (basin.name || "").toLowerCase() : "";
        return name.includes(text) || type.includes(text) || basinName.includes(text);
      });
    }

    filteredRivers = [...filteredRivers].sort((a, b) => {
      let valA: string | number = "";
      let valB: string | number = "";
      if (sortBy === "name") {
        valA = a.name || "";
        valB = b.name || "";
      } else if (sortBy === "type") {
        valA = getRiverTypeLabel(a.type);
        valB = getRiverTypeLabel(b.type);
      } else if (sortBy === "discharge") {
        valA = a.discharge || 0;
        valB = b.discharge || 0;
      } else if (sortBy === "length") {
        valA = a.length || 0;
        valB = b.length || 0;
      } else if (sortBy === "elevation") {
        valA = a.sourceElevation ?? 0;
        valB = b.sourceElevation ?? 0;
      } else if (sortBy === "width") {
        valA = a.width || 0;
        valB = b.width || 0;
      } else if (sortBy === "basin") {
        valA = riversById.get(a.basin)?.name || "";
        valB = riversById.get(b.basin)?.name || "";
      }

      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });

    return { filteredRivers, riversById };
  }, [search, sortBy, sortOrder, refreshCounter]);

  const averageDischarge = rn(mean(filteredRivers.map(r => r.discharge)) ?? 0) || 0;
  const averageLength = rn(mean(filteredRivers.map(r => r.length)) ?? 0) || 0;
  const averageElevation = rn(mean(filteredRivers.map(r => r.sourceElevation ?? 0)) ?? 0) || 0;
  const averageWidth = rn(mean(filteredRivers.map(r => r.width)) ?? 0, 3) || 0;

  function downloadRiversData(): void {
    let data = "Id,River,Type,Discharge,Length,Elevation,Width,Basin\n";
    filteredRivers.forEach(d => {
      const discharge = `${d.discharge} m³/s`;
      const length = `${rn((d.length || 0) * worldContext.distanceScale)} ${unit}`;
      const elevation = `${rn(d.sourceElevation ?? 0)} m`;
      const width = `${rn((d.width || 0) * worldContext.distanceScale, 3)} ${unit}`;
      const basin = riversById.get(d.basin)?.name || "";
      data += `${[d.i, d.name, d.type, discharge, length, elevation, width, basin].join(",")}\n`;
    });

    // Create link directly as downloadFile is in editors.ts and expects DOM
    const link = document.createElement("a");
    link.download = `${getFileName("Rivers")}.csv`;
    link.href = URL.createObjectURL(new Blob([data], { type: "text/plain" }));
    link.click();
  }

  const parentRef = React.useRef<HTMLDivElement>(null);

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.riversOverview")}
      onClose={() => closeDialog("riversOverview")}
      className="fmg-dialog--table"
    >
      <div id="riversOverviewContainer">
        <div ref={parentRef} id="riversBody" className="table">
          <table className="fmg-table">
            <thead>
              <tr id="riversHeader">
                <th
                  data-tip={t("dialogs.riversOverview.clickSortRiverName")}
                  className={`sortable alphabetically ${sortBy === "name" ? (sortOrder === "asc" ? "icon-sort-name-up" : "icon-sort-name-down") : ""}`}
                  onClick={() => toggleSortBy("name")}
                >
                  {t("dialogs.riversOverview.river")}
                </th>
                <th
                  data-tip={t("dialogs.riversOverview.clickSortRiverType")}
                  className={`sortable alphabetically ${sortBy === "type" ? (sortOrder === "asc" ? "icon-sort-name-up" : "icon-sort-name-down") : ""}`}
                  onClick={() => toggleSortBy("type")}
                >
                  {t("dialogs.riversOverview.type")}
                </th>
                <th
                  data-tip={t("dialogs.riversOverview.clickSortDischargeFlux")}
                  className={`sortable ${sortBy === "discharge" ? (sortOrder === "asc" ? "icon-sort-number-up" : "icon-sort-number-down") : ""}`}
                  onClick={() => toggleSortBy("discharge")}
                >
                  {t("dialogs.riversOverview.discharge")}
                </th>
                <th
                  data-tip={t("dialogs.riversOverview.clickSortRiverLength")}
                  className={`sortable ${sortBy === "length" ? (sortOrder === "asc" ? "icon-sort-number-up" : "icon-sort-number-down") : ""}`}
                  onClick={() => toggleSortBy("length")}
                >
                  {t("dialogs.riversOverview.length")}
                </th>
                <th
                  data-tip={t("dialogs.riversOverview.clickSortRiverSource")}
                  className={`sortable ${sortBy === "elevation" ? (sortOrder === "asc" ? "icon-sort-number-up" : "icon-sort-number-down") : ""}`}
                  onClick={() => toggleSortBy("elevation")}
                >
                  {t("dialogs.riversOverview.elevation")}
                </th>
                <th
                  data-tip={t("dialogs.riversOverview.clickSortRiverMouth")}
                  className={`sortable ${sortBy === "width" ? (sortOrder === "asc" ? "icon-sort-number-up" : "icon-sort-number-down") : ""}`}
                  onClick={() => toggleSortBy("width")}
                >
                  {t("dialogs.riversOverview.width")}
                </th>
                <th
                  data-tip={t("dialogs.riversOverview.clickSortRiverBasin")}
                  className={`sortable alphabetically ${sortBy === "basin" ? (sortOrder === "asc" ? "icon-sort-name-up" : "icon-sort-name-down") : ""}`}
                  onClick={() => toggleSortBy("basin")}
                >
                  {t("dialogs.riversOverview.basin")}
                </th>
                <th></th>
              </tr>
            </thead>
            <VirtualTableBody
              items={filteredRivers}
              scrollElementRef={parentRef}
              renderRow={r => {
                const basin = riversById.get(r.basin)?.name || "";
                return (
                  <tr
                    key={r.i}
                    className="states"
                    onMouseEnter={() => riverHighlightOn(r.i)}
                    onMouseLeave={() => riverHighlightOff(r.i)}
                  >
                    <td>
                      <div className="d-flex">
                        <IconButton
                          data-tip={t("dialogs.riversOverview.locateRiver")}
                          className="icon-target pointer"
                          onClick={() => zoomToRiver(r.i)}
                        />
                        <div data-tip={t("dialogs.riversOverview.riverName")} className="riverName">
                          {r.name}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div data-tip={t("dialogs.riversOverview.riverTypeName")} className="riverType">
                        {getRiverTypeLabel(r.type)}
                      </div>
                    </td>
                    <td className="numeric">
                      <div data-tip={t("dialogs.riversOverview.riverDischargeFluxPower")} className="biomeArea">
                        {`${r.discharge} m³/s`}
                      </div>
                    </td>
                    <td className="numeric">
                      <div data-tip={t("dialogs.riversOverview.riverLengthSourceMouth")} className="biomeArea">
                        {`${rn(r.length * worldContext.distanceScale)} ${unit}`}
                      </div>
                    </td>
                    <td className="numeric">
                      <div data-tip={t("dialogs.riversOverview.riverSourceElevationAbove")} className="biomeArea">
                        {`${rn(r.sourceElevation ?? 0)} m`}
                      </div>
                    </td>
                    <td className="numeric">
                      <div data-tip={t("dialogs.riversOverview.riverMouthWidth")} className="biomeArea">
                        {`${rn(r.width * worldContext.distanceScale, 3)} ${unit}`}
                      </div>
                    </td>
                    <td>
                      <input
                        data-tip={t("dialogs.riversOverview.riverBasinNameMain")}
                        className="stateName"
                        value={basin}
                        disabled
                      />
                    </td>
                    <td>
                      <div className="d-flex">
                        <IconButton
                          data-tip={t("dialogs.riversOverview.editRiver")}
                          className="icon-pencil pointer"
                          onClick={() => editRiver(`river${r.i}`)}
                        />
                        <IconButton
                          data-tip={t("dialogs.riversOverview.removeRiver")}
                          className="icon-trash-empty pointer"
                          onClick={() => triggerRiverRemove(r.i, refresh)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              }}
            />
          </table>
        </div>
        <div id="riversTotal" className="totalLine">
          <div data-tip={t("dialogs.riversOverview.riversNumber")}>
            {t("dialogs.riversOverview.rivers")}
            <span id="riversFooterNumber">{`${filteredRivers.length} of ${worldContext.pack?.rivers?.length || 0}`}</span>
          </div>
          <div data-tip={t("dialogs.riversOverview.averageDischarge")}>
            {t("dialogs.riversOverview.averageDischarge2")}
            <span id="riversFooterDischarge">{`${averageDischarge} m³/s`}</span>
          </div>
          <div data-tip={t("dialogs.riversOverview.averageLength")}>
            {t("dialogs.riversOverview.length2")}
            <span id="riversFooterLength">{`${averageLength * worldContext.distanceScale} ${unit}`}</span>
          </div>
          <div data-tip={t("dialogs.riversOverview.averageSourceElevation")}>
            {t("dialogs.riversOverview.elevation2")}
            <span id="riversFooterElevation">{`${averageElevation} m`}</span>
          </div>
          <div data-tip={t("dialogs.riversOverview.averageMouthWidth")}>
            {t("dialogs.riversOverview.width2")}
            <span id="riversFooterWidth">{`${rn(averageWidth * worldContext.distanceScale, 3)} ${unit}`}</span>
          </div>
        </div>
        <div id="riversFooter" className="footer">
          <button
            type="button"
            data-tip={t("dialogs.riversOverview.refreshEditor")}
            className="icon-cw"
            onClick={refresh}
          />
          <button
            type="button"
            data-tip={t("dialogs.riversOverview.automaticallyAddRiverStarting")}
            className="icon-plus"
            onClick={toggleAddRiver}
          />
          <button
            type="button"
            data-tip={t("dialogs.riversOverview.createNewRiverSelecting")}
            className="icon-map-pin"
            onClick={createRiver}
          />
          <button
            type="button"
            data-tip={t("dialogs.riversOverview.toggleBasinHighlightMode")}
            className="icon-sitemap"
            onClick={toggleBasinsHightlight}
          />
          <button
            type="button"
            data-tip={t("dialogs.riversOverview.saveRiversRelatedData")}
            className="icon-download"
            onClick={downloadRiversData}
          />
          <button
            type="button"
            data-tip={t("dialogs.riversOverview.removeAllRivers")}
            className="icon-trash"
            onClick={() => triggerAllRiversRemove(refresh)}
          />
          <label htmlFor="riversSearch" data-tip={t("dialogs.riversOverview.filterNameTypeBasin")}>
            {t("dialogs.riversOverview.search")}{" "}
            <input id="riversSearch" type="search" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
        </div>
      </div>
    </Dialog>
  );
};
