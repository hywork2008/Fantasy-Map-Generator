import { appPreferencesStore } from "@/state/appPreferencesStore";
import { heightmapTemplates } from "./data";
import {
  beginGenerationProfile,
  markGenerationProfile,
  measureGenerationStep,
  measureGenerationStepAsync
} from "./generators/generationProfiler";
import { createViewLayers, populateSizeRects, reinitializeMapLayers } from "./initViewLayers";
import { generationErrorDialogStore } from "./store/generationErrorDialogState";
import { closeDialogs, openAlert } from "./ui/dialogs/dialogService";
import { ERROR, INFO, WARN } from "./utils/debug";

// Azgaar (azgaar.fmg@yandex.com). Minsk, 2017-2023. MIT License
// https://github.com/Azgaar/Fantasy-Map-Generator

// jQuery setup: globals must be in a separate module so they are evaluated

import * as d3 from "d3";
import { layerIsOn } from "@/store/layerUtils";
import { captureSnapshotData, debugSnapshotsEnabled } from "@/ui/helpers/aiDebugExporter";
import { locked } from "@/ui/helpers/domUtils";
import { fitScopedMapToView, getWorldState, resetZoom, zoomTo } from "./actions";
import { appServices } from "./context/appServices";
import { simulationContext } from "./context/simulationContext";
import { viewContext } from "./context/viewContext";
import { worldContext } from "./context/worldContext";
import { applyLayersPreset, drawLayers, scheduleWebglUpdate } from "./controllers/layers";
import { resetRulers } from "./controllers/measurers";
import { updateMinimap } from "./controllers/minimap";
import { applyStoredOptions, fitMapToScreen, resizeGraphRects } from "./controllers/options";
import { applyStyleOnLoad } from "./controllers/style";
import { Biomes } from "./generators/biomes";
import { Features } from "./generators/features";
import { createInitialWorldValues, prepareGeneration, writeStoredWorldRequests } from "./generators/generationPrepare";
import { createGenerationRunContext, GENERATION_STAGES, runGenerationStage } from "./generators/generationSteps";
import { calculateMapCoordinates, currentMapExtent, type MapExtent } from "./generators/mapCoordinates";
import { getOceanCurrentClimateStatus } from "./generators/oceanCurrentClimateCorrection";
import { OceanCurrents } from "./generators/oceanCurrents";
import { reGraph } from "./generators/pack-generator";
import { generatePrecipitation } from "./generators/precipitation-generator";
import { advanceSeasonalClimate } from "./generators/seasonalClimate";
import { refreshEstimatedSubsistenceCapacity } from "./generators/subsistenceCapacity";
import { calculateTemperatures } from "./generators/temperature-generator";
import i18n from "./i18n";
import { ldb } from "./io/ldb";
import { loadMapFromURL, showUploadErrorMessage, uploadMap } from "./io/load";
import { probeMapServer, watchMapServer } from "./io/mapServer";
import { initiateAutosave } from "./io/save";
import { getBurgGroupMinZoom } from "./renderers/burgZoom";
import { renderGroupCOAs } from "./renderers/draw-emblems";
import { refreshLabeledContourLabels, refreshVisibleLabeledContourPaths } from "./renderers/draw-heightmap";
import { drawnRiverZoom } from "./renderers/draw-rivers";
import {
  BiomesRenderer,
  BordersRenderer,
  BurgIconsRenderer,
  BurgLabelsRenderer,
  CoordinatesRenderer,
  CulturesRenderer,
  drawCalendar,
  drawScaleBar,
  FeaturesRenderer,
  fitScaleBar,
  HeightmapRenderer,
  ProvincesRenderer,
  RiversRenderer,
  RoutesRenderer,
  redrawPrecipitationWindDirections,
  StateLabelsRenderer,
  StatesRenderer,
  TemperatureLayerRenderer
} from "./renderers/index";
import { eraseMapLayers } from "./renderers/layers";
import { OceanLayers } from "./renderers/ocean-layers";
import { ThreeDRenderer } from "./renderers/three-d-renderer";
import { DeckGlRenderer } from "./renderers/webgl/deckRenderer";
import { WATERFRONT_CHECK_FAILED_EVENT } from "./runtime/dualPortPlacementTask";
import { cancelMapReadyTasks, startMapReadyTasks } from "./runtime/mapReadyTaskCoordinator";
import {
  dispatchWorldGenerate,
  type GenerateRequest,
  legacyMutation,
  registerWorldGenerateHandler
} from "./runtime/worldRuntime";
import { clearMainTip, tip } from "./services/tooltipService";
import { UITour } from "./services/ui-tour";
import { recordGeneratedMap } from "./simulation/generatedWorld";
import { mapSetting } from "./simulation/mapOptions";
import { fixedGenerationValues, generationRequestStore } from "./state/generationRequestStore";
import { DEFAULT_UI_OPTIONS } from "./state/optionDefaults";
import { useDebugSnapshotState } from "./store/debugSnapshotState";
import { dialogStore } from "./store/dialogState";
import { useExtensionState } from "./store/extensionState";
import { type GenerationReviewLayerId, generationProgressStore } from "./store/generationProgressState";
import type { Grid } from "./types/Grid";
import type { Burg, BurgGroup } from "./types/models";
import { showGenerationReports } from "./ui/helpers/generationReports";
import { debounce, generateSeed, parseError, rn } from "./utils";
import { EditorBus } from "./utils/editorBus";
import { dampenBurgLabelSize, dampenStateLabelSize } from "./utils/labelZoomScale";
import { getElementById } from "./utils/nodeUtils";
import { riverDrawZoom } from "./utils/riverShape";
import { cleanupData } from "./versioning";

// ─── Debug / feature flags ────────────────────────────────────────────────────

const PRODUCTION = location.hostname && location.hostname !== "localhost" && location.hostname !== "127.0.0.1";

if (PRODUCTION && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(err => {
      console.error("ServiceWorker registration failed: ", err);
    });
  });

  window.addEventListener(
    "beforeinstallprompt",
    async event => {
      event.preventDefault();
      const Installation = await import(
        /* @vite-ignore */ `${import.meta.env.BASE_URL}modules/dynamic/installation.js?v=1.89.19`
      );
      Installation.init(event);
    },
    { once: true }
  );
}

// ─── SVG layers (appended in default render order) ───────────────────────────

// ─── SVG layer reinitialization (called after a new map SVG is loaded) ────────

// ─── Fit loaded map to screen (called after reinitializeMapLayers + fitMapToScreen) ─

