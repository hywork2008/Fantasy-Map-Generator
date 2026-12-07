import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { measureGenerationStep } from "@/generators/generationProfiler";
import {
  animatePopulationTurnOff,
  animatePopulationTurnOn,
  animatePrecipitationTurnOff,
  animatePrecipitationTurnOn,
  BiomesRenderer,
  BordersRenderer,
  BurgIconsRenderer,
  BurgLabelsRenderer,
  CellsRenderer,
  CoastalHabitatsRenderer,
  CombatDeathsRenderer,
  CoordinatesRenderer,
  CulturesRenderer,
  DangerRenderer,
  EmblemsRenderer,
  EnclosureRenderer,
  FeaturesRenderer,
  FrontierFortsRenderer,
  GridRenderer,
  HeightmapRenderer,
  IceRenderer,
  LavaFlowsRenderer,
  MarkersRenderer,
  MilitaryRenderer,
  PopulationRenderer,
  PrecipitationRenderer,
  ProvincesRenderer,
  ReliefIconsRenderer,
  ReligionsRenderer,
  RiversRenderer,
  RoutesRenderer,
  StateLabelsRenderer,
  StatesRenderer,
  TemperatureLayerRenderer,
  TextureRenderer,
  UndergroundRenderer,
  ZonesRenderer
} from "@/renderers";
import { viewLayerService as view } from "@/services/viewLayerService";
import { rulers } from "@/store/editorState";
import { openPrompt } from "@/ui/dialogs/dialogService";
import { isCtrlClick } from "@/utils";
import { clearDiplomacyBadges, renderDiplomacyBadges } from "./diplomacy-badges";

let worldContext: WorldContext;
let appServices: AppServices;

// Layer presets: map preset name → list of toggle button IDs that should be ON
let presets: Record<string, string[]> = {};

import i18n from "@/i18n";
import { getMapLayerByToggleId, MAP_LAYER_DRAW_STEPS, MAP_LAYER_TOGGLES } from "@/renderers/layers";
import { ThreeDRenderer } from "@/renderers/three-d-renderer";
import { WEBGL_LAYER_TOGGLES } from "@/renderers/webgl/buildDeckLayers";
import { DeckGlRenderer } from "@/renderers/webgl/deckRenderer";
import { registerSvgPaintFunction } from "@/services/svgPaintRegistry";
import { tip } from "@/services/tooltipService";
import { generationProgressStore } from "@/store/generationProgressState";
import { DEFAULT_LAYERS, useLayerState } from "@/store/layerState";
import { layerIsOn } from "@/store/layerUtils";
import { getElementById } from "@/utils/nodeUtils";

const editStyle = (element: string, group?: string) =>
  document.dispatchEvent(new CustomEvent("fmg:edit-style", { detail: { element, group } }));
const calculateFriendlyGridSize = () => document.dispatchEvent(new CustomEvent("fmg:calculate-friendly-grid-size"));
const HIDDEN_LAYER_CLASS = "fmg-layer-hidden";

function getLayerElementByToggleId(id: string): Element | null {
  if (id === "toggleVignette") return getElementById("vignette");
  return view.getLayerNodeByToggleId(id);
}

function setLayerVisibility(id: string, visible: boolean): void {
  const layer = getLayerElementByToggleId(id);
  if (!layer) return;
  layer.classList.toggle(HIDDEN_LAYER_CLASS, !visible);
  if (visible && (layer instanceof SVGElement || layer instanceof HTMLElement)) layer.style.removeProperty("display");
}

export function initLayers(wc: WorldContext, _vc: Readonly<ViewContext>, as: AppServices): void {
  worldContext = wc;
  appServices = as;
  precipitationTransitionState = layerIsOn("togglePrecipitation") ? "on" : "off";
  precipitationTargetState = precipitationTransitionState;
  populationTransitionState = layerIsOn("togglePopulation") ? "on" : "off";
  populationTargetState = populationTransitionState;

  // Initialize default layers if not set
  if (useLayerState.getState().layers.length === 0) {
    useLayerState.getState().setLayers(DEFAULT_LAYERS);
  }

  restoreCustomPresets();

  // Listen for layers reorder from store
  document.addEventListener("fmg:sync-layers-order", (e: Event) => {
    const customEvent = e as CustomEvent<{ id: string }[]>;
    syncSVGLayersOrder(customEvent.detail);
  });
  // initSortable is removed as React handles DND

  document.addEventListener("fmg:toggle-emblems", () => toggleEmblems());
  document.addEventListener("fmg:turn-button-on", (e: Event) => turnButtonOn((e as CustomEvent<string>).detail));
  document.addEventListener("fmg:turn-button-off", (e: Event) => turnButtonOff((e as CustomEvent<string>).detail));
  document.addEventListener("fmg:get-current-preset", () => getCurrentPreset());
  // A coa icon finished rasterizing asynchronously (emblemIconCache.ts) after the WebGL emblems
  // layer already rendered the flat-color placeholder shield for it — rebuild to pick it up.
  document.addEventListener("fmg:webgl-emblem-icon-ready", () => scheduleWebglUpdate());
  // A burg/anchor data-icon symbol finished rasterizing (burgIconRasterCache.ts) — rebuild to swap
  // out the flat-color placeholder circle for the real icon shape.
  document.addEventListener("fmg:webgl-burg-icon-ready", () => scheduleWebglUpdate());
  // An external marker image failed to load — rebuild so buildMarkerSymbols() picks up the
  // known-failed fallback (externalIconFailureCache.ts) instead of retrying it every frame.
  document.addEventListener("fmg:webgl-external-icon-failed", () => scheduleWebglUpdate());
  // An emoji icon finished rasterizing (emojiIconCache.ts) — rebuild to show the full-color image
  // in place of the placeholder that was shown while canvas rendering was in progress.
  document.addEventListener("fmg:webgl-emoji-icon-ready", () => scheduleWebglUpdate());
  // deck.gl's TextLayer builds its own canvas-based glyph atlas via ctx.font; if a custom web font
  // (fonts.ts) hadn't finished loading yet when a label layer first rendered, the canvas silently
  // fell back to a default font. Rebuilding whenever any font finishes loading (fired repeatedly,
  // unlike the one-shot `document.fonts.ready` promise) picks up the correct glyphs shortly after.
  document.fonts.addEventListener("loadingdone", () => scheduleWebglUpdate());

  // A time tick finished — rebuild so that military movement, demographic border changes,
  // or new burgs are reflected in the WebGL layers.
  document.addEventListener("fmg:time-advanced", () => {
    scheduleWebglUpdate();
    // Combat deaths heatmap is SVG-only; refresh when the rolling window slides.
    if (layerIsOn("toggleCombatDeaths")) {
      CombatDeathsRenderer.render(worldContext, viewContext, appServices);
    }
  });

  // Population Overview death window (day/week/month) drives the combat heatmap window.
  document.addEventListener("fmg:death-window-changed", () => {
    if (layerIsOn("toggleCombatDeaths")) {
      CombatDeathsRenderer.render(worldContext, viewContext, appServices);
    }
  });
}

