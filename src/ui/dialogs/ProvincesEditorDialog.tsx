import type React from "react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { provincesEditorActions, sortProvinceRows } from "@/controllers/provinces-editor";
import { setProvincesEditorState, useProvincesEditorState } from "@/store/provincesEditorState";
import { ProvincesTable } from "@/ui/components/tables/ProvincesTable";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const ProvincesEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const {
    isOpen,
    selectedProvinceId,
    filterState,
    isPercentageMode,
    sortBy,
    sortDirection,
    customization,
    brushSize,
    provinces,
    stateOptions,
    totalBurgs,
    totalArea,
    totalPopulation
  } = useProvincesEditorState();

  const sortedProvinces = useMemo(
    () => sortProvinceRows(provinces, sortBy, sortDirection),
    [provinces, sortBy, sortDirection]
  );

  if (!isOpen) return null;

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.provincesEditor")}
      onClose={() => closeDialog("provincesEditor")}
      className="fmg-dialog--table"
    >
      <div id="provincesEditorContainer">
        <ProvincesTable
          provinces={sortedProvinces}
          selectedProvinceId={selectedProvinceId}
          onSelectProvince={id => setProvincesEditorState({ selectedProvinceId: id })}
          sortBy={sortBy}
          sortDirection={sortDirection}
          onSort={provincesEditorActions.changeSort}
          isPercentageMode={isPercentageMode}
          totalArea={totalArea}
          totalPopulation={totalPopulation}
          totalBurgs={totalBurgs}
          customization={customization}
        />

        <div id="provincesFooter" className="footer">
          {customization === 11 ? null : (
            <>
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.refreshEditor")}
                className="icon-cw"
                onClick={provincesEditorActions.changeFilter.bind(null, filterState)}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.editProvincesStyleStyle")}
                className="icon-adjust"
                onClick={provincesEditorActions.editStyle}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.recolorListedProvincesBased")}
                className="icon-paint-roller"
                onClick={provincesEditorActions.recolorProvinces}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.togglePercentageAbsoluteValues")}
                className={`icon-percent ${isPercentageMode ? "pressed" : ""}`}
                onClick={provincesEditorActions.togglePercentageMode}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.showProvincesChart")}
                className="icon-chart-area"
                onClick={provincesEditorActions.showChart}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.toggleProvinceLabelsChange")}
                className="icon-font"
                onClick={provincesEditorActions.toggleLabels}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.saveProvincesRelatedData")}
                className="icon-download"
                onClick={provincesEditorActions.downloadProvincesData}
              />
            </>
          )}

          <button
            type="button"
            data-tip={t("dialogs.provincesEditor.manuallyReAssignProvinces")}
            className={`icon-brush ${customization === 11 ? "pressed" : ""}`}
            onClick={provincesEditorActions.enterProvincesManualAssignment}
            style={{ display: customization === 11 ? "none" : "inline-block" }}
          />

          <div id="provincesManuallyButtons" style={{ display: customization === 11 ? "inline-block" : "none" }}>
            <div data-tip={t("dialogs.provincesEditor.changeBrushSizeShortcut")} className="d-inline-block">
              {t("dialogs.provincesEditor.brushSize")}
              <input
                type="range"
                id="provincesBrush"
                min={1}
                max={100}
                value={brushSize}
                onChange={e => provincesEditorActions.changeBrushSize(e.target.valueAsNumber)}
              />
            </div>
            <button
              type="button"
              data-tip={t("dialogs.provincesEditor.applyAssignment")}
              className="icon-check"
              onClick={provincesEditorActions.applyProvincesManualAssignment}
            />
            <button
              type="button"
              data-tip={t("dialogs.provincesEditor.cancelAssignment")}
              className="icon-cancel"
              onClick={provincesEditorActions.exitProvincesManualAssignment}
            />
          </div>

          {customization === 11 ? null : (
            <>
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.releaseAllProvincesMake")}
                className="icon-flag"
                onClick={provincesEditorActions.triggerProvincesRelease}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.addNewProvinceHold")}
                className={`icon-plus ${customization === 12 ? "pressed" : ""}`}
                onClick={provincesEditorActions.enterAddProvinceMode}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.mergeSeveralProvincesInto")}
                className="icon-layer-group"
                onClick={provincesEditorActions.openProvinceMergeDialog}
              />
              <button
                type="button"
                data-tip={t("dialogs.provincesEditor.removeAllProvincesStates")}
                className="icon-trash"
                onClick={provincesEditorActions.removeAllProvinces}
              />
              <span>{t("dialogs.provincesEditor.state")} </span>
              <select
                id="provincesFilterState"
                value={filterState}
                onChange={e => provincesEditorActions.changeFilter(parseInt(e.target.value, 10))}
              >
                {stateOptions.map(opt => (
                  <option key={opt.i} value={opt.i}>
                    {opt.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
};
