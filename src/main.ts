import { heightmapTemplates } from "./data";
import {
  computeMapCoordinates,
  EARTH_AXIAL_TILT_DEG,
  EARTH_DEFAULT_MAP_SIZE,
  EARTH_TEMPERATURE_PRESET,
  getEarthMapLatitudeSpan,
  getTemperateLatitudeBound
} from "./data/earthConfig";
import { getEarthRegion, getTemplateDistanceScale, getTemplateLatitudeSpan } from "./data/earthRegions";
import { isFantasyCulturesSet } from "./data/raceCivicStance";
import {
  beginGenerationProfile,
  markGenerationProfile,
  measureGenerationStep,
  measureGenerationStepAsync
} from "./generators/generationProfiler";
import { createViewLayers, populateSizeRects, reinitializeMapLayers } from "./initViewLayers";
import { settlementGeometrySession } from "./services/settlementGeometrySession";
import { generationErrorDialogStore } from "./store/generationErrorDialogState";
import { closeDialogs, openAlert } from "./ui/dialogs/dialogService";
import { DEBUG, ERROR, INFO, TIME, WARN } from "./utils/debug";

// Azgaar (azgaar.fmg@yandex.com). Minsk, 2017-2023. MIT License
// https://github.com/Azgaar/Fantasy-Map-Generator

// jQuery setup: globals must be in a separate module so they are evaluated

import Alea from "alea";
import * as d3 from "d3";
import { fitScopedMapToView, getWorldState, resetZoom, zoomTo } from "./actions";
import { appServices, initRng } from "./context/appServices";
import {
  createEmptyFrontierSimulationState,
  createEmptyWildernessEcologyState,
  simulationContext
} from "./context/simulationContext";
import { viewContext } from "./context/viewContext";
import { worldContext } from "./context/worldContext";
import { applyLayersPreset, drawLayers, scheduleWebglUpdate } from "./controllers/layers";
import { resetRulers } from "./controllers/measurers";
import { updateMinimap } from "./controllers/minimap";
import {
  applyGraphSize,
  applyMapScope,
  applyStoredOptions,
  fitMapToScreen,
  randomizeOptions
} from "./controllers/options";
import { applyStyleOnLoad } from "./controllers/style";
import { applyLabTerrain } from "./debug/riverPortLab/labOptions";
import { Biomes } from "./generators/biomes";
import { Burgs } from "./generators/burgs-generator";
import { generateCaveSystems } from "./generators/caveSystems";
import { buildClimateVariabilityOptions } from "./generators/climateVariabilityOptions";
import { Cultures } from "./generators/cultures-generator";
import { dangerSuitabilityMultiplier } from "./generators/dangerExpandPolicy";
import { spawnDeepWorms } from "./generators/deepWormEcology";
import { applyHistoricalWarScars } from "./generators/demography-simulator";
import { Dungeons } from "./generators/dungeons-generator";
import { Features } from "./generators/features";
import { initializeForestStock } from "./generators/forestStock";
import { FrontierForts } from "./generators/frontierFortsGenerator";
import { getPreferredDispersedFrontierStarts } from "./generators/frontierStartPlacement";
import { ensureFuneralRemainsSeeded } from "./generators/funeralRites";
import { HeightmapGenerator } from "./generators/heightmap-generator";
import { Ice } from "./generators/ice";
import { Lakes } from "./generators/lakes";
import { beginInitialLandUse, initializeSettlementLandUse } from "./generators/landUse";
import { LavaFlows } from "./generators/lavaFlows";
import { Markers } from "./generators/markers-generator";
import { Military } from "./generators/military-generator";
import { Names } from "./generators/names-generator";
import {
  buildOceanCurrentClimateOptions,
  computeOceanCurrentAnnualOffset,
  preloadOceanCurrentClimate
} from "./generators/oceanCurrentClimateCorrection";
import { normalizeOceanCurrentDynamics } from "./generators/oceanCurrentDynamics";
import { OceanCurrents } from "./generators/oceanCurrents";
import { generateAnnualPrecipitation } from "./generators/precipitationModel";
import { Provinces } from "./generators/provinces-generator";
import { Religions } from "./generators/religions-generator";
import { Rivers } from "./generators/river-generator";
import { Routes } from "./generators/routes-generator";
import { advanceSeasonalClimate } from "./generators/seasonalClimate";
import { seedDwarfHoldOikoumene, withDwarfMountainRegion } from "./generators/seedDwarfHoldOikoumene";
import { applyInitialSettlementPattern } from "./generators/settlementPattern";
import { scoreCellSite } from "./generators/siteSuitability";
import { States } from "./generators/states-generator";
import { generateSubsistenceCapacity, refreshEstimatedSubsistenceCapacity } from "./generators/subsistenceCapacity";
import { computeWorldTerrainAspect } from "./generators/terrainAspect";
import { Threats } from "./generators/threats-generator";
import { initSimulationClock } from "./generators/timeEngine";
import { establishVassalage } from "./generators/vassalage";
import { assignWildLandTags } from "./generators/wildLandTags";
import { Zones } from "./generators/zones-generator";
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
  drawPrecipitationWindDirections,
  drawScaleBar,
  FeaturesRenderer,
  fitScaleBar,
  HeightmapRenderer,
  ProvincesRenderer,
  RiversRenderer,
  RoutesRenderer,
  StateLabelsRenderer,
  StatesRenderer,
  TemperatureLayerRenderer
} from "./renderers/index";
import { OceanLayers } from "./renderers/ocean-layers";
import { ThreeDRenderer } from "./renderers/three-d-renderer";
import { DeckGlRenderer } from "./renderers/webgl/deckRenderer";
import { WATERFRONT_CHECK_FAILED_EVENT } from "./runtime/dualPortPlacementTask";
import { bindExtensionStateSlices, resetExtensionStateSlices } from "./runtime/extensionStateSlices";
import { cancelMapReadyTasks, startMapReadyTasks } from "./runtime/mapReadyTaskCoordinator";
import { bindSimulationBurgState, resetSimulationBurgState } from "./runtime/simulationBurgState";
import { bindSimulationCellColumns } from "./runtime/simulationCellColumns";
import { bindSimulationMilitaryState, resetSimulationMilitaryState } from "./runtime/simulationMilitaryState";
import { bindSimulationStateState, resetSimulationStateState } from "./runtime/simulationStateState";
import {
  dispatchWorldGenerate,
  type GenerateRequest,
  legacyMutation,
  registerWorldGenerateHandler
} from "./runtime/worldRuntime";
import { clearMainTip, tip } from "./services/tooltipService";
import { UITour } from "./services/ui-tour";
import { useDebugSnapshotState } from "./store/debugSnapshotState";
import { dialogStore } from "./store/dialogState";
import { useExtensionState } from "./store/extensionState";
import { type GenerationReviewLayerId, generationProgressStore } from "./store/generationProgressState";
import { DEFAULT_UI_OPTIONS, type OptionsState, useOptionsState } from "./store/optionsState";
import type { Grid } from "./types/Grid";
import type { Burg, BurgGroup } from "./types/models";
import {
  TYPED_ARRAY_MAX_VALUES as _TMP,
  calculateVoronoi,
  createTypedArray,
  debounce,
  gauss,
  generateGrid,
  generateSeed,
  getPackPolygon,
  minmax,
  normalize,
  P,
  parseError,
  rand,
  rn,
  safeParseJSON,
  shouldRegenerateGrid
} from "./utils";
import { captureSnapshotData, debugSnapshotsEnabled } from "./utils/aiDebugExporter";
import { normalizeConflictAutonomy } from "./utils/conflictAutonomy";
import { locked } from "./utils/domUtils";
import { EditorBus } from "./utils/editorBus";
import { defaultGunpowderEraEnabled } from "./utils/gunpowderEra";
import { dampenBurgLabelSize, dampenStateLabelSize } from "./utils/labelZoomScale";
import { layerIsOn } from "./utils/layerUtils";
import { scopedMapSize, scopedStatesNumber } from "./utils/mapScope";
import { getElementById } from "./utils/nodeUtils";
import { riverDrawZoom } from "./utils/riverShape";
import { cleanupData } from "./versioning";

