import * as d3 from "d3";
import { worldContext } from "@/context/worldContext";
import i18n from "@/i18n";
import { getBiomeNameLabel, getReligionTypeLabel, getRiverNameLabel, getRouteGroupLabel } from "@/i18n/generatedNames";
import { useCellInfoState } from "@/store/cellInfoState";
import { generationProgressStore } from "@/store/generationProgressState";
import { layerIsOn } from "@/store/layerUtils";
import { useToastStore } from "@/store/toastStore";
import type { WebglPickCandidatesDetail, WebglPickDetail } from "@/types/webglPicking";
import { isDialogVisible } from "@/ui/helpers/domUtils";
import { debounce } from "@/utils/commonUtils";
import { findGridCell } from "@/utils/graphUtils";
import { convertTemperature } from "@/utils/unitUtils";
import {
  getCellPoliticalSummary,
  getCombatDeathsTip,
  getDisplayedPrecipitation,
  getPopulationTip,
  getProvinceName,
  getStateName,
  updateCellInfo
} from "./cellInfoService";
import { getExtensionMapPickHandler } from "./extensionMapPickHandlers";
import { getFriendlyHeight } from "./heightFormat";
import { showMainTip, showMapTooltip, showNotes, tip } from "./tooltipService";
import { findCell } from "./worldCellLookup";

const PICK_CHOOSER_ID = "mapPickChooser";
const PICK_CHOOSER_CLICK_SUPPRESSION_MS = 500;
const PICK_CHOOSER_CLICK_SUPPRESSION_DISTANCE = 4;
// A chooser item must lead to an editor/action through editWebglPickCandidate. These display-only
// layers have no WebGL bridge branch, so listing them only produces no-op buttons. `label` and
// `emblem` are intentionally not listed: their id identifies a burg/state/province editor target.
// `extension` remains eligible because its registered pick handler may provide its own selectPick action.
const PICK_CHOOSER_HIDDEN_KINDS = new Set<WebglPickDetail["kind"]>([
  "background",
  "land",
  "height",
  "biome",
  "culture",
  "religion",
  "state",
  "province",
  "zone",
  "temperature",
  "population",
  "precipitation",
  "danger",
  "cell",
  "grid",
  "border"
]);
let suppressedChooserClick: { clientX: number; clientY: number; expiresAt: number } | null = null;

export const onMouseMove = debounce(handleMouseMove as (event: MouseEvent) => void, 100);
export function handleMouseMove(this: Element, event: MouseEvent): void {
  // Staged generation has only a partial pack, so ordinary map tooltips cannot resolve all cell data yet.
  if (generationProgressStore.getState().isOpen) return;

  const point = d3.pointer(event, this) as [number, number];
  const i = findCell(point[0], point[1]);
  if (i === undefined) return;

  showNotes(event);
  const gridCell = findGridCell(point[0], point[1], worldContext.grid);
  const store = useToastStore.getState();
  const hasMainToast = store.getMainToast() !== null;

  if (hasMainToast) showMainTip();
  else showMapTooltip(point, event, i, gridCell);

  if (isDialogVisible("cellInfo")) {
    const cellInfoEl = document.getElementById("cellInfo") as HTMLElement | null;
    if (cellInfoEl && !useCellInfoState.getState().isPinned) updateCellInfo(point, i, gridCell);
  }
}

document.addEventListener("fmg:webgl-map-hover", (event: CustomEvent<WebglPickDetail | null>) => {
  const detail = event.detail;
  if (!detail) return tip("");
  tip(formatWebglPickTooltip(detail));
});

document.addEventListener("fmg:webgl-map-pick", (event: CustomEvent<WebglPickDetail | null>) => {
  drawWebglSelectionHighlight(event.detail);
});

document.addEventListener("fmg:webgl-map-pick-candidates", (event: CustomEvent<WebglPickCandidatesDetail>) => {
  const { primary, candidates, clientX, clientY } = event.detail;
  const chooserCandidates =
    candidates.length > 1
      ? dedupePickCandidates(candidates.filter(candidate => !PICK_CHOOSER_HIDDEN_KINDS.has(candidate.kind)))
      : [];
  if (chooserCandidates.length > 0) {
    suppressNextChooserClick(clientX, clientY);
    showPickChooser(chooserCandidates, clientX, clientY);
  } else {
    suppressedChooserClick = null;
    hidePickChooser();
    if (primary && isSingleClickEditablePick(primary)) {
      suppressNextChooserClick(clientX, clientY);
      selectWebglPickCandidate(primary);
    }
  }
});