export function fitMapView(): void {
  const gw = worldContext.graphWidth;
  const gh = worldContext.graphHeight;
  const sw = viewContext.svgWidth;
  const sh = viewContext.svgHeight;
  const z = rn(Math.max(sw / gw, sh / gh), 3);
  const tx = rn((-gw / 2) * z + sw / 2, 2);
  const ty = rn((-gh / 2) * z + sh / 2, 2);
  const transform = d3.zoomIdentity.translate(tx, ty).scale(z);

  // Update module-level state before svg.call so zoomRaf's no-change guard
  // doesn't skip the RAF when loading the same map a second time.
  scale = z;
  viewX = tx;
  viewY = ty;
  viewContext.scale = scale;
  viewContext.viewX = viewX;
  viewContext.viewY = viewY;
  document.dispatchEvent(new CustomEvent("fmg:zoom-level-changed", { detail: { scale } }));

  // Set viewbox transform synchronously to avoid a one-frame flash at identity.
  viewContext.viewbox.attr("transform", `translate(${tx} ${ty}) scale(${z})`);
  viewContext.viewbox.style("--route-zoom", String(z));

  // Sync D3 zoom internal state so subsequent wheel/drag events compute correctly.
  viewContext.svg.call(zoom.transform, transform);
  DeckGlRenderer.syncViewState(viewContext);
}

// ─── Main data variables ──────────────────────────────────────────────────────

viewContext.customization = 0;

const initialWorldValues = createInitialWorldValues();
const { mapHistory } = initialWorldValues;
const lineGen = d3.line().curve(d3.curveBasis);

// ─── Populate worldContext singleton (initial values) ─────────────────────────

Object.assign(worldContext, initialWorldValues);

Object.assign(viewContext, {
  lineGen
});

// ─── d3 zoom behavior ─────────────────────────────────────────────────────────

let scale = 1;
let viewX = 0;
let viewY = 0;

let rafId: number | null = null;
let pendingScaleChange = false;
let pendingPositionChange = false;
let activeZoomingTimeout: ReturnType<typeof setTimeout> | undefined;

function zoomRaf(event: { transform: { k: number; x: number; y: number } }) {
  const { k, x, y } = event.transform;

  const isScaleChanged = Boolean(scale - k);
  const isPositionChanged = Boolean(viewX - x || viewY - y);
  if (!isScaleChanged && !isPositionChanged) return;

  scale = k;
  viewX = x;
  viewY = y;
  viewContext.scale = scale;
  viewContext.viewX = viewX;
  viewContext.viewY = viewY;

  pendingScaleChange = pendingScaleChange || isScaleChanged;
  pendingPositionChange = pendingPositionChange || isPositionChanged;

  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;

    const didScaleChange = pendingScaleChange;
    const didPositionChange = pendingPositionChange;
    pendingScaleChange = false;
    pendingPositionChange = false;

    viewContext.viewbox.attr("transform", `translate(${viewX} ${viewY}) scale(${scale})`);
    if (didScaleChange) viewContext.viewbox.style("--route-zoom", String(scale));
    DeckGlRenderer.syncViewState(viewContext);

    if (didPositionChange) {
      if (layerIsOn("toggleCoordinates")) CoordinatesRenderer.render(worldContext, viewContext, appServices);
    }

    if (viewContext.customization === 1) {
      const canvas = getElementById<HTMLCanvasElement>("canvas");
      if (canvas && canvas.style.opacity !== "0") {
        const img = getElementById<HTMLImageElement>("imageToConvert");
        if (img) {
          const ctx = canvas.getContext("2d")!;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.setTransform(scale, 0, 0, scale, viewX, viewY);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
      }
    }

    if (didScaleChange || didPositionChange) {
      clearTimeout(activeZoomingTimeout);
      activeZoomingTimeout = setTimeout(() => {
        invokeActiveZooming();
      }, 100);
    }

    if (didScaleChange) {
      document.dispatchEvent(new CustomEvent("fmg:zoom-level-changed", { detail: { scale } }));
      drawScaleBar(worldContext, viewContext, appServices, viewContext.scaleBar, scale);
      fitScaleBar(
        worldContext,
        viewContext,
        appServices,
        viewContext.scaleBar,
        viewContext.svgWidth,
        viewContext.svgHeight
      );
    }

    if (didPositionChange || didScaleChange) {
      updateMinimap();
    }
  });
}

const zoom = d3
  .zoom<SVGSVGElement, unknown>()
  .scaleExtent([DEFAULT_UI_OPTIONS.zoomExtentMin, DEFAULT_UI_OPTIONS.zoomExtentMax])
  .on("zoom", zoomRaf)
  .on("end", refreshLabeledContourLabelsAfterZoom);

viewContext.zoom = zoom;
viewContext.scale = scale;
viewContext.viewX = viewX;
viewContext.viewY = viewY;

// ─── Map dimensions and settings ──────────────────────────────────────────────

applyStoredOptions();

const {
  populationRate,
  distanceScale,
  urbanization,
  urbanDensity,
  mapWidth: graphWidth,
  mapHeight: graphHeight
} = generationRequestStore.getState();
const svgWidth = graphWidth;
const svgHeight = graphHeight;

Object.assign(worldContext, {
  populationRate,
  distanceScale,
  urbanization,
  urbanDensity,
  graphWidth,
  graphHeight
});

Object.assign(viewContext, {
  svgWidth,
  svgHeight
});

// ─── App initialization ───────────────────────────────────────────────────────

