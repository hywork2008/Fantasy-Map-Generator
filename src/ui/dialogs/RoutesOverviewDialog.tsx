import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { confirmationDialog, downloadFile, getFileName, highlightElement } from "@/controllers/editors";
import { toggleRoutes } from "@/controllers/layers";
import { createRoute, editRoute } from "@/controllers/routes-editor";
import { Routes } from "@/generators/routes-generator";
import { getRouteGroupLabel } from "@/i18n/generatedNames";
import { tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { useDialogState } from "@/store/dialogState";
import { layerIsOn } from "@/store/layerUtils";
import { useMapSetting } from "@/store/mapOptionsState";
import { useRoutesOverviewState } from "@/store/routesOverviewState";
import { IconButton } from "@/ui/components/IconButton";
import { LandConnectionAssessmentReport } from "@/ui/components/LandConnectionAssessmentReport";
import { SortableHeader } from "@/ui/components/tables/SortableHeader";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { rn } from "@/utils";
import { Dialog } from "./Dialog";
import { closeDialog, openConfirm } from "./dialogService";

export const RoutesOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("routesOverview"));
  const { search, sortBy, sortOrder, refreshCounter, setSearch, toggleSortBy, refresh } = useRoutesOverviewState();
  const distanceUnit = useMapSetting("distanceUnit");

  const { filteredRoutes, averageLength } = useMemo(() => {
    void refreshCounter;
    let routes = worldContext.pack?.routes || [];

    const searchText = search.toLowerCase().trim();
    if (searchText) {
      routes = routes.filter(route => {
        const name = (route.name || "").toLowerCase();
        const group = (route.group || "").toLowerCase();
        return name.includes(searchText) || group.includes(searchText);
      });
    }

    // pre-calculate lengths and names
    routes.forEach(route => {
      route.name = route.name || Routes.generateName(route);
      route.length = route.length || Routes.getLength(route.i);
    });

    // sort
    routes = [...routes].sort((a, b) => {
      let valA: string | number = a[sortBy as keyof typeof a] as string | number;
      let valB: string | number = b[sortBy as keyof typeof b] as string | number;

      if (sortBy === "name" || sortBy === "group") {
        valA = String(valA || "").toLowerCase();
        valB = String(valB || "").toLowerCase();
      } else if (sortBy === "length") {
        valA = Number(valA || 0);
        valB = Number(valB || 0);
      }

      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });

    const averageLength =
      rn(routes.length > 0 ? routes.map(r => r.length || 0).reduce((a, b) => a + b, 0) / routes.length : 0) || 0;

    return { filteredRoutes: routes, averageLength };
  }, [search, sortBy, sortOrder, refreshCounter]);

  const handleCreateNew = () => createRoute();

  const handleExport = () => {
    let data = "Id,Route,Group,Length\n";
    filteredRoutes.forEach(route => {
      const length = `${rn((route.length || 0) * worldContext.distanceScale)} ${distanceUnit}`;
      data += `${[route.i, route.name, route.group, length].join(",")}\n`;
    });
    downloadFile(data, `${getFileName("Routes")}.csv`);
  };

  const handleLockAll = () => {
    const allLocked = worldContext.pack.routes.every(route => route.lock);
    worldContext.pack.routes.forEach(route => {
      route.lock = !allLocked;
    });
    refresh();
  };

  const handleRemoveAll = () => {
    const toRemove = worldContext.pack.routes.filter(route => !route.lock);
    if (!toRemove.length) {
      if (!worldContext.pack.routes.length) {
        tip(t("messages.routesOverviewDialog.thereNoRoutesRemove"), false, "error");
      } else {
        tip(t("messages.routesOverviewDialog.allRoutesLockedUnlock"), false, "error");
      }
      return;
    }

    const lockedCount = worldContext.pack.routes.length - toRemove.length;
    openConfirm(
      lockedCount > 0
        ? t("messages.routesOverviewDialog.removeAllUnlockedRoutes", { length: toRemove.length, lockedCount })
        : t("messages.routesOverviewDialog.sureWantRemoveAll"),
      {
        title:
          lockedCount > 0
            ? t("messages.routesOverviewDialog.removeUnlockedRoutes")
            : t("messages.routesOverviewDialog.removeAllRoutes"),
        confirm: t("common.remove"),
        onConfirm: () => {
          const routesToRemove = worldContext.pack.routes.filter(route => !route.lock);
          if (!routesToRemove.length) {
            if (!worldContext.pack.routes.length) {
              tip(t("messages.routesOverviewDialog.thereNoRoutesRemove"), false, "error");
            } else {
              tip(t("messages.routesOverviewDialog.allRoutesNowLocked"), false, "error");
            }
            return;
          }
          for (const route of routesToRemove) {
            Routes.remove(route);
          }
          worldContext.pack.cells.routes = Routes.buildLinks(worldContext.pack.routes);
          refresh();
        }
      }
    );
  };

  const routeHighlightOn = (routeId: number) => {
    if (!layerIsOn("toggleRoutes")) toggleRoutes();
    view.routes
      .select(`#route${routeId}`)
      .attr("stroke", "red")
      .attr("stroke-width", 2)
      .attr("stroke-dasharray", "none");
  };

  const routeHighlightOff = (routeId: number) => {
    view.routes
      .select(`#route${routeId}`)
      .attr("stroke", null)
      .attr("stroke-width", null)
      .attr("stroke-dasharray", null);
  };

  const handleZoomToRoute = (routeId: number) => {
    const route = view.routes.select(`#route${routeId}`).node() as Element;
    highlightElement(route, 3);
  };

  const handleOpenEditor = (routeId: number) => {
    editRoute(`route${routeId}`);
  };

  const handleToggleLock = (routeId: number) => {
    const route = worldContext.pack.routes.find(r => r.i === routeId);
    if (route) {
      route.lock = !route.lock;
      refresh();
    }
  };

  const handleRemoveRoute = (routeId: number) => {
    confirmationDialog({
      title: t("messages.routesOverviewDialog.removeRoute"),
      message: t("messages.routesOverviewDialog.sureWantRemoveRoute"),
      confirm: t("common.remove"),
      onConfirm: () => {
        const route = worldContext.pack.routes.find(r => r.i === routeId);
        if (route) {
          Routes.remove(route);
          refresh();
        }
      }
    });
  };

  const allLocked = worldContext.pack?.routes?.length > 0 && worldContext.pack.routes.every(r => r.lock);

  const parentRef = React.useRef<HTMLDivElement>(null);

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.routesOverview")}
      onClose={() => closeDialog("routesOverview")}
      className="fmg-dialog--table"
    >
      <div id="routesOverviewContainer">
        <LandConnectionAssessmentReport />
        <div ref={parentRef} id="routesBody" className="table">
          <table className="fmg-table">
            <thead>
              <tr id="routesHeader">
                <SortableHeader
                  field="name"
                  label={t("dialogs.routesOverview.route")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  tip={t("dialogs.routesOverview.clickSortRouteName")}
                />
                <SortableHeader
                  field="group"
                  label={t("dialogs.routesOverview.group")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  tip={t("dialogs.routesOverview.clickSortRouteGroup")}
                />
                <SortableHeader
                  field="length"
                  label={t("dialogs.routesOverview.length")}
                  sortBy={sortBy}
                  sortOrder={sortOrder}
                  onSort={toggleSortBy}
                  numeric
                  tip={t("dialogs.routesOverview.clickSortRouteLength")}
                />
                <th></th>
              </tr>
            </thead>
            <VirtualTableBody
              items={filteredRoutes}
              scrollElementRef={parentRef}
              renderRow={route => {
                if (!route.points || route.points.length < 2) return null;
                const lengthStr = `${rn((route.length || 0) * worldContext.distanceScale)} ${distanceUnit}`;
                return (
                  <tr
                    key={route.i}
                    className="states"
                    data-id={route.i}
                    onMouseEnter={() => routeHighlightOn(route.i)}
                    onMouseLeave={() => routeHighlightOff(route.i)}
                  >
                    <td>
                      <div className="d-flex">
                        <IconButton
                          data-tip={t("dialogs.routesOverview.locateRoute")}
                          className="icon-target pointer"
                          onClick={() => handleZoomToRoute(route.i)}
                        />
                        <div data-tip={t("dialogs.routesOverview.routeName")}>{route.name}</div>
                      </div>
                    </td>
                    <td>
                      <div data-tip={t("dialogs.routesOverview.routeGroup")}>{getRouteGroupLabel(route.group)}</div>
                    </td>
                    <td className="numeric">
                      <div data-tip={t("dialogs.routesOverview.routeLength")}>{lengthStr}</div>
                    </td>
                    <td>
                      <div className="d-flex">
                        <IconButton
                          data-tip={t("dialogs.routesOverview.editRoute")}
                          className="icon-pencil pointer"
                          onClick={() => handleOpenEditor(route.i)}
                        />
                        <IconButton
                          className={`locks pointer ${route.lock ? "icon-lock" : "icon-lock-open inactive"}`}
                          data-tip={t("dialogs.routesOverview.toggleLockStatus")}
                          onClick={() => handleToggleLock(route.i)}
                        />
                        <IconButton
                          data-tip={t("dialogs.routesOverview.removeRoute")}
                          className="icon-trash-empty pointer"
                          onClick={() => handleRemoveRoute(route.i)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              }}
            />
          </table>
        </div>
        <div id="routesTotal" className="totalLine">
          <div data-tip={t("dialogs.routesOverview.routesNumber")}>
            {t("dialogs.routesOverview.routes")}
            <span id="routesFooterNumber">{`${filteredRoutes.length} of ${worldContext.pack?.routes?.length || 0}`}</span>
          </div>
          <div data-tip={t("dialogs.routesOverview.averageLength")}>
            {t("dialogs.routesOverview.averageLength2")}
            <span id="routesFooterLength">{`${averageLength * worldContext.distanceScale} ${distanceUnit}`}</span>
          </div>
        </div>
        <div id="routesFooter" className="footer">
          <button
            type="button"
            id="routesOverviewRefresh"
            data-tip={t("dialogs.routesOverview.refreshEditor")}
            className="icon-cw"
            onClick={refresh}
          />
          <button
            type="button"
            id="routesCreateNew"
            data-tip={t("dialogs.routesOverview.createNewRouteSelecting")}
            className="icon-map-pin"
            onClick={handleCreateNew}
          />
          <button
            type="button"
            id="routesExport"
            data-tip={t("dialogs.routesOverview.saveRoutesRelatedData")}
            className="icon-download"
            onClick={handleExport}
          />
          <button
            type="button"
            id="routesLockAll"
            data-tip={t("dialogs.routesOverview.lockUnlockAllRoutes")}
            className={allLocked ? "icon-lock" : "icon-lock-open"}
            onClick={handleLockAll}
          />
          <button
            type="button"
            id="routesRemoveAll"
            data-tip={t("dialogs.routesOverview.removeAllUnlockedRoutes")}
            className="icon-trash"
            onClick={handleRemoveAll}
          />
          <label htmlFor="routesSearch" data-tip={t("dialogs.routesOverview.filterNameGroup")}>
            {t("dialogs.routesOverview.search")}{" "}
            <input id="routesSearch" type="search" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
        </div>
      </div>
    </Dialog>
  );
};
