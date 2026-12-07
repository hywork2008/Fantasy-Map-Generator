import type React from "react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { provincesEditorActions, selectProvinceOnLineClick } from "@/controllers/provinces-editor";
import { getProvinceFormNameLabel } from "@/i18n/generatedNames";
import type { ProvinceRowData } from "@/store/provincesEditorState";
import { FillBox } from "@/ui/components/FillBox";
import { IconButton } from "@/ui/components/IconButton";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { getAreaUnit } from "@/ui/helpers/domUtils";
import { rn, si } from "@/utils";
import { SortableHeader } from "./SortableHeader";

export interface ProvincesTableProps {
  provinces: ProvinceRowData[];
  selectedProvinceId?: number | null;
  onSelectProvince?: (id: number) => void;
  sortBy: string;
  sortDirection: number;
  onSort: (field: string) => void;
  isPercentageMode: boolean;
  totalArea: number;
  totalPopulation: number;
  totalBurgs: number;
  /** Manual-reassignment customization mode of the standalone Provinces Editor (0 = normal). Embedded usage stays 0. */
  customization?: number;
  /** Hide the "State" column — every row already belongs to the same state when embedded in a State Editor. */
  hideStateColumn?: boolean;
}

/**
 * Presentational provinces table shared by the standalone Provinces Editor dialog and the
 * embedded Provinces tab of the State Editor. Row data and sort state are passed as props —
 * the component never reads provincesEditorState itself — so an embedded caller (scoped to one
 * state) never fights the standalone dialog's own filter/sort if both happen to be open at once.
 */
