import * as d3 from "d3";
import { mean, pointer } from "d3";
import { getWorldState, resetZoom } from "@/actions";
import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import { rankCells } from "@/generators/cellRanking";
import { addLakesInDeepDepressions, DEPRESSION_LAKES_OFF_LIMIT, openNearSeaLakes } from "@/generators/depressionLakes";
import { reGraph } from "@/generators/pack-generator";
import { generatePrecipitation } from "@/generators/precipitation-generator";
import { calculateTemperatures } from "@/generators/temperature-generator";
import i18n from "@/i18n";
import { getFileName } from "@/io/fileTransfer";
import { undraw } from "@/main";
import { FeaturesRenderer, redrawPrecipitationWindDirections, removeBurgCOA } from "@/renderers";
import { OceanLayers } from "@/renderers/ocean-layers";
import { ThreeDRenderer } from "@/renderers/three-d-renderer";
import {
  applyHeightmapEditSession,
  beginHeightmapEditSession,
  discardHeightmapEditSession,
  getHeightmapEditingHeights,
  replaceHeightmapEditingHeights
} from "@/runtime/heightmapEditSession";
import {
  finalizeHeightmap as finalizeHeightmapCommand,
  registerHeightmapFinalizeHandler
} from "@/runtime/worldRuntime";
import { GenerationPipeline } from "@/services/generationPipeline";
import { SettlementGeometrySession } from "@/services/settlementGeometrySession";
import { clearMainTip, showMainTip, tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { findCell } from "@/services/worldCellLookup";
import { mapSetting } from "@/simulation/mapOptions";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { modules } from "@/store/editorState";
import { heightmapEditModeStore, imageConverterCloseStore } from "@/store/heightmapDialogState";
import { setHeightmapEditorState, useHeightmapEditorState } from "@/store/heightmapEditorState";
import { useLayerState } from "@/store/layerState";
import { layerIsOn } from "@/store/layerUtils";
import type { Burg, Culture, Province, Zone } from "@/types/models";
import { closeDialogs, isDialogOpen, openDialog } from "@/ui/dialogs/dialogService";
import { showGenerationReports } from "@/ui/helpers/generationReports";
import { findGridCell, getGridPolygon, rn, unique } from "@/utils";
import { getColorScheme } from "@/utils/colorUtils";
import { INFO, TIME } from "@/utils/debug";
import { EditorBus } from "@/utils/editorBus";
import { getElementById } from "@/utils/nodeUtils";
import { HeightmapEditorHistoryClass as HeightmapEditorHistory } from "./HeightmapEditorHistory";
import {
  disruptAllHeights,
  rescale,
  rescaleWithCondition,
  setupBrushes,
  smoothAllHeights,
  startFromScratch,
  toggleBrushMode
} from "./heightmapBrushes";
import {
  applyConversion,
  assignHeight,
  autoAssign,
  cancelConversion,
  restoreImageConverterState,
  selectColor,
  setColorsNumber,
  setOverlayOpacity,
  openImageConverter as startImageConverter,
  uploadImage
} from "./heightmapImage";
import { changeTemplate, downloadTemplate, executeTemplate, uploadTemplate } from "./heightmapTemplate";
import { interactionManager } from "./interactionManager";
import { getCurrentPreset, toggleLayerById, turnButtonOff, turnButtonOn } from "./layers";
import { changeViewMode, enterStandardView } from "./viewMode";

// ─── Module-level state ───────────────────────────────────────────────────────

let editHeightmapLayers: string[] = [];
let heightmapHistory: InstanceType<typeof HeightmapEditorHistory> | undefined;
let exitButtonAnimationShown = false;

export const HeightmapEditorActions = {
  toggleBrushMode: (_mode: string) => {},
  undoHistory: () => {},
  redoHistory: () => {},
  rescale: (_v: number) => {},
  rescaleWithCondition: () => {},
  smoothAllHeights: () => {},
  disruptAllHeights: () => {},
  startFromScratch: () => {},
  executeTemplate: () => {},
  downloadTemplate: () => {},
  uploadTemplate: (_input: HTMLInputElement) => {},
  changeTemplate: (_template: string) => {},
  imageConverterAutoAssign: (_type: string) => {},
  imageConverterSetColorsNumber: () => {},
  imageConverterCancel: () => {},
  imageConverterApply: () => {},
  imageConverterSelectColor: (_color: string) => {},
  imageConverterAssignHeight: (_height: number) => {},
  imageConverterSetOverlayOpacity: (_val: number) => {},
  imageConverterUploadImage: (_input: HTMLInputElement) => {},
  openBrushesPanel: () => {},
  openTemplateEditor: () => {},
  openImageConverter: () => {},
  toggleHeightmapPreview: () => {},
  changeViewMode: (_e?: unknown) => {},
  finalizeHeightmap: () => {},
  mockHeightmap: () => {}
};

// ─── Main entry point ─────────────────────────────────────────────────────────

export function editHeightmap(options?: { mode?: string; tool?: string }): void {
  if (modules.editHeightmap) return;

  const { mode, tool } = options || {};
  beginHeightmapEditSession(worldContext.grid);
  restartHistory();
  view.viewbox.selectAll("#heights").remove();
  view.viewbox.insert("g", "#terrs").attr("id", "heights");

  if (!mode) showModeDialog();
  else enterHeightmapEditMode(mode);

  modules.editHeightmap = true;

  HeightmapEditorActions.openBrushesPanel = openBrushesPanel;
  HeightmapEditorActions.openTemplateEditor = openTemplateEditor;
  HeightmapEditorActions.openImageConverter = openImageConverter;
  HeightmapEditorActions.toggleHeightmapPreview = toggleHeightmapPreview;
  HeightmapEditorActions.changeViewMode = changeViewMode as unknown as (_e?: unknown) => void;
  HeightmapEditorActions.finalizeHeightmap = finalizeHeightmap;
  HeightmapEditorActions.mockHeightmap = mockHeightmap;
  HeightmapEditorActions.undoHistory = undoHistory;
  HeightmapEditorActions.redoHistory = redoHistory;

  HeightmapEditorActions.executeTemplate = () =>
    executeTemplate({
      restartHistory,
      updateHistory,
      updateStatistics,
      mockHeightmap,
      drawHeightmapPreview: () => {
        if (getElementById("preview")) drawHeightmapPreview();
      },
      redraw3d: () => {
        if (getElementById("canvas3d")) ThreeDRenderer.redraw();
      }
    });
  HeightmapEditorActions.downloadTemplate = downloadTemplate;
  HeightmapEditorActions.uploadTemplate = uploadTemplate;
  HeightmapEditorActions.changeTemplate = changeTemplate;

  HeightmapEditorActions.imageConverterAutoAssign = autoAssign;
  HeightmapEditorActions.imageConverterSetColorsNumber = setColorsNumber;
  HeightmapEditorActions.imageConverterCancel = cancelConversion;
  HeightmapEditorActions.imageConverterApply = applyConversion;
  HeightmapEditorActions.imageConverterSelectColor = selectColor;
  HeightmapEditorActions.imageConverterAssignHeight = assignHeight;
  HeightmapEditorActions.imageConverterSetOverlayOpacity = setOverlayOpacity;
  HeightmapEditorActions.imageConverterUploadImage = uploadImage;

  HeightmapEditorActions.toggleBrushMode = toggleBrushMode;
  HeightmapEditorActions.rescale = rescale;
  HeightmapEditorActions.rescaleWithCondition = rescaleWithCondition;
  HeightmapEditorActions.smoothAllHeights = smoothAllHeights;
  HeightmapEditorActions.disruptAllHeights = disruptAllHeights;
  HeightmapEditorActions.startFromScratch = startFromScratch;

  setupBrushes({
    updateHeightmap,
    mockHeightmapSelection
  });

  const unregisterHeightmapFinalizeHandler = registerHeightmapFinalizeHandler(({ mode }) => {
    applyHeightmapEditSession(worldContext.grid);
    if (mode === "keep") {
      restoreKeptData();
      return { result: [], topics: ["map.physical"] };
    }

    if (mode === "erase") {
      regenerateErasedData();
      return {
        result: [],
        topics: [
          "map.topology",
          "map.physical",
          "map.politics",
          "map.settlements",
          "map.networks",
          "map.annotations",
          "simulation.cells",
          "simulation.states",
          "simulation.burgs",
          "simulation.military"
        ]
      };
    }

    const result = restoreRiskedData();
    return {
      result,
      topics: [
        "map.topology",
        "map.physical",
        "map.politics",
        "map.settlements",
        "map.networks",
        "map.annotations",
        "simulation.cells",
        "simulation.states",
        "simulation.burgs",
        "simulation.military"
      ]
    };
  });

  function showModeDialog() {
    heightmapEditModeStore.getState().open({
      onErase: () => enterHeightmapEditMode("erase"),
      onKeep: () => enterHeightmapEditMode("keep"),
      onRisk: () => enterHeightmapEditMode("risk"),
      onCancel: () => {
        modules.editHeightmap = false;
        discardHeightmapEditSession();
        unregisterHeightmapFinalizeHandler();
      }
    });
  }

  async function enterHeightmapEditMode(mode: string) {
    const mapLayers = getElementById("mapLayers");
    if (!mapLayers) return;
    editHeightmapLayers = Array.from(mapLayers.querySelectorAll("button:not(.buttonoff)")).map(
      node => (node as HTMLElement).id
    );
    editHeightmapLayers.forEach(l => {
      getElementById(l)!.click();
    });

    view.setCustomization(1);
    closeDialogs();
    tip(i18n.t("messages.heightmapEditor.heightmapEditModeActive"), true);

    // Tell React to switch to customization mode (shows CustomizationMenu, sets toolsTab active)
    document.dispatchEvent(new CustomEvent("react-enter-heightmap-edit"));

    // Set the edit mode label after React has rendered the element
    requestAnimationFrame(() => {
      const editModeEl = getElementById("heightmapEditMode");
      if (editModeEl) editModeEl.textContent = mode;
    });

    if (mode === "erase") {
      undraw();
      setHeightmapEditorState({ cellTypeFilter: "all" });
    } else if (mode === "keep") {
      view.viewbox.selectAll("#landmass, #lakes").style("display", "none");
      setHeightmapEditorState({ cellTypeFilter: "land" });
    } else if (mode === "risk") {
      view.defs.selectAll("#land, #water").selectAll("path").remove();
      view.defs.select("#featurePaths").selectAll("path").remove();
      view.viewbox.selectAll("#coastline use, #lakes path, #oceanLayers path").remove();
      setHeightmapEditorState({ cellTypeFilter: "all" });
    }

    // These elements live inside CustomizationMenu; set their styles after React renders
    requestAnimationFrame(() => {
      const applyTemplateEl = getElementById("applyTemplate");
      const convertImageEl = getElementById("convertImage");
      const allowErosionBoxEl = getElementById("allowErosionBox");
      if (applyTemplateEl) applyTemplateEl.style.display = mode === "erase" ? "inline-block" : "none";
      if (convertImageEl) convertImageEl.style.display = mode === "erase" ? "inline-block" : "none";
      if (allowErosionBoxEl) allowErosionBoxEl.style.display = mode === "keep" ? "none" : "inline-block";
    });

    if (!exitButtonAnimationShown) {
      exitButtonAnimationShown = true;
      const width = 12 * appPreferencesStore.getState().uiSize * 11;
      document.dispatchEvent(
        new CustomEvent("react-show-exit-customization", {
          detail: {
            opacity: "0",
            right: `${(view.svgWidth - width) / 2}px`,
            bottom: `${view.svgHeight / 2}px`,
            transform: "scale(2)"
          }
        })
      );
      d3.select("#exitCustomization")
        .transition()
        .duration(1000)
        .style("opacity", 1)
        .transition()
        .duration(2000)
        .ease(d3.easeSinInOut)
        .style("right", "10px")
        .style("bottom", "10px")
        .style("transform", "scale(1)");
    } else {
      document.dispatchEvent(new CustomEvent("react-show-exit-customization", {}));
    }

    turnButtonOn("toggleHeight");
    useLayerState.getState().setActivePreset("heightmap");
    useLayerState.getState().setPresetDisabled(true);
    mockHeightmap();

    interactionManager.setMouseMoveHandler(moveCursor);
    view.svg.on("dblclick.zoom", null);

    if (tool === "templateEditor") openTemplateEditor();
    else if (tool === "imageConverter") openImageConverter();
    else openBrushesPanel();
  }

  function moveCursor(this: SVGElement, event: MouseEvent): void {
    const [x, y] = pointer(event, this);
    const cell = findGridCell(x, y, worldContext.grid);
    const heightmapInfoX = getElementById("heightmapInfoX");
    if (heightmapInfoX) heightmapInfoX.textContent = String(rn(x));
    const heightmapInfoY = getElementById("heightmapInfoY");
    if (heightmapInfoY) heightmapInfoY.textContent = String(rn(y));
    const heightmapInfoCell = getElementById("heightmapInfoCell");
    if (heightmapInfoCell) heightmapInfoCell.textContent = String(cell);
    const heightmapInfoHeight = getElementById("heightmapInfoHeight");
    if (heightmapInfoHeight) {
      const heights = getHeightmapEditingHeights(worldContext.grid);
      heightmapInfoHeight.textContent = `${heights[cell]} (${getHeight(heights[cell])})`;
    }
    const tooltip = getElementById("tooltip");
    if (tooltip?.dataset.main) showMainTip();

    const brushMode = useHeightmapEditorState.getState().brushMode;
    if (!brushMode) return;

    if (brushMode === "brushLine") {
      view.debug.select("line").attr("x2", x).attr("y2", y);
      return;
    }
    if (brushMode === "brushFill") {
      EditorBus.removeCircle();
      return;
    }
    EditorBus.moveCircle(x, y, useHeightmapEditorState.getState().brushRadius);
  }

  function getHeight(h: number): string {
    const unit = mapSetting("heightUnit");
    let unitRatio = 3.281;
    if (unit === "m") unitRatio = 1;
    else if (unit === "f") unitRatio = 0.5468;

    let height = -990;
    if (h >= 20) height = (h - 18) ** mapSetting("heightExponent");
    else if (h < 20 && h > 0) height = ((h - 20) / h) * 50;

    return `${rn(height * unitRatio)} ${unit}`;
  }

  function finalizeHeightmap(): void {
    if (view.viewbox.select("#heights").selectAll("*").size() < 200) {
      tip(i18n.t("messages.heightmapEditor.insufficientLandAreaThere"), false, "error");
      return;
    }
    if (isDialogOpen("imageConverter")) {
      tip(i18n.t("messages.heightmapEditor.exitImageConversionMode"), false, "error");
      return;
    }

    heightmapHistory = undefined;
    setHeightmapEditorState({ canUndo: false, canRedo: false });

    view.setCustomization(0);
    modules.editHeightmap = false;
    useLayerState.getState().setPresetDisabled(false);
    // Tell React to exit customization mode (restores normal tabs and hides CustomizationMenu)
    document.dispatchEvent(new CustomEvent("react-exit-heightmap-edit"));
    document.dispatchEvent(new CustomEvent("react-hide-exit-customization"));

    EditorBus.restoreDefaultEvents();
    clearMainTip();
    closeDialogs();
    resetZoom();

    if (getElementById("preview")) getElementById("preview")!.remove();
    if (getElementById("canvas3d")) enterStandardView();

    const heightmapEditMode = getElementById("heightmapEditMode");
    const mode = heightmapEditMode?.textContent;
    if (mode !== "erase" && mode !== "keep" && mode !== "risk") {
      unregisterHeightmapFinalizeHandler();
      discardHeightmapEditSession();
      throw new Error("Heightmap finalize requires a valid edit mode");
    }
    const commit = finalizeHeightmapCommand({ mode });
    unregisterHeightmapFinalizeHandler();
    const removedBurgCoaIds = commit?.result ?? [];

    if (mode === "keep") view.viewbox.selectAll("#landmass, #lakes").style("display", null);
    if (mode === "erase" || mode === "risk") {
      OceanLayers();
      redrawPrecipitationWindDirections(worldContext, viewContext);
    }
    if (mode === "risk") view.ice.selectAll("*").remove();
    removedBurgCoaIds.forEach(burgId => {
      removeBurgCOA(viewContext, burgId);
    });
    FeaturesRenderer.render(worldContext, viewContext, appServices);
    view.viewbox.selectAll("#heights").remove();

    turnButtonOff("toggleHeight");
    useLayerState.getState().layers.forEach(layer => {
      const wasOn = editHeightmapLayers.includes(layer.id);
      if ((wasOn && !layerIsOn(layer.id)) || (!wasOn && layerIsOn(layer.id))) {
        toggleLayerById(layer.id);
      }
    });
    if (!layerIsOn("toggleBorders")) view.borders.selectAll("path").remove();
    if (!layerIsOn("toggleStates")) view.regions.selectAll("path").remove();
    if (!layerIsOn("toggleRivers")) view.rivers.selectAll("*").remove();

    getCurrentPreset();
    if (mode === "erase") showGenerationReports();
  }

  function regenerateErasedData(): void {
    INFO && console.group("Edit Heightmap");
    TIME && console.time("regenerateErasedData");
    worldContext.pack.cultures = [];
    worldContext.pack.burgs = [];
    worldContext.pack.states = [];
    worldContext.pack.provinces = [];
    worldContext.pack.religions = [];

    const erosionAllowed = useHeightmapEditorState.getState().allowErosion;
    GenerationPipeline.Features.markupGrid();
    if (erosionAllowed) {
      addLakesInDeepDepressions(DEPRESSION_LAKES_OFF_LIMIT);
      openNearSeaLakes();
    }
    // Ocean currents read no temperature; solving them first lets calculateTemperatures() use
    // them (docs/plan/ocean-current-gyre-climate.md §5.1). Live tier: see ITERATIONS_LIVE_RECOMPUTE.
    GenerationPipeline.OceanCurrents.solveFlow(worldContext, viewContext, appServices, getWorldState(), "live");
    calculateTemperatures();
    generatePrecipitation();
    reGraph();
    GenerationPipeline.Features.markupPack();

    const state = getWorldState();
    GenerationPipeline.OceanCurrents.advectWaterTemp(worldContext, state);
    GenerationPipeline.Features.applyOceanCurrentEnclosure();
    GenerationPipeline.Rivers.generate(worldContext, viewContext, appServices, state, erosionAllowed);

    if (!erosionAllowed) {
      for (const i of worldContext.pack.cells.i) {
        const g = worldContext.pack.cells.g[i];
        if (
          worldContext.pack.cells.h[i] !== worldContext.grid.cells.h[g] &&
          worldContext.pack.cells.h[i] >= 20 === worldContext.grid.cells.h[g] >= 20
        )
          worldContext.pack.cells.h[i] = worldContext.grid.cells.h[g];
      }
    }

    GenerationPipeline.Biomes.define(state);
    GenerationPipeline.Features.defineGroups();
    rankCells();
    GenerationPipeline.Cultures.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Cultures.expand(state);
    const geometrySession = new SettlementGeometrySession();
    GenerationPipeline.Burgs.generate(worldContext, viewContext, appServices, state, { geometrySession });
    GenerationPipeline.States.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Burgs.shift({ connectStateLandmasses: true, geometrySession });
    GenerationPipeline.Routes.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Religions.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Burgs.specify(worldContext, viewContext, appServices, state);
    GenerationPipeline.States.collectStatistics(state);
    GenerationPipeline.States.defineStateForms(state);
    GenerationPipeline.Provinces.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Provinces.getPoles(state);
    GenerationPipeline.Rivers.specify(worldContext, viewContext, appServices, state);
    GenerationPipeline.Lakes.defineNames(state);
    GenerationPipeline.Ice.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Military.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.FrontierForts.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Markers.generate(worldContext, viewContext, appServices, state);
    GenerationPipeline.Zones.generate(worldContext, viewContext, appServices, state);

    TIME && console.timeEnd("regenerateErasedData");
    INFO && console.groupEnd();
  }

  function restoreKeptData(): void {
    for (const i of worldContext.pack.cells.i) {
      worldContext.pack.cells.h[i] = worldContext.grid.cells.h[worldContext.pack.cells.g[i]];
    }
  }

  function restoreRiskedData(): number[] {
    INFO && console.group("Edit Heightmap");
    TIME && console.time("restoreRiskedData");
    const erosionAllowed = useHeightmapEditorState.getState().allowErosion;
    const removedBurgCoaIds: number[] = [];

    const l = worldContext.grid.cells.i.length;
    const biome = new Uint8Array(l);
    const pop = new Uint16Array(l);
    const routesMap: Record<number, Record<number, number>> = {};
    const s = new Uint16Array(l);
    const burg = new Uint16Array(l);
    const stateArr = new Uint16Array(l);
    const province = new Uint16Array(l);
    const culture = new Uint16Array(l);
    const religion = new Uint16Array(l);
    const fl = new Uint16Array(l);
    const r = new Uint16Array(l);
    const conf = new Uint8Array(l);

    for (const i of worldContext.pack.cells.i) {
      const g = worldContext.pack.cells.g[i];
      biome[g] = worldContext.pack.cells.biomeCode[i];
      culture[g] = worldContext.pack.cells.culture[i];
      pop[g] = worldContext.pack.cells.pop[i];
      routesMap[g] = worldContext.pack.cells.routes[i];
      s[g] = worldContext.pack.cells.s[i];
      stateArr[g] = worldContext.pack.cells.state[i];
      province[g] = worldContext.pack.cells.province[i];
      burg[g] = worldContext.pack.cells.burg[i];
      religion[g] = worldContext.pack.cells.religion[i];
      if (!erosionAllowed) {
        fl[g] = worldContext.pack.cells.fl[i];
        r[g] = worldContext.pack.cells.r[i];
        conf[g] = worldContext.pack.cells.conf[i];
      }
    }

    for (const i of worldContext.grid.cells.i) {
      if (!burg[i]) continue;
      if (worldContext.grid.cells.h[i] < 20) worldContext.grid.cells.h[i] = 20;
    }

    for (const c of worldContext.pack.cultures as (Culture & { x?: number; y?: number })[]) {
      if (!c.i || c.removed) continue;
      const p = worldContext.pack.cells.p[c.center!] as [number, number];
      c.x = p[0];
      c.y = p[1];
    }

    const zoneGridCellsMap = new Map<number, number[]>();
    for (const zone of worldContext.pack.zones as Zone[]) {
      if (!zone.cells?.length) continue;
      const zoneGridCells = zone.cells.map(i => worldContext.pack.cells.g[i]);
      zoneGridCellsMap.set(zone.i, unique(zoneGridCells));
    }

    GenerationPipeline.Features.markupGrid();
    if (erosionAllowed) addLakesInDeepDepressions(DEPRESSION_LAKES_OFF_LIMIT);
    // Ocean currents read no temperature; solving them first lets calculateTemperatures() use
    // them (docs/plan/ocean-current-gyre-climate.md §5.1). Live tier: see ITERATIONS_LIVE_RECOMPUTE.
    GenerationPipeline.OceanCurrents.solveFlow(worldContext, viewContext, appServices, getWorldState(), "live");
    calculateTemperatures();
    generatePrecipitation();
    reGraph();
    GenerationPipeline.Features.markupPack();
    GenerationPipeline.OceanCurrents.advectWaterTemp(worldContext, getWorldState());
    GenerationPipeline.Features.applyOceanCurrentEnclosure();

    if (erosionAllowed) {
      const worldState = getWorldState();
      GenerationPipeline.Rivers.generate(worldContext, viewContext, appServices, worldState, true);
      GenerationPipeline.Features.defineGroups();
    }

    const n = worldContext.pack.cells.i.length;
    worldContext.pack.cells.pop = new Float32Array(n);
    worldContext.pack.cells.routes = {};
    worldContext.pack.cells.s = new Uint16Array(n);
    worldContext.pack.cells.burg = new Uint16Array(n);
    worldContext.pack.cells.state = new Uint16Array(n);
    worldContext.pack.cells.province = new Uint16Array(n);
    worldContext.pack.cells.culture = new Uint16Array(n);
    worldContext.pack.cells.religion = new Uint16Array(n);
    worldContext.pack.cells.biomeCode = new Uint8Array(n);
    worldContext.pack.cells.coastalHabitat = new Uint8Array(n);
    worldContext.pack.cells.nearshoreHabitat = new Uint8Array(n);

    if (!erosionAllowed) {
      worldContext.pack.cells.r = new Uint16Array(n);
      worldContext.pack.cells.conf = new Uint8Array(n);
      worldContext.pack.cells.fl = new Uint16Array(n);
    }

    for (const i of worldContext.pack.cells.i) {
      const g = worldContext.pack.cells.g[i];
      const isLand = worldContext.pack.cells.h[i] >= 20;

      if (!erosionAllowed) {
        worldContext.pack.cells.r[i] = r[g];
        worldContext.pack.cells.conf[i] = conf[g];
        worldContext.pack.cells.fl[i] = fl[g];
      }

      worldContext.pack.cells.biomeCode[i] =
        isLand && biome[g]
          ? biome[g]
          : GenerationPipeline.Biomes.getId(
              worldContext.grid.cells.prec[g],
              worldContext.grid.cells.temp[g],
              worldContext.pack.cells.h[i],
              Boolean(worldContext.pack.cells.r[i])
            );

      if (!isLand) continue;
      worldContext.pack.cells.culture[i] = culture[g];
      worldContext.pack.cells.pop[i] = pop[g];
      worldContext.pack.cells.routes[i] = routesMap[g];
      worldContext.pack.cells.s[i] = s[g];
      worldContext.pack.cells.state[i] = stateArr[g];
      worldContext.pack.cells.province[i] = province[g];
      worldContext.pack.cells.religion[i] = religion[g];
    }

    const findBurgCell = (x: number, y: number): number => {
      const i = findCell(x, y);
      if (worldContext.pack.cells.h[i] >= 20) return i;
      const dist = worldContext.pack.cells.c[i].map((c: number) =>
        worldContext.pack.cells.h[c] < 20
          ? Infinity
          : (worldContext.pack.cells.p[c][0] - x) ** 2 + (worldContext.pack.cells.p[c][1] - y) ** 2
      );
      return worldContext.pack.cells.c[i][d3.leastIndex(dist) ?? 0];
    };

    for (const b of worldContext.pack.burgs as Burg[]) {
      if (!b.i || b.removed) continue;
      b.cell = findBurgCell(b.x!, b.y!);
      b.feature = worldContext.pack.cells.f[b.cell];
      worldContext.pack.cells.burg[b.cell] = b.i!;
      if (!b.capital && worldContext.pack.cells.h[b.cell] < 20) {
        const hasCOA = !!b.coa;
        GenerationPipeline.Burgs.remove(b.i);
        if (hasCOA) removedBurgCoaIds.push(b.i!);
      }
      if (b.capital) worldContext.pack.states[b.state!].center = b.cell;
    }

    for (const p of worldContext.pack.provinces as Province[]) {
      if (!p.i || p.removed) continue;
      const provCells = Array.from(worldContext.pack.cells.i).filter(i => worldContext.pack.cells.province[i] === p.i);
      if (!provCells.length) {
        const st = p.state;
        const stateProvs = worldContext.pack.states[st].provinces as number[];
        if (stateProvs.includes(p.i)) stateProvs.splice(stateProvs.indexOf(p.i), 1);
        p.removed = true;
        continue;
      }
      if (p.burg && !worldContext.pack.burgs[p.burg].removed) p.center = worldContext.pack.burgs[p.burg].cell;
      else {
        p.center = provCells[0];
        p.burg = worldContext.pack.cells.burg[p.center];
      }
    }

    for (const c of worldContext.pack.cultures as (Culture & { x?: number; y?: number })[]) {
      if (!c.i || c.removed) continue;
      c.center = findCell(c.x!, c.y!);
    }

    const worldState = getWorldState();
    if (erosionAllowed) {
      GenerationPipeline.Rivers.specify(worldContext, viewContext, appServices, worldState);
      GenerationPipeline.Lakes.defineNames(worldState);
    }

    const gridToPackMap = new Map<number, number[]>();
    for (const i of worldContext.pack.cells.i) {
      const g = worldContext.pack.cells.g[i];
      if (!gridToPackMap.has(g)) gridToPackMap.set(g, []);
      gridToPackMap.get(g)!.push(i);
    }

    for (const zone of worldContext.pack.zones as Zone[]) {
      const gridCells = zoneGridCellsMap.get(zone.i);
      if (gridCells?.length) {
        const packCells = gridCells.flatMap(g => gridToPackMap.get(g) || []);
        zone.cells = unique(packCells);
      } else {
        zone.cells = [];
      }
    }

    GenerationPipeline.Ice.generate(worldContext, viewContext, appServices, worldState);

    TIME && console.timeEnd("restoreRiskedData");
    INFO && console.groupEnd();
    return removedBurgCoaIds;
  }

  function updateHeightmap(): void {
    const heights = getHeightmapEditingHeights(worldContext.grid);
    const prev = heightmapHistory?.current as Uint8Array | undefined;
    const changed = prev ? heights.reduce((s, h, i) => (h !== prev[i] ? s + 1 : s), 0) : 0;
    tip(i18n.t("messages.heightmapEditor.cellsChanged", { changed }));
    if (!changed) return;

    const filter = useHeightmapEditorState.getState().cellTypeFilter;

    if (prev && filter === "land") {
      for (const i of worldContext.grid.cells.i) {
        if (prev[i] < 20 || heights[i] < 20) heights[i] = prev[i];
      }
    }
    if (prev && filter === "water") {
      for (const i of worldContext.grid.cells.i) {
        if (prev[i] >= 20 || heights[i] >= 20) heights[i] = prev[i];
      }
    }

    mockHeightmap();
    updateHistory();
  }

  function getColor(value: number, scheme?: (t: number) => string): string {
    const s = scheme || getColorScheme(null);
    return s(1 - (value < 20 ? value - 5 : value) / 100);
  }

  function mockHeightmap(): void {
    const heights = getHeightmapEditingHeights(worldContext.grid);
    const all = Array.from(worldContext.grid.cells.i) as number[];
    const data = useHeightmapEditorState.getState().renderOcean ? all : all.filter(i => heights[i] >= 20);
    view.viewbox
      .select<SVGGElement>("#heights")
      .selectAll<SVGPolygonElement, number>("polygon")
      .data(data)
      .join("polygon")
      .attr("points", d => getGridPolygon(d, worldContext.grid).join(" "))
      .attr("id", d => `cell${d}`)
      .attr("fill", d => getColor(heights[d]));
  }

  function mockHeightmapSelection(selection: number[]): void {
    const ocean = useHeightmapEditorState.getState().renderOcean;
    const editingHeights = getHeightmapEditingHeights(worldContext.grid);
    const heights = view.viewbox.select<SVGGElement>("#heights");
    selection.forEach(i => {
      let cell = heights.select<SVGPolygonElement>(`#cell${i}`);
      if (!ocean && editingHeights[i] < 20) {
        cell.remove();
        return;
      }
      if (!cell.size())
        cell = heights
          .append<SVGPolygonElement>("polygon")
          .attr("points", getGridPolygon(i, worldContext.grid).join(" "))
          .attr("id", `cell${i}`);
      cell.attr("fill", getColor(editingHeights[i]));
    });
  }

  function updateStatistics(): void {
    const heights = getHeightmapEditingHeights(worldContext.grid);
    const landCells = heights.reduce((s, h) => (h >= 20 ? s + 1 : s), 0);
    getElementById("landmassCounter")!.textContent =
      `${landCells} (${rn((landCells / worldContext.grid.cells.i.length) * 100)}%)`;
    getElementById("landmassAverage")!.textContent = String(rn(mean(Array.from(heights)) ?? 0));
  }

  function updateHistory(noStat?: string): void {
    heightmapHistory!.push(getHeightmapEditingHeights(worldContext.grid));
    setHeightmapEditorState({
      canUndo: heightmapHistory!.canUndo,
      canRedo: heightmapHistory!.canRedo
    });
    if (!noStat) {
      updateStatistics();
      if (getElementById("preview")) drawHeightmapPreview();
      if (getElementById("canvas3d")) ThreeDRenderer.redraw();
    }
  }

  function undoHistory(): void {
    if (!heightmapHistory) return;
    const h = heightmapHistory.undo();
    if (!h) return;
    replaceHeightmapEditingHeights(h);
    setHeightmapEditorState({
      canUndo: heightmapHistory.canUndo,
      canRedo: heightmapHistory.canRedo
    });
    mockHeightmap();
    updateStatistics();
    if (getElementById("preview")) drawHeightmapPreview();
    if (getElementById("canvas3d")) ThreeDRenderer.redraw();
  }

  function redoHistory(): void {
    if (!heightmapHistory) return;
    const h = heightmapHistory.redo();
    if (!h) return;
    replaceHeightmapEditingHeights(h);
    setHeightmapEditorState({
      canUndo: heightmapHistory.canUndo,
      canRedo: heightmapHistory.canRedo
    });
    mockHeightmap();
    updateStatistics();
    if (getElementById("preview")) drawHeightmapPreview();
    if (getElementById("canvas3d")) ThreeDRenderer.redraw();
  }

  function restartHistory(): void {
    heightmapHistory = new HeightmapEditorHistory();
    setHeightmapEditorState({ canUndo: false, canRedo: false });
    updateHistory(); // push initial snapshot
  }

  // ─── Brushes panel ───────────────────────────────────────────────────────────

  function openBrushesPanel(): void {
    if (isDialogOpen("brushesPanel")) return;
    openDialog("brushesPanel");

    if (modules.openBrushesPanel) return;
    modules.openBrushesPanel = true;
  }

  // ─── Template editor ──────────────────────────────────────────────────────────

  function openTemplateEditor(): void {
    if (isDialogOpen("templateEditor")) return;
    openDialog("templateEditor");

    if (modules.openTemplateEditor) return;
    modules.openTemplateEditor = true;
  }

  // ─── Image converter ──────────────────────────────────────────────────────────

  function openImageConverter(): void {
    if (isDialogOpen("imageConverter")) return;
    (getElementById("imageToLoad") as HTMLInputElement)?.click();
    closeDialogs("#imageConverter");

    openDialog("imageConverter", {
      beforeClose: closeImageConverter
    });

    if (modules.openImageConverter) return;
    modules.openImageConverter = true;

    startImageConverter({
      updateHeightmap,
      undoHistory,
      openBrushesPanel
    });

    function closeImageConverter(event: Event): void {
      event.preventDefault();
      event.stopPropagation();
      imageConverterCloseStore.getState().open({
        onComplete: () => applyConversion(),
        onClose: () => {
          restoreImageConverterState();
          view.viewbox.select("#heights").selectAll("polygon").remove();
          undoHistory();
        }
      });
    }
  }

  // ─── Heightmap preview ────────────────────────────────────────────────────────

  function toggleHeightmapPreview(): void {
    const existing = getElementById("preview");
    if (existing) {
      existing.remove();
      return;
    }
    const preview = document.createElement("canvas");
    preview.id = "preview";
    preview.width = worldContext.grid.cellsX;
    preview.height = worldContext.grid.cellsY;
    const optionsContainer = getElementById("optionsContainer");
    if (optionsContainer) optionsContainer.parentNode?.insertBefore(preview, optionsContainer);
    preview.addEventListener("mouseover", () => tip(i18n.t("messages.heightmapEditor.heightmapPreviewClickDownload")));
    preview.addEventListener("click", downloadPreview);
    drawHeightmapPreview();
  }

  function drawHeightmapPreview(): void {
    const canvas = getElementById("preview") as HTMLCanvasElement;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const imageData = ctx.createImageData(worldContext.grid.cellsX, worldContext.grid.cellsY);

    getHeightmapEditingHeights(worldContext.grid).forEach((height, i) => {
      const h = height < 20 ? Math.max(height / 1.5, 0) : height;
      const v = (h / 100) * 255;
      const n = i * 4;
      imageData.data[n] = v;
      imageData.data[n + 1] = v;
      imageData.data[n + 2] = v;
      imageData.data[n + 3] = 255;
    });
    ctx.putImageData(imageData, 0, 0);
  }

  function downloadPreview(): void {
    const preview = getElementById("preview") as HTMLCanvasElement;
    if (!preview) return;
    const dataURL = preview.toDataURL("image/png");
    const img = new Image();
    img.src = dataURL;
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      canvas.width = worldContext.graphWidth;
      canvas.height = worldContext.graphHeight;
      const optionsContainer = getElementById("optionsContainer");
      if (optionsContainer) optionsContainer.parentNode?.insertBefore(canvas, optionsContainer);
      ctx.drawImage(img, 0, 0, worldContext.graphWidth, worldContext.graphHeight);
      const imgBig = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = `${getFileName("Heightmap")}.png`;
      link.href = imgBig;
      link.click();
      canvas.remove();
    };
  }
}

// ─── Global registration ───────────────────────────────────────────────────────
export function initHeightmapEditor(_wc: WorldContext, _vc: Readonly<ViewContext>, _as: AppServices) {}