// ─── Preset management ───────────────────────────────────────────────────────

const DEFAULT_PRESET_LABELS: Record<string, string> = {
  political: "Political map",
  cultural: "Cultural map",
  religions: "Religions map",
  provinces: "Provinces map",
  biomes: "Biomes map",
  sewages: "Water and sewage",
  heightmap: "Heightmap",
  physical: "Physical map",
  poi: "Places of interest",
  military: "Military map",
  emblems: "Emblems",
  landmass: "Pure landmass",
  region: "Biomes map for RE",
  custom: "Custom (not saved)"
};

function getDefaultPresets(): Record<string, string[]> {
  return {
    political: ["toggleBorders", "toggleBurgIcons", "toggleLabels", "toggleRivers", "toggleRoutes", "toggleStates"],
    cultural: ["toggleBorders", "toggleBurgIcons", "toggleCultures", "toggleLabels", "toggleRivers", "toggleRoutes"],
    religions: ["toggleBorders", "toggleBurgIcons", "toggleLabels", "toggleReligions", "toggleRivers", "toggleRoutes"],
    provinces: ["toggleBorders", "toggleBurgIcons", "toggleProvinces", "toggleRivers"],
    biomes: ["toggleBiomes", "toggleIce", "toggleRivers"],
    sewages: ["toggleRivers", "toggleSewerage", "toggleWaterSupply"],
    heightmap: ["toggleHeight", "toggleRivers"],
    physical: ["toggleCoordinates", "toggleHeight", "toggleIce", "toggleRivers"],
    poi: [
      "toggleBorders",
      "toggleBurgIcons",
      "toggleFrontierForts",
      "toggleHeight",
      "toggleMarkers",
      "toggleRivers",
      "toggleRoutes"
    ],
    military: [
      "toggleBorders",
      "toggleBurgIcons",
      "toggleDiplomacy",
      "toggleFrontierForts",
      "toggleLabels",
      "toggleMilitary",
      "toggleRivers",
      "toggleRoutes",
      "toggleStates"
    ],
    emblems: ["toggleEmblems", "toggleRivers", "toggleStates"],
    landmass: ["toggleScaleBar"],
    region: ["toggleBiomes", "toggleCells", "toggleBurgIcons", "toggleRivers", "toggleRoutes"]
  };
}

function restoreCustomPresets(): void {
  presets = getDefaultPresets();
  const stored = localStorage.getItem("presets");
  const storedPresets: Record<string, string[]> | null = stored ? JSON.parse(stored) : null;

  if (!storedPresets) {
    useLayerState.getState().setPresets(presets);
  } else {
    for (const preset in storedPresets) {
      if (!presets[preset]) presets[preset] = storedPresets[preset];
    }
    useLayerState.getState().setPresets(presets);
  }

  const state = useLayerState.getState();
  for (const [id, label] of Object.entries(DEFAULT_PRESET_LABELS)) {
    state.addPresetLabel(id, label);
  }
}

export function registerPreset(id: string, label: string, layers: string[]): void {
  const state = useLayerState.getState();
  state.setPresets({ ...state.presets, [id]: layers });
  state.addPresetLabel(id, label);
}

export function unregisterPreset(id: string): void {
  const state = useLayerState.getState();
  const newPresets = { ...state.presets };
  delete newPresets[id];
  state.setPresets(newPresets);
  state.removePresetLabel(id);
  if (state.activePreset === id) {
    state.setActivePreset("political");
    localStorage.setItem("preset", "political");
  }
}

export function applyLayersPreset(): void {
  const layerState = useLayerState.getState();
  let preset = localStorage.getItem("preset") || layerState.activePreset;
  // Fall back to "political" if preset doesn't exist (e.g. first run or cleared storage)
  if (!layerState.presets[preset]) preset = "political";
  setLayersPreset(preset);

  const layers = layerState.presets[preset] ?? [];
  const nextActiveLayers: Record<string, boolean> = { ...layerState.activeLayers };

  layerState.layers.forEach(l => {
    nextActiveLayers[l.id] = layers.includes(l.id);
  });
  layerState.setAllActiveLayers(nextActiveLayers);
}

function setLayersPreset(preset: string): void {
  useLayerState.getState().setActivePreset(preset);
  localStorage.setItem("preset", preset);
  syncPresetBurgIconEmphasis();
}

/**
 * Military map preset marks every fort with a 🏰 at regiment-emblem size (box-size * 2). It lives in its own
 * group under #icons so burg-group zoom culling and icon font-size dampening do not hide or shrink it.
 */
