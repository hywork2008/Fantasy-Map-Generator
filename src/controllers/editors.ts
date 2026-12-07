import * as d3 from "d3";
import { zoomTo } from "@/actions";
import { worldContext } from "@/context/worldContext";
import { findFeatureUnderCoastline } from "@/services/svgHitPriority";
import { viewLayerService as view } from "@/services/viewLayerService";
import { useColorPickerDialogState } from "@/store/colorPickerDialogState";
import { elSelected, setElSelected } from "@/store/editorState";
import { is3DViewActive } from "@/store/viewModeState";
import type { WebglPickDetail } from "@/types/webglPicking";

import { closeDialogs, openDialog } from "@/ui/dialogs/dialogService";
import { parseTransform, rn } from "@/utils";
import { TIME } from "@/utils/debug";
import { EditorBus } from "@/utils/editorBus";
import { getElementById } from "@/utils/nodeUtils";
import { interactionManager } from "./interactionManager";

export { downloadFile, getFileName, uploadFile } from "@/io/fileTransfer";
// Re-export pure helpers so existing callers of controllers/editors still work
export { confirmationDialog, listen } from "@/ui/helpers/editorHelpers";

// ─── Default viewbox events ────────────────────────────────────────────────

function makePanDrag(filter?: (ev: Event) => boolean): d3.DragBehavior<SVGGElement, unknown, unknown> {
  let ox = 0,
    oy = 0,
    bw = 0,
    bh = 0;
  let drag = d3
    .drag<SVGGElement, unknown>()
    .on("start", function (this: SVGGElement, event: d3.D3DragEvent<SVGGElement, unknown, unknown>) {
      const tr = parseTransform(this.getAttribute("transform") ?? "");
      ox = +tr[0] - event.x;
      oy = +tr[1] - event.y;
      const bbox = this.getBBox();
      bw = bbox.width;
      bh = bbox.height;
    })
    .on("drag", function (this: SVGGElement, event: d3.D3DragEvent<SVGGElement, unknown, unknown>) {
      const px = rn(((ox + event.x + bw) / view.svgWidth) * 100, 2);
      const py = rn(((oy + event.y + bh) / view.svgHeight) * 100, 2);
      d3.select(this)
        .attr("transform", `translate(${ox + event.x},${oy + event.y})`)
        .attr("data-x", px)
        .attr("data-y", py);
    });
  if (filter) drag = drag.filter(filter);
  return drag;
}

export function restoreDefaultEvents(): void {
  view.svg.call(view.zoom);
  view.viewbox.style("cursor", "default").on(".drag", null);
  interactionManager.init(
    view.viewbox.node() as Element,
    clicked as (event: MouseEvent) => void,
    onMouseMove as (event: MouseEvent) => void
  );
  interactionManager.resetClickHandler();
  interactionManager.resetMouseMoveHandler();
  view.legend.call(makePanDrag());
  view.svg.call(view.zoom);
}

