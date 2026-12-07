import { getWorldState, resetZoom, setRenderMode, zoomTo } from "./actions";
import { appServices } from "./context/appServices";
import { simulationContext } from "./context/simulationContext";
import type { SvgGroup } from "./context/viewContext";
import { viewContext } from "./context/viewContext";
import { worldContext } from "./context/worldContext";
import { editBurg } from "./controllers/burg-editor";
import { moveCircle, restoreDefaultEvents, unselect } from "./controllers/editors";
import { initControllers } from "./controllers/index";
import {
  handleLayersPresetChange,
  registerDrawLayerHook,
  registerLayerElement,
  registerLayerToggle,
  registerPreset,
  registerToolAction,
  removePreset,
  savePreset,
  scheduleWebglUpdate,
  toggleBurgIcons,
  toggleLabels,
  toggleLayerById,
  turnButtonOff,
  turnButtonOn,
  unregisterPreset,
  unregisterToolAction
} from "./controllers/layers";
import { installBrowserMasterReference } from "./simulation/adapters/masterReferenceBrowser";
import "./controllers/seaCurrentsAnimation";
import { changeViewMode } from "./controllers/viewMode";
import { generateLabMap, type LabGenerateRequest } from "./debug/riverPortLab/labGenerate";
import { getLabOptions, setLabOptions } from "./debug/riverPortLab/labOptions";
import { extractLabSample } from "./debug/riverPortLab/labSample";
import { injectInfrastructure, injectVisibleUI } from "./dom/initDOM";
import { initExtensions } from "./extensions/index";
import { getGenerationProfile } from "./generators/generationProfiler";
import "./generators/index";
import { layerIsOn } from "@/store/layerUtils";
import { installDebugSnapshotCapture } from "@/ui/helpers/aiDebugExporter";
import { removeCircle } from "@/ui/helpers/domUtils";
import { installHeightmapImageReader } from "./generators/heightmap-generator";
import { getTickProfile, resetTickProfile } from "./generators/tickProfiler";
import { translateSimulationText } from "./i18n/simulationText";
import { buildGeoJsonZones, saveGeoJsonZones } from "./io/export";
import { prepareWorldArchive } from "./io/save";
import { generate, initMain, regenerateMap } from "./main";
import { COArenderer } from "./renderers/emblem-renderer";
import { initRenderers, removeBurgIcon, removeBurgLabel } from "./renderers/index";
import {
  registerExtensionWebglLayers,
  unregisterExtensionWebglLayers
} from "./renderers/webgl/extensionWebglLayerRegistry";
import { registerMapReadyTask, requestMapReadyTask } from "./runtime/mapReadyTaskCoordinator";
import { initRenderCoordinator } from "./runtime/renderCoordinator";
import { burgEconomyExtensions } from "./services/burgEconomyExtensions";
import { getBurgSiteDescriptor } from "./services/burgSiteDescriptor";
import {
  registerExtensionMapPickHandler,
  unregisterExtensionMapPickHandler
} from "./services/extensionMapPickHandlers";
import { initFonts } from "./services/fonts";
import { tip, tooltipExtensions } from "./services/tooltipService";
import { UITour } from "./services/ui-tour";
import { debugFind } from "./simulation/debug/debugFind";
import { debugRead } from "./simulation/debug/debugRead";
import type { DebugScenarioStep } from "./simulation/debug/debugScenario";
import { connectSimulationEventsToDocument } from "./simulation/events";
import type { SimulationExtensionEnablement } from "./simulation/extensionEnablement";
import { createSimulationHost, type SimulationHost, setSimulationHost } from "./simulation/host";
import { installSimulationViewPort } from "./simulation/viewPort";
import { useExtensionState } from "./store/extensionState";
import type { SvgLayerSpec } from "./store/layerState";
import { useLayerState } from "./store/layerState";
import type { ExtensionAPI } from "./types/extension-api";
import { closeDialog, isDialogOpen, openDialog, openRichDialog } from "./ui/dialogs/dialogService";
import { readHeightmapImageWithCanvas } from "./ui/helpers/heightmapImageReader";
import { initUtils } from "./utils/index";

export interface FMGInitOptions {
  container?: HTMLElement;
  drawMap?: boolean;
  drawUI?: boolean;
}

/** Browser enablement: the Extensions tab store (persisted per browser). */
const browserExtensionEnablement: SimulationExtensionEnablement = {
  isEnabled: id => useExtensionState.getState().enabledExtensions[id] ?? false,
  subscribe: listener =>
    useExtensionState.subscribe((state, prev) =>
      listener({ enabledExtensions: state.enabledExtensions }, { enabledExtensions: prev.enabledExtensions })
    )
};