export function syncPresetBurgIconEmphasis(): void {
  view.icons.select("#fortMarkers").remove();
  if (useLayerState.getState().activePreset !== "military") return;

  const forts = worldContext.pack.burgs.filter(b => b.i && !b.removed && b.group === "fort");
  if (!forts.length) return;
  const size = (+view.armies.attr("box-size") || 3) * 2;
  view.icons
    .append("g")
    .attr("id", "fortMarkers")
    .attr("pointer-events", "none")
    .attr("font-size", size)
    .attr("text-anchor", "middle")
    .attr("dominant-baseline", "central")
    .attr("filter", "drop-shadow(0 0 1px rgba(0,0,0,0.8))")
    .selectAll("text")
    .data(forts)
    .join("text")
    .attr("x", d => d.x)
    .attr("y", d => d.y)
    .text("🏰");
}

export function handleLayersPresetChange(preset: string): void {
  setLayersPreset(preset);

  const layerState = useLayerState.getState();
  const layers = layerState.presets[preset] ?? [];

  if (viewContext.renderMode === "webglHybrid") {
    const nextActiveLayers: Record<string, boolean> = { ...layerState.activeLayers };
    layerState.layers.forEach(l => {
      nextActiveLayers[l.id] = layers.includes(l.id);
    });
    layerState.setAllActiveLayers(nextActiveLayers);
    drawLayers();
    // drawLayers refreshes the visible hybrid canvas, but viewMesh owns a separate terrain
    // bitmap. Keep that bitmap in sync after a preset changes several WebGL layers at once.
    schedule3dUpdate();
    return;
  }

  layerState.layers.forEach(l => {
    const isOn = Boolean(layerState.activeLayers[l.id]);
    const shouldBeOn = layers.includes(l.id);
    if (shouldBeOn !== isOn) toggleLayerById(l.id);
  });

  // Toggles are applied one by one. Re-evaluate zoom-dependent burg groups only
  // after all target layers are enabled, otherwise Labels can retain the hidden
  // state from the preceding Pure landmass preset.
  document.dispatchEvent(new CustomEvent("fmg:invoke-active-zooming"));
}

export function savePreset(): void {
  openPrompt({
    message: i18n.t("messages.layers.providePresetName"),
    default: "",
    onConfirm: value => {
      const preset = String(value);
      const state = useLayerState.getState();
      const newPresets = { ...state.presets };
      newPresets[preset] = state.layers
        .filter(l => state.activeLayers[l.id])
        .map(l => l.id)
        .sort();

      state.setPresets(newPresets);
      state.setActivePreset(preset);

      localStorage.setItem("presets", JSON.stringify(newPresets));
      localStorage.setItem("preset", preset);
    }
  });
}

export function removePreset(): void {
  const state = useLayerState.getState();
  const preset = state.activePreset;
  const newPresets = { ...state.presets };
  delete newPresets[preset];

  state.setPresets(newPresets);
  state.setActivePreset("custom");

  localStorage.setItem("presets", JSON.stringify(newPresets));
  localStorage.removeItem("preset");
}

export function getCurrentPreset(): void {
  const state = useLayerState.getState();
  const layers = state.layers
    .filter(l => state.activeLayers[l.id])
    .map(l => l.id)
    .sort();

  for (const preset in state.presets) {
    // Copy before sorting — Array.prototype.sort() is in-place, so this used to reorder the
    // preset arrays held in the Zustand store (and mirrored to localStorage) as a side effect
    // of merely reading them.
    if (JSON.stringify([...state.presets[preset]].sort()) === JSON.stringify(layers)) {
      state.setActivePreset(preset);
      return;
    }
  }

  state.setActivePreset("custom");
}

// ─── Layer orchestration ──────────────────────────────────────────────────────

type LayerRenderer = {
  render(world: WorldContext, view: ViewContext, services: AppServices): void;
  clear?(view: ViewContext): void;
};

/** Profiler step name, paint and clear functions of a host layer. */
interface SvgLayerPainter {
  readonly step: string | null;
  readonly paint: () => void;
  readonly clear?: () => void;
}

const rendererPainter = (step: string, renderer: LayerRenderer): SvgLayerPainter => ({
  step,
  paint: () => renderer.render(worldContext, viewContext, appServices),
  clear: () => renderer.clear?.(viewContext)
});

function drawCompass(): void {
  if (!view.compass.select("use").size()) view.compass.append("use").attr("xlink:href", "#defs-compass-rose");
  setLayerVisibility("toggleCompass", true);
}

/**
 * Painters of the layers with a `drawOrder` in MAP_LAYERS (docs/plan/layer-registry.md), also
 * used by the listed button clicks. The order comes from the list; a null step is not timed by
 * the generation profiler.
 */
export const SVG_LAYER_PAINTERS: Readonly<Record<string, SvgLayerPainter>> = {
  toggleTexture: rendererPainter("TextureRenderer", TextureRenderer),
  toggleHeight: rendererPainter("HeightmapRenderer", HeightmapRenderer),
  toggleBiomes: rendererPainter("BiomesRenderer", BiomesRenderer),
  toggleCoastalHabitats: rendererPainter("CoastalHabitatsRenderer", CoastalHabitatsRenderer),
  toggleCells: rendererPainter("CellsRenderer", CellsRenderer),
  toggleGrid: rendererPainter("GridRenderer", GridRenderer),
  toggleCoordinates: rendererPainter("CoordinatesRenderer", CoordinatesRenderer),
  toggleCompass: { step: null, paint: drawCompass },
  toggleRivers: rendererPainter("RiversRenderer", RiversRenderer),
  toggleRelief: rendererPainter("ReliefIconsRenderer", ReliefIconsRenderer),
  toggleReligions: rendererPainter("ReligionsRenderer", ReligionsRenderer),
  toggleCultures: rendererPainter("CulturesRenderer", CulturesRenderer),
  toggleStates: rendererPainter("StatesRenderer", StatesRenderer),
  toggleProvinces: rendererPainter("ProvincesRenderer", ProvincesRenderer),
  toggleZones: rendererPainter("ZonesRenderer", ZonesRenderer),
  toggleBorders: rendererPainter("BordersRenderer", BordersRenderer),
  toggleRoutes: rendererPainter("RoutesRenderer", RoutesRenderer),
  toggleTemperature: rendererPainter("TemperatureLayerRenderer", TemperatureLayerRenderer),
  togglePopulation: rendererPainter("PopulationRenderer", PopulationRenderer),
  toggleIce: rendererPainter("IceRenderer", IceRenderer),
  togglePrecipitation: rendererPainter("PrecipitationRenderer", PrecipitationRenderer),
  toggleDanger: rendererPainter("DangerRenderer", DangerRenderer),
  toggleUnderground: rendererPainter("UndergroundRenderer", UndergroundRenderer),
  toggleCombatDeaths: rendererPainter("CombatDeathsRenderer", CombatDeathsRenderer),
  toggleEnclosure: rendererPainter("EnclosureRenderer", EnclosureRenderer),
  toggleLabels: { step: "drawLabels", paint: drawLabels },
  toggleBurgIcons: rendererPainter("BurgIconsRenderer", BurgIconsRenderer),
  toggleMilitary: rendererPainter("MilitaryRenderer", MilitaryRenderer),
  toggleDiplomacy: { step: "renderDiplomacyBadges", paint: renderDiplomacyBadges },
  toggleMarkers: rendererPainter("MarkersRenderer", MarkersRenderer),
  toggleFrontierForts: rendererPainter("FrontierFortsRenderer", FrontierFortsRenderer),
  toggleRulers: { step: null, paint: () => rulers.draw() }
};

