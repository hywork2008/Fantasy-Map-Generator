import type { Selection } from "d3";
import * as d3 from "d3";
import { viewContext } from "./context/viewContext";
import { worldContext } from "./context/worldContext";
import { MAP_LAYERS, type MapLayerChildDef, type MapLayerDef } from "./renderers/layers";
import { getElementById } from "./utils/nodeUtils";

function createOrAcquireWebglCanvas(mapSvgEl: SVGSVGElement): HTMLCanvasElement {
  const existing = document.getElementById("webglMapCanvas");
  if (existing instanceof HTMLCanvasElement) return existing;

  const canvas = document.createElement("canvas");
  canvas.id = "webglMapCanvas";
  canvas.setAttribute("aria-hidden", "true");
  mapSvgEl.parentElement?.insertBefore(canvas, mapSvgEl);
  return canvas;
}

type Group = Selection<SVGGElement, unknown, null, undefined>;

function appendLayerGroup(
  parent: Selection<SVGElement, unknown, null, undefined>,
  def: { readonly id: string; readonly hidden?: boolean; readonly className?: string },
  attrs?: Readonly<Record<string, string>>
): Group {
  const group = parent.append("g").attr("id", def.id) as Group;
  for (const [name, value] of Object.entries(attrs ?? {})) group.attr(name, value);
  if (def.className) group.classed(def.className, true);
  if (def.hidden) group.style("display", "none");
  return group;
}

const asChild = (child: string | MapLayerChildDef): MapLayerChildDef =>
  typeof child === "string" ? { id: child } : child;

/** `ViewContext` entries of one listed layer and its children. */
function collectViewEntries(def: MapLayerDef, group: Group, entries: Record<string, Group>): void {
  if (def.svgId && def.inView !== false) entries[def.svgId] = group;
  for (const child of def.children ?? []) {
    const { id, inView } = asChild(child);
    if (inView) entries[id] = group.select<SVGGElement>(`#${id}`) as Group;
  }
}

/**
 * Creates all host SVG <g> layers listed in `MAP_LAYERS` in paint order and populates viewContext.
 * Called once during the synchronous SVG setup phase in app startup (before any renderer runs).
 */
export function createViewLayers(): void {
  const mapSvgEl = getElementById<SVGSVGElement>("map");
  if (!mapSvgEl) throw new Error("Map SVG root #map is not found");

  const webglCanvas = createOrAcquireWebglCanvas(mapSvgEl);
  const svg = d3.select<SVGSVGElement, unknown>(mapSvgEl) as Selection<SVGSVGElement, unknown, null, undefined>;
  const defs = svg.select("#deftemp") as Selection<SVGDefsElement, unknown, null, undefined>;
  const viewbox = svg.select("#viewbox") as Group;
  const entries: Record<string, Group> = {};

  for (const def of MAP_LAYERS) {
    if (def.kind !== "svg" || !def.svgId) continue;
    const parent = (def.parent === "svg" ? svg : viewbox) as unknown as Selection<SVGElement, unknown, null, undefined>;
    const group = def.static
      ? (parent.select<SVGGElement>(`#${def.svgId}`) as Group)
      : appendLayerGroup(parent, { id: def.svgId, hidden: def.hidden }, def.attrs);
    if (!def.static) {
      for (const child of def.children ?? [])
        appendLayerGroup(group as unknown as Selection<SVGElement, unknown, null, undefined>, asChild(child));
    }
    collectViewEntries(def, group, entries);
  }

  entries.compass.append("use").attr("xlink:href", "#defs-compass-rose");
  entries.fogging.append("rect").attr("x", 0).attr("y", 0).attr("width", "100%").attr("height", "100%");
  entries.fogging
    .append("rect")
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", "100%")
    .attr("height", "100%")
    .attr("fill", "#e8f0f6")
    .attr("filter", "url(#splotch)");

  Object.assign(viewContext, { svg, webglCanvas, defs, viewbox, ...entries, viewX: 0, viewY: 0 });
}

/**
 * Appends the size-dependent background rects to landmass, oceanPattern, and oceanLayers.
 * Must be called after worldContext.graphWidth / graphHeight are set.
 */
export function populateSizeRects(): void {
  const { graphWidth, graphHeight } = worldContext;
  viewContext.landmass.append("rect").attr("x", 0).attr("y", 0).attr("width", graphWidth).attr("height", graphHeight);
  viewContext.oceanPattern
    .append("rect")
    .attr("fill", "url(#oceanic)")
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", graphWidth)
    .attr("height", graphHeight);
  viewContext.oceanLayers
    .append("rect")
    .attr("id", "oceanBase")
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", graphWidth)
    .attr("height", graphHeight);
}

export interface BindViewLayersOptions {
  /**
   * When true (default), create/acquire `#webglMapCanvas` next to the map root.
   * Export rebinds an offscreen clone and must leave the live deck canvas alone.
   */
  updateWebglCanvas?: boolean;
  /**
   * When true (default), dispatch `fmg:map-layers-reinitialized` so extensions
   * re-acquire layers. Offscreen export rebinds must not fire this.
   */
  dispatchReinit?: boolean;
}