function clicked(this: Element, event: MouseEvent): void {
  // The map SVG is hidden behind canvas3d while a 3D view (viewMesh/viewGlobe) is active — any
  // click that still reaches this handler (stale DOM state, a reinit race, etc.) must not open an
  // editor the user can't see the context for.
  if (is3DViewActive()) return;

  const el = event.target as Element | null;
  const parent = el?.parentElement;
  const grand = parent?.parentElement;
  const great = grand?.parentElement;
  const ancestor = great?.parentElement;
  if (!ancestor) return;

  // State labels are kept as clickable SVG overlays in hybrid mode. Handle them before
  // a stale WebGL chooser suppression can consume the DOM click.
  if (ancestor.id === "labels" && el?.tagName === "tspan") {
    LabelsEditor.editLabel(el);
    return;
  }

  if (shouldSuppressWebglPickChooserClick(event)) return;

  // The coastline's wide transparent hit stroke paints above #rivers; let a smaller feature
  // under the pointer (river, or route in a legacy layer order) win over the coastline.
  if (grand?.id === "coastline") {
    const under = findFeatureUnderCoastline(el, event.clientX, event.clientY);
    if (under?.kind === "route") {
      RoutesEditor.editRoute(under.el.id);
      return;
    }
    if (under?.kind === "river") {
      RiversEditor.editRiver(under.el.id);
      return;
    }
  }

  if (grand?.id === "emblems") EmblemsEditor.editEmblem(undefined, undefined, el ?? undefined);
  else if (parent?.id === "rivers") RiversEditor.editRiver(el!.id);
  else if (grand?.id === "routes") RoutesEditor.editRoute(el!.id);
  else if (grand?.id === "burgLabels") BurgEditor.editBurg(+(el as SVGElement).dataset.id!);
  else if (grand?.id === "burgIcons") BurgEditor.editBurg(+(el as SVGElement).dataset.id!);
  else if (parent?.id === "ice") IceEditor.editIce(el as SVGElement);
  else if (parent?.id === "terrain") ReliefEditor.editReliefIcon(el as SVGElement);
  else if (grand?.id === "markers" || great?.id === "markers") {
    const markerEl = grand?.id === "markers" ? parent : grand;
    const markerI = markerEl?.id ? +markerEl.id.slice(6) : undefined;
    MarkersEditor.editMarker(markerI);
  } else if (grand?.id === "coastline") CoastlineEditor.editCoastline(event);
  else if (grand?.id === "lakes") LakesEditor.editLake(event);
  else if (great?.id === "armies") RegimentEditor.editRegiment(el?.parentElement ?? undefined);
}

function editWebglPickCandidate(detail: WebglPickDetail): void {
  if (is3DViewActive()) return;
  if (detail.kind === "emblem") editWebglEmblem(detail.id);
  else if (detail.kind === "burgIcon") editWebglBurg(detail.id);
  else if (detail.kind === "label") editWebglLabel(detail.id);
  else if (detail.kind === "marker") editWebglMarker(detail.id);
  else if (detail.kind === "military") editWebglRegiment(detail.id);
  else if (detail.kind === "river") editWebglRiver(detail.id);
  else if (detail.kind === "route") editWebglRoute(detail.id);
  else if (detail.kind === "lake") editWebglLake(detail.id);
  else if (detail.kind === "coastline") editWebglCoastline(detail.id);
  else if (detail.kind === "ice") editWebglIce(detail.id);
}

function editWebglEmblem(id: string): void {
  const match = id.match(/^(burg|province|state)-(\d+)$/);
  if (!match) return;

  const [, type, rawEntityId] = match;
  const entityId = Number(rawEntityId);
  if (!Number.isFinite(entityId)) return;

  if (type === "burg") {
    const burg = worldContext.pack.burgs[entityId];
    if (burg) EmblemsEditor.editEmblem("burg", `burgCOA${entityId}`, burg);
  } else if (type === "province") {
    const province = worldContext.pack.provinces[entityId];
    if (province) EmblemsEditor.editEmblem("province", `provinceCOA${entityId}`, province);
  } else {
    const state = worldContext.pack.states[entityId];
    if (state) EmblemsEditor.editEmblem("state", `stateCOA${entityId}`, state);
  }
}

function editWebglLabel(id: string): void {
  const burgId = parseWebglEntityId(id, /^burg-label-(\d+)$/);
  if (burgId !== null) {
    BurgEditor.editBurg(burgId);
    return;
  }

  const stateId = parseWebglEntityId(id, /^state-label-(\d+)$/);
  if (stateId === null) return;
  const stateLabel = document.querySelector<SVGTSpanElement>(`#stateLabel${stateId} tspan`);
  if (stateLabel) LabelsEditor.editLabel(stateLabel);
}

function editWebglBurg(id: string): void {
  const entityId = parseWebglEntityId(id, /^(?:burg|anchor)-(\d+)$/);
  if (entityId === null) return;
  BurgEditor.editBurg(entityId);
}

