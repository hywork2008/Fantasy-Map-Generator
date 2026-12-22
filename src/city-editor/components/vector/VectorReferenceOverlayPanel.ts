import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import {
  buildGoogleEarthUrl,
  buildGoogleMapsSatelliteUrl,
  imageWorldDimensionsMeters,
  localMetersToLatLon,
  parseSvgViewBox,
  resolveReferenceOrigin,
  svgMetersPerPixel,
  viewBoxForGoogleZoom,
  zoomForMetersPerPixel
} from "@/city-editor/services/vectorReferenceOverlay";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { vectorViewExtent } from "./VectorPresentationPanel";

const SVG_NS = "http://www.w3.org/2000/svg";
const text = (key: string) => editorText(`cityEditor.vector.referenceOverlay.${key}` as EditorMessageKey);

interface OverlayImageState {
  url: string;
  pixelWidth: number;
  pixelHeight: number;
  /** Plan center [eastMeters, northMeters] where the image was anchored. */
  centerEast: number;
  centerNorth: number;
  /** Base world size in meters at 100% scale. */
  baseWidthMeters: number;
  baseHeightMeters: number;
}

export function createVectorReferenceOverlayPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  map: HTMLElement,
  read: () => VectorCityDocument
) {
  const details = document.createElement("details");
  details.className = "ce-vector-subdetails";
  details.dataset.vectorReferenceOverlayPanel = "";

  const summary = document.createElement("summary");
  summary.textContent = text("title");

  const body = document.createElement("div");
  body.className = "ce-vector-panel-body";
  body.style.cssText = "margin-top:6px;display:flex;flex-direction:column;gap:6px;font-size:11px";

  const makeRow = (...children: HTMLElement[]) => {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;align-items:center";
    row.append(...children);
    return row;
  };

  const makeNumberInput = (labelText: string, value: number, step: string, min?: string, max?: string) => {
    const label = document.createElement("label");
    label.style.cssText = "display:inline-flex;align-items:center;gap:3px;font-size:11px";
    const input = document.createElement("input");
    input.type = "number";
    input.value = String(value);
    input.step = step;
    if (min !== undefined) input.min = min;
    if (max !== undefined) input.max = max;
    input.style.cssText = "width:78px;font-size:11px";
    label.append(labelText, input);
    return { label, input };
  };

  // Origin coordinates (auto-filled when a built-in castle reference is loaded)
  const originLat = makeNumberInput(text("originLat"), 37.17634, "0.00001", "-85", "85");
  const originLon = makeNumberInput(text("originLon"), -3.58821, "0.00001", "-180", "180");
  originLat.input.dataset.overlayField = "originLat";
  originLon.input.dataset.overlayField = "originLon";

  const viewInfo = document.createElement("output");
  viewInfo.dataset.overlayField = "viewInfo";
  viewInfo.style.cssText = "font-family:monospace;font-size:10px;color:#31444a;word-break:break-all";

  // Google Maps / Google Earth open + zoom sync buttons
  const openGoogleMaps = document.createElement("button");
  openGoogleMaps.type = "button";
  openGoogleMaps.dataset.overlayAction = "openGoogleMaps";
  openGoogleMaps.textContent = text("openGoogleMaps");

  const openGoogleEarth = document.createElement("button");
  openGoogleEarth.type = "button";
  openGoogleEarth.dataset.overlayAction = "openGoogleEarth";
  openGoogleEarth.textContent = text("openGoogleEarth");

  const zoomSelect = document.createElement("select");
  zoomSelect.dataset.overlayField = "syncZoom";
  zoomSelect.style.fontSize = "11px";
  for (const z of [16, 17, 18, 19, 20]) {
    const opt = document.createElement("option");
    opt.value = String(z);
    opt.textContent = `z=${z}`;
    if (z === 18) opt.selected = true;
    zoomSelect.append(opt);
  }
  const syncZoomBtn = document.createElement("button");
  syncZoomBtn.type = "button";
  syncZoomBtn.dataset.overlayAction = "syncZoom";
  syncZoomBtn.textContent = text("syncZoom");

  // Image import controls (file, paste, clear)
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.hidden = true;

  const chooseImageBtn = document.createElement("button");
  chooseImageBtn.type = "button";
  chooseImageBtn.dataset.overlayAction = "chooseImage";
  chooseImageBtn.textContent = text("loadImage");

  const pasteHint = document.createElement("span");
  pasteHint.textContent = text("pasteHint");
  pasteHint.style.cssText = "font-size:10px;color:#55656b";

  const clearImageBtn = document.createElement("button");
  clearImageBtn.type = "button";
  clearImageBtn.dataset.overlayAction = "clearImage";
  clearImageBtn.textContent = text("clearImage");
  clearImageBtn.disabled = true;

  // Visibility, opacity, layer order
  const visibleCheck = document.createElement("input");
  visibleCheck.type = "checkbox";
  visibleCheck.checked = true;
  visibleCheck.dataset.overlayField = "visible";
  const visibleLabel = document.createElement("label");
  visibleLabel.style.cssText = "display:inline-flex;align-items:center;gap:3px";
  visibleLabel.append(visibleCheck, text("visible"));

  const opacitySlider = document.createElement("input");
  opacitySlider.type = "range";
  opacitySlider.min = "0";
  opacitySlider.max = "100";
  opacitySlider.value = "50";
  opacitySlider.dataset.overlayField = "opacity";
  opacitySlider.style.width = "84px";
  const opacityValue = document.createElement("span");
  opacityValue.textContent = "50%";
  const opacityLabel = document.createElement("label");
  opacityLabel.style.cssText = "display:inline-flex;align-items:center;gap:3px";
  opacityLabel.append(text("opacity"), opacitySlider, opacityValue);

  const placementSelect = document.createElement("select");
  placementSelect.dataset.overlayField = "placement";
  placementSelect.style.fontSize = "11px";
  for (const mode of ["front", "back"] as const) {
    const opt = document.createElement("option");
    opt.value = mode;
    opt.textContent = text(mode === "front" ? "layerFront" : "layerBack");
    placementSelect.append(opt);
  }

  // Alignment fine-tuning
  const offsetX = makeNumberInput("ΔX(m)", 0, "1");
  const offsetY = makeNumberInput("ΔY(m)", 0, "1");
  const scalePct = makeNumberInput(text("scale"), 100, "1", "10", "400");
  const rotationDeg = makeNumberInput(text("rotation"), 0, "0.5", "-180", "180");
  offsetX.input.style.width = "54px";
  offsetY.input.style.width = "54px";
  scalePct.input.style.width = "54px";
  rotationDeg.input.style.width = "54px";

  const retinaHalfBtn = document.createElement("button");
  retinaHalfBtn.type = "button";
  retinaHalfBtn.dataset.overlayAction = "retinaHalf";
  retinaHalfBtn.textContent = "÷2 (Retina)";
  retinaHalfBtn.title = text("retinaHint");

  const statusNote = document.createElement("output");
  statusNote.style.cssText = "font-size:10px;color:#31444a";

  body.append(
    makeRow(originLat.label, originLon.label),
    viewInfo,
    makeRow(openGoogleMaps, openGoogleEarth),
    makeRow(zoomSelect, syncZoomBtn),
    makeRow(chooseImageBtn, clearImageBtn, fileInput),
    pasteHint,
    makeRow(visibleLabel, opacityLabel, placementSelect),
    makeRow(offsetX.label, offsetY.label, scalePct.label, retinaHalfBtn),
    makeRow(rotationDeg.label),
    statusNote
  );
  details.append(summary, body);
  parent.append(details);

  let imageState: OverlayImageState | null = null;
  let lastDocSiteId = "";

  const getSvg = () => map.querySelector<SVGSVGElement>(".ce-vector-svg");

  const readCurrentGeoView = () => {
    const lat0 = Number(originLat.input.value);
    const lon0 = Number(originLon.input.value);
    if (!(Number.isFinite(lat0) && Number.isFinite(lon0))) return null;
    const svg = getSvg();
    const vb = parseSvgViewBox(svg?.getAttribute("viewBox"));
    if (!svg || !vb) return { lat: lat0, lon: lon0, zoom: Number(zoomSelect.value) || 18, east: 0, north: 0 };
    const east = vb.x + vb.width / 2;
    const north = -(vb.y + vb.height / 2);
    const center = localMetersToLatLon(lat0, lon0, east, north);
    const rect = svg.getBoundingClientRect();
    const mpp = rect.width > 0 && rect.height > 0 ? svgMetersPerPixel(vb, rect.width, rect.height) : vb.width / 800;
    const zoom = zoomForMetersPerPixel(center.lat, mpp);
    return { lat: center.lat, lon: center.lon, zoom, east, north };
  };

  const updateViewInfo = () => {
    const info = readCurrentGeoView();
    if (!info) {
      viewInfo.textContent = "";
      return;
    }
    viewInfo.textContent = `@ ${info.lat.toFixed(6)}, ${info.lon.toFixed(6)} | z=${info.zoom.toFixed(2)}`;
  };

  const renderOverlayIntoSvg = () => {
    const svg = getSvg();
    if (!svg) return;
    const existing = svg.querySelector("g[data-vector-reference-overlay]");
    const bgRect = svg.querySelector<SVGRectElement>(":scope > rect");
    if (!imageState || !visibleCheck.checked) {
      existing?.remove();
      if (bgRect && bgRect.dataset.overlayOrigOpacity !== undefined) {
        bgRect.setAttribute("fill-opacity", bgRect.dataset.overlayOrigOpacity);
        delete bgRect.dataset.overlayOrigOpacity;
      }
      return;
    }

    const opacity = Math.max(0, Math.min(1, Number(opacitySlider.value) / 100));
    const scale = Math.max(0.1, Math.min(4, (Number(scalePct.input.value) || 100) / 100));
    const dx = Number(offsetX.input.value) || 0;
    const dy = Number(offsetY.input.value) || 0;
    const rot = Number(rotationDeg.input.value) || 0;

    const w = imageState.baseWidthMeters * scale;
    const h = imageState.baseHeightMeters * scale;
    const cx = imageState.centerEast + dx;
    const cySvg = -(imageState.centerNorth + dy);

    const group = existing ?? document.createElementNS(SVG_NS, "g");
    group.setAttribute("data-vector-reference-overlay", "");
    group.setAttribute("pointer-events", "none");
    group.setAttribute("opacity", String(opacity));

    let img = group.querySelector("image");
    if (!img) {
      img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("preserveAspectRatio", "none");
      group.append(img);
    }
    img.setAttribute("href", imageState.url);
    img.setAttribute("x", String(cx - w / 2));
    img.setAttribute("y", String(cySvg - h / 2));
    img.setAttribute("width", String(w));
    img.setAttribute("height", String(h));
    if (Math.abs(rot) > 1e-4) {
      img.setAttribute("transform", `rotate(${rot} ${cx} ${cySvg})`);
    } else {
      img.removeAttribute("transform");
    }

    if (placementSelect.value === "back" && bgRect) {
      if (bgRect.dataset.overlayOrigOpacity === undefined) {
        bgRect.dataset.overlayOrigOpacity = bgRect.getAttribute("fill-opacity") ?? "1";
      }
      bgRect.setAttribute("fill-opacity", "0");
      if (group.previousSibling !== bgRect) bgRect.after(group);
    } else {
      if (bgRect && bgRect.dataset.overlayOrigOpacity !== undefined) {
        bgRect.setAttribute("fill-opacity", bgRect.dataset.overlayOrigOpacity);
        delete bgRect.dataset.overlayOrigOpacity;
      }
      if (svg.lastElementChild !== group) svg.append(group);
    }
  };

  const loadBlob = (blob: Blob) => {
    const objectUrl = URL.createObjectURL(blob);
    const probe = new Image();
    probe.onload = () => {
      if (!scope.active) {
        URL.revokeObjectURL(objectUrl);
        return;
      }
      if (imageState) URL.revokeObjectURL(imageState.url);
      const view = readCurrentGeoView();
      const lat = view?.lat ?? (Number(originLat.input.value) || 0);
      const zoom = Number(zoomSelect.value) || view?.zoom || 18;
      const dpr = typeof window !== "undefined" && window.devicePixelRatio > 1 ? window.devicePixelRatio : 1;
      const { widthMeters, heightMeters } = imageWorldDimensionsMeters(
        probe.naturalWidth,
        probe.naturalHeight,
        lat,
        zoom,
        dpr
      );
      imageState = {
        url: objectUrl,
        pixelWidth: probe.naturalWidth,
        pixelHeight: probe.naturalHeight,
        centerEast: view?.east ?? 0,
        centerNorth: view?.north ?? 0,
        baseWidthMeters: widthMeters,
        baseHeightMeters: heightMeters
      };
      offsetX.input.value = "0";
      offsetY.input.value = "0";
      scalePct.input.value = "100";
      rotationDeg.input.value = "0";
      clearImageBtn.disabled = false;
      statusNote.textContent = `${probe.naturalWidth}×${probe.naturalHeight}px → ${Math.round(widthMeters)}×${Math.round(heightMeters)}m (z=${zoom}, ${dpr}x)`;
      renderOverlayIntoSvg();
    };
    probe.onerror = () => {
      URL.revokeObjectURL(objectUrl);
    };
    probe.src = objectUrl;
  };

  scope.own(() => {
    if (imageState) {
      URL.revokeObjectURL(imageState.url);
      imageState = null;
    }
  });

  // Event listeners
  scope.listen(openGoogleMaps, "click", () => {
    const info = readCurrentGeoView();
    if (!info) return;
    const url = buildGoogleMapsSatelliteUrl(info.lat, info.lon, info.zoom);
    window.open(url, "_blank", "noopener,noreferrer");
  });

  scope.listen(openGoogleEarth, "click", () => {
    const info = readCurrentGeoView();
    if (!info) return;
    const vb = parseSvgViewBox(getSvg()?.getAttribute("viewBox"));
    const spanMeters = vb ? Math.max(vb.width, vb.height) : 600;
    const summary = read().context.terrainSummary;
    const alt =
      summary && Number.isFinite(summary.minElevationMeters) && Number.isFinite(summary.maxElevationMeters)
        ? (summary.minElevationMeters + summary.maxElevationMeters) / 2
        : 0;
    // 35 deg vertical FOV: distance ~= span / (2 * tan(17.5 deg)) ~= span * 1.59
    const url = buildGoogleEarthUrl(info.lat, info.lon, spanMeters * 1.6, alt);
    window.open(url, "_blank", "noopener,noreferrer");
  });

  scope.listen(syncZoomBtn, "click", () => {
    const svg = getSvg();
    const vb = parseSvgViewBox(svg?.getAttribute("viewBox"));
    const info = readCurrentGeoView();
    if (!svg || !vb || !info) return;
    const rect = svg.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    const targetZoom = Number(zoomSelect.value);
    if (!Number.isFinite(targetZoom)) return;
    const extent = vectorViewExtent(svg, vb.width);
    const next = viewBoxForGoogleZoom(vb, info.lat, targetZoom, rect.width, rect.height, extent);
    svg.setAttribute("viewBox", `${next.x} ${next.y} ${next.width} ${next.height}`);
    updateViewInfo();
  });

  scope.listen(chooseImageBtn, "click", () => fileInput.click());
  scope.listen(fileInput, "change", () => {
    const selected = fileInput.files?.[0];
    fileInput.value = "";
    if (selected) loadBlob(selected);
  });

  scope.listen(clearImageBtn, "click", () => {
    if (imageState) {
      URL.revokeObjectURL(imageState.url);
      imageState = null;
    }
    clearImageBtn.disabled = true;
    statusNote.textContent = "";
    renderOverlayIntoSvg();
  });

  scope.listen(retinaHalfBtn, "click", () => {
    const current = Number(scalePct.input.value) || 100;
    scalePct.input.value = String(Math.max(10, Math.round(current / 2)));
    renderOverlayIntoSvg();
  });

  // Paste image from clipboard when the overlay panel is open
  scope.listen(window, "paste", event => {
    if (!details.open) return;
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const blob = item.getAsFile();
        if (blob) {
          event.preventDefault();
          loadBlob(blob);
          return;
        }
      }
    }
  });

  // Drag & drop image onto the panel
  scope.listen(details, "dragover", event => {
    event.preventDefault();
  });
  scope.listen(details, "drop", event => {
    const dropped = event.dataTransfer?.files?.[0];
    if (dropped?.type.startsWith("image/")) {
      event.preventDefault();
      loadBlob(dropped);
    }
  });

  for (const el of [
    visibleCheck,
    opacitySlider,
    placementSelect,
    offsetX.input,
    offsetY.input,
    scalePct.input,
    rotationDeg.input
  ]) {
    scope.listen(el, "input", () => {
      opacityValue.textContent = `${opacitySlider.value}%`;
      renderOverlayIntoSvg();
    });
    scope.listen(el, "change", () => {
      opacityValue.textContent = `${opacitySlider.value}%`;
      renderOverlayIntoSvg();
    });
  }

  for (const el of [originLat.input, originLon.input]) {
    scope.listen(el, "input", updateViewInfo);
    scope.listen(el, "change", updateViewInfo);
  }

  // Observe SVG replacements and viewBox changes so the overlay and geo readout stay synced
  if (typeof MutationObserver !== "undefined") {
    let syncing = false;
    const observer = new MutationObserver(() => {
      if (syncing) return;
      syncing = true;
      try {
        updateViewInfo();
        renderOverlayIntoSvg();
      } finally {
        syncing = false;
      }
    });
    observer.observe(map, { childList: true, subtree: true, attributes: true, attributeFilter: ["viewBox"] });
    scope.own(() => observer.disconnect());
  }

  const refresh = () => {
    const doc = read();
    const siteKey = doc.site?.id ?? doc.recipe?.seed ?? "";
    if (siteKey !== lastDocSiteId) {
      lastDocSiteId = siteKey;
      const origin = resolveReferenceOrigin(doc);
      if (origin) {
        originLat.input.value = origin.lat.toFixed(6);
        originLon.input.value = origin.lon.toFixed(6);
        statusNote.textContent = origin.label ? `${origin.label}` : "";
      }
    }
    updateViewInfo();
    renderOverlayIntoSvg();
  };

  refresh();
  return { refresh, element: details };
}
