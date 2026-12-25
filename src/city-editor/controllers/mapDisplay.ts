import { historicLandmarkPrototypes } from "@/city-editor/assets/catalog";
import type { DecorationUi } from "@/city-editor/components/decorationControls";
import type { DocumentPanelUi } from "@/city-editor/components/documentPanel";
import type { GenerationPanelUi } from "@/city-editor/components/generationPanel";
import type { ToolPaletteUi } from "@/city-editor/components/toolPalette";
import { buildBlockFabric, documentFabricFingerprint } from "@/city-editor/generators/blockInfill";
import { buildLandmarkLaneNetwork } from "@/city-editor/generators/landmarkLaneNetwork";
import { placeLandmark, transformLandmarkPolygons } from "@/city-editor/generators/landmarks";
import { facePoints, validate } from "@/city-editor/generators/mesh";
import { ruralFieldOverlay, storeRuralFieldOverlay } from "@/city-editor/generators/ruralFieldOverlay";
import { defaultWalledAreaShare } from "@/city-editor/generators/settlementExtent";
import { BRUSH_SHIP_STATE } from "@/city-editor/generators/shipDisplayState";
import { renderApproachLabels } from "@/city-editor/renderers/approachLabelSvg";
import { syncCellReliefFace } from "@/city-editor/renderers/cellElevationSvg";
import { type RenderQuality, renderEditorSvg } from "@/city-editor/renderers/editorSvg";
import { updateForestScale } from "@/city-editor/renderers/forestSvg";
import { renderLedgerDraft } from "@/city-editor/renderers/freeform/citySvg";
import { renderFootprintSvg } from "@/city-editor/renderers/freeform/footprintSvg";
import { renderWayOverlay } from "@/city-editor/renderers/freeform/waySvg";
import { renderGenerationDebugSvg } from "@/city-editor/renderers/generationDebugSvg";
import { faceClassName, renderFaceWardLandmark } from "@/city-editor/renderers/landmarkSvg";
import { renderObjectRotationHandle, renderObjectSvg } from "@/city-editor/renderers/objectSvg";
import {
  appendFaceSelectionLabels,
  type GridOverlay,
  renderHoverOverlay,
  renderRoutePreview
} from "@/city-editor/renderers/overlays/editorOverlays";
import { featureGroupPickInfo, parsePickInfo } from "@/city-editor/renderers/pickInfo";
import { renderShipRotationHandle, renderShipSvg } from "@/city-editor/renderers/shipSvg";
import { readModelQualityPreference } from "@/city-editor/services/browserPreferences";
import { readForestViewPreferences } from "@/city-editor/services/forestViewPreferences";
import { startRuralFields } from "@/city-editor/services/ruralFieldWorkerClient";
import type {
  DisplayState,
  DocumentsState,
  GenerationState,
  InteractionState
} from "@/city-editor/state/editorSession";
import type { InfillLane } from "@/city-editor/types/contracts/localInfill";
import type { CityDocument, Id, LandmarkAsset, Tool } from "@/city-editor/types/document";
import { formatDistance, niceScale } from "@/city-editor/utils/editorUnits";
import { editorText } from "@/i18n/editorMessages";
import { placementLabel, previewBuilding } from "./tools/buildingTool";
import { ledgerActive, ledgerPreviewLine, ledgerPreviewOk, ledgerStatusText } from "./tools/ledgerTool";
import { isBrushTool } from "./tools/toolTypes";
import { currentWayPreview, rubberCenterline, wayStatusText } from "./tools/wayTool";
export interface MapDisplayContext {
  toolUi: Pick<
    ToolPaletteUi,
    | "landmarkSelect"
    | "landmarkControls"
    | "shipControls"
    | "objectControls"
    | "buildingUi"
    | "wayUi"
    | "ledgerUi"
    | "elevationControls"
    | "toolButtons"
    | "paintButtons"
  >;
  generationUi: Pick<
    GenerationPanelUi,
    | "currentBuildingPatternSelect"
    | "historicalPeriodSelect"
    | "walledShareInput"
    | "inferredHistoryWalls"
    | "blockMeshInput"
    | "gridLinesInput"
    | "housingSummary"
    | "renderQualitySelect"
    | "coreLayerInput"
    | "regionalLayerInput"
  >;
  documentUi: Pick<
    DocumentPanelUi,
    | "undoButton"
    | "redoButton"
    | "brushSizeInput"
    | "brushSizeLabel"
    | "brushSizeValue"
    | "junctionMaxGapInput"
    | "junctionMaxGapLabel"
    | "junctionMaxGapValue"
    | "junctionGapLine"
    | "junctionGapLength"
  >;
  decorationUi: Pick<
    DecorationUi,
    | "vacantTreesInput"
    | "generateVacantTreesButton"
    | "regenerateFarmlandButton"
    | "farmlandSystemSelect"
    | "farmlandYearInput"
    | "farmlandSummary"
    | "farmlandModeSelect"
    | "farmlandRangeSelect"
    | "farmlandDirectionSelect"
    | "farmlandCoverageInput"
  >;