export async function initMain(drawMap: boolean = true): Promise<void> {
  registerMapFileInput();

  if (drawMap) {
    createViewLayers();
    populateSizeRects();

    viewContext.scaleBar.node()?.addEventListener("mousemove", () => tip("Click to open Units Editor"));
    viewContext.scaleBar.node()?.addEventListener("click", () => EditorBus.editUnits());
    viewContext.legend
      .node()
      ?.addEventListener("mousemove", () => tip("Drag to change the position. Click to hide the legend"));
    viewContext.legend.node()?.addEventListener("click", () => EditorBus.clearLegend());
  }

  // World Configurator is available during staged generation, before
  // checkLoadParameters resolves. Register this handler first so coordinate
  // changes update both the map data and the globe preview at that point.
  registerWorldRecalculateHandler();

  if (!location.hostname) {
    openAlert(
      `Fantasy Map Generator cannot run serverless. Follow the <a href="https://github.com/Azgaar/Fantasy-Map-Generator/wiki/Run-FMG-locally" target="_blank">instructions</a> on how you can easily run a local web-server`,
      { title: "Loading error" }
    );
  } else {
    hideLoading();
    await checkLoadParameters(drawMap);
  }
  EditorBus.restoreDefaultEvents?.();
  initiateAutosave();
  // Shared map server (optional): tell this tab when the editor replaces the server map.
  void probeMapServer().then(status => {
    if (status)
      watchMapServer(() =>
        tip(
          "The shared map was updated on the server. Use Load > Map server to refresh.",
          true,
          "warning" as never,
          15000
        )
      );
  });
  initTourPromptButton();
  document.addEventListener("fmg:regenerate-map", (e: Event) => {
    regenerateMap((e as CustomEvent<{ seed?: string } | undefined>).detail);
  });
  document.addEventListener("fmg:invoke-active-zooming", invokeActiveZooming);
  document.addEventListener("fmg:fit-map-view", fitMapView);
  document.addEventListener("fmg:focus-on", focusOn);
  document.addEventListener("fmg:re-graph", () => {
    reGraph();
    if (viewContext.renderMap) OceanLayers();
  });
  document.addEventListener("fmg:reinitialize-map-layers", reinitializeMapLayers);
  document.addEventListener(WATERFRONT_CHECK_FAILED_EVENT, event => {
    const { count } = (event as CustomEvent<{ count: number }>).detail;
    tip(i18n.t("waterfrontCheck.failed", { count }), false, "warn", 15000);
  });
  document.addEventListener("fmg:simulation-updated", () => drawCalendar(worldContext, viewContext));
  document.addEventListener("fmg:render-mode-changed", () => {
    if (viewContext.renderMap) drawLayers();
  });
  document.addEventListener("fmg:map-ready-tasks-completed", () =>
    // The world's own work for this event is in simulation/generatedWorld.ts.
    {
      if (viewContext.renderMap) measureGenerationStep("drawLayers", drawLayers);
    }
  );
  useExtensionState.subscribe((state, previous) => {
    if (previous.enabledExtensions.economy && !state.enabledExtensions.economy) {
      refreshEstimatedSubsistenceCapacity(worldContext);
    }
  });
  document.addEventListener("fmg:show-statistics", showStatistics);
  document.addEventListener("fmg:generate-map-on-load", () => generateMapOnLoad(drawMap));

  window.addEventListener("resize", () => {
    if (!viewContext.renderMap) return;
    fitMapToScreen();
    fitMapView();
  });
}

function registerWorldRecalculateHandler(): void {
  document.addEventListener("fmg:world-recalculate", (e: Event) => {
    const detail = (
      e as CustomEvent<{
        coords?: boolean;
        temps?: boolean;
        prec?: boolean;
        currents?: boolean;
        biomes?: boolean;
        /** Derived monthly climate only (e.g. climate-variability option edits). */
        climate?: boolean;
        /** With `coords`: the extent a World Configurator edit asks for (the map's own when absent). */
        extent?: MapExtent;
      }>
    ).detail;
    const { coords, currents, climate, extent } = detail;
    let { temps, prec, biomes } = detail;
    // Without an asked-for extent the map keeps its coordinates (docs/plan/options-three-sections.md K5b).
    if (coords && extent) calculateMapCoordinates(extent);
    // Currents read no temperature and temperatures may read currents (docs/plan/
    // ocean-current-gyre-climate.md §5.2): solve the flow first, advect waterTemp after prec.
    // Live recompute (not a full generation): use the lower iteration tier for responsiveness
    // (see FluidSolverConstants.ITERATIONS_LIVE_RECOMPUTE).
    if (currents) {
      OceanCurrents.solveFlow(worldContext, viewContext, appServices, getWorldState(), "live");
      // The simulated correction builds temperatures from the solved flow: refresh everything downstream.
      const status = getOceanCurrentClimateStatus(worldContext.options, worldContext.mapCoordinates);
      if (status.active && status.source === "simulated") temps = prec = biomes = true;
    }
    if (temps) calculateTemperatures();
    if (climate || temps) {
      advanceSeasonalClimate({ world: worldContext, simulation: simulationContext });
      if (viewContext.renderMap && viewContext.renderMode === "svg" && layerIsOn("toggleTemperature"))
        TemperatureLayerRenderer.render(worldContext, viewContext, appServices);
    }
    if (prec) {
      generatePrecipitation();
      if (viewContext.renderMap) redrawPrecipitationWindDirections(worldContext, viewContext);
    }
    if (currents) {
      OceanCurrents.advectWaterTemp(worldContext, getWorldState());
      Features.applyOceanCurrentEnclosure();
    }
    if (biomes) {
      // Generation Settings stays available during the Landscape outline review, before
      // temperature and precipitation are created. Keep the option snapshot current for the
      // upcoming Climate stage, but defer biome assignment until its climate inputs exist.
      const liveOptions = generationRequestStore.getState();
      worldContext.options.biomeRegionProfile = liveOptions.biomeRegionProfile;
      worldContext.options.volcanicSoilStrength = liveOptions.volcanicSoilStrength;
      if (!worldContext.grid.cells.temp || !worldContext.grid.cells.prec) return;

      legacyMutation(() => {
        Biomes.define(getWorldState());
        return { result: undefined, topics: ["map.physical"] };
      });

      if (viewContext.renderMap && viewContext.renderMode === "svg" && layerIsOn("toggleBiomes")) {
        BiomesRenderer.render(worldContext, viewContext, appServices);
      }
    }
  });
}

function registerMapFileInput(): void {
  const input = document.querySelector<HTMLInputElement>("#fileInputs #mapToLoad");
  if (!input) return;

  input.addEventListener("change", event => {
    const target = event.currentTarget;
    if (!(target instanceof HTMLInputElement)) return;
    const file = target.files?.[0];
    target.value = "";
    if (!file) return;

    if (!file.name.endsWith(".map") && !file.name.endsWith(".gz") && !file.name.endsWith(".fmg")) {
      openAlert(
        "Please upload a map file (<i>.fmg</i>, <i>.map</i>, or <i>.gz</i> formats) you have previously downloaded",
        {
          title: "Invalid file format"
        }
      );
      return;
    }

    uploadMap(file);
  });
}

function applyTransition(id: string, duration: number, opacity: number) {
  const el = getElementById<HTMLElement>(id);
  if (!el) return;
  el.style.transition = `opacity ${duration}ms`;
  el.style.opacity = String(opacity);
}

export function hideLoading() {
  applyTransition("loading", 3000, 0);
  applyTransition("optionsContainer", 2000, 1);
  applyTransition("tooltip", 3000, 1);
}

export function showLoading() {
  applyTransition("loading", 200, 1);
  applyTransition("optionsContainer", 100, 0);
  applyTransition("tooltip", 200, 0);
}