function editWebglMarker(id: string): void {
  const entityId = parseWebglEntityId(id, /^marker-(\d+)$/);
  if (entityId === null) return;
  MarkersEditor.editMarker(entityId);
}

function editWebglRegiment(id: string): void {
  const match = id.match(/^regiment-(\d+)-(\d+)/);
  if (!match) return;
  RegimentEditor.editRegimentById(Number(match[1]), Number(match[2]));
}

function editWebglRiver(id: string): void {
  // River picks come from the bank-to-bank polygon layer, whose ids are
  // `river-segment-{index}-{river.i}` (see buildRiverPolygons), so the river id is the
  // trailing number rather than the token immediately after "river-".
  const entityId = parseWebglEntityId(id, /(\d+)$/);
  if (entityId === null) return;
  RiversEditor.editRiver(`river${entityId}`);
}

function editWebglRoute(id: string): void {
  const entityId = parseWebglEntityId(id, /^route-(\d+)$/);
  if (entityId === null) return;
  RoutesEditor.editRoute(`route${entityId}`);
}

function editWebglLake(id: string): void {
  const entityId = parseWebglEntityId(id, /^lake-(?:outline-)?(\d+)$/);
  if (entityId === null) return;
  LakesEditor.editLakeById(entityId);
}

function editWebglCoastline(id: string): void {
  const entityId = parseWebglEntityId(id, /^coastline-(\d+)$/);
  if (entityId === null) return;
  CoastlineEditor.editCoastlineById(entityId);
}

function editWebglIce(id: string): void {
  const ice = parseWebglIceId(id);
  if (!ice) return;
  IceEditor.editIceById(ice.id, ice.isGlacier);
}

function parseWebglIceId(id: string): { id: number; isGlacier: boolean } | null {
  const match = id.match(/^(glacier|iceberg)-(\d+)$/);
  if (!match) return null;
  const entityId = Number(match[2]);
  if (!Number.isFinite(entityId)) return null;
  return { id: entityId, isGlacier: match[1] === "glacier" };
}

function parseWebglEntityId(id: string, pattern: RegExp): number | null {
  const match = id.match(pattern);
  if (!match) return null;
  const entityId = Number(match[1]);
  return Number.isFinite(entityId) ? entityId : null;
}

// ─── WebGL pick -> controller drag adapter ─────────────────────────────────
// Markers and ice render as deck.gl data in webglHybrid mode, so there is no visible SVG element
// for their editors to attach a d3-drag behavior to. deckRenderer.ts asks this predicate before
// starting a drag gesture (only an already-open/selected entity is drag-eligible, matching the SVG
// flow) and dispatches fmg:webgl-map-drag-start/-drag/-drag-end for the listeners below to apply.
function isWebglDragTarget(detail: WebglPickDetail): boolean {
  if (detail.kind === "marker") {
    const entityId = parseWebglEntityId(detail.id, /^marker-(\d+)$/);
    return entityId !== null && MarkersEditor.isDragTarget(entityId);
  }
  if (detail.kind === "ice") {
    const ice = parseWebglIceId(detail.id);
    return ice !== null && IceEditor.isDragTarget(ice.id, ice.isGlacier);
  }
  return false;
}

registerWebglDragTargetPredicate(isWebglDragTarget);
registerWebglDragAvailability(() => MarkersEditor.hasDragTarget() || IceEditor.hasDragTarget());

function withWebglDragMarkerId(
  detail: WebglDragDetail,
  fn: (markerId: number, coordinate: [number, number]) => void
): void {
  if (detail.kind !== "marker") return;
  const markerId = parseWebglEntityId(detail.id, /^marker-(\d+)$/);
  if (markerId === null) return;
  fn(markerId, detail.coordinate);
}

