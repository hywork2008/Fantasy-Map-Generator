import type React from "react";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { culturesEditorActions } from "@/controllers/cultures-editor";
import { COA } from "@/generators/emblem/generator";
import { getCultureTypeLabel } from "@/i18n/generatedNames";
import { useCulturesEditorState } from "@/store/culturesEditorState";
import { CULTURE_TYPES, FUNERAL_RITES } from "@/types/models";
import { FillBox } from "@/ui/components/FillBox";
import { IconButton } from "@/ui/components/IconButton";
import { SortableHeader } from "@/ui/components/tables/SortableHeader";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { getAreaUnit } from "@/ui/helpers/domUtils";
import { capitalize, rn, si } from "@/utils";
import { DEFAULT_LOT_OCCUPANCY } from "@/utils/cultureLotOccupancy";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

function SortHeader({
  label,
  col,
  tip,
  hide = false,
  hidden = false,
  numeric = false,
  width,
  sortBy,
  sortOrder
}: {
  label: string;
  col: string;
  tip: string;
  hide?: boolean;
  hidden?: boolean;
  numeric?: boolean;
  width?: string;
  sortBy: string;
  sortOrder: "asc" | "desc";
}) {
  return (
    <SortableHeader
      field={col}
      label={label}
      sortBy={sortBy}
      sortOrder={sortOrder}
      onSort={culturesEditorActions.changeSort}
      numeric={numeric}
      tip={tip}
      className={`${hide ? "hide" : ""} ${hidden ? "hidden" : ""}`}
      style={{ width }}
    />
  );
}

const cultureTypes: readonly string[] = CULTURE_TYPES;

const shapeOptions: string[] = Object.keys(COA.shields.types).flatMap(type =>
  Object.keys((COA.shields as Record<string, Record<string, number>>)[type])
);