async function checkLoadParameters(drawMap: boolean) {
  const url = new URL(window.location.href);
  const params = url.searchParams;

  if (params.get("maplink")) {
    WARN && console.warn("Load map from URL");
    const maplink = params.get("maplink")!;
    const pattern = /(ftp|http|https):\/\/(\w+:{0,1}\w*@)?(\S+)(:[0-9]+)?(\/|\/([\w#!:.?+=&%@!\-/]))?/;
    const valid = pattern.test(maplink);
    if (valid) {
      setTimeout(() => {
        loadMapFromURL(maplink, 1);
      }, 1000);
      return;
    } else showUploadErrorMessage("Map link is not a valid URL", maplink, 0);
  }

  if (params.get("seed")) {
    WARN && console.warn("Generate map for seed");
    await generateMapOnLoad(drawMap);
    return;
  }

  if (appPreferencesStore.getState().onloadBehavior === "lastSaved") {
    try {
      const blob = await ldb.get("lastMap");
      if (blob) {
        WARN && console.warn("Loading last stored map");
        uploadMap(blob);
        return;
      }
    } catch (error) {
      ERROR && console.error(error);
    }
  }

  WARN && console.warn("Generate random map");
  generateMapOnLoad(drawMap);
}

export async function generateMapOnLoad(drawMap: boolean = true) {
  beginGenerationProfile("load");
  await measureGenerationStepAsync("load", async () => {
    await measureGenerationStepAsync("applyStyleOnLoad", applyStyleOnLoad);
    if (!(await runGenerationProfiled())) return;
    if (drawMap) {
      measureGenerationStep("applyLayersPreset", applyLayersPreset);
      measureGenerationStep("drawLayers", drawLayers);
      measureGenerationStep("fitMapToScreen", fitMapToScreen);
      measureGenerationStep("focusOn", focusOn);
      markGenerationProfile("drawn");
      void startMapReadyTasks();
    }
  });
}

export function focusOn() {
  const url = new URL(window.location.href);
  const params = url.searchParams;

  const fromMGCG = params.get("from") === "MFCG" && document.referrer;
  if (fromMGCG) {
    if (params.get("seed")!.length === 13) {
      const burgSeed = params.get("seed")!.slice(-4);
      params.set("burg", burgSeed);
    } else {
      findBurgForMFCG(params);
      return;
    }
  }

  const scaleParam = params.get("scale");
  const cellParam = params.get("cell");
  const burgParam = params.get("burg");

  if (scaleParam || cellParam || burgParam) {
    const z = +scaleParam! || 8;

    if (cellParam) {
      const cell = +cellParam;
      const [x, y] = worldContext.pack.cells.p[cell];
      zoomTo(x, y, z, 1600);
      return;
    }

    if (burgParam) {
      const burg = Number.isNaN(+burgParam)
        ? worldContext.pack.burgs.find(b => b.name === burgParam)
        : worldContext.pack.burgs[+burgParam];
      if (!burg) return;

      const { x, y } = burg;
      zoomTo(x, y, z, 1600);
      return;
    }

    const x = +params.get("x")! || worldContext.graphWidth / 2;
    const y = +params.get("y")! || worldContext.graphHeight / 2;
    zoomTo(x, y, z, 1600);
  }
}

function setElementDisplayById(id: string, display: string): void {
  const element = getElementById<HTMLElement>(id);
  if (!element) return;
  element.style.display = display;
}

function initTourPromptButton() {
  const MAX_SHOWS = 3;
  const STORAGE_KEY = "fmg-tour-prompt-count";
  const btn = getElementById<HTMLElement>("tourPromptButton");
  if (!btn) return;

  const count = parseInt(localStorage.getItem(STORAGE_KEY) || "0", 10);
  if (count >= MAX_SHOWS) return;

  localStorage.setItem(STORAGE_KEY, String(count + 1));
  setElementDisplayById("tourPromptButton", "flex");
  btn.addEventListener("click", () => {
    UITour.start();
  });
}

function findBurgForMFCG(params: URLSearchParams) {
  const { cells: packedCells, burgs } = worldContext.pack;
  if (worldContext.pack.burgs.length < 2) {
    ERROR && console.error("Cannot select a burg for MFCG");
    return;
  }

  const size = +params.get("size")!;
  const coast = +params.get("coast")!;
  const port = +params.get("port")!;
  const river = +params.get("river")!;

  let selection = defineSelection(coast, port, river);
  if (!selection.length) selection = defineSelection(coast, !port, !river);
  if (!selection.length) selection = defineSelection(!coast, 0, !river);
  if (!selection.length) selection = [burgs[1]];

  function defineSelection(c: number | boolean, p: number | boolean, r: number | boolean) {
    if (p && r) return burgs.filter(b => b.port && packedCells.r[b.cell]);
    if (!p && c && r) return burgs.filter(b => !b.port && packedCells.t[b.cell] === 1 && packedCells.r[b.cell]);
    if (!c && !r) return burgs.filter(b => packedCells.t[b.cell] !== 1 && !packedCells.r[b.cell]);
    if (!c && r) return burgs.filter(b => packedCells.t[b.cell] !== 1 && packedCells.r[b.cell]);
    if (c && r) return burgs.filter(b => packedCells.t[b.cell] === 1 && packedCells.r[b.cell]);
    return [];
  }

  const selected = d3.leastIndex(
    selection,
    (a, b) => Math.abs((a.population ?? 0) - size) - Math.abs((b.population ?? 0) - size)
  );
  if (selected === undefined) {
    ERROR && console.error("Cannot select a burg for MFCG");
    return;
  }
  const burgId = selection[selected].i;
  if (!burgId) {
    ERROR && console.error("Cannot select a burg for MFCG");
    return;
  }

  const b = burgs[burgId] as Burg & Record<string, unknown>;
  const referrer = new URL(document.referrer);
  for (const p of referrer.searchParams) {
    if (p[0] === "name") b.name = p[1];
    else if (p[0] === "size") b.population = +p[1];
    else if (p[0] === "seed") b.MFCG = +p[1];
    else if (p[0] === "shantytown") b.shanty = +p[1];
    else b[p[0]] = +p[1];
  }
  if (params.get("name") && params.get("name") !== "null") b.name = params.get("name") ?? undefined;

  const label = viewContext.burgLabels.select(`[data-id='${burgId}']`);
  if (label.size()) {
    label
      .text(b.name ?? "")
      .classed("drag", true)
      .on("mouseover", function () {
        (this as Element).classList.remove("drag");
        label.on("mouseover", null);
      });
  }

  zoomTo(b.x, b.y, 8, 1600);
  invokeActiveZooming();
  tip(`Here stands the glorious city of ${b.name}`, true, "success", 15000);
}

// ─── Zoom helpers ─────────────────────────────────────────────────────────────

export { zoomTo } from "./actions";

// Keep broad political labels out of the way once more detailed burg labels are visible.
// Add a burg group here to make its visibility mutually exclusive with a label group.
const LABEL_GROUP_EXCLUSIONS: Readonly<Record<string, readonly string[]>> = {
  states: ["city"],
  countries: ["city"]
};

// State emblems use an independent density rule from the label exclusion above.
const STATE_EMBLEM_HIDE_SCALE = 7;

export function invokeActiveZooming() {
  const isOptimized = appPreferencesStore.getState().shapeRendering === "optimizeSpeed";

  if (
    viewContext.coastline.select("#sea_island").size() &&
    +viewContext.coastline.select("#sea_island").attr("auto-filter")
  ) {
    const filter = scale > 1.5 && scale <= 2.6 ? null : scale > 2.6 ? "url(#blurFilter)" : "url(#dropShadow)";
    viewContext.coastline.select("#sea_island").attr("filter", filter);
  }

  const burgGroups = (worldContext.options.burgs?.groups || []) as BurgGroup[];
  const isBurgGroupHidden = (groupId: string) => scale < getBurgGroupMinZoom(groupId, burgGroups);
  const isLabelGroupExcludedByVisibleBurgGroup = (groupId: string) =>
    (LABEL_GROUP_EXCLUSIONS[groupId] ?? []).some(
      burgGroupId => burgGroups.some(group => group.name === burgGroupId) && !isBurgGroupHidden(burgGroupId)
    );

  const cullViewportElements = <GElement extends d3.BaseType, Datum, PElement extends d3.BaseType, PDatum>(
    selection: d3.Selection<GElement, Datum, PElement, PDatum>,
    margin: number,
    selector: string
  ) => {
    if (scale > 3) {
      const vLeft = -viewX / scale - margin;
      const vTop = -viewY / scale - margin;
      const vRight = (viewContext.svgWidth - viewX) / scale + margin;
      const vBottom = (viewContext.svgHeight - viewY) / scale + margin;

      selection.selectAll<SVGElement, unknown>(selector).each(function () {
        if (!this.hasAttribute("x") || !this.hasAttribute("y")) return;
        const x = +this.getAttribute("x")!;
        const y = +this.getAttribute("y")!;
        if (x > vLeft && x < vRight && y > vTop && y < vBottom) this.classList.remove("hidden");
        else this.classList.add("hidden");
      });
    } else {
      const hiddenSelector = selector
        .split(",")
        .map(s => `${s.trim()}.hidden`)
        .join(", ");
      selection.selectAll<SVGElement, unknown>(hiddenSelector).each(function () {
        this.classList.remove("hidden");
      });
    }
  };

  if (layerIsOn("toggleLabels")) {
    viewContext.labels.selectAll<SVGGElement, unknown>("g").each(function () {
      if (this.id === "burgLabels") return;

      const parent = this.parentElement;
      if (parent && parent.id === "burgLabels") {
        const hidden = isBurgGroupHidden(this.id);
        if (hidden) {
          this.classList.add("hidden");
        } else {
          this.classList.remove("hidden");
          // Reduce font-size at high zoom so labels don't overrun each other
          const baseSize = +(this.getAttribute("data-size") || this.getAttribute("font-size") || 0);
          if (baseSize > 0) {
            if (!this.hasAttribute("data-size")) this.setAttribute("data-size", String(baseSize));
            this.setAttribute("font-size", String(dampenBurgLabelSize(baseSize, scale)));
          }
        }
        return;
      }

      if (isLabelGroupExcludedByVisibleBurgGroup(this.id)) {
        this.classList.add("hidden");
        return;
      }

      const desired = +(this.getAttribute("data-size") || 0);
      const relative = dampenStateLabelSize(desired, scale);
      if (appPreferencesStore.getState().rescaleLabels) this.setAttribute("font-size", String(relative));

      const hidden = appPreferencesStore.getState().hideLabels && (relative * scale < 6 || relative * scale > 60);
      if (hidden) this.classList.add("hidden");
      else this.classList.remove("hidden");
    });

    cullViewportElements(viewContext.labels, 100, "text");
  }

  if (layerIsOn("toggleBurgIcons")) {
    viewContext.icons.selectAll<SVGGElement, unknown>("g#burgIcons > g").each(function () {
      const hidden = isBurgGroupHidden(this.id);
      if (hidden) {
        this.classList.add("hidden");
      } else {
        this.classList.remove("hidden");
        // Reduce icon size (1em-based symbols) at high zoom
        const baseSize = +(this.getAttribute("data-size") || this.getAttribute("font-size") || 0);
        if (baseSize > 0) {
          if (!this.hasAttribute("data-size")) this.setAttribute("data-size", String(baseSize));
          this.setAttribute("font-size", String(dampenBurgLabelSize(baseSize, scale)));
        }
      }
    });

    cullViewportElements(viewContext.icons, 20, "use, circle");
  }

  if (layerIsOn("toggleEmblems")) {
    viewContext.emblems.selectAll<SVGGElement, unknown>("g").each(function () {
      // burgEmblems container: reduce font-size at high zoom (COA <use> elements use width/height in em units)
      if (this.id === "burgEmblems") {
        const baseSize = +(this.getAttribute("data-zoom-size") || this.getAttribute("font-size") || 0);
        if (baseSize > 0) {
          this.setAttribute("font-size", String(dampenBurgLabelSize(baseSize, scale)));
        }
        return;
      }

      const parent = this.parentElement;
      if (parent && parent.id === "burgEmblems") {
        const hidden = isBurgGroupHidden(this.id);
        if (hidden) this.classList.add("hidden");
        else this.classList.remove("hidden");
        return;
      }

      const emblemScaleThresholds: Record<string, number> = { stateEmblems: 0, provinceEmblems: 2 };
      const minScale = emblemScaleThresholds[this.id] ?? 0;
      // Reduce font-size at high zoom so state/province COAs don't grow too large
      const baseSize = +(this.getAttribute("data-zoom-size") || this.getAttribute("font-size") || 0);
      if (baseSize > 0) {
        this.setAttribute("font-size", String(dampenBurgLabelSize(baseSize, scale)));
      }
      const scaledSize = +(this.getAttribute("font-size") ?? 0) * scale;
      const isStateEmblem = this.id === "stateEmblems";
      const hidden =
        scale < minScale ||
        (isStateEmblem && scale >= STATE_EMBLEM_HIDE_SCALE) ||
        ((getElementById("hideEmblems") as HTMLInputElement)?.checked && (scaledSize < 25 || scaledSize > 300));
      if (hidden) this.classList.add("hidden");
      else this.classList.remove("hidden");
      if (!hidden && appServices.COArenderer && this.children.length && !this.children[0].getAttribute("href"))
        renderGroupCOAs(worldContext, viewContext, appServices, this);
    });

    viewContext.emblems.selectAll<SVGGElement, unknown>("g#burgEmblems > g").each(function () {
      const hidden = this.classList.contains("hidden");
      if (!hidden && appServices.COArenderer && this.children.length && !this.children[0].getAttribute("href")) {
        renderGroupCOAs(worldContext, viewContext, appServices, this.parentElement as unknown as SVGGElement);
      }
    });

    // Viewport culling: hide individual <use> elements whose positions fall outside the visible area.
    // x/y attributes are top-left corners in map coordinates; margin accounts for emblem half-size.
    cullViewportElements(viewContext.emblems, 100, "use");
  }

  if (layerIsOn("toggleGoods")) {
    // Viewport culling + zoom-scale threshold for goods icons and burg plates.
    // data-min-scale encodes the minimum zoom level needed to show each element:
    // high-production locations are visible from afar, low-production only when zoomed in.
    const GOODS_MARGIN = 20;
    const vLeft = -viewX / scale - GOODS_MARGIN;
    const vTop = -viewY / scale - GOODS_MARGIN;
    const vRight = (viewContext.svgWidth - viewX) / scale + GOODS_MARGIN;
    const vBottom = (viewContext.svgHeight - viewY) / scale + GOODS_MARGIN;

    d3.select<SVGGElement, unknown>("#goods")
      .selectAll<SVGGElement, unknown>("#goodsIcons > g, #goodsBurgs > g")
      .each(function () {
        const x = +this.getAttribute("data-x")!;
        const y = +this.getAttribute("data-y")!;
        const minScale = +this.getAttribute("data-min-scale")! || 0;

        const inViewport = x > vLeft && x < vRight && y > vTop && y < vBottom;
        const aboveThreshold = scale >= minScale;

        if (inViewport && aboveThreshold) this.classList.remove("hidden");
        else this.classList.add("hidden");
      });
  }

  if (!viewContext.customization && !isOptimized) {
    const desired = +viewContext.statesHalo.attr("data-width");
    const haloSize = rn(desired / scale ** 0.8, 2);
    viewContext.statesHalo.attr("stroke-width", haloSize).style("display", haloSize > 0.1 ? "block" : "none");
  }

  +viewContext.markers.attr("rescale") &&
    worldContext.pack.markers?.forEach(marker => {
      const { i, x = 0, y = 0, size = 30, hidden } = marker;
      const el = !hidden ? getElementById<SVGUseElement>(`marker${i}`) : null;
      if (!el) return;

      const zoomedSize = Math.max(rn(size / 5 + 24 / scale, 2), 1);
      el.setAttribute("width", String(zoomedSize));
      el.setAttribute("height", String(zoomedSize));
      el.setAttribute("x", String(rn(x - zoomedSize / 2, 1)));
      el.setAttribute("y", String(rn(y - zoomedSize, 1)));
    });

  if (layerIsOn("toggleRulers")) {
    const size = rn((10 / scale ** 0.3) * 2, 2);
    viewContext.ruler.selectAll("text").attr("font-size", size);
  }

  // Rivers narrow on screen toward their physical width as the map zooms in (riverDrawOffset,
  // docs/plan/fmg-harbour-model.md §6.4). SVG paths are redrawn when the river zoom level changes;
  // WebGL rebuilds its river layer from the same level in the update below.
  if (viewContext.renderMode === "svg" && layerIsOn("toggleRivers")) {
    const drawn = drawnRiverZoom(viewContext);
    if (drawn !== null && drawn !== riverDrawZoom(scale)) RiversRenderer.render(worldContext, viewContext, appServices);
  }

  // WebGL labels read their base size directly from data-size (not the SVG font-size attribute
  // updated above) and dampen it themselves using the current scale, so a rebuild here just
  // reflects the settled zoom level. No-op when the render mode isn't webglHybrid.
  scheduleWebglUpdate();
}

/** Refresh visible labels after zooming ends without rebuilding the fixed-density contour geometry. */
function refreshLabeledContourLabelsAfterZoom(): void {
  const { heightmapRenderingMode } = appPreferencesStore.getState();
  if (
    !viewContext.renderMap ||
    viewContext.renderMode !== "svg" ||
    heightmapRenderingMode !== "labeledContours" ||
    !layerIsOn("toggleHeight")
  ) {
    return;
  }

  refreshVisibleLabeledContourPaths(viewContext);
  refreshLabeledContourLabels(viewContext);
}

// ─── Drag-to-upload ───────────────────────────────────────────────────────────

function getMapOverlayElement(): HTMLElement | null {
  return getElementById<HTMLElement>("mapOverlay");
}

function setMapOverlayVisible(visible: boolean): void {
  const overlay = getMapOverlayElement();
  if (!overlay) return;
  overlay.style.display = visible ? "" : "none";
}

function setMapOverlayContent(content: string): void {
  const overlay = getMapOverlayElement();
  if (!overlay) return;
  overlay.innerHTML = content;
}

void (function addDragToUpload() {
  document.addEventListener("dragover", e => {
    e.stopPropagation();
    e.preventDefault();
    setMapOverlayVisible(true);
  });

  document.addEventListener("dragleave", () => {
    setMapOverlayVisible(false);
  });

  document.addEventListener("drop", e => {
    e.stopPropagation();
    e.preventDefault();

    setMapOverlayVisible(false);
    if (e.dataTransfer?.items?.length !== 1) return;
    const file = e.dataTransfer.items[0].getAsFile();
    if (!file) return;

    if (!file.name.endsWith(".map") && !file.name.endsWith(".gz") && !file.name.endsWith(".fmg")) {
      openAlert(
        "Please upload a map file (<i>.fmg</i>, <i>.map</i>, or <i>.gz</i> formats) you have previously downloaded",
        {
          title: "Invalid file format"
        }
      );
      return;
    }

    setMapOverlayVisible(true);
    setMapOverlayContent("Uploading<span>.</span><span>.</span><span>.</span>");
    if (closeDialogs) closeDialogs();
    uploadMap(file, () => {
      setMapOverlayVisible(false);
      setMapOverlayContent("Drop a map file to open");
    });
  });
})();

// ─── Map generation ───────────────────────────────────────────────────────────

/**
 * Data-plane generation pipeline used as the `world.generate` handler.
 * Writes into live pack/grid as a temporary staging area; WorldRuntime
 * validates and publishes a fullReplace commit only on success.
 */
async function runGeneratePipeline(request: GenerateRequest): Promise<void> {
  useDebugSnapshotState.getState().clearAll();
  const canReviewStages = viewContext.renderMap && document.getElementById("react-ui-container") !== null;
  const isInitialGeneration = !worldContext.mapId;

  let activeRequest = request;
  let restartAt = 0;
  INFO && console.group("Generated Map");
  // Once per request: edits made in the World Configurator while reviewing a stage survive its restarts.
  writeStoredWorldRequests();

  while (true) {
    const preparedRequest = activeRequest;
    activeRequest = measureGenerationStep("prepare", () => prepareGenerationStage(preparedRequest));
    const redrawLocked = new URL(window.location.href).searchParams.get("options") === "default";
    const context = createGenerationRunContext({ fixed: () => fixedGenerationValues(redrawLocked) });
    let shouldRestart = false;

    for (let stageIndex = 0; stageIndex < GENERATION_STAGES.length; stageIndex++) {
      const stage = GENERATION_STAGES[stageIndex];
      if (canReviewStages) generationProgressStore.getState().beginStage(stageIndex, isInitialGeneration);
      await measureGenerationStepAsync(stage, () => runGenerationStage(stage, context));
      // The generators draw nothing; the wind arrows belong to the precipitation layer.
      if (stage === "climate-and-waterways" && viewContext.renderMap)
        redrawPrecipitationWindDirections(worldContext, viewContext);
      if (!canReviewStages || stageIndex < restartAt) continue;
      if (!generationProgressStore.getState().autoRun) {
        measureGenerationStep("review-preview", () =>
          renderGenerationReviewPreview(stageIndex, generationProgressStore.getState().reviewLayers)
        );
      }
      // fmg:perf subtracts this user wait from the active generation time.
      markGenerationProfile("review-waiting");
      const action = await measureGenerationStepAsync("review-wait", () =>
        generationProgressStore.getState().waitForAction(stageIndex)
      );
      if (action === "loadMap") throw new MapLoadRequestedError();
      if (action === "next") continue;

      if (action === "restartWithSeed") {
        // Redirect the in-flight pipeline to a new seed instead of spawning a second,
        // concurrent generate() call — the paused loop below simply restarts at stage 0.
        restartAt = 0;
        activeRequest = { seed: generationProgressStore.getState().restartSeed ?? undefined };
      } else {
        restartAt = action === "previous" ? Math.max(0, stageIndex - 1) : action === "retryStage" ? stageIndex : 0;
        activeRequest = action === "retryLandscape" ? { graph: null } : activeRequest;
      }
      shouldRestart = true;
      break;
    }

    if (!shouldRestart) return;
    // A generation stage shares mutable legacy buffers with its successors.
    // Rebuilding from a deterministic seed is the safe rollback boundary.
    if (canReviewStages) generationProgressStore.getState().beginStage(restartAt, isInitialGeneration);
  }
}

/** A saved map is about to replace the incomplete generation world. */
class MapLoadRequestedError extends Error {
  constructor() {
    super("Map load requested during generation");
  }
}

function prepareGenerationStage(request: GenerateRequest): GenerateRequest {
  invokeActiveZooming();
  const prepared = prepareGeneration(
    { ...request, seed: request.seed ?? browserSeed() },
    {
      defaultCanvasSize: { mapWidth: window.innerWidth, mapHeight: window.innerHeight },
      randomizeLocked: new URL(window.location.href).searchParams.get("options") === "default"
    }
  );
  const seedInput = getElementById<HTMLInputElement>("optionsSeed");
  if (seedInput) seedInput.value = prepared.seed;
  resizeGraphRects();
  if (viewContext.renderMap) undraw();
  resetRulers();
  return prepared;
}

const GENERATION_REVIEW_SVG_LAYER_IDS = [
  "oceanLayers",
  "landmass",
  "terrs",
  "biomes",
  "rivers",
  "cults",
  "regions",
  "provs",
  "borders",
  "routes",
  "icons",
  "anchors",
  "labels"
] as const;

function renderGenerationReviewPreview(stageIndex: number, reviewLayers: readonly GenerationReviewLayerId[]): void {
  if (!viewContext.renderMap) return;
  // Stage reviews are SVG because deck.gl has no complete world data yet.
  document.body.classList.add("fmg-generation-review-preview");
  DeckGlRenderer.clear(viewContext);

  for (const id of GENERATION_REVIEW_SVG_LAYER_IDS) {
    const layer = document.getElementById(id);
    if (!(layer instanceof SVGElement)) continue;
    layer.classList.remove("fmg-layer-hidden");
    layer.style.removeProperty("display");
  }

  HeightmapRenderer.clear?.(viewContext);
  BiomesRenderer.clear?.(viewContext);
  RiversRenderer.clear?.(viewContext);
  CulturesRenderer.clear?.(viewContext);
  StatesRenderer.clear?.(viewContext);
  BordersRenderer.clear?.(viewContext);
  ProvincesRenderer.clear?.(viewContext);
  RoutesRenderer.clear?.(viewContext);
  BurgIconsRenderer.clear?.(viewContext);
  BurgLabelsRenderer.clear?.(viewContext);
  StateLabelsRenderer.clear?.(viewContext);
  viewContext.defs.select("#textPaths").selectAll("path").remove();

  OceanLayers();
  FeaturesRenderer.render(worldContext, viewContext, appServices);
  const selectedLayers = new Set(reviewLayers);

  if (selectedLayers.has("terrain")) HeightmapRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("biomes")) BiomesRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("rivers")) RiversRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("cultures")) CulturesRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("states")) StatesRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("provinces")) ProvincesRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("borders")) BordersRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("routes")) RoutesRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("settlements")) BurgIconsRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("settlementLabels")) BurgLabelsRenderer.render(worldContext, viewContext, appServices);
  if (selectedLayers.has("stateLabels") && stageIndex >= 3) {
    StateLabelsRenderer.render(worldContext, viewContext, appServices);
  }
}