document.addEventListener("fmg:webgl-map-drag-start", (e: Event) => {
  withWebglDragMarkerId((e as CustomEvent<WebglDragDetail>).detail, (markerId, coordinate) =>
    MarkersEditor.beginWebglMarkerDrag(markerId, coordinate)
  );
});
document.addEventListener("fmg:webgl-map-drag", (e: Event) => {
  withWebglDragMarkerId((e as CustomEvent<WebglDragDetail>).detail, (markerId, coordinate) =>
    MarkersEditor.updateWebglMarkerDrag(markerId, coordinate, false)
  );
});
document.addEventListener("fmg:webgl-map-drag-end", (e: Event) => {
  withWebglDragMarkerId((e as CustomEvent<WebglDragDetail>).detail, (markerId, coordinate) =>
    MarkersEditor.updateWebglMarkerDrag(markerId, coordinate, true)
  );
});

function withWebglDragIce(detail: WebglDragDetail, fn: (iceId: number, coordinate: [number, number]) => void): void {
  if (detail.kind !== "ice") return;
  const ice = parseWebglIceId(detail.id);
  if (!ice) return;
  fn(ice.id, detail.coordinate);
}

document.addEventListener("fmg:webgl-map-drag-start", (e: Event) => {
  withWebglDragIce((e as CustomEvent<WebglDragDetail>).detail, (iceId, coordinate) =>
    IceEditor.beginWebglIceDrag(iceId, coordinate)
  );
});
document.addEventListener("fmg:webgl-map-drag", (e: Event) => {
  withWebglDragIce((e as CustomEvent<WebglDragDetail>).detail, (iceId, coordinate) =>
    IceEditor.updateWebglIceDrag(iceId, coordinate)
  );
});
document.addEventListener("fmg:webgl-map-drag-end", (e: Event) => {
  withWebglDragIce((e as CustomEvent<WebglDragDetail>).detail, (iceId, coordinate) =>
    IceEditor.updateWebglIceDrag(iceId, coordinate)
  );
});

export function unselect(): void {
  EditorBus.restoreDefaultEvents();
  if (!elSelected) return;
  elSelected!.call(d3.drag<Element, unknown>().on("drag", null)).attr("class", null);
  view.debug.selectAll("*").remove();
  view.viewbox.style("cursor", "default");
  setElSelected(null);
}

export { closeDialogs };

// ─── Brush circle ──────────────────────────────────────────────────────────
// drag-feedback: direct SVG manipulation intentional for perf — called on every mousemove

export function moveCircle(x: number, y: number, r = 20): void {
  const circle = getElementById("brushCircle");
  if (!circle) {
    view.debug
      .node()!
      .insertAdjacentHTML("afterBegin" as InsertPosition, `<circle id="brushCircle" cx=${x} cy=${y} r=${r}></circle>`);
  } else {
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
    circle.setAttribute("r", String(r));
  }
}

import i18n from "@/i18n";
import { registerWebglDragAvailability, registerWebglDragTargetPredicate } from "@/renderers/webgl/deckRenderer";
import { onMouseMove, shouldSuppressWebglPickChooserClick } from "@/services/mapInteraction";
import { tip } from "@/services/tooltipService";
import type { WebglDragDetail } from "@/types/webglPicking";
import { removeCircle } from "@/ui/helpers/domUtils";
import * as BurgEditor from "./burg-editor";
import * as CoastlineEditor from "./coastline-editor";
import * as CulturesEditor from "./cultures-editor";
import * as EmblemsEditor from "./emblems-editor";
import * as IceEditor from "./ice-editor";
import * as LabelsEditor from "./labels-editor";
import * as LakesEditor from "./lakes-editor";
import * as MarkersEditor from "./markers-editor";
import * as RegimentEditor from "./regiment-editor";
import * as ReliefEditor from "./relief-editor";
import * as ReligionsEditor from "./religions-editor";
import * as RiversEditor from "./rivers-editor";
import * as RoutesEditor from "./routes-editor";
import * as StatesEditor from "./states-editor";

export { removeCircle } from "@/ui/helpers/domUtils";

// ─── Misc editor utilities ────────────────────────────────────────────────

// ─── Legend ────────────────────────────────────────────────────────────────

