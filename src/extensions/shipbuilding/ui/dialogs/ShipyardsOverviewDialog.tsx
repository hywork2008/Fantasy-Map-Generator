import type React from "react";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  closeDialog,
  Dialog,
  SortableHeader,
  TableDialogLayout,
  useDialogState,
  VirtualTableBody
} from "@/extensions/hostUi";
import {
  type ShipyardOverviewRow,
  useShipyardsOverviewState
} from "@/extensions/shipbuilding/store/shipyardsOverviewState";

type SortField = keyof Pick<
  ShipyardOverviewRow,
  | "burgName"
  | "ownerLabel"
  | "shipClassName"
  | "progressPct"
  | "materialStatus"
  | "strategicMaterialSummary"
  | "procurementStatus"
  | "completedHulls"
  | "portOccupancyLabel"
  | "atSeaCount"
>;

export const ShipyardsOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("ShipyardsOverviewDialog"));
  const rawRows = useShipyardsOverviewState(s => s.rows);
  const onZoom = useShipyardsOverviewState(s => s.onZoom);
  const scrollElementRef = useRef<HTMLDivElement>(null);
  const [sortBy, setSortBy] = useState<SortField>("burgName");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  const toggleSortBy = (field: string) => {
    if (field === sortBy) {
      setSortOrder(order => (order === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field as SortField);
      setSortOrder("desc");
    }
  };

  const rows = useMemo(() => {
    const sorted = [...rawRows].sort((a, b) => {
      const valA = a[sortBy];
      const valB = b[sortBy];
      const cmp = typeof valA === "string" ? valA.localeCompare(valB as string) : (valA as number) - (valB as number);
      return sortOrder === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [rawRows, sortBy, sortOrder]);

  return (
    <Dialog
      isOpen={isOpen}
      title={t("extensions.titles.shipyardsOverview")}
      onClose={() => closeDialog("ShipyardsOverviewDialog")}
      className="fmg-dialog--table"
    >
      <TableDialogLayout bodyRef={scrollElementRef} className="shipyards-overview-dialog">
        {rows.length === 0 ? (
          <div>
            <i>{t("extensions.shipyards.empty")}</i>
          </div>
        ) : (
          <table className="fmg-table states-table">
            <colgroup>
              <col />
              <col />
              <col />
              <col />
              <col />
              <col />
              <col />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                <SortableHeader
                  field="burgName"
                  label={t("extensions.shipyards.shipyard")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                />
                <SortableHeader
                  field="ownerLabel"
                  label={t("extensions.shipyards.owner")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                />
                <SortableHeader
                  field="shipClassName"
                  label={t("extensions.shipyards.building")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                />
                <SortableHeader
                  field="progressPct"
                  label={t("extensions.shipyards.progress")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                />
                <SortableHeader
                  field="materialStatus"
                  label={t("extensions.shipyards.materials")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  tip={t("extensions.shipyards.materialsTip")}
                />
                <SortableHeader
                  field="strategicMaterialSummary"
                  label={t("extensions.shipyards.strategicStock")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  tip={t("extensions.shipyards.eachMaterialShownLocal")}
                />
                <SortableHeader
                  field="procurementStatus"
                  label={t("extensions.shipyards.procurement")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  tip={t("extensions.shipyards.strategicProcurementOrdersCargo")}
                />
                <SortableHeader
                  field="completedHulls"
                  label={t("extensions.shipyards.completedHulls")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                />
                <SortableHeader
                  field="portOccupancyLabel"
                  label={t("extensions.shipyards.portDockedCapacity")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  tip={t("extensions.shipyards.dockedPortCapacitySize")}
                />
                <SortableHeader
                  field="atSeaCount"
                  label={t("extensions.shipyards.atSea")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                  tip={t("extensions.shipyards.hullsOutTradeTraining")}
                />
              </tr>
            </thead>
            <VirtualTableBody
              items={rows}
              scrollElementRef={scrollElementRef}
              renderRow={(row: ShipyardOverviewRow) => (
                <tr
                  key={row.burgId}
                  data-tip={t("extensions.shipyards.clickZoomShipyard")}
                  className="states pointer"
                  onClick={() => onZoom(row.x, row.y)}
                >
                  <td>{row.burgName}</td>
                  <td>{row.ownerLabel}</td>
                  <td>{row.shipClassName}</td>
                  <td className="numeric">{row.progressPct}%</td>
                  <td>{row.materialStatus}</td>
                  <td>{row.strategicMaterialSummary}</td>
                  <td>{row.procurementStatus}</td>
                  <td className="numeric">{row.completedHulls}</td>
                  <td>{row.portOccupancyLabel}</td>
                  <td className="numeric">{row.atSeaCount}</td>
                </tr>
              )}
            />
          </table>
        )}
      </TableDialogLayout>
    </Dialog>
  );
};