/**
 * Paint the full SVG map into the currently bound `viewContext` layers.
 * Does not touch deck.gl — used by the SVG render path and offscreen export (P2-13).
 */
export function paintSvgMapLayers(): void {
  measureGenerationStep("FeaturesRenderer", () => FeaturesRenderer.render(worldContext, viewContext, appServices));
  measureGenerationStep("LavaFlowsRenderer", () => LavaFlowsRenderer.render(worldContext, viewContext, appServices));
  // FeaturesRenderer always renders lake paths (needed for masks), so explicitly
  // sync the #lakes display state with the toggle after rendering.
  if (!layerIsOn("toggleLakes")) setLayerVisibility("toggleLakes", false);
  for (const drawStep of MAP_LAYER_DRAW_STEPS) {
    if ("extensions" in drawStep) {
      measureGenerationStep("extension-draw-hooks", () => {
        for (const hook of _drawLayerHooks) hook();
      });
      continue;
    }
    if (!layerIsOn(drawStep.toggleId)) continue;
    const painter = SVG_LAYER_PAINTERS[drawStep.toggleId];
    if (!painter) throw new Error(`[layers] no SVG painter for ${drawStep.toggleId}`);
    if (painter.step) measureGenerationStep(painter.step, painter.paint);
    else painter.paint();
  }
  syncPresetBurgIconEmphasis();
  syncWebglManagedSvgLayerVisibility();
}

registerSvgPaintFunction(paintSvgMapLayers);

export function drawLayers(): void {
  if (
    viewContext.renderMode === "webglHybrid" &&
    measureGenerationStep("DeckGlRenderer", () => DeckGlRenderer.render(worldContext, viewContext, appServices))
  ) {
    measureGenerationStep("drawHybridSvgOverlays", drawHybridSvgOverlays);
    return;
  }

  DeckGlRenderer.clear(viewContext);
  paintSvgMapLayers();
}

function drawHybridSvgOverlays(): void {
  FeaturesRenderer.render(worldContext, viewContext, appServices);
  LavaFlowsRenderer.render(worldContext, viewContext, appServices);
  if (!layerIsOn("toggleLakes")) setLayerVisibility("toggleLakes", false);
  // Ice and river editing resolve domain IDs from WebGL picks. Their editor-only control overlays
  // live under #debug, so hybrid mode no longer keeps hidden #ice or #rivers SVG mirrors alive.

  // State labels stay as a real SVG overlay in hybrid mode. The nested #burgLabels group is still
  // hidden by the hybrid policy and continues to be rendered by deck.gl.
  if (layerIsOn("toggleLabels")) {
    drawLabels();
    setLayerVisibility("toggleLabels", true);
  } else {
    setLayerVisibility("toggleLabels", false);
  }

  RoutesRenderer.render(worldContext, viewContext, appServices);
  if (!layerIsOn("toggleRoutes")) setLayerVisibility("toggleRoutes", false);
  if (layerIsOn("toggleTexture")) {
    if (!view.texture.select("image").size()) TextureRenderer.render(worldContext, viewContext, appServices);
    setLayerVisibility("toggleTexture", true);
  } else {
    setLayerVisibility("toggleTexture", false);
  }
  if (layerIsOn("toggleRelief")) {
    ReliefIconsRenderer.render(worldContext, viewContext, appServices);
    setLayerVisibility("toggleRelief", true);
  } else {
    setLayerVisibility("toggleRelief", false);
  }
  if (layerIsOn("toggleCoordinates")) CoordinatesRenderer.render(worldContext, viewContext, appServices);
  if (layerIsOn("toggleCompass")) drawCompass();
  for (const hook of _drawLayerHooks) hook();
  if (layerIsOn("toggleRulers")) rulers.draw();
}

function drawLabels(): void {
  StateLabelsRenderer.render(worldContext, viewContext, appServices);
  BurgLabelsRenderer.render(worldContext, viewContext, appServices);
  document.dispatchEvent(new CustomEvent("fmg:invoke-active-zooming"));
}

/**
 * WebGL mode hides its SVG counterparts through the hybrid layer policy, so toggling one there
 * only needs to update activeLayers and deck.gl. When returning to SVG, make the retained SVG
 * groups match that same source of truth instead of exposing stale generation-time content.
 */
function syncWebglManagedSvgLayerVisibility(): void {
  for (const id of WEBGL_LAYER_TOGGLES) {
    setLayerVisibility(id, layerIsOn(id));
  }
}

// ─── Button helpers ───────────────────────────────────────────────────────────