export function drawLegend(name: string, data: Array<[string | number, string, string]>): void {
  view.legend.selectAll("*").remove();
  view.legend.attr("data", data.join("|"));

  const itemsInCol = +getRequiredInputElement("styleLegendColItems").value;
  const fontSize = +view.legend.attr("font-size");
  const backClr = getRequiredInputElement("styleLegendBack").value;
  const opacity = +getRequiredInputElement("styleLegendOpacity").value;

  const lineHeight = Math.round(fontSize * 1.7);
  const colorBoxSize = Math.round(fontSize / 1.7);
  const colOffset = fontSize;
  const vOffset = fontSize / 2;

  const boxes = view.legend
    .append("g")
    .attr("stroke-width", 0.5)
    .attr("stroke", "#111111")
    .attr("stroke-dasharray", "none");
  const labels = view.legend.append("g").attr("fill", "#000000").attr("stroke", "none");

  const columns = Math.ceil(data.length / itemsInCol);
  for (let column = 0, i = 0; column < columns; column++) {
    const linesInColumn = Math.ceil(data.length / columns);
    const offset = column ? colOffset * 2 + (view.legend.node() as SVGGElement).getBBox().width : colOffset;

    for (let l = 0; l < linesInColumn && data[i]; l++, i++) {
      boxes
        .append("rect")
        .attr("fill", data[i][1])
        .attr("x", offset)
        .attr("y", lineHeight + l * lineHeight + vOffset)
        .attr("width", colorBoxSize)
        .attr("height", colorBoxSize);

      labels
        .append("text")
        .attr("text-rendering", "optimizeSpeed")
        .text(data[i][2])
        .attr("x", offset + colorBoxSize * 1.6)
        .attr("y", fontSize / 1.6 + lineHeight + l * lineHeight + vOffset);
    }
  }

  const labelOffset = colOffset + (view.legend.node() as SVGGElement).getBBox().width / 2;
  labels
    .append("text")
    .attr("text-rendering", "optimizeSpeed")
    .attr("text-anchor", "middle")
    .attr("font-weight", "bold")
    .attr("font-size", "1.2em")
    .attr("id", "legendLabel")
    .text(name)
    .attr("x", labelOffset)
    .attr("y", fontSize * 1.1 + vOffset / 2);

  const bbox = (view.legend.node() as SVGGElement).getBBox();
  const width = bbox.width + colOffset * 2;
  const height = bbox.height + colOffset / 2 + vOffset;

  view.legend
    .insert("rect", ":first-child")
    .attr("id", "legendBox")
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", width)
    .attr("height", height)
    .attr("fill", backClr)
    .attr("fill-opacity", opacity);

  fitLegendBox();
}

export function fitLegendBox(): void {
  if (!view.legend.selectAll("*").size()) return;
  const px = Number.isNaN(+view.legend.attr("data-x")) ? 99 : +view.legend.attr("data-x") / 100;
  const py = Number.isNaN(+view.legend.attr("data-y")) ? 93 : +view.legend.attr("data-y") / 100;
  const bbox = (view.legend.node() as SVGGElement).getBBox();
  const x = rn(view.svgWidth * px - bbox.width);
  const y = rn(view.svgHeight * py - bbox.height);
  view.legend.attr("transform", `translate(${x},${y})`);
}

export function redrawLegend(): void {
  if (view.legend.select("rect").size()) {
    const name = view.legend.select("#legendLabel").text();
    const data = view.legend
      .attr("data")
      .split("|")
      .map((l: string) => l.split(",") as [string, string, string]);
    EditorBus.drawLegend(name, data);
  }
}

export function clearLegend(): void {
  view.legend.selectAll("*").remove();
  view.legend.attr("data", null);
}

function getRequiredElementById<T extends Element>(id: string, kind = "Element"): T {
  const element = getElementById<T>(id);
  if (!element) throw new Error(`${kind} #${id} is not found`);
  return element;
}

function getRequiredInputElement(id: string): HTMLInputElement {
  return getRequiredElementById<HTMLInputElement>(id, "Input element");
}

