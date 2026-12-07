import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { religionsEditorActions } from "@/controllers/religions-editor";
import { getReligionFormLabel } from "@/i18n/generatedNames";
import { useReligionsEditorState } from "@/store/religionsEditorState";
import { FillBox } from "@/ui/components/FillBox";
import { IconButton } from "@/ui/components/IconButton";
import { SortableHeader } from "@/ui/components/tables/SortableHeader";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { getAreaUnit } from "@/ui/helpers/domUtils";
import { rn, si } from "@/utils";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const ReligionsEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const {
    isOpen,
    sortBy,
    sortDirection,
    isPercentageMode,
    extinctVisible,
    customization,
    brushSize,
    protectExisting,
    autoChange,
    religions,
    totalOrganized,
    totalHeresies,
    totalCults,
    totalFolk,
    totalArea,
    totalPopulation
  } = useReligionsEditorState();

  const sortedReligions = useMemo(() => {
    return [...religions].sort((a, b) => {
      let valA: string | number = a.name;
      let valB: string | number = b.name;

      if (sortBy === "type") {
        valA = a.type;
        valB = b.type;
      } else if (sortBy === "form") {
        valA = getReligionFormLabel(a.form);
        valB = getReligionFormLabel(b.form);
      } else if (sortBy === "deity") {
        valA = a.deity;
        valB = b.deity;
      } else if (sortBy === "area") {
        valA = a.area;
        valB = b.area;
      } else if (sortBy === "population") {
        valA = a.population;
        valB = b.population;
      } else if (sortBy === "expansion") {
        valA = a.expansion;
        valB = b.expansion;
      } else if (sortBy === "expansionism") {
        valA = a.expansionism;
        valB = b.expansionism;
      }

      if (valA < valB) return -1 * sortDirection;
      if (valA > valB) return 1 * sortDirection;
      return 0;
    });
  }, [religions, sortBy, sortDirection]);

  const parentRef = React.useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const unit = getAreaUnit();
  const isBrushMode = customization === 7;
  const sortOrder = sortDirection === 1 ? "asc" : "desc";

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.religionsEditor")}
      onClose={() => closeDialog("religionsEditor")}
      className="fmg-dialog--table"
    >
      <div id="religionsEditor">
        <div
          ref={parentRef}
          id="religionsBody"
          className="table"
          data-type={isPercentageMode ? "percentage" : "absolute"}
        >
          <table className="fmg-table">
            <thead>
              <tr id="religionsHeader">
                <SortableHeader
                  field="name"
                  label={t("dialogs.religionsEditor.religion")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={religionsEditorActions.changeSort}
                  tip={t("dialogs.religionsEditor.clickSortReligionName")}
                />
                <SortableHeader
                  field="type"
                  label={t("dialogs.religionsEditor.type")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={religionsEditorActions.changeSort}
                  tip={t("dialogs.religionsEditor.clickSortReligionType")}
                />
                <SortableHeader
                  field="form"
                  label={t("dialogs.religionsEditor.form")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={religionsEditorActions.changeSort}
                  tip={t("dialogs.religionsEditor.clickSortReligionForm")}
                />
                {!isBrushMode && (
                  <>
                    <SortableHeader
                      field="deity"
                      label={t("dialogs.religionsEditor.supremeDeity")}
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={religionsEditorActions.changeSort}
                      tip={t("dialogs.religionsEditor.clickSortSupremeDeity")}
                    />
                    <SortableHeader
                      field="area"
                      label={t("dialogs.religionsEditor.area")}
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={religionsEditorActions.changeSort}
                      numeric
                      tip={t("dialogs.religionsEditor.clickSortReligionArea")}
                    />
                    <SortableHeader
                      field="population"
                      label={t("dialogs.religionsEditor.believers")}
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={religionsEditorActions.changeSort}
                      numeric
                      tip={t("dialogs.religionsEditor.clickSortNumberBelievers")}
                    />
                    <SortableHeader
                      field="expansion"
                      label={t("dialogs.religionsEditor.potential")}
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={religionsEditorActions.changeSort}
                      tip={t("dialogs.religionsEditor.clickSortPotentialExtent")}
                    />
                    <SortableHeader
                      field="expansionism"
                      label={t("dialogs.religionsEditor.expansion")}
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={religionsEditorActions.changeSort}
                      numeric
                      tip={t("dialogs.religionsEditor.clickSortExpansionism")}
                    />
                    <th></th>
                  </>
                )}
              </tr>
            </thead>
            <VirtualTableBody
              items={sortedReligions}
              scrollElementRef={parentRef}
              renderRow={r => {
                const populationTip = `Believers: ${si(r.population)}; Rural areas: ${si(r.rural)}; Urban areas: ${si(r.urban)}. Click to change`;
                const areaText = isPercentageMode
                  ? `${totalArea > 0 ? rn((r.area / totalArea) * 100) : 0}%`
                  : `${si(r.area)} ${unit}`;
                const popText = isPercentageMode
                  ? `${totalPopulation > 0 ? rn((r.population / totalPopulation) * 100) : 0}%`
                  : si(r.population);
                const isFolk = r.type === "Folk";

                return (
                  <tr
                    key={r.i}
                    id={`religion${r.i}`}
                    className="states"
                    data-id={r.i}
                    onClick={() => religionsEditorActions.selectReligionOnLineClick(r.i)}
                    onMouseEnter={() => religionsEditorActions.religionHighlightOn(r.i)}
                    onMouseLeave={() => religionsEditorActions.religionHighlightOff(r.i)}
                    style={{ pointerEvents: isBrushMode ? "none" : "all" }}
                  >
                    <td className="d-flex">
                      {r.i ? (
                        <FillBox fill={r.color} onClick={() => religionsEditorActions.changeFill(r.i)} />
                      ) : (
                        <svg
                          width="9"
                          height="9"
                          className="placeholder"
                          aria-label={t("dialogs.religionsEditor.placeholder")}
                          role="img"
                        >
                          <title>{t("dialogs.religionsEditor.placeholder")}</title>
                        </svg>
                      )}

                      <input
                        data-tip={t("dialogs.religionsEditor.religionNameClickType")}
                        className={`${r.i ? "religionName" : "religionName italic"}`}
                        value={r.name}
                        autoCorrect="off"
                        spellCheck={false}
                        onChange={e => religionsEditorActions.changeName(r.i, e.target.value)}
                      />
                    </td>
                    <td>
                      <select
                        data-tip={t("dialogs.religionsEditor.religionType")}
                        className={`${r.i ? "religionType" : "religionType placeholder"}`}
                        value={r.type}
                        onChange={e => religionsEditorActions.changeType(r.i, e.target.value)}
                      >
                        <option value="Folk">{t("formNames.religionTypes.folk")}</option>
                        <option value="Organized">{t("formNames.religionTypes.organized")}</option>
                        <option value="Cult">{t("formNames.religionTypes.cult")}</option>
                        <option value="Heresy">{t("formNames.religionTypes.heresy")}</option>
                      </select>
                    </td>
                    <td>
                      {/* The generator's English form is shown translated and saved only when the user changes it. */}
                      <input
                        key={getReligionFormLabel(r.form)}
                        data-tip={t("dialogs.religionsEditor.religionForm")}
                        className={`${r.i ? "religionForm" : "religionForm placeholder"}`}
                        defaultValue={getReligionFormLabel(r.form)}
                        autoCorrect="off"
                        spellCheck={false}
                        onBlur={e => {
                          if (e.target.value !== getReligionFormLabel(r.form))
                            religionsEditorActions.changeForm(r.i, e.target.value);
                        }}
                      />
                    </td>
                    {!isBrushMode && (
                      <>
                        <td>
                          <div className="d-flex">
                            <IconButton
                              data-tip={t("dialogs.religionsEditor.clickReGenerateSupreme")}
                              className={`icon-arrows-cw pointer ${r.i ? "" : "placeholder"}`}
                              onClick={() => r.i && religionsEditorActions.regenerateDeity(r.i)}
                            />
                            <input
                              data-tip={t("dialogs.religionsEditor.religionSupremeDeity")}
                              className={`religionDeity ${r.i ? "" : "placeholder"}`}
                              value={r.deity}
                              autoCorrect="off"
                              spellCheck={false}
                              onChange={e => religionsEditorActions.changeDeity(r.i, e.target.value)}
                            />
                          </div>
                        </td>
                        <td className="numeric">
                          <div className="d-flex">
                            <span data-tip={t("dialogs.religionsEditor.religionArea")} className="icon-map-o" />
                            <div data-tip={t("dialogs.religionsEditor.religionArea")} className="religionArea">
                              {areaText}
                            </div>
                          </div>
                        </td>
                        <td className="numeric pointer" onClick={() => religionsEditorActions.changePopulation(r.i)}>
                          <div className="d-flex">
                            <span data-tip={populationTip} className="icon-male" />
                            <div data-tip={populationTip} className="religionPopulation">
                              {popText}
                            </div>
                          </div>
                        </td>
                        {r.i ? (
                          isFolk ? (
                            <>
                              <td>
                                <div className="d-flex">
                                  <span
                                    data-tip={t("dialogs.religionsEditor.folkReligionsDoNot")}
                                    className="icon-resize-full-alt -religions-editor-dialog__padding-right-2px"
                                  />
                                  <span
                                    data-tip={t("dialogs.religionsEditor.folkReligionsDoNot")}
                                    className="religionExtent"
                                  >
                                    {t("dialogs.religionsEditor.culture")}
                                  </span>
                                </div>
                              </td>
                              <td className="numeric">
                                <div className="d-flex">
                                  <span
                                    data-tip={t("dialogs.religionsEditor.folkReligionsDoNot")}
                                    className="icon-resize-full"
                                  />
                                  <input
                                    data-tip={t("dialogs.religionsEditor.folkReligionsDoNot")}
                                    className="religionExpantion"
                                    disabled
                                    type="number"
                                    value="0"
                                  />
                                </div>
                              </td>
                            </>
                          ) : (
                            <>
                              <td>
                                <div className="d-flex">
                                  <span
                                    data-tip={t("dialogs.religionsEditor.potentialReligionExtent")}
                                    className="icon-resize-full-alt -religions-editor-dialog__padding-right-2px"
                                  />
                                  <select
                                    data-tip={t("dialogs.religionsEditor.potentialReligionExtent")}
                                    className="religionExtent"
                                    value={r.expansion}
                                    onChange={e => religionsEditorActions.changeExtent(r.i, e.target.value)}
                                  >
                                    <option value="global">{t("dialogs.religionsEditor.global")}</option>
                                    <option value="state">{t("dialogs.religionsEditor.state")}</option>
                                    <option value="culture">{t("dialogs.religionsEditor.culture")}</option>
                                  </select>
                                </div>
                              </td>
                              <td className="numeric">
                                <div className="d-flex">
                                  <span
                                    data-tip={t("dialogs.religionsEditor.religionExpansionismDefinesCompetitive")}
                                    className="icon-resize-full"
                                  />
                                  <input
                                    data-tip={t("dialogs.religionsEditor.religionExpansionismDefinesCompetitive2")}
                                    className="religionExpantion"
                                    type="number"
                                    min="0"
                                    max="99"
                                    step=".1"
                                    value={r.expansionism}
                                    onChange={e =>
                                      religionsEditorActions.changeExpansionism(r.i, e.target.valueAsNumber)
                                    }
                                  />
                                </div>
                              </td>
                            </>
                          )
                        ) : (
                          <>
                            <td></td>
                            <td className="numeric"></td>
                          </>
                        )}
                        <td>
                          {r.i ? (
                            <div className="d-flex">
                              <IconButton
                                data-tip={t("dialogs.religionsEditor.locateReligion")}
                                className="icon-target pointer"
                                onClick={() => religionsEditorActions.highlightReligion(r.i)}
                              />
                              <IconButton
                                data-tip={t("dialogs.religionsEditor.lockReligion")}
                                className={`icon-lock${r.lock ? "" : "-open"} pointer`}
                                onClick={() => religionsEditorActions.updateLockStatus(r.i)}
                              />
                              <IconButton
                                data-tip={t("dialogs.religionsEditor.removeReligion")}
                                className="icon-trash-empty pointer"
                                onClick={() => religionsEditorActions.triggerRemove(r.i)}
                              />
                            </div>
                          ) : null}
                        </td>
                      </>
                    )}
                  </tr>
                );
              }}
            />
          </table>
        </div>

        <div id="religionsTotal" className="totalLine" style={{ display: isBrushMode ? "none" : "block" }}>
          <div data-tip={t("dialogs.religionsEditor.totalNumberOrganizedReligions")}>
            {t("dialogs.religionsEditor.organized2")}
            <span id="religionsOrganized">{totalOrganized}</span>
          </div>
          <div data-tip={t("dialogs.religionsEditor.totalNumberHeresies")}>
            {t("dialogs.religionsEditor.heresies")}
            <span id="religionsHeresies">{totalHeresies}</span>
          </div>
          <div data-tip={t("dialogs.religionsEditor.totalNumberCults")}>
            {t("dialogs.religionsEditor.cults")}
            <span id="religionsCults">{totalCults}</span>
          </div>
          <div data-tip={t("dialogs.religionsEditor.totalNumberFolkReligions")}>
            {t("dialogs.religionsEditor.folk2")}
            <span id="religionsFolk">{totalFolk}</span>
          </div>
          <div data-tip={t("dialogs.religionsEditor.totalLandArea")}>
            {t("dialogs.religionsEditor.landArea")}
            <span id="religionsFooterArea">{si(totalArea) + unit}</span>
          </div>
          <div data-tip={t("dialogs.religionsEditor.totalNumberBelieversPopulation")}>
            {t("dialogs.religionsEditor.believers2")}
            <span id="religionsFooterPopulation">{si(totalPopulation)}</span>
          </div>
        </div>

        <div id="religionsFooter" className="footer">
          {isBrushMode ? null : (
            <>
              <button
                type="button"
                id="religionsEditorRefresh"
                data-tip={t("dialogs.religionsEditor.refreshEditor")}
                className="icon-cw"
                onClick={religionsEditorActions.refresh}
              />
              <button
                type="button"
                id="religionsEditStyle"
                data-tip={t("dialogs.religionsEditor.editReligionsStyleStyle")}
                className="icon-adjust"
                onClick={religionsEditorActions.editStyle}
              />
              <button
                type="button"
                id="religionsLegend"
                data-tip={t("dialogs.religionsEditor.toggleLegendBox")}
                className="icon-list-bullet"
                onClick={religionsEditorActions.toggleLegend}
              />
              <button
                type="button"
                id="religionsPercentage"
                data-tip={t("dialogs.religionsEditor.togglePercentageAbsoluteValues")}
                className={`icon-percent ${isPercentageMode ? "pressed" : ""}`}
                onClick={religionsEditorActions.togglePercentageMode}
              />
              <button
                type="button"
                id="religionsHeirarchy"
                data-tip={t("dialogs.religionsEditor.showReligionsHierarchyTree")}
                className="icon-sitemap"
                onClick={religionsEditorActions.showHierarchy}
              />
              <button
                type="button"
                id="religionsExtinct"
                data-tip={t("dialogs.religionsEditor.showHideExtinctReligions")}
                className={`icon-eye-off ${extinctVisible ? "pressed" : ""}`}
                onClick={religionsEditorActions.toggleExtinct}
              />
            </>
          )}

          <button
            type="button"
            id="religionsManually"
            data-tip={t("dialogs.religionsEditor.manuallyReAssignReligions")}
            className={`icon-brush ${isBrushMode ? "pressed" : ""}`}
            onClick={religionsEditorActions.enterReligionsManualAssignent}
            style={{ display: isBrushMode ? "none" : "inline-block" }}
          />

          <div id="religionsManuallyButtons" style={{ display: isBrushMode ? "inline-block" : "none" }}>
            <div data-tip={t("dialogs.religionsEditor.changeBrushSizeShortcuts")} className="d-inline-block">
              {t("dialogs.religionsEditor.brushSize")}
              <input
                type="range"
                id="religionsBrush"
                min="1"
                max="100"
                value={brushSize}
                onChange={e => religionsEditorActions.changeBrushSize(e.target.valueAsNumber)}
              />
            </div>
            <button
              type="button"
              id="religionsManuallyApply"
              data-tip={t("dialogs.religionsEditor.applyAssignment")}
              className="icon-check"
              onClick={religionsEditorActions.applyReligionsManualAssignent}
            />
            <button
              type="button"
              id="religionsManuallyCancel"
              data-tip={t("dialogs.religionsEditor.cancelAssignment")}
              className="icon-cancel"
              onClick={religionsEditorActions.exitReligionsManualAssignment}
            />
            <div data-tip={t("dialogs.religionsEditor.whenEnabledOnlyCells")} className="d-inline-block">
              <input
                id="religionsManuallyProtect"
                className="checkbox"
                type="checkbox"
                checked={protectExisting}
                onChange={e => religionsEditorActions.toggleProtectExisting(e.target.checked)}
              />
              <label htmlFor="religionsManuallyProtect" className="checkbox-label">
                <i>{t("dialogs.religionsEditor.doNotOverwriteExisting")}</i>
              </label>
            </div>
          </div>

          {isBrushMode ? null : (
            <>
              <button
                type="button"
                id="religionsAdd"
                data-tip={t("dialogs.religionsEditor.addNewReligionHold")}
                className="icon-plus"
                onClick={religionsEditorActions.enterAddReligionMode}
              />
              <button
                type="button"
                id="religionsExport"
                data-tip={t("dialogs.religionsEditor.downloadReligionsRelatedData")}
                className="icon-download"
                onClick={religionsEditorActions.downloadReligionsCsv}
              />
              <button
                type="button"
                id="religionsRecalculate"
                data-tip={t("dialogs.religionsEditor.recalculateReligionsBasedCurrent")}
                className="icon-retweet"
                onClick={religionsEditorActions.recalculateReligions}
              />
              <span data-tip={t("dialogs.religionsEditor.allowReligionCenterExtent")}>
                <input
                  id="religionsAutoChange"
                  className="checkbox"
                  type="checkbox"
                  checked={autoChange}
                  onChange={e => religionsEditorActions.setAutoChange(e.target.checked)}
                />
                <label htmlFor="religionsAutoChange" className="checkbox-label">
                  <i>{t("dialogs.religionsEditor.autoApplyChanges")}</i>
                </label>
              </span>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
};
