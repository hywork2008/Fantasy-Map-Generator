import type { Selection } from "d3";
import * as d3 from "d3";
import JSZip from "jszip";
import { appServices } from "@/context/appServices";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { Rivers } from "@/generators/river-generator";
import i18n from "@/i18n";
import { drawScaleBar, fitScaleBar } from "@/renderers/index";
import { layerIsOn } from "@/runtime/layerVisibility";
import { getCellPopulation } from "@/services/cellInfoService";
import { fonts, loadFontsAsDataURI } from "@/services/fonts";
import { getFriendlyHeight } from "@/services/heightFormat";
import { withOffscreenSvgExport } from "@/services/svgSnapshot";
import { tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { connectVertices, createObjectURL, getBase64, getCoordinates, revokeObjectURL, rn, unique } from "@/utils";
import { getColor, getColorScheme } from "@/utils/colorUtils";
import { ERROR, TIME } from "@/utils/debug";
import { getGridPolygon } from "@/utils/graphUtils";
import { getElementById } from "@/utils/nodeUtils";
import { downloadFile, getFileName } from "./fileTransfer";

type AnySelection = Selection<SVGSVGElement, unknown, null, undefined>;

interface ImageExportOptions {
  resolution?: number;
}

interface PngTilesExportOptions {
  tilesX?: number;
  tilesY?: number;
  scale?: number;
  onStatus?: (message: string) => void;
}

function getResolutionValue(explicitResolution?: number): number {
  if (explicitResolution && explicitResolution > 0) return explicitResolution;
  const resolutionInput = document.getElementById("pngResolutionInput") as HTMLInputElement | null;
  return +(resolutionInput?.value ?? "") || 1;
}

/**
 * Strip offscreen-parking styles that withOffscreenSvgExport applies to the temporary #map
 * clone (position:fixed; left:-100000px; visibility:hidden). Those attributes must never reach
 * a serialized SVG blob used as an image source — browsers honour left:-100000px on the root
 * and rasterize an empty frame.
 */
export function normalizeMapExportCloneStyles(cloneEl: SVGSVGElement): void {
  cloneEl.removeAttribute("data-fmg-offscreen-export");
  cloneEl.style.position = "static";
  cloneEl.style.left = "auto";
  cloneEl.style.top = "auto";
  cloneEl.style.right = "auto";
  cloneEl.style.bottom = "auto";
  cloneEl.style.transform = "none";
  cloneEl.style.visibility = "visible";
  cloneEl.style.pointerEvents = "auto";
}

/**
 * Clears 2D zoom-culling / layer-hide state so a mesh full-map raster includes painted content.
 * Also restores `font-size` from `data-size` so dampened zoom styles do not shrink labels into
 * invisibility on the overview-scale 3D terrain texture.
 */
function unhideSvgExportSubtree(
  clone: d3.Selection<SVGSVGElement, unknown, null, undefined>,
  rootSelector: string
): void {
  const root = clone.select(rootSelector);
  if (root.empty()) return;

  root
    .classed("hidden", false)
    .classed("fmg-layer-hidden", false)
    .attr("display", null)
    .style("display", null)
    .style("visibility", null);

  root.selectAll(".hidden").classed("hidden", false);
  root.selectAll(".fmg-layer-hidden").classed("fmg-layer-hidden", false);

  root.selectAll<Element, unknown>("*").each(function () {
    if (!(this instanceof SVGElement || this instanceof HTMLElement)) return;
    if (this.style.display === "none") this.style.display = "";
    if (this.style.visibility === "hidden") this.style.visibility = "";
    if (this.hasAttribute("display") && this.getAttribute("display") === "none") {
      this.removeAttribute("display");
    }
    // Zoom dampening rewrites font-size; data-size holds the authoring size used for full-map bake.
    const dataSize = this.getAttribute("data-size");
    if (dataSize && Number(dataSize) > 0) {
      this.setAttribute("font-size", dataSize);
    }
  });
}

// ─── Image exports ────────────────────────────────────────────────────────────

export async function exportToSvg(): Promise<void> {
  TIME && console.time("exportToSvg");
  try {
    const url = await getMapURL("svg", { fullMap: true });
    const link = document.createElement("a");
    link.download = `${getFileName()}.svg`;
    link.href = url;
    link.click();
    const message = `${link.download} is saved. Open 'Downloads' screen (CTRL + J) to check`;
    tip(message, true, "success", 5000);
  } catch (error) {
    ERROR && console.error(error);
    tip(
      i18n.t("messages.export.svgExportFailed", {
        value: (error as Error)?.message || i18n.t("messages.common.unknownError")
      }),
      true,
      "error",
      5000
    );
  } finally {
    TIME && console.timeEnd("exportToSvg");
  }
}

export async function exportToPng(options: ImageExportOptions = {}): Promise<void> {
  TIME && console.time("exportToPng");
  try {
    const link = document.createElement("a");
    const resolution = getResolutionValue(options.resolution);
    const blob = await getVisibleMapRaster("image/png", resolution);

    link.download = `${getFileName()}.png`;
    link.href = createObjectURL(blob);
    link.click();
    window.setTimeout(() => {
      revokeObjectURL(link.href);
    }, 1000);

    tip(i18n.t("messages.export.savedOpenDownloadsScreen", { download: link.download }), true, "success", 5000);
  } catch (error) {
    ERROR && console.error(error);
    tip(
      i18n.t("messages.export.pngExportFailed", {
        value: (error as Error)?.message || i18n.t("messages.common.unknownError")
      }),
      true,
      "error",
      5000
    );
  } finally {
    TIME && console.timeEnd("exportToPng");
  }
}

export async function exportToJpeg(options: ImageExportOptions = {}): Promise<void> {
  TIME && console.time("exportToJpeg");
  try {
    const resolution = getResolutionValue(options.resolution);
    const quality = Math.min(rn(1 - resolution / 20, 2), 0.92);
    const blob = await getVisibleMapRaster("image/jpeg", resolution, quality);

    const link = document.createElement("a");
    link.download = `${getFileName()}.jpeg`;
    link.href = createObjectURL(blob);
    link.click();
    tip(i18n.t("messages.export.savedOpenDownloadsScreen2", { download: link.download }), true, "success", 7000);
    revokeObjectURL(link.href, 5000);
  } catch (error) {
    ERROR && console.error(error);
    tip(
      i18n.t("messages.export.jpegExportFailed", {
        value: (error as Error)?.message || i18n.t("messages.common.unknownError")
      }),
      true,
      "error",
      5000
    );
  } finally {
    TIME && console.timeEnd("exportToJpeg");
  }
}

// ─── PNG tile export ──────────────────────────────────────────────────────────

export async function exportToPngTiles(options: PngTilesExportOptions = {}): Promise<void> {
  const statusEl = document.getElementById("tileStatus");
  const setStatus = (message: string) => {
    if (statusEl) statusEl.textContent = message;
    options.onStatus?.(message);
  };
  setStatus(i18n.t("messages.export.tiles.preparing"));

  const urlSchema = await getMapURL("tiles", { debug: true, fullMap: true });
  const zip = new JSZip();

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  canvas.width = worldContext.graphWidth;
  canvas.height = worldContext.graphHeight;

  const imgSchema = new Image();
  imgSchema.src = urlSchema;
  await loadImage(imgSchema);

  setStatus(i18n.t("messages.export.tiles.renderingSchema"));
  ctx.drawImage(imgSchema, 0, 0, canvas.width, canvas.height);
  const blob = await canvasToBlob(canvas, "image/png");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  zip.file("schema.png", blob);

  const url = await getMapURL("tiles", { fullMap: true });
  const tilesX = options.tilesX || +(document.getElementById("tileColsOutput") as HTMLInputElement)?.value || 2;
  const tilesY = options.tilesY || +(document.getElementById("tileRowsOutput") as HTMLInputElement)?.value || 2;
  const scale = options.scale || +(document.getElementById("tileScaleOutput") as HTMLInputElement)?.value || 1;
  const tolesTotal = tilesX * tilesY;

  const tileW = (worldContext.graphWidth / tilesX) | 0;
  const tileH = (worldContext.graphHeight / tilesY) | 0;

  const width = worldContext.graphWidth * scale;
  const height = width * (tileH / tileW);
  canvas.width = width;
  canvas.height = height;

  const img = new Image();
  img.src = url;
  await loadImage(img);

  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  function getRowLabel(row: number): string {
    const first = row >= alphabet.length ? alphabet[Math.floor(row / alphabet.length) - 1] : "";
    const last = alphabet[row % alphabet.length];
    return first + last;
  }

  for (let y = 0, row = 0, id = 1; y + tileH <= worldContext.graphHeight; y += tileH, row++) {
    const rowName = getRowLabel(row);
    for (let x = 0, cell = 1; x + tileW <= worldContext.graphWidth; x += tileW, cell++, id++) {
      setStatus(i18n.t("messages.export.tiles.renderingTile", { tile: `${rowName}${cell}`, id, total: tolesTotal }));
      ctx.drawImage(img, x, y, tileW, tileH, 0, 0, width, height);
      const tileBlob = await canvasToBlob(canvas, "image/png");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      zip.file(`${rowName}${cell}.png`, tileBlob);
    }
  }

  setStatus(i18n.t("messages.export.tiles.zipping"));
  zip
    .generateAsync({ type: "blob" })
    .then((zipBlob: Blob) => {
      setStatus(i18n.t("messages.export.tiles.downloading"));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(zipBlob);
      link.download = `${getFileName()}.zip`;
      link.click();
      link.remove();
      setStatus(i18n.t("messages.export.tiles.done"));
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    })
    .catch((error: Error) => {
      ERROR && console.error(error);
      setStatus(i18n.t("messages.export.tiles.failed"));
      tip(
        i18n.t("messages.export.pngTilesExportFailed", {
          value: error?.message || i18n.t("messages.common.unknownError")
        }),
        true,
        "error",
        5000
      );
    });
}

function loadImage(img: HTMLImageElement): Promise<void> {
  return new Promise((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = err => reject(err);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, qualityArgument = 1): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas toBlob() error"));
      },
      mimeType,
      qualityArgument
    );
  });
}