// ─── Fogging ───────────────────────────────────────────────────────────────

export function fog(id: string, path: string): void {
  if (view.defs.select(`#fog #${id}`).size()) return;
  const fadeIn = d3.transition().duration(2000).ease(d3.easeSinInOut);
  if (view.defs.select("#fog path").size()) {
    view.defs
      .select("#fog")
      .append("path")
      .attr("d", path)
      .attr("id", id)
      .attr("opacity", 0)
      .transition(fadeIn)
      .attr("opacity", 1);
  } else {
    view.defs.select("#fog").append("path").attr("d", path).attr("id", id).attr("opacity", 1);
    const opacity = view.fogging!.attr("opacity");
    view.fogging!.style("display", "block").attr("opacity", 0).transition(fadeIn).attr("opacity", opacity);
  }
}

export function unfog(id?: string): void {
  let el = id ? view.defs.select(`#fog #${id}`) : (view.defs.select(null) as ReturnType<typeof view.defs.select>);
  if (!id || !el.size()) el = view.defs.select("#fog").selectAll("path") as typeof el;
  el.remove();
  if (!view.defs.selectAll("#fog path").size()) view.fogging!.style("display", "none");
}

document.addEventListener("fmg:open-picker", (e: Event) => {
  const detail = (e as CustomEvent<{ fill: string }>).detail;
  useColorPickerDialogState.getState().open(detail.fill, EditorBus._pickerCallback!);
  openDialog("colorPicker");
});

// getFileName, downloadFile, uploadFile are re-exported from @/io/fileTransfer

function getBBox(element: SVGRectElement): { x: number; y: number; width: number; height: number } {
  return {
    x: +element.getAttribute("x")!,
    y: +element.getAttribute("y")!,
    width: +element.getAttribute("width")!,
    height: +element.getAttribute("height")!
  };
}

export function highlightElement(element: Element, zoom?: number): void {
  if (view.debug.select(".highlighted").size()) return;
  const box =
    element.tagName === "svg" ? getBBox(element as SVGRectElement) : (element as SVGGraphicsElement).getBBox();
  const transform = element.getAttribute("transform") ?? null;
  const enter = d3.transition().duration(1000).ease(d3.easeBounceOut);

  const highlight = view.debug
    .append("rect")
    .attr("x", box.x)
    .attr("y", box.y)
    .attr("width", box.width)
    .attr("height", box.height);
  highlight.classed("highlighted", true).attr("transform", transform);
  highlight
    .transition(enter)
    .style("outline-offset", "0px")
    .transition()
    .duration(500)
    .ease(d3.easeLinear)
    .style("outline-color", "transparent")
    .delay(1000)
    .remove();

  if (zoom) {
    const tr = parseTransform(transform ?? "");
    let x = box.x + box.width / 2;
    if (tr[0]) x += +tr[0];
    let y = box.y + box.height / 2;
    if (tr[1]) y += +tr[1];
    zoomTo(x, y, view.scale > 2 ? view.scale : zoom, 1600);
  }
}

// ─── Icon selector ─────────────────────────────────────────────────────────

