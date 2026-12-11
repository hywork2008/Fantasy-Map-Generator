import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { hidePickChooser } from "@/services/mapInteraction";
import { computeDirections, pickDefaultMode } from "@/services/travelDirections";
import { viewLayerService as view } from "@/services/viewLayerService";
import { findCell } from "@/services/worldCellLookup";
import { useDirectionsDialogState } from "@/store/directionsDialogState";
import { rulers, setRulers } from "@/store/editorState";
import { generationProgressStore } from "@/store/generationProgressState";
import { layerIsOn } from "@/store/layerUtils";
import {
  type BorderNeighborSummary,
  closeMapContextMenu,
  getMapContextMenuState,
  openMapContextMenu,
  resetDistanceSession,
  setActiveDistanceRulerId,
  setDistanceFromPoint,
  type TerritoryContextSnapshot
} from "@/store/mapContextMenuState";
import { is3DViewActive } from "@/store/viewModeState";
import { openDialog } from "@/ui/dialogs/dialogService";
import { rn } from "@/utils";
import { getElementById } from "@/utils/nodeUtils";
import { openCityEditorForBurg } from "./city-editor-handshake";
import { toggleRulers } from "./layers";
import { Ruler, Rulers } from "./measurers";
import { editProvinces } from "./provinces-editor";
import { openRegionEditor } from "./region-editor-handshake";

const PENDING_GROUP_CLASS = "distance-from-pending";

/** Screen-pixel hit radius for "did this click land on a burg icon", independent of zoom. */
const BURG_HIT_RADIUS_PX = 10;

/**
 * Resolves the live, non-removed burg nearest a map point, within a fixed on-screen radius.
 * Deliberately hit-tests against burg marker positions directly rather than routing through
 * findCell()/pack.cells.burg: a burg's rendered (x, y) is not always inside its own Voronoi
 * cell's centroid-nearest region (e.g. coastal burgs snapped to a bank — see
 * docs/plan/burg-site-descriptor.md), so a cell-based lookup can miss a click squarely on the
 * icon. view.scale is screen-pixels-per-map-unit, so BURG_HIT_RADIUS_PX / view.scale keeps the
 * hit area a constant apparent size on screen at any zoom.
 */
function resolveBurgAtMapPoint(mapX: number, mapY: number): { id: number; name: string } | null {
  const { burgs } = worldContext.pack;
  if (!burgs) return null;

  const radius = BURG_HIT_RADIUS_PX / Math.max(view.scale, 1e-6);
  let closest: { id: number; name: string } | null = null;
  let closestDist2 = radius * radius;

  for (let id = 1; id < burgs.length; id++) {
    const burg = burgs[id];
    if (!burg || burg.removed) continue;
    const dist2 = (burg.x - mapX) ** 2 + (burg.y - mapY) ** 2;
    if (dist2 <= closestDist2) {
      closestDist2 = dist2;
      closest = { id, name: burg.name || `Burg ${id}` };
    }
  }

  return closest;
}

/**
 * Resolves burg from DOM element if right-click occurred directly on a burg icon or burg label.
 */
export function resolveBurgFromElement(target: EventTarget | null): { id: number; name: string } | null {
  if (!(target instanceof Element)) return null;
  const burgEl = target.closest("#burgIcons [data-id], #burgLabels [data-id]");
  if (!burgEl) return null;
  const idStr = (burgEl as SVGElement).dataset?.id;
  if (!idStr) return null;
  const id = Number(idStr);
  const burg = worldContext.pack?.burgs?.[id];
  if (!burg || burg.removed) return null;
  return { id, name: burg.name || `Burg ${id}` };
}

export function resolveBurgAtTargetOrPoint(
  target: EventTarget | null,
  mapX: number,
  mapY: number
): { id: number; name: string } | null {
  return resolveBurgFromElement(target) ?? resolveBurgAtMapPoint(mapX, mapY);
}

/**
 * Resolves province at a given map coordinate, falling back to a burg's cell if clicked on a burg.
 */
