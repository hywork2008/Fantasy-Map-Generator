import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  handleMapContextMenu,
  setDistanceFromHere,
  setDistanceToHere,
  triggerOpenCampaignView,
  triggerOpenCityEditor,
  triggerOpenProvincesEditor,
  triggerOpenRegionEditor,
  triggerOpenRegionRosterBulkCreate
} from "@/controllers/mapContextMenu";
import { useExtensionState } from "@/store/extensionState";
import { closeMapContextMenu, useMapContextMenuState } from "@/store/mapContextMenuState";
import "./mapContextMenu.css";

const MENU_MARGIN = 8;
const MENU_OFFSET = 2;

export function MapContextMenu() {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const {
    isOpen,
    clientX,
    clientY,
    mapX,
    mapY,
    distanceFrom,
    targetBurgId,
    targetBurgName,
    targetProvinceId,
    targetProvinceName,
    targetStateId,
    targetStateName,
    targetTerritoryOrgId,
    targetTerritoryName,
    borderNeighborStates
  } = useMapContextMenuState();
  const isCharactersEnabled = useExtensionState(state => Boolean(state.enabledExtensions.characters));

  useEffect(() => {
    const map = document.getElementById("map");
    if (!map) return;
    map.addEventListener("contextmenu", handleMapContextMenu);
    return () => map.removeEventListener("contextmenu", handleMapContextMenu);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMapContextMenu();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node | null)) return;
      closeMapContextMenu();
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("fmg:zoom-level-changed", closeMapContextMenu);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("fmg:zoom-level-changed", closeMapContextMenu);
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!isOpen || !menu) return;
    menu.style.left = "0px";
    menu.style.top = "0px";
    const rect = menu.getBoundingClientRect();
    const left = Math.min(Math.max(clientX + MENU_OFFSET, MENU_MARGIN), window.innerWidth - rect.width - MENU_MARGIN);
    const top = Math.min(Math.max(clientY + MENU_OFFSET, MENU_MARGIN), window.innerHeight - rect.height - MENU_MARGIN);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }, [isOpen, clientX, clientY]);

  const onOpenCityEditor = useCallback(() => {
    if (targetBurgId) {
      triggerOpenCityEditor(targetBurgId);
    }
  }, [targetBurgId]);

  const onOpenProvincesEditor = useCallback(() => {
    if (targetProvinceId) triggerOpenProvincesEditor(targetProvinceId);
  }, [targetProvinceId]);

  const onOpenRegionEditor = useCallback(() => {
    if (targetProvinceId) {
      triggerOpenRegionEditor(targetProvinceId);
    }
  }, [targetProvinceId]);

  const onOpenCampaignView = useCallback(() => {
    triggerOpenCampaignView(mapX, mapY);
  }, [mapX, mapY]);

  const onFromHere = useCallback(() => {
    setDistanceFromHere(mapX, mapY);
  }, [mapX, mapY]);

  const onToHere = useCallback(() => {
    setDistanceToHere(mapX, mapY);
  }, [mapX, mapY]);

  const onOpenRegionRosterBulkCreate = useCallback(() => {
    triggerOpenRegionRosterBulkCreate();
  }, []);

  if (!isOpen) return null;

  const fromLabel = targetBurgName
    ? t("mapContextMenu.distanceFromBurg", { name: targetBurgName })
    : t("mapContextMenu.distanceFromHere");
  const toLabel = targetBurgName
    ? t("mapContextMenu.distanceToBurg", { name: targetBurgName })
    : t("mapContextMenu.distanceToHere");

  const regionEditorLabel = targetProvinceName
    ? t("mapContextMenu.openRegionEditorWithProvince", { name: targetProvinceName })
    : t("mapContextMenu.openRegionEditor");

  const showRegionRosterBulkCreate =
    isCharactersEnabled && Boolean(targetTerritoryOrgId) && targetStateId !== null && targetStateId > 0;
  const territoryLabel = targetTerritoryName || targetStateName || "";
  const knownRelations = new Set([
    "Ally",
    "Friendly",
    "Neutral",
    "Suspicion",
    "Rival",
    "Enemy",
    "Suzerain",
    "Vassal",
    "Unknown"
  ]);
  const translateRelation = (relation: string): string =>
    knownRelations.has(relation) ? t(`roster.regionContext.relations.${relation}`) : relation;
  const neighborSummary = borderNeighborStates
    .map(neighbor => `${neighbor.name} (${translateRelation(neighbor.relation)})`)
    .join(", ");
  const neighborNames = borderNeighborStates.map(neighbor => neighbor.name).join(", ");
  const regionBulkLabel =
    borderNeighborStates.length > 0
      ? t("mapContextMenu.bulkCreateRegionCharactersBorder", { name: territoryLabel, neighbors: neighborNames })
      : t("mapContextMenu.bulkCreateRegionCharacters", { name: territoryLabel });
  const regionBulkTip =
    borderNeighborStates.length > 0
      ? t("mapContextMenu.bulkCreateRegionCharactersBorderTip", {
          state: targetStateName ?? "",
          neighbors: neighborSummary
        })
      : t("mapContextMenu.bulkCreateRegionCharactersTip", { state: targetStateName ?? "" });

  return (
    <div
      ref={menuRef}
      id="mapContextMenu"
      className="map-context-menu"
      role="menu"
      aria-label={t("mapContextMenu.label")}
      onContextMenu={event => event.preventDefault()}
    >
      {targetBurgId ? (
        <button type="button" role="menuitem" className="map-context-menu__item" onClick={onOpenCityEditor}>
          {t("mapContextMenu.openCityEditor", { name: targetBurgName })}
        </button>
      ) : null}
      <button
        type="button"
        role="menuitem"
        className="map-context-menu__item"
        onClick={onOpenProvincesEditor}
        disabled={!targetProvinceId}
        title={!targetProvinceId ? t("mapContextMenu.openRegionEditorDisabled") : undefined}
      >
        {targetProvinceName
          ? t("mapContextMenu.openProvincesEditorWithProvince", { name: targetProvinceName })
          : t("mapContextMenu.openProvincesEditor")}
      </button>
      <button
        type="button"
        role="menuitem"
        className="map-context-menu__item"
        onClick={onOpenRegionEditor}
        disabled={!targetProvinceId}
        title={!targetProvinceId ? t("mapContextMenu.openRegionEditorDisabled") : undefined}
      >
        {regionEditorLabel}
      </button>
      {showRegionRosterBulkCreate ? (
        <button
          type="button"
          role="menuitem"
          className="map-context-menu__item"
          title={regionBulkTip}
          onClick={onOpenRegionRosterBulkCreate}
        >
          {regionBulkLabel}
        </button>
      ) : null}
      <button
        type="button"
        id="openCampaignView"
        role="menuitem"
        className="map-context-menu__item"
        onClick={onOpenCampaignView}
      >
        {t("mapContextMenu.openCampaignView")}
      </button>
      <button type="button" role="menuitem" className="map-context-menu__item" onClick={onFromHere}>
        {fromLabel}
      </button>
      <button
        type="button"
        role="menuitem"
        className="map-context-menu__item"
        onClick={onToHere}
        disabled={!distanceFrom}
        title={!distanceFrom ? t("mapContextMenu.distanceToHereDisabled") : undefined}
      >
        {toLabel}
      </button>
    </div>
  );
}