const UINT16_MAX = _TMP.UINT16_MAX;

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

const mapHistory: Array<{ seed: string; width: number; height: number; template: string; created: number }> = [];

viewContext.customization = 0;

const options = {
  pinNotes: false,
  winds: [225, 45, 225, 315, 135, 315],
  temperatureEquator: EARTH_TEMPERATURE_PRESET.equator,
  temperatureNorthPole: EARTH_TEMPERATURE_PRESET.northPole,
  temperatureSouthPole: EARTH_TEMPERATURE_PRESET.southPole,
  axialTilt: EARTH_AXIAL_TILT_DEG,
  stateLabelsMode: "auto",
  showBurgPreview: true,
  // Phase 0 compatibility baseline. Phase 1 makes this drive settlement placement.
  initialSettlementPattern: "standard" as const,
  biomeRegionProfile: "global" as const,
  volcanicSoilStrength: 50,
  ruralEcosystemDetail: "detailed" as const,
  winterLivestockSlaughter: "off" as const,
  ironDepositsPerState: 0.4,
  burgs: {
    groups: (safeParseJSON(localStorage.getItem("burg-groups") ?? "") as BurgGroup[] | null) || Burgs.getDefaultGroups()
  }
};

const style = { burgLabels: {}, burgIcons: {}, anchors: {} };

const biomesData = Biomes.getDefault();
const nameBases = Names.getNameBases();
const lineGen = d3.line().curve(d3.curveBasis);

// ─── Populate worldContext singleton (initial values) ─────────────────────────