export function turnButtonOff(el: string): void {
  useLayerState.getState().toggleLayer(el, false);
  getCurrentPreset();
  // Icons/routes rebuild 3D scene objects; Labels only re-bakes the terrain texture (flat labels).
  if (el === "toggleBurgIcons" || el === "toggleRoutes") schedule3dUpdate(true);
  else if (el === "toggleLabels") schedule3dUpdate(false);
  scheduleWebglUpdate();
}

export function turnButtonOn(el: string): void {
  useLayerState.getState().toggleLayer(el, true);
  // A prior drawLayers() SVG pass (e.g. right after generation, or on switching from
  // webglHybrid back to svg) may have left this layer's <g> marked fmg-layer-hidden via
  // syncWebglManagedSvgLayerVisibility() if it was off at that moment. Individual toggle
  // functions only add/remove SVG content — clearing that stale class here, centrally,
  // ensures a manual click always makes the layer visible regardless of that history.
  setLayerVisibility(el, true);
  getCurrentPreset();
  if (el === "toggleBurgIcons" || el === "toggleRoutes") schedule3dUpdate(true);
  else if (el === "toggleLabels") schedule3dUpdate(false);
  scheduleWebglUpdate();
}

// ─── Toggle functions ─────────────────────────────────────────────────────────

function toggleWebglManagedLayer(id: string, styleElement: string | undefined, event?: MouseEvent): boolean {
  if (viewContext.renderMode !== "webglHybrid" || !WEBGL_LAYER_TOGGLES.has(id)) return false;

  const active = layerIsOn(id);
  if (event && isCtrlClick(event) && active && styleElement) {
    editStyle(styleElement);
    return true;
  }

  if (active) {
    turnButtonOff(id);
  } else {
    turnButtonOn(id);
    if (event && isCtrlClick(event) && styleElement) editStyle(styleElement);
  }

  return true;
}

/**
 * The common click of a listed button (MapLayerToggleAction, docs/plan/layer-registry.md §4.4).
 * WebGL-managed layers in webglHybrid mode only switch state and leave drawing to deck.gl.
 */
function toggleListedLayer(id: string, event?: MouseEvent): void {
  const toggle = getMapLayerByToggleId(id)?.toggle;
  if (!toggle || toggle.action === "custom") throw new Error(`[layers] ${id} has no listed toggle action`);
  const { action, styleElement } = toggle;
  if (toggleWebglManagedLayer(id, styleElement, event)) return;

  const ctrlClick = event !== undefined && isCtrlClick(event);
  const painter = SVG_LAYER_PAINTERS[id];
  if (layerIsOn(id)) {
    if (ctrlClick && styleElement) {
      editStyle(styleElement);
      return;
    }
    if (action.offMode !== "clear") setLayerVisibility(id, false);
    turnButtonOff(id);
    if (action.offMode !== "hide") painter?.clear?.();
    return;
  }

  turnButtonOn(id);
  if (action.redraw === "always" || (action.redraw === "ifEmpty" && !layerHasContent(id, action.emptySelector))) {
    painter?.paint();
  }
  if (ctrlClick && styleElement) editStyle(styleElement);
}

function layerHasContent(id: string, selector = "*"): boolean {
  return Boolean(view.getLayerNodeByToggleId(id)?.querySelector(selector));
}

// Listed buttons that other modules call directly (toggleLayerById() adds the generation guards).
export function toggleBiomes(event?: MouseEvent): void {
  toggleListedLayer("toggleBiomes", event);
}
export function toggleBorders(event?: MouseEvent): void {
  toggleListedLayer("toggleBorders", event);
}
export function toggleCells(event?: MouseEvent): void {
  toggleListedLayer("toggleCells", event);
}
export function toggleCoastalHabitats(event?: MouseEvent): void {
  toggleListedLayer("toggleCoastalHabitats", event);
}
export function toggleCompass(event?: MouseEvent): void {
  toggleListedLayer("toggleCompass", event);
}
export function toggleCoordinates(event?: MouseEvent): void {
  toggleListedLayer("toggleCoordinates", event);
}
export function toggleIce(event?: MouseEvent): void {
  toggleListedLayer("toggleIce", event);
}
export function toggleLakes(event?: MouseEvent): void {
  toggleListedLayer("toggleLakes", event);
}
export function toggleMarkers(event?: MouseEvent): void {
  toggleListedLayer("toggleMarkers", event);
}
export function toggleMilitary(event?: MouseEvent): void {
  toggleListedLayer("toggleMilitary", event);
}
export function toggleProvinces(event?: MouseEvent): void {
  toggleListedLayer("toggleProvinces", event);
}
export function toggleRelief(event?: MouseEvent): void {
  toggleListedLayer("toggleRelief", event);
}
export function toggleRivers(event?: MouseEvent): void {
  toggleListedLayer("toggleRivers", event);
}
export function toggleRoutes(event?: MouseEvent): void {
  toggleListedLayer("toggleRoutes", event);
}
export function toggleScaleBar(event?: MouseEvent): void {
  toggleListedLayer("toggleScaleBar", event);
}
export function toggleStates(event?: MouseEvent): void {
  toggleListedLayer("toggleStates", event);
}
export function toggleTemperature(event?: MouseEvent): void {
  toggleListedLayer("toggleTemperature", event);
}
export function toggleTexture(event?: MouseEvent): void {
  toggleListedLayer("toggleTexture", event);
}
export function toggleVignette(event?: MouseEvent): void {
  toggleListedLayer("toggleVignette", event);
}
export function toggleZones(event?: MouseEvent): void {
  toggleListedLayer("toggleZones", event);
}

export function toggleHeight(event?: MouseEvent): void {
  if (view.customization === 1) {
    tip(i18n.t("messages.layers.cannotTurnOffLayer"), false, "error");
    return;
  }

  if (toggleWebglManagedLayer("toggleHeight", "terrs", event)) return;

  if (!layerIsOn("toggleHeight")) {
    turnButtonOn("toggleHeight");
    const children = view.terrs.selectAll("#oceanHeights > *, #landHeights > *");
    if (!children.size()) HeightmapRenderer.render(worldContext, viewContext, appServices);
    if (event && isCtrlClick(event)) editStyle("terrs");
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("terrs");
      return;
    }
    turnButtonOff("toggleHeight");
    HeightmapRenderer.clear?.(viewContext);
  }
}