document.addEventListener("fmg:render-generation-review", () => {
  const { isOpen, isGenerating, currentStage, reviewLayers } = generationProgressStore.getState();
  if (!isOpen || isGenerating) return;
  renderGenerationReviewPreview(currentStage, reviewLayers);
});

document.addEventListener("fmg:world-configurator-updated", () => {
  const { isOpen, isGenerating, currentStage, autoRun, reviewLayers } = generationProgressStore.getState();
  if (!isOpen || isGenerating || autoRun || currentStage !== 1) return;
  renderGenerationReviewPreview(currentStage, reviewLayers);
});

// Register once at module load so dispatch is available before initMain completes.
registerWorldGenerateHandler(runGeneratePipeline);

/** Executes generation and reports whether it published a complete world. */
async function runGeneration(opts?: { seed?: string; graph?: Grid | null }): Promise<boolean> {
  cancelMapReadyTasks();
  const timeStart = performance.now();
  try {
    const commit = await measureGenerationStepAsync("world-runtime", () => dispatchWorldGenerate(opts ?? {}));
    if (!commit) throw new Error("world.generate did not produce a commit");

    if (debugSnapshotsEnabled()) {
      useDebugSnapshotState.getState().addSnapshot({
        tickCount: 0,
        year: simulationContext.currentYear,
        label: "Initial Generation",
        isLocked: true,
        data: captureSnapshotData()
      });
    }

    measureGenerationStep("drawScaleBar", () =>
      drawScaleBar(worldContext, viewContext, appServices, viewContext.scaleBar, scale)
    );
    measureGenerationStep("drawCalendar", () => drawCalendar(worldContext, viewContext));

    WARN && console.warn(`TOTAL: ${rn((performance.now() - timeStart) / 1000, 2)}s`);
    measureGenerationStep("showStatistics", showStatistics);
    fitScopedMapToView();
    INFO && console.groupEnd();
    document.body.classList.remove("fmg-generation-review-preview");
    generationProgressStore.getState().finish();
    showGenerationReports();
    return true;
  } catch (error) {
    if (error instanceof MapLoadRequestedError) {
      generationProgressStore.getState().fail();
      return false;
    }
    ERROR && console.error(error);
    try {
      INFO && console.groupEnd();
    } catch {
      /* group may not be open if failure was early */
    }
    const parsedError = parseError(error);
    clearMainTip();
    document.body.classList.remove("fmg-generation-review-preview");

    generationErrorDialogStore.getState().open({
      errorText: parsedError,
      onCleanup: () => cleanupData(),
      onRegenerate: () => regenerateMap("generation error")
    });
    generationProgressStore.getState().fail();
    return false;
  }
}