export function resolveProvinceAtMapPoint(
  mapX: number,
  mapY: number,
  fallbackBurgId?: number | null
): { id: number; name: string } | null {
  const { pack } = worldContext;
  if (!pack?.cells?.province) return null;

  const cellId = findCell(mapX, mapY);
  let provinceId = pack.cells.province[cellId];

  if (!provinceId && fallbackBurgId && pack.burgs?.[fallbackBurgId]) {
    const burg = pack.burgs[fallbackBurgId];
    if (burg && !burg.removed && burg.cell) {
      provinceId = pack.cells.province[burg.cell];
    }
  }

  if (!provinceId) return null;
  const province = pack.provinces?.[provinceId];
  if (!province || province.removed) return null;
  return { id: provinceId, name: province.name || `Province ${provinceId}` };
}

interface HoldingRecord {
  id: number;
  stateId: number;
  dignity?: string | null;
  holderKind?: string;
  retiredYear?: number;
  seatName?: string;
  cellIds?: number[];
  shares?: { cellId: number; basisPoints: number }[];
}

const DIGNITY_RANK: Readonly<Record<string, number>> = {
  duke: 10,
  landgrave: 9,
  count: 8,
  earl: 8,
  jarl: 8,
  magnate: 8,
  viscount: 7,
  baron: 6,
  banneret: 5,
  knight: 4
};

function isLandCell(cells: { h?: ArrayLike<number> }, cellId: number): boolean {
  const height = cells.h?.[cellId];
  return typeof height === "number" ? height >= 20 : true;
}

function readActiveHoldings(): HoldingRecord[] {
  const raw = (simulationContext.extensions?.nobility as { holdings?: unknown } | undefined)?.holdings;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is HoldingRecord =>
      !!entry &&
      typeof entry === "object" &&
      typeof (entry as HoldingRecord).id === "number" &&
      typeof (entry as HoldingRecord).stateId === "number" &&
      (entry as HoldingRecord).retiredYear === undefined
  );
}

function collectHoldingCells(holding: HoldingRecord): number[] {
  const cells = new Set<number>();
  for (const id of holding.cellIds ?? []) cells.add(id);
  for (const share of holding.shares ?? []) {
    if (share.basisPoints > 0) cells.add(share.cellId);
  }
  return [...cells];
}

function resolveCellPrimaryHolding(
  stateHoldings: readonly HoldingRecord[],
  cellId: number
): { primary: HoldingRecord; coHolderHoldingIds: string[] } | null {
  // 1. Contiguous cell holdings: prefer non-crown over crown.
  const direct = stateHoldings.filter(h => h.cellIds?.includes(cellId));
  if (direct.length > 0) {
    const nonCrown = direct.filter(h => h.holderKind !== "crown");
    const chosen = (nonCrown.length ? nonCrown : direct).sort((a, b) => a.id - b.id)[0];
    return { primary: chosen, coHolderHoldingIds: [] };
  }

  // 2. Shared-cell holdings (`shares`): prefer character holders, highest basisPoints, highest dignity.
  const shared = stateHoldings
    .map(holding => ({
      holding,
      bp: holding.shares?.find(s => s.cellId === cellId && s.basisPoints > 0)?.basisPoints ?? 0
    }))
    .filter(entry => entry.bp > 0);
  if (shared.length > 0) {
    const secular = shared.filter(entry => entry.holding.holderKind === "character");
    const nonCrown = shared.filter(entry => entry.holding.holderKind !== "crown");
    const candidates = secular.length ? secular : nonCrown.length ? nonCrown : shared;
    candidates.sort(
      (a, b) =>
        b.bp - a.bp ||
        (DIGNITY_RANK[b.holding.dignity ?? ""] ?? 0) - (DIGNITY_RANK[a.holding.dignity ?? ""] ?? 0) ||
        a.holding.id - b.holding.id
    );
    const primary = candidates[0].holding;
    const coHolderHoldingIds = shared
      .filter(entry => entry.holding.holderKind !== "crown" && entry.holding.id !== primary.id)
      .sort(
        (a, b) =>
          b.bp - a.bp ||
          (DIGNITY_RANK[b.holding.dignity ?? ""] ?? 0) - (DIGNITY_RANK[a.holding.dignity ?? ""] ?? 0) ||
          a.holding.id - b.holding.id
      )
      .map(entry => `holding:${entry.holding.id}`);
    return { primary, coHolderHoldingIds };
  }

  return null;
}