export function togglePrecipitation(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("togglePrecipitation", "prec", event)) return;

  const layerIsActive = layerIsOn("togglePrecipitation");
  if (event && isCtrlClick(event) && layerIsActive) {
    editStyle("prec");
    return;
  }

  syncPrecipitationTransitionState();
  precipitationTargetState = layerIsActive ? "off" : "on";
  processPrecipitationTransition();

  if (event && isCtrlClick(event) && !layerIsActive) editStyle("prec");
}

export function togglePopulation(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("togglePopulation", "population", event)) return;

  const layerIsActive = layerIsOn("togglePopulation");
  if (event && isCtrlClick(event) && layerIsActive) {
    editStyle("population");
    return;
  }

  syncPopulationTransitionState();
  populationTargetState = layerIsActive ? "off" : "on";
  processPopulationTransition();

  if (event && isCtrlClick(event) && !layerIsActive) editStyle("population");
}

export function toggleCultures(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("toggleCultures", "cults", event)) return;

  const activeCultures = worldContext.pack.cultures.filter(c => c.i && !c.removed);
  if (!layerIsOn("toggleCultures") && activeCultures.length) {
    turnButtonOn("toggleCultures");
    if (!view.cults.selectAll("path").size()) CulturesRenderer.render(worldContext, viewContext, appServices);
    if (event && isCtrlClick(event)) editStyle("cults");
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("cults");
      return;
    }
    CulturesRenderer.clear?.(viewContext);
    turnButtonOff("toggleCultures");
  }
}

export function toggleReligions(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("toggleReligions", "relig", event)) return;

  const activeReligions = worldContext.pack.religions.filter(r => r.i && !r.removed);
  if (!layerIsOn("toggleReligions") && activeReligions.length) {
    turnButtonOn("toggleReligions");
    if (!view.relig.selectAll("path").size()) ReligionsRenderer.render(worldContext, viewContext, appServices);
    if (event && isCtrlClick(event)) editStyle("relig");
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("relig");
      return;
    }
    ReligionsRenderer.clear?.(viewContext);
    turnButtonOff("toggleReligions");
  }
}

export function toggleGrid(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("toggleGrid", "gridOverlay", event)) return;

  if (!layerIsOn("toggleGrid")) {
    turnButtonOn("toggleGrid");
    if (!view.gridOverlay.selectAll("*").size()) GridRenderer.render(worldContext, viewContext, appServices);
    calculateFriendlyGridSize();
    if (event && isCtrlClick(event)) editStyle("gridOverlay");
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("gridOverlay");
      return;
    }
    turnButtonOff("toggleGrid");
    GridRenderer.clear?.(viewContext);
  }
}

/**
 * WebGL-only flowing-current effect over sea route cells (see docs/plan/searoute-current-direction-visualization.md).
 * Has no SVG counterpart, so outside webglHybrid mode this only flips the stored toggle state.
 */
export function toggleSeaCurrents(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("toggleSeaCurrents", "seaCurrents", event)) return;
  if (layerIsOn("toggleSeaCurrents")) turnButtonOff("toggleSeaCurrents");
  else turnButtonOn("toggleSeaCurrents");
}

/**
 * WebGL-only ocean current vector field (direction/speed/water temperature per grid cell, see
 * docs/simulation/ocean-currents.md). Distinct from the decorative toggleSeaCurrents animation
 * above, which only replays flow along existing sea routes. Has no SVG counterpart, so outside
 * webglHybrid mode this only flips the stored toggle state.
 */
export function toggleOceanCurrents(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("toggleOceanCurrents", "oceanCurrents", event)) return;
  if (layerIsOn("toggleOceanCurrents")) turnButtonOff("toggleOceanCurrents");
  else turnButtonOn("toggleOceanCurrents");
}

/**
 * WebGL-only monthly mean surface wind field (docs/plan/wind-aspect-climate-variability.md §5.7).
 * Runtime-derived from options.winds and terrain; no SVG counterpart.
 */
export function toggleWinds(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("toggleWinds", "winds", event)) return;
  if (layerIsOn("toggleWinds")) turnButtonOff("toggleWinds");
  else turnButtonOn("toggleWinds");
}

/** Half-and-half relation badges on every shared state border (also shown by the Diplomacy Editor). */
export function toggleDiplomacy(): void {
  if (!layerIsOn("toggleDiplomacy")) {
    turnButtonOn("toggleDiplomacy");
    renderDiplomacyBadges();
  } else {
    clearDiplomacyBadges();
    turnButtonOff("toggleDiplomacy");
  }
}

export function toggleLabels(event?: MouseEvent): void {
  if (!viewContext.renderMap) return;
  if (!layerIsOn("toggleLabels")) {
    turnButtonOn("toggleLabels");
    setLayerVisibility("toggleLabels", true);
    // A preset can hide existing SVG text without clearing it. Re-rendering
    // reapplies the current zoom's visibility to those retained burg labels.
    drawLabels();
    if (event && isCtrlClick(event)) editStyle("labels");
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("labels");
      return;
    }
    turnButtonOff("toggleLabels");
    setLayerVisibility("toggleLabels", false);
  }
  // Map Labels only filters burg sprites when Options3d "Show 3D labels" is already on.
  if (ThreeDRenderer.options.isOn && ThreeDRenderer.options.labels3d) {
    ThreeDRenderer.syncLabelsFromMapLayers();
  }
}

export function toggleBurgIcons(event?: MouseEvent): void {
  if (!viewContext.renderMap) return;
  if (toggleWebglManagedLayer("toggleBurgIcons", "burgIcons", event)) return;
  if (!layerIsOn("toggleBurgIcons")) {
    turnButtonOn("toggleBurgIcons");
    BurgIconsRenderer.render(worldContext, viewContext, appServices);
    // Rendering recreates every burg group with its default hidden state. Reapply the
    // current zoom's visibility and viewport-culling rules without waiting for a zoom event.
    document.dispatchEvent(new CustomEvent("fmg:invoke-active-zooming"));
    if (event && isCtrlClick(event)) editStyle("burgIcons");
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("burgIcons");
      return;
    }
    turnButtonOff("toggleBurgIcons");
    BurgIconsRenderer.clear?.(viewContext);
  }
}