/** Public generation entry point. It intentionally preserves the void public API. */
export async function generate(opts?: { seed?: string; graph?: Grid | null }): Promise<void> {
  beginGenerationProfile("generate");
  const generated = await measureGenerationStepAsync("generate", () => runGenerationProfiled(opts));
  if (generated) void startMapReadyTasks();
}

async function runGenerationProfiled(opts?: { seed?: string; graph?: Grid | null }): Promise<boolean> {
  const generated = await measureGenerationStepAsync("generation", () => runGeneration(opts));
  markGenerationProfile(generated ? "generated" : "failed");
  return generated;
}

export { getWorldState } from "./actions";

/** The first map takes the URL's seed (`?seed`, or a Medieval Fantasy City Generator link); later ones a new seed. */
function browserSeed(): string {
  const first = !mapHistory[0];
  const params = new URL(window.location.href).searchParams;
  const urlSeed = params.get("seed");
  if (first && params.get("from") === "MFCG" && urlSeed && urlSeed.length === 13) return urlSeed.slice(0, -4);
  if (first && urlSeed) return urlSeed;
  return generateSeed();
}

export function showStatistics() {
  const heightmap = generationRequestStore.getState().template;
  const isTemplate = heightmap in heightmapTemplates;
  const heightmapType = isTemplate ? "template" : "precreated";
  const isRandomTemplate = isTemplate && !locked("template") ? "random " : "";

  const stats = `  Seed: ${worldContext.seed}
    Canvas size: ${worldContext.graphWidth}x${worldContext.graphHeight} px
    Heightmap: ${heightmap}
    Template: ${isRandomTemplate}${heightmapType}
    Points: ${worldContext.grid.points.length}
    Cells: ${worldContext.pack.cells.i.length}
    Map size: ${currentMapExtent().mapSize}%
    States: ${worldContext.pack.states.length - 1}
    Provinces: ${worldContext.pack.provinces.length - 1}
    Burgs: ${worldContext.pack.burgs.length - 1}
    Religions: ${worldContext.pack.religions.length - 1}
    Culture set: ${mapSetting("culturesSet")}
    Cultures: ${worldContext.pack.cultures.length - 1}`;

  recordGeneratedMap(mapHistory, heightmap);
  INFO && console.info(stats);

  window.dispatchEvent(
    new CustomEvent("map:generated", { detail: { seed: worldContext.seed, mapId: worldContext.mapId } })
  );
}