// ─── SVG clone helpers ────────────────────────────────────────────────────────

interface GetMapURLOptions {
  debug?: boolean;
  /** Strip state/burg text labels from the export. */
  noLabels?: boolean;
  /**
   * Strip burg icon/anchor glyphs. Historically bundled into `noLabels` for mesh textures;
   * kept separate so 3D terrain can bake map Labels without also baking SVG Icons (3D uses
   * low-poly icons instead).
   */
  noIcons?: boolean;
  noWater?: boolean;
  noScaleBar?: boolean;
  noIce?: boolean;
  noVignette?: boolean;
  noRoutes?: boolean;
  fullMap?: boolean;
}

export async function getMapURL(type: string, options: GetMapURLOptions = {}): Promise<string> {
  // A vector/full-map request cannot reuse the on-screen deck canvas: it is viewport-sized,
  // whereas SVG, tiles and 3D mesh textures need the complete logical map coordinate space.
  // Hybrid mode paints a detached offscreen SVG from canonical state + PresentationData
  // (P2-13) — never setRenderMode / live hybrid flash.
  if (viewContext.renderMode === "webglHybrid" && (type === "svg" || options.fullMap)) {
    return withOffscreenSvgExport(() => getMapURLFromSvg(type, options));
  }
  return getMapURLFromSvg(type, options);
}