function resolveCellOrganizationId(
  pack: typeof worldContext.pack,
  holdingsByState: ReadonlyMap<number, HoldingRecord[]>,
  cellId: number,
  stateId: number
): string {
  const holdingHit = resolveCellPrimaryHolding(holdingsByState.get(stateId) ?? [], cellId);
  if (holdingHit) return `holding:${holdingHit.primary.id}`;
  const provinceId = pack.cells?.province?.[cellId] ?? 0;
  const province = provinceId > 0 ? pack.provinces?.[provinceId] : undefined;
  if (province && !province.removed) return `province:${provinceId}`;
  return `state:${stateId}`;
}

function resolveCellTerritory(
  pack: typeof worldContext.pack,
  holdingsByState: ReadonlyMap<number, HoldingRecord[]>,
  cellId: number,
  stateId: number
): {
  organizationId: string;
  name: string;
  territoryCells: number[];
  coHolderHoldingIds: string[];
} {
  const state = pack.states?.[stateId];
  const holdingHit = resolveCellPrimaryHolding(holdingsByState.get(stateId) ?? [], cellId);
  if (holdingHit) {
    return {
      organizationId: `holding:${holdingHit.primary.id}`,
      name: holdingHit.primary.seatName || `Holding ${holdingHit.primary.id}`,
      territoryCells: collectHoldingCells(holdingHit.primary),
      coHolderHoldingIds: holdingHit.coHolderHoldingIds
    };
  }

  // 3. Province fallback for non-ledger states or unallocated pockets.
  const cells = pack.cells;
  const totalCells = cells?.i?.length ?? cells?.state?.length ?? 0;
  const provinceId = cells?.province?.[cellId] ?? 0;
  const province = provinceId > 0 ? pack.provinces?.[provinceId] : undefined;
  if (province && !province.removed) {
    const territoryCells: number[] = [];
    for (let id = 0; id < totalCells; id++) {
      if (cells.state?.[id] === stateId && cells.province?.[id] === provinceId && isLandCell(cells, id)) {
        territoryCells.push(id);
      }
    }
    return {
      organizationId: `province:${provinceId}`,
      name: province.name || `Province ${provinceId}`,
      territoryCells: territoryCells.length ? territoryCells : [cellId],
      coHolderHoldingIds: []
    };
  }

  // 4. Micro-state fallback without provinces.
  const territoryCells: number[] = [];
  for (let id = 0; id < totalCells; id++) {
    if (cells?.state?.[id] === stateId && isLandCell(cells, id)) territoryCells.push(id);
  }
  return {
    organizationId: `state:${stateId}`,
    name: state?.name || `State ${stateId}`,
    territoryCells: territoryCells.length ? territoryCells : [cellId],
    coHolderHoldingIds: []
  };
}

/**
 * Resolves the landed territory organization (`holding:*`, `province:*`, or `state:*`) and
 * adjacent foreign land neighbors (`borderKind: "land"`) at the right-clicked cell.
 */