export const regenerateMap = debounce(async (opts?: { seed?: string } | string) => {
  WARN && console.warn("Generate new random map");

  const { points: pointsForLoading } = generationRequestStore.getState();
  const cellsDesired = pointsForLoading === 4 ? 10000 : pointsForLoading * 2500;
  const shouldShowLoading = cellsDesired > 10000;
  shouldShowLoading && showLoading();

  closeDialogs("#worldConfigurator, #options3d");
  viewContext.customization = 0;

  beginGenerationProfile("regenerate");
  await measureGenerationStepAsync("regenerate", async () => {
    resetZoom(1000);
    measureGenerationStep("undraw", undraw);
    if (!(await runGenerationProfiled(typeof opts === "string" ? { seed: opts } : opts))) {
      shouldShowLoading && hideLoading();
      return;
    }
    measureGenerationStep("drawLayers", drawLayers);
    void startMapReadyTasks();
    if (ThreeDRenderer.options.isOn) ThreeDRenderer.redraw();
    if (dialogStore.getState().openDialogs.has("worldConfigurator")) EditorBus.editWorld();

    measureGenerationStep("fitMapToScreen", fitMapToScreen);
    markGenerationProfile("drawn");
    shouldShowLoading && hideLoading();
    clearMainTip();
  });
}, 250);

export function undraw() {
  // Clear deck.gl as well so the old Economy Goods polygons cannot survive while
  // a new map is being staged.
  DeckGlRenderer.clear(viewContext);
  DeckGlRenderer.discardWorldData();
  eraseMapLayers(viewContext);
  viewContext.defs
    .node()!
    .querySelectorAll("path, clipPath, svg")
    .forEach(el => {
      el.remove();
    });
  const coasEl = getElementById<HTMLElement>("coas");
  if (coasEl) coasEl.innerHTML = "";
  worldContext.notes = [];
  EditorBus.unfog();
}