export function shouldSuppressWebglPickChooserClick(event: MouseEvent): boolean {
  if (!suppressedChooserClick) return false;
  if (performance.now() > suppressedChooserClick.expiresAt) {
    suppressedChooserClick = null;
    return false;
  }

  const distance = Math.hypot(
    event.clientX - suppressedChooserClick.clientX,
    event.clientY - suppressedChooserClick.clientY
  );
  if (distance > PICK_CHOOSER_CLICK_SUPPRESSION_DISTANCE) return false;

  suppressedChooserClick = null;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

function suppressNextChooserClick(clientX: number, clientY: number): void {
  suppressedChooserClick = {
    clientX,
    clientY,
    expiresAt: performance.now() + PICK_CHOOSER_CLICK_SUPPRESSION_MS
  };
}

function isSingleClickEditablePick(detail: WebglPickDetail): boolean {
  if (detail.kind === "extension") return Boolean(getExtensionMapPickHandler(detail.extensionId)?.selectPick);
  return (
    detail.kind === "emblem" ||
    detail.kind === "burgIcon" ||
    detail.kind === "label" ||
    detail.kind === "marker" ||
    detail.kind === "military" ||
    detail.kind === "river" ||
    detail.kind === "route" ||
    detail.kind === "lake" ||
    detail.kind === "coastline" ||
    detail.kind === "ice"
  );
}

/**
 * Collapses candidates that resolve to the same editable entity so the chooser doesn't list it
 * twice. Rivers are picked per bank-to-bank segment (`river-segment-{index}-{river.i}`, see
 * buildRiverPolygons in deckDataAdapters.ts), so a single click can return several segments of
 * the same river; they all open the same River Editor, so only the first is kept.
 */
function dedupePickCandidates(candidates: WebglPickDetail[]): WebglPickDetail[] {
  const seen = new Set<string>();
  const result: WebglPickDetail[] = [];
  for (const candidate of candidates) {
    const key = pickCandidateEntityKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(candidate);
  }
  return result;
}

function pickCandidateEntityKey(candidate: WebglPickDetail): string {
  if (candidate.kind === "extension") {
    const handler = getExtensionMapPickHandler(candidate.extensionId);
    if (handler?.getEntityKey) return `${candidate.extensionId}-${handler.getEntityKey(candidate)}`;
  }
  if (candidate.kind === "river") {
    const riverId = parseTrailingNumber(candidate.id);
    if (riverId !== null) return `river-${riverId}`;
  }
  return `${candidate.kind}-${candidate.id}`;
}

/** A WebGL pick tooltip in the display language (`messages.mapPick.*`). */
function pickText(key: string, values?: Record<string, string | number>): string {
  return i18n.t(`messages.mapPick.${key}`, values ?? {});
}

/** A feature type or group (`PackedGraphFeature`): the generator's words are translated, a group the user named is kept. */
function featureKindLabel(kind: string): string {
  const key = `messages.mapPick.featureKinds.${kind}`;
  return i18n.exists(key) ? i18n.t(key) : kind;
}

function formatWebglPickTooltip(detail: WebglPickDetail): string {
  if (detail.kind === "extension") {
    return getExtensionMapPickHandler(detail.extensionId)?.formatPick(detail) ?? pickText("extensionObject");
  }
  if (detail.kind === "background") return pickText("ocean");
  if (detail.kind === "river") return formatRiverTooltip(detail.id);
  if (detail.kind === "route") return formatRouteTooltip(detail.id);
  if (detail.kind === "lake") return formatFeatureTooltip(detail.id, pickText("lake"));
  if (detail.kind === "coastline") return formatFeatureTooltip(detail.id, pickText("coastline"));
  if (detail.kind === "ice") return pickText(detail.id.startsWith("glacier-") ? "glacier" : "iceberg");
  if (detail.kind === "emblem") return formatEmblemTooltip(detail.id);
  if (detail.kind === "burgIcon") return formatBurgIconTooltip(detail.id);
  if (detail.kind === "marker") return formatMarkerTooltip(detail.id);
  if (detail.kind === "military") return formatMilitaryTooltip(detail.id);
  if (detail.kind === "label") return formatLabelTooltip(detail.id);
  if (detail.kind === "border") return formatBorderTooltip(detail);

  const cellId = detail.cellId;
  if (cellId === null) return getFallbackPickTooltip(detail);

  // Combat Deaths is an SVG overlay (not a WebGL pick kind). When the layer is on,
  // prefer its tip for any cell-backed hover so hybrid mode matches SVG tooltips.
  if (layerIsOn("toggleCombatDeaths")) {
    return getCombatDeathsTip(cellId);
  }

  switch (detail.kind) {
    case "land":
      return getCellPoliticalSummary(cellId) || pickText("land");
    case "height": {
      const point = getPickPoint(detail, cellId);
      return i18n.t("messages.tooltipService.height", { getFriendlyHeight: getFriendlyHeight(point) });
    }
    case "biome":
      return formatBiomeTooltip(cellId);
    case "culture":
      return formatCultureTooltip(cellId);
    case "religion":
      return formatReligionTooltip(cellId);
    case "state":
    case "province":
      return getCellPoliticalSummary(cellId) || getFallbackPickTooltip(detail);
    case "temperature": {
      const gridCell = worldContext.pack.cells.g[cellId];
      return i18n.t("messages.tooltipService.temperature", {
        convertTemperature: convertTemperature(worldContext.grid.cells.temp[gridCell])
      });
    }
    case "population":
      return getPopulationTip(cellId);
    case "precipitation":
      return getDisplayedPrecipitation(cellId);
    case "danger": {
      const danger = worldContext.pack.cells.danger?.[cellId] ?? 0;
      const wild = worldContext.pack.cells.wildLand?.[cellId];
      const wildKey =
        wild === 1 ? "claimableFrontier" : wild === 2 ? "wildMargin" : wild === 3 ? "monsterDomain" : null;
      return wildKey
        ? pickText("dangerWild", { danger, wild: pickText(`wildLand.${wildKey}`) })
        : pickText("danger", { danger });
    }
    case "combatDeaths":
      return getCombatDeathsTip(cellId);
    case "cell":
    case "grid":
      return getCellPoliticalSummary(cellId) || pickText("cellId", { id: cellId });
    case "zone":
      return formatZoneTooltip(cellId);
    default:
      return getFallbackPickTooltip(detail);
  }
}

function formatFeatureTooltip(id: string, fallback: string): string {
  const featureId = parseTrailingNumber(id);
  const feature = featureId === null ? undefined : worldContext.pack.features[featureId];
  if (!feature) return fallback;
  return feature.name
    ? `${feature.name} ${featureKindLabel(feature.type)}`
    : pickText("unnamedFeature", { kind: capitalize(featureKindLabel(feature.group || feature.type)), id: feature.i });
}

function formatRiverTooltip(id: string): string {
  const riverId = parseTrailingNumber(id);
  const river = riverId === null ? undefined : worldContext.pack.rivers.find(item => item.i === riverId);
  if (!river) return pickText("river");
  return pickText("riverInspect", { name: getRiverNameLabel(river) });
}

function formatRouteTooltip(id: string): string {
  const routeId = parseTrailingNumber(id);
  const route = routeId === null ? undefined : worldContext.pack.routes.find(item => item.i === routeId);
  if (!route) return pickText("route");
  return route.name
    ? pickText("namedRouteInspect", { name: route.name })
    : pickText("routeInspect", { group: getRouteGroupLabel(route.group) });
}

function formatBorderTooltip(detail: WebglPickDetail): string {
  const cells = parseCellPair(detail.id);
  if (!cells)
    return detail.cellId === null ? pickText("border") : getCellPoliticalSummary(detail.cellId) || pickText("border");

  const [fromCell, toCell] = cells;
  const fromStateId = worldContext.pack.cells.state?.[fromCell];
  const toStateId = worldContext.pack.cells.state?.[toCell];
  if (fromStateId && toStateId && fromStateId !== toStateId) {
    return pickText("stateBorder", { from: getStateName(fromStateId), to: getStateName(toStateId) });
  }

  const fromProvinceId = worldContext.pack.cells.province?.[fromCell];
  const toProvinceId = worldContext.pack.cells.province?.[toCell];
  if (fromProvinceId && toProvinceId && fromProvinceId !== toProvinceId) {
    return pickText("provinceBorder", { from: getProvinceName(fromProvinceId), to: getProvinceName(toProvinceId) });
  }

  return detail.cellId === null ? pickText("border") : getCellPoliticalSummary(detail.cellId) || pickText("border");
}

function formatEmblemTooltip(id: string): string {
  const emblem = parseTypedId(id);
  if (!emblem) return pickText("emblem");
  const [type, itemId] = emblem;
  if (type === "burg") return worldContext.pack.burgs[itemId]?.name ?? pickText("burgId", { id: itemId });
  if (type === "province") return getProvinceName(itemId);
  if (type === "state") return getStateName(itemId);
  return pickText("emblem");
}

function formatBurgIconTooltip(id: string): string {
  const [, itemId] = parseTypedId(id) ?? [];
  if (!itemId) return pickText("burg");
  const burg = worldContext.pack.burgs[itemId];
  if (!burg) return pickText("burgId", { id: itemId });
  const name = burg.name ?? pickText("burgId", { id: itemId });
  return id.startsWith("anchor-") ? pickText("port", { name }) : name;
}

function formatMarkerTooltip(id: string): string {
  const markerId = parseTrailingNumber(id);
  const marker = markerId === null ? undefined : worldContext.pack.markers.find(item => item.i === markerId);
  if (!marker) return pickText("marker");
  const note = worldContext.notes.find(item => item.id === `marker${marker.i}`);
  return note?.name || marker.type || pickText("markerId", { id: marker.i });
}

function formatMilitaryTooltip(id: string): string {
  const parts = id.split("-");
  const stateId = Number(parts[1]);
  const regimentId = Number(parts[2]);
  if (!Number.isFinite(stateId) || !Number.isFinite(regimentId)) return pickText("regiment");
  const regiment = worldContext.pack.states[stateId]?.military?.find(item => item.i === regimentId);
  return regiment?.name ?? pickText("regimentId", { id: regimentId });
}

function formatLabelTooltip(id: string): string {
  const label = parseTypedId(id.replace("-label-", "-"));
  if (!label) return pickText("label");
  const [type, itemId] = label;
  if (type === "state") return getStateName(itemId);
  if (type === "burg") return worldContext.pack.burgs[itemId]?.name ?? pickText("burgId", { id: itemId });
  return pickText("label");
}

function parseTypedId(id: string): [string, number] | null {
  const [type, rawId] = id.split("-");
  const itemId = Number(rawId);
  return type && Number.isFinite(itemId) ? [type, itemId] : null;
}

function formatBiomeTooltip(cellId: number): string {
  const biomeId = worldContext.pack.cells.biomeCode[cellId];
  const name = getBiomeNameLabel(worldContext.biomesData.name[biomeId]) || pickText("biomeId", { id: biomeId });
  return i18n.t("messages.tooltipService.biome", { name });
}

function formatCultureTooltip(cellId: number): string {
  const cultureId = worldContext.pack.cells.culture?.[cellId];
  const culture = worldContext.pack.cultures[cultureId];
  return culture?.name
    ? i18n.t("messages.tooltipService.culture", { name: culture.name })
    : pickText("cultureId", { id: cultureId });
}

function formatReligionTooltip(cellId: number): string {
  const religionId = worldContext.pack.cells.religion?.[cellId];
  const religion = worldContext.pack.religions[religionId];
  if (!religion) return pickText("religionId", { id: religionId });
  const typeLabel = getReligionTypeLabel(religion.type);
  const type =
    religion.type === "Cult" || religion.type === "Heresy"
      ? typeLabel
      : pickText("religionOfType", { type: typeLabel });
  return pickText("religion", { type, name: religion.name });
}

function formatZoneTooltip(cellId: number): string {
  const zone = worldContext.pack.zones.find(item => !item.hidden && item.cells.includes(cellId));
  return zone?.name ?? pickText("zone");
}

function getFallbackPickTooltip(detail: WebglPickDetail): string {
  const fallback = `${capitalize(detail.kind)} ${detail.id}`;
  return detail.cellId === null ? fallback : pickText("fallbackWithCell", { pick: fallback, cell: detail.cellId });
}

function getPickPoint(detail: WebglPickDetail, cellId: number): [number, number] {
  if (detail.coordinate) return [detail.coordinate[0], detail.coordinate[1]];
  return worldContext.pack.cells.p[cellId] ?? [0, 0];
}

function drawWebglSelectionHighlight(detail: WebglPickDetail | null): void {
  d3.select("#debug").selectAll(".webgl-selected").remove();
  if (!detail || detail.cellId === null) return;

  const vertexIds = worldContext.pack.cells.v[detail.cellId] ?? [];
  const points = vertexIds
    .map(vertexId => worldContext.pack.vertices.p[vertexId])
    .filter((point): point is [number, number] => Boolean(point))
    .map(point => point.join(","))
    .join(" ");
  if (!points) return;

  // Styling (stroke/fill) comes from `#debug polygon.webgl-selected` in public/index.css, the same
  // rule used by the SVG province selection highlight (`#debug path.selected` in draw-provinces.ts)
  // so WebGL pick selection reads as the same visual language, not a separate debug-only marker.
  d3.select("#debug")
    .append("polygon")
    .attr("class", "webgl-selected")
    .attr("points", points)
    .attr("vector-effect", "non-scaling-stroke")
    .attr("pointer-events", "none");
}

function showPickChooser(candidates: WebglPickDetail[], clientX: number, clientY: number): void {
  const chooser = getOrCreatePickChooser();
  chooser.replaceChildren();

  const header = document.createElement("div");
  header.className = "map-pick-chooser__header";
  header.textContent = pickText("selectableObjects", { count: candidates.length });
  chooser.append(header);

  const list = document.createElement("div");
  list.className = "map-pick-chooser__list";
  chooser.append(list);

  for (const candidate of candidates) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "map-pick-chooser__item";
    button.dataset.kind = candidate.kind;
    button.dataset.pickId = candidate.id;

    const title = document.createElement("span");
    title.className = "map-pick-chooser__title";
    title.textContent = formatWebglPickTooltip(candidate);

    const meta = document.createElement("span");
    meta.className = "map-pick-chooser__meta";
    meta.textContent = `${candidate.kind} · ${candidate.id}`;

    button.append(title, meta);
    button.addEventListener("click", event => {
      event.stopPropagation();
      hidePickChooser();
      drawWebglSelectionHighlight(candidate);
      selectWebglPickCandidate(candidate);
    });
    list.append(button);
  }

  document.addEventListener("keydown", handlePickChooserKeydown);
  document.addEventListener("pointerdown", handleOutsidePickChooserPointerDown);
  positionPickChooser(chooser, clientX, clientY);
}

