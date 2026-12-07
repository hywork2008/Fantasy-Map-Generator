import type React from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  biomesAddCustomBiome,
  biomesApplyChange,
  biomesChangeColor,
  biomesChangeHabitability,
  biomesChangeName,
  biomesDownloadData,
  biomesEditStyle,
  biomesEnterCustomization,
  biomesExitCustomization,
  biomesHighlightOff,
  biomesHighlightOn,
  biomesOpenWiki,
  biomesRefresh,
  biomesRegenerateIcons,
  biomesRemoveCustomBiome,
  biomesRestoreDefaults,
  biomesSelectOnLine,
  biomesSetPaintTarget,
  biomesToggleDisplayMode,
  biomesToggleLegend
} from "@/controllers/biomes-editor";
import { COASTAL_HABITAT_DEFINITIONS, NEARSHORE_HABITAT_DEFINITIONS } from "@/data/coastalHabitatCatalog";
import { getBiomeNameLabel } from "@/i18n/generatedNames";
import { useBiomesEditorStore } from "@/store/biomesEditorStore";
import { FillBox } from "@/ui/components/FillBox";
import { IconButton } from "@/ui/components/IconButton";
import { SliderInput } from "@/ui/components/SliderInput";
import { SortableHeader } from "@/ui/components/tables/SortableHeader";
import { rn, si } from "@/utils";

type SortKey = "name" | "habitability" | "cells" | "area" | "population";