export function resolveTerritoryAtCell(cellId: number, fallbackBurgId?: number | null): TerritoryContextSnapshot {
  const empty: TerritoryContextSnapshot = {
    targetCellId: null,
    targetStateId: null,
    targetStateName: null,
    targetTerritoryOrgId: null,
    targetTerritoryName: null,
    borderKind: null,
    borderNeighborStates: [],
    coHolderHoldingIds: []
  };
  const { pack } = worldContext;
  const cells = pack?.cells;
  if (!cells?.state || cellId < 0) return empty;

  let resolvedCellId = cellId;
  let stateId = cells.state[resolvedCellId] ?? 0;
  if ((!isLandCell(cells, resolvedCellId) || stateId <= 0) && fallbackBurgId) {
    const burg = pack.burgs?.[fallbackBurgId];
    if (burg && !burg.removed && typeof burg.cell === "number" && burg.cell >= 0) {
      resolvedCellId = burg.cell;
      stateId = cells.state[resolvedCellId] ?? 0;
    }
  }

  if (!isLandCell(cells, resolvedCellId) || stateId <= 0) return empty;
  const state = pack.states?.[stateId];
  if (!state || state.removed) return empty;

  const holdings = readActiveHoldings();
  const holdingsByState = new Map<number, HoldingRecord[]>();
  for (const holding of holdings) {
    const list = holdingsByState.get(holding.stateId);
    if (list) list.push(holding);
    else holdingsByState.set(holding.stateId, [holding]);
  }
  const resolved = resolveCellTerritory(pack, holdingsByState, resolvedCellId, stateId);

  const neighborMap = new Map<number, Set<string>>();
  for (const c of resolved.territoryCells) {
    const adjacent = cells.c?.[c];
    if (!adjacent) continue;
    for (const n of adjacent) {
      if (!isLandCell(cells, n)) continue;
      const nStateId = cells.state[n] ?? 0;
      if (nStateId <= 0 || nStateId === stateId) continue;
      const neighborState = pack.states?.[nStateId];
      if (!neighborState || neighborState.removed) continue;
      const counterpartOrgId = resolveCellOrganizationId(pack, holdingsByState, n, nStateId);
      const orgSet = neighborMap.get(nStateId) ?? new Set<string>();
      orgSet.add(counterpartOrgId);
      neighborMap.set(nStateId, orgSet);
    }
  }

  const borderNeighborStates: BorderNeighborSummary[] = [...neighborMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([neighborStateId, counterpartOrgIds]) => {
      const neighborState = pack.states?.[neighborStateId];
      const relation =
        typeof state.diplomacy?.[neighborStateId] === "string" ? state.diplomacy[neighborStateId] : "Neutral";
      return {
        stateId: neighborStateId,
        name: neighborState?.name || `State ${neighborStateId}`,
        relation,
        borderKind: "land" as const,
        counterpartOrgIds: [...counterpartOrgIds].sort((a, b) => a.localeCompare(b))
      };
    });

  return {
    targetCellId: resolvedCellId,
    targetStateId: stateId,
    targetStateName: state.name || `State ${stateId}`,
    targetTerritoryOrgId: resolved.organizationId,
    targetTerritoryName: resolved.name,
    borderKind: borderNeighborStates.length > 0 ? "land" : null,
    borderNeighborStates,
    coHolderHoldingIds: resolved.coHolderHoldingIds
  };
}

export function clientToMapPoint(clientX: number, clientY: number): [number, number] | null {
  const mapSvg = getElementById<SVGSVGElement>("map");
  const viewbox = view.viewbox?.node() as SVGGraphicsElement | null;
  if (!mapSvg || !viewbox) return null;
  const ctm = viewbox.getScreenCTM();
  if (!ctm) return null;
  const pt = mapSvg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const p = pt.matrixTransform(ctm.inverse());
  return [p.x, p.y];
}

export function handleMapContextMenu(event: MouseEvent): void {
  if (event.defaultPrevented) return;
  if (!isMapContextMenuTarget(event.target)) return;

  event.preventDefault();
  event.stopPropagation();

  if (is3DViewActive() || generationProgressStore.getState().isGenerating) return;

  const mapPoint = clientToMapPoint(event.clientX, event.clientY);
  if (!mapPoint) return;

  hidePickChooser();
  const targetBurg = resolveBurgAtTargetOrPoint(event.target, mapPoint[0], mapPoint[1]);
  const targetProvince = resolveProvinceAtMapPoint(mapPoint[0], mapPoint[1], targetBurg?.id);
  const cellId = findCell(mapPoint[0], mapPoint[1]);
  const territory = resolveTerritoryAtCell(cellId, targetBurg?.id);

  openMapContextMenu(
    event.clientX,
    event.clientY,
    mapPoint[0],
    mapPoint[1],
    targetBurg?.id ?? null,
    targetBurg?.name ?? null,
    targetProvince?.id ?? null,
    targetProvince?.name ?? null,
    territory
  );
}

export function triggerOpenRegionRosterBulkCreate(): void {
  const state = getMapContextMenuState();
  closeMapContextMenu();
  if (!state.targetTerritoryOrgId || !state.targetStateId || state.targetCellId === null) return;
  document.dispatchEvent(
    new CustomEvent("fmg:open-region-roster-bulk-create", {
      detail: {
        organizationId: state.targetTerritoryOrgId,
        territoryName: state.targetTerritoryName,
        stateId: state.targetStateId,
        cellId: state.targetCellId,
        borderKind: state.borderKind,
        borderNeighborStates: state.borderNeighborStates,
        coHolderHoldingIds: state.coHolderHoldingIds
      }
    })
  );
}

export function triggerOpenCityEditor(burgId: number): void {
  closeMapContextMenu();
  openCityEditorForBurg(burgId);
}