  scope: import("@/city-editor/services/editorLifetime").EditorLifetime;
  documents: DocumentsState;
  interaction: InteractionState;
  syncWayList: () => void;
  syncLedgerList: () => void;
  map: HTMLDivElement;
  display: DisplayState;
  brushSizeText: () => string;
  hideWardBrushPreview: () => void;
  updateWardBrushPreview: (event?: PointerEvent) => void;
  hideCircularWallPreview: () => void;
  updateCircularWallPreview: (event?: PointerEvent) => void;
  renderInspector: () => void;
  renderGroups: () => void;
  renderHistory: () => void;
  status: HTMLOutputElement;
  updateMeasureOverlay: () => void;
  generation: GenerationState;
  failureDebugSummary: HTMLDivElement;
  closeFailurePreview: HTMLButtonElement;
  documentForOutput: (current: CityDocument) => CityDocument;
  syncCity3d: () => void;
  gridOverlayForRender: () => GridOverlay | null;
  root: HTMLElement;
  elevationTintInput: HTMLInputElement;
  scaleLine: HTMLDivElement;
  scaleLabel: HTMLOutputElement;
}
export function createMapDisplayController(ctx: MapDisplayContext) {
  // Coalesce the map redraws that fire on every pointermove (pan, vertex drag,
  // paint, route stroke) into one repaint per animation frame. A full
  // renderEditorSvg() pass rebuilds thousands of nodes on a Medium/Large grid.
  let redrawHandle = 0;
  // Rebuilt every full redrawMap() pass; patchFaceRender() uses these to
  // update one face's <path>/landmark in place after a ward/sea paint,
  // instead of a full renderEditorSvg() pass over the whole mesh.
  let faceElementsById = new Map<Id, SVGPathElement>();
  let wardLandmarkElementsById = new Map<Id, SVGGElement>();
  let wardLandmarksGroup: SVGGElement | null = null;
  let ruralRun: ReturnType<typeof startRuralFields> | undefined;
  let ruralDocument: CityDocument | undefined;
  let ruralFingerprint = "";
  let ruralRequest = 0;
  const ruralStatus = new WeakMap<CityDocument, "running" | "stopped">();
  ctx.scope.own(() => ruralRun?.cancel());
  function cancelFarmland() {
    ruralRequest++;
    ruralRun?.cancel();
    ruralRun = undefined;
    if (ruralDocument) ruralStatus.delete(ruralDocument);
    ruralDocument = undefined;
  }
  function generateFarmland() {
    const document = ctx.documents.documentState;
    if (
      document.ruralFieldVersion !== 2 ||
      document.appearance !== "town" ||
      document.ruralFieldSettings?.mode === "off" ||
      (ctx.generation.generationJob && !ctx.generation.acceptingResult)
    )
      return;
    cancelFarmland();
    const request = ruralRequest;
    ruralDocument = document;
    ruralFingerprint = documentFabricFingerprint(document);
    const fingerprint = ruralFingerprint;
    ruralStatus.set(document, "running");
    ctx.decorationUi.farmlandSummary.hidden = false;
    ctx.decorationUi.farmlandSummary.textContent = editorText("cityEditor.messages.farmlandRunning");
    // Two frames let the completed town paint before cloning input for the worker.
    ctx.scope.frame(() =>
      ctx.scope.frame(() => {
        if (
          request !== ruralRequest ||
          ctx.generation.generationJob ||
          ctx.documents.documentState !== document ||
          !ctx.scope.active ||
          ruralStatus.get(document) !== "running"
        )
          return;
        const outputDocument = ctx.documentForOutput(document);
        const outputFingerprint = documentFabricFingerprint(outputDocument);
        const run = startRuralFields(outputDocument, buildBlockFabric(outputDocument));
        ruralRun = run;
        void run.result.then(overlay => {
          if (
            ruralRun !== run ||
            ctx.documents.documentState !== document ||
            !ctx.scope.active ||
            fingerprint !== documentFabricFingerprint(document)
          )
            return;
          ruralRun = undefined;
          if (overlay) {
            storeRuralFieldOverlay(document, fingerprint, overlay);
            storeRuralFieldOverlay(outputDocument, outputFingerprint, overlay);
            ruralStatus.delete(document);
          } else ruralStatus.set(document, "stopped");
          redrawMap();
          ctx.syncCity3d();
        });
      })
    );
  }

  function refresh(): void {
    if (!ctx.scope.active) return;
    redrawMap();
    refreshUiOnly();
  }
  function refreshUiOnly(): void {
    if (!ctx.scope.active) return;
    const assets = [
      ...(ctx.documents.documentState.landmarkAssets ?? []),
      ...historicLandmarkPrototypes.filter(
        prototype =>
          !(ctx.documents.documentState.landmarkAssets ?? []).some(
            asset => asset.id === prototype.id && asset.revision === prototype.revision
          )
      )
    ];
    ctx.scope.replaceChildren(
      ctx.toolUi.landmarkSelect,
      ...assets.map(asset => {
        const option = document.createElement("option");
        option.value = `${asset.id}@${asset.revision}`;
        option.textContent = `${asset.name} (${asset.historicalPhase})`;
        return option;
      })
    );
    if (!assets.length) {
      const option = document.createElement("option");
      option.textContent = editorText("cityEditor.messages.importReviewedAsset");
      option.value = "";
      ctx.toolUi.landmarkSelect.appendChild(option);
    }
    if (!assets.some(asset => `${asset.id}@${asset.revision}` === ctx.interaction.landmarkAssetId))
      ctx.interaction.landmarkAssetId = assets.length ? `${assets[0].id}@${assets[0].revision}` : "";
    ctx.toolUi.landmarkSelect.value = ctx.interaction.landmarkAssetId;
    ctx.toolUi.landmarkControls.hidden = ctx.interaction.tool !== "landmark";
    ctx.toolUi.objectControls.hidden = ctx.interaction.tool !== "object";
    ctx.toolUi.buildingUi.controls.hidden = ctx.interaction.tool !== "building";
    ctx.toolUi.wayUi.controls.hidden = ctx.interaction.tool !== "way";
    ctx.syncWayList();
    const freeform = Boolean(ctx.documents.documentState.freeform);
    const meshTools = new Set<Tool>(["vertex", "road", "wall", "wardWall", "junction", "face", "elevation"]);
    for (const [id, button] of ctx.toolUi.toolButtons) {
      button.hidden = (freeform && meshTools.has(id)) || (!freeform && id === "zone");
      if (button.hidden && id === ctx.interaction.tool) ctx.interaction.tool = "select";
    }
    ctx.toolUi.ledgerUi.controls.hidden = !ledgerActive(ctx.documents.documentState, ctx.interaction);
    ctx.syncLedgerList();
    ctx.toolUi.shipControls.hidden = ctx.interaction.tool !== "ship";
    ctx.toolUi.elevationControls.hidden = ctx.interaction.tool !== "elevation";
    ctx.generationUi.currentBuildingPatternSelect.value =
      ctx.documents.documentState.buildingPattern ??
      (ctx.documents.documentState.fabric?.version === 5 ? "medieval" : "legacy");
    ctx.generationUi.historicalPeriodSelect.value =
      (ctx.generation.generateSettings.population ? ctx.generation.generateSettings.historicalPeriod : undefined) ??
      ctx.documents.documentState.historicalPeriod ??
      "ageOfExploration";
    ctx.generationUi.walledShareInput.placeholder = editorText("cityEditor.messages.autoCityEditorPage", {
      value0: Math.round(
        (ctx.generationUi.inferredHistoryWalls()?.walledAreaShare ??
          defaultWalledAreaShare(ctx.documents.documentState.frame.extentMeters)) * 100
      )
    });
    ctx.elevationTintInput.checked = ctx.documents.documentState.showElevationTint !== false;
    ctx.decorationUi.vacantTreesInput.checked = !!ctx.documents.documentState.vacantLotTrees?.visible;
    ctx.decorationUi.vacantTreesInput.disabled = !ctx.documents.documentState.vacantLotTrees;
    ctx.decorationUi.regenerateFarmlandButton.disabled =
      ctx.documents.documentState.appearance !== "town" || ctx.display.hideBuildings;
    ctx.decorationUi.farmlandModeSelect.value = ctx.documents.documentState.ruralFieldSettings?.mode ?? "manual";
    ctx.decorationUi.farmlandRangeSelect.value = ctx.documents.documentState.ruralFieldSettings?.range ?? "whole-frame";
    ctx.decorationUi.farmlandDirectionSelect.value = ctx.documents.documentState.ruralFieldSettings?.direction ?? "all";
    ctx.decorationUi.farmlandCoverageInput.value = String(
      ctx.documents.documentState.ruralFieldSettings?.coveragePercent ?? 70
    );
    for (const input of [
      ctx.decorationUi.farmlandModeSelect,
      ctx.decorationUi.farmlandRangeSelect,
      ctx.decorationUi.farmlandDirectionSelect,
      ctx.decorationUi.farmlandCoverageInput
    ])
      input.disabled = ctx.decorationUi.regenerateFarmlandButton.disabled;
    ctx.decorationUi.farmlandSystemSelect.value = ctx.documents.documentState.ruralFieldSettings?.system ?? "auto";
    ctx.decorationUi.farmlandYearInput.value = String(
      ctx.documents.documentState.ruralFieldSettings?.rotationYear ?? 0
    );
    ctx.decorationUi.farmlandSystemSelect.disabled = ctx.decorationUi.regenerateFarmlandButton.disabled;
    ctx.decorationUi.farmlandYearInput.disabled = ctx.decorationUi.regenerateFarmlandButton.disabled;
    ctx.decorationUi.generateVacantTreesButton.disabled =
      ctx.documents.documentState.appearance !== "town" || ctx.display.hideBuildings;
    ctx.map.classList.toggle("ce-map--select", ctx.interaction.tool === "select");
    ctx.map.classList.toggle("ce-map--brush", isBrushTool(ctx.interaction.tool) || ctx.interaction.tool === "wardWall");
    for (const [id, button] of ctx.toolUi.toolButtons)
      button.classList.toggle("is-active", id === ctx.interaction.tool);
    ctx.documentUi.undoButton.disabled = !ctx.documents.history.canUndo;
    ctx.documentUi.redoButton.disabled = !ctx.documents.history.canRedo;
    ctx.generationUi.blockMeshInput.checked = ctx.display.showBlockMesh || ctx.interaction.tool !== "select";
    ctx.generationUi.gridLinesInput.checked = ctx.display.showGridLines;
    for (const [kind, button] of ctx.toolUi.paintButtons) {
      if (freeform) button.hidden = true;
      else if (kind === "farm") button.hidden = ctx.documents.documentState.gridKind !== "evolution";
      else button.hidden = false;
      button.classList.toggle(
        "is-active",
        kind === "sea"
          ? ctx.interaction.tool === "sea"
          : ctx.interaction.tool === "ward" &&
              (kind === "erase" ? ctx.interaction.wardBrush === null : ctx.interaction.wardBrush === kind)
      );
    }
    ctx.documentUi.brushSizeInput.disabled = !isBrushTool(ctx.interaction.tool);
    ctx.documentUi.brushSizeLabel.classList.toggle("is-disabled", !isBrushTool(ctx.interaction.tool));
    ctx.documentUi.brushSizeValue.textContent = ctx.brushSizeText();
    ctx.documentUi.junctionMaxGapInput.disabled = ctx.interaction.tool !== "junction";
    ctx.documentUi.junctionMaxGapLabel.classList.toggle("is-disabled", ctx.interaction.tool !== "junction");
    ctx.documentUi.junctionMaxGapValue.textContent = formatDistance(ctx.interaction.junctionMaxGapMeters);
    if (!isBrushTool(ctx.interaction.tool)) ctx.hideWardBrushPreview();
    else ctx.updateWardBrushPreview();
    if (ctx.interaction.tool !== "wardWall") ctx.hideCircularWallPreview();
    else ctx.updateCircularWallPreview();
    ctx.renderInspector();
    ctx.renderGroups();
    ctx.renderHistory();
    const errors = validate(ctx.documents.documentState);
    ctx.status.textContent = editorText("cityEditor.messages.blocksGroups", {
      value0: Object.keys(ctx.documents.documentState.mesh.faces).length,
      value1: ctx.documents.documentState.featureGroups.length,
      value2: errors.length ? ` · ${errors.join(", ")}` : editorText("cityEditor.messages.valid"),
      value3: ctx.display.notice ? ` · ${ctx.display.notice}` : ""
    });
    refreshScaleBar();
  }
  function scheduleRedraw(): void {
    if (redrawHandle) return;
    redrawHandle = ctx.scope.frame(() => {
      redrawHandle = 0;
      redrawMap();
    });
  }
  function flushRedraw(): void {
    if (redrawHandle) redrawMap();
  }
  function updateViewport(zoomChanged = false): void {
    const svg = ctx.map.querySelector("svg");
    if (!svg) return;
    svg.setAttribute(
      "viewBox",
      `${ctx.display.viewCenter[0] - ctx.display.halfView} ${-ctx.display.viewCenter[1] - ctx.display.halfView} ${ctx.display.halfView * 2} ${ctx.display.halfView * 2}`
    );
    if (zoomChanged)
      updateForestScale(
        svg,
        ctx.documents.documentState.frame.extentMeters,
        zoomFactor(),
        ctx.map.getBoundingClientRect().width
      );
    if (zoomChanged)
      svg
        .querySelector(".ce-approach-labels")
        ?.replaceWith(renderApproachLabels(ctx.documents.documentState, zoomFactor()));
    updateHoverOverlay();
    ctx.updateMeasureOverlay();
  }
  function redrawMap(): void {
    if (!ctx.scope.active) return;
    if (redrawHandle) {
      ctx.scope.cancelFrame(redrawHandle);
      redrawHandle = 0;
    }
    const box = `${ctx.display.viewCenter[0] - ctx.display.halfView} ${-ctx.display.viewCenter[1] - ctx.display.halfView} ${ctx.display.halfView * 2} ${ctx.display.halfView * 2}`;
    if (
      ctx.generation.failurePreview &&
      ctx.generation.failurePreviewHistoryIndex !== null &&
      ctx.documents.history.index < ctx.generation.failurePreviewHistoryIndex
    ) {
      ctx.generation.failurePreview = null;
      ctx.failureDebugSummary.hidden = true;
      ctx.closeFailurePreview.hidden = true;
    }
    if (ctx.generation.failurePreview)
      ctx.generation.failurePreview = { ...ctx.generation.failurePreview, document: ctx.documents.documentState };
    if (ctx.generation.failureRenderContext && validate(ctx.documents.documentState).length) {
      const editablePreview = ctx.generation.failurePreview ?? {
        ...ctx.generation.failureRenderContext,
        document: ctx.documents.documentState,
        highlights: { vertices: [], edges: [], faces: [], contextual: false }
      };
      ctx.scope.replaceChildren(
        ctx.map,
        renderGenerationDebugSvg(editablePreview, box, {
          showVertices: ctx.interaction.tool === "vertex" || ctx.interaction.tool === "river",
          selectedVertexId: ctx.interaction.selection.vertexId,
          selectedEdgeId: ctx.interaction.selection.edgeId
        })
      );
      ctx.generationUi.housingSummary.hidden = true;
      ctx.decorationUi.farmlandSummary.hidden = true;
      faceElementsById.clear();
      wardLandmarksGroup = null;
      wardLandmarkElementsById.clear();
      updateGenerationLogHover();
      return;
    }
    const renderStart = performance.now();
    const svg = renderEditorSvg(
      ctx.documentForOutput(ctx.documents.documentState),
      ctx.interaction.tool,
      ctx.interaction.selection,
      box,
      zoomFactor(),
      ctx.display.showSelectionLabels,
      ctx.documents.referenceImage,
      ctx.generation.urbanCoreHighlight,
      ctx.generation.stepOverlayPaths,
      ctx.gridOverlayForRender(),
      ctx.display.showBlockMesh,
      ctx.display.showGridLines,
      sample => ctx.root.dispatchEvent(new CustomEvent("city-render-diagnostics", { detail: sample })),
      ctx.display.hideBuildings,
      ctx.display.hideStreetLines,
      ctx.generationUi.renderQualitySelect.value as RenderQuality,
      false,
      { core: ctx.generationUi.coreLayerInput.checked, regional: ctx.generationUi.regionalLayerInput.checked },
      { modelQuality: readModelQualityPreference(), fmgLinked: Boolean(ctx.generation.generateSettings.descriptor) },
      {
        representation: readForestViewPreferences().representation,
        viewportWidth: ctx.map.getBoundingClientRect().width
      }
    );
    if (ctx.generation.failurePreview) {
      svg.classList.add("ce-generation-debug");
      svg.setAttribute("data-attempt", String(ctx.generation.failurePreview.sample.attempt));
      svg.setAttribute("data-seed", ctx.generation.failurePreview.seed);
      const highlights = document.createElementNS("http://www.w3.org/2000/svg", "g");
      highlights.setAttribute("pointer-events", "none");
      highlights.append(
        ...renderGenerationDebugSvg(ctx.generation.failurePreview, box).querySelectorAll(
          ".ce-generation-debug-highlight, [data-debug-restriction]"
        )
      );
      svg.querySelector(".ce-map-scene")!.append(highlights);
    }
    ctx.scope.replaceChildren(ctx.map, svg);
    const rural = svg.getAttribute("data-rural-fields");
    ctx.decorationUi.farmlandSummary.hidden = !rural;
    if (rural) {
      const diagnostic = JSON.parse(rural) as {
        cultivatedAreaM2: number;
        shortfallAreaM2: number;
        shortfallReason?: "terrain" | "access" | "space" | "minimum-plot";
        suitabilitySource?: "survey" | "biome-estimate" | "unknown";
      };
      ctx.decorationUi.farmlandSummary.textContent = editorText("cityEditor.messages.farmlandSummary", {
        area: (diagnostic.cultivatedAreaM2 / 10_000).toFixed(1),
        shortfall: (diagnostic.shortfallAreaM2 / 10_000).toFixed(1)
      });
      if (diagnostic.shortfallAreaM2 > 1 && diagnostic.shortfallReason)
        ctx.decorationUi.farmlandSummary.textContent += ` · ${editorText(`cityEditor.messages.farmlandReason_${diagnostic.shortfallReason}`)}`;
      if (diagnostic.suitabilitySource)
        ctx.decorationUi.farmlandSummary.textContent += ` · ${editorText(`cityEditor.messages.farmlandSource_${diagnostic.suitabilitySource}`)}`;
    }
    const current = ctx.documents.documentState;
    if (ruralDocument && (ruralDocument !== current || ruralFingerprint !== documentFabricFingerprint(current))) {
      ruralRun?.cancel();
      ruralRun = undefined;
      ruralStatus.delete(ruralDocument);
      ruralDocument = undefined;
    }
    if (current.ruralFieldVersion === 2 && !rural) {
      ctx.decorationUi.farmlandSummary.hidden = false;
      const status = ruralStatus.get(current);
      ctx.decorationUi.farmlandSummary.textContent = editorText(
        status === "running"
          ? "cityEditor.messages.farmlandRunning"
          : status === "stopped"
            ? "cityEditor.messages.farmlandStopped"
            : "cityEditor.messages.farmlandOptional"
      );
      if (
        current.ruralFieldSettings?.mode === "background" &&
        !status &&
        !ctx.display.hideBuildings &&
        !ruralFieldOverlay(current, documentFabricFingerprint(current))
      )
        generateFarmland();
    }
    const coreBuildings = Number(svg.getAttribute("data-core-buildings") ?? 0);
    const outerBuildings = Number(svg.getAttribute("data-outskirts-buildings") ?? 0);
    const oldTownBuildings = Number(svg.getAttribute("data-old-town-buildings") ?? 0);
    const buildingCount = coreBuildings + outerBuildings;
    ctx.generationUi.housingSummary.hidden = buildingCount === 0;
    ctx.generationUi.housingSummary.textContent = !buildingCount
      ? ""
      : oldTownBuildings
        ? editorText("cityEditor.messages.buildingsOldTownBetweenWallsOutside", {
            value0: oldTownBuildings.toLocaleString(),
            value1: (coreBuildings - oldTownBuildings).toLocaleString(),
            value2: outerBuildings.toLocaleString(),
            value3: Math.round((outerBuildings / buildingCount) * 100)
          })
        : editorText("cityEditor.messages.buildingsCoreOuterBelt", {
            value0: coreBuildings.toLocaleString(),
            value1: outerBuildings.toLocaleString(),
            value2: Math.round((outerBuildings / buildingCount) * 100)
          });
    if (ctx.documents.documentState.urbanMorphology && svg.hasAttribute("data-residential-capacity")) {
      ctx.generationUi.housingSummary.textContent += ` · ${editorText(
        "cityEditor.messages.residentialCapacitySummary",
        {
          value0: Number(svg.getAttribute("data-residential-capacity")).toLocaleString(),
          value1: Number(svg.getAttribute("data-assigned-outside-dwellings")).toLocaleString(),
          value2: Number(svg.getAttribute("data-unplaced-dwellings")).toLocaleString()
        }
      )}`;
    }
    const population = svg.hasAttribute("data-population-report")
      ? (JSON.parse(
          svg.getAttribute("data-population-report")!
        ) as import("@/city-editor/types/contracts/population").PopulationReport)
      : ctx.documents.documentState.populationReport;
    if (population) {
      ctx.generationUi.housingSummary.hidden = false;
      ctx.generationUi.housingSummary.textContent = editorText("cityEditor.messages.populationSummary", {
        population: population.targetPopulation.toLocaleString(),
        dwellings: ctx.documents.documentState.populationPlan?.requiredDwellings.toLocaleString(),
        buildings: population.estimatedBuildings.toLocaleString(),
        groups: population.displayGroups.toLocaleString(),
        unplaced: population.unplacedPopulation.toLocaleString()
      });
    }
    // Index the per-face nodes this pass just built so a later ward/sea paint
    // can patch just the touched faces (patchFaceRender) instead of forcing
    // another full pass over the whole mesh.
    faceElementsById = new Map(
      Array.from(svg.querySelectorAll<SVGPathElement>(".ce-face"), el => [el.getAttribute("data-face") as Id, el])
    );
    wardLandmarksGroup = svg.querySelector<SVGGElement>(".ce-ward-landmarks");
    wardLandmarkElementsById = new Map(
      Array.from(wardLandmarksGroup?.children ?? [], el => [
        (el.getAttribute("data-element") as string).slice("ward-".length),
        el as SVGGElement
      ])
    );
    updateRoutePreview();
    updateHoverOverlay();
    ctx.updateMeasureOverlay();
    updateLandmarkPreview();
    updateBuildingPreview();
    updateWayPreview();
    updateLedgerPreview();
    svg.setAttribute("data-redraw-cpu-ms", String(performance.now() - renderStart));
  }
  function selectedLandmarkAsset(): LandmarkAsset | null {
    return (
      [...(ctx.documents.documentState.landmarkAssets ?? []), ...historicLandmarkPrototypes].find(
        asset => `${asset.id}@${asset.revision}` === ctx.interaction.landmarkAssetId
      ) ?? null
    );
  }
  function preservedLandmarkLanes(): InfillLane[] {
    if (ctx.interaction.landmarkLaneSource === ctx.documents.documentState) return ctx.interaction.landmarkLanes;
    ctx.interaction.landmarkLaneSource = ctx.documents.documentState;
    if (
      ctx.documents.documentState.appearance === "town" &&
      (ctx.documents.documentState.buildingPattern === "medieval" ||
        ctx.documents.documentState.fabric?.version === 5 ||
        ctx.documents.documentState.gridKind === "evolution" ||
        ["circulade", "bram", "classic"].includes(ctx.documents.documentState.layout ?? ""))
    ) {
      const fabric = buildBlockFabric(ctx.documents.documentState);
      ctx.interaction.landmarkLanes = [
        ...buildLandmarkLaneNetwork(ctx.documents.documentState, fabric.lanes),
        ...(fabric.parcels ?? []).flatMap(parcel =>
          parcel.access.map(access => ({
            faceId: parcel.faceIds[0],
            points: access.points,
            widthMeters: access.widthMeters
          }))
        )
      ];
    } else ctx.interaction.landmarkLanes = [];
    return ctx.interaction.landmarkLanes;
  }
  function updateBuildingPreview(): void {
    const svg = ctx.map.querySelector("svg");
    svg?.querySelector(".ce-building-preview")?.remove();
    ctx.toolUi.buildingUi.syncFromInteraction();
    if (ctx.interaction.tool !== "building") {
      ctx.toolUi.buildingUi.status.textContent = "";
      return;
    }
    const preview = previewBuilding(ctx.documents.documentState, ctx.interaction);
    const label = preview ? placementLabel(preview) : "";
    ctx.toolUi.buildingUi.status.textContent = label;
    ctx.toolUi.buildingUi.status.style.color = preview && !preview.ok ? "#c62828" : "#2e7d32";
    ctx.toolUi.buildingUi.syncFacing(preview?.facingDegrees ?? ctx.interaction.buildingFacingDegrees);
    if (!svg || !preview) return;
    svg.querySelector(".ce-map-scene")?.appendChild(
      renderFootprintSvg({
        building: preview.building,
        plot: preview.plot,
        ok: preview.ok,
        facingDegrees: preview.facingDegrees,
        label
      })
    );
  }
  function updateLedgerPreview(): void {
    const svg = ctx.map.querySelector("svg");
    svg?.querySelector(".ce-ledger-draft")?.remove();
    const drawing = ledgerActive(ctx.documents.documentState, ctx.interaction);
    if (!drawing) {
      ctx.toolUi.ledgerUi.status.textContent = "";
      return;
    }
    const points = ledgerPreviewLine(ctx.interaction);
    const ok = ledgerPreviewOk(ctx.documents.documentState, ctx.interaction);
    ctx.toolUi.ledgerUi.status.textContent = ledgerStatusText(ctx.documents.documentState, ctx.interaction);
    ctx.toolUi.ledgerUi.status.style.color = ok ? "#2e7d32" : "#c62828";
    if (!svg || points.length < 2) return;
    svg.querySelector(".ce-map-scene")?.appendChild(
      renderLedgerDraft({
        kind: ctx.interaction.tool === "zone" ? "zone" : "river",
        points,
        widthMeters: ctx.interaction.riverWidthMeters,
        ok
      })
    );
  }
  function updateWayPreview(): void {
    const svg = ctx.map.querySelector("svg");
    svg?.querySelector(".ce-way-overlay")?.remove();
    const drawing = ctx.interaction.tool === "way";
    const preview = drawing ? currentWayPreview(ctx.documents.documentState, ctx.interaction) : null;
    if (drawing) {
      ctx.toolUi.wayUi.status.textContent = wayStatusText(preview, ctx.interaction.wayPoints?.length ?? 0);
      ctx.toolUi.wayUi.status.style.color = preview && !preview.ok ? "#c62828" : "#2e7d32";
    }
    const ways = ctx.documents.documentState.terrain?.ways ?? [];
    const rubber = drawing ? rubberCenterline(ctx.interaction) : [];
    if (!svg || (!ways.length && rubber.length < 2)) return;
    svg.querySelector(".ce-map-scene")?.appendChild(
      renderWayOverlay({
        ways,
        draft:
          rubber.length >= 2
            ? {
                centerline: rubber,
                widthMeters: ctx.interaction.wayWidthMeters,
                ok: preview?.ok !== false
              }
            : null
      })
    );
  }
  function updateShipPreview(): void {
    const svg = ctx.map.querySelector("svg");
    if (!svg) return;
    svg.querySelector(".ce-ship-preview")?.remove();
    if (ctx.interaction.tool === "object" && ctx.interaction.shipHoverPoint) {
      const preview = renderObjectSvg({
        id: "object-preview",
        kind: "object",
        faceIds: [],
        locked: false,
        point: ctx.interaction.shipHoverPoint,
        objectType: ctx.interaction.objectType,
        objectScale: ctx.interaction.objectScale,
        rotation: (ctx.interaction.objectAngleDegrees * Math.PI) / 180
      });
      preview.classList.add("ce-ship-preview");
      preview.setAttribute("opacity", "0.65");
      preview.style.pointerEvents = "none";
      svg.querySelector(".ce-map-scene")?.appendChild(preview);
      return;
    }
    if (ctx.interaction.tool !== "ship" || !ctx.interaction.shipHoverPoint) return;
    const preview = renderShipSvg({
      type: ctx.interaction.shipType,
      state: BRUSH_SHIP_STATE,
      point: ctx.interaction.shipHoverPoint,
      sizeMeters: ctx.interaction.shipSizeMeters,
      rotation: (ctx.interaction.shipAngleDegrees * Math.PI) / 180,
      opacity: 0.68,
      className: "ce-ship-preview"
    });
    preview.style.pointerEvents = "none";
    svg.querySelector(".ce-map-scene")!.appendChild(preview);
  }
  function updateLandmarkPreview(): void {
    const svg = ctx.map.querySelector("svg");
    if (!svg) return;
    svg.querySelector(".ce-landmark-preview")?.remove();
    const asset = selectedLandmarkAsset();
    if (ctx.interaction.tool !== "landmark" || !asset || !ctx.interaction.landmarkHoverPoint) return;
    const placement = {
      id: "preview-landmark",
      position: ctx.interaction.landmarkHoverPoint,
      rotation: (ctx.interaction.landmarkRotationDegrees * Math.PI) / 180,
      scale: 1
    };
    const preview = placeLandmark(ctx.documents.documentState, asset, placement, preservedLandmarkLanes());
    const layer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.classList.add("ce-landmark-preview");
    layer.setAttribute("pointer-events", "none");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const site = transformLandmarkPolygons(asset.minimumSite, placement);
    path.setAttribute(
      "d",
      site
        .flatMap(part => [part.outer, ...part.holes])
        .map(ring => `M ${ring.map(point => `${point[0]} ${-point[1]}`).join(" L ")} Z`)
        .join(" ")
    );
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("fill", preview.document ? "#68aa6a66" : "#c2606066");
    path.setAttribute("stroke", preview.document ? "#267943" : "#a22525");
    path.setAttribute("stroke-width", "2");
    layer.appendChild(path);
    const footprint = document.createElementNS("http://www.w3.org/2000/svg", "path");
    footprint.setAttribute(
      "d",
      transformLandmarkPolygons(asset.footprint, placement)
        .flatMap(part => [part.outer, ...part.holes])
        .map(ring => `M ${ring.map(point => `${point[0]} ${-point[1]}`).join(" L ")} Z`)
        .join(" ")
    );
    footprint.setAttribute("fill-rule", "evenodd");
    footprint.setAttribute("fill", preview.document ? "#357a5477" : "#a8444477");
    footprint.setAttribute("stroke", preview.document ? "#1d6539" : "#8b1d1d");
    layer.appendChild(footprint);
    for (const access of preview.document?.landmarks?.at(-1)?.accesses ?? []) {
      const route = document.createElementNS("http://www.w3.org/2000/svg", "path");
      route.setAttribute("d", `M ${access.points.map(point => `${point[0]} ${-point[1]}`).join(" L ")}`);
      route.setAttribute("fill", "none");
      route.setAttribute("stroke", "#267943");
      route.setAttribute("stroke-width", String(access.widthMeters));
      layer.appendChild(route);
    }
    const message = document.createElementNS("http://www.w3.org/2000/svg", "text");
    message.textContent = preview.document
      ? editorText("cityEditor.messages.place", { value0: asset.name })
      : preview.reasons.slice(0, 2).join("; ");
    message.setAttribute("x", String(ctx.interaction.landmarkHoverPoint[0]));
    message.setAttribute("y", String(-ctx.interaction.landmarkHoverPoint[1] - 14));
    message.setAttribute("font-size", "11");
    message.setAttribute("fill", preview.document ? "#165a34" : "#8b1d1d");
    layer.appendChild(message);
    svg.querySelector(".ce-map-scene")!.appendChild(layer);
  }
  function patchFaceRender(faceId: Id): void {
    const face = ctx.documents.documentState.mesh.faces[faceId];
    if (!face) return;
    const path = faceElementsById.get(faceId);
    if (path) path.setAttribute("class", faceClassName(face, ctx.interaction.selection.faceId === faceId));
    const svg = ctx.map.querySelector("svg");
    if (svg && ctx.documents.documentState.showElevationTint !== false)
      syncCellReliefFace(svg, ctx.documents.documentState.mesh, face);
    wardLandmarkElementsById.get(faceId)?.remove();
    wardLandmarkElementsById.delete(faceId);
    const landmark = renderFaceWardLandmark(ctx.documents.documentState.mesh, face, ctx.documents.documentState);
    if (landmark && wardLandmarksGroup) {
      wardLandmarksGroup.appendChild(landmark);
      wardLandmarkElementsById.set(faceId, landmark as SVGGElement);
    }
  }
  function updateRoutePreview(): void {
    const layer = ctx.map.querySelector<SVGGElement>(".ce-route-preview-layer");
    if (!layer) return;
    ctx.scope.replaceChildren(layer);
    if (!ctx.interaction.routePreview) return;
    const path = renderRoutePreview(
      ctx.documents.documentState,
      ctx.interaction.routePreview.group,
      ctx.interaction.routePreview.replacementVertices
    );
    if (path) layer.appendChild(path);
  }
  function updateHoverOverlay(): void {
    const layer = ctx.map.querySelector<SVGGElement>(".ce-hover-layer");
    if (!layer) return;
    ctx.scope.replaceChildren(
      layer,
      ...renderHoverOverlay(ctx.documents.documentState, ctx.interaction.selection, zoomFactor())
    );
    updateGenerationLogHover();
  }
  function patchSelectionRender(): boolean {
    const svg = ctx.map.querySelector<SVGSVGElement>("svg");
    if (!svg || ctx.interaction.tool !== "select") return false;

    // Use the same classes and encoded pick metadata as renderEditorSvg().
    svg.querySelectorAll(".ce-selected, .ce-is-selected, .cg-is-selected, .ce-active-group").forEach(el => {
      el.classList.remove("ce-selected", "ce-is-selected", "cg-is-selected", "ce-active-group");
    });

    const groups = new Map(ctx.documents.documentState.featureGroups.map(group => [group.id, group]));
    for (const el of svg.querySelectorAll<SVGElement>("[data-road-owner]")) {
      const info = parsePickInfo(el.getAttribute("data-pick"));
      if (!info || !Array.isArray(info.routeIds)) continue;
      const selectedId = ctx.interaction.selection.groupId;
      const groupId =
        selectedId && info.routeIds.includes(selectedId) ? selectedId : el.getAttribute("data-road-owner");
      const group = groupId ? groups.get(groupId) : undefined;
      if (!group) continue;
      el.setAttribute("data-group", group.id);
      el.setAttribute("data-pick", encodeURIComponent(JSON.stringify(featureGroupPickInfo(group, info))));
    }

    if (ctx.interaction.selection.faceId) {
      const faceEl =
        faceElementsById.get(ctx.interaction.selection.faceId) ??
        svg.querySelector<SVGElement>(`[data-face="${ctx.interaction.selection.faceId}"]`);
      faceEl?.classList.add("ce-selected");
    }
    if (ctx.interaction.selection.edgeId) {
      svg.querySelector<SVGElement>(`[data-edge="${ctx.interaction.selection.edgeId}"]`)?.classList.add("ce-selected");
    }
    if (ctx.interaction.selection.vertexId) {
      svg
        .querySelector<SVGElement>(`[data-vertex="${ctx.interaction.selection.vertexId}"]`)
        ?.classList.add("ce-selected");
    }

    if (ctx.interaction.selection.inspectedId) {
      const id = ctx.interaction.selection.inspectedId;
      const prefixes: Record<string, string> = {
        cells: "cell",
        edges: "edge",
        vertices: "vertex",
        features: "feature"
      };
      for (const el of svg.querySelectorAll<SVGElement>("[data-pick]")) {
        const info = parsePickInfo(el.getAttribute("data-pick"));
        if (!info) continue;
        const prefix = prefixes[info.layer];
        const selected =
          info.id === id ||
          (prefix && `${prefix}-${info.id}` === id) ||
          (info.layer === "features" &&
            Array.isArray(info.routeIds) &&
            info.routeIds.some(routeId => routeId === id || `feature-${routeId}` === id)) ||
          (info.layer === "buildings" && info.faceId === id);
        if (selected) el.classList.add("ce-is-selected", "cg-is-selected");
      }
    }

    if (ctx.interaction.selection.groupId) {
      svg.querySelectorAll<SVGElement>(`[data-group="${ctx.interaction.selection.groupId}"]`).forEach(el => {
        el.classList.add("ce-active-group");
      });
    }

    svg.querySelectorAll(".ce-object-handle-group").forEach(handle => {
      handle.remove();
    });
    const selectedObject = ctx.documents.documentState.elements.find(
      e => e.kind === "object" && e.id === ctx.interaction.selection.inspectedId
    );
    if (selectedObject?.point && !selectedObject.locked) {
      svg.querySelector(".ce-elements")?.appendChild(renderObjectRotationHandle(selectedObject));
    }

    svg.querySelectorAll(".ce-ship-handle-group").forEach(handle => {
      handle.remove();
    });
    const selectedShip = ctx.documents.documentState.elements.find(
      e => e.kind === "ship" && e.id === ctx.interaction.selection.inspectedId
    );
    if (selectedShip?.point) {
      svg.querySelector(".ce-elements")?.appendChild(
        renderShipRotationHandle({
          id: selectedShip.id,
          point: selectedShip.point,
          sizeMeters: selectedShip.sizeMeters,
          rotation: selectedShip.rotation
        })
      );
    }

    // Labels
    svg.querySelector(".ce-selection-labels")?.remove();
    if (ctx.display.showSelectionLabels && ctx.interaction.selection.faceId) {
      appendFaceSelectionLabels(svg, ctx.documents.documentState, ctx.interaction.selection.faceId, zoomFactor());
    }

    updateRoutePreview();
    updateHoverOverlay();
    return true;
  }
  function refreshScaleBar(): void {
    const width = ctx.map.getBoundingClientRect().width;
    if (width <= 0) return;
    const metersPerPixel = (ctx.display.halfView * 2) / width;
    const meters = niceScale(metersPerPixel * 120);
    ctx.scaleLine.style.width = `${meters / metersPerPixel}px`;
    const blockCount = Math.max(1, Math.round(meters / ctx.documents.documentState.frame.blockSizeMeters));
    ctx.scaleLabel.textContent = editorText("cityEditor.messages.block1Cell", {
      value0: zoomFactor().toFixed(1),
      value1: formatDistance(meters),
      value2: blockCount,
      value3: blockCount === 1 ? "" : "s",
      value4: formatDistance(ctx.documents.documentState.frame.blockSizeMeters)
    });
    refreshJunctionGapScale();
  }
  function refreshJunctionGapScale(): void {
    const width = ctx.map.getBoundingClientRect().width;
    if (width <= 0) return;
    const metersPerPixel = (ctx.display.halfView * 2) / width;
    const pixelLength = Math.max(1, ctx.interaction.junctionMaxGapMeters / metersPerPixel);
    ctx.documentUi.junctionGapLine.style.width = `${pixelLength}px`;
    ctx.documentUi.junctionGapLength.textContent = editorText("cityEditor.messages.edgeThreshold", {
      value0: formatDistance(ctx.interaction.junctionMaxGapMeters)
    });
  }
  function zoomFactor(): number {
    return ctx.documents.documentState.frame.extentMeters / 2 / ctx.display.halfView;
  }
  function adopt3dView(center: readonly [number, number], halfView: number): void {
    if (!center.every(Number.isFinite) || !Number.isFinite(halfView) || halfView <= 0) return;
    ctx.display.viewCenter = [center[0], center[1]];
    ctx.display.halfView = halfView;
    updateViewport(true);
    refreshScaleBar();
    refreshJunctionGapScale();
  }
  function hoverGenerationLogObjects(ids: string[], seed: string): void {
    ctx.generation.generationLogHover = { ids, seed };
    updateGenerationLogHover();
  }
  function updateGenerationLogHover(): void {
    const svg = ctx.map.querySelector("svg");
    if (!svg) return;
    svg.querySelector(".ce-generation-log-highlight")?.remove();
    if (
      ctx.generation.generationLogHover.seed !== ctx.documents.documentState.generationSeed ||
      !ctx.generation.generationLogHover.ids.length
    )
      return;
    const ns = "http://www.w3.org/2000/svg";
    const layer = document.createElementNS(ns, "g");
    layer.setAttribute("class", "ce-generation-log-highlight");
    layer.setAttribute("pointer-events", "none");
    for (const id of ctx.generation.generationLogHover.ids) {
      const vertex = ctx.documents.documentState.mesh.vertices[id],
        edge = ctx.documents.documentState.mesh.edges[id],
        face = ctx.documents.documentState.mesh.faces[id];
      let node: SVGElement;
      if (vertex) {
        node = document.createElementNS(ns, "circle");
        node.setAttribute("cx", String(vertex.point[0]));
        node.setAttribute("cy", String(-vertex.point[1]));
        node.setAttribute("r", String(Math.max(0.5, ctx.display.halfView / 70)));
        node.setAttribute("fill", "#ffdf0088");
      } else if (
        edge &&
        ctx.documents.documentState.mesh.vertices[edge.a] &&
        ctx.documents.documentState.mesh.vertices[edge.b]
      ) {
        node = document.createElementNS(ns, "path");
        const a = ctx.documents.documentState.mesh.vertices[edge.a].point,
          b = ctx.documents.documentState.mesh.vertices[edge.b].point;
        node.setAttribute("d", `M${a[0]},${-a[1]}L${b[0]},${-b[1]}`);
        node.setAttribute("fill", "none");
      } else if (face?.boundary.every(ref => ctx.documents.documentState.mesh.edges[ref.edgeId])) {
        node = document.createElementNS(ns, "path");
        node.setAttribute(
          "d",
          `${facePoints(ctx.documents.documentState.mesh, face)
            .map((p, i) => `${i ? "L" : "M"}${p[0]},${-p[1]}`)
            .join(" ")}Z`
        );
        node.setAttribute("fill", "#ffdf0044");
      } else continue;
      node.setAttribute("data-object-id", id);
      node.setAttribute("stroke", "#ffdf00");
      node.setAttribute("stroke-width", "4");
      node.setAttribute("vector-effect", "non-scaling-stroke");
      layer.append(node);
    }
    svg.querySelector(".ce-map-scene")!.append(layer);
  }
  return {
    cancelFarmland,
    generateFarmland,
    refresh,
    refreshUiOnly,
    scheduleRedraw,
    flushRedraw,
    updateViewport,
    redrawMap,
    selectedLandmarkAsset,
    preservedLandmarkLanes,
    updateShipPreview,
    updateBuildingPreview,
    updateWayPreview,
    updateLedgerPreview,
    updateLandmarkPreview,
    patchFaceRender,
    updateRoutePreview,
    updateHoverOverlay,
    patchSelectionRender,
    refreshScaleBar,
    refreshJunctionGapScale,
    zoomFactor,
    adopt3dView,
    hoverGenerationLogObjects,
    updateGenerationLogHover
  };
}