export function selectIcon(initial: string, callback: (value: string) => void): void {
  if (!callback) return;
  openDialog("iconSelector", { onClose: () => callback(initial) });

  const table = getRequiredElementById<HTMLTableElement>("iconTable");
  const iconInput = getRequiredElementById<HTMLInputElement>("iconInput");
  iconInput.value = initial;

  if (table.rows.length === 0) {
    const icons = [
      "⚔️",
      "🏹",
      "🐴",
      "💣",
      "🌊",
      "🎯",
      "⚓",
      "🔮",
      "📯",
      "⚒️",
      "🛡️",
      "👑",
      "⚜️",
      "☠️",
      "🎆",
      "🗡️",
      "🔪",
      "⛏️",
      "🔥",
      "🩸",
      "💧",
      "🐾",
      "🎪",
      "🏰",
      "🏯",
      "⛓️",
      "❤️",
      "💘",
      "💜",
      "📜",
      "🔔",
      "🔱",
      "💎",
      "🌈",
      "🌠",
      "✨",
      "💥",
      "☀️",
      "🌙",
      "⚡",
      "❄️",
      "♨️",
      "🎲",
      "🚨",
      "🌉",
      "🗻",
      "🌋",
      "🧱",
      "⚖️",
      "✂️",
      "🎵",
      "👗",
      "🎻",
      "🎨",
      "🎭",
      "⛲",
      "💉",
      "📖",
      "📕",
      "🎁",
      "💍",
      "⏳",
      "🕸️",
      "⚗️",
      "☣️",
      "☢️",
      "🔰",
      "🎖️",
      "🚩",
      "🏳️",
      "🏴",
      "💪",
      "✊",
      "👊",
      "🤜",
      "🤝",
      "🙏",
      "🧙",
      "🧙‍♀️",
      "💂",
      "🤴",
      "🧛",
      "🧟",
      "🧞",
      "🧝",
      "👼",
      "👻",
      "👺",
      "👹",
      "🦄",
      "🐲",
      "🐉",
      "🐎",
      "🦓",
      "🐺",
      "🦊",
      "🐱",
      "🐈",
      "🦁",
      "🐯",
      "🐅",
      "🐆",
      "🐕",
      "🦌",
      "🐵",
      "🐒",
      "🦍",
      "🦅",
      "🕊️",
      "🐓",
      "🦇",
      "🦜",
      "🐦",
      "🦉",
      "🐮",
      "🐄",
      "🐂",
      "🐃",
      "🐷",
      "🐖",
      "🐗",
      "🐏",
      "🐑",
      "🐐",
      "🐫",
      "🦒",
      "🐘",
      "🦏",
      "🐭",
      "🐁",
      "🐀",
      "🐹",
      "🐰",
      "🐇",
      "🦔",
      "🐸",
      "🐊",
      "🐢",
      "🦎",
      "🐍",
      "🐳",
      "🐬",
      "🦈",
      "🐠",
      "🐙",
      "🦑",
      "🐌",
      "🦋",
      "🐜",
      "🐝",
      "🐞",
      "🦗",
      "🕷️",
      "🦂",
      "🦀",
      "🌳",
      "🌲",
      "🎄",
      "🌴",
      "🍂",
      "🍁",
      "🌵",
      "☘️",
      "🍀",
      "🌿",
      "🌱",
      "🌾",
      "🍄",
      "🌽",
      "🌸",
      "🌹",
      "🌻",
      "🍒",
      "🍏",
      "🍇",
      "🍉",
      "🍅",
      "🍓",
      "🥔",
      "🥕",
      "🥩",
      "🍗",
      "🍞",
      "🍻",
      "🍺",
      "🍲",
      "🍷"
    ];

    let row: HTMLTableRowElement | undefined;
    for (let i = 0; i < icons.length; i++) {
      if (i % 17 === 0) row = table.insertRow((i / 17) | 0);
      row!.insertCell(i % 17).textContent = icons[i];
    }

    const externalResources = new Set<string>();
    const isExternal = (url: string) => url.startsWith("http") || url.startsWith("data:image");

    (worldContext.options.military as Array<{ icon: string }>)?.forEach(unit => {
      if (isExternal(unit.icon)) externalResources.add(unit.icon);
    });
    worldContext.pack.states.forEach(state => {
      state?.military?.forEach(regiment => {
        if (regiment.icon && isExternal(regiment.icon)) externalResources.add(regiment.icon);
      });
    });
    externalResources.forEach(addExternalImage);
  }

  iconInput.oninput = () => callback(iconInput.value);

  table.onclick = (e: MouseEvent) => {
    const td = e.target as HTMLElement;
    if (td.tagName === "TD") {
      iconInput.value = td.textContent!;
      callback(iconInput.value);
    }
  };

  table.onmouseover = (e: MouseEvent) => {
    const td = e.target as HTMLElement;
    if (td.tagName === "TD") tip(i18n.t("messages.editors.clickSelectIcon", { textContent: td.textContent }));
  };

  function addExternalImage(url: string) {
    const addedIcons = getRequiredElementById<HTMLElement>("addedIcons");
    const image = document.createElement("div");
    image.style.cssText = `width: 2.2em; height: 2.2em; background-size: cover; background-image: url(${url})`;
    addedIcons.appendChild(image);
    image.onclick = () => callback(url);
  }

  const addImageBtn = getRequiredElementById<HTMLButtonElement>("addImage");
  addImageBtn.onclick = () => {
    const urlInput = addImageBtn.previousElementSibling as HTMLInputElement;
    const url = urlInput.value;
    if (!url) return tip(i18n.t("messages.editors.enterImageUrlAdd"), false, "error", 4000);
    if (!url.match(/^((http|https):\/\/)|data:image\//))
      return tip(i18n.t("messages.editors.enterValidUrl"), false, "error", 4000);
    addExternalImage(url);
    callback(url);
    urlInput.value = "";
  };

  getRequiredElementById<HTMLElement>("addedIcons")
    .querySelectorAll<HTMLElement>("div")
    .forEach(div => {
      div.onclick = () => callback(div.style.backgroundImage.slice(5, -2));
    });

  openDialog("iconSelector"); // Refresh dialog bounds if needed
}

// ─── Area / units ──────────────────────────────────────────────────────────

export { fitContent, getArea, getAreaUnit } from "@/ui/helpers/domUtils";

// confirmationDialog and listen are re-exported from @/ui/helpers/editorHelpers

// ─── Refresh all open editors ─────────────────────────────────────────────

export function refreshAllEditors(): void {
  TIME && console.time("refreshAllEditors");
  document.dispatchEvent(new CustomEvent("fmg:refresh-editors"));
  TIME && console.timeEnd("refreshAllEditors");
}

// ─── Dynamic editor launchers ─────────────────────────────────────────────

export function editStates(): void {
  if (view.customization) return;
  StatesEditor.open();
}

export function editCultures(): void {
  if (view.customization) return;
  CulturesEditor.open();
}

export function editReligions(): void {
  if (view.customization) return;
  ReligionsEditor.open();
}

export function editCoastlineSettings(): void {
  if (view.customization) return;
  CoastlineEditor.coastlineEditor.open();
}

// CustomEvent Listeners
document.addEventListener("fmg:unfog", () => unfog());
document.addEventListener("fmg:clear-legend", () => clearLegend());
document.addEventListener("fmg:redraw-legend", () => redrawLegend());
document.addEventListener("fmg:restore-default-events", () => restoreDefaultEvents());
document.addEventListener("fmg:unselect", () => unselect());
document.addEventListener("fmg:move-circle", (e: Event) => {
  const { x, y, r } = (e as CustomEvent<{ x: number; y: number; r: number }>).detail;
  moveCircle(x, y, r);
});
document.addEventListener("fmg:edit-river", (e: Event) => {
  const { id } = (e as CustomEvent<{ id: string }>).detail;
  RiversEditor.editRiver(id);
});
document.addEventListener("fmg:webgl-map-pick-candidate-selected", (e: Event) => {
  editWebglPickCandidate((e as CustomEvent<WebglPickDetail>).detail);
});
document.addEventListener("fmg:edit-states", () => editStates());
document.addEventListener("fmg:remove-circle", () => removeCircle());
document.addEventListener("fmg:highlight-element", (e: Event) => {
  const { element, zoom } = (e as CustomEvent<{ element: Element; zoom?: number }>).detail;
  highlightElement(element, zoom);
});
document.addEventListener("fmg:select-icon", (e: Event) => {
  const { initial } = (e as CustomEvent<{ initial: string }>).detail;
  const cb = EditorBus._iconCallback;
  if (cb) selectIcon(initial, cb);
});

// Register calculate-friendly-grid-size

// Register fit-legend-box event
document.addEventListener("fmg:fit-legend-box", () => {
  fitLegendBox();
});
