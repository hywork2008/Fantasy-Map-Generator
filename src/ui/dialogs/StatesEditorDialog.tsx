import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { statesEditorActions } from "@/controllers/states-editor";
import { getStateFormNameLabel } from "@/i18n/generatedNames";
import { useExtensionState } from "@/store/extensionState";
import { useStatesEditorState } from "@/store/statesEditorState";
import { FillBox } from "@/ui/components/FillBox";
import { IconButton } from "@/ui/components/IconButton";
import { SliderInput } from "@/ui/components/SliderInput";
import { SortableHeader } from "@/ui/components/tables/SortableHeader";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { getAreaUnit } from "@/ui/helpers/domUtils";
import { rn, si } from "@/utils";

export const StatesEditorContent: React.FC = () => {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState("overview");
  const allEditorTabs = useExtensionState(state => state.editorTabs);
  const editorTabs = useMemo(() => allEditorTabs.filter(t => t.editorId === "statesEditor"), [allEditorTabs]);
  const overviewColumns = useExtensionState(state => state.stateOverviewColumns);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { editorId?: string; tabId?: string } | undefined;
      if (detail?.editorId === "statesEditor" && detail.tabId) setActiveTab(detail.tabId);
    };
    document.addEventListener("fmg:activate-editor-tab", handler);
    return () => document.removeEventListener("fmg:activate-editor-tab", handler);
  }, []);
  const {
    isPercentageMode,
    sortBy,
    sortDirection,
    customizationMode,
    isRegenerationMenuOpen,
    autoChange,
    adjustLabels,
    growthRate,
    brushSize,
    protectExisting,
    totalStates,
    totalCells,
    totalBurgs,
    totalArea,
    totalPopulation,
    states,
    manualSelectedStateId
  } = useStatesEditorState();

  const handleMouseEnter = (stateId: number) => {
    statesEditorActions.highlightStateOnMap(stateId);
  };

  const handleMouseLeave = () => {
    statesEditorActions.clearStateHighlight();
  };

  const sortedStates = useMemo(() => {
    return [...states].sort((a, b) => {
      let valA: string | number | undefined = a[sortBy as keyof typeof a] as string | number | undefined;
      let valB: string | number | undefined = b[sortBy as keyof typeof b] as string | number | undefined;
      if (valA === undefined && valB === undefined) {
        const column = overviewColumns.find(c => c.id === sortBy);
        if (column) {
          valA = column.getValue(worldContext.pack.states[a.i]);
          valB = column.getValue(worldContext.pack.states[b.i]);
        }
      }
      if (typeof valA === "string") valA = valA.toLowerCase();
      if (typeof valB === "string") valB = valB.toLowerCase();

      if (valA! < valB!) return -1 * sortDirection;
      if (valA! > valB!) return 1 * sortDirection;
      return 0;
    });
  }, [states, sortBy, sortDirection, overviewColumns]);

  const sortOrder = sortDirection === 1 ? "asc" : "desc";

  const areaUnit = getAreaUnit();

  const ActiveExtensionComponent = editorTabs.find(t => t.id === activeTab)?.component;

  const parentRef = React.useRef<HTMLDivElement>(null);

  return (
    <div id="statesEditor">
      {editorTabs.length > 0 && (
        <div style={{ display: "flex", borderBottom: "1px solid #555", marginBottom: "4px", fontSize: "1.1em" }}>
          <div
            style={{
              padding: "4px 12px",
              cursor: "pointer",
              borderBottom: activeTab === "overview" ? "2px solid #ddd" : "2px solid transparent",
              fontWeight: activeTab === "overview" ? "bold" : "normal",
              opacity: activeTab === "overview" ? 1 : 0.7
            }}
            onClick={() => setActiveTab("overview")}
          >
            {t("extensions.editorTabs.overview")}
          </div>
          {editorTabs.map(tab => (
            <div
              key={tab.id}
              style={{
                padding: "4px 12px",
                cursor: "pointer",
                borderBottom: activeTab === tab.id ? "2px solid #ddd" : "2px solid transparent",
                fontWeight: activeTab === tab.id ? "bold" : "normal",
                opacity: activeTab === tab.id ? 1 : 0.7
              }}
              onClick={() => setActiveTab(tab.id)}
            >
              {t(`extensions.editorTabs.${tab.id}`, { defaultValue: tab.label })}
            </div>
          ))}
        </div>
      )}

      {activeTab === "overview" ? (
        <>
          <div ref={parentRef} id="statesBodySection" className="table" data-type="absolute">
            <table className="fmg-table">
              <thead>
                <tr id="statesHeader">
                  <SortableHeader
                    field="name"
                    label={t("dialogs.statesEditor.state")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    tip={t("dialogs.statesEditor.clickSortStateName")}
                  />
                  <SortableHeader
                    field="formName"
                    label={t("dialogs.statesEditor.form")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    tip={t("dialogs.statesEditor.clickSortStateForm")}
                  />
                  <SortableHeader
                    field="capitalName"
                    label={t("dialogs.statesEditor.capital")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    tip={t("dialogs.statesEditor.clickSortCapitalName")}
                  />
                  <SortableHeader
                    field="cultureName"
                    label={t("dialogs.statesEditor.culture")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    tip={t("dialogs.statesEditor.clickSortStateDominant")}
                    className="hide"
                  />
                  <SortableHeader
                    field="burgs"
                    label={t("dialogs.statesEditor.burgs")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    numeric
                    tip={t("dialogs.statesEditor.clickSortStateBurgs")}
                    className="hide"
                  />
                  <SortableHeader
                    field="area"
                    label={t("dialogs.statesEditor.area")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    numeric
                    tip={t("dialogs.statesEditor.clickSortStateArea")}
                    className="hide"
                  />
                  <SortableHeader
                    field="population"
                    label={t("dialogs.statesEditor.population")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    numeric
                    tip={t("dialogs.statesEditor.clickSortStatePopulation")}
                    className="hide"
                  />
                  {overviewColumns.map(column => (
                    <SortableHeader
                      key={column.id}
                      field={column.id}
                      label={column.label}
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={statesEditorActions.changeSort}
                      numeric
                      tip={column.tip}
                      className="hide"
                    />
                  ))}
                  <SortableHeader
                    field="type"
                    label={t("dialogs.statesEditor.type")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    tip={t("dialogs.statesEditor.clickSortStateType")}
                    className="hidden show hide"
                  />
                  <SortableHeader
                    field="expansionism"
                    label={t("dialogs.statesEditor.expansion")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    numeric
                    tip={t("dialogs.statesEditor.clickSortStateExpansion")}
                    className="hidden show hide"
                  />
                  <SortableHeader
                    field="cells"
                    label={t("dialogs.statesEditor.cells")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={statesEditorActions.changeSort}
                    numeric
                    tip={t("dialogs.statesEditor.clickSortStateCells")}
                    className="hidden show hide"
                  />
                  <th></th>
                </tr>
              </thead>
              <VirtualTableBody
                items={sortedStates}
                scrollElementRef={parentRef}
                renderRow={s => {
                  const isNeutral = !s.i;
                  const areaText =
                    isPercentageMode && !isNeutral && totalArea
                      ? `${rn((s.area / totalArea) * 100)}%`
                      : `${si(s.area)} ${areaUnit}`;
                  const populationText =
                    isPercentageMode && !isNeutral && totalPopulation
                      ? `${rn((s.population / totalPopulation) * 100)}%`
                      : si(s.population);

                  return (
                    <tr
                      key={s.i}
                      className={`states${customizationMode === 1 && s.i === manualSelectedStateId ? " selected" : ""}`}
                      data-id={s.i}
                      style={{ pointerEvents: customizationMode === 1 ? "none" : "all" }}
                      onMouseEnter={() => handleMouseEnter(s.i)}
                      onMouseLeave={handleMouseLeave}
                    >
                      <td>
                        <div className="d-flex">
                          {/* @ts-ignore */}
                          <FillBox
                            fill={s.color}
                            onClick={isNeutral ? undefined : () => statesEditorActions.changeColor(s.i)}
                          />
                          <input
                            type="text"
                            data-tip={t("dialogs.statesEditor.stateNameClickChange")}
                            className="stateName name pointer"
                            value={s.name}
                            readOnly
                            onClick={() => (isNeutral ? null : statesEditorActions.editStateName(s.i))}
                          />
                        </div>
                      </td>
                      <td>
                        {isNeutral ? null : (
                          <input
                            data-tip={t("dialogs.statesEditor.stateFormNameClick")}
                            className="stateForm name pointer"
                            value={getStateFormNameLabel(s.formName)}
                            readOnly
                            onClick={() => statesEditorActions.editStateName(s.i)}
                          />
                        )}
                      </td>
                      <td>
                        {isNeutral ? null : (
                          <div className="d-flex">
                            <IconButton
                              data-tip={t("dialogs.statesEditor.capitalNameClickZoom")}
                              className="icon-star-empty pointer"
                              onClick={() => statesEditorActions.zoomCapital(s.i)}
                            />
                            <input
                              data-tip={t("dialogs.statesEditor.capitalNameClickType")}
                              className="stateCapital"
                              value={s.capitalName}
                              onChange={e => statesEditorActions.changeCapitalName(s.i, e.target.value)}
                            />
                          </div>
                        )}
                      </td>
                      <td className="hide">
                        <select
                          data-tip={t("dialogs.statesEditor.stateDominantCultureClick")}
                          className="stateCulture hide"
                          value={s.culture}
                          onChange={e => statesEditorActions.changeCulture(s.i, parseInt(e.target.value, 10))}
                        >
                          {statesEditorActions.getCultureOptions(s.culture).map(c => (
                            <option key={c.i} value={c.i}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="hide numeric">
                        <div className="d-flex">
                          <IconButton
                            data-tip={
                              isNeutral
                                ? t("dialogs.statesEditor.clickOverviewIndependentBurgs")
                                : t("dialogs.statesEditor.clickOverviewStateBurgs")
                            }
                            className="icon-dot-circled pointer hide"
                            onClick={() => statesEditorActions.overviewBurgs(s.i)}
                          />
                          <span
                            data-tip={
                              isNeutral
                                ? t("dialogs.statesEditor.independentBurgsUnclaimedLand")
                                : t("dialogs.statesEditor.burgsCount")
                            }
                            className="stateBurgs hide"
                          >
                            {s.burgs}
                          </span>
                        </div>
                      </td>
                      <td className="hide numeric">
                        <span
                          data-tip={
                            isNeutral
                              ? t("dialogs.statesEditor.independentBurgCellArea")
                              : t("dialogs.statesEditor.stateArea")
                          }
                          className="stateArea hide"
                        >
                          {areaText}
                        </span>
                      </td>
                      <td
                        className="hide numeric pointer"
                        onClick={() => (isNeutral ? null : statesEditorActions.changePopulation(s.i))}
                      >
                        <span
                          data-tip={
                            isNeutral
                              ? t("dialogs.statesEditor.independentBurgCellPopulation")
                              : t("dialogs.statesEditor.statePopulation")
                          }
                          className="statePopulation pointer hide"
                        >
                          {populationText}
                        </span>
                      </td>
                      {overviewColumns.map(column => {
                        const state = worldContext.pack.states[s.i];
                        return (
                          <td
                            key={column.id}
                            className={`hide numeric${column.onClick ? " pointer" : ""}`}
                            onClick={() => (isNeutral || !column.onClick ? null : column.onClick(state))}
                          >
                            {isNeutral ? null : (
                              <span data-tip={column.tip} className="hide">
                                {column.format(column.getValue(state))}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="hidden show hide">
                        {isNeutral ? null : (
                          <select
                            data-tip={t("dialogs.statesEditor.stateTypeClickChange")}
                            className="stateType pointer hidden show hide"
                            value={s.type}
                            onChange={e => statesEditorActions.changeType(s.i, e.target.value)}
                          >
                            <option value="Generic">{t("dialogs.burgEditor.types.generic")}</option>
                            <option value="River">{t("dialogs.burgEditor.types.river")}</option>
                            <option value="Lake">{t("dialogs.burgEditor.types.lake")}</option>
                            <option value="Naval">{t("dialogs.burgEditor.types.naval")}</option>
                            <option value="Nomadic">{t("dialogs.burgEditor.types.nomadic")}</option>
                            <option value="Highland">{t("dialogs.burgEditor.types.highland")}</option>
                            <option value="Hunting">{t("dialogs.burgEditor.types.hunting")}</option>
                            <option value="Desert">{t("dialogs.burgEditor.types.desert")}</option>
                            <option value="Marsh">{t("dialogs.burgEditor.types.marsh")}</option>
                            <option value="Industrial">{t("dialogs.burgEditor.types.industrial")}</option>
                            <option value="Colonial">{t("dialogs.burgEditor.types.colonial")}</option>
                          </select>
                        )}
                      </td>
                      <td className="hidden show hide numeric">
                        {isNeutral ? null : (
                          <input
                            type="number"
                            min="0"
                            max="99"
                            step=".1"
                            data-tip={t("dialogs.statesEditor.expansionismBaseRateCountry")}
                            className="stateExpansionism hidden show hide"
                            value={s.expansionism}
                            onChange={e => statesEditorActions.changeExpansionism(s.i, parseFloat(e.target.value))}
                          />
                        )}
                      </td>
                      <td className="hidden show hide numeric">
                        <span
                          data-tip={
                            isNeutral
                              ? t("dialogs.statesEditor.independentBurgCells")
                              : t("dialogs.statesEditor.cellsCount")
                          }
                          className="stateCells hidden show hide"
                        >
                          {s.cells}
                        </span>
                      </td>
                      <td>
                        {isNeutral ? null : (
                          <div className="d-flex">
                            <IconButton
                              data-tip={t("dialogs.statesEditor.lockState")}
                              className={`stateLock ${s.isLocked ? "icon-pin" : "icon-pin-outline"} pointer`}
                              onClick={() => statesEditorActions.toggleLock(s.i)}
                            />
                            <IconButton
                              data-tip={t("dialogs.statesEditor.editState")}
                              className="icon-pencil pointer"
                              onClick={() => statesEditorActions.openStateEditor(s.i)}
                            />
                            <IconButton
                              data-tip={t("dialogs.statesEditor.removeState")}
                              className="stateRemove icon-trash-empty pointer"
                              onClick={() => statesEditorActions.removeState(s.i)}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                }}
              />
            </table>
          </div>
          <div id="statesTotal" className="totalLine">
            <div data-tip={t("dialogs.statesEditor.statesNumber")}>
              {t("dialogs.statesEditor.states")}
              <span>{totalStates}</span>
            </div>
            <div data-tip={t("dialogs.statesEditor.totalLandCellsNumber")}>
              {t("dialogs.statesEditor.cells2")}
              <span>{totalCells}</span>
            </div>
            <div data-tip={t("dialogs.statesEditor.totalBurgsNumber")}>
              {t("dialogs.statesEditor.burgs2")}
              <span>{totalBurgs}</span>
            </div>
            <div data-tip={t("dialogs.statesEditor.totalLandArea")}>
              {t("dialogs.statesEditor.landArea")}
              <span>
                {si(totalArea)} {areaUnit}
              </span>
            </div>
            <div data-tip={t("dialogs.statesEditor.totalPopulation")}>
              {t("dialogs.statesEditor.population2")}
              <span>{si(totalPopulation)}</span>
            </div>
          </div>
        </>
      ) : ActiveExtensionComponent ? (
        <ActiveExtensionComponent />
      ) : null}
      <div id="statesFooter" className="footer">
        <button
          type="button"
          id="statesEditorRefresh"
          data-tip={t("dialogs.statesEditor.refreshEditor")}
          className="icon-cw"
          onClick={statesEditorActions.refresh}
        />
        <button
          type="button"
          id="statesEditStyle"
          data-tip={t("dialogs.statesEditor.editStatesStyleStyle")}
          className="icon-adjust"
          onClick={statesEditorActions.editStyle}
        />
        <button
          type="button"
          id="statesLegend"
          data-tip={t("dialogs.statesEditor.toggleLegendBox")}
          className="icon-list-bullet"
          onClick={statesEditorActions.toggleLegend}
        />
        <button
          type="button"
          id="statesPercentage"
          data-tip={t("dialogs.statesEditor.togglePercentageAbsoluteValues")}
          className={`icon-percent ${isPercentageMode ? "pressed" : ""}`}
          onClick={statesEditorActions.togglePercentageMode}
        />
        <button
          type="button"
          id="statesChart"
          data-tip={t("dialogs.statesEditor.showStatesBubbleChart")}
          className="icon-chart-area"
          onClick={statesEditorActions.showStatesChart}
        />

        <button
          type="button"
          id="statesRegenerate"
          data-tip={t("dialogs.statesEditor.showRegenerationMenuMore")}
          className="icon-cog-alt"
          onClick={statesEditorActions.toggleRegenerationMenu}
          style={{ display: isRegenerationMenuOpen ? "none" : "inline-block" }}
        />

        <div id="statesRegenerateButtons" style={{ display: isRegenerationMenuOpen ? "inline-block" : "none" }}>
          <button
            type="button"
            id="statesRegenerateBack"
            data-tip={t("dialogs.statesEditor.hideRegenerationMenu")}
            className="icon-cog-alt pressed"
            onClick={statesEditorActions.toggleRegenerationMenu}
          />
          <button
            type="button"
            id="statesRandomize"
            data-tip={t("dialogs.statesEditor.randomizeStatesExpansionValue")}
            className="icon-shuffle"
            onClick={statesEditorActions.randomizeStatesExpansion}
          />
          <div data-tip={t("dialogs.statesEditor.additionalGrowthRateDefines")} className="d-inline-block">
            <SliderInput
              id="statesGrowthRate"
              min=".1"
              max="3"
              step=".05"
              value={growthRate}
              onChange={value => statesEditorActions.changeGrowthRate(parseFloat(value))}
            >
              {t("dialogs.statesEditor.growthRate")}
            </SliderInput>
          </div>
          <button
            type="button"
            id="statesRecalculate"
            data-tip={t("dialogs.statesEditor.recalculateStatesBasedCurrent")}
            className="icon-retweet"
            onClick={() => statesEditorActions.recalculateStates(true)}
          />
          <div data-tip={t("dialogs.statesEditor.allowStatesNeutralDistance")} className="d-inline-block">
            <input
              id="statesAutoChange"
              className="checkbox"
              type="checkbox"
              checked={autoChange}
              onChange={e => statesEditorActions.setAutoChange(e.target.checked)}
            />
            <label htmlFor="statesAutoChange" className="checkbox-label">
              <i>{t("dialogs.statesEditor.autoApplyChanges")}</i>
            </label>
          </div>
          <div data-tip={t("dialogs.statesEditor.allowSystemChangeState")} className="d-inline-block">
            <input
              id="adjustLabels"
              className="checkbox"
              type="checkbox"
              checked={adjustLabels}
              onChange={e => statesEditorActions.setAdjustLabels(e.target.checked)}
            />
            <label htmlFor="adjustLabels" className="checkbox-label">
              <i>{t("dialogs.statesEditor.autoChangeLabels")}</i>
            </label>
          </div>
        </div>

        <button
          type="button"
          id="statesManually"
          data-tip={t("dialogs.statesEditor.manuallyReAssignStates")}
          className={`icon-brush ${customizationMode === 1 ? "pressed" : ""}`}
          onClick={statesEditorActions.toggleManualAssignment}
          style={{ display: isRegenerationMenuOpen ? "none" : "inline-block" }}
        />

        <div id="statesManuallyButtons" style={{ display: customizationMode === 1 ? "inline-block" : "none" }}>
          <div data-tip={t("dialogs.statesEditor.changeBrushSizeShortcuts")} className="d-inline-block">
            <SliderInput
              id="statesBrush"
              min="1"
              max="100"
              value={brushSize}
              onChange={value => statesEditorActions.changeBrushSize(parseInt(value, 10))}
            >
              {t("dialogs.statesEditor.brushSize")}
            </SliderInput>
          </div>
          <button
            type="button"
            id="statesManuallyUndo"
            data-tip={t("dialogs.statesEditor.undoLastBrushStroke")}
            className="icon-ccw"
            onClick={statesEditorActions.undoManualAssignment}
          />
          <button
            type="button"
            id="statesManuallyApply"
            data-tip={t("dialogs.statesEditor.applyAssignment")}
            className="icon-check"
            onClick={statesEditorActions.applyManualAssignment}
          />
          <button
            type="button"
            id="statesManuallyCancel"
            data-tip={t("dialogs.statesEditor.cancelAssignment")}
            className="icon-cancel"
            onClick={statesEditorActions.cancelManualAssignment}
          />
          <div data-tip={t("dialogs.statesEditor.whenEnabledOnlyNeutral")} className="d-inline-block">
            <input
              id="statesManuallyProtect"
              className="checkbox"
              type="checkbox"
              checked={protectExisting}
              onChange={e => statesEditorActions.setProtectExisting(e.target.checked)}
            />
            <label htmlFor="statesManuallyProtect" className="checkbox-label">
              <i>{t("dialogs.statesEditor.doNotOverwriteExisting")}</i>
            </label>
          </div>
        </div>

        <button
          type="button"
          id="statesAdd"
          data-tip={t("dialogs.statesEditor.addNewStateHold")}
          className={`icon-plus ${customizationMode === 2 ? "pressed" : ""}`}
          onClick={e => statesEditorActions.toggleAddStateMode(e.shiftKey)}
          style={{ display: isRegenerationMenuOpen || customizationMode === 1 ? "none" : "inline-block" }}
        />
        <button
          type="button"
          id="statesMerge"
          data-tip={t("dialogs.statesEditor.mergeSeveralStatesInto")}
          className={`icon-layer-group ${customizationMode === 3 ? "pressed" : ""}`}
          onClick={statesEditorActions.openStateMergeDialog}
          style={{ display: isRegenerationMenuOpen || customizationMode === 1 ? "none" : "inline-block" }}
        />
        <button
          type="button"
          id="statesExport"
          data-tip={t("dialogs.statesEditor.saveStateRelatedData")}
          className="icon-download"
          onClick={statesEditorActions.downloadStatesCsv}
          style={{ display: isRegenerationMenuOpen || customizationMode === 1 ? "none" : "inline-block" }}
        />
      </div>
    </div>
  );
};