async function getMapURLFromSvg(type: string, options: GetMapURLOptions = {}): Promise<string> {
  const {
    debug = false,
    noLabels = false,
    // Default: when callers only pass noLabels (legacy mesh path), also strip icons.
    noIcons = noLabels,
    noWater = false,
    noScaleBar = false,
    noIce = false,
    noVignette = false,
    noRoutes = false,
    fullMap = false
  } = options;

  const cloneEl = view.svg.node()!.cloneNode(true) as SVGSVGElement;
  cloneEl.id = "fantasyMap";
  // Hybrid full-map capture paints an offscreen root that is parked with
  // position:fixed; left:-100000px (see withOffscreenSvgExport). cloneNode copies those
  // inline styles. If they remain on the serialized blob used as <img src>, the SVG
  // viewport is shifted off-frame and rasterizes to an empty/transparent image — which
  // makes 3D viewMesh terrain pure black under webglHybrid.
  normalizeMapExportCloneStyles(cloneEl);
  // <foreignObject class="fmc"> elements wrap canvas layers; they cannot be
  // serialized to SVG and cause canvas taint when drawn via drawImage().
  // We convert their canvases to data URIs and replace them with <image> elements in the clone.
  const originalMap = document.getElementById("map");
  const originalForeignObjects = originalMap?.querySelectorAll("foreignObject.fmc");
  cloneEl.querySelectorAll("foreignObject.fmc").forEach((el, index) => {
    const originalCanvas = originalForeignObjects?.[index]?.querySelector("canvas");
    if (originalCanvas) {
      const dataUrl = originalCanvas.toDataURL("image/png");
      const img = document.createElementNS("http://www.w3.org/2000/svg", "image");
      img.setAttribute("width", el.getAttribute("width") || "100%");
      img.setAttribute("height", el.getAttribute("height") || "100%");
      img.setAttribute("href", dataUrl);
      img.setAttribute("x", el.getAttribute("x") || "0");
      img.setAttribute("y", el.getAttribute("y") || "0");
      el.parentNode?.replaceChild(img, el);
    } else {
      el.remove();
    }
  });
  document.body.appendChild(cloneEl);
  const clone = d3.select(cloneEl) as d3.Selection<SVGSVGElement, unknown, null, undefined>;
  if (!debug) clone.select("#debug")?.remove();

  const cloneDefs = cloneEl.getElementsByTagName("defs")[0];
  const svgDefs = document.getElementById("defElements") as unknown as SVGSVGElement;

  const isFirefox = navigator.userAgent.toLowerCase().indexOf("firefox") > -1;
  if (isFirefox && type === "mesh") clone.select("#oceanPattern")?.remove();
  if (noLabels) {
    clone.select("#labels #states")?.remove();
    clone.select("#labels #burgLabels")?.remove();
  } else if (type === "mesh") {
    // 2D zoom culling marks out-of-range burg/state label groups with .hidden (and may have
    // inlined display:none). A full-map 3D terrain bake must show Labels-layer content regardless
    // of the current 2D zoom, otherwise the mesh texture looks unlabeled.
    unhideSvgExportSubtree(clone, "#labels");
  }
  if (noIcons) {
    clone.select("#icons #burgIcons")?.remove();
    clone.select("#icons #anchors")?.remove();
  } else if (type === "mesh") {
    unhideSvgExportSubtree(clone, "#icons");
  }
  if (noWater) {
    clone.select("#oceanBase").attr("opacity", 0);
    clone.select("#oceanPattern").attr("opacity", 0);
  }
  if (noIce) clone.select("#ice")?.remove();
  if (noVignette) clone.select("#vignette")?.remove();
  if (noRoutes) clone.select("#routes")?.remove();
  if (fullMap) {
    clone.attr("width", String(worldContext.graphWidth)).attr("height", String(worldContext.graphHeight));
    clone.select("#viewbox").attr("transform", null);

    if (!noScaleBar) {
      drawScaleBar(worldContext, viewContext, appServices, clone.select<SVGGElement>("#scaleBar"), 1);
      fitScaleBar(
        worldContext,
        viewContext,
        appServices,
        clone.select<SVGGElement>("#scaleBar"),
        worldContext.graphWidth,
        worldContext.graphHeight
      );
    }
  }
  if (noScaleBar) clone.select("#scaleBar")?.remove();

  if (type === "svg") removeUnusedElements(clone);
  if (view.customization && type === "mesh") updateMeshCells(clone);
  inlineStyle(clone);

  // remove unused filters
  const filters = cloneEl.querySelectorAll("filter");
  for (let i = 0; i < filters.length; i++) {
    const id = filters[i].id;
    if (cloneEl.querySelector(`[filter='url(#${id})']`)) continue;
    if (cloneEl.getAttribute("filter") === `url(#${id})`) continue;
    filters[i].remove();
  }

  // remove unused patterns
  const patterns = cloneEl.querySelectorAll("pattern");
  for (let i = 0; i < patterns.length; i++) {
    const id = patterns[i].id;
    if (cloneEl.querySelector(`[fill='url(#${id})']`)) continue;
    patterns[i].remove();
  }

  // remove unused symbols
  const symbols = cloneEl.querySelectorAll("symbol");
  for (let i = 0; i < symbols.length; i++) {
    const id = symbols[i].id;
    if (cloneEl.querySelector(`use[*|href='#${id}']`)) continue;
    symbols[i].remove();
  }

  // add displayed emblems
  if (layerIsOn("toggleEmblems") && view.emblems.selectAll("use").size()) {
    cloneEl
      .getElementById("emblems")
      ?.querySelectorAll("use")
      .forEach(el => {
        const href = el.getAttribute("href") || el.getAttribute("xlink:href");
        if (!href) return;
        const emblem = document.getElementById(href.slice(1));
        if (emblem) cloneDefs.append(emblem.cloneNode(true));
      });
  } else {
    cloneDefs.querySelector("#defs-emblems")?.remove();
  }

  {
    const image = cloneEl.getElementById("oceanicPattern");
    const href = image?.getAttribute("href");
    if (href) {
      await new Promise<void>(resolve => {
        getBase64(href, base64 => {
          image!.setAttribute("href", base64 as string);
          resolve();
        });
      });
    }
  }

  {
    const image = cloneEl.querySelector("#texture > image");
    const href = image?.getAttribute("href");
    if (href) {
      await new Promise<void>(resolve => {
        getBase64(href, base64 => {
          image!.setAttribute("href", base64 as string);
          resolve();
        });
      });
    }
  }

  if (cloneEl.getElementById("terrain")) {
    const uniqueElements = new Set<string>();
    const terrainNodes = cloneEl.getElementById("terrain")!.childNodes;
    for (let i = 0; i < terrainNodes.length; i++) {
      const node = terrainNodes[i] as Element;
      const href = node.getAttribute?.("href") || node.getAttribute?.("xlink:href");
      if (href) uniqueElements.add(href);
    }

    const defsRelief = svgDefs.getElementById("defs-relief");
    for (const terrainHref of [...uniqueElements]) {
      const element = defsRelief?.querySelector(terrainHref);
      if (element) cloneDefs.appendChild(element.cloneNode(true));
    }
  }

  if (cloneEl.getElementById("compass")) {
    const rose = svgDefs.getElementById("defs-compass-rose");
    if (rose) cloneDefs.appendChild(rose.cloneNode(true));
  }

  if (cloneEl.getElementById("burgIcons")) {
    const groups = cloneEl.getElementById("burgIcons")!.querySelectorAll("g");
    for (const group of Array.from(groups)) {
      const icon = svgDefs.querySelector((group as SVGGElement).dataset.icon ?? "");
      if (icon) cloneDefs.appendChild(icon.cloneNode(true));
    }
  }

  if (cloneEl.getElementById("anchors")) {
    const anchor = svgDefs.getElementById("icon-anchor");
    if (anchor) cloneDefs.appendChild(anchor.cloneNode(true));
  }

  if (cloneEl.getElementById("gridOverlay")?.hasChildNodes()) {
    const gridType = cloneEl.getElementById("gridOverlay")!.getAttribute("type");
    const pattern = svgDefs.getElementById(`pattern_${gridType}`);
    if (pattern) cloneDefs.appendChild(pattern.cloneNode(true));
  }

  {
    const externalMarkerImages = cloneEl.querySelectorAll<HTMLImageElement>('#markers image[href]:not([href=""])');
    const imageHrefs = Array.from(externalMarkerImages).map(img => img.getAttribute("href")!);

    for (const imgUrl of imageHrefs) {
      await new Promise<void>(resolve => {
        getBase64(imgUrl, base64 => {
          externalMarkerImages.forEach(img => {
            if (img.getAttribute("href") === imgUrl) img.setAttribute("href", base64 as string);
          });
          resolve();
        });
      });
    }
  }

  {
    const externalRegimentImages = cloneEl.querySelectorAll<HTMLImageElement>('#armies image[href]:not([href=""])');
    const imageHrefs = Array.from(externalRegimentImages).map(img => img.getAttribute("href")!);

    for (const imgUrl of imageHrefs) {
      await new Promise<void>(resolve => {
        getBase64(imgUrl, base64 => {
          externalRegimentImages.forEach(img => {
            if (img.getAttribute("href") === imgUrl) img.setAttribute("href", base64 as string);
          });
          resolve();
        });
      });
    }
  }

  if (!cloneEl.getElementById("fogging-cont")) cloneEl.getElementById("fog")?.remove();
  if (!cloneEl.getElementById("regions")) cloneEl.getElementById("statePaths")?.remove();
  if (!cloneEl.getElementById("labels")) cloneEl.getElementById("textPaths")?.remove();

  if (cloneEl.getElementById("armies")) {
    cloneEl.insertAdjacentHTML(
      "afterbegin",
      "<style>#armies text {stroke: none; fill: #fff; text-shadow: 0 0 4px #000; dominant-baseline: central; text-anchor: middle; font-family: Helvetica; fill-opacity: 1;}#armies text.regimentIcon {font-size: .8em;}</style>"
    );
  }

  if (type === "svg") {
    cloneEl.querySelectorAll("[href]").forEach(el => {
      const href = el.getAttribute("href")!;
      el.removeAttribute("href");
      el.setAttribute("xlink:href", href);
    });
  }

  // add hatchings
  const hatchingUsers = cloneEl.querySelectorAll<Element>(`[fill^='url(#hatch']`);
  const hatchingFills = unique(Array.from(hatchingUsers).map(el => el.getAttribute("fill")!));
  const hatchingIds = hatchingFills.map(fill => fill.slice(5, -1));
  for (const hatchingId of hatchingIds) {
    const hatching = svgDefs.getElementById(hatchingId);
    if (hatching) cloneDefs.appendChild(hatching.cloneNode(true));
  }

  // load fonts
  const usedFonts = getUsedFonts(cloneEl);
  const fontsToLoad = usedFonts.filter(font => font.src);
  if (fontsToLoad.length) {
    const dataURLfonts = await loadFontsAsDataURI(fontsToLoad);
    const fontFaces = dataURLfonts
      .map(({ family, src, unicodeRange = "", variant = "normal" }) => {
        return `@font-face {font-family: "${family}"; src: ${src}; unicode-range: ${unicodeRange}; font-variant: ${variant};}`;
      })
      .join("\n");

    const style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.innerHTML = fontFaces;
    cloneEl.querySelector("defs")!.appendChild(style);
  }

  clone.remove();

  const serialized = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>${new XMLSerializer().serializeToString(cloneEl)}`;
  const svgBlob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
  const url = createObjectURL(svgBlob);
  revokeObjectURL(url, 5000);
  return url;
}

async function getVisibleMapRaster(
  mimeType: "image/png" | "image/jpeg",
  resolution: number,
  quality?: number
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = view.svgWidth * resolution;
  canvas.height = view.svgHeight * resolution;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cannot create export canvas context");

  try {
    const webglCanvas = viewContext.webglCanvas;
    if (viewContext.renderMode === "webglHybrid" && webglCanvas) {
      context.drawImage(webglCanvas, 0, 0, canvas.width, canvas.height);
      // getMapURLFromSvg deliberately preserves the hybrid policy classes. Its cloned SVG
      // therefore contains only SVG overlay layers and can be painted over the deck canvas.
      await drawImageUrl(context, await getMapURLFromSvg("png"), canvas.width, canvas.height);
    } else {
      await drawImageUrl(context, await getMapURL("png"), canvas.width, canvas.height);
    }
    return await canvasToBlob(canvas, mimeType, quality);
  } finally {
    canvas.remove();
  }
}

async function drawImageUrl(
  context: CanvasRenderingContext2D,
  url: string,
  width: number,
  height: number
): Promise<void> {
  const image = new Image();
  image.src = url;
  await loadImage(image);
  context.drawImage(image, 0, 0, width, height);
}

// ─── SVG cleanup helpers ──────────────────────────────────────────────────────

export const getUsedFonts = (svg: SVGSVGElement) => {
  const usedFontFamilies = new Set();

  const labelGroups = svg.querySelectorAll("#labels g");
  for (const labelGroup of labelGroups) {
    const font = labelGroup.getAttribute("font-family");
    if (font) usedFontFamilies.add(font);
  }

  const provinceFont = view.provs.attr("font-family");
  if (provinceFont) usedFontFamilies.add(provinceFont);

  const legend = svg.querySelector("#legend");
  const legendFont = legend?.getAttribute("font-family");
  if (legendFont) usedFontFamilies.add(legendFont);

  const usedFonts = fonts.filter(font => usedFontFamilies.has(font.family));
  return usedFonts;
};

export function removeUnusedElements(clone: AnySelection): void {
  if (!view.terrain.selectAll("use").size()) clone.select("#defs-relief")?.remove();

  for (let empty = 1; empty; ) {
    empty = 0;
    clone.selectAll("g").each(function () {
      const self = this as HTMLElement;
      if (!self.hasChildNodes() || self.style?.display === "none" || self.classList.contains("hidden")) {
        empty++;
        self.remove();
      }
      if (self.hasAttribute("display") && self.style?.display === "inline") self.removeAttribute("display");
    });
  }
}

function updateMeshCells(clone: AnySelection): void {
  const renderOcean = getElementById("renderOcean") as HTMLInputElement | null;
  const data = renderOcean?.checked
    ? worldContext.grid.cells.i
    : worldContext.grid.cells.i.filter((i: number) => worldContext.grid.cells.h[i] >= 20);
  const scheme = getColorScheme(view.terrs.select("#landHeights").attr("scheme"));
  clone.select("#heights").attr("filter", "url(#blur1)");
  clone
    .select("#heights")
    .selectAll("polygon")
    .data(data)
    .join("polygon")
    .attr("points", (d: number) => getGridPolygon(d, worldContext.grid).join(" "))
    .attr("id", (d: number) => `cell${d}`)
    .attr("stroke", (d: number) => getColor(worldContext.grid.cells.h[d], scheme));
}

export function inlineStyle(clone: AnySelection): void {
  const emptyG = clone.append("g").node()!;
  const defaultStyles = window.getComputedStyle(emptyG);

  clone.selectAll<Element, unknown>("g, #ruler *, #scaleBar > text").each(function (this: Element) {
    const compStyle = window.getComputedStyle(this as HTMLElement);
    let style = "";

    for (let i = 0; i < compStyle.length; i++) {
      const key = compStyle[i];
      const value = compStyle.getPropertyValue(key);
      if (key === "cursor") continue;
      if ((this as Element).hasAttribute(key)) continue;
      if (value === defaultStyles.getPropertyValue(key)) continue;
      style += `${key}:${value};`;
    }

    for (const key in compStyle) {
      const value = compStyle.getPropertyValue(key);
      if (key === "cursor") continue;
      if ((this as Element).hasAttribute(key)) continue;
      if (value === defaultStyles.getPropertyValue(key)) continue;
      style += `${key}:${value};`;
    }

    if (style !== "") (this as Element).setAttribute("style", style);
  });

  emptyG.remove();
}

// ─── GeoJSON exports ──────────────────────────────────────────────────────────

export function saveGeoJsonCells(): void {
  const { cells, vertices } = worldContext.pack;

  const getPopulation = (i: number) => {
    const [r, u] = getCellPopulation(i);
    return rn(r + u);
  };

  const getHeight = (i: number) => parseInt(getFriendlyHeight([...cells.p[i]] as [number, number]), 10);

  function getCellCoordinates(cellVertices: number[]): [[number, number][]] {
    const coordinates = cellVertices.map(vertex => {
      const [x, y] = vertices.p[vertex];
      return getCoordinates(x, y, worldContext.mapCoordinates, worldContext.graphWidth, worldContext.graphHeight, 4);
    });
    return [[...coordinates, coordinates[0]]];
  }

  const json: GeoJSON = { type: "FeatureCollection", features: [] };

  cells.i.forEach((i: number) => {
    const coordinates = getCellCoordinates(cells.v[i]);
    const height = getHeight(i);
    const biome = cells.biomeCode[i];
    const type = worldContext.pack.features[cells.f[i]].type;
    const population = getPopulation(i);
    const state = cells.state[i];
    const province = cells.province[i];
    const culture = cells.culture[i];
    const religion = cells.religion[i];
    const neighbors = cells.c[i];

    const properties = { id: i, height, biome, type, population, state, province, culture, religion, neighbors };
    const feature = { type: "Feature", geometry: { type: "Polygon", coordinates }, properties };
    json.features.push(feature);
  });

  const fileName = `${getFileName("Cells")}.geojson`;
  downloadFile(JSON.stringify(json), fileName, "application/json");
}

export function saveGeoJsonRoutes(): void {
  const features = worldContext.pack.routes.map(
    (r: { i: number; points: number[][]; group: string; name?: string }) => {
      const coordinates = r.points.map(([x, y]) =>
        getCoordinates(x, y, worldContext.mapCoordinates, worldContext.graphWidth, worldContext.graphHeight, 4)
      );
      return {
        type: "Feature",
        geometry: { type: "LineString", coordinates },
        properties: { id: r.i, group: r.group, name: r.name ?? null }
      };
    }
  );
  const json = { type: "FeatureCollection", features };
  downloadFile(JSON.stringify(json), `${getFileName("Routes")}.geojson`, "application/json");
}

export function saveGeoJsonRivers(): void {
  const features = worldContext.pack.rivers.flatMap(
    (r: {
      i: number;
      cells: number[];
      points?: [number, number][];
      source: number;
      mouth: number;
      parent: number;
      basin: number;
      widthFactor: number;
      sourceWidth: number;
      sourceElevation?: number;
      sourceWaterTemperature?: number;
      cellHydrology?: Record<number, { surfaceVelocity: number; waterDepth: number; waterTemperature: number }>;
      discharge: number;
      name: string;
      type: string;
    }) => {
      if (!r.cells || r.cells.length < 2) return [];
      const meanderedPoints = Rivers.addMeandering(r.cells, r.points ?? null);
      const coordinates = meanderedPoints.map(([x, y]) =>
        getCoordinates(x, y, worldContext.mapCoordinates, worldContext.graphWidth, worldContext.graphHeight, 4)
      );
      return [
        {
          type: "Feature",
          geometry: { type: "LineString", coordinates },
          properties: {
            id: r.i,
            source: r.source,
            mouth: r.mouth,
            parent: r.parent,
            basin: r.basin,
            widthFactor: r.widthFactor,
            sourceWidth: r.sourceWidth,
            sourceElevation: r.sourceElevation,
            sourceWaterTemperature: r.sourceWaterTemperature,
            cellHydrology: r.cellHydrology,
            discharge: r.discharge,
            name: r.name,
            type: r.type
          }
        }
      ];
    }
  );
  downloadFile(
    JSON.stringify({ type: "FeatureCollection", features }),
    `${getFileName("Rivers")}.geojson`,
    "application/json"
  );
}

export function saveGeoJsonMarkers(): void {
  const features = worldContext.pack.markers.map(
    (marker: {
      i: number;
      type: string;
      icon: string;
      x?: number;
      y?: number;
      size?: number;
      fill?: string;
      stroke?: string;
    }) => {
      const { i, type, icon, x = 0, y = 0, size, fill, stroke } = marker;
      const coordinates = getCoordinates(
        x,
        y,
        worldContext.mapCoordinates,
        worldContext.graphWidth,
        worldContext.graphHeight,
        4
      );
      const note = worldContext.notes.find(n => n.id === `marker${i}`);
      const properties = { id: i, type, icon, x, y, ...note, size, fill, stroke };
      return { type: "Feature", geometry: { type: "Point", coordinates }, properties };
    }
  );
  downloadFile(
    JSON.stringify({ type: "FeatureCollection", features }),
    `${getFileName("Markers")}.geojson`,
    "application/json"
  );
}

export function buildGeoJsonZones(): object {
  const { zones, cells, vertices } = worldContext.pack;
  const json: GeoJSON = { type: "FeatureCollection", features: [] };

  function getZonePolygonCoordinates(zoneCells: number[]): [number, number][][] {
    const cellsInZone = new Set(zoneCells);
    const ofSameType = (cellId: number) => cellsInZone.has(cellId);
    const ofDifferentType = (cellId: number) => !cellsInZone.has(cellId);

    const checkedCells = new Set<number>();
    const rings: [number, number][][] = [];

    for (const cellId of zoneCells) {
      if (checkedCells.has(cellId)) continue;

      const neighbors = cells.c[cellId] as number[];
      const onBorder = neighbors.some(ofDifferentType);
      if (!onBorder) continue;

      const feature = worldContext.pack.features[cells.f[cellId]];
      if (feature.type === "lake" && feature.shoreline) {
        if ((feature.shoreline as number[]).every(ofSameType)) continue;
      }

      const cellVertices = cells.v[cellId] as number[];
      let startingVertex: number | null = null;

      for (const vertexId of cellVertices) {
        const vertexCells = vertices.c[vertexId] as number[];
        if (vertexCells.some(ofDifferentType)) {
          startingVertex = vertexId;
          break;
        }
      }

      if (startingVertex === null) continue;

      const vertexChain = connectVertices({
        vertices,
        startingVertex,
        ofSameType,
        addToChecked: (cId: number) => checkedCells.add(cId),
        closeRing: false
      }) as number[];

      if (vertexChain.length < 3) continue;

      const coordinates: [number, number][] = [];
      for (const vertexId of vertexChain) {
        const [x, y] = vertices.p[vertexId] as [number, number];
        coordinates.push(
          getCoordinates(x, y, worldContext.mapCoordinates, worldContext.graphWidth, worldContext.graphHeight, 4)
        );
      }
      if (coordinates.length > 0) coordinates.push(coordinates[0]);
      if (coordinates.length >= 4) rings.push(coordinates);
    }

    return rings;
  }

  (zones as Array<{ i: number; hidden?: boolean; cells: number[]; name: string; type: string; color: string }>).forEach(
    zone => {
      if (zone.hidden || !zone.cells || zone.cells.length === 0) return;

      const rings = getZonePolygonCoordinates(zone.cells);
      if (rings.length === 0) return;

      const properties = { id: zone.i, name: zone.name, type: zone.type, color: zone.color, cells: zone.cells };

      if (rings.length === 1) {
        json.features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: rings }, properties });
      } else {
        const multiPolygonCoordinates = rings.map(ring => [ring]);
        json.features.push({
          type: "Feature",
          geometry: { type: "MultiPolygon", coordinates: multiPolygonCoordinates },
          properties
        });
      }
    }
  );

  return json;
}

export function saveGeoJsonZones(): void {
  const json = buildGeoJsonZones();
  downloadFile(JSON.stringify(json), `${getFileName("Zones")}.geojson`, "application/json");
}

interface GeoJSON {
  type: "FeatureCollection";
  features: unknown[];
}