export const ProvincesTable: React.FC<ProvincesTableProps> = ({
  provinces,
  sortBy,
  sortDirection,
  onSort,
  isPercentageMode,
  totalArea,
  totalPopulation,
  totalBurgs,
  customization = 0,
  hideStateColumn = false,
  selectedProvinceId: controlledSelectedProvinceId,
  onSelectProvince
}) => {
  const { t } = useTranslation();
  const parentRef = useRef<HTMLDivElement>(null);
  const [localSelectedProvinceId, setSelectedProvinceId] = useState<number | null>(null);

  const selectedProvinceId =
    controlledSelectedProvinceId === undefined ? localSelectedProvinceId : controlledSelectedProvinceId;

  const unit = getAreaUnit();
  const showExtraColumns = customization !== 11;
  const sortOrder = sortDirection === 1 ? "asc" : "desc";

  return (
    <>
      <div
        className="table"
        data-type={isPercentageMode ? "percentage" : "absolute"}
        ref={parentRef}
        style={{ overflow: "auto" }}
      >
        <table className="fmg-table">
          <thead style={{ zIndex: 3 }}>
            <tr>
              <SortableHeader
                field="name"
                label={t("components.provincesTable.province")}
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={onSort}
                tip={t("components.provincesTable.clickSortProvinceName")}
              />
              {showExtraColumns && (
                <>
                  <SortableHeader
                    field="form"
                    label={t("components.provincesTable.form")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={onSort}
                    tip={t("components.provincesTable.clickSortProvinceForm")}
                  />
                  <SortableHeader
                    field="capital"
                    label={t("components.provincesTable.capital")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={onSort}
                    tip={t("components.provincesTable.clickSortProvinceCapital")}
                  />
                </>
              )}
              {!hideStateColumn && (
                <SortableHeader
                  field="state"
                  label={t("components.provincesTable.state")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={onSort}
                  tip={t("components.provincesTable.clickSortProvinceOwner")}
                />
              )}
              {showExtraColumns && (
                <>
                  <SortableHeader
                    field="burgs"
                    label={t("components.provincesTable.burgs")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={onSort}
                    numeric
                    tip={t("components.provincesTable.clickSortProvinceBurgs")}
                  />
                  <SortableHeader
                    field="area"
                    label={t("components.provincesTable.area")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={onSort}
                    numeric
                    tip={t("components.provincesTable.clickSortProvinceArea")}
                  />
                  <SortableHeader
                    field="population"
                    label={t("components.provincesTable.population")}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={onSort}
                    numeric
                    tip={t("components.provincesTable.clickSortProvincePopulation")}
                  />
                </>
              )}
              {showExtraColumns && <th></th>}
            </tr>
          </thead>
          <VirtualTableBody
            items={provinces}
            scrollElementRef={parentRef}
            scrollToIndex={
              controlledSelectedProvinceId == null
                ? undefined
                : provinces.findIndex(province => province.i === controlledSelectedProvinceId)
            }
            renderRow={p => {
              const populationTip = `Total population: ${si(p.population)}; Rural population: ${si(p.rural)}; Urban population: ${si(p.urban)}`;
              const areaText = isPercentageMode
                ? `${totalArea > 0 ? rn((p.area / totalArea) * 100) : 0}%`
                : `${si(p.area)} ${unit}`;
              const popText = isPercentageMode
                ? `${totalPopulation > 0 ? rn((p.population / totalPopulation) * 100) : 0}%`
                : si(p.population);
              const burgsText = isPercentageMode
                ? `${totalBurgs > 0 ? rn((p.burgCount / totalBurgs) * 100) : 0}%`
                : p.burgCount;

              return (
                <tr
                  key={p.i}
                  className={`states${selectedProvinceId === p.i ? " selected" : ""}`}
                  data-id={p.i}
                  aria-selected={selectedProvinceId === p.i}
                  onClickCapture={() => {
                    setSelectedProvinceId(p.i);
                    onSelectProvince?.(p.i);
                  }}
                  onClick={() => selectProvinceOnLineClick(p.i)}
                  onMouseEnter={() => provincesEditorActions.provinceHighlightOn(p.i)}
                  onMouseLeave={() => provincesEditorActions.provinceHighlightOff(null)}
                  style={{ pointerEvents: customization ? "none" : "all" }}
                >
                  <td className="d-flex">
                    <FillBox fill={p.color} onClick={() => provincesEditorActions.changeFill(p.i)} />
                    <input
                      data-tip={t("components.provincesTable.provinceNameClickChange")}
                      className="name pointer"
                      value={p.name}
                      readOnly
                      onClick={() => provincesEditorActions.editProvinceName(p.i)}
                    />
                    {showExtraColumns && (
                      <svg
                        data-tip={t("components.provincesTable.clickShowEditProvince")}
                        className="coaIcon pointer"
                        viewBox="0 0 200 200"
                        onClick={() => provincesEditorActions.editEmblem(p.i)}
                        aria-label={t("components.provincesTable.provinceEmblem")}
                        role="img"
                      >
                        <title>
                          {p.name} {t("components.provincesTable.emblem")}
                        </title>
                        <use href={`#provinceCOA${p.i}`} />
                      </svg>
                    )}
                  </td>
                  {showExtraColumns && (
                    <>
                      <td>
                        <input
                          data-tip={t("components.provincesTable.provinceFormNameClick")}
                          className="name pointer"
                          value={getProvinceFormNameLabel(p.formName)}
                          readOnly
                          onClick={() => provincesEditorActions.editProvinceName(p.i)}
                        />
                      </td>
                      <td>
                        <div className="d-flex">
                          <IconButton
                            data-tip={t("components.provincesTable.provinceCapitalClickZoom")}
                            className={`icon-star-empty pointer ${p.capitalId ? "" : "placeholder"}`}
                            onClick={() => p.capitalId && provincesEditorActions.capitalZoomIn(p.i)}
                          />
                          <select
                            data-tip={t("components.provincesTable.provinceCapitalClickSelect")}
                            className={`cultureBase ${p.burgCount ? "" : "placeholder"}`}
                            value={p.capitalId}
                            onChange={e => provincesEditorActions.changeCapital(p.i, e.target.value)}
                          >
                            {p.burgsData.map(b => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                    </>
                  )}
                  {!hideStateColumn && (
                    <td>
                      <input
                        data-tip={t("components.provincesTable.provinceOwner")}
                        className="provinceOwner"
                        value={p.stateName}
                        disabled
                      />
                    </td>
                  )}
                  {showExtraColumns && (
                    <>
                      <td className="numeric">
                        <div className="d-flex">
                          <IconButton
                            data-tip={t("components.provincesTable.clickOverviewProvinceBurgs")}
                            className="pointer"
                            onClick={() => provincesEditorActions.overviewBurgs(p.stateId)}
                          />
                          <div data-tip={t("components.provincesTable.burgsCount")} className="provinceBurgs">
                            {burgsText}
                          </div>
                        </div>
                      </td>
                      <td className="numeric">
                        <div className="d-flex">
                          <span data-tip={t("components.provincesTable.provinceArea")} className="icon-map-o" />
                          <div data-tip={t("components.provincesTable.provinceArea")} className="biomeArea">
                            {areaText}
                          </div>
                        </div>
                      </td>
                      <td className="numeric pointer" onClick={() => provincesEditorActions.changePopulation(p.i)}>
                        <div className="d-flex">
                          <span data-tip={populationTip} className="icon-male" />
                          <div data-tip={populationTip} className="culturePopulation">
                            {popText}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="d-flex">
                          <IconButton
                            data-tip={t("components.provincesTable.declareProvinceIndependenceTurn")}
                            className={`icon-flag-empty ${p.isSeparable ? "" : "placeholder"} pointer`}
                            onClick={() => p.isSeparable && provincesEditorActions.triggerIndependencePrompts(p.i)}
                          />
                          <IconButton
                            data-tip={t("components.provincesTable.locateProvince")}
                            className="icon-target pointer"
                            onClick={() => provincesEditorActions.highlightElement(p.i)}
                          />
                          <IconButton
                            data-tip={t("components.provincesTable.toggleProvinceFocus")}
                            className={`icon-pin ${p.isFocused ? "" : "inactive"} pointer`}
                            onClick={() => provincesEditorActions.toggleFog(p.i)}
                          />
                          <IconButton
                            data-tip={t("components.provincesTable.lockProvince")}
                            className={`icon-lock${p.isLocked ? "" : "-open"} pointer`}
                            onClick={() => provincesEditorActions.updateLockStatus(p.i)}
                          />
                          <IconButton
                            data-tip={t("components.provincesTable.editProvince")}
                            className="icon-pencil pointer"
                            onClick={() => provincesEditorActions.openProvinceEditor(p.i)}
                          />
                          <IconButton
                            data-tip={t("components.provincesTable.removeProvince")}
                            className="icon-trash-empty pointer"
                            onClick={() => provincesEditorActions.removeProvince(p.i)}
                          />
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              );
            }}
          />
        </table>
      </div>

      {showExtraColumns && (
        <div className="totalLine" style={{ display: customization === 11 ? "none" : "block" }}>
          <div data-tip={t("components.provincesTable.provincesDisplayed")}>
            {t("components.provincesTable.provinces")}
            <span>{provinces.length}</span>
          </div>
          <div data-tip={t("components.provincesTable.totalBurgsNumber")}>
            {t("components.provincesTable.burgs2")}
            <span>{totalBurgs}</span>
          </div>
          <div data-tip={t("components.provincesTable.averageArea")}>
            {t("components.provincesTable.meanArea")}
            <span>{provinces.length ? si(totalArea / provinces.length) + unit : `0${unit}`}</span>
          </div>
          <div data-tip={t("components.provincesTable.averagePopulation")}>
            {t("components.provincesTable.meanPopulation")}
            <span>{provinces.length ? si(totalPopulation / provinces.length) : 0}</span>
          </div>
        </div>
      )}
    </>
  );
};