export function triggerOpenProvincesEditor(provinceId: number): void {
  closeMapContextMenu();
  editProvinces(provinceId);
}

export function triggerOpenRegionEditor(provinceId: number): void {
  closeMapContextMenu();
  openRegionEditor(provinceId);
}

/** Week-of-march 3D window centered on the right-clicked map point. */
export function triggerOpenCampaignView(mapX: number, mapY: number): void {
  closeMapContextMenu();
  // viewMode pulls the 3D renderer. Load it on use so this menu module stays light.
  void import("./viewMode").then(({ openCampaignViewAt }) => openCampaignViewAt(mapX, mapY));
}

export function isMapContextMenuTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("input, textarea, select, [contenteditable='true']")) return false;
  return Boolean(target.closest("#map"));
}

export function setDistanceFromHere(mapX: number, mapY: number): void {
  const state = getMapContextMenuState();
  const point: [number, number] = [rn(mapX, 1), rn(mapY, 1)];
  setDistanceFromPoint(point, state.targetBurgId, state.targetBurgName);
  showPendingFrom(point);
  closeMapContextMenu();
}

export function setDistanceToHere(mapX: number, mapY: number): void {
  const state = getMapContextMenuState();
  if (!state.distanceFrom) {
    closeMapContextMenu();
    return;
  }

  // Burg-to-burg: open the routed Directions dialog instead of a straight-line ruler.
  if (
    state.distanceFromBurgId &&
    state.targetBurgId &&
    state.distanceFromBurgId !== state.targetBurgId &&
    openDirectionsForBurgs(state.distanceFromBurgId, state.targetBurgId)
  ) {
    hidePendingFrom();
    closeMapContextMenu();
    return;
  }

  const to: [number, number] = [rn(mapX, 1), rn(mapY, 1)];
  ensureRulersReady();
  hidePendingFrom();

  const existing = findActiveContextRuler(state.activeRulerId);
  if (existing) {
    const endIndex = existing.points.length - 1;
    existing.updatePoint(endIndex, to[0], to[1]);
    existing.draw();
  } else {
    const ruler = rulers.create(Ruler, [state.distanceFrom, to]).draw();
    setActiveDistanceRulerId(ruler.id);
  }

  closeMapContextMenu();
}

/** Computes directions between two burgs and opens the Directions dialog. Returns false (and
 * opens nothing) if neither burg resolves — the caller falls back to a straight-line ruler. */
function openDirectionsForBurgs(fromBurgId: number, toBurgId: number): boolean {
  const result = computeDirections(fromBurgId, toBurgId);
  if (!result) return false;

  const { burgs } = worldContext.pack;
  const fromName = burgs[fromBurgId]?.name || `Burg ${fromBurgId}`;
  const toName = burgs[toBurgId]?.name || `Burg ${toBurgId}`;

  useDirectionsDialogState.getState().open({
    fromBurgId,
    toBurgId,
    fromName,
    toName,
    result,
    selectedMode: pickDefaultMode(result)
  });
  openDialog("directions");
  return true;
}

export function clearDistanceSession(): void {
  hidePendingFrom();
  resetDistanceSession();
}

export function ensureRulersReady(): void {
  if (!rulers) setRulers(new Rulers());
  if (!layerIsOn("toggleRulers")) toggleRulers();
}

function findActiveContextRuler(id: number | null): InstanceType<typeof Ruler> | null {
  if (id === null || !rulers) return null;
  const measurer = rulers.data.find((item: { id: number }) => item.id === id);
  return measurer instanceof Ruler ? measurer : null;
}

function showPendingFrom(point: [number, number]): void {
  ensureRulersReady();
  if (!view.ruler) return;
  hidePendingFrom();

  const size = rn((1 / view.scale ** 0.3) * 2, 2);
  const group = view.ruler.append("g").attr("class", PENDING_GROUP_CLASS).attr("pointer-events", "none");
  group
    .append("circle")
    .attr("r", "1em")
    .attr("cx", point[0])
    .attr("cy", point[1])
    .attr("font-size", 2 * size);
}

function hidePendingFrom(): void {
  view.ruler?.selectAll(`.${PENDING_GROUP_CLASS}`).remove();
}

document.addEventListener("map:generated", () => clearDistanceSession());
document.addEventListener("fmg:reset-rulers", () => clearDistanceSession());
