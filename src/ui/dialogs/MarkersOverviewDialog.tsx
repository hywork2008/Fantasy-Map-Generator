import type React from "react";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { editMarker } from "@/controllers/markers-editor";
import {
  exportMarkers,
  markerHighlightById,
  markerInvertLock,
  markerInvertPin,
  markerToggleLock,
  markerTogglePin,
  markerZoomTo,
  removeAllUnlockedMarkers,
  removeMarkerById
} from "@/controllers/markers-overview";
import { configMarkersGeneration } from "@/controllers/tools";
import { Markers } from "@/generators/markers-generator";
import { showElementLockTip } from "@/services/tooltipService";
import { useDialogState } from "@/store/dialogState";
import { useMarkersOverviewState } from "@/store/markersOverviewState";
import { IconButton } from "@/ui/components/IconButton";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { Dialog } from "./Dialog";
import { closeDialog, openConfirm } from "./dialogService";

export const MarkersOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("markersOverview"));
  const {
    searchText,
    addedMarkerIcon,
    typeMenuOpen,
    refreshCounter,
    setSearchText,
    setAddedMarkerType,
    setTypeMenuOpen,
    refresh
  } = useMarkersOverviewState();
  const menuRef = useRef<HTMLDivElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);

  const markerTypes = useMemo(() => [{ type: "empty", icon: "❓" }, ...Markers.getConfig()], []);

  const filteredMarkers = useMemo(() => {
    void refreshCounter;
    let markers = worldContext.pack?.markers ?? [];
    if (searchText) {
      const lower = searchText.toLowerCase();
      markers = markers.filter(m => (m.type ?? "").toLowerCase().includes(lower));
    }
    return markers;
  }, [refreshCounter, searchText]);

  function handlePinClick(i: number): void {
    markerTogglePin(i);
    refresh();
  }

  function handleLockClick(i: number): void {
    markerToggleLock(i);
    refresh();
  }

  function handleRemove(i: number): void {
    openConfirm(t("messages.markersOverviewDialog.sureWantRemoveMarker"), {
      title: t("messages.markersOverviewDialog.removeMarker"),
      confirm: t("common.remove"),
      onConfirm: () => {
        removeMarkerById(i);
        refresh();
      }
    });
  }

  function handleRemoveAll(): void {
    openConfirm(t("messages.markersOverviewDialog.sureWantRemoveAll"), {
      title: t("messages.markersOverviewDialog.removeAllMarkers"),
      confirm: t("messages.markersOverviewDialog.removeAll"),
      onConfirm: () => {
        removeAllUnlockedMarkers();
        refresh();
      }
    });
  }

  function handleInvertPin(): void {
    markerInvertPin();
    refresh();
  }

  function handleInvertLock(): void {
    markerInvertLock();
    refresh();
  }

  function handleAddMarkerMode(): void {
    document.dispatchEvent(new CustomEvent("react-tool-action", { detail: { action: "addMarker" } }));
  }

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.markersOverview")}
      onClose={() => closeDialog("markersOverview")}
      className="fmg-dialog--table"
    >
      <div id="markersOverviewContainer">
        <div ref={parentRef} id="markersBody" className="table">
          <table className="fmg-table">
            <thead>
              <tr id="markersHeader">
                <th
                  data-tip={t("dialogs.markersOverview.clickSortMarkerType")}
                  className="sortable alphabetically"
                  data-sortby="type"
                >
                  {t("dialogs.markersOverview.type")}
                </th>
                <th
                  className="icon-pin pointer"
                  data-tip={t("dialogs.markersOverview.clickInvertPinState")}
                  onClick={handleInvertPin}
                />
                <th
                  className="icon-lock pointer"
                  data-tip={t("dialogs.markersOverview.clickInvertLockState")}
                  onClick={handleInvertLock}
                />
                <th></th>
              </tr>
            </thead>
            <VirtualTableBody
              items={filteredMarkers}
              scrollElementRef={parentRef}
              renderRow={({ i, type, icon, pinned, lock }) => (
                <tr key={i} className="states" data-i={i} data-type={type}>
                  <td className="d-flex">
                    {icon.startsWith("http") || icon.startsWith("data:image") ? (
                      <img
                        src={icon}
                        data-tip={t("dialogs.markersOverview.markerIcon")}
                        alt={t("dialogs.markersOverview.markerIcon2")}
                      />
                    ) : (
                      <span data-tip={t("dialogs.markersOverview.markerIcon")}>{icon}</span>
                    )}
                    <div data-tip={t("dialogs.markersOverview.markerType")}>{type}</div>
                  </td>
                  <td>
                    <IconButton
                      className={`icon-pin pointer${pinned ? "" : " inactive"}`}
                      data-tip={t("dialogs.markersOverview.pinMarkerDisplayOnly")}
                      onClick={() => handlePinClick(i)}
                    />
                  </td>
                  <td>
                    <IconButton
                      className={`locks pointer${lock ? " icon-lock" : " icon-lock-open inactive"}`}
                      onMouseOver={e => showElementLockTip(e.nativeEvent)}
                      onClick={() => handleLockClick(i)}
                    />
                  </td>
                  <td>
                    <IconButton
                      className="icon-target pointer"
                      data-tip={t("dialogs.markersOverview.locateMarker")}
                      onClick={() => markerHighlightById(i)}
                    />
                    <IconButton
                      className="icon-pencil pointer"
                      data-tip={t("dialogs.markersOverview.editMarker")}
                      onClick={() => {
                        markerZoomTo(i);
                        editMarker(i);
                      }}
                    />
                    <IconButton
                      data-tip={t("dialogs.markersOverview.removeMarker")}
                      className="icon-trash-empty pointer"
                      onClick={() => handleRemove(i)}
                    />
                  </td>
                </tr>
              )}
            />
          </table>
        </div>

        <div id="markersSearchRow">
          <label htmlFor="markersSearch" data-tip={t("dialogs.markersOverview.filterType")}>
            {t("dialogs.markersOverview.search")}{" "}
            <input id="markersSearch" type="search" value={searchText} onChange={e => setSearchText(e.target.value)} />
          </label>
        </div>

        <div id="markersTotal" className="totalLine">
          <div data-tip={t("dialogs.markersOverview.markersNumber")}>
            {t("dialogs.markersOverview.markers")} {filteredMarkers.length} of {worldContext.pack?.markers?.length ?? 0}
          </div>
        </div>

        <div id="markersFooter" className="footer">
          <button
            type="button"
            data-tip={t("dialogs.markersOverview.refreshOverviewScreen")}
            className="icon-cw"
            onClick={refresh}
          />
          <span id="markerTypeSelectorWrapper" className="d-inline-block">
            <button
              type="button"
              data-tip={t("dialogs.markersOverview.selectMarkerTypeNewly")}
              onClick={() => setTypeMenuOpen(!typeMenuOpen)}
            >
              {addedMarkerIcon}
            </button>
            {typeMenuOpen && (
              <div ref={menuRef} id="markerTypeSelectMenu" className="visible">
                {markerTypes.map(({ icon, type }) => (
                  <button key={type} type="button" className="d-block" onClick={() => setAddedMarkerType(type, icon)}>
                    {icon} {type}
                  </button>
                ))}
              </div>
            )}
          </span>
          <button
            type="button"
            data-tip={t("dialogs.markersOverview.addNewMarkerHold")}
            className="icon-plus"
            onClick={handleAddMarkerMode}
          />
          <button
            type="button"
            data-tip={t("dialogs.markersOverview.configMarkersGenerationOptions")}
            className="icon-cog"
            onClick={configMarkersGeneration}
          />
          <button
            type="button"
            data-tip={t("dialogs.markersOverview.removeAllUnlockedMarkers")}
            className="icon-trash"
            onClick={handleRemoveAll}
          />
          <button
            type="button"
            data-tip={t("dialogs.markersOverview.saveMarkersDataText")}
            className="icon-download"
            onClick={exportMarkers}
          />
        </div>
      </div>
    </Dialog>
  );
};