export const CulturesEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const {
    isOpen,
    sortBy,
    sortDirection,
    isPercentageMode,
    customization,
    brushSize,
    autoChange,
    selectShape,
    selectedCultureId,
    cultures,
    nameBases,
    races,
    totalCells,
    totalArea,
    totalPopulation
  } = useCulturesEditorState();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);

  const raceNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const r of races) map.set(r.i, r.name);
    return map;
  }, [races]);

  const sortedCultures = useMemo(() => {
    return [...cultures].sort((a, b) => {
      let valA: string | number = a.name;
      let valB: string | number = b.name;

      if (sortBy === "type") {
        valA = a.type;
        valB = b.type;
      } else if (sortBy === "funeralRite") {
        valA = a.funeralRite;
        valB = b.funeralRite;
      } else if (sortBy === "race") {
        valA = raceNameById.get(a.race) ?? a.race;
        valB = raceNameById.get(b.race) ?? b.race;
      } else if (sortBy === "base") {
        valA = a.base;
        valB = b.base;
      } else if (sortBy === "cells") {
        valA = a.cells;
        valB = b.cells;
      } else if (sortBy === "expansionism") {
        valA = a.expansionism;
        valB = b.expansionism;
      } else if (sortBy === "lotOccupancy") {
        valA = a.lotOccupancy ?? DEFAULT_LOT_OCCUPANCY;
        valB = b.lotOccupancy ?? DEFAULT_LOT_OCCUPANCY;
      } else if (sortBy === "area") {
        valA = a.area;
        valB = b.area;
      } else if (sortBy === "population") {
        valA = a.population;
        valB = b.population;
      } else if (sortBy === "emblems") {
        valA = a.shield;
        valB = b.shield;
      }

      if (valA < valB) return -1 * sortDirection;
      if (valA > valB) return 1 * sortDirection;
      return 0;
    });
  }, [cultures, sortBy, sortDirection, raceNameById]);

  if (!isOpen) return null;

  const unit = getAreaUnit();
  const isBrushMode = customization === 4;
  const isAddMode = customization === 9;

  const sortOrder = sortDirection === 1 ? "asc" : "desc";

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.culturesEditor")}
      onClose={() => closeDialog("culturesEditor")}
      className="fmg-dialog--table"
    >
      <div id="culturesEditor">
        <div
          ref={parentRef}
          id="culturesBody"
          className="table"
          data-type={isPercentageMode ? "percentage" : "absolute"}
        >
          <table className="fmg-table">
            <thead>
              <tr id="culturesHeader">
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.culture")}
                  col="name"
                  tip={t("dialogs.culturesEditor.clickSortCultureName")}
                  width="10em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.type")}
                  col="type"
                  tip={t("dialogs.culturesEditor.clickSortType")}
                  width="7em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.funeral")}
                  col="funeralRite"
                  tip={t("dialogs.culturesEditor.funeralTip")}
                  width="8em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.race")}
                  col="race"
                  tip={t("dialogs.culturesEditor.speciesFolkCultureIndependent")}
                  width="8em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.namesbase")}
                  col="base"
                  tip={t("dialogs.culturesEditor.clickSortCultureNamesbase")}
                  width="9em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.cells")}
                  col="cells"
                  tip={t("dialogs.culturesEditor.clickSortCultureCells")}
                  hide
                  numeric
                  width="4em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.expansion")}
                  col="expansionism"
                  tip={t("dialogs.culturesEditor.clickSortExpansionism")}
                  hide
                  numeric
                  width="8em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.lotOcc")}
                  col="lotOccupancy"
                  tip={t("dialogs.culturesEditor.cityEditorLotOccupancy")}
                  hide
                  numeric
                  width="5em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.area")}
                  col="area"
                  tip={t("dialogs.culturesEditor.clickSortCultureArea")}
                  hide
                  numeric
                  width="6em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.population")}
                  col="population"
                  tip={t("dialogs.culturesEditor.clickSortCulturePopulation")}
                  hide
                  numeric
                  width="4em"
                />
                <SortHeader
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  label={t("dialogs.culturesEditor.emblems")}
                  col="emblems"
                  tip={t("dialogs.culturesEditor.clickSortCultureEmblems")}
                  hide
                  hidden={!selectShape}
                />
                <th></th>
              </tr>
            </thead>
            <VirtualTableBody
              items={sortedCultures}
              scrollElementRef={parentRef}
              renderRow={c => {
                const isNeutral = c.i === 0;
                const areaText = isPercentageMode
                  ? `${totalArea > 0 ? rn((c.area / totalArea) * 100) : 0}%`
                  : `${si(c.area)} ${unit}`;
                const cellsText = isPercentageMode
                  ? `${totalCells > 0 ? rn((c.cells / totalCells) * 100) : 0}%`
                  : String(c.cells);
                const popText = isPercentageMode
                  ? `${totalPopulation > 0 ? rn((c.population / totalPopulation) * 100) : 0}%`
                  : si(c.population);
                const populationTip = `Total population: ${si(c.population)}. Rural: ${si(c.rural)}. Urban: ${si(c.urban)}. Click to edit`;
                const isSelected = isBrushMode && selectedCultureId === c.i;

                return (
                  <tr
                    key={c.i}
                    className={`states${isSelected ? " selected" : ""}`}
                    data-id={c.i}
                    onClick={() => culturesEditorActions.selectCultureOnLineClick(c.i)}
                    onMouseEnter={() => culturesEditorActions.cultureHighlightOn(c.i)}
                    onMouseLeave={() => culturesEditorActions.cultureHighlightOff(c.i)}
                    style={{ pointerEvents: isBrushMode ? "none" : "all" }}
                  >
                    <td className="d-flex">
                      {isNeutral ? (
                        <svg width="11" height="11" className="placeholder" aria-hidden="true" />
                      ) : (
                        <FillBox fill={c.color} onClick={() => culturesEditorActions.changeFill(c.i)} />
                      )}

                      <input
                        data-tip={
                          isNeutral
                            ? t("dialogs.culturesEditor.neutralCultureNameClick")
                            : t("dialogs.culturesEditor.cultureNameClickType")
                        }
                        className={`cultureName${isNeutral ? " italic" : ""}`}
                        value={c.name}
                        autoCorrect="off"
                        spellCheck={false}
                        onChange={e => culturesEditorActions.changeName(c.i, e.target.value)}
                      />

                      {isNeutral ? (
                        <span className="icon-cw placeholder" />
                      ) : (
                        <IconButton
                          data-tip={t("dialogs.culturesEditor.regenerateCultureName")}
                          className="icon-cw hiddenIcon"
                          onClick={() => culturesEditorActions.regenerateName(c.i)}
                        />
                      )}
                    </td>
                    <td>
                      <select
                        data-tip={isNeutral ? undefined : t("dialogs.culturesEditor.cultureTypeDefinesGrowth")}
                        className={`cultureType${isNeutral ? " placeholder" : ""}`}
                        value={c.type}
                        disabled={isNeutral}
                        onChange={e => culturesEditorActions.changeType(c.i, e.target.value)}
                      >
                        {cultureTypes.map(type => (
                          <option key={type} value={type}>
                            {getCultureTypeLabel(type)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        data-tip={isNeutral ? undefined : t("dialogs.culturesEditor.funeralTip")}
                        className={`cultureFuneral${isNeutral ? " placeholder" : ""}`}
                        value={c.funeralRite}
                        disabled={isNeutral}
                        onChange={e => culturesEditorActions.changeFuneralRite(c.i, e.target.value)}
                      >
                        {isNeutral && <option value="">—</option>}
                        {FUNERAL_RITES.map(rite => (
                          <option key={rite} value={rite}>
                            {t(`funeralRites.${rite}`)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        data-tip={isNeutral ? undefined : t("dialogs.culturesEditor.raceSpeciesSeparateCulture")}
                        className={`cultureRace${isNeutral ? " placeholder" : ""}`}
                        value={c.race}
                        disabled={isNeutral}
                        onChange={e => culturesEditorActions.changeRace(c.i, +e.target.value)}
                      >
                        {races.map(r => (
                          <option key={r.i} value={r.i}>
                            {r.name}
                          </option>
                        ))}
                        {!raceNameById.has(c.race) && (
                          <option value={c.race}>{t("dialogs.culturesEditor.removed")}</option>
                        )}
                      </select>
                    </td>
                    <td>
                      <div className="d-flex">
                        <IconButton
                          data-tip={t("dialogs.culturesEditor.clickReGenerateNames")}
                          className={`icon-arrows-cw hide${isNeutral ? "" : ""}`}
                          onClick={() => !isNeutral && culturesEditorActions.regenerateBurgs(c.i)}
                        />

                        <select
                          data-tip={t("dialogs.culturesEditor.cultureNamesbaseClickChange")}
                          className="cultureBase"
                          value={c.base}
                          onChange={e => culturesEditorActions.changeBase(c.i, +e.target.value)}
                        >
                          {nameBases.map(n => (
                            <option key={n.i} value={n.i}>
                              {n.name}
                            </option>
                          ))}
                          {!nameBases[c.base] && <option value={c.base}>{t("dialogs.culturesEditor.removed")}</option>}
                        </select>
                      </div>
                    </td>
                    <td className="hide numeric">
                      <span data-tip={t("dialogs.culturesEditor.cellsCount")} className="icon-check-empty" />
                      <div
                        data-tip={t("dialogs.culturesEditor.cellsCount")}
                        className="cultureCells"
                        style={{ display: "inline-block" }}
                      >
                        {cellsText}
                      </div>
                    </td>
                    <td className="hide numeric">
                      <div className="d-flex">
                        <span
                          data-tip={t("dialogs.culturesEditor.cultureExpansionismDefinesCompetitive")}
                          className={`icon-resize-full${isNeutral ? " placeholder" : ""}`}
                        />
                        <input
                          data-tip={t("dialogs.culturesEditor.cultureExpansionismDefinesCompetitive2")}
                          className={`cultureExpan${isNeutral ? " placeholder" : ""}`}
                          type="number"
                          min="0"
                          max="99"
                          step=".1"
                          value={isNeutral ? "" : c.expansionism}
                          disabled={isNeutral}
                          onChange={e => culturesEditorActions.changeExpansionism(c.i, e.target.valueAsNumber)}
                        />
                      </div>
                    </td>
                    <td className="hide numeric">
                      <input
                        data-tip={t("dialogs.culturesEditor.lotOccupancyGuideCulture")}
                        className="cultureLotOccupancy"
                        type="number"
                        min="1"
                        max="100"
                        step="1"
                        placeholder={String(DEFAULT_LOT_OCCUPANCY * 100)}
                        value={c.lotOccupancy === null ? "" : Math.round(c.lotOccupancy * 100)}
                        onChange={e => culturesEditorActions.changeLotOccupancy(c.i, e.target.valueAsNumber / 100)}
                      />
                    </td>
                    <td className="hide numeric">
                      <span data-tip={t("dialogs.culturesEditor.cultureArea")} />
                      <div
                        data-tip={t("dialogs.culturesEditor.cultureArea")}
                        className="cultureArea"
                        style={{ display: "inline-block" }}
                      >
                        {areaText}
                      </div>
                    </td>
                    <td className="hide numeric pointer" onClick={() => culturesEditorActions.changePopulation(c.i)}>
                      <span data-tip={populationTip} className="icon-male" />
                      <div data-tip={populationTip} className="culturePopulation" style={{ display: "inline-block" }}>
                        {popText}
                      </div>
                    </td>
                    {selectShape ? (
                      <td className="hide">
                        <select
                          data-tip={t("dialogs.culturesEditor.emblemShapeAssociatedCulture")}
                          className="cultureEmblems"
                          value={c.shield}
                          onChange={e => culturesEditorActions.changeEmblemsShape(c.i, e.target.value)}
                        >
                          {shapeOptions.map(shape => (
                            <option key={shape} value={shape}>
                              {capitalize(shape)}
                            </option>
                          ))}
                        </select>
                      </td>
                    ) : null}
                    <td className="hide">
                      {!isNeutral && (
                        <>
                          <IconButton
                            data-tip={t("dialogs.culturesEditor.locateCulture")}
                            className="icon-target"
                            onClick={() => culturesEditorActions.highlightCulture(c.i)}
                          />
                          <IconButton
                            data-tip={t("dialogs.culturesEditor.lockCulture")}
                            className={`icon-lock${c.lock ? "" : "-open"}`}
                            onClick={() => culturesEditorActions.updateLockStatus(c.i)}
                          />
                          <IconButton
                            data-tip={t("dialogs.culturesEditor.removeCulture")}
                            className="icon-trash-empty"
                            onClick={() => culturesEditorActions.triggerRemove(c.i)}
                          />
                        </>
                      )}
                    </td>
                  </tr>
                );
              }}
            />
          </table>
        </div>

        <div id="culturesTotal" className="totalLine" style={{ display: isBrushMode ? "none" : undefined }}>
          <div data-tip={t("dialogs.culturesEditor.culturesNumber")}>
            {t("dialogs.culturesEditor.cultures")}
            <span>{cultures.filter(c => c.i).length}</span>
          </div>
          <div data-tip={t("dialogs.culturesEditor.totalLandCellsNumber")}>
            {t("dialogs.culturesEditor.cells2")}
            <span>{totalCells}</span>
          </div>
          <div data-tip={t("dialogs.culturesEditor.totalLandArea")}>
            {t("dialogs.culturesEditor.landArea")}
            <span>
              {si(totalArea)} {unit}
            </span>
          </div>
          <div data-tip={t("dialogs.culturesEditor.totalPopulation")}>
            {t("dialogs.culturesEditor.population2")}
            <span>{si(totalPopulation)}</span>
          </div>
        </div>

        <div id="culturesFooter" className="footer">
          {isBrushMode ? null : (
            <>
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.refreshEditor")}
                className="icon-cw"
                onClick={culturesEditorActions.refresh}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.editCulturesStyleStyle")}
                className="icon-adjust"
                onClick={culturesEditorActions.editStyle}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.toggleLegendBox")}
                className="icon-list-bullet"
                onClick={culturesEditorActions.toggleLegend}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.togglePercentageAbsoluteValues")}
                className={`icon-percent${isPercentageMode ? " pressed" : ""}`}
                onClick={culturesEditorActions.togglePercentageMode}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.showCulturesHierarchyTree")}
                className="icon-sitemap"
                onClick={culturesEditorActions.showHierarchy}
              />
            </>
          )}

          <button
            type="button"
            data-tip={t("dialogs.culturesEditor.manuallyReAssignCultures")}
            className={`icon-brush${isBrushMode ? " pressed" : ""}`}
            style={{ display: isBrushMode ? "none" : "inline-block" }}
            onClick={culturesEditorActions.enterCultureManualAssignment}
          />

          <div id="culturesManuallyButtons" style={{ display: isBrushMode ? "inline-block" : "none" }}>
            <div data-tip={t("dialogs.culturesEditor.changeBrushSizeShortcuts")} className="d-inline-block">
              {t("dialogs.culturesEditor.brushSize")}
              <input
                type="range"
                id="culturesBrush"
                min="1"
                max="100"
                value={brushSize}
                onChange={e => culturesEditorActions.changeBrushSize(e.target.valueAsNumber)}
              />
            </div>
            <button
              type="button"
              data-tip={t("dialogs.culturesEditor.undoLastBrushStroke")}
              className="icon-ccw"
              onClick={culturesEditorActions.undoCultureManualAssignment}
            />
            <button
              type="button"
              data-tip={t("dialogs.culturesEditor.applyAssignment")}
              className="icon-check"
              onClick={culturesEditorActions.applyCultureManualAssignment}
            />
            <button
              type="button"
              data-tip={t("dialogs.culturesEditor.cancelAssignment")}
              className="icon-cancel"
              onClick={culturesEditorActions.exitCultureManualAssignment}
            />
          </div>

          {isBrushMode ? null : (
            <>
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.editDatabaseUsedNames")}
                className="icon-font"
                onClick={culturesEditorActions.openNamesbaseEditor}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.addNewCultureHold")}
                className={`icon-plus${isAddMode ? " pressed" : ""}`}
                onClick={culturesEditorActions.enterAddCulturesMode}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.downloadCulturesRelatedData")}
                className="icon-download"
                onClick={culturesEditorActions.downloadCulturesCsv}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.uploadCulturesRelatedData")}
                className="icon-upload"
                onClick={() => fileInputRef.current?.click()}
              />
              <input
                ref={fileInputRef}
                id="culturesCSVToLoad"
                type="file"
                className="d-none"
                accept=".csv"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) {
                    culturesEditorActions.uploadCulturesData(file);
                    e.target.value = "";
                  }
                }}
              />
              <button
                type="button"
                data-tip={t("dialogs.culturesEditor.recalculateCulturesBasedCurrent")}
                className="icon-retweet"
                onClick={culturesEditorActions.recalculateCultures}
              />
              <span data-tip={t("dialogs.culturesEditor.allowCultureCentersExpansion")} className="d-inline-flex">
                <input
                  id="culturesAutoChange"
                  className="checkbox"
                  type="checkbox"
                  checked={autoChange}
                  onChange={e => culturesEditorActions.setAutoChange(e.target.checked)}
                />
                <label htmlFor="culturesAutoChange" className="checkbox-label">
                  <i>{t("dialogs.culturesEditor.autoApplyChanges")}</i>
                </label>
              </span>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
};