function selectWebglPickCandidate(candidate: WebglPickDetail): void {
  const handler = candidate.kind === "extension" ? getExtensionMapPickHandler(candidate.extensionId) : null;
  if (handler?.selectPick) {
    handler.selectPick(candidate);
    return;
  }
  document.dispatchEvent(
    new CustomEvent<WebglPickDetail>("fmg:webgl-map-pick-candidate-selected", { detail: candidate })
  );
}

function getOrCreatePickChooser(): HTMLDivElement {
  const existing = document.getElementById(PICK_CHOOSER_ID);
  if (existing instanceof HTMLDivElement) {
    existing.hidden = false;
    return existing;
  }

  const chooser = document.createElement("div");
  chooser.id = PICK_CHOOSER_ID;
  chooser.className = "map-pick-chooser";
  chooser.hidden = false;
  document.body.append(chooser);
  return chooser;
}

function positionPickChooser(chooser: HTMLDivElement, clientX: number, clientY: number): void {
  chooser.style.left = "0px";
  chooser.style.top = "0px";
  const margin = 8;
  const offset = 12;
  const rect = chooser.getBoundingClientRect();
  const left = Math.min(Math.max(clientX + offset, margin), window.innerWidth - rect.width - margin);
  const top = Math.min(Math.max(clientY + offset, margin), window.innerHeight - rect.height - margin);
  chooser.style.left = `${Math.round(left)}px`;
  chooser.style.top = `${Math.round(top)}px`;
}

export function hidePickChooser(): void {
  const chooser = document.getElementById(PICK_CHOOSER_ID);
  if (chooser) chooser.hidden = true;
  document.removeEventListener("keydown", handlePickChooserKeydown);
  document.removeEventListener("pointerdown", handleOutsidePickChooserPointerDown);
}

function handlePickChooserKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") hidePickChooser();
}

function handleOutsidePickChooserPointerDown(event: PointerEvent): void {
  const chooser = document.getElementById(PICK_CHOOSER_ID);
  if (!chooser || chooser.hidden || chooser.contains(event.target as Node | null)) return;
  hidePickChooser();
}

function parseTrailingNumber(id: string): number | null {
  const match = id.match(/(\d+)$/);
  return match ? Number(match[1]) : null;
}

function parseCellPair(id: string): [number, number] | null {
  const match = id.match(/(\d+)-(\d+)$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

function capitalize(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}