export function toggleRulers(event?: MouseEvent): void {
  if (!layerIsOn("toggleRulers")) {
    turnButtonOn("toggleRulers");
    if (event && isCtrlClick(event)) editStyle("ruler");
    rulers.draw();
    setLayerVisibility("toggleRulers", true);
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("ruler");
      return;
    }
    turnButtonOff("toggleRulers");
    viewContext.ruler.selectAll("*").remove();
    setLayerVisibility("toggleRulers", false);
  }
}

export function toggleEmblems(event?: MouseEvent): void {
  if (toggleWebglManagedLayer("toggleEmblems", "emblems", event)) return;

  if (!layerIsOn("toggleEmblems")) {
    turnButtonOn("toggleEmblems");
    if (!view.emblems.selectAll("use").size()) EmblemsRenderer.render(worldContext, viewContext, appServices);
    setLayerVisibility("toggleEmblems", true);
    document.dispatchEvent(new CustomEvent("fmg:invoke-active-zooming"));
    if (event && isCtrlClick(event)) editStyle("emblems");
  } else {
    if (event && isCtrlClick(event)) {
      editStyle("emblems");
      return;
    }
    setLayerVisibility("toggleEmblems", false);
    turnButtonOff("toggleEmblems");
  }
}

// ─── Layer reordering (jQuery UI sortable) ────────────────────────────────────

export function syncSVGLayersOrder(layers: { id: string }[]): void {
  for (let i = 1; i < layers.length; i++) {
    const current = getLayer(layers[i].id);
    const prev = getLayer(layers[i - 1].id);
    if (current && prev && current.parentNode === prev.parentNode) {
      prev.parentNode?.insertBefore(current, prev.nextSibling);
    }
  }
}

function getLayer(id: string): SVGGElement | HTMLElement | null {
  return view.getLayerNodeByToggleId(id) ?? _layerElementGetters.get(id)?.() ?? null;
}

/** Buttons whose click does not fit a MapLayerToggleAction (`action: "custom"` in MAP_LAYERS). */
export const CUSTOM_LAYER_TOGGLES: Readonly<Record<string, (event?: MouseEvent) => void>> = {
  toggleHeight,
  togglePrecipitation,
  togglePopulation,
  toggleCultures,
  toggleReligions,
  toggleGrid,
  toggleLabels,
  toggleBurgIcons,
  toggleEmblems,
  toggleRulers,
  toggleDiplomacy,
  toggleSeaCurrents,
  toggleOceanCurrents,
  toggleWinds
};

/** Click handlers by toggle id: the host buttons from MAP_LAYERS, then extension buttons. */
const TOGGLE_REGISTRY: Record<string, (event?: MouseEvent) => void> = Object.fromEntries(
  MAP_LAYER_TOGGLES.map(({ toggle }) => {
    if (toggle.action !== "custom") {
      const needsPainter = toggle.action.redraw !== "never" || toggle.action.offMode !== "hide";
      if (needsPainter && !SVG_LAYER_PAINTERS[toggle.id]) throw new Error(`[layers] no SVG painter for ${toggle.id}`);
      return [toggle.id, (event?: MouseEvent) => toggleListedLayer(toggle.id, event)];
    }
    const handler = CUSTOM_LAYER_TOGGLES[toggle.id];
    if (!handler) throw new Error(`[layers] no custom toggle for ${toggle.id}`);
    return [toggle.id, handler];
  })
);

let pending3dUpdate = false;
let pending3dSceneObjectsRebuild = false;
let precipitationAnimRafId: number | null = null;
let populationAnimRafId: number | null = null;
type LayerToggleTransitionState = "off" | "turning-on" | "on" | "turning-off";
type LayerToggleTargetState = "off" | "on";
let precipitationTransitionState: LayerToggleTransitionState = "off";
let precipitationTargetState: LayerToggleTargetState = "off";
let precipitationTransitionToken = 0;
let populationTransitionState: LayerToggleTransitionState = "off";
let populationTargetState: LayerToggleTargetState = "off";
let populationTransitionToken = 0;
let pendingWebglUpdate = false;

function syncPrecipitationTransitionState(): void {
  if (precipitationTransitionState === "turning-on" || precipitationTransitionState === "turning-off") return;
  precipitationTransitionState = layerIsOn("togglePrecipitation") ? "on" : "off";
}

function processPrecipitationTransition(): void {
  if (precipitationTransitionState === "turning-on" || precipitationTransitionState === "turning-off") return;
  if (precipitationTransitionState === precipitationTargetState) return;

  if (precipitationTargetState === "on") {
    startPrecipitationTurnOn();
    return;
  }

  startPrecipitationTurnOff();
}

function startPrecipitationTurnOn(): void {
  precipitationTransitionState = "turning-on";
  const transitionToken = ++precipitationTransitionToken;

  if (precipitationAnimRafId !== null) {
    cancelAnimationFrame(precipitationAnimRafId);
    precipitationAnimRafId = null;
  }

  if (!layerIsOn("togglePrecipitation")) turnButtonOn("togglePrecipitation");

  precipitationAnimRafId = requestAnimationFrame(() => {
    precipitationAnimRafId = null;
    if (transitionToken !== precipitationTransitionToken) return;

    animatePrecipitationTurnOn(worldContext, viewContext, appServices, () => {
      if (transitionToken !== precipitationTransitionToken) return;
      precipitationTransitionState = "on";
      processPrecipitationTransition();
    });
  });
}

