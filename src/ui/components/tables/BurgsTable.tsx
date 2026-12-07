import type React from "react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { zoomIntoBurg } from "@/actions";
import { editBurg } from "@/controllers/burg-editor";
import { burgHighlightOff, burgHighlightOn } from "@/controllers/burg-highlight";
import type { BurgRowData } from "@/controllers/burgs-overview";
import { getBurgGroupLabel } from "@/i18n/generatedNames";
import { showElementLockTip } from "@/services/tooltipService";
import { useExtensionState } from "@/store/extensionState";
import { IconButton } from "@/ui/components/IconButton";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { si } from "@/utils";
import { burgFeatures } from "@/utils/burgFeatures";
import { SortableHeader } from "./SortableHeader";

export interface BurgsTableProps {
  rows: BurgRowData[];
  sortBy: string;
  sortOrder: "asc" | "desc";
  onSort: (field: string) => void;
  onRemoveBurg: (burgId: number) => void;
  onToggleLock: (burgId: number) => void;
  /** When false, the Province column is omitted (Burgs Overview). Default true for embedded editors. */
  showProvinceColumn?: boolean;
  /** When false, the Culture column is omitted (Burgs Overview). Default true for embedded editors. */
  showCultureColumn?: boolean;
}

/**
 * Presentational burgs table shared by the standalone Burgs Overview dialog and the embedded
 * Burgs tab of the State/Province Editor. Row data and sort state are passed as props — the
 * component never reads burgsOverviewState itself — so an embedded caller (scoped to one
 * state/province) never fights the standalone dialog's own filters if both are open at once.
 */
export const BurgsTable: React.FC<BurgsTableProps> = ({
  rows,
  sortBy,
  sortOrder,
  onSort,
  onRemoveBurg,
  onToggleLock,
  showProvinceColumn = true,
  showCultureColumn = true
}) => {
  const { t } = useTranslation();
  const overviewColumns = useExtensionState(state => state.burgOverviewColumns);
  const parentRef = useRef<HTMLDivElement>(null);

  const header = (field: string, label: string, numeric?: boolean, width?: string) => (
    <SortableHeader
      field={field}
      label={label}
      sortBy={sortBy}
      sortOrder={sortOrder}
      onSort={onSort}
      numeric={numeric}
      tip={t("components.burgsTable.clickSort", { labelLower: label.toLowerCase() })}
      style={{ width, minWidth: width }}
    />
  );

  return (
    <div className="table" ref={parentRef} style={{ overflow: "auto" }}>
      <table className="fmg-table">
        <thead style={{ zIndex: 3 }}>
          <tr>
            {header("name", "Burg", false, "14em")}
            {showProvinceColumn && header("province", "Province", false, "7em")}
            {header("state", "State", false, "7.5em")}
            {showCultureColumn && header("culture", "Culture", false, "7.2em")}
            {header("group", "Group", false, "6.5em")}
            {header("population", "Pops", true, "5em")}
            {overviewColumns.map(column => (
              <SortableHeader
                key={column.id}
                field={column.id}
                label={column.label}
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={onSort}
                numeric
                tip={column.tip}
                style={{ width: "4.5em", minWidth: "4.5em" }}
              />
            ))}
            {burgFeatures.map(feature => (
              <SortableHeader
                key={feature.id}
                field={feature.id}
                label={
                  feature.id === "seaPort"
                    ? t("components.burgsTable.sea")
                    : feature.id === "riverPort"
                      ? t("components.burgsTable.riv")
                      : feature.label.slice(0, 3)
                }
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={onSort}
                numeric
                tip={t("components.burgsTable.clickSortPresence", { labelLower: feature.label.toLowerCase() })}
                style={{ width: "1%", paddingInline: "0.25em", textAlign: "center" }}
              />
            ))}
            <th></th>
          </tr>
        </thead>
        <VirtualTableBody
          items={rows}
          scrollElementRef={parentRef}
          renderRow={row => {
            const { b, population, province, stateName, cultureName } = row;
            return (
              <tr
                key={b.i}
                className="states"
                data-id={b.i}
                data-name={b.name}
                data-state={stateName}
                data-province={province}
                data-culture={cultureName}
                data-group={b.group}
                data-population={population}
                onMouseEnter={() => burgHighlightOn(b.i!)}
                onMouseLeave={() => burgHighlightOff()}
              >
                <td>
                  <div className="d-flex">
                    <IconButton
                      data-tip={t("components.burgsTable.clickZoomIntoView")}
                      className="icon-dot-circled pointer"
                      onClick={() => zoomIntoBurg(b.i!)}
                    />
                    <input
                      data-tip={t("components.burgsTable.burgName")}
                      className="burgName"
                      value={b.name ?? ""}
                      disabled
                      readOnly
                    />
                  </div>
                </td>
                {showProvinceColumn && (
                  <td>
                    <input data-tip={t("components.burgsTable.burgProvince")} value={province} disabled readOnly />
                  </td>
                )}
                <td>
                  <input data-tip={t("components.burgsTable.burgState")} value={stateName} disabled readOnly />
                </td>
                {showCultureColumn && (
                  <td>
                    <input
                      data-tip={t("components.burgsTable.dominantCulture")}
                      value={cultureName}
                      disabled
                      readOnly
                    />
                  </td>
                )}
                <td>
                  <input
                    data-tip={t("components.burgsTable.burgGroup")}
                    value={getBurgGroupLabel(b.group)}
                    disabled
                    readOnly
                  />
                </td>
                <td className="numeric">
                  <div className="d-flex">
                    <span data-tip={t("components.burgsTable.burgPopulation")} className="icon-male" />
                    <input
                      data-tip={t("components.burgsTable.burgPopulation")}
                      value={si(population)}
                      disabled
                      readOnly
                    />
                  </div>
                </td>
                {overviewColumns.map(column => (
                  <td key={column.id} className={`numeric ${column.onClick ? "pointer" : ""}`.trim()}>
                    <input
                      data-tip={column.tip}
                      value={column.format(column.getValue(b))}
                      disabled
                      readOnly
                      onClick={column.onClick ? () => column.onClick?.(b) : undefined}
                    />
                  </td>
                ))}
                {burgFeatures.map(feature => (
                  <td key={feature.id} style={{ width: "1%", paddingInline: "0.25em", textAlign: "center" }}>
                    <span
                      data-tip={`${feature.label}: ${b[feature.id] ? "Yes" : "No"}`}
                      role="img"
                      aria-label={`${feature.label}: ${b[feature.id] ? "Yes" : "No"}`}
                      className={`${feature.icon}${b[feature.id] ? "" : " inactive"}`}
                    />
                  </td>
                ))}
                <td>
                  <IconButton
                    data-tip={t("components.burgsTable.editBurg")}
                    className="icon-pencil pointer"
                    onClick={() => editBurg(b.i!)}
                  />
                  <IconButton
                    className={`locks pointer${b.lock ? " icon-lock" : " icon-lock-open inactive"}`}
                    onMouseOver={e => showElementLockTip(e.nativeEvent)}
                    onClick={() => onToggleLock(b.i!)}
                  />
                  <IconButton
                    data-tip={t("components.burgsTable.removeBurg")}
                    className="icon-trash-empty pointer"
                    onClick={() => onRemoveBurg(b.i!)}
                  />
                </td>
              </tr>
            );
          }}
        />
      </table>
    </div>
  );
};