Object.assign(worldContext, {
  mapHistory,
  options,
  style,
  biomesData,
  nameBases
});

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
} = useOptionsState.getState();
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
    measureGenerationStep("map-ready-completed", () => {
      // Economy publishes its own result; OFF uses the independently calibrated host estimate.
      if (pendingInitialLandUse) {
        measureGenerationStep("initializeSettlementLandUse", () =>
          initializeSettlementLandUse(worldContext, useOptionsState.getState().year)
        );
        pendingInitialLandUse = false;
      }
      if (!useExtensionState.getState().enabledExtensions.economy)
        measureGenerationStep("refreshEstimatedSubsistenceCapacity", () =>
          refreshEstimatedSubsistenceCapacity(worldContext)
        );
      if (viewContext.renderMap) measureGenerationStep("drawLayers", drawLayers);
    })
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
    const { coords, temps, prec, currents, biomes, climate } = (
      e as CustomEvent<{
        coords?: boolean;
        temps?: boolean;
        prec?: boolean;
        currents?: boolean;
        biomes?: boolean;
        /** Derived monthly climate only (e.g. climate-variability option edits). */
        climate?: boolean;
      }>
    ).detail;
    if (coords) calculateMapCoordinates();
    // Currents read no temperature and temperatures may read currents (docs/plan/
    // ocean-current-gyre-climate.md §5.2): solve the flow first, advect waterTemp after prec.
    // Live recompute (not a full generation): use the lower iteration tier for responsiveness
    // (see FluidSolverConstants.ITERATIONS_LIVE_RECOMPUTE).
    if (currents) OceanCurrents.solveFlow(worldContext, viewContext, appServices, getWorldState(), "live");
    if (temps) calculateTemperatures();
    if (climate || temps) {
      advanceSeasonalClimate({ world: worldContext, simulation: simulationContext });
      if (viewContext.renderMap && viewContext.renderMode === "svg" && layerIsOn("toggleTemperature"))
        TemperatureLayerRenderer.render(worldContext, viewContext, appServices);
    }
    if (prec) generatePrecipitation();
    if (currents) {
      OceanCurrents.advectWaterTemp(worldContext, getWorldState());
      Features.applyOceanCurrentEnclosure();
    }
    if (biomes) {
      // Generation Settings stays available during the Landscape outline review, before
      // temperature and precipitation are created. Keep the option snapshot current for the
      // upcoming Climate stage, but defer biome assignment until its climate inputs exist.
      const liveOptions = useOptionsState.getState();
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

  if (useOptionsState.getState().onloadBehavior === "lastSaved") {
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
  const isOptimized = useOptionsState.getState().shapeRendering === "optimizeSpeed";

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
      if (useOptionsState.getState().rescaleLabels) this.setAttribute("font-size", String(relative));

      const hidden = useOptionsState.getState().hideLabels && (relative * scale < 6 || relative * scale > 60);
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
  const { heightmapRenderingMode } = useOptionsState.getState();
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

  while (true) {
    const preparedRequest = activeRequest;
    activeRequest = measureGenerationStep("prepare", () => prepareGenerationStage(preparedRequest));
    const stages = getGenerationStages();
    let shouldRestart = false;

    for (let stageIndex = 0; stageIndex < stages.length; stageIndex++) {
      if (canReviewStages) generationProgressStore.getState().beginStage(stageIndex, isInitialGeneration);
      await measureGenerationStepAsync(GENERATION_STAGE_PROFILE_NAMES[stageIndex], stages[stageIndex]);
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
  const { seed: precreatedSeed, graph: precreatedGraph } = request;
  invokeActiveZooming();
  setSeed(precreatedSeed);

  applyGraphSize();
  randomizeOptions();
  // After randomizeOptions(): an unlocked scope/density resets there before it shrinks the canvas.
  const scopedGrid = precreatedGraph ? null : applyMapScope();
  // An unset switch (the Military Options dialog stores it once the user changes it) follows the period.
  if (localStorage.getItem("gunpowderEraEnabled") === null)
    useOptionsState
      .getState()
      .setOption("gunpowderEraEnabled", defaultGunpowderEraEnabled(useOptionsState.getState().historicalPeriod));
  worldContext.options.gunpowderEraEnabled = useOptionsState.getState().gunpowderEraEnabled;
  worldContext.options.initialFirearmsUnstocked = useOptionsState.getState().initialFirearmsUnstocked;
  worldContext.options.historicalPeriod = useOptionsState.getState().historicalPeriod;
  worldContext.options.forceIndustrialCultures = useOptionsState.getState().forceIndustrialCultures;
  worldContext.options.conflictAutonomy = normalizeConflictAutonomy(useOptionsState.getState().conflictAutonomy);
  worldContext.options.initialSettlementPattern = useOptionsState.getState().initialSettlementPattern;
  worldContext.options.initialPolityRealmSize = useOptionsState.getState().initialPolityRealmSize;
  worldContext.options.frontierStartMode = useOptionsState.getState().frontierStartMode;
  worldContext.options.frontierPolitySpacing = useOptionsState.getState().frontierPolitySpacing;
  worldContext.options.portCoastPlacement = useOptionsState.getState().portCoastPlacement;
  worldContext.options.harbourQuayScope = useOptionsState.getState().harbourQuayScope;
  worldContext.options.riverMouthAtCoast = true;
  worldContext.options.harbourModel = true;
  worldContext.options.biomeRegionProfile = useOptionsState.getState().biomeRegionProfile;
  worldContext.options.volcanicSoilStrength = useOptionsState.getState().volcanicSoilStrength;
  worldContext.options.climateVariability = buildClimateVariabilityOptions(
    useOptionsState.getState(),
    useOptionsState.getState().year
  );
  worldContext.options.oceanCurrentClimate = buildOceanCurrentClimateOptions(
    useOptionsState.getState().oceanCurrentClimateMode,
    useOptionsState.getState().oceanCurrentClimateStrength,
    useOptionsState.getState().template
  );
  worldContext.options.oceanCurrentDynamics = normalizeOceanCurrentDynamics(
    useOptionsState.getState().oceanCurrentDynamics
  );
  worldContext.options.ruralEcosystemDetail = useOptionsState.getState().ruralEcosystemDetail;
  worldContext.options.winterLivestockSlaughter = useOptionsState.getState().winterLivestockSlaughter;
  worldContext.options.economyStartMode = useOptionsState.getState().economyStartMode;
  worldContext.options.moneyScaleBase = useOptionsState.getState().moneyScaleBase;
  worldContext.options.startMoneyScale = useOptionsState.getState().startMoneyScale;
  worldContext.options.ironDepositsPerState = useOptionsState.getState().ironDepositsPerState;

  if (
    shouldRegenerateGrid(
      worldContext.grid,
      worldContext.seed,
      worldContext.graphWidth,
      worldContext.graphHeight,
      scopedGrid
    )
  ) {
    Object.keys(worldContext.grid).forEach(k => {
      delete (worldContext.grid as unknown as Record<string, unknown>)[k];
    });
    Object.assign(
      worldContext.grid,
      precreatedGraph || generateGrid(worldContext.seed, worldContext.graphWidth, worldContext.graphHeight, scopedGrid)
    );
  } else delete (worldContext.grid.cells as { h?: unknown }).h;

  Object.keys(worldContext.pack).forEach(k => {
    delete (worldContext.pack as unknown as Record<string, unknown>)[k];
  });
  Object.assign(worldContext.pack, {} as typeof worldContext.pack);
  // Clear project-bearing simulation slices immediately. Pack wipe leaves React
  // panels (e.g. FrontierStatusPanel) able to re-render before the late
  // initSimulationClock() at the end of generation; stale cull/frontier projects
  // would then index pack.states that no longer exist.
  delete simulationContext.landUse;
  pendingInitialLandUse = true;
  beginInitialLandUse(worldContext);
  simulationContext.frontier = createEmptyFrontierSimulationState();
  simulationContext.wilderness = createEmptyWildernessEcologyState();
  resetExtensionStateSlices(simulationContext);
  resetSimulationBurgState(simulationContext);
  resetSimulationStateState(simulationContext);
  resetSimulationMilitaryState(simulationContext);
  if (viewContext.renderMap) undraw();
  return { ...request, seed: worldContext.seed };
}

const GENERATION_STAGE_PROFILE_NAMES = [
  "landscape-outline",
  "climate-and-waterways",
  "cultures-and-settlements",
  "realms-and-routes",
  "finish-the-world"
] as const;

function getGenerationStages(): Array<() => Promise<void>> {
  const geometrySession = settlementGeometrySession(worldContext);
  const step = measureGenerationStep;
  return [
    async () => {
      worldContext.grid.cells.h = await measureGenerationStepAsync("HeightmapGenerator.generate", () =>
        HeightmapGenerator.generate(worldContext, viewContext, appServices, worldContext.grid)
      );
      // River-Port Lab (docs/plan/river-port-lab.md): sea border, drainage basin, inland lakes.
      applyLabTerrain(worldContext.grid, worldContext.grid.cells.h as Uint8Array);
      step("Features.markupGrid", () => Features.markupGrid());
      step("addLakesInDeepDepressions", addLakesInDeepDepressions);
      step("openNearSeaLakes", openNearSeaLakes);
      step("reGraph", reGraph);
      step("Features.markupPack", () => Features.markupPack());
      step("resetRulers", resetRulers);
    },
    async () => {
      if (viewContext.renderMap) step("OceanLayers", () => OceanLayers());
      step("defineMapSize", defineMapSize);
      step("calculateMapCoordinates", calculateMapCoordinates);
      const state = getWorldState();
      // Ocean currents read no temperature; solving them first lets calculateTemperatures() use
      // them (docs/plan/ocean-current-gyre-climate.md §5.1). waterTemp is advected afterwards.
      step("OceanCurrents.solveFlow", () => OceanCurrents.solveFlow(worldContext, viewContext, appServices, state));
      // calculateTemperatures() reads the ocean-current raster synchronously.
      await preloadOceanCurrentClimate(worldContext.options);
      step("calculateTemperatures", calculateTemperatures);
      step("generatePrecipitation", generatePrecipitation);
      step("OceanCurrents.advectWaterTemp", () => OceanCurrents.advectWaterTemp(worldContext, state));
      // Options → Generation "Enclosure calculation" may prefer the current-speed-based score
      // over the fixed-radius heuristic markupPack() already assigned; Rivers/Biomes/Features
      // below read pack.cells.enclosure, so this must run before them.
      step("Features.applyOceanCurrentEnclosure", () => Features.applyOceanCurrentEnclosure());
      step("Rivers.generate", () => Rivers.generate(worldContext, viewContext, appServices, state));
      step("LavaFlows.generate", () => LavaFlows.generate(worldContext, viewContext, appServices, state));
      step("Biomes.define", () => Biomes.define(state));
      step("Features.defineGroups", () => Features.defineGroups());
      step("Ice.generate", () => Ice.generate(worldContext, viewContext, appServices, state));
    },
    async () => {
      // Generation Settings stays editable while earlier stages are paused for review, so the
      // snapshot `prepareGenerationStage` took can be stale (e.g. Frontier picked by randomization,
      // then switched back to Standard). Settlement options are first consumed from here on.
      const liveOptions = useOptionsState.getState();
      worldContext.options.initialSettlementPattern = liveOptions.initialSettlementPattern;
      worldContext.options.initialPolityRealmSize = liveOptions.initialPolityRealmSize;
      worldContext.options.frontierStartMode = liveOptions.frontierStartMode;
      worldContext.options.frontierPolitySpacing = liveOptions.frontierPolitySpacing;
      const state = getWorldState();
      step("Threats.generate", () => Threats.generate(worldContext, viewContext, appServices, state));
      step("rankCells", rankCells);
      step("generateSubsistenceCapacity", () => generateSubsistenceCapacity(worldContext));
      // Underground realm Phase 1 (docs/plan/underground-realm-and-supernatural-areas.md §3.1,
      // §3.3): cave systems must exist before Cultures.generate/expand so a Dwarf culture's
      // territory can be moved into one below, and non-Fantasy maps skip it entirely (empty
      // domains ⇒ every downstream reader treats it like a legacy save).
      const subterraneanDomains = isFantasyCulturesSet(useOptionsState.getState().culturesSet)
        ? step("generateCaveSystems", () =>
            generateCaveSystems(worldContext.seed, worldContext.pack.cells, worldContext.biomesData)
          )
        : [];
      worldContext.pack.subterraneanDomains = subterraneanDomains;
      // Phase 4 (docs §4.3a): Deep Worms are ordinary Monsters confined to underground domain
      // cells, so the generic danger field + player/threat-cull-job pipeline picks them up with
      // no further wiring. Spawned right after cave systems exist, before anything (Cultures'
      // expansion cost, Settlement Foundation's danger suitability) reads `cells.danger`.
      step("Threats.appendMonstersAndRebuildDanger", () =>
        Threats.appendMonstersAndRebuildDanger(
          worldContext,
          spawnDeepWorms(subterraneanDomains, (worldContext.pack.monsters?.length ?? 0) + 1)
        )
      );
      step("Cultures.generate", () => Cultures.generate(worldContext, viewContext, appServices, state));
      step("Cultures.expand", () => Cultures.expand(state));
      const optionsSnap = useOptionsState.getState();
      // Phase 2 (docs §3.4): claims the best cave system for the Dwarf culture and computes its
      // underground food-web capacity, before Settlement Foundation runs below. `dwarfHold` is
      // spliced into the Foundation plan after it is built (§7.3 — must not wait until
      // Burgs.generate the way the Giant precedent does, or frontier/marches get a one-cell
      // Dwarf enclave with no capital).
      const dwarfHold = step("seedDwarfHoldOikoumene", () =>
        seedDwarfHoldOikoumene(worldContext, optionsSnap.culturesSet, optionsSnap.initialPopulationSaturation / 100)
      );
      const preferredFrontierStarts =
        optionsSnap.initialSettlementPattern === "frontier" && optionsSnap.frontierPolitySpacing === "dispersed"
          ? step("getPreferredDispersedFrontierStarts", () =>
              getPreferredDispersedFrontierStarts({
                pack: worldContext.pack,
                realmSize: optionsSnap.initialPolityRealmSize,
                polityCount: scopedStatesNumber(worldContext.grid, optionsSnap.statesNumber),
                startMode: optionsSnap.frontierStartMode,
                climate: { temperature: worldContext.grid.cells.temp, precipitation: worldContext.grid.cells.prec }
              })
            )
          : undefined;
      const settlementPattern = step("applyInitialSettlementPattern", () =>
        applyInitialSettlementPattern(
          worldContext.pack.cells,
          worldContext.options.initialSettlementPattern,
          optionsSnap.initialPopulationSaturation / 100,
          Math.random,
          {
            temperature: worldContext.grid.cells.temp,
            precipitation: worldContext.grid.cells.prec,
            features: worldContext.pack.features
          },
          scopedStatesNumber(worldContext.grid, optionsSnap.statesNumber),
          optionsSnap.oikoumeneLandShare,
          optionsSnap.frontierPolitySpacing,
          optionsSnap.frontierStartMode,
          preferredFrontierStarts?.cells,
          preferredFrontierStarts?.landmassOrder
        )
      );
      if (settlementPattern.plan)
        worldContext.pack.settlementFoundation = withDwarfMountainRegion(settlementPattern.plan, dwarfHold);
      else delete worldContext.pack.settlementFoundation;
      step("Burgs.generate", () => Burgs.generate(worldContext, viewContext, appServices, state, { deferShift: true }));
      await measureGenerationStepAsync("Burgs.shiftAsync", () => Burgs.shiftAsync({ geometrySession }));
    },
    async () => {
      const state = getWorldState();
      const generateRoutes = () =>
        step("Routes.generate", () => Routes.generate(worldContext, viewContext, appServices, state));
      const generateStates = () =>
        step("States.generate", () => States.generate(worldContext, viewContext, appServices, state));
      const shiftConnected = () =>
        measureGenerationStepAsync("Burgs.shiftAsync(connected)", () =>
          Burgs.shiftAsync({ connectStateLandmasses: true, geometrySession })
        );
      if (worldContext.options.initialSettlementPattern !== "standard") {
        generateRoutes();
        generateStates();
        await shiftConnected();
        generateRoutes();
      } else {
        generateStates();
        await shiftConnected();
        generateRoutes();
      }
      step("Religions.generate", () => Religions.generate(worldContext, viewContext, appServices, state));
      step("Burgs.specify", () => Burgs.specify(worldContext, viewContext, appServices, state));
      step("States.collectStatistics", () => States.collectStatistics(state));
      step("States.defineStateForms", () => States.defineStateForms(state));
      // Phase 3: classify unclaimed land after politics are painted.
      step("assignWildLandTags", () => assignWildLandTags(worldContext.pack.cells));
      step("Provinces.generate", () => Provinces.generate(worldContext, viewContext, appServices, state));
      step("Provinces.getPoles", () => Provinces.getPoles(state));
      step("Rivers.specify", () => Rivers.specify(worldContext, viewContext, appServices, state));
      step("Lakes.defineNames", () => Lakes.defineNames(state));
    },
    async () => {
      const state = getWorldState();
      step("Military.generate", () => Military.generate(worldContext, viewContext, appServices, state));
      step("establishVassalage", () => establishVassalage(worldContext.pack, worldContext.populationRate));
      step("FrontierForts.generate", () => FrontierForts.generate(worldContext, viewContext, appServices, state));
      step("Markers.generate", () => Markers.generate(worldContext, viewContext, appServices, state));
      // High Fantasy dungeon sites (boss + treasure); after markers so icons share the layer.
      step("Dungeons.generate", () => Dungeons.generate(worldContext, { year: useOptionsState.getState().year }));
      step("Zones.generate", () => Zones.generate(worldContext, viewContext, appServices, state));
      // The graph's compatibility adapters are already installed by reGraph().
      // Seed the simulation-owned timber stock only after Biomes has assigned
      // each cell's static forest capacity and settlement generation has finished.
      step("initializeForestStock", () => initializeForestStock(worldContext.pack.cells));
      step("initSimulationClock", initSimulationClock);
      step("ensureFuneralRemainsSeeded", ensureFuneralRemainsSeeded);
      step("advanceSeasonalClimate", () =>
        advanceSeasonalClimate({ world: worldContext, simulation: simulationContext })
      );
      step("bindSimulationState", () => {
        bindSimulationBurgState(worldContext, simulationContext);
        bindSimulationStateState(worldContext, simulationContext);
        bindSimulationMilitaryState(worldContext, simulationContext);
        bindExtensionStateSlices(worldContext, simulationContext);
      });
      step("applyHistoricalWarScars", applyHistoricalWarScars);
      step("Threats.appendCasualtyNotes", () => Threats.appendCasualtyNotes(worldContext));
      step("Names.getMapName", () => Names.getMapName(false));
      if (!worldContext.mapId) worldContext.mapId = Date.now();
    }
  ];
}

let pendingInitialLandUse = false;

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

function setSeed(precreatedSeed?: string) {
  if (!precreatedSeed) {
    const first = !mapHistory[0];
    const params = new URL(window.location.href).searchParams;
    const urlSeed = params.get("seed");
    if (first && params.get("from") === "MFCG" && urlSeed && urlSeed.length === 13)
      worldContext.seed = urlSeed.slice(0, -4);
    else if (first && urlSeed) worldContext.seed = urlSeed;
    else worldContext.seed = generateSeed();
  } else {
    worldContext.seed = precreatedSeed;
  }

  useOptionsState.getState().setOption("seed", worldContext.seed);
  const seedInput = getElementById<HTMLInputElement>("optionsSeed");
  if (seedInput) seedInput.value = worldContext.seed;
  Math.random = Alea(worldContext.seed);
  initRng(worldContext.seed);
}

// ─── Lake helpers ──────────────────────────────────────────────────────────

export function addLakesInDeepDepressions() {
  TIME && console.time("addLakesInDeepDepressions");
  const elevationLimit = +(getElementById<HTMLOutputElement>("lakeElevationLimitOutput")?.value ?? "80");
  if (elevationLimit === 80) return;

  const { cells: gridCells, features } = worldContext.grid;
  const { c, h, b } = gridCells;

  for (const i of gridCells.i) {
    if (b[i] || h[i] < 20) continue;

    const minHeight = d3.min(c[i].map((idx: number) => h[idx])) ?? Infinity;
    if (h[i] > minHeight) continue;

    let deep = true;
    const threshold = h[i] + elevationLimit;
    const queue = [i];
    const checked: boolean[] = [];
    checked[i] = true;

    while (deep && queue.length) {
      const q = queue.pop()!;

      for (const n of c[q]) {
        if (checked[n]) continue;
        if (h[n] >= threshold) continue;
        if (h[n] < 20) {
          deep = false;
          break;
        }

        checked[n] = true;
        queue.push(n);
      }
    }

    if (deep) {
      const lakeCells = [i].concat(c[i].filter((n: number) => h[n] === h[i]));
      addLake(lakeCells);
    }
  }

  function addLake(lakeCells: number[]) {
    const f = features.length;

    lakeCells.forEach(i => {
      gridCells.h[i] = 19;
      gridCells.t[i] = -1;
      gridCells.f[i] = f;
      c[i].forEach((n: number) => {
        if (!lakeCells.includes(n)) gridCells.t[n] = 1;
      });
    });

    features.push({ i: f, land: false, border: false, type: "lake" });
  }

  TIME && console.timeEnd("addLakesInDeepDepressions");
}

export function openNearSeaLakes() {
  if (useOptionsState.getState().template === "Atoll") return;

  const { cells: gridCells, features } = worldContext.grid;
  if (!features.find(f => f.type === "lake")) return;
  TIME && console.time("openLakes");
  const LIMIT = 22;

  for (const i of gridCells.i) {
    const lakeFeatureId = gridCells.f[i];
    if (features[lakeFeatureId].type !== "lake") continue;

    check_neighbours: for (const c of gridCells.c[i]) {
      if (gridCells.t[c] !== 1 || gridCells.h[c] > LIMIT) continue;

      for (const n of gridCells.c[c]) {
        const ocean = gridCells.f[n];
        if (features[ocean].type !== "ocean") continue;
        removeLake(c, lakeFeatureId, ocean);
        break check_neighbours;
      }
    }
  }

  function removeLake(thresholdCellId: number, lakeFeatureId: number, oceanFeatureId: number) {
    gridCells.h[thresholdCellId] = 19;
    gridCells.t[thresholdCellId] = -1;
    gridCells.f[thresholdCellId] = oceanFeatureId;
    gridCells.c[thresholdCellId].forEach((c: number) => {
      if (gridCells.h[c] >= 20) gridCells.t[c] = 1;
    });

    gridCells.i.forEach((i: number) => {
      if (gridCells.f[i] === lakeFeatureId) gridCells.f[i] = oceanFeatureId;
    });
    features[lakeFeatureId].type = "ocean";
  }

  TIME && console.timeEnd("openLakes");
}

// ─── Map size and coordinates ──────────────────────────────────────────────

function defineMapSize() {
  const randomize = new URL(window.location.href).searchParams.get("options") === "default";
  const options = useOptionsState.getState();
  const updates: Partial<OptionsState> = {};
  const earthRegion = getEarthRegion(options.template);
  // A scoped (Province/Islet) canvas covers a matching share of the globe, keeping km per pixel.
  const scope = worldContext.grid.scope;
  if (earthRegion) {
    const { latitude, longitude } = earthRegion.climateAnchor;
    const mapSize = scopedMapSize(earthRegion.climateAnchor.mapSize, scope);
    if (randomize || !locked("mapSize")) updates.mapSize = mapSize;
    if (randomize || !locked("latitude")) updates.latitude = latitude;
    if (randomize || !locked("longitude")) updates.longitude = longitude;
    if (randomize || !locked("distanceScale")) {
      const appliedMapSize = updates.mapSize ?? mapSize;
      const distanceScale = getTemplateDistanceScale(options.template, appliedMapSize, worldContext.graphWidth);
      updates.distanceScale = distanceScale;
      worldContext.distanceScale = distanceScale;
    }
    if (Object.keys(updates).length > 0) useOptionsState.getState().setOptions(updates);
    return;
  }
  if (randomize || !locked("mapSize")) updates.mapSize = scopedMapSize(EARTH_DEFAULT_MAP_SIZE, scope);
  if (randomize || !locked("latitude")) {
    const latT = getEarthMapLatitudeSpan(
      updates.mapSize ?? options.mapSize,
      worldContext.graphWidth,
      worldContext.graphHeight
    );
    const maxCenterLatitude = 90 - latT / 2;
    // Bias toward temperate latitudes rather than drawing uniformly across the full
    // range: a uniform draw makes near-polar (icy, low-habitability) random maps
    // disproportionately common now that the Earth-realistic pole temperatures
    // (EARTH_TEMPERATURE_PRESET) are asymmetric and quite cold. Cap the CENTER
    // latitude so the map's pole-ward edge (center + latT / 2) never lands past the
    // Arctic/Antarctic Circle — the temperate/cold climate transition also used by
    // getGeozone() (src/services/cellInfoService.ts). At the extreme of the random
    // range the edge just reaches that line rather than drawing deep into the cold
    // zone; the map always ends up on the warm side. This only bounds the automatic
    // draw — unlocking "latitude" and setting it manually can still place the map
    // in an uninhabitably cold band.
    const hemisphereSign = P(0.5) ? 1 : -1;
    const temperateBound = getTemperateLatitudeBound(latT, maxCenterLatitude);
    // A scoped map spans only a degree or two, so its center latitude is its whole climate: keep it
    // well inside the temperate band or a Province/Islet map is often entirely subpolar and empty.
    const magnitude = scope ? gauss(35, 10, 5, Math.min(temperateBound, 50)) : gauss(40, 20, 0, temperateBound);
    updates.latitude = rn(hemisphereSign * magnitude, 1);
  }
  if (randomize || !locked("longitude")) updates.longitude = rn(Math.random() * 100, 1);
  if (randomize || !locked("distanceScale")) {
    const mapSize = updates.mapSize ?? options.mapSize;
    const distanceScale = getTemplateDistanceScale(options.template, mapSize, worldContext.graphWidth);
    updates.distanceScale = distanceScale;
    worldContext.distanceScale = distanceScale;
  }
  if (Object.keys(updates).length > 0) useOptionsState.getState().setOptions(updates);
}

export function calculateMapCoordinates() {
  const options = useOptionsState.getState();
  // Earth-region templates only seed the initial climateAnchor in defineMapSize().
  // Live World Configurator edits must be able to move that window — e.g. put a
  // Japan-shaped heightmap at the pole or on the equator — so coordinates always
  // follow the current mapSize / latitude / longitude options.
  const { graphWidth, graphHeight } = worldContext;
  // Earth-region graphs keep their true km shape, so the span comes from the template (not lonT · h/w).
  const latitudeSpan = getTemplateLatitudeSpan(options.template, options.mapSize, graphWidth, graphHeight);
  worldContext.mapCoordinates = computeMapCoordinates(options, graphWidth, graphHeight, latitudeSpan);
}

// ─── Temperature model ────────────────────────────────────────────────────────

export function calculateTemperatures() {
  TIME && console.time("calculateTemperatures");
  const { cells: gridCells } = worldContext.grid;
  gridCells.temp = new Int8Array(gridCells.i.length);
  // The live graph, not the startup canvas: Earth-region graphs keep their true km shape and loaded maps keep their own
  // size, so the module-level canvas size would misplace latitude rows (the ocean current offset reads worldContext too).
  const { graphHeight } = worldContext;

  const { temperatureEquator, temperatureNorthPole, temperatureSouthPole } = options;
  const tropics = [16, -20];
  const tropicalGradient = 0.15;

  const tempNorthTropic = temperatureEquator - tropics[0] * tropicalGradient;
  const northernGradient = (tempNorthTropic - temperatureNorthPole) / (90 - tropics[0]);

  const tempSouthTropic = temperatureEquator + tropics[1] * tropicalGradient;
  const southernGradient = (tempSouthTropic - temperatureSouthPole) / (90 + tropics[1]);

  const rawExp = useOptionsState.getState().heightExponent;
  const exponent = Number.isFinite(rawExp) && rawExp >= 1 && rawExp <= 5 ? rawExp : 1.8;

  // Annual mean of the slope-aspect offset is baked in so biomes and glaciers see shaded/sunny
  // flanks (docs/plan/wind-aspect-climate-variability.md §3.4); monthly deviation is applied in cellClimateNormals.
  const slopeOffset = computeWorldTerrainAspect(worldContext, exponent).annualOffsetC;
  // Warm/cold ocean currents on Earth-region maps (docs/plan/ocean-current-temperature-correction.md §5.3).
  const currentOffset = computeOceanCurrentAnnualOffset(worldContext);

  for (let rowCellId = 0; rowCellId < gridCells.i.length; rowCellId += worldContext.grid.cellsX) {
    const [, y] = worldContext.grid.points[rowCellId];
    const rowLatitude = worldContext.mapCoordinates.latN! - (y / graphHeight) * worldContext.mapCoordinates.latT!;
    const tempSeaLevel = calculateSeaLevelTemp(rowLatitude);
    DEBUG.temperature && console.info(`${rn(rowLatitude)}° sea temperature: ${rn(tempSeaLevel)}°C`);

    for (let cellId = rowCellId; cellId < rowCellId + worldContext.grid.cellsX; cellId++) {
      const tempAltitudeDrop = getAltitudeTemperatureDrop(gridCells.h[cellId]);
      const currentC = currentOffset ? currentOffset[cellId] : 0;
      gridCells.temp[cellId] = minmax(tempSeaLevel - tempAltitudeDrop + slopeOffset[cellId] + currentC, -128, 127);
    }
  }

  function calculateSeaLevelTemp(latitude: number) {
    const isTropical = latitude <= 16 && latitude >= -20;
    if (isTropical) return temperatureEquator - Math.abs(latitude) * tropicalGradient;

    return latitude > 0
      ? tempNorthTropic - (latitude - tropics[0]) * northernGradient
      : tempSouthTropic + (latitude - tropics[1]) * southernGradient;
  }

  function getAltitudeTemperatureDrop(h: number) {
    if (h < 20) return 0;
    const height = (h - 18) ** exponent;
    return rn((height / 1000) * 6.5);
  }

  TIME && console.timeEnd("calculateTemperatures");
}

// ─── Precipitation model ──────────────────────────────────────────────────────

export function generatePrecipitation() {
  TIME && console.time("generatePrecipitation");
  viewContext.prec.selectAll("*").remove();
  const { cells: gridCells, cellsX, cellsY } = worldContext.grid;
  const { points: pointsOpt } = useOptionsState.getState();
  const cellsNumberModifier = ((pointsOpt === 4 ? 10000 : pointsOpt * 2500) / 10000) ** 0.25;
  const model = generateAnnualPrecipitation({
    cellsX,
    cellsY,
    elevations: gridCells.h,
    temperatures: gridCells.temp,
    latN: worldContext.mapCoordinates.latN ?? 0,
    latS: worldContext.mapCoordinates.latS ?? 0,
    latT: worldContext.mapCoordinates.latT ?? 0,
    winds: options.winds,
    resolutionModifier: cellsNumberModifier,
    precipitationPercent: useOptionsState.getState().prec,
    randomInteger: rand
  });
  gridCells.prec = model.precipitation;
  gridCells.precHalf = model.precipitationHalf;
  drawPrecipitationWindDirections(worldContext, viewContext, model.windDirections);

  TIME && console.timeEnd("generatePrecipitation");
}

// ─── Graph operations ─────────────────────────────────────────────────────────

export function reGraph() {
  TIME && console.time("reGraph");
  const { cells: gridCells, points, features } = worldContext.grid;
  const newCells: { p: [number, number][]; g: number[]; h: number[] } = { p: [], g: [], h: [] };
  const spacing2 = worldContext.grid.spacing ** 2;

  for (const i of gridCells.i) {
    const height = gridCells.h[i];
    const type = gridCells.t[i];

    if (height < 20 && type !== -1 && type !== -2) continue;
    if (type === -2 && (i % 4 === 0 || features[gridCells.f[i]].type === "lake")) continue;

    const [x, y] = points[i];
    addNewPoint(i, x, y, height);

    if (type === 1 || type === -1) {
      if (gridCells.b[i]) continue;
      gridCells.c[i].forEach((e: number) => {
        if (i > e) return;
        if (gridCells.t[e] === type) {
          const dist2 = (y - points[e][1]) ** 2 + (x - points[e][0]) ** 2;
          if (dist2 < spacing2) return;
          const x1 = rn((x + points[e][0]) / 2, 1);
          const y1 = rn((y + points[e][1]) / 2, 1);
          addNewPoint(i, x1, y1, height);
        }
      });
    }
  }

  function addNewPoint(i: number, x: number, y: number, height: number) {
    newCells.p.push([x, y]);
    newCells.g.push(i);
    newCells.h.push(height);
  }

  const { cells: packCells, vertices } = calculateVoronoi(newCells.p, worldContext.grid.boundary);
  worldContext.pack.vertices = vertices as typeof worldContext.pack.vertices;
  worldContext.pack.cells = packCells as typeof worldContext.pack.cells;
  // `pack.cells` is replaced by the legacy graph builder. Reattach the
  // compatibility adapter so dynamic columns remain simulation-owned.
  bindSimulationCellColumns(worldContext, simulationContext);
  bindExtensionStateSlices(worldContext, simulationContext);
  worldContext.pack.cells.p = newCells.p;
  worldContext.pack.cells.g = createTypedArray({
    maxValue: worldContext.grid.points.length,
    from: newCells.g
  }) as typeof worldContext.pack.cells.g;
  worldContext.pack.cells.h = createTypedArray({
    maxValue: 100,
    from: newCells.h
  }) as typeof worldContext.pack.cells.h;
  worldContext.pack.cells.area = createTypedArray({ maxValue: UINT16_MAX, length: packCells.i.length }).map(
    (_: unknown, cellId: number) => {
      const area = Math.abs(d3.polygonArea(getPackPolygon(cellId, worldContext.pack)));
      return Math.min(area, UINT16_MAX);
    }
  );

  TIME && console.timeEnd("reGraph");
}

export function isWetLand(moisture: number, temperature: number, height: number) {
  if (moisture > 40 && temperature > -2 && height < 25) return true;
  if (moisture > 24 && temperature > -2 && height > 24 && height < 60) return true;
  return false;
}

/**
 * Scores every cell's suitability (`s`) and capacity. On map generation it also clears the rural population and its
 * cohorts, which the settlement pattern fills afterwards; `keepPopulation` leaves them as they are, for a Tools
 * regeneration of towns or their population on a populated map (docs/plan/economy/regeneration-balance.md §13).
 */
export function rankCells(options: { keepPopulation?: boolean } = {}) {
  TIME && console.time("rankCells");
  const { cells: packCells, features } = worldContext.pack;
  packCells.s = new Int16Array(packCells.i.length);
  packCells.capacity = new Float32Array(packCells.i.length);
  if (!options.keepPopulation) {
    packCells.pop = new Float32Array(packCells.i.length);
    packCells.children = new Float32Array(packCells.i.length);
    packCells.maleAdults = new Float32Array(packCells.i.length);
    packCells.femaleAdults = new Float32Array(packCells.i.length);
    packCells.elders = new Float32Array(packCells.i.length);
  }

  const meanFlux = d3.median(packCells.fl.filter((f: number) => f)) ?? 0;
  const maxFlux = (d3.max(packCells.fl) ?? 0) + (d3.max(packCells.conf) ?? 0);
  const meanArea = d3.mean(packCells.area) ?? 1;

  const scoreMap: Record<string, number> = {
    estuary: 15,
    ocean_coast: 5,
    save_harbor: 20,
    freshwater: 30,
    salt: 10,
    frozen: 1,
    dry: -5,
    sinkhole: -5,
    lava: -30
  };

  const fullBonusHabitability = useOptionsState.getState().siteBonusFullHabitability;
  const siteTerms: number[] = [];

  for (const i of packCells.i) {
    if (packCells.h[i] < 20) continue;
    const habitability = biomesData.habitability[packCells.biomeCode[i]];
    if (!habitability) continue;

    siteTerms.length = 0;
    // maxFlux === meanFlux (a one-cell islet) would normalize to 0/0 = NaN and zero the cell.
    if (meanFlux && maxFlux > meanFlux)
      siteTerms.push(normalize(packCells.fl[i] + packCells.conf[i], meanFlux, maxFlux) * 250);
    siteTerms.push(-(packCells.h[i] - 50) / 5);

    if (packCells.t[i] === 1) {
      if (packCells.r[i]) siteTerms.push(scoreMap.estuary);
      const feature = features[packCells.f[packCells.haven[i]]];
      if (feature.type === "lake") {
        siteTerms.push(scoreMap[feature.group] || 0);
      } else {
        siteTerms.push(scoreMap.ocean_coast);
        if (packCells.harbor[i] === 1) siteTerms.push(scoreMap.save_harbor);
      }
    }

    // Site terms are worth what the land around them can feed (docs/plan/low-habitability-site-bonus.md).
    packCells.s[i] = scoreCellSite(habitability, siteTerms, fullBonusHabitability) / 5;

    // Monster domains (danger ≥ SETTLEMENT_DANGER_ZERO / expand ban) zero capacity;
    // softer rings scale linearly. See dangerSuitabilityMultiplier.
    const danger = packCells.danger ? packCells.danger[i] : 0;
    if (danger > 0) {
      packCells.s[i] = Math.round(packCells.s[i] * dangerSuitabilityMultiplier(danger));
    }

    packCells.capacity[i] = packCells.s[i] > 0 ? (packCells.s[i] * packCells.area[i]) / meanArea : 0;
  }

  TIME && console.timeEnd("rankCells");
}

export function showStatistics() {
  const heightmap = useOptionsState.getState().template;
  const isTemplate = heightmap in heightmapTemplates;
  const heightmapType = isTemplate ? "template" : "precreated";
  const isRandomTemplate = isTemplate && !locked("template") ? "random " : "";

  const stats = `  Seed: ${worldContext.seed}
    Canvas size: ${worldContext.graphWidth}x${worldContext.graphHeight} px
    Heightmap: ${heightmap}
    Template: ${isRandomTemplate}${heightmapType}
    Points: ${worldContext.grid.points.length}
    Cells: ${worldContext.pack.cells.i.length}
    Map size: ${useOptionsState.getState().mapSize}%
    States: ${worldContext.pack.states.length - 1}
    Provinces: ${worldContext.pack.provinces.length - 1}
    Burgs: ${worldContext.pack.burgs.length - 1}
    Religions: ${worldContext.pack.religions.length - 1}
    Culture set: ${useOptionsState.getState().culturesSet}
    Cultures: ${worldContext.pack.cultures.length - 1}`;

  worldContext.mapId = Date.now();
  mapHistory.push({
    seed: worldContext.seed,
    width: worldContext.graphWidth,
    height: worldContext.graphHeight,
    template: heightmap,
    created: worldContext.mapId
  });
  INFO && console.info(stats);

  window.dispatchEvent(
    new CustomEvent("map:generated", { detail: { seed: worldContext.seed, mapId: worldContext.mapId } })
  );
}

export const regenerateMap = debounce(async (opts?: { seed?: string } | string) => {
  WARN && console.warn("Generate new random map");

  const { points: pointsForLoading } = useOptionsState.getState();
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
  // SVG canvas-backed layers live inside foreignObject.fmc and are not covered
  // by the historical shape-only selector below. Clear deck.gl as well so the
  // old Economy Goods polygons cannot survive while a new map is being staged.
  DeckGlRenderer.clear(viewContext);
  viewContext.viewbox
    .selectAll(
      "path, circle, polygon, line, text, use, foreignObject.fmc, #texture > image, #zones > g, #armies > g, #ruler > g"
    )
    .remove();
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