function buildExtensionAPI(host: SimulationHost): ExtensionAPI {
  const extState = useExtensionState.getState;
  const layerState = useLayerState.getState;

  // Internal registry of extension-owned SVG layers.
  const _svgLayerMap = new Map<string, SvgGroup>();
  const _registeredSvgSpecs: SvgLayerSpec[] = [];
  const _mapReinitHooks: Array<() => void> = [];

  /** Select an existing SVG <g> or create one at the position described by spec. */
  function createOrAcquireSvgLayer(spec: SvgLayerSpec): SvgGroup {
    const existing = viewContext.viewbox.select<SVGGElement>(`#${spec.id}`);
    if (!existing.empty()) return existing;

    let group: SvgGroup;
    if (spec.insertBefore) {
      const anchor = document.getElementById(spec.insertBefore);
      group = anchor
        ? viewContext.viewbox.insert<SVGGElement>("g", () => anchor)
        : viewContext.viewbox.append<SVGGElement>("g");
    } else if (spec.insertAfter) {
      const anchor = document.getElementById(spec.insertAfter);
      group = anchor?.nextSibling
        ? viewContext.viewbox.insert<SVGGElement>("g", () => anchor.nextSibling as Element)
        : viewContext.viewbox.append<SVGGElement>("g");
    } else {
      group = viewContext.viewbox.append<SVGGElement>("g");
    }

    group.attr("id", spec.id);
    if (spec.display) group.style("display", spec.display);
    return group;
  }

  // After the host reinitialises SVG layer references (map load), re-acquire all
  // registered extension SVG layers and call extension reinit hooks.
  document.addEventListener("fmg:map-layers-reinitialized", () => {
    for (const spec of _registeredSvgSpecs) {
      _svgLayerMap.set(spec.id, createOrAcquireSvgLayer(spec));
    }
    for (const hook of _mapReinitHooks) {
      hook();
    }
  });

  // The simulation members come from the host, so the browser and a headless run share them (S5).
  // Spread copies the members; the host keeps using its own object for the simulation entries.
  const api: ExtensionAPI = {
    ...host.api,
    viewContext,
    registerSimulationExtension: extension => host.registerExtension(extension),

    registerExtension: (config, defaultEnabled) => extState().registerExtension(config, defaultEnabled),
    registerAction: action => extState().registerAction(action),
    registerDialog: dialog => extState().registerDialog(dialog),
    registerEditorTab: tab => extState().registerEditorTab(tab),
    registerStyleConfig: config => extState().registerStyleConfig(config),
    registerBurgOverviewColumn: column => extState().registerBurgOverviewColumn(column),
    unregisterBurgOverviewColumn: id => extState().unregisterBurgOverviewColumn(id),
    registerStateOverviewColumn: column => extState().registerStateOverviewColumn(column),
    unregisterStateOverviewColumn: id => extState().unregisterStateOverviewColumn(id),
    registerCellInfoRow: row => extState().registerCellInfoRow(row),
    unregisterCellInfoRow: id => extState().unregisterCellInfoRow(id),
    unregisterExtension: id => extState().unregisterExtension(id),
    toggleExtension: (id, forceState) => extState().toggleExtension(id, forceState),

    registerPreset,
    unregisterPreset,
    addLayers: layers => {
      layerState().addLayers(layers);
      // Create or re-acquire SVG <g> elements declared in each layer's svgLayers spec.
      for (const layer of layers) {
        for (const spec of layer.svgLayers ?? []) {
          if (!_registeredSvgSpecs.some(s => s.id === spec.id)) {
            _registeredSvgSpecs.push(spec);
          }
          _svgLayerMap.set(spec.id, createOrAcquireSvgLayer(spec));
        }
      }
    },
    removeLayers: ids => layerState().removeLayers(ids),
    toggleLayerById,
    layerIsOn,
    turnLayerOn: turnButtonOn,
    turnLayerOff: turnButtonOff,
    registerLayerToggle,
    registerLayerElement,
    registerDrawLayerHook,
    getSvgLayer: id => {
      // Prefer the currently bound viewbox so offscreen export rebinding (P2-13)
      // and map reinit both resolve extension layers without a stale cache hit.
      const fromViewbox = viewContext.viewbox?.select<SVGGElement>(`#${id}`);
      if (fromViewbox && !fromViewbox.empty()) return fromViewbox;
      return _svgLayerMap.get(id) ?? null;
    },
    registerMapReinitHook: fn => {
      _mapReinitHooks.push(fn);
    },
    registerWebglLayers: registerExtensionWebglLayers,
    unregisterWebglLayers: unregisterExtensionWebglLayers,
    requestWebglRender: scheduleWebglUpdate,
    registerMapPickHandler: registerExtensionMapPickHandler,
    unregisterMapPickHandler: unregisterExtensionMapPickHandler,

    openRichDialog,
    openDialog: (id, config) => openDialog(id, config),
    closeDialog,
    isDialogOpen,

    registerToolAction,
    unregisterToolAction,

    zoomTo,
    restoreDefaultEvents,
    moveCircle,
    removeCircle,

    tooltipExtensions,
    burgEconomyExtensions
  };
  return api;
}