function startPrecipitationTurnOff(): void {
  precipitationTransitionState = "turning-off";
  const transitionToken = ++precipitationTransitionToken;

  if (precipitationAnimRafId !== null) {
    cancelAnimationFrame(precipitationAnimRafId);
    precipitationAnimRafId = null;
  }

  if (layerIsOn("togglePrecipitation")) turnButtonOff("togglePrecipitation");

  animatePrecipitationTurnOff(viewContext, () => {
    if (transitionToken !== precipitationTransitionToken) return;
    precipitationTransitionState = "off";
    if (ThreeDRenderer.options.isOn) ThreeDRenderer.update();
    processPrecipitationTransition();
  });
}

function syncPopulationTransitionState(): void {
  if (populationTransitionState === "turning-on" || populationTransitionState === "turning-off") return;
  populationTransitionState = layerIsOn("togglePopulation") ? "on" : "off";
}

function processPopulationTransition(): void {
  if (populationTransitionState === "turning-on" || populationTransitionState === "turning-off") return;
  if (populationTransitionState === populationTargetState) return;

  if (populationTargetState === "on") {
    startPopulationTurnOn();
    return;
  }

  startPopulationTurnOff();
}

function startPopulationTurnOn(): void {
  populationTransitionState = "turning-on";
  const transitionToken = ++populationTransitionToken;

  if (populationAnimRafId !== null) {
    cancelAnimationFrame(populationAnimRafId);
    populationAnimRafId = null;
  }

  if (!layerIsOn("togglePopulation")) turnButtonOn("togglePopulation");

  populationAnimRafId = requestAnimationFrame(() => {
    populationAnimRafId = null;
    if (transitionToken !== populationTransitionToken) return;

    animatePopulationTurnOn(worldContext, viewContext, appServices, () => {
      if (transitionToken !== populationTransitionToken) return;
      populationTransitionState = "on";
      processPopulationTransition();
    });
  });
}

function startPopulationTurnOff(): void {
  populationTransitionState = "turning-off";
  const transitionToken = ++populationTransitionToken;

  if (populationAnimRafId !== null) {
    cancelAnimationFrame(populationAnimRafId);
    populationAnimRafId = null;
  }

  if (layerIsOn("togglePopulation")) turnButtonOff("togglePopulation");

  animatePopulationTurnOff(viewContext, () => {
    if (transitionToken !== populationTransitionToken) return;
    populationTransitionState = "off";
    if (ThreeDRenderer.options.isOn) ThreeDRenderer.update();
    processPopulationTransition();
  });
}

function schedule3dUpdate(rebuildSceneObjects = false) {
  if (!ThreeDRenderer.options.isOn) return;
  pending3dSceneObjectsRebuild ||= rebuildSceneObjects;
  if (pending3dUpdate) return;

  pending3dUpdate = true;
  requestAnimationFrame(() => {
    pending3dUpdate = false;
    const shouldRebuildSceneObjects = pending3dSceneObjectsRebuild;
    pending3dSceneObjectsRebuild = false;
    if (shouldRebuildSceneObjects) ThreeDRenderer.update();
    else ThreeDRenderer.updateTerrainTexture();
  });
}

// turnButtonOn/Off pass the layer id so settlement overlays rebuild in viewMesh.

/** Queues a terrain-texture refresh without rebuilding viewMesh scene objects. */
export function schedule3dTerrainUpdate(): void {
  schedule3dUpdate();
}

/** Queues a full viewMesh scene-object rebuild — used when routes' live SVG style changes. */
export function schedule3dSceneUpdate(): void {
  schedule3dUpdate(true);
}

export function scheduleWebglUpdate(): void {
  if (viewContext.renderMode !== "webglHybrid" || pendingWebglUpdate) return;
  if (!worldContext?.pack?.cells?.i) return;
  pendingWebglUpdate = true;
  requestAnimationFrame(() => {
    pendingWebglUpdate = false;
    DeckGlRenderer.render(worldContext, viewContext, appServices);
  });
}

/** Extension hooks called at the end of drawLayers() */
const _drawLayerHooks: Array<() => void> = [];
/** Extension layer element getters registered by extensions */
const _layerElementGetters = new Map<string, () => HTMLElement | null>();

/** Register a custom layer toggle handler for an extension-owned layer id */
export function registerLayerToggle(id: string, handler: (event?: MouseEvent) => void): void {
  TOGGLE_REGISTRY[id] = handler;
}

/** Register a function that returns the DOM element for an extension-owned layer */
export function registerLayerElement(id: string, getter: () => HTMLElement | null): void {
  _layerElementGetters.set(id, getter);
}

/** Register a hook called at the end of drawLayers() — used by extensions to redraw their layers */
export function registerDrawLayerHook(fn: () => void): void {
  _drawLayerHooks.push(fn);
}

/**
 * Run registered extension draw-layer hooks without a full `drawLayers()` pass.
 * Used by RenderCoordinator when only `extension.*` topics changed so tick systems
 * can mark topics instead of calling `draw*` directly (P2-12).
 */
export function runDrawLayerHooks(): void {
  for (const hook of _drawLayerHooks) hook();
}

// ─── Tool action registry (for extension-owned react-tool-action events) ─────

const _toolActionRegistry = new Map<string, (detail?: Record<string, unknown>) => void>();

/** Register a handler for a react-tool-action event name — used by extensions. */
export function registerToolAction(eventName: string, handler: (detail?: Record<string, unknown>) => void): void {
  _toolActionRegistry.set(eventName, handler);
}

/** Unregister a previously registered tool action handler. */
export function unregisterToolAction(eventName: string): void {
  _toolActionRegistry.delete(eventName);
}

/** Look up a registered tool action handler — called by tools.ts as fallback. */
export function getToolActionHandler(eventName: string): ((detail?: Record<string, unknown>) => void) | undefined {
  return _toolActionRegistry.get(eventName);
}

export function toggleLayerById(id: string, event?: MouseEvent): void {
  if (generationProgressStore.getState().isOpen) return;
  if (!viewContext.renderMap) return;
  TOGGLE_REGISTRY[id]?.(event);
}

// d3 is the UMD global exposed by the legacy <script> tag in index.html