/** The listed node of `def` among the children of `parent`, searched anywhere below it. */
function findLayerNode(parent: Element, id: string): SVGGElement | null {
  return parent.querySelector<SVGGElement>(`#${CSS.escape(id)}`);
}

/**
 * Re-selects host SVG layers from the given map root and updates `viewContext`
 * in place. Used after saved-map SVG load and for offscreen export rebinding.
 *
 * Layers and child groups missing from older saves are created at their listed place (right
 * after the previous listed layer that exists). Saved layers keep their order, except `pin`
 * layers, which move back next to their listed neighbour.
 */
export function bindViewLayersFromSvg(mapSvgEl: SVGSVGElement, options: BindViewLayersOptions = {}): void {
  const updateWebglCanvas = options.updateWebglCanvas !== false;
  const dispatchReinit = options.dispatchReinit !== false;
  const webglCanvas = updateWebglCanvas ? createOrAcquireWebglCanvas(mapSvgEl) : viewContext.webglCanvas;
  const svg = d3.select<SVGSVGElement, unknown>(mapSvgEl) as unknown as Selection<
    SVGSVGElement,
    unknown,
    null,
    undefined
  >;
  const defs = svg.select("#deftemp") as Selection<SVGDefsElement, unknown, null, undefined>;
  const viewbox = svg.select("#viewbox") as Group;
  const viewboxNode = viewbox.node();
  const entries: Record<string, Group> = {};

  const listed = MAP_LAYERS.filter(def => def.kind === "svg" && def.svgId);
  const parentOf = (def: MapLayerDef): Element | null => (def.parent === "svg" ? mapSvgEl : viewboxNode);
  const siblings = (def: MapLayerDef) => listed.filter(other => other.parent === def.parent);
  const nodeOf = (def: MapLayerDef): SVGGElement | null => {
    const parent = parentOf(def);
    return parent && def.svgId ? findLayerNode(parent, def.svgId) : null;
  };
  /** The nearest listed sibling before (-1) or after (+1) `def` that exists under `parent`. */
  const nearestExisting = (def: MapLayerDef, parent: Element, step: 1 | -1): SVGGElement | null => {
    const list = siblings(def);
    for (let i = list.indexOf(def) + step; i >= 0 && i < list.length; i += step) {
      const node = nodeOf(list[i]);
      if (node?.parentNode === parent) return node;
    }
    return null;
  };

  for (const def of listed) {
    const parent = parentOf(def);
    if (!parent || !def.svgId) continue;
    let node = findLayerNode(parent, def.svgId);
    if (!node && !def.static) {
      node = document.createElementNS("http://www.w3.org/2000/svg", "g");
      node.id = def.svgId;
      for (const [name, value] of Object.entries(def.attrs ?? {})) node.setAttribute(name, value);
      if (def.hidden) node.style.display = "none";
      // After the previous listed layer, so a missing layer lands above the layer it is listed after.
      const previous = nearestExisting(def, parent, -1);
      parent.insertBefore(node, previous ? previous.nextSibling : nearestExisting(def, parent, 1));
    }
    if (node && def.pin && node.parentNode === parent) {
      const list = siblings(def);
      const index = list.indexOf(def);
      const neighbour = def.pin === "before" ? list[index + 1] : list[index - 1];
      const neighbourNode = neighbour ? nodeOf(neighbour) : null;
      if (neighbourNode?.parentNode === parent) {
        const target = def.pin === "before" ? neighbourNode : neighbourNode.nextSibling;
        if (target !== node) parent.insertBefore(node, target);
      }
    }
    if (node && !def.static) {
      const children = (def.children ?? []).map(asChild);
      children.forEach((child, index) => {
        if (findLayerNode(node as SVGGElement, child.id)) return;
        const created = document.createElementNS("http://www.w3.org/2000/svg", "g");
        created.id = child.id;
        if (child.className) created.classList.add(child.className);
        if (child.hidden) created.style.display = "none";
        const next = children
          .slice(index + 1)
          .map(other => findLayerNode(node as SVGGElement, other.id))
          .find(other => other?.parentNode === node);
        (node as SVGGElement).insertBefore(created, next ?? null);
      });
    }
    collectViewEntries(def, d3.select(node) as unknown as Group, entries);
  }

  // Pre-1.125.x saves used #markets; rename in-place so subsequent saves use the new id.
  // The economy extension's reinit hook will re-acquire #marketsLayer after this rename.
  if (!viewbox.select("#marketsLayer").size()) {
    viewbox.select<SVGGElement>("#markets").attr("id", "marketsLayer");
  }

  Object.assign(viewContext, { svg, webglCanvas, defs, viewbox, ...entries });

  if (dispatchReinit) {
    document.dispatchEvent(new CustomEvent("fmg:map-layers-reinitialized"));
  }
}

/**
 * Re-selects all host SVG layers from the live `#map` after a saved map SVG is
 * loaded, then updates viewContext in-place so all existing references stay valid.
 */
export function reinitializeMapLayers(): void {
  const mapSvgEl = getElementById<SVGSVGElement>("map");
  if (!mapSvgEl) throw new Error("Map SVG root #map is not found");
  bindViewLayersFromSvg(mapSvgEl);
}