export const BiomesEditorContent: React.FC = () => {
  const {
    rows,
    footer,
    displayMode,
    selectedBiomeId,
    selectedCoastalCode,
    selectedNearshoreCode,
    paintTarget,
    isCustomizationMode,
    refreshCount,
    brushSize,
    setBrushSize,
    setSelectedCoastalCode,
    setSelectedNearshoreCode
  } = useBiomesEditorStore();
  const { t } = useTranslation();

  const [sortBy, setSortBy] = useState<SortKey>("cells");
  const [sortDesc, setSortDesc] = useState(true);

  const sortedRows = useMemo(() => {
    const isAlpha = sortBy === "name";
    return [...rows].sort((a, b) => {
      const av = a[sortBy] as string | number;
      const bv = b[sortBy] as string | number;
      const cmp = isAlpha ? String(av).localeCompare(String(bv)) : (av as number) - (bv as number);
      return sortDesc ? -cmp : cmp;
    });
  }, [rows, sortBy, sortDesc]);

  const handleSort = (col: SortKey, isAlpha: boolean) => {
    if (sortBy === col) {
      setSortDesc(d => !d);
    } else {
      setSortBy(col);
      setSortDesc(!isAlpha);
    }
  };

  const displayCells = (n: number) =>
    displayMode === "percentage" && footer.cells > 0 ? `${rn((n / footer.cells) * 100)}%` : String(n);

  const displayArea = (n: number) =>
    displayMode === "percentage" && footer.totalArea > 0 ? `${rn((n / footer.totalArea) * 100)}%` : si(n) + footer.unit;

  const displayPop = (n: number) =>
    displayMode === "percentage" && footer.totalPopulation > 0 ? `${rn((n / footer.totalPopulation) * 100)}%` : si(n);

  const footerArea =
    displayMode === "percentage" && footer.mapArea > 0
      ? `${rn((footer.totalArea / footer.mapArea) * 100)}%`
      : si(footer.totalArea) + footer.unit;

  const innerPtr = isCustomizationMode ? ({ pointerEvents: "none" } as const) : undefined;
  const hc = (extra?: string) => ["hide", isCustomizationMode ? "hidden" : "", extra].filter(Boolean).join(" ");

  return (
    <div id="biomesEditor">
      <div id="biomesBody" className="table" data-type={displayMode}>
        <table className="fmg-table">
          <thead>
            <tr>
              <SortableHeader
                field="name"
                label={t("dialogs.biomesEditor.biome")}
                sortBy={sortBy}
                sortOrder={sortDesc ? "desc" : "asc"}
                onSort={col => handleSort(col as SortKey, true)}
                tip={t("dialogs.biomesEditor.sortName")}
              />
              <SortableHeader
                field="habitability"
                label={t("dialogs.biomesEditor.habitability")}
                sortBy={sortBy}
                sortOrder={sortDesc ? "desc" : "asc"}
                onSort={col => handleSort(col as SortKey, false)}
                numeric
                tip={t("dialogs.biomesEditor.sortHabitability")}
                className={hc()}
              />
              <SortableHeader
                field="cells"
                label={t("dialogs.biomesEditor.cells")}
                sortBy={sortBy}
                sortOrder={sortDesc ? "desc" : "asc"}
                onSort={col => handleSort(col as SortKey, false)}
                numeric
                tip={t("dialogs.biomesEditor.sortCells")}
                className={hc()}
              />
              <SortableHeader
                field="area"
                label={t("dialogs.biomesEditor.area")}
                sortBy={sortBy}
                sortOrder={sortDesc ? "desc" : "asc"}
                onSort={col => handleSort(col as SortKey, false)}
                numeric
                tip={t("dialogs.biomesEditor.sortArea")}
                className={hc()}
              />
              <SortableHeader
                field="population"
                label={t("dialogs.biomesEditor.population")}
                sortBy={sortBy}
                sortOrder={sortDesc ? "desc" : "asc"}
                onSort={col => handleSort(col as SortKey, false)}
                numeric
                tip={t("dialogs.biomesEditor.sortPopulation")}
                className={hc()}
              />
              <th></th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.map(row => (
              <tr
                key={`${row.i}-${refreshCount}`}
                className={`states biomes${selectedBiomeId === row.i ? " selected" : ""}`}
                data-id={row.i}
                data-name={row.name}
                data-habitability={row.habitability}
                data-cells={row.cells}
                data-area={row.area}
                data-population={row.population}
                data-color={row.color}
                onMouseEnter={() => biomesHighlightOn(row.i)}
                onMouseLeave={() => biomesHighlightOff(row.i)}
                onClick={isCustomizationMode ? () => biomesSelectOnLine(row.i) : undefined}
              >
                <td className="d-flex">
                  <FillBox
                    fill={row.color}
                    onClick={() => biomesChangeColor(row.i, row.color)}
                    disabled={isCustomizationMode}
                  />
                  {/* The generator's English name is shown translated and saved only when the user changes it. */}
                  <input
                    key={getBiomeNameLabel(row.name)}
                    data-tip={t("dialogs.biomesEditor.nameTip")}
                    className="biomeName"
                    defaultValue={getBiomeNameLabel(row.name)}
                    autoCorrect="off"
                    spellCheck={false}
                    style={{ ...(innerPtr || {}) }}
                    onBlur={e => {
                      if (e.target.value !== getBiomeNameLabel(row.name)) biomesChangeName(row.i, e.target.value);
                    }}
                  />
                </td>
                <td className="numeric">
                  <span data-tip={t("dialogs.biomesEditor.habitabilityTip")} className={hc()} style={innerPtr}>
                    %
                  </span>
                  <input
                    data-tip={t("dialogs.biomesEditor.habitabilityEditTip")}
                    type="number"
                    min={0}
                    max={9999}
                    className={hc("biomeHabitability")}
                    defaultValue={row.habitability}
                    style={{ ...(innerPtr || {}) }}
                    onBlur={e => biomesChangeHabitability(row.i, e.target.value)}
                  />
                </td>
                <td className="numeric">
                  <span
                    data-tip={t("dialogs.biomesEditor.cellsTip")}
                    className={hc("icon-check-empty")}
                    style={{ ...(innerPtr || {}) }}
                  />
                  <div
                    data-tip={t("dialogs.biomesEditor.cellsTip")}
                    className={hc("biomeCells")}
                    style={{ display: "inline-block", ...(innerPtr || {}) }}
                  >
                    {displayCells(row.cells)}
                  </div>
                </td>
                <td className="numeric">
                  <span
                    data-tip={t("dialogs.biomesEditor.areaTip")}
                    className={hc("icon-map-o")}
                    style={{ ...(innerPtr ?? {}) }}
                  />
                  <div
                    data-tip={t("dialogs.biomesEditor.areaTip")}
                    className={hc("biomeArea")}
                    style={{ display: "inline-block", ...(innerPtr || {}) }}
                  >
                    {displayArea(row.area)}
                  </div>
                </td>
                <td className="numeric">
                  <span data-tip={row.populationTip} className={hc("icon-male")} style={{ ...(innerPtr || {}) }} />
                  <div
                    data-tip={row.populationTip}
                    className={hc("biomePopulation")}
                    style={{ display: "inline-block", ...(innerPtr || {}) }}
                  >
                    {displayPop(row.population)}
                  </div>
                </td>
                <td>
                  <IconButton
                    data-tip={t("dialogs.biomesEditor.wikiTip")}
                    className={hc("icon-info-circled pointer")}
                    style={innerPtr}
                    onClick={() => biomesOpenWiki(row.name)}
                  />
                  {row.canRemove && (
                    <IconButton
                      data-tip={t("dialogs.biomesEditor.removeTip")}
                      className={hc("icon-trash-empty")}
                      style={innerPtr}
                      onClick={() => biomesRemoveCustomBiome(row.i)}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div id="biomesTotal" className="totalLine" style={{ display: isCustomizationMode ? "none" : undefined }}>
        <div data-tip={t("dialogs.biomesEditor.footerBiomesTip")}>
          {t("dialogs.biomesEditor.footerBiomes")}
          <span id="biomesFooterBiomes">{footer.biomes}</span>
        </div>
        <div data-tip={t("dialogs.biomesEditor.footerCellsTip")}>
          {t("dialogs.biomesEditor.footerCells")}
          <span id="biomesFooterCells">{footer.cells}</span>
        </div>
        <div data-tip={t("dialogs.biomesEditor.footerAreaTip")}>
          {t("dialogs.biomesEditor.footerArea")}
          <span id="biomesFooterArea">{footerArea}</span>
        </div>
        <div data-tip={t("dialogs.biomesEditor.footerPopulationTip")}>
          {t("dialogs.biomesEditor.footerPopulation")}
          <span id="biomesFooterPopulation">{si(footer.totalPopulation)}</span>
        </div>
      </div>
      <div id="biomesFooter" className="footer">
        <button
          type="button"
          id="biomesEditorRefresh"
          data-tip={t("dialogs.biomesEditor.refresh")}
          className="icon-cw"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesRefresh}
        />
        <button
          type="button"
          id="biomesEditStyle"
          data-tip={t("dialogs.biomesEditor.editStyle")}
          className="icon-adjust"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesEditStyle}
        />
        <button
          type="button"
          id="biomesLegend"
          data-tip={t("dialogs.biomesEditor.legend")}
          className="icon-list-bullet"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesToggleLegend}
        />
        <button
          type="button"
          id="biomesPercentage"
          data-tip={t("dialogs.biomesEditor.percentage")}
          className="icon-percent"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesToggleDisplayMode}
        />
        <button
          type="button"
          id="biomesManually"
          data-tip={t("dialogs.biomesEditor.manually")}
          className="icon-brush"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesEnterCustomization}
        />
        <div id="biomesManuallyButtons" style={{ display: isCustomizationMode ? undefined : "none" }}>
          <div data-tip={t("dialogs.biomesEditor.paintTip")}>
            {t("dialogs.biomesEditor.paint")}
            <select
              id="biomesPaintTarget"
              value={paintTarget}
              onChange={e => biomesSetPaintTarget(e.target.value as "biome" | "coastal" | "nearshore")}
              style={{ marginLeft: 4 }}
            >
              <option value="biome">{t("dialogs.biomesEditor.biome")}</option>
              <option value="coastal">{t("dialogs.biomesEditor.coastalHabitat")}</option>
              <option value="nearshore">{t("dialogs.biomesEditor.nearshoreHabitat")}</option>
            </select>
          </div>
          {paintTarget === "coastal" && (
            <div data-tip={t("dialogs.biomesEditor.coastalTip")}>
              {t("dialogs.biomesEditor.habitat")}
              <select
                id="biomesCoastalSelect"
                value={selectedCoastalCode}
                onChange={e => setSelectedCoastalCode(Number(e.target.value))}
                style={{ marginLeft: 4 }}
              >
                {COASTAL_HABITAT_DEFINITIONS.map((def, code) => (
                  <option key={def.key} value={code}>
                    {t(`dialogs.biomesEditor.coastalHabitats.${def.key}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {paintTarget === "nearshore" && (
            <div data-tip={t("dialogs.biomesEditor.nearshoreTip")}>
              {t("dialogs.biomesEditor.habitat")}
              <select
                id="biomesNearshoreSelect"
                value={selectedNearshoreCode}
                onChange={e => setSelectedNearshoreCode(Number(e.target.value))}
                style={{ marginLeft: 4 }}
              >
                {NEARSHORE_HABITAT_DEFINITIONS.map((def, code) => (
                  <option key={def.key} value={code}>
                    {t(`dialogs.biomesEditor.nearshoreHabitats.${def.key}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div data-tip={t("dialogs.biomesEditor.brushTip")}>
            {t("dialogs.biomesEditor.brushSize")}
            <SliderInput
              id="biomesBrush"
              min={1}
              max={100}
              value={brushSize}
              onChange={val => setBrushSize(Number(val))}
            />
          </div>
          <button
            type="button"
            id="biomesManuallyApply"
            data-tip={t("dialogs.biomesEditor.apply")}
            className="icon-check"
            onClick={biomesApplyChange}
          />
          <button
            type="button"
            id="biomesManuallyCancel"
            data-tip={t("dialogs.biomesEditor.cancel")}
            className="icon-cancel"
            onClick={() => biomesExitCustomization()}
          />
        </div>
        <button
          type="button"
          id="biomesAdd"
          data-tip={t("dialogs.biomesEditor.add")}
          className="icon-plus"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesAddCustomBiome}
        />
        <button
          type="button"
          id="biomesRestore"
          data-tip={t("dialogs.biomesEditor.restore")}
          className="icon-history"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesRestoreDefaults}
        />
        <button
          type="button"
          id="biomesRegenerateReliefIcons"
          data-tip={t("dialogs.biomesEditor.regenerateIcons")}
          className="icon-tree"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={biomesRegenerateIcons}
        />
        <button
          type="button"
          id="biomesExport"
          data-tip={t("dialogs.biomesEditor.export")}
          className="icon-download"
          style={{ display: isCustomizationMode ? "none" : undefined }}
          onClick={() => biomesDownloadData(sortedRows)}
        />
      </div>
    </div>
  );
};
