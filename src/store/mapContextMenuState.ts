import { create } from "zustand";

export interface BorderNeighborSummary {
  stateId: number;
  name: string;
  relation: string;
  borderKind: "land";
  counterpartOrgIds: string[];
}

export interface TerritoryContextSnapshot {
  targetCellId: number | null;
  targetStateId: number | null;
  targetStateName: string | null;
  targetTerritoryOrgId: string | null;
  targetTerritoryName: string | null;
  borderKind: "land" | null;
  borderNeighborStates: BorderNeighborSummary[];
  coHolderHoldingIds: string[];
}

export interface MapContextMenuState {
  isOpen: boolean;
  clientX: number;
  clientY: number;
  mapX: number;
  mapY: number;
  distanceFrom: [number, number] | null;
  activeRulerId: number | null;
  /** Burg under the cursor for the menu currently open, if any (resolved by handleMapContextMenu). */
  targetBurgId: number | null;
  targetBurgName: string | null;
  /** Province under the cursor for the menu currently open, if any. */
  targetProvinceId: number | null;
  targetProvinceName: string | null;
  /** Territory / border metadata under the cursor, if any. */
  targetCellId: number | null;
  targetStateId: number | null;
  targetStateName: string | null;
  targetTerritoryOrgId: string | null;
  targetTerritoryName: string | null;
  borderKind: "land" | null;
  borderNeighborStates: BorderNeighborSummary[];
  coHolderHoldingIds: string[];
  /** Burg captured from targetBurg* at the moment "Distance from here"/"Distance from {burg}" was clicked. */
  distanceFromBurgId: number | null;
  distanceFromName: string | null;
}

const EMPTY_TERRITORY: TerritoryContextSnapshot = {
  targetCellId: null,
  targetStateId: null,
  targetStateName: null,
  targetTerritoryOrgId: null,
  targetTerritoryName: null,
  borderKind: null,
  borderNeighborStates: [],
  coHolderHoldingIds: []
};

const INITIAL_STATE: MapContextMenuState = {
  isOpen: false,
  clientX: 0,
  clientY: 0,
  mapX: 0,
  mapY: 0,
  distanceFrom: null,
  activeRulerId: null,
  targetBurgId: null,
  targetBurgName: null,
  targetProvinceId: null,
  targetProvinceName: null,
  ...EMPTY_TERRITORY,
  distanceFromBurgId: null,
  distanceFromName: null
};

export const useMapContextMenuState = create<MapContextMenuState>(() => ({ ...INITIAL_STATE }));

export const getMapContextMenuState = useMapContextMenuState.getState;
export const setMapContextMenuState = useMapContextMenuState.setState;

export function openMapContextMenu(
  clientX: number,
  clientY: number,
  mapX: number,
  mapY: number,
  targetBurgId: number | null = null,
  targetBurgName: string | null = null,
  targetProvinceId: number | null = null,
  targetProvinceName: string | null = null,
  territory: TerritoryContextSnapshot | null = null
): void {
  const snapshot = territory ?? EMPTY_TERRITORY;
  setMapContextMenuState({
    isOpen: true,
    clientX,
    clientY,
    mapX,
    mapY,
    targetBurgId,
    targetBurgName,
    targetProvinceId,
    targetProvinceName,
    targetCellId: snapshot.targetCellId,
    targetStateId: snapshot.targetStateId,
    targetStateName: snapshot.targetStateName,
    targetTerritoryOrgId: snapshot.targetTerritoryOrgId,
    targetTerritoryName: snapshot.targetTerritoryName,
    borderKind: snapshot.borderKind,
    borderNeighborStates: snapshot.borderNeighborStates,
    coHolderHoldingIds: snapshot.coHolderHoldingIds
  });
}

export function closeMapContextMenu(): void {
  setMapContextMenuState({ isOpen: false });
}

export function setDistanceFromPoint(
  point: [number, number] | null,
  burgId: number | null = null,
  burgName: string | null = null
): void {
  setMapContextMenuState({
    distanceFrom: point,
    activeRulerId: null,
    distanceFromBurgId: burgId,
    distanceFromName: burgName
  });
}

export function setActiveDistanceRulerId(id: number | null): void {
  setMapContextMenuState({ activeRulerId: id });
}

export function resetDistanceSession(): void {
  setMapContextMenuState({
    isOpen: false,
    distanceFrom: null,
    activeRulerId: null,
    targetBurgId: null,
    targetBurgName: null,
    targetProvinceId: null,
    targetProvinceName: null,
    ...EMPTY_TERRITORY,
    distanceFromBurgId: null,
    distanceFromName: null
  });
}