/** Browser handlers for the view side effects the simulation core requests (S1). */
function installBrowserSimulationViewPort(): void {
  installBrowserMasterReference();
  installHeightmapImageReader(readHeightmapImageWithCanvas);
  installSimulationViewPort({
    tip: (message, main, type, time) => tip(translateSimulationText(message), main, type, time),
    burgAdded: (burgId, coa, x, y) => {
      COArenderer.add("burg", burgId, coa, x, y);
    },
    burgRemoved: burgId => {
      removeBurgIcon(worldContext, viewContext, appServices, burgId);
      removeBurgLabel(worldContext, viewContext, appServices, burgId);
    }
  });
}

export async function initApp(options: FMGInitOptions = {}): Promise<void> {
  console.log("initApp starting with options:", options);
  connectSimulationEventsToDocument();
  installBrowserSimulationViewPort();

  const drawMap = options.drawMap ?? true;
  const drawUI = options.drawUI ?? true;

  let container = options.container;
  if (!container) {
    container = document.createElement("div");
    container.id = "fmg-container";
    container.style.width = "100%";
    container.style.height = "100%";
    document.body.appendChild(container);
  }

  const mapSvg = document.getElementById("map");
  if (drawMap) {
    if (mapSvg && mapSvg.parentElement !== container) {
      container.appendChild(mapSvg);
    }
  } else {
    if (mapSvg) mapSvg.remove();
  }
  // Save options to skip or allow rendering logic
  viewContext.renderMap = drawMap;

  const defElementsSvg = document.getElementById("defElements");
  if (defElementsSvg && defElementsSvg.parentElement !== container) {
    container.appendChild(defElementsSvg);
  }

  injectInfrastructure(container);

  if (drawUI) {
    injectVisibleUI(container);
    console.log("Initializing React UI...");
    const { initReactUI } = await import("./ui/index");
    initReactUI(container);
    await new Promise(resolve => setTimeout(resolve, 0));
  } else {
    // If we don't draw UI, we must remove existing placeholders if they were in HTML
    document.getElementById("loading")?.remove();
  }

  console.log("Initializing utils...");
  initUtils();
  console.log("Initializing modules...");
  initFonts();
  if (drawMap) {
    console.log("Initializing renderers...");
    initRenderers();
  }
  console.log("Initializing controllers...");
  initControllers(worldContext, viewContext, appServices);
  console.log("Initializing main...");
  // We need to pass drawMap to main so it knows not to call drawLayers
  initMain(drawMap);
  // Renderer work observes WorldRuntime commits instead of being called from
  // simulation writers. It needs the view layers initialized by initMain().
  initRenderCoordinator();
  installDebugSnapshotCapture();

  // One SimulationHost drives time for the UI and for every extension's simulation entry (S5).
  const simulationHost = createSimulationHost({
    enablement: browserExtensionEnablement,
    mapReadyTasks: { register: registerMapReadyTask, request: requestMapReadyTask },
    onMapAnnotationsChanged: scheduleWebglUpdate
  });
  setSimulationHost(simulationHost);

  // Assemble the public API surface before loading extensions so that
  // dynamically loaded extension modules can call window.fmg.extensionAPI.
  window.fmg = Object.freeze({
    world: worldContext,
    view: viewContext,
    simulation: simulationContext,
    actions: Object.freeze({
      generate,
      regenerateMap,
      zoomTo,
      resetZoom,
      setRenderMode,
      toggleLayer: toggleLayerById,
      handleLayersPresetChange,
      savePreset,
      removePreset,
      changeViewMode,
      restoreDefaultEvents,
      unselect,
      getWorldState,
      UITour,
      layerIsOn,
      toggleLabels,
      toggleBurgIcons,
      saveGeoJsonZones,
      getGeoJsonZones: buildGeoJsonZones,
      editBurg,
      advanceTime: (deltaYears: number, deltaMonths = 0, deltaDays = 0) =>
        simulationHost.advance({ years: deltaYears, months: deltaMonths, days: deltaDays }),
      getBurgSiteDescriptor,
      getTickProfile,
      resetTickProfile,
      getGenerationProfile,
      prepareWorldArchive
    }),
    extensionAPI: buildExtensionAPI(simulationHost),
    debug: Object.freeze({
      run: (steps: readonly DebugScenarioStep[]) => simulationHost.runDebugScenario(steps),
      read: debugRead,
      find: debugFind
    }),
    lab: Object.freeze({
      getOptions: getLabOptions,
      setOptions: setLabOptions,
      generate: (request: LabGenerateRequest) => generateLabMap(request, regenerateMap),
      extract: extractLabSample
    })
  });

  console.log("Initializing extensions...");
  await initExtensions();

  console.log("initApp completed!");
}
