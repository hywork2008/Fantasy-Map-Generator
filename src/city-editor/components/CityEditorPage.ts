import { createContextMenuController } from "@/city-editor/controllers/contextMenu";
import { createDocumentIOController } from "@/city-editor/controllers/documentIO";
import { createEditingController } from "@/city-editor/controllers/editing";
import { createGenerationController } from "@/city-editor/controllers/generation";
import { generationLogPanel } from "@/city-editor/controllers/generationLogPanel";
import { createGenerationPlaybackController } from "@/city-editor/controllers/generationPlayback";
import { generationStages } from "@/city-editor/controllers/generationStages";
import { createGridPreviewController } from "@/city-editor/controllers/gridPreview";
import { createHistoryController } from "@/city-editor/controllers/history";
import { createInspectorController } from "@/city-editor/controllers/inspector";
import { createLayersController } from "@/city-editor/controllers/layers";
import { createMapDisplayController } from "@/city-editor/controllers/mapDisplay";
import { bindPanelEvents } from "@/city-editor/controllers/panelEvents";
import { createSpatialIndexController } from "@/city-editor/controllers/spatialIndex";
import { createBrushesController } from "@/city-editor/controllers/tools/brushes";
import {
  aimBuilding,
  applyBuildingPlace,
  buildingModelName,
  cancelBuildingGesture,
  previewBuilding
} from "@/city-editor/controllers/tools/buildingTool";
import { createDragCompletionController } from "@/city-editor/controllers/tools/dragCompletion";
import { bindKeyboard } from "@/city-editor/controllers/tools/keyboard";
import { cancelLedger, commitDrawnLedger, ledgerRejectText } from "@/city-editor/controllers/tools/ledgerTool";
import { bindMapAuxiliary } from "@/city-editor/controllers/tools/mapAuxiliary";
import { bindMapClick } from "@/city-editor/controllers/tools/mapClick";
import { bindMapContext } from "@/city-editor/controllers/tools/mapContext";
import { bindPointerDown } from "@/city-editor/controllers/tools/pointerDown";
import { bindPointerMove } from "@/city-editor/controllers/tools/pointerMove";
import { createRoutesController } from "@/city-editor/controllers/tools/routes";
import { createSelectionController } from "@/city-editor/controllers/tools/selection";
import { cancelWay, commitDrawnWay, wayRejectText } from "@/city-editor/controllers/tools/wayTool";
import { cityFixedApproachProvider } from "@/city-editor/generators/automaticFixedApproaches";
import { withCastleStyle } from "@/city-editor/generators/castleAppearance";
import { DEFAULT_CASTLE_SETTINGS } from "@/city-editor/generators/castlePlacement";
import { createGridDocument, DEFAULT_CITY_SIZE, DEFAULT_GRID_KIND } from "@/city-editor/generators/document";
import {
  applyElevationRelief,
  ELEVATION_PRESETS,
  ELEVATION_RELIEF_MAX,
  ELEVATION_RELIEF_MIN,
  ELEVATION_RELIEF_STEP,
  elevationReliefScale,
  elevationRotationDegrees,
  isElevationPreset,
  presetAmplitude
} from "@/city-editor/generators/elevationPreset";
import { restoreFixedCrossingApproaches } from "@/city-editor/generators/fixedApproachAdoption";
import { removeRiver, removeZone } from "@/city-editor/generators/freeform/commitLedger";
import { removeWay } from "@/city-editor/generators/freeform/commitWay";
import { snapFacing } from "@/city-editor/generators/freeform/facing";
import { clearGenerationPreviewCache } from "@/city-editor/generators/generation/previews";
import { defaultGenerationSettings, randomGeography, randomSeed } from "@/city-editor/generators/generation/settings";
import { DEFAULT_HEX_SIZE_METERS } from "@/city-editor/generators/hexGrid";
import { DocumentHistory } from "@/city-editor/generators/history";
import {
  type CivicElementKind,
  createCastlePlanFromCells,
  finishManualGeometry,
  placeCivicElement,
  registerTownFromWalls,
  settleManualCity
} from "@/city-editor/generators/manualCompletion";
import { clone } from "@/city-editor/generators/mesh";
import { DEFAULT_PATCH_PARAMS } from "@/city-editor/generators/patches";
import { RIVER_DROP_MIN, riverDropMeters, riverDropUpperFor } from "@/city-editor/generators/riverSurface";
import { regenerateRuralLand } from "@/city-editor/generators/roadsideFarms";
import { DEFAULT_TERRACE_STEP_METERS } from "@/city-editor/generators/terracePlanning";
import { DEFAULT_CASTLE_RISE_METERS } from "@/city-editor/generators/terrainEditing";
import { convertCellsToField } from "@/city-editor/generators/terrainField/cellsToField";
import { installNaturalTerrainField } from "@/city-editor/generators/terrainGeneration";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import {
  vectorHandoffSettings,
  vectorStandaloneSettings
} from "@/city-editor/generators/vector/generation/handoffSettings";
import { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import {
  DEFAULT_WALL_TOWER_SPACING_METERS,
  WALL_TOWER_SPACING_RANGE,
  wallTowerSpacingMeters
} from "@/city-editor/generators/wallTowerSpacing";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/renderers/castlePatterns";
import { type City3dMountOptions, mountCity3d } from "@/city-editor/renderers/cityView";
import { clearRenderDerivedCaches } from "@/city-editor/renderers/derivedCaches";
import type { GridOverlay } from "@/city-editor/renderers/overlays/editorOverlays";
import { SHIP_SPECS } from "@/city-editor/renderers/shipSpecifications";
import {
  readMaxPatchesPreference,
  readModelQualityPreference,
  readSimplificationPreferences,
  readTerrainSpacingPreference
} from "@/city-editor/services/browserPreferences";
import { beginEditorMount } from "@/city-editor/services/editorLifetime";
import { readForestViewPreferences } from "@/city-editor/services/forestViewPreferences";
import { type ImportedCityMap, pickCityMap } from "@/city-editor/services/io/cityEditorFile";
import { type CityEditorShare, readIncomingCity } from "@/city-editor/services/io/incomingCity";
import { decodeVectorShare } from "@/city-editor/services/io/vector/share";
import type {
  DisplayState,
  DocumentsState,
  GenerationState,
  InteractionState
} from "@/city-editor/state/editorSession";
import { createDocumentsState } from "@/city-editor/state/editorSession";
import type { FixedApproachProvider } from "@/city-editor/types/contracts/fixedApproachAdoption";
import type { GenerationDebugPreview } from "@/city-editor/types/contracts/generationDebug";
import type { IncomingOrigin } from "@/city-editor/types/contracts/incomingCity";
import type { InfillLane } from "@/city-editor/types/contracts/localInfill";
import type {
  CastleSettings,
  CityDocument,
  FeatureGroup,
  Id,
  LandmarkAsset,
  Point,
  Tool,
  WardKind
} from "@/city-editor/types/document";
import type { ContextMenuAction, RoutePaintKind, RouteStroke } from "@/city-editor/types/editor";
import type { EditorDocument } from "@/city-editor/types/editorDocument";
import type { GenerationSettings, GenerationStage } from "@/city-editor/types/generation";
import type { RenderSelection } from "@/city-editor/types/selection";
import type { TerrainTemplateId } from "@/city-editor/types/terrain";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorOptionText, editorText, setEditorPageMetadata } from "@/i18n/editorMessages";
import { changeLanguage } from "@/i18n/index";
import { buildBuildingControls } from "./buildingControls";
import { buildDocumentPanel } from "./documentPanel";
import { createEditorControls, div, text } from "./editorControls";
import { buildFacilityPanel } from "./facilityPanel";
import { buildGenerationPanel } from "./generationPanel";
import { generationSection, generationTabs, standaloneSettings } from "./generationWorkspace";
import {
  captureLanguageUi,
  EditorLanguageLifetime,
  mountLanguagePanel,
  restoreLanguageControls,
  restoreLanguageUi
} from "./languagePanel";
import { buildLedgerControls } from "./ledgerControls";
import { mountModelAuthorsPanel } from "./modelAuthorsPanel";
import { createModeSwitch, type EditorMode } from "./modeSwitch";
import { buildObjectControls } from "./objectControls";
import { mountOperationHelp } from "./operationHelp";
import { meshPerformanceCity, mountPerformancePanel } from "./performancePanel";
import { mountVectorCityEditor, type VectorEditorSession } from "./vector/VectorEditorPage";
import { buildWayControls } from "./wayControls";

const TOOLS: Array<[Tool, EditorMessageKey, string]> = [
  ["select", "cityEditor.messages.selectAndMove", "↖"],
  ["landmark", "cityEditor.messages.placeHistoricLandmark", "⌂"],
  ["object", "cityEditor.messages.placeObjects", "⚒"],
  ["building", "cityEditor.messages.placeBuilding", "▢"],
  ["way", "cityEditor.messages.drawWay", "∿"],
  ["zone", "cityEditor.messages.drawZone", "▨"],
  ["ship", "cityEditor.messages.placeShips", "⛵"],
  ["vertex", "cityEditor.messages.editVertices", "⌘"],
  ["road", "cityEditor.messages.drawRoad", "╱"],
  ["wall", "cityEditor.messages.drawWall", "▥"],
  ["river", "cityEditor.messages.drawRiver", "〰"],
  ["wardWall", "cityEditor.messages.drawCircularWardWall", "◯"],
  ["junction", "cityEditor.messages.cleanShortJunctions", "⌬"],
  ["face", "cityEditor.messages.editCell", "⬡"],
  ["elevation", "cityEditor.messages.editElevation", "▴"]
];

const PAINT_BRUSHES: Array<{ kind: WardKind | "sea" | "erase"; label: string }> = [
  { kind: "market", label: "💰" },
  { kind: "castle", label: "🏰" },
  { kind: "merchant", label: "⚖️" },
  { kind: "craftsmen", label: "🛠️" },
  { kind: "patriciate", label: "🏛️" },
  { kind: "harbor", label: "⚓" },
  { kind: "park", label: "🌳" },
  { kind: "cemetery", label: "🪦" },
  { kind: "farm", label: "🌾" },
  { kind: "empty", label: "󠁪󠁪 " },
  { kind: "erase", label: "🧹" },
  { kind: "sea", label: "🌊" }
];

export interface CityEditorOptions {
  /** Complete current water/support/passage contract; retained only in this editor session. */
  fixedApproachProvider?: FixedApproachProvider;
  initialDocument?: EditorDocument;
  /** Which editor a fresh open (no document, no retained session) shows; the page entry uses "meshless". */
  startMode?: EditorMode;
}

interface CityEditorLanguageSession {
  documents: DocumentsState;
  generation: GenerationState;
  display: DisplayState;
  interaction: InteractionState;
  ui: ReturnType<typeof captureLanguageUi>;
  lifetime: EditorLanguageLifetime;
  camera: import("@/city-editor/renderers/renderMetrics").City3dPerformanceSnapshot["camera"];
  cityModeGrid: { size: string; grid: DocumentsState["gridKind"]; hexSize: number; source: CityDocument } | undefined;
  stepStatus: string;
  failureSummary: { text: string; hidden: boolean; closeHidden: boolean };
  city3d?: ReturnType<typeof mountCity3d>;
}
const languageSessions = new WeakMap<HTMLElement, CityEditorLanguageSession>();
const meshModeSessions = new WeakMap<HTMLElement, CityEditorLanguageSession>();
const vectorModeSessions = new WeakMap<HTMLElement, VectorEditorSession>();
const editorLifetimes = new WeakMap<HTMLElement, EditorLanguageLifetime>();

/** Mode handoffs retain sessions; explicitly closing the editor releases them. */
function editorDisposer(root: HTMLElement, lifetime: EditorLanguageLifetime): () => void {
  return () => {
    if (editorLifetimes.get(root) !== lifetime) return;
    lifetime.dispose();
    languageSessions.delete(root);
    meshModeSessions.delete(root);
    vectorModeSessions.delete(root);
    editorLifetimes.delete(root);
  };
}

function mountVectorMode(root: HTMLElement, options: CityEditorOptions, session: VectorEditorSession): () => void {
  const lifetime = editorLifetimes.get(root) ?? new EditorLanguageLifetime();
  editorLifetimes.set(root, lifetime);
  vectorModeSessions.set(root, session);
  mountVectorCityEditor(root, session, {
    lifetime,
    fixedApproachProvider: options.fixedApproachProvider,
    openSharedLink() {
      mountCityEditorSession(root, { fixedApproachProvider: options.fixedApproachProvider });
    },
    returnToMesh() {
      const previous = meshModeSessions.get(root);
      if (previous) {
        languageSessions.set(root, previous);
        meshModeSessions.delete(root);
      }
      mountCityEditorSession(root, { fixedApproachProvider: options.fixedApproachProvider });
    },
    openMeshDocument(document) {
      meshModeSessions.delete(root);
      mountCityEditorSession(root, { fixedApproachProvider: options.fixedApproachProvider, initialDocument: document });
    }
  });
  return editorDisposer(root, lifetime);
}

export function mountCityEditor(root: HTMLElement, options: CityEditorOptions = {}): () => void {
  const previous = editorLifetimes.get(root);
  if (previous) editorDisposer(root, previous)();
  return mountCityEditorSession(root, options);
}

/** Only explicit UI handoffs share a session and its original dispose handle. */
function mountCityEditorSession(root: HTMLElement, options: CityEditorOptions): () => void {
  const initialDocument = options.initialDocument;
  if (!initialDocument && typeof location !== "undefined" && location.hash.startsWith("#vector.")) {
    const share = decodeVectorShare(location.hash);
    globalThis.history.replaceState(null, "", location.href.split("#")[0]);
    if (share?.mode === "document")
      return mountVectorMode(root, options, {
        history: new VectorDocumentHistory(share.document),
        sharedStage: share.stage
      });
    if (share?.mode === "recipe")
      return mountVectorMode(root, options, {
        history: new VectorDocumentHistory(share.recipe.input),
        sharedRecipe: share.recipe
      });
    return mountVectorMode(root, options, {
      history: new VectorDocumentHistory(createVectorDocument()),
      shareError: true
    });
  }
  if (initialDocument?.format === "fmg-vector-city")
    return mountVectorMode(root, options, { history: new VectorDocumentHistory(initialDocument) });
  const retainedLanguage = languageSessions.get(root);
  languageSessions.delete(root);
  const scope = beginEditorMount(root);
  scope.listen(window, "hashchange", () => {
    if (location.hash.startsWith("#vector."))
      mountCityEditorSession(root, { fixedApproachProvider: options.fixedApproachProvider });
  });
  const languageLifetime = retainedLanguage?.lifetime ?? editorLifetimes.get(root) ?? new EditorLanguageLifetime();
  editorLifetimes.set(root, languageLifetime);
  languageLifetime.attach(scope);
  root.dataset.documentFormat = "fmg-city-editor";
  scope.own(() => {
    delete root.dataset.documentFormat;
  });
  // A language rebuild hands the live 3D scene and derived caches to the next mount.
  let languageHandoff = false;
  let syncCity3d = (): void => {};
  let resetCity3dCamera = (): void => {};
  let editingController: ReturnType<typeof createEditingController> | undefined;
  function getEditingController() {
    if (!editingController)
      editingController = createEditingController({
        get scope() {
          return scope;
        },
        get documents() {
          return documents;
        },
        get refresh() {
          return refresh;
        },
        get generation() {
          return generation;
        },
        get showNotice() {
          return showNotice;
        },
        get clearGridEvo() {
          return clearGridEvo;
        },
        get rememberFailureGenerationState() {
          return rememberFailureGenerationState;
        },
        get rebuildEditorIndexes() {
          return rebuildEditorIndexes;
        },
        get stepStatus() {
          return stepStatus;
        },
        get display() {
          return display;
        },
        get size() {
          return size;
        },
        get syncStageUi() {
          return syncStageUi;
        },
        set syncStageUi(value) {
          syncStageUi = value;
        },
        get syncGenerateControls() {
          return syncGenerateControls;
        },
        get interaction() {
          return interaction;
        }
      });
    return editingController;
  }
  let spatialIndexController: ReturnType<typeof createSpatialIndexController> | undefined;
  function getSpatialIndexController() {
    if (!spatialIndexController)
      spatialIndexController = createSpatialIndexController({
        get edgeIdsByVertex() {
          return edgeIdsByVertex;
        },
        set edgeIdsByVertex(value) {
          edgeIdsByVertex = value;
        },
        get documents() {
          return documents;
        },
        get routeEdgesByGroup() {
          return routeEdgesByGroup;
        },
        set routeEdgesByGroup(value) {
          routeEdgesByGroup = value;
        },
        get routeGroupsByEdge() {
          return routeGroupsByEdge;
        },
        set routeGroupsByEdge(value) {
          routeGroupsByEdge = value;
        },
        get faceBucketSize() {
          return faceBucketSize;
        },
        set faceBucketSize(value) {
          faceBucketSize = value;
        },
        get faceBuckets() {
          return faceBuckets;
        },
        set faceBuckets(value) {
          faceBuckets = value;
        },
        get vertexBuckets() {
          return vertexBuckets;
        },
        set vertexBuckets(value) {
          vertexBuckets = value;
        }
      });
    return spatialIndexController;
  }
  function panelEventContext() {
    return {
      get scope() {
        return scope;
      },
      get landmarkSelect() {
        return landmarkSelect;
      },
      get interaction() {
        return interaction;
      },
      get refresh() {
        return refresh;
      },
      get landmarkAngle() {
        return landmarkAngle;
      },
      get updateLandmarkPreview() {
        return updateLandmarkPreview;
      },
      get landmarkFile() {
        return landmarkFile;
      },
      get documents() {
        return documents;
      },
      get commit() {
        return commit;
      },
      get showNotice() {
        return showNotice;
      },
      get shipSelect() {
        return shipSelect;
      },
      get shipSizeInput() {
        return shipSizeInput;
      },
      get updateShipPreview() {
        return updateShipPreview;
      },
      get updateBuildingPreview() {
        return updateBuildingPreview;
      },
      get shipAngle() {
        return shipAngle;
      },
      get hexSizeInput() {
        return hexSizeInput;
      },
      get hexSizeValue() {
        return hexSizeValue;
      },
      get gridKindSelect() {
        return gridKindSelect;
      },
      get syncGridKindUi() {
        return syncGridKindUi;
      },
      get showLabelsInput() {
        return showLabelsInput;
      },
      get display() {
        return display;
      },
      get redrawMap() {
        return redrawMap;
      },
      get brushSizeInput() {
        return brushSizeInput;
      },
      get brushSizeValue() {
        return brushSizeValue;
      },
      get brushSizeText() {
        return brushSizeText;
      },
      get updateWardBrushPreview() {
        return updateWardBrushPreview;
      },
      get eraseTargetInput() {
        return eraseTargetInput;
      },
      get junctionMaxGapInput() {
        return junctionMaxGapInput;
      },
      get junctionMaxGapValue() {
        return junctionMaxGapValue;
      },
      get refreshJunctionGapScale() {
        return refreshJunctionGapScale;
      },
      get gridEvoSlider() {
        return gridEvoSlider;
      },
      get generation() {
        return generation;
      },
      get syncGridEvoUi() {
        return syncGridEvoUi;
      },
      get currentBuildingPatternSelect() {
        return currentBuildingPatternSelect;
      },
      get syncGenerateControls() {
        return syncGenerateControls;
      },
      get historicalPeriodSelect() {
        return historicalPeriodSelect;
      },
      get layoutSelect() {
        return layoutSelect;
      },
      get buildingPatternSelect() {
        return buildingPatternSelect;
      },
      get coastSelect() {
        return coastSelect;
      },
      get seaWallSelect() {
        return seaWallSelect;
      },
      get wallMaterialSelect() {
        return wallMaterialSelect;
      },
      get riversSelect() {
        return riversSelect;
      },
      get riverPlacementSelect() {
        return riverPlacementSelect;
      },
      get stageSlider() {
        return stageSlider;
      },
      get setStageStep() {
        return setStageStep;
      },
      get urbanNPatchesInput() {
        return urbanNPatchesInput;
      },
      get urbanCoreModeSelect() {
        return urbanCoreModeSelect;
      },
      get rerunLastStage() {
        return rerunLastStage;
      },
      get walledShareInput() {
        return walledShareInput;
      },
      get townWallBuildOrderSelect() {
        return townWallBuildOrderSelect;
      },
      get syncStageUi() {
        return syncStageUi;
      },
      set syncStageUi(value) {
        syncStageUi = value;
      },
      get townWallRingsSelect() {
        return townWallRingsSelect;
      },
      get inferredHistoryWalls() {
        return inferredHistoryWalls;
      },
      get farNodeSelect() {
        return farNodeSelect;
      },
      get syncBearingsRow() {
        return syncBearingsRow;
      },
      get bearingsInput() {
        return bearingsInput;
      },
      get renderQualitySelect() {
        return renderQualitySelect;
      },
      get seedInput() {
        return seedInput;
      },
      get runCompleteGeneration() {
        return runCompleteGeneration;
      },
      get map() {
        return map;
      },
      get importMapFile() {
        return importMapFile;
      },
      get hideWardBrushPreview() {
        return hideWardBrushPreview;
      },
      get hideCircularWallPreview() {
        return hideCircularWallPreview;
      },
      get finishDrag() {
        return finishDrag;
      },
      get scheduleRedraw() {
        return scheduleRedraw;
      },
      get updateViewport() {
        return updateViewport;
      },
      get updateCircularWallPreview() {
        return updateCircularWallPreview;
      },
      get refreshScaleBar() {
        return refreshScaleBar;
      }
    };
  }

  let mapDisplayController: ReturnType<typeof createMapDisplayController> | undefined;
  function getMapDisplayController() {
    if (!mapDisplayController)
      mapDisplayController = createMapDisplayController({
        get syncCity3d() {
          return syncCity3d;
        },
        get scope() {
          return scope;
        },
        get documents() {
          return documents;
        },
        get landmarkSelect() {
          return landmarkSelect;
        },
        get interaction() {
          return interaction;
        },
        get landmarkControls() {
          return landmarkControls;
        },
        get objectControls() {
          return objectControls;
        },
        get buildingControls() {
          return buildingUi.controls;
        },
        get buildingStatus() {
          return buildingUi.status;
        },
        get syncBuildingFacing() {
          return buildingUi.syncFacing;
        },
        get syncBuildingModel() {
          return buildingUi.syncFromInteraction;
        },
        get wayControls() {
          return wayUi.controls;
        },
        get wayStatus() {
          return wayUi.status;
        },
        get syncWayList() {
          return () => wayUi.sync(documents.documentState.terrain?.ways ?? []);
        },
        get ledgerControls() {
          return ledgerUi.controls;
        },
        get ledgerStatus() {
          return ledgerUi.status;
        },
        get syncLedgerList() {
          return () =>
            ledgerUi.sync(
              interaction.tool,
              (documents.documentState.terrain?.features ?? []).filter(
                (feature): feature is import("@/city-editor/types/terrain").TerrainRiverCorridor =>
                  feature.kind === "riverCorridor"
              ),
              documents.documentState.freeform?.zones ?? []
            );
        },
        get shipControls() {
          return shipControls;
        },
        get elevationControls() {
          return elevationControls;
        },
        get currentBuildingPatternSelect() {
          return currentBuildingPatternSelect;
        },
        get historicalPeriodSelect() {
          return historicalPeriodSelect;
        },
        get walledShareInput() {
          return walledShareInput;
        },
        get inferredHistoryWalls() {
          return inferredHistoryWalls;
        },
        get map() {
          return map;
        },
        get toolButtons() {
          return toolButtons;
        },
        get undoButton() {
          return undoButton;
        },
        get redoButton() {
          return redoButton;
        },
        get blockMeshInput() {
          return blockMeshInput;
        },
        get display() {
          return display;
        },
        get gridLinesInput() {
          return gridLinesInput;
        },
        get paintButtons() {
          return paintButtons;
        },
        get brushSizeInput() {
          return brushSizeInput;
        },
        get brushSizeLabel() {
          return brushSizeLabel;
        },
        get brushSizeValue() {
          return brushSizeValue;
        },
        get brushSizeText() {
          return brushSizeText;
        },
        get junctionMaxGapInput() {
          return junctionMaxGapInput;
        },
        get junctionMaxGapLabel() {
          return junctionMaxGapLabel;
        },
        get junctionMaxGapValue() {
          return junctionMaxGapValue;
        },
        get hideWardBrushPreview() {
          return hideWardBrushPreview;
        },
        get updateWardBrushPreview() {
          return updateWardBrushPreview;
        },
        get hideCircularWallPreview() {
          return hideCircularWallPreview;
        },
        get updateCircularWallPreview() {
          return updateCircularWallPreview;
        },
        get renderInspector() {
          return renderInspector;
        },
        get renderGroups() {
          return renderGroups;
        },
        get renderHistory() {
          return renderHistory;
        },
        get status() {
          return status;
        },
        get redrawHandle() {
          return redrawHandle;
        },
        set redrawHandle(value) {
          redrawHandle = value;
        },
        get updateMeasureOverlay() {
          return updateMeasureOverlay;
        },
        get generation() {
          return generation;
        },
        get failureDebugSummary() {
          return failureDebugSummary;
        },
        get closeFailurePreview() {
          return closeFailurePreview;
        },
        get housingSummary() {
          return housingSummary;
        },
        get faceElementsById() {
          return faceElementsById;
        },
        set faceElementsById(value) {
          faceElementsById = value;
        },
        get wardLandmarksGroup() {
          return wardLandmarksGroup;
        },
        set wardLandmarksGroup(value) {
          wardLandmarksGroup = value;
        },
        get wardLandmarkElementsById() {
          return wardLandmarkElementsById;
        },
        set wardLandmarkElementsById(value) {
          wardLandmarkElementsById = value;
        },
        get documentForOutput() {
          return documentForOutput;
        },
        get gridOverlayForRender() {
          return gridOverlayForRender;
        },
        get root() {
          return root;
        },
        get renderQualitySelect() {
          return renderQualitySelect;
        },
        get elevationTintInput() {
          return elevationTintInput;
        },
        get vacantTreesInput() {
          return vacantTreesInput;
        },
        get farmlandSystemSelect() {
          return farmlandSystemSelect;
        },
        get farmlandYearInput() {
          return farmlandYearInput;
        },
        get farmlandModeSelect() {
          return farmlandModeSelect;
        },
        get farmlandRangeSelect() {
          return farmlandRangeSelect;
        },
        get farmlandDirectionSelect() {
          return farmlandDirectionSelect;
        },
        get farmlandCoverageInput() {
          return farmlandCoverageInput;
        },
        get farmlandSummary() {
          return farmlandSummary;
        },
        get regenerateFarmlandButton() {
          return regenerateFarmlandButton;
        },
        get generateVacantTreesButton() {
          return generateVacantTreesButton;
        },
        get coreLayerInput() {
          return coreLayerInput;
        },
        get regionalLayerInput() {
          return regionalLayerInput;
        },
        get scaleLine() {
          return scaleLine;
        },
        get scaleLabel() {
          return scaleLabel;
        },
        get junctionGapLine() {
          return junctionGapLine;
        },
        get junctionGapLength() {
          return junctionGapLength;
        }
      });
    return mapDisplayController;
  }
  const documents = createDocumentsState(previous => {
    if (previous) clearRenderDerivedCaches(previous);
    documents.lastOutputDocInput = null;
    documents.lastOutputDocResult = null;
    scope.invalidate("import");
    if (!generation.acceptingResult) generation.generationJob?.cancel();
  });
  const interaction = {} as InteractionState;
  const generation = { acceptingResult: false } as GenerationState;
  const display = {} as DisplayState;
  const controls = createEditorControls(scope);
  let inspectorController: ReturnType<typeof createInspectorController> | undefined;
  function getInspectorController() {
    if (!inspectorController)
      inspectorController = createInspectorController({
        controls,
        get scope() {
          return scope;
        },
        get commit() {
          return commit;
        },
        get runContextAction() {
          return runContextAction;
        },
        get showNotice() {
          return showNotice;
        },
        get showContextMenuAt() {
          return showContextMenuAt;
        },
        get inspector() {
          return inspector;
        },
        get applySelection() {
          return applySelection;
        },
        get preservedLandmarkLanes() {
          return preservedLandmarkLanes;
        },
        get refresh() {
          return refresh;
        },
        documents,
        interaction
      });
    return inspectorController;
  }
  let historyController: ReturnType<typeof createHistoryController> | undefined;
  function getHistoryController() {
    if (!historyController)
      historyController = createHistoryController({
        controls,
        get historyListEl() {
          return historyListEl;
        },
        set historyListEl(value) {
          historyListEl = value;
        },
        get historyRows() {
          return historyRows;
        },
        set historyRows(value) {
          historyRows = value;
        },
        get scope() {
          return scope;
        },
        get historyPanel() {
          return historyPanel;
        },
        get historyClearButton() {
          return historyClearButton;
        },
        set historyClearButton(value) {
          historyClearButton = value;
        },
        get rememberGenerationState() {
          return rememberGenerationState;
        },
        get showNotice() {
          return showNotice;
        },
        get refreshUiOnly() {
          return refreshUiOnly;
        },
        get historySummaryEl() {
          return historySummaryEl;
        },
        set historySummaryEl(value) {
          historySummaryEl = value;
        },
        get restore() {
          return restore;
        },
        documents
      });
    return historyController;
  }
  let layersController: ReturnType<typeof createLayersController> | undefined;
  function getLayersController() {
    if (!layersController)
      layersController = createLayersController({
        controls,
        get scope() {
          return scope;
        },
        get groups() {
          return groups;
        },
        get refresh() {
          return refresh;
        },
        get commit() {
          return commit;
        },
        get showNotice() {
          return showNotice;
        },
        documents,
        interaction
      });
    return layersController;
  }
  let generationController: ReturnType<typeof createGenerationController> | undefined;
  function getGenerationController() {
    if (!generationController)
      generationController = createGenerationController({
        root,
        resetCity3dCamera: () => resetCity3dCamera(),
        get scope() {
          return scope;
        },
        get rememberGenerationState() {
          return rememberGenerationState;
        },
        get clearFailurePreview() {
          return clearFailurePreview;
        },
        get generationLog() {
          return generationLog;
        },
        get generationProgress() {
          return generationProgress;
        },
        get failureDebugInput() {
          return failureDebugInput;
        },
        get cancelGeneration() {
          return cancelGeneration;
        },
        get appendGenerationException() {
          return appendGenerationException;
        },
        get size() {
          return size;
        },
        get showFailurePreview() {
          return showFailurePreview;
        },
        get showNotice() {
          return showNotice;
        },
        get documentForOutput() {
          return documentForOutput;
        },
        get stepStatus() {
          return stepStatus;
        },
        get syncStageUi() {
          return syncStageUi;
        },
        set syncStageUi(value) {
          syncStageUi = value;
        },
        get rebuildEditorIndexes() {
          return rebuildEditorIndexes;
        },
        get refresh() {
          return refresh;
        },
        get wallFallbackNotice() {
          return wallFallbackNotice;
        },
        get redrawMap() {
          return redrawMap;
        },
        get seedInput() {
          return seedInput;
        },
        get syncSkeletonControls() {
          return syncSkeletonControls;
        },
        get moatInputs() {
          return moatInputs;
        },
        get castleInputs() {
          return castleInputs;
        },
        get buildingPatternSelect() {
          return buildingPatternSelect;
        },
        get layoutSelect() {
          return layoutSelect;
        },
        get coastSelect() {
          return coastSelect;
        },
        get seaWallSelect() {
          return seaWallSelect;
        },
        get wallMaterialSelect() {
          return wallMaterialSelect;
        },
        get riversSelect() {
          return riversSelect;
        },
        get riverPlacementSelect() {
          return riverPlacementSelect;
        },
        get reliefInput() {
          return reliefInput;
        },
        get featureInputs() {
          return featureInputs;
        },
        get urbanCoreModeSelect() {
          return urbanCoreModeSelect;
        },
        get urbanNPatchesInput() {
          return urbanNPatchesInput;
        },
        get walledShareInput() {
          return walledShareInput;
        },
        get townWallRingsSelect() {
          return townWallRingsSelect;
        },
        get townWallRingsValue() {
          return townWallRingsValue;
        },
        get townWallBuildOrderSelect() {
          return townWallBuildOrderSelect;
        },
        get avoidSeaInput() {
          return avoidSeaInput;
        },
        get farNodeSelect() {
          return farNodeSelect;
        },
        get bearingsInput() {
          return bearingsInput;
        },
        get bearingsLabel() {
          return bearingsLabel;
        },
        get importedBox() {
          return importedBox;
        },
        get synthControls() {
          return synthControls;
        },
        get importedText() {
          return importedText;
        },
        documents,
        interaction,
        generation,
        display
      });
    return generationController;
  }
  let generationPlaybackController: ReturnType<typeof createGenerationPlaybackController> | undefined;
  function getGenerationPlaybackController() {
    if (!generationPlaybackController)
      generationPlaybackController = createGenerationPlaybackController({
        get stepStatus() {
          return stepStatus;
        },
        get clearGridEvo() {
          return clearGridEvo;
        },
        get rebuildEditorIndexes() {
          return rebuildEditorIndexes;
        },
        get failureDebugSummary() {
          return failureDebugSummary;
        },
        get closeFailurePreview() {
          return closeFailurePreview;
        },
        get refresh() {
          return refresh;
        },
        get redrawMap() {
          return redrawMap;
        },
        get generationLog() {
          return generationLog;
        },
        documents,
        interaction,
        generation,
        display
      });
    return generationPlaybackController;
  }
  let documentIOController: ReturnType<typeof createDocumentIOController> | undefined;
  function getDocumentIOController() {
    if (!documentIOController)
      documentIOController = createDocumentIOController({
        openVectorDocument,
        get fixedApproachProvider() {
          return fixedApproachProvider;
        },
        get scope() {
          return scope;
        },
        get showNotice() {
          return showNotice;
        },
        get generationLog() {
          return generationLog;
        },
        get rebuildEditorIndexes() {
          return rebuildEditorIndexes;
        },
        get stepStatus() {
          return stepStatus;
        },
        get syncGenerateControls() {
          return syncGenerateControls;
        },
        get clearGridEvo() {
          return clearGridEvo;
        },
        get size() {
          return size;
        },
        get syncGridParamControls() {
          return syncGridParamControls;
        },
        get gridKindSelect() {
          return gridKindSelect;
        },
        get hexSizeInput() {
          return hexSizeInput;
        },
        get hexSizeValue() {
          return hexSizeValue;
        },
        get syncGridKindUi() {
          return syncGridKindUi;
        },
        get failureDebugInput() {
          return failureDebugInput;
        },
        get runCompleteGeneration() {
          return runCompleteGeneration;
        },
        get runGenerationStage() {
          return runGenerationStage;
        },
        get syncStageUi() {
          return syncStageUi;
        },
        documents,
        interaction,
        generation,
        display
      });
    return documentIOController;
  }
  let gridPreviewController: ReturnType<typeof createGridPreviewController> | undefined;
  function getGridPreviewController() {
    if (!gridPreviewController)
      gridPreviewController = createGridPreviewController({
        get showNotice() {
          return showNotice;
        },
        get redrawMap() {
          return redrawMap;
        },
        get gridEvoSlider() {
          return gridEvoSlider;
        },
        get gridEvoFirstButton() {
          return gridEvoFirstButton;
        },
        get gridEvoPrevButton() {
          return gridEvoPrevButton;
        },
        get gridEvoNextButton() {
          return gridEvoNextButton;
        },
        get gridEvoLastButton() {
          return gridEvoLastButton;
        },
        get gridEvoAdoptButton() {
          return gridEvoAdoptButton;
        },
        get gridEvoLabel() {
          return gridEvoLabel;
        },
        get stepStatus() {
          return stepStatus;
        },
        get rebuildEditorIndexes() {
          return rebuildEditorIndexes;
        },
        get refresh() {
          return refresh;
        },
        documents,
        interaction,
        generation,
        display
      });
    return gridPreviewController;
  }
  let brushesController: ReturnType<typeof createBrushesController> | undefined;
  function getBrushesController() {
    if (!brushesController)
      brushesController = createBrushesController({
        get faceAtPoint() {
          return faceAtPoint;
        },
        get faceBucketSize() {
          return faceBucketSize;
        },
        set faceBucketSize(value) {
          faceBucketSize = value;
        },
        get faceBuckets() {
          return faceBuckets;
        },
        set faceBuckets(value) {
          faceBuckets = value;
        },
        get map() {
          return map;
        },
        get patchFaceRender() {
          return patchFaceRender;
        },
        get scheduleRedraw() {
          return scheduleRedraw;
        },
        get syncCity3d() {
          return syncCity3d;
        },
        get canvas() {
          return canvas;
        },
        get wardBrushPreview() {
          return wardBrushPreview;
        },
        get circularWallCenter() {
          return circularWallCenter;
        },
        get circularWallPreview() {
          return circularWallPreview;
        },
        get localPoint() {
          return localPoint;
        },
        documents,
        interaction,
        display
      });
    return brushesController;
  }
  let routesController: ReturnType<typeof createRoutesController> | undefined;
  function getRoutesController() {
    if (!routesController)
      routesController = createRoutesController({
        get commit() {
          return commit;
        },
        get scheduleRedraw() {
          return scheduleRedraw;
        },
        get rememberFailureGenerationState() {
          return rememberFailureGenerationState;
        },
        get rebuildEditorIndexes() {
          return rebuildEditorIndexes;
        },
        get edgeIdsByVertex() {
          return edgeIdsByVertex;
        },
        set edgeIdsByVertex(value) {
          edgeIdsByVertex = value;
        },
        get map() {
          return map;
        },
        get routeGroupsByEdge() {
          return routeGroupsByEdge;
        },
        set routeGroupsByEdge(value) {
          routeGroupsByEdge = value;
        },
        get routeEdgesByGroup() {
          return routeEdgesByGroup;
        },
        set routeEdgesByGroup(value) {
          routeEdgesByGroup = value;
        },
        documents,
        interaction,
        display
      });
    return routesController;
  }
  let selectionController: ReturnType<typeof createSelectionController> | undefined;
  function getSelectionController() {
    if (!selectionController)
      selectionController = createSelectionController({
        get map() {
          return map;
        },
        get faceBucketSize() {
          return faceBucketSize;
        },
        set faceBucketSize(value) {
          faceBucketSize = value;
        },
        get vertexBuckets() {
          return vertexBuckets;
        },
        set vertexBuckets(value) {
          vertexBuckets = value;
        },
        get edgeIdsByVertex() {
          return edgeIdsByVertex;
        },
        set edgeIdsByVertex(value) {
          edgeIdsByVertex = value;
        },
        get faceBuckets() {
          return faceBuckets;
        },
        set faceBuckets(value) {
          faceBuckets = value;
        },
        get routeAtEvent() {
          return routeAtEvent;
        },
        get updateHoverOverlay() {
          return updateHoverOverlay;
        },
        get patchSelectionRender() {
          return patchSelectionRender;
        },
        get redrawMap() {
          return redrawMap;
        },
        get refreshUiOnly() {
          return refreshUiOnly;
        },
        documents,
        interaction,
        display
      });
    return selectionController;
  }
  let contextMenuController: ReturnType<typeof createContextMenuController> | undefined;
  function getContextMenuController() {
    if (!contextMenuController)
      contextMenuController = createContextMenuController({
        controls,
        get commit() {
          return commit;
        },
        get showNotice() {
          return showNotice;
        },
        get scope() {
          return scope;
        },
        get contextMenu() {
          return contextMenu;
        },
        get updateHoverOverlay() {
          return updateHoverOverlay;
        },
        get map() {
          return map;
        },
        interaction,
        display
      });
    return contextMenuController;
  }
  const {
    floatingWindow,
    makeButton,
    makeIconButton,
    numberInput,
    rangeInput,
    checkbox,
    toggleLabel,
    select,
    label,
    divider
  } = controls;
  if (!retainedLanguage) {
    clearGenerationPreviewCache();
    clearRenderDerivedCaches();
  }
  const fixedApproachProvider = options.fixedApproachProvider ?? cityFixedApproachProvider;
  documents.lastOutputDocInput = null;
  documents.lastOutputDocProvider = null;
  documents.lastOutputDocResult = null;

  function documentForOutput(current: CityDocument): CityDocument {
    if (!fixedApproachProvider || current.fixedCrossingApproaches === undefined) return current;
    if (
      current === documents.lastOutputDocInput &&
      fixedApproachProvider === documents.lastOutputDocProvider &&
      documents.lastOutputDocResult
    ) {
      return documents.lastOutputDocResult;
    }
    const checked = restoreFixedCrossingApproaches(current, fixedApproachProvider);
    // Discard any previous object authorization when the current contract fails.
    const result = "document" in checked ? checked.document : clone(current);
    documents.lastOutputDocInput = current;
    documents.lastOutputDocProvider = fixedApproachProvider;
    documents.lastOutputDocResult = result;
    return result;
  }
  documents.gridSeed = randomSeed();
  documents.documentState = initialDocument
    ? clone(initialDocument)
    : createGridDocument({
        size: DEFAULT_CITY_SIZE,
        grid: DEFAULT_GRID_KIND,
        seed: documents.gridSeed
      });
  documents.gridKind = DEFAULT_GRID_KIND;
  /** Fitted hamlet import: the scale bar's cell length follows the mesh, not 50 m. */
  documents.measureTownCells = false;
  documents.hexSizeMeters = DEFAULT_HEX_SIZE_METERS;
  documents.history = new DocumentHistory(
    documents.documentState,
    editorText("cityEditor.messages.initialState"),
    undefined,
    fixedApproachProvider
  );
  // An imported MFCG SVG backdrop can be a multi-megabyte data URL. Keep it out
  // of `documentState` so it is never cloned into a history snapshot or an
  // undo/redo step; it is re-attached only for export and passed to the
  // renderer separately.
  documents.referenceImage = null;
  interaction.tool = "select";
  interaction.landmarkAssetId = "";
  interaction.landmarkRotationDegrees = 0;
  interaction.landmarkHoverPoint = null;
  interaction.objectType = "trebuchet";
  interaction.objectScale = 1;
  interaction.objectAngleDegrees = 0;
  interaction.buildingModelId = "house:mediterranean";
  interaction.buildingQuality = undefined;
  interaction.buildingPalette = undefined;
  interaction.buildingFacingDegrees = 0;
  interaction.buildingHoverPoint = null;
  interaction.buildingAnchor = null;
  interaction.buildingGesture = "move";
  interaction.buildingShift = false;
  interaction.buildingCtrl = false;
  interaction.buildingFine = false;
  interaction.buildingEditId = null;
  interaction.wayProfile = "stepped";
  interaction.waySurface = "dirt";
  interaction.wayGrade = "cart";
  interaction.wayWidthMeters = 2;
  interaction.wayPoints = [];
  interaction.wayHoverPoint = null;
  interaction.riverWidthMeters = 8;
  interaction.zoneKind = "park";
  interaction.ledgerPoints = [];
  interaction.ledgerHover = null;
  interaction.shipType = "small";
  interaction.shipSizeMeters = SHIP_SPECS.small.defaultSizeMeters;
  interaction.shipAngleDegrees = 0;
  interaction.shipHoverPoint = null;

  interaction.shipDrag = null;
  interaction.shipDragBefore = null;
  interaction.landmarkLaneSource = null;
  interaction.landmarkLanes = [];
  interaction.selection = { faceId: null, edgeId: null, vertexId: null, groupId: null, inspectedId: null };
  interaction.inspectedInfo = null;
  interaction.activeGroupId = null;
  interaction.dragBefore = null;
  interaction.dragMergeCandidateId = null;
  interaction.isVertexDragging = false;
  interaction.isWardPainting = false;
  interaction.wardPaintChanged = false;
  interaction.edgePaintChanged = false;
  interaction.paintedWardFaceIds = new Set<Id>();
  interaction.paintedEdgeIds = new Set<Id>();
  interaction.isJunctionPainting = false;
  interaction.junctionPaintChanged = false;
  interaction.circularWallStroke = null;
  interaction.routeDrag = null;
  interaction.routeStroke = null;
  interaction.routePreview = null;
  interaction.routePreviewFaceId = null;
  interaction.isPanning = false;
  interaction.isSpacePressed = false;
  display.showSelectionLabels = false;
  interaction.wardBrush = "market";
  // Erase remains a Ward brush so it can use the same size and preview, but it
  // may also remove routes placed on mesh edges.
  interaction.eraseTarget = "both";
  // The brush is expressed in macro cells, so its size stays meaningful when
  // switching between city presets or changing the map scale.
  interaction.brushSizeCells = 1;
  interaction.elevationBrush = "raise";
  interaction.elevationPowerMeters = 2;
  interaction.elevationStampPoint = null;
  interaction.junctionMaxGapMeters = 8;
  interaction.wardBrushPointer = null;
  interaction.circularWallPointer = null;
  interaction.hasPanned = false;
  interaction.suppressNextClick = false;
  interaction.lastPanX = 0;
  interaction.lastPanY = 0;
  display.viewCenter = [0, 0];
  interaction.closeContextMenuOnPointerMove = false;
  display.notice = "";
  interaction.measureFrom = null;
  interaction.measureTo = null;
  /** The page opened a shared link or an FMG city: its settings are kept when the meshless editor opens. */
  let sharedSettings = false;
  generation.generateSettings = {
    ...defaultGenerationSettings(),
    buildingPattern: "medieval",
    // The generation under development is the default, so Generate city shows its state at once: population
    // facilities on burgage plots (docs/plan/ce-burgage-plot-fabric.md).
    facilityLayout: "population",
    plotFabric: "burgage-dense",
    townWallRings: "single"
  };
  // Shown in the Generate panel and encoded in a shareable `city-editor/#…`
  // link. Re-rolled by "🎲 新しい都市"; every stage regenerates THIS town so
  // ①→⑧ stay consistent with each other.
  generation.generateSeed = randomSeed();
  display.hideBuildings = false;
  /** Stage ⑬. Same document as ⑫; the town drawing omits intramural roads and block lanes. */
  display.hideStreetLines = false;
  // The complete-city stage; population facilities insert a stage before it.
  generation.currentStageStep = generationStages(generation.generateSettings).find(s => s.id === "buildings")!.step;
  let syncStageUi: (step: number) => void = () => {};
  documents.importedOrigin = null;
  generation.completeSource = null;
  generation.completeResult = null;
  generation.completeResultSettings = null;
  generation.generationHistory = new WeakMap<
    object,
    {
      source: CityDocument;
      result: CityDocument | null;
      resultSettings: string | null;
      settings: GenerationSettings;
      seed: string;
      stage: number;
      lastStage: number | null;
      activeStage: GenerationStage["id"] | null;
      stepIndex: number;
      stepStatus: string;
      coreHighlight: Set<Id> | null;
      overlayPaths: Point[][] | null;
      hideBuildings: boolean;
      hideStreetLines: boolean;
    }
  >();
  generation.generationJob = null;
  scope.own(() => {
    generation.generationJob?.cancel();
    generation.generationJob = null;
    if (!languageHandoff) {
      clearGenerationPreviewCache();
      clearRenderDerivedCaches();
    }
    generation.completeSource = null;
    generation.completeResult = null;
    documents.lastOutputDocInput = null;
    documents.lastOutputDocResult = null;
    documents.lastOutputDocProvider = null;
    documents.referenceImage = null;
    generation.gridEvoStages = null;
  });
  generation.generationSamples = [];
  generation.generationLogHover = { ids: [], seed: "" };
  generation.pendingFailurePreview = null;
  generation.failurePreview = null;
  generation.failureRenderContext = null;
  generation.failurePreviewHistoryIndex = null;
  const failureDebugInput = checkbox(false, checked => {
    if (!checked) clearFailurePreview();
  });
  failureDebugInput.setAttribute("aria-label", editorText("cityEditor.messages.debugShowGenerationFailurePreview"));
  const failureDebugSummary = document.createElement("div");
  failureDebugSummary.className = "ce-generation-debug-summary";
  failureDebugSummary.setAttribute("aria-live", "polite");
  failureDebugSummary.hidden = true;
  const closeFailurePreview = makeButton(editorText("cityEditor.messages.closeFailureHighlighting"), () =>
    clearFailurePreview()
  );
  closeFailurePreview.hidden = true;
  const generationProgress = document.createElement("output");
  generationProgress.className = "ce-generation-progress";
  generationProgress.setAttribute("aria-live", "polite");
  const cancelGeneration = makeButton(editorText("cityEditor.messages.cancelGeneration"), () =>
    generation.generationJob?.cancel()
  );
  cancelGeneration.hidden = true;
  // Keep the document and settings stable until the result is committed.
  for (const eventName of ["click", "pointerdown", "change", "input", "keydown"]) {
    scope.listen(
      root,
      eventName,
      event => {
        if (!generation.generationJob || event.target === cancelGeneration) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true
    );
  }

  display.showBlockMesh = false;
  display.showGridLines = false;
  generation.lastGeneratedStep = null;
  // Per-loop process scrub (towngen-comparison.md): ◀/▶ steps through
  // WHICHEVER of the generation processes was last activated (by pressing its stage
  // button, or by ◀/▶ itself), one loop iteration at a time. `stepIndex` is
  // -1 = nothing stepped yet, so the first ▶ press lands on iteration 0.
  // `urbanCoreHighlight` / `stepOverlayPaths` are transient render tints for
  // the two stages with nothing else on the document to show a partial result
  // (③'s `buildable` has no fill of its own; ①/② are a walk, not cells) —
  // cleared whenever a different stage becomes active.
  generation.activeStepStage = null;
  generation.stepIndex = -1;
  generation.urbanCoreHighlight = null;
  generation.stepOverlayPaths = null;
  // Document panel "Grid evolution" (Phase G1): the TownGeneratorTS-style
  // spiral-scatter → incremental-Voronoi → central-relax pipeline captured one
  // for-loop iteration at a time. `gridEvoStages` is a transient preview overlay
  // (not on the document) until "採用" adopts a stage's cells as the new mesh.
  generation.gridEvoParams = {
    ...DEFAULT_PATCH_PARAMS,
    maxPatches: readMaxPatchesPreference()
  };
  generation.gridEvoSeed = randomSeed();
  generation.gridEvoStages = null;
  generation.gridEvoIndex = 0;
  display.gridEvoLayers = { showCells: true, showDelaunay: false, showSites: true };
  display.halfView = documents.documentState.frame.extentMeters / 2;
  if (retainedLanguage) {
    Object.assign(documents, retainedLanguage.documents);
    Object.assign(generation, retainedLanguage.generation);
    Object.assign(display, retainedLanguage.display);
    Object.assign(interaction, retainedLanguage.interaction);
  }
  let routeEdgesByGroup = new Map<Id, Id[]>();
  let routeGroupsByEdge = new Map<Id, Id[]>();
  let edgeIdsByVertex = new Map<Id, Id[]>();
  let faceBuckets = new Map<string, Id[]>();
  let vertexBuckets = new Map<string, Id[]>();
  let faceBucketSize = documents.documentState.frame.blockSizeMeters * 2;
  // Coalesce the map redraws that fire on every pointermove (pan, vertex drag,
  // paint, route stroke) into one repaint per animation frame. A full
  // renderEditorSvg() pass rebuilds thousands of nodes on a Medium/Large grid.
  let redrawHandle = 0;
  // renderHistory() reuses these row nodes across calls instead of rebuilding
  // the whole list every edit (see renderHistory for why).
  let historyListEl: HTMLDivElement | null = null;
  let historySummaryEl: HTMLElement | null = null;
  let historyClearButton: HTMLButtonElement | null = null;
  let historyRows: HTMLButtonElement[] = [];
  // Rebuilt every full redrawMap() pass; patchFaceRender() uses these to
  // update one face's <path>/landmark in place after a ward/sea paint,
  // instead of a full renderEditorSvg() pass over the whole mesh.
  let faceElementsById = new Map<Id, SVGPathElement>();
  let wardLandmarkElementsById = new Map<Id, SVGGElement>();
  let wardLandmarksGroup: SVGGElement | null = null;

  const canvas = div("ce-canvas");
  canvas.append(
    createModeSwitch(scope, "mesh", () => {
      openVectorDocument();
    })
  );
  const map = div("ce-map");
  const wardBrushPreview = div("ce-ward-brush-preview");
  wardBrushPreview.hidden = true;
  const circularWallPreview = div("ce-wall-circle-preview");
  circularWallPreview.hidden = true;
  const circularWallCenter = div("ce-wall-center-marker");
  circularWallCenter.textContent = "+";
  circularWallCenter.hidden = true;
  canvas.appendChild(map);
  canvas.appendChild(wardBrushPreview);
  canvas.append(circularWallPreview, circularWallCenter);
  const toolbar = floatingWindow("ce-toolbar", editorText("cityEditor.messages.tools"));
  const documentPanel = floatingWindow("ce-document", editorText("cityEditor.messages.document"));
  const inspector = floatingWindow("ce-inspector", editorText("cityEditor.messages.inspector"));
  const groups = floatingWindow("ce-groups", editorText("cityEditor.messages.objects"));
  const historyPanel = floatingWindow("ce-history", editorText("cityEditor.messages.history"));
  const logPanel = floatingWindow("ce-generation-log", editorText("cityEditor.messages.generationLog"));
  const generationLog = generationLogPanel(logPanel.content, hoverGenerationLogObjects);
  const generatePanel = floatingWindow("ce-generate", editorText("cityEditor.messages.generate"));
  const status = document.createElement("output");
  status.className = "ce-status";
  const scaleBar = div("ce-scale-bar");
  const scaleLine = div("ce-scale-bar-line");
  const scaleLabel = document.createElement("output");
  scaleLabel.className = "ce-scale-bar-label";
  scaleBar.append(scaleLine, scaleLabel);
  const contextMenu = div("ce-context-menu");
  contextMenu.hidden = true;
  contextMenu.setAttribute("role", "menu");
  scope.replaceChildren(
    root,
    canvas,
    toolbar.root,
    documentPanel.root,
    inspector.root,
    groups.root,
    historyPanel.root,
    logPanel.root,
    generatePanel.root,
    status,
    scaleBar,
    contextMenu
  );
  bindPointerDown({
    get scope() {
      return scope;
    },
    get contextMenu() {
      return contextMenu;
    },
    get map() {
      return map;
    },
    get hideContextMenu() {
      return hideContextMenu;
    },
    get flushRedraw() {
      return flushRedraw;
    },
    get interaction() {
      return interaction;
    },
    get localPoint() {
      return localPoint;
    },
    get documents() {
      return documents;
    },
    get updateCircularWallPreview() {
      return updateCircularWallPreview;
    },
    get canPaintAtPoint() {
      return canPaintAtPoint;
    },
    get paintCellsAtPoint() {
      return paintCellsAtPoint;
    },
    get optimizeJunctionsAtPoint() {
      return optimizeJunctionsAtPoint;
    },
    get closestMeshEdgeId() {
      return closestMeshEdgeId;
    },
    get routeEndpointOnEdge() {
      return routeEndpointOnEdge;
    },
    get refresh() {
      return refresh;
    },
    get closestVertexId() {
      return closestVertexId;
    },
    get routeHitRadius() {
      return routeHitRadius;
    },
    get routeAtEvent() {
      return routeAtEvent;
    }
  });
  bindMapContext({
    get scope() {
      return scope;
    },
    get contextMenu() {
      return contextMenu;
    },
    get map() {
      return map;
    },
    get flushRedraw() {
      return flushRedraw;
    },
    get documents() {
      return documents;
    },
    get localPoint() {
      return localPoint;
    },
    get interaction() {
      return interaction;
    },
    get faceAtPoint() {
      return faceAtPoint;
    },
    get closestVertexId() {
      return closestVertexId;
    },
    get refresh() {
      return refresh;
    },
    get runContextAction() {
      return runContextAction;
    },
    get closestGroupEdgeId() {
      return closestGroupEdgeId;
    },
    get localPointAt() {
      return localPointAt;
    },
    get setDistanceFromHere() {
      return setDistanceFromHere;
    },
    get setDistanceToHere() {
      return setDistanceToHere;
    },
    get clearMeasurement() {
      return clearMeasurement;
    },
    get showContextMenu() {
      return showContextMenu;
    }
  });

  const toolButtons = new Map<Tool, HTMLButtonElement>();
  const toolGrid = div("ce-icon-row");
  for (const [id, labelKey, icon] of TOOLS) {
    const button = makeIconButton(icon, editorText(labelKey), () => {
      interaction.tool = id;
      if (id === "object") objectUi.sync();
      if (id !== "way") cancelWay(interaction);
      cancelLedger(interaction);
      if (id === "building") {
        interaction.buildingEditId = null;
        interaction.buildingGesture = "move";
        interaction.buildingShift = false;
      }
      if (id !== "select") {
        interaction.inspectedInfo = null;
        interaction.selection.inspectedId = null;
      } else {
        display.showBlockMesh = false;
      }
      refresh();
    });
    toolButtons.set(id, button);
    toolGrid.appendChild(button);
  }
  toolbar.content.appendChild(toolGrid);
  const facilityPanel = buildFacilityPanel({ scope, getDocument: () => documents.documentState, commit });
  toolbar.content.appendChild(facilityPanel.root);
  const landmarkControls = div("ce-landmark-controls");
  const landmarkSelect = document.createElement("select");
  bindPanelEvents(panelEventContext(), "landmarkSelect:change");
  landmarkSelect.setAttribute("aria-label", editorText("cityEditor.messages.historicLandmarkAsset"));

  const landmarkAngle = document.createElement("input");
  bindPanelEvents(panelEventContext(), "landmarkAngle:change");
  landmarkAngle.type = "number";
  landmarkAngle.min = "-180";
  landmarkAngle.max = "180";
  landmarkAngle.step = "15";
  landmarkAngle.value = "0";
  landmarkAngle.title = editorText("cityEditor.messages.landmarkRotationInDegrees");

  const landmarkFile = document.createElement("input");
  bindPanelEvents(panelEventContext(), "landmarkFile:change");
  landmarkFile.type = "file";
  landmarkFile.accept = ".json,application/json";
  landmarkFile.title = editorText("cityEditor.messages.importAReviewedLandmarkAssetJSON");

  landmarkControls.append(landmarkSelect, landmarkAngle, landmarkFile);
  toolbar.content.appendChild(landmarkControls);

  const shipControls = div("ce-ship-controls");
  const shipSelect = document.createElement("select");
  bindPanelEvents(panelEventContext(), "shipSelect:change");
  shipSelect.setAttribute("aria-label", editorText("cityEditor.messages.shipType"));
  for (const [key, spec] of Object.entries(SHIP_SPECS)) {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = `${spec.label}`;
    shipSelect.appendChild(opt);
  }
  shipSelect.value = interaction.shipType;

  const shipSizeInput = document.createElement("input");
  bindPanelEvents(panelEventContext(), "shipSizeInput:input");
  shipSizeInput.type = "number";
  shipSizeInput.min = "6";
  shipSizeInput.max = String(Math.max(...Object.values(SHIP_SPECS).map(spec => spec.maxSizeMeters)));
  shipSizeInput.step = "1";
  shipSizeInput.value = String(interaction.shipSizeMeters);
  shipSizeInput.title = editorText("cityEditor.messages.shipLengthInMetres");

  const shipAngle = document.createElement("input");
  bindPanelEvents(panelEventContext(), "shipAngle:input");
  shipAngle.type = "number";
  shipAngle.min = "-180";
  shipAngle.max = "180";
  shipAngle.step = "15";
  shipAngle.value = "0";
  shipAngle.title = editorText("cityEditor.messages.shipRotationInDegrees");

  shipControls.append(
    shipSelect,
    label(editorText("cityEditor.messages.lengthM"), shipSizeInput),
    label(editorText("cityEditor.messages.angle"), shipAngle)
  );
  toolbar.content.appendChild(shipControls);
  const objectUi = buildObjectControls(
    scope,
    interaction,
    () => {
      if (interaction.tool === "object") updateShipPreview();
    },
    () => documents.documentState.historicalPeriod ?? "ageOfExploration"
  );
  const objectControls = objectUi.controls;
  toolbar.content.appendChild(objectControls);
  const buildingUi = buildBuildingControls(scope, interaction, () => updateBuildingPreview());
  toolbar.content.appendChild(buildingUi.controls);
  const wayUi = buildWayControls(
    scope,
    interaction,
    () => updateWayPreview(),
    id => {
      commit(removeWay(documents.documentState, id), editorText("cityEditor.messages.wayDelete"));
    }
  );
  toolbar.content.appendChild(wayUi.controls);
  const ledgerUi = buildLedgerControls(
    scope,
    interaction,
    () => updateLedgerPreview(),
    id => commit(removeRiver(documents.documentState, id), editorText("cityEditor.messages.freeRiverDelete")),
    id => commit(removeZone(documents.documentState, id), editorText("cityEditor.messages.zoneDelete"))
  );
  toolbar.content.appendChild(ledgerUi.controls);

  const elevationControls = div("ce-elevation-controls");
  const elevationMode = select(["raise", "lower", "smooth"], interaction.elevationBrush);
  elevationMode.setAttribute("aria-label", editorText("cityEditor.messages.elevationBrush"));
  const elevationModeLabel = (value: string) =>
    editorText(
      value === "lower"
        ? "cityEditor.messages.elevationLower"
        : value === "smooth"
          ? "cityEditor.messages.elevationSmooth"
          : "cityEditor.messages.elevationRaise"
    );
  for (const option of elevationMode.options) option.textContent = elevationModeLabel(option.value);
  scope.listen(elevationMode, "change", () => {
    interaction.elevationBrush =
      elevationMode.value === "lower" || elevationMode.value === "smooth" ? elevationMode.value : "raise";
  });
  const elevationPower = numberInput(String(interaction.elevationPowerMeters), "0.1", "0.1");
  elevationPower.title = editorText("cityEditor.messages.elevationPower");
  scope.listen(elevationPower, "input", () => {
    const power = Number(elevationPower.value);
    if (Number.isFinite(power) && power >= 0.1) interaction.elevationPowerMeters = power;
  });
  elevationControls.hidden = true;
  elevationControls.append(elevationMode, label(editorText("cityEditor.messages.elevationPower"), elevationPower));
  toolbar.content.appendChild(elevationControls);

  const paintButtons = new Map<WardKind | "sea" | "erase", HTMLButtonElement>();
  const paintGrid = div("ce-icon-row");
  for (const { kind, label: paintLabel } of PAINT_BRUSHES) {
    const paintButton = makeButton(paintLabel, () => {
      interaction.inspectedInfo = null;
      interaction.selection.inspectedId = null;
      if (kind === "sea") interaction.tool = "sea";
      else {
        interaction.wardBrush = kind === "erase" ? null : kind;
        interaction.tool = "ward";
      }
      refresh();
    });
    paintButton.title =
      kind === "erase"
        ? editorText("cityEditor.messages.eraseWardAssignments")
        : editorText("cityEditor.messages.paintCells", { value0: editorOptionText(kind) });
    paintButton.className = "ce-icon-button";
    paintButtons.set(kind, paintButton);
    paintGrid.appendChild(paintButton);
  }
  const {
    size,
    gridKindSelect,
    hexSizeInput,
    hexSizeValue,
    hexSizeLabel,
    gridKindLabel,
    syncGridKindUi,
    sizeLabel,
    undoButton,
    redoButton,
    scaleInput,
    showLabelsInput,
    brushSizeInput,
    brushSizeValue,
    brushSizeLabel,
    eraseTargetInput,
    junctionMaxGapInput,
    junctionMaxGapValue,
    junctionGapLine,
    junctionGapLength,
    junctionMaxGapLabel,
    finishButton,
    smoothingModeInput,
    documentActions,
    syncMarketControls,
    syncGridParamControls,
    gridEvoSlider,
    gridEvoFirstButton,
    gridEvoPrevButton,
    gridEvoNextButton,
    gridEvoLastButton,
    gridEvoLabel,
    gridEvoAdoptButton,
    gridEvoControls
  } = buildDocumentPanel({
    get select() {
      return select;
    },
    get panelEventContext() {
      return panelEventContext;
    },
    get rangeInput() {
      return rangeInput;
    },
    get label() {
      return label;
    },
    get documents() {
      return documents;
    },
    get makeIconButton() {
      return makeIconButton;
    },
    get generation() {
      return generation;
    },
    get importedFrame() {
      return importedFrame;
    },
    get fixedApproachProvider() {
      return fixedApproachProvider;
    },
    get generationLog() {
      return generationLog;
    },
    get interaction() {
      return interaction;
    },
    get display() {
      return display;
    },
    get stepStatus() {
      return stepStatus;
    },
    get clearGridEvo() {
      return clearGridEvo;
    },
    get clearMeasurement() {
      return clearMeasurement;
    },
    get rebuildEditorIndexes() {
      return rebuildEditorIndexes;
    },
    get refresh() {
      return refresh;
    },
    get restore() {
      return restore;
    },
    get showNotice() {
      return showNotice;
    },
    get documentForOutput() {
      return documentForOutput;
    },
    get importDocument() {
      return importDocument;
    },
    get numberInput() {
      return numberInput;
    },
    get brushSizeText() {
      return brushSizeText;
    },
    get commit() {
      return commit;
    },
    get toolbar() {
      return toolbar;
    },
    get divider() {
      return divider;
    },
    get paintGrid() {
      return paintGrid;
    },
    get scope() {
      return scope;
    },
    get runGridEvo() {
      return runGridEvo;
    },
    get makeButton() {
      return makeButton;
    },
    get stepGridEvo() {
      return stepGridEvo;
    },
    get checkbox() {
      return checkbox;
    },
    get redrawMap() {
      return redrawMap;
    },
    get toggleLabel() {
      return toggleLabel;
    },
    get adoptGridEvo() {
      return adoptGridEvo;
    }
  });

  // Stages of "New city" that no drawing tool reproduces, applied to the live edits.
  const manualCompletionAction = (
    labelKey: EditorMessageKey,
    failureKey: EditorMessageKey,
    operation: () => CityDocument | null
  ): HTMLButtonElement =>
    makeButton(editorText(labelKey), () => {
      let next: CityDocument | null = null;
      try {
        next = operation();
      } catch (error) {
        console.error(error);
      }
      if (next) commit(next, editorText(labelKey));
      else showNotice(editorText(failureKey));
    });
  const selectedFaceId = () => interaction.selection.faceId ?? null;
  const placeCivic = (kind: CivicElementKind) => () => {
    const faceId = selectedFaceId();
    return faceId ? placeCivicElement(documents.documentState, faceId, kind) : null;
  };
  const manualSeed = () => documents.documentState.generationSeed ?? generation.generateSeed;
  const manualCompletionGrid = div("ce-manual-completion");
  manualCompletionGrid.append(
    manualCompletionAction(
      "cityEditor.manualCompletion.registerTown",
      "cityEditor.manualCompletion.registerTownFailed",
      () => registerTownFromWalls(documents.documentState)
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.castlePlan",
      "cityEditor.manualCompletion.castlePlanFailed",
      () => createCastlePlanFromCells(documents.documentState, selectedFaceId())
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.plaza",
      "cityEditor.manualCompletion.selectLandCell",
      placeCivic("plaza")
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.temple",
      "cityEditor.manualCompletion.selectLandCell",
      placeCivic("temple")
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.harbor",
      "cityEditor.manualCompletion.selectHarborCell",
      placeCivic("harbor")
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.finishGeometry",
      "cityEditor.manualCompletion.finishGeometryFailed",
      () => finishManualGeometry(documents.documentState, manualSeed())
    ),
    manualCompletionAction("cityEditor.manualCompletion.settle", "cityEditor.manualCompletion.settleFailed", () =>
      settleManualCity(documents.documentState, manualSeed(), {
        historicalPeriod: generation.generateSettings.historicalPeriod
      })
    ),
    makeButton(editorText("cityEditor.messages.generateFromEdits"), () => {
      getMapDisplayController().cancelFarmland();
      getGenerationController().generateFromEdits();
    })
  );
  for (const button of manualCompletionGrid.querySelectorAll("button")) button.title = button.textContent ?? "";
  toolbar.content.append(divider(), text(editorText("cityEditor.manualCompletion.title")), manualCompletionGrid);

  const {
    populationControls,
    biomeControls,
    appearanceControls,
    forestControls,
    currentBuildingPatternSelect,
    historicalPeriodSelect,
    skeletonControls,
    fortificationControls,
    wallShapeControls,
    settingFeedback,
    syncSkeletonControls,
    layoutSelect,
    buildingPatternSelect,
    coastSelect,
    seaWallSelect,
    wallMaterialSelect,
    riversSelect,
    riverPlacementSelect,
    reliefInput,
    featureInputs,
    featureGrid,
    stageContainer,
    stageSlider,
    setStageStep,
    urbanNPatchesInput,
    urbanCoreModeSelect,
    walledShareInput,
    inferredHistoryWalls,
    townWallRingsValue,
    townWallRingsSelect,
    townWallBuildOrderSelect,
    wallFallbackNotice,
    housingSummary,
    avoidSeaInput,
    farNodeSelect,
    bearingsInput,
    bearingsLabel,
    syncBearingsRow,
    stepStatus,
    stepRow,
    syncStepControls,
    blockMeshInput,
    gridLinesInput,
    coreLayerInput,
    regionalLayerInput,
    renderQualitySelect,
    meshToggleRow,
    importedBox,
    importedText,
    seedInput,
    seedLabel,
    copyLinkButton
  } = buildGenerationPanel({
    openVectorDocument,
    restoringSession: !!retainedLanguage,
    get select() {
      return select;
    },
    get syncCity3d() {
      return syncCity3d;
    },
    get documents() {
      return documents;
    },
    get panelEventContext() {
      return panelEventContext;
    },
    get documentPanel() {
      return documentPanel;
    },
    get sizeLabel() {
      return sizeLabel;
    },
    get gridKindLabel() {
      return gridKindLabel;
    },
    get hexSizeLabel() {
      return hexSizeLabel;
    },
    get documentActions() {
      return documentActions;
    },
    get label() {
      return label;
    },
    get scaleInput() {
      return scaleInput;
    },
    get smoothingModeInput() {
      return smoothingModeInput;
    },
    get divider() {
      return divider;
    },
    get gridEvoControls() {
      return gridEvoControls;
    },
    get syncGridEvoUi() {
      return syncGridEvoUi;
    },
    get generation() {
      return generation;
    },
    get checkbox() {
      return checkbox;
    },
    get toggleLabel() {
      return toggleLabel;
    },
    get makeIconButton() {
      return makeIconButton;
    },
    get syncStageUi() {
      return syncStageUi;
    },
    set syncStageUi(value) {
      syncStageUi = value;
    },
    get runGenerationStage() {
      return runGenerationStage;
    },
    get numberInput() {
      return numberInput;
    },
    get runStep() {
      return runStep;
    },
    get display() {
      return display;
    },
    get interaction() {
      return interaction;
    },
    get refresh() {
      return refresh;
    },
    get redrawMap() {
      return redrawMap;
    },
    get makeButton() {
      return makeButton;
    },
    get applyStandaloneSite() {
      return applyStandaloneSite;
    },
    get copyShareLink() {
      return copyShareLink;
    }
  });

  const moatInputs = new Map<"town" | "castle", HTMLInputElement>();
  for (const scope of ["town", "castle"] as const) {
    const input = checkbox(!!generation.generateSettings.moats?.[scope], checked => {
      generation.generateSettings.moats = { ...generation.generateSettings.moats, [scope]: checked };
      generation.completeResult = null;
      clearGenerationPreviewCache();
      runContextAction(() => {
        const next = structuredClone(documents.documentState);
        if (next.fabric?.generation)
          next.fabric.generation.settings.moats = { ...next.fabric.generation.settings.moats, [scope]: checked };
        for (const circuit of next.defenseCircuits ?? []) {
          if (circuit.scope === scope && !circuit.locked)
            circuit.moat = { enabled: checked, widthMeters: circuit.moat?.widthMeters ?? (scope === "town" ? 12 : 8) };
        }
        return next;
      }, editorOptionText("moat"));
    });
    input.className = `ce-moat-${scope}`;
    moatInputs.set(scope, input);
    const row = toggleLabel(
      scope === "town"
        ? editorText("cityEditor.messages.townWallOuterMoat")
        : editorText("cityEditor.messages.citadelOuterMoat"),
      input
    );
    row.classList.add("ce-moat-settings");
  }

  const castleControls = div("ce-castle-settings");
  const castleInputs = new Map<keyof CastleSettings, HTMLSelectElement | HTMLInputElement>();
  const castleChoices: Array<[keyof CastleSettings, string, string[]]> = [
    ["position", editorText("cityEditor.messages.castlePosition"), ["auto", "edge", "central"]],
    ["relationship", editorText("cityEditor.messages.relationshipToTownWalls"), ["auto", "integrated", "detached"]],
    ["form", editorText("cityEditor.messages.castleForm"), ["auto", "keep-bailey", "courtyard"]],
    ["size", editorText("cityEditor.messages.castleSize"), ["auto", "small", "standard", "large"]],
    ["style", editorText("cityEditor.messages.castleStyle"), ["auto", ...Object.keys(CASTLE_STYLE_PROFILES)]],
    ["ground", editorText("cityEditor.messages.castlePlatform"), ["auto", "natural", "cliff", "slope"]]
  ];
  for (const [key, title, choices] of castleChoices) {
    const input = select(
      choices,
      String(generation.generateSettings.castle?.[key] ?? DEFAULT_CASTLE_SETTINGS[key] ?? "auto")
    );
    const titles: Record<string, string> = {
      get auto() {
        return editorText("cityEditor.messages.automaticPeriodAndCulture");
      },
      get edge() {
        return editorText("cityEditor.messages.edgeOfTheCity");
      },
      get central() {
        return editorText("cityEditor.messages.cityCentre");
      },
      get integrated() {
        return editorText("cityEditor.messages.integratedWithTownWalls");
      },
      get detached() {
        return editorText("cityEditor.messages.detachedEnclosure");
      },
      "keep-bailey": editorText("cityEditor.messages.keepAndCourtyard"),
      get courtyard() {
        return editorText("cityEditor.messages.residenceAroundACourtyard");
      },
      get small() {
        return editorText("cityEditor.messages.smallShipSvg");
      },
      get standard() {
        return editorText("cityEditor.messages.standard");
      },
      get large() {
        return editorText("cityEditor.messages.largeShipSvg");
      },
      ...Object.fromEntries(Object.entries(CASTLE_STYLE_PROFILES).map(([k, p]) => [k, p.label])),
      ...(key === "ground"
        ? {
            auto: editorText("cityEditor.messages.castleGroundKeep"),
            natural: editorText("cityEditor.messages.castlePlatformNatural"),
            cliff: editorText("cityEditor.messages.castlePlatformCliff"),
            slope: editorText("cityEditor.messages.castlePlatformSlope")
          }
        : {})
    };
    for (const option of input.options) option.textContent = titles[option.value] ?? option.value;
    castleInputs.set(key, input);
    if (key === "style") {
      input.className = "ce-generate-castle-style";
      input.setAttribute("aria-label", title);
    }
    scope.listen(input, "change", () => {
      if (key === "style") {
        const style = input.value as NonNullable<CastleSettings["style"]>;
        generation.completeSource ??= clone(documents.documentState);
        rememberGenerationState();
        generation.generateSettings.castle = { ...generation.generateSettings.castle, style };
        generation.generateSettings.legacyCastles = false;
        clearGenerationPreviewCache();
        const next = withCastleStyle(documents.documentState, style);
        commit(next, editorText("cityEditor.messages.castleStyleChange"));
        if (documents.documentState === next) {
          generation.completeSource = withCastleStyle(generation.completeSource, style);
          generation.completeResult = next.appearance === "town" ? next : null;
          generation.completeResultSettings =
            next.appearance === "town" ? JSON.stringify(generation.generateSettings) : null;
          rememberGenerationState();
        }
        syncGenerateControls();
        return;
      }
      generation.generateSettings.castle = { ...generation.generateSettings.castle, [key]: input.value };
      // "auto" ground keeps whatever platform the edited castle had.
      if (key === "ground" && input.value === "auto") delete generation.generateSettings.castle.ground;
      if (
        generation.generateSettings.castle.position === "central" &&
        generation.generateSettings.castle.relationship === "integrated"
      )
        generation.generateSettings.castle.relationship = "detached";
      generation.generateSettings.legacyCastles = false;
      syncGenerateControls();
    });
    castleControls.append(label(title, input));
  }
  const riseInput = numberInput(
    String(generation.generateSettings.castle?.groundRiseMeters ?? DEFAULT_CASTLE_RISE_METERS),
    "0",
    "1"
  );
  castleInputs.set("groundRiseMeters", riseInput);
  scope.listen(riseInput, "change", () => {
    const rise = Number(riseInput.value);
    if (!(Number.isFinite(rise) && rise >= 0)) return;
    generation.generateSettings.castle = { ...generation.generateSettings.castle, groundRiseMeters: rise };
    syncGenerateControls();
  });
  castleControls.append(label(editorText("cityEditor.messages.castleGroundRise"), riseInput));
  // Terraces level the site's relief into flat steps; streets cross them as ramps or stairs.
  const terrainFieldSelect = select(
    ["off", "dome", "crag", "spur", "meander", "escarpment", "noise"],
    generation.generateSettings.terrainField?.template === "cells"
      ? "off"
      : (generation.generateSettings.terrainField?.template ?? "off")
  );
  terrainFieldSelect.className = "ce-terrain-field";
  const terrainFieldLabel = (value: string) =>
    editorText(
      value === "off"
        ? "cityEditor.messages.terrainFieldOff"
        : value === "dome"
          ? "cityEditor.messages.terrainFieldDome"
          : value === "crag"
            ? "cityEditor.messages.terrainFieldCrag"
            : value === "spur"
              ? "cityEditor.messages.terrainFieldSpur"
              : value === "meander"
                ? "cityEditor.messages.terrainFieldMeander"
                : value === "escarpment"
                  ? "cityEditor.messages.terrainFieldEscarpment"
                  : "cityEditor.messages.terrainFieldNoise"
    );
  for (const option of terrainFieldSelect.options) option.textContent = terrainFieldLabel(option.value);
  scope.listen(terrainFieldSelect, "change", () => {
    const template = terrainFieldSelect.value;
    if (template === "off") delete generation.generateSettings.terrainField;
    else {
      generation.generateSettings.terrainField = {
        template: template as TerrainTemplateId
      };
      generation.generateSettings.elevationPreset = "flat";
      const castle = generation.generateSettings.castle ?? {};
      generation.generateSettings.castle = {
        ...castle,
        ground: castle.ground ?? "cliff",
        groundRiseMeters: castle.groundRiseMeters ?? 0
      };
    }
    syncGenerateControls();
  });
  const convertCellsButton = makeButton(editorText("cityEditor.messages.convertCellElevations"), () => {
    const next = convertCellsToField(documents.documentState);
    if (!next) {
      showNotice(editorText("cityEditor.messages.buildingNeedsField"));
      return;
    }
    commit(next, editorText("cityEditor.messages.convertCellElevations"));
    generation.generateSettings.elevationPreset = "flat";
    delete generation.generateSettings.terrainField;
    syncGenerateControls();
  });
  convertCellsButton.className = "ce-convert-cells";
  const terraceSelect = select(["natural", "terraces"], generation.generateSettings.terraces ? "terraces" : "natural");
  for (const option of terraceSelect.options)
    option.textContent = editorText(
      option.value === "terraces" ? "cityEditor.messages.terracesOn" : "cityEditor.messages.terracesOff"
    );
  const terraceStepInput = numberInput(
    String(generation.generateSettings.terraces?.stepMeters ?? DEFAULT_TERRACE_STEP_METERS),
    "1",
    "0.5"
  );
  const applyTerraces = () => {
    const step = Number(terraceStepInput.value);
    if (terraceSelect.value === "terraces" && Number.isFinite(step) && step > 0)
      generation.generateSettings.terraces = { stepMeters: step };
    else delete generation.generateSettings.terraces;
  };
  scope.listen(terraceSelect, "change", applyTerraces);
  scope.listen(terraceStepInput, "change", applyTerraces);
  const synthControls = div("ce-generate-synth ce-terrain-generation-controls");
  synthControls.append(
    label(editorText("cityEditor.messages.coast"), coastSelect),
    label(editorText("cityEditor.messages.rivers"), riversSelect),
    toggleLabel(editorText("cityEditor.messages.reliefHilltop"), reliefInput)
  );
  const randomizeGeographyButton = makeButton(editorText("cityEditor.messages.randomizeGeography"), () => {
    generation.generateSettings.config = randomGeography();
    if (generation.generateSettings.generationMethod === "skeleton-first") {
      generation.generateSettings.config.features.citadel = false;
      generation.generateSettings.config.layout = "organic";
      generation.generateSettings.layout = "organic";
    }
    generation.generateSeed = randomSeed();
    syncGenerateControls();
    generation.stepIndex = -1;
    rerunLastStage();
    showNotice(editorText("cityEditor.messages.geographyRandomized"));
  });

  const elevationTintInput = checkbox(documents.documentState.showElevationTint !== false, visible => {
    commit(
      { ...documents.documentState, showElevationTint: visible },
      editorText("cityEditor.messages.showElevationTint")
    );
  });
  const vacantTreesInput = checkbox(false, visible => {
    const current = documents.documentState;
    if (!current.vacantLotTrees) return;
    commit(
      { ...current, vacantLotTrees: { ...current.vacantLotTrees, visible } },
      editorText("cityEditor.messages.showVacantLotTrees")
    );
  });
  const generateVacantTreesButton = makeButton(editorText("cityEditor.messages.generateVacantLotTrees"), () => {
    const current = documents.documentState;
    if (current.appearance !== "town" || display.hideBuildings) return;
    commit(
      { ...current, vacantLotTrees: { seed: randomSeed(), visible: true } },
      editorText("cityEditor.messages.generateVacantLotTrees")
    );
  });
  const regenerateFarmlandButton = makeButton(editorText("cityEditor.messages.regenerateFarmland"), () => {
    if (documents.documentState.appearance !== "town" || display.hideBuildings) return;
    const current = documents.documentState;
    commit(
      regenerateRuralLand({
        ...current,
        ruralFieldSettings: {
          ...current.ruralFieldSettings,
          mode: current.ruralFieldSettings?.mode === "off" ? "manual" : current.ruralFieldSettings?.mode,
          coveragePercent: current.ruralFieldSettings?.coveragePercent ?? 70
        }
      }),
      editorText("cityEditor.messages.regenerateFarmland")
    );
    getMapDisplayController().generateFarmland();
  });
  const farmlandSystemSelect = select(["auto", "open-field", "bocage", "planned", "mechanized"], "auto");
  const farmlandSystems = ["auto", "open-field", "bocage", "planned", "mechanized"] as const;
  for (const [index, option] of Array.from(farmlandSystemSelect.options).entries())
    option.textContent = editorText(`cityEditor.messages.farmlandSystem_${farmlandSystems[index]}`);
  farmlandSystemSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandSystem"));
  const farmlandYearInput = document.createElement("input");
  farmlandYearInput.type = "number";
  farmlandYearInput.min = "0";
  farmlandYearInput.step = "1";
  farmlandYearInput.style.width = "5em";
  farmlandYearInput.setAttribute("aria-label", editorText("cityEditor.messages.farmlandYear"));
  const farmlandModeSelect = select(["manual", "background", "off"], "manual");
  for (const [i, value] of (["manual", "background", "off"] as const).entries())
    farmlandModeSelect.options[i].textContent = editorText(`cityEditor.messages.farmlandMode_${value}`);
  farmlandModeSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandGeneration"));
  const farmlandRangeSelect = select(["whole-frame", "near-city"], "whole-frame");
  for (const [i, value] of (["whole-frame", "near-city"] as const).entries())
    farmlandRangeSelect.options[i].textContent = editorText(`cityEditor.messages.farmlandRange_${value}`);
  farmlandRangeSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandRange"));
  const farmlandDirectionSelect = select(["all", "north", "east", "south", "west"], "all");
  for (const [i, value] of (["all", "north", "east", "south", "west"] as const).entries())
    farmlandDirectionSelect.options[i].textContent = editorText(`cityEditor.messages.farmlandDirection_${value}`);
  farmlandDirectionSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandDirection"));
  const farmlandCoverageInput = document.createElement("input");
  Object.assign(farmlandCoverageInput, { type: "number", min: "0", max: "100", step: "10", value: "70" });
  farmlandCoverageInput.style.width = "5em";
  farmlandCoverageInput.setAttribute("aria-label", editorText("cityEditor.messages.farmlandCoverage"));
  const farmlandSummary = document.createElement("output");
  farmlandSummary.hidden = true;
  const updateFarmland = () => {
    const current = documents.documentState;
    const year = Number(farmlandYearInput.value);
    const coverage = Number(farmlandCoverageInput.value);
    if (!Number.isSafeInteger(year) || year < 0 || !Number.isFinite(coverage) || coverage < 0 || coverage > 100) return;
    const system = farmlandSystemSelect.value as NonNullable<CityDocument["ruralFieldSettings"]>["system"] | "auto";
    commit(
      regenerateRuralLand({
        ...current,
        ruralFieldSettings: {
          ...current.ruralFieldSettings,
          system: system === "auto" ? undefined : system,
          rotationYear: year,
          mode: farmlandModeSelect.value as "manual" | "background" | "off",
          range: farmlandRangeSelect.value as "near-city" | "whole-frame",
          direction: farmlandDirectionSelect.value as "all" | "north" | "east" | "south" | "west",
          coveragePercent: coverage
        }
      }),
      editorText("cityEditor.messages.regenerateFarmland")
    );
  };
  scope.listen(farmlandSystemSelect, "change", updateFarmland);
  scope.listen(farmlandYearInput, "change", updateFarmland);
  for (const input of [farmlandModeSelect, farmlandRangeSelect, farmlandDirectionSelect, farmlandCoverageInput])
    scope.listen(input, "change", updateFarmland);
  const decorationControls = div("ce-city-decoration");
  decorationControls.append(
    generationSection("cityEditor.generationWorkspace.trees", [
      generateVacantTreesButton,
      toggleLabel(editorText("cityEditor.messages.showVacantLotTrees"), vacantTreesInput)
    ]),
    generationSection("cityEditor.generationWorkspace.farmland", [
      regenerateFarmlandButton,
      label(editorText("cityEditor.messages.farmlandGeneration"), farmlandModeSelect),
      label(editorText("cityEditor.messages.farmlandRange"), farmlandRangeSelect),
      label(editorText("cityEditor.messages.farmlandDirection"), farmlandDirectionSelect),
      label(editorText("cityEditor.messages.farmlandCoverage"), farmlandCoverageInput),
      label(editorText("cityEditor.messages.farmlandSystem"), farmlandSystemSelect),
      label(editorText("cityEditor.messages.farmlandYear"), farmlandYearInput),
      farmlandSummary
    ])
  );

  let cityModeGrid:
    | { size: string; grid: typeof documents.gridKind; hexSize: number; source: CityDocument }
    | undefined = retainedLanguage?.cityModeGrid;
  const generationModeSelect = select(["city", "fort", "terrain"], generation.generateSettings.mode ?? "city");
  generationModeSelect.className = "ce-generation-mode";
  generationModeSelect.options[0].textContent = editorText("cityEditor.messages.cityMode");
  generationModeSelect.options[1].textContent = editorText("cityEditor.messages.fortMode");
  generationModeSelect.options[2].textContent = editorText("cityEditor.messages.terrainMode");
  scope.listen(generationModeSelect, "change", () => {
    const mode = generationModeSelect.value as "city" | "fort" | "terrain";
    generation.generateSettings.mode = mode;
    generation.generateSettings.generationRetry = undefined;
    generation.completeResult = documents.documentState;
    generation.lastGeneratedStep = null;
    if (mode === "terrain" && !generation.generateSettings.forestSettings)
      generation.generateSettings.forestSettings = { version: 1, mode: "surroundings", density: "standard" };
    if (mode === "fort") {
      cityModeGrid = {
        size: size.value,
        grid: documents.gridKind,
        hexSize: documents.hexSizeMeters,
        source: clone(generation.completeSource ?? documents.documentState)
      };
      size.value = "micro";
      documents.gridKind = "hex";
      documents.hexSizeMeters = 20;
    } else if (cityModeGrid) {
      size.value = cityModeGrid.size;
      documents.gridKind = cityModeGrid.grid;
      documents.hexSizeMeters = cityModeGrid.hexSize;
    }
    gridKindSelect.value = documents.gridKind;
    hexSizeInput.value = String(documents.hexSizeMeters);
    hexSizeInput.dispatchEvent(new Event("input"));
    syncGridKindUi();
    generation.completeSource =
      mode !== "fort" && cityModeGrid
        ? clone(cityModeGrid.source)
        : mode === "terrain"
          ? clone(generation.completeSource ?? documents.documentState)
          : createGridDocument({
              size: size.value as import("@/city-editor/generators/document").CitySizePreset,
              grid: documents.gridKind,
              hexSizeMeters: documents.hexSizeMeters,
              seed: documents.gridSeed
            });
    syncGenerateControls();
  });
  const completeGenerationButton = makeButton(editorText("cityEditor.messages.generateCompleteCity"), () =>
    runCompleteGeneration()
  );
  completeGenerationButton.classList.add("ce-complete-generation");
  const newGenerationButton = makeButton(editorText("cityEditor.messages.newCity"), () => rollNewTown());
  newGenerationButton.classList.add("ce-new-generation");
  const elevationPresetSelect = select([...ELEVATION_PRESETS], generation.generateSettings.elevationPreset ?? "flat");
  elevationPresetSelect.className = "ce-elevation-preset";
  elevationPresetSelect.title = editorText("cityEditor.messages.elevationPresetHelp");
  const elevationPresetLabel = (value: string) =>
    editorText(
      value === "slope"
        ? "cityEditor.messages.elevationSlope"
        : value === "dome"
          ? "cityEditor.messages.elevationDome"
          : value === "basin"
            ? "cityEditor.messages.elevationBasin"
            : value === "valley"
              ? "cityEditor.messages.elevationValley"
              : "cityEditor.messages.elevationFlat"
    );
  for (const option of elevationPresetSelect.options) option.textContent = elevationPresetLabel(option.value);
  scope.listen(elevationPresetSelect, "change", () => {
    const value = elevationPresetSelect.value;
    generation.generateSettings.elevationPreset = isElevationPreset(value) ? value : "flat";
    if (generation.generateSettings.elevationPreset !== "flat") delete generation.generateSettings.terrainField;
    syncGenerateControls();
  });
  const elevationRotationInput = numberInput(
    String(elevationRotationDegrees(generation.generateSettings.elevationRotation) ?? ""),
    "0",
    "any"
  );
  elevationRotationInput.max = "360";
  elevationRotationInput.className = "ce-elevation-rotation";
  elevationRotationInput.placeholder = editorText("cityEditor.messages.elevationRotationAuto");
  elevationRotationInput.title = editorText("cityEditor.messages.elevationRotationHelp");
  elevationRotationInput.disabled = !["slope", "valley"].includes(
    generation.generateSettings.elevationPreset ?? "flat"
  );
  scope.listen(elevationRotationInput, "change", () => {
    if (!elevationRotationInput.validity.valid) return;
    const rotation =
      elevationRotationInput.value === "" ? undefined : elevationRotationDegrees(elevationRotationInput.valueAsNumber);
    if (rotation === undefined) delete generation.generateSettings.elevationRotation;
    else generation.generateSettings.elevationRotation = rotation;
    elevationRotationInput.value = String(rotation ?? "");
    applyElevationReliefToDocument();
  });
  const elevationReliefInput = rangeInput(
    String(elevationReliefScale(generation.generateSettings.elevationRelief)),
    String(ELEVATION_RELIEF_MIN),
    String(ELEVATION_RELIEF_MAX),
    String(ELEVATION_RELIEF_STEP)
  );
  elevationReliefInput.className = "ce-elevation-relief";
  elevationReliefInput.title = editorText("cityEditor.messages.elevationReliefHelp");
  const elevationReliefValue = document.createElement("span");
  elevationReliefValue.className = "ce-elevation-relief-value";
  const elevationReliefControl = div("ce-elevation-relief-control");
  elevationReliefControl.append(elevationReliefInput, elevationReliefValue);
  const updateElevationReliefButton = makeButton(editorText("cityEditor.messages.updateElevationRelief"), () => {
    applyElevationReliefToDocument();
  });
  updateElevationReliefButton.className = "ce-update-elevation-relief";
  updateElevationReliefButton.title = editorText("cityEditor.messages.elevationReliefHelp");
  updateElevationReliefButton.disabled = (generation.generateSettings.elevationPreset ?? "flat") === "flat";
  function paintElevationReliefReadout(): void {
    const scale = elevationReliefScale(Number(elevationReliefInput.value));
    elevationReliefValue.textContent = editorText("cityEditor.messages.elevationReliefValue", {
      value0: scale.toFixed(1),
      value1: String(presetAmplitude(documents.documentState.frame.extentMeters, scale))
    });
  }
  function rememberElevationRelief(): void {
    const scale = elevationReliefScale(Number(elevationReliefInput.value));
    if (scale === ELEVATION_RELIEF_MIN) delete generation.generateSettings.elevationRelief;
    else generation.generateSettings.elevationRelief = scale;
    paintElevationReliefReadout();
    showRiverDrop(riverDropMeters(generation.generateSettings.riverDropMeters));
  }
  function applyElevationReliefToDocument(): void {
    rememberElevationRelief();
    const preset = generation.generateSettings.elevationPreset ?? "flat";
    if (preset === "flat") return;
    if (generation.generateSettings.mode === "terrain") {
      const next = clone(documents.documentState);
      installNaturalTerrainField(next, generation.generateSettings, generation.generateSeed);
      if (next.fabric?.generation) next.fabric.generation.settings = clone(generation.generateSettings);
      commit(next, editorText("cityEditor.messages.updateElevationRelief"));
      return;
    }
    const next = applyElevationRelief(documents.documentState, {
      elevationPreset: preset,
      elevationRelief: generation.generateSettings.elevationRelief,
      elevationRotation: generation.generateSettings.elevationRotation,
      elevationSeed: generation.generateSeed
    });
    if (next !== documents.documentState) {
      commit(next, editorText("cityEditor.messages.updateElevationRelief"));
    }
  }
  scope.listen(elevationReliefInput, "input", () => {
    rememberElevationRelief();
  });
  scope.listen(elevationReliefInput, "change", () => {
    applyElevationReliefToDocument();
  });
  paintElevationReliefReadout();
  const riverDropInput = rangeInput(
    String(riverDropMeters(generation.generateSettings.riverDropMeters)),
    String(RIVER_DROP_MIN),
    String(RIVER_DROP_MIN),
    "1"
  );
  riverDropInput.className = "ce-river-drop";
  riverDropInput.title = editorText("cityEditor.messages.riverDropHelp");
  const riverDropValue = document.createElement("span");
  riverDropValue.className = "ce-river-drop-value";
  const riverDropControl = div("ce-river-drop-control");
  riverDropControl.append(riverDropInput, riverDropValue);
  function riverDropMax(): number {
    const planned =
      (generation.generateSettings.elevationPreset ?? "flat") === "flat"
        ? 0
        : 2 + presetAmplitude(documents.documentState.frame.extentMeters, generation.generateSettings.elevationRelief);
    return riverDropUpperFor(documents.documentState, planned);
  }
  function showRiverDrop(drop: number): void {
    const max = riverDropMax();
    const shown = Math.min(max, drop);
    riverDropInput.max = String(max);
    riverDropInput.value = String(shown);
    if (shown === RIVER_DROP_MIN) delete generation.generateSettings.riverDropMeters;
    else generation.generateSettings.riverDropMeters = shown;
    riverDropValue.textContent = editorText("cityEditor.messages.riverDropValue", { value0: String(shown) });
  }
  scope.listen(riverDropInput, "input", () => {
    showRiverDrop(riverDropMeters(Number(riverDropInput.value)));
    syncCity3d();
  });
  showRiverDrop(riverDropMeters(generation.generateSettings.riverDropMeters));
  // Curtain tower spacing: towers are laid when the walls are drawn, so a generated town takes a new value at once.
  const wallTowerSpacingInput = numberInput(
    String(wallTowerSpacingMeters(generation.generateSettings.wallTowerSpacingMeters)),
    String(WALL_TOWER_SPACING_RANGE.min),
    "5"
  );
  wallTowerSpacingInput.max = String(WALL_TOWER_SPACING_RANGE.max);
  wallTowerSpacingInput.title = editorText("cityEditor.messages.wallTowerSpacingHelp");
  scope.listen(wallTowerSpacingInput, "change", () => {
    const spacing = wallTowerSpacingMeters(Number(wallTowerSpacingInput.value));
    wallTowerSpacingInput.value = String(spacing);
    if (spacing === DEFAULT_WALL_TOWER_SPACING_METERS) delete generation.generateSettings.wallTowerSpacingMeters;
    else generation.generateSettings.wallTowerSpacingMeters = spacing;
    const generated = documents.documentState.fabric?.generation;
    if (!generated || wallTowerSpacingMeters(generated.settings.wallTowerSpacingMeters) === spacing) return;
    const next = clone(documents.documentState);
    if (spacing === DEFAULT_WALL_TOWER_SPACING_METERS) delete next.fabric!.generation!.settings.wallTowerSpacingMeters;
    else next.fabric!.generation!.settings.wallTowerSpacingMeters = spacing;
    commit(next, editorText("cityEditor.messages.updateWallTowerSpacing"));
  });
  const cityGenerationControls = div("ce-city-generation-controls ce-generation-overview");
  const importedFeaturesNotice = text(
    editorText("cityEditor.generationWorkspace.importedFeatures", {
      action: editorText("cityEditor.messages.useStandaloneSite")
    })
  );
  importedFeaturesNotice.className = "ce-imported-features-notice";
  cityGenerationControls.append(
    generationSection("cityEditor.messages.features", [featureGrid, importedFeaturesNotice])
  );
  const basics = div();
  const cityBasics = div("ce-city-generation-controls");
  cityBasics.append(
    importedBox,
    generationSection("cityEditor.generationWorkspace.population", [populationControls]),
    generationSection("cityEditor.generationWorkspace.structure", [
      skeletonControls,
      standaloneSettings(label(editorText("cityEditor.messages.cityLayout"), layoutSelect))
    ]),
    standaloneSettings(randomizeGeographyButton)
  );
  basics.append(
    seedLabel,
    completeGenerationButton,
    copyLinkButton,
    label(editorText("cityEditor.messages.historicalPeriod"), historicalPeriodSelect),
    cityBasics
  );
  const elements = div();
  const cityElements = div("ce-city-generation-controls");
  const terrainElements = div("ce-terrain-generation-controls");
  terrainElements.append(
    generationSection("cityEditor.generationWorkspace.terrain", [
      label(editorText("cityEditor.messages.elevationPreset"), elevationPresetSelect),
      label(editorText("cityEditor.messages.elevationRotation"), elevationRotationInput),
      label(editorText("cityEditor.messages.elevationRelief"), elevationReliefControl),
      updateElevationReliefButton,
      standaloneSettings(
        label(editorText("cityEditor.messages.terrainField"), terrainFieldSelect),
        convertCellsButton,
        (() => {
          const controls = div("ce-city-generation-controls");
          controls.append(
            label(editorText("cityEditor.messages.terraces"), terraceSelect),
            label(editorText("cityEditor.messages.terraceStep"), terraceStepInput)
          );
          return controls;
        })()
      )
    ]),
    generationSection(
      "cityEditor.messages.rivers",
      [
        standaloneSettings(label(editorText("cityEditor.messages.riverPlacement"), riverPlacementSelect)),
        label(editorText("cityEditor.messages.riverDrop"), riverDropControl)
      ],
      "rivers"
    )
  );
  cityElements.append(
    wallShapeControls,
    generationSection(
      "cityEditor.messages.walls",
      [
        fortificationControls,
        label(editorText("cityEditor.messages.wallMaterial"), wallMaterialSelect),
        label(editorText("cityEditor.messages.coastalWalls"), seaWallSelect),
        moatInputs.get("town")!.closest("label")!,
        label(editorText("cityEditor.messages.townWallRings"), townWallRingsSelect),
        label(editorText("cityEditor.messages.townWallBuildOrder"), townWallBuildOrderSelect),
        label(editorText("cityEditor.messages.urbanAreaInsideWalls"), walledShareInput),
        label(editorText("cityEditor.messages.wallTowerSpacing"), wallTowerSpacingInput)
      ],
      "walls"
    ),
    generationSection(
      "cityEditor.messages.citadel",
      [castleControls, moatInputs.get("castle")!.closest("label")!],
      "citadel"
    ),
    generationSection("cityEditor.generationWorkspace.housing", [
      label(editorText("cityEditor.messages.buildingGeneration"), buildingPatternSelect),
      label(editorText("cityEditor.messages.urbanCoreAllocationMode"), urbanCoreModeSelect),
      housingSummary
    ]),
    generationSection("cityEditor.generationWorkspace.streets", [
      toggleLabel(editorText("cityEditor.messages.avoidSea"), avoidSeaInput),
      (() => {
        const input = checkbox(generation.generateSettings.approachCommerce === "on", checked => {
          if (checked) generation.generateSettings.approachCommerce = "on";
          else delete generation.generateSettings.approachCommerce;
        });
        input.className = "ce-approach-commerce";
        input.title = editorText("cityEditor.messages.approachCommerceHint");
        return toggleLabel(editorText("cityEditor.messages.approachCommerce"), input);
      })(),
      label(editorText("cityEditor.messages.streetFarEnd"), farNodeSelect),
      bearingsLabel
    ])
  );
  // Attach dependent controls to their owning elements without discarding saved values.
  terraceStepInput.closest("label")!.dataset.generationRequires = "terraces";
  seaWallSelect.closest("label")!.dataset.generationRequires = "coast";
  riverPlacementSelect.closest("label")!.dataset.generationRequires = "singleRiver,walls";
  const castleStyleControl = castleInputs.get("style")!.closest("label")!;
  elements.append(
    generationSection("cityEditor.generationWorkspace.appearance", [
      label(editorText("cityEditor.messages.currentBuildingGeneration"), currentBuildingPatternSelect),
      appearanceControls.root,
      castleStyleControl
    ]),
    cityElements
  );
  elements.prepend(synthControls, terrainElements);
  elements.append(generationSection("cityEditor.forest.title", [forestControls.root]));
  const view = div();
  view.append(
    generationSection("cityEditor.generationWorkspace.layers", [
      meshToggleRow,
      toggleLabel(editorText("cityEditor.messages.showUrbanCore"), coreLayerInput),
      toggleLabel(editorText("cityEditor.messages.showFMGSurroundings"), regionalLayerInput),
      toggleLabel(editorText("cityEditor.messages.showElevationTint"), elevationTintInput)
    ]),
    label(editorText("cityEditor.messages.renderQuality"), renderQualitySelect),
    appearanceControls.viewControls,
    generationSection("cityEditor.forest.title", [forestControls.view])
  );
  const debug = div();
  const cityDebug = div("ce-city-generation-controls");
  cityDebug.append(
    generationSection("cityEditor.generationStages.title", [
      stageContainer,
      stepRow,
      Object.assign(
        makeButton(editorText("cityEditor.messages.generateFromEdits"), () => {
          getMapDisplayController().cancelFarmland();
          getGenerationController().generateFromEdits();
        }),
        { className: "ce-generate-from-edits", title: editorText("cityEditor.messages.generateFromEditsHelp") }
      ),
      label(editorText("cityEditor.messages.3NPatchesBlankAuto"), urbanNPatchesInput)
    ])
  );
  debug.append(
    toggleLabel(editorText("cityEditor.messages.debugShowGenerationFailurePreview"), failureDebugInput),
    failureDebugSummary,
    closeFailurePreview,
    cityDebug
  );
  const decoration = div();
  decoration.append(decorationControls);
  generatePanel.content.append(
    label(editorText("cityEditor.messages.generationMode"), generationModeSelect),
    newGenerationButton,
    generationProgress,
    cancelGeneration,
    cityGenerationControls,
    settingFeedback,
    generationTabs(scope, [
      { id: "basics", title: "cityEditor.generationWorkspace.basics", content: basics },
      { id: "elements", title: "cityEditor.generationWorkspace.elements", content: elements },
      { id: "view", title: "cityEditor.generationWorkspace.view", content: view },
      { id: "debug", title: "cityEditor.generationWorkspace.debug", content: debug },
      { id: "decoration", title: "cityEditor.generationWorkspace.decoration", content: decoration }
    ])
  );
  syncGenerateControls();
  mountOperationHelp(root, scope, () => generation.generateSettings);

  bindPointerMove({
    get scope() {
      return scope;
    },
    get map() {
      return map;
    },
    get interaction() {
      return interaction;
    },
    get localPoint() {
      return localPoint;
    },
    get documents() {
      return documents;
    },
    get scheduleRedraw() {
      return scheduleRedraw;
    },
    get updateLandmarkPreview() {
      return updateLandmarkPreview;
    },
    get updateShipPreview() {
      return updateShipPreview;
    },
    get updateBuildingPreview() {
      return updateBuildingPreview;
    },
    get updateWayPreview() {
      return updateWayPreview;
    },
    get updateLedgerPreview() {
      return updateLedgerPreview;
    },
    get updateCircularWallPreview() {
      return updateCircularWallPreview;
    },
    get updateWardBrushPreview() {
      return updateWardBrushPreview;
    },
    get paintCellsAtPoint() {
      return paintCellsAtPoint;
    },
    get optimizeJunctionsAtPoint() {
      return optimizeJunctionsAtPoint;
    },
    get extendRouteStroke() {
      return extendRouteStroke;
    },
    get faceAtPoint() {
      return faceAtPoint;
    },
    get updateRoutePreview() {
      return updateRoutePreview;
    },
    get generation() {
      return generation;
    },
    get closestMergeCandidate() {
      return closestMergeCandidate;
    },
    get updateHover() {
      return updateHover;
    },
    get localPointAt() {
      return localPointAt;
    },
    get display() {
      return display;
    },
    get updateViewport() {
      return updateViewport;
    }
  });

  const { finishDrag } = createDragCompletionController({
    get interaction() {
      return interaction;
    },
    get map() {
      return map;
    },
    get commit() {
      return commit;
    },
    get documents() {
      return documents;
    },
    get refresh() {
      return refresh;
    },
    get updateRoutePreview() {
      return updateRoutePreview;
    },
    get rememberFailureGenerationState() {
      return rememberFailureGenerationState;
    },
    get rebuildEditorIndexes() {
      return rebuildEditorIndexes;
    },
    get paintHistoryLabel() {
      return paintHistoryLabel;
    },
    get showNotice() {
      return showNotice;
    },
    get finishRouteStroke() {
      return finishRouteStroke;
    },
    get localPoint() {
      return localPoint;
    },
    get routeAtEvent() {
      return routeAtEvent;
    },
    get refreshUiOnly() {
      return refreshUiOnly;
    }
  });

  bindMapClick({
    get scope() {
      return scope;
    },
    get map() {
      return map;
    },
    get interaction() {
      return interaction;
    },
    get documents() {
      return documents;
    },
    get localPoint() {
      return localPoint;
    },
    get selectedLandmarkAsset() {
      return selectedLandmarkAsset;
    },
    get showNotice() {
      return showNotice;
    },
    get preservedLandmarkLanes() {
      return preservedLandmarkLanes;
    },
    get commit() {
      return commit;
    },
    get routeAtEvent() {
      return routeAtEvent;
    },
    get applySelection() {
      return applySelection;
    },
    get refresh() {
      return refresh;
    },
    get appendSelectedRiverVertex() {
      return appendSelectedRiverVertex;
    },
    get appendSelectedEdge() {
      return appendSelectedEdge;
    }
  });

  bindKeyboard({
    get scope() {
      return scope;
    },
    get generation() {
      return generation;
    },
    get interaction() {
      return interaction;
    },
    get restore() {
      return restore;
    },
    get documents() {
      return documents;
    },
    get clearFailurePreview() {
      return clearFailurePreview;
    },
    get finishButton() {
      return finishButton;
    },
    get hideContextMenu() {
      return hideContextMenu;
    },
    get clearMeasurement() {
      return clearMeasurement;
    },
    get refresh() {
      return refresh;
    },
    get contextMenu() {
      return contextMenu;
    },
    get refreshScaleBar() {
      return refreshScaleBar;
    },
    get updateBuildingPreview() {
      return updateBuildingPreview;
    },
    get updateWayPreview() {
      return updateWayPreview;
    },
    get finishWay() {
      return finishWay;
    },
    get updateLedgerPreview() {
      return updateLedgerPreview;
    },
    get finishLedger() {
      return finishLedger;
    }
  });

  bindMapAuxiliary(panelEventContext());
  rebuildEditorIndexes();
  const city3dOptions: City3dMountOptions = {
    canvasHost: canvas,
    map,
    scope,
    getDocument: () => documents.documentState,
    getViewHalfSize: () => display.halfView,
    getViewCenter: () => display.viewCenter,
    onReturnTo2d: (center, halfView) => getMapDisplayController().adopt3dView(center, halfView),
    getModelQuality: readModelQualityPreference,
    getSimplification: readSimplificationPreferences,
    getForestQuality: () => readForestViewPreferences().quality,
    isFmgLinked: () => Boolean(generation.generateSettings.descriptor),
    getTerrainSpacing: readTerrainSpacingPreference,
    getRiverDropMeters: () => riverDropMeters(generation.generateSettings.riverDropMeters),
    placement: {
      active: () => interaction.tool === "building",
      rotating: () => interaction.tool === "building" && interaction.buildingGesture === "rotate",
      hover(point, ctrl) {
        aimBuilding(interaction, point, ctrl);
        updateBuildingPreview();
      },
      place(point, _shift, ctrl) {
        aimBuilding(interaction, point, ctrl);
        const placed = applyBuildingPlace(documents.documentState, interaction);
        if (!placed) return;
        if ("error" in placed) {
          showNotice(placed.error);
          return;
        }
        commit(
          placed.document,
          editorText(placed.editing ? "cityEditor.messages.updateObject" : "cityEditor.messages.placeCityEditorPage", {
            value0: buildingModelName(interaction.buildingModelId)
          })
        );
      },
      cancel() {
        cancelBuildingGesture(interaction);
        updateBuildingPreview();
      },
      wheel(delta, ctrl, fine) {
        interaction.buildingCtrl = ctrl;
        interaction.buildingFine = fine;
        interaction.buildingFacingDegrees = snapFacing(
          interaction.buildingFacingDegrees + delta,
          ctrl ? 15 : null,
          !fine
        );
        updateBuildingPreview();
      },
      ghost() {
        const preview = previewBuilding(documents.documentState, interaction);
        if (!preview) return null;
        return {
          building: preview.building,
          plot: preview.plot,
          level: preview.level,
          ok: preview.ok,
          facingDegrees: preview.facingDegrees
        };
      }
    }
  };
  const city3d = retainedLanguage?.city3d ?? mountCity3d(city3dOptions);
  if (retainedLanguage?.city3d) city3d.adopt(city3dOptions);
  syncCity3d = () => city3d.sync();
  resetCity3dCamera = () => city3d.resetCamera();
  scope.own(() => {
    if (!languageHandoff) city3d.dispose();
  });
  const performancePanel = mountPerformancePanel({
    host: canvas,
    map,
    scope,
    getCity: () => meshPerformanceCity(documents.documentState),
    get3d: () => city3d.getPerformance(),
    getSettings: () => ({
      forestView: readForestViewPreferences(),
      modelQuality: readModelQualityPreference(),
      renderQuality: renderQualitySelect.value,
      terrainSpacing: readTerrainSpacingPreference(),
      riverDropMeters: riverDropMeters(generation.generateSettings.riverDropMeters),
      coreLayer: coreLayerInput.checked,
      regionalLayer: regionalLayerInput.checked,
      hideBuildings: display.hideBuildings,
      hideStreetLines: display.hideStreetLines
    })
  });
  scope.own(() => performancePanel.dispose());
  const modelAuthorsPanel = mountModelAuthorsPanel({
    host: canvas,
    scope,
    getModelVariants: () => city3d.getModelVariants()
  });
  scope.own(() => modelAuthorsPanel.dispose());
  mountLanguagePanel({
    host: canvas,
    scope,
    showError: showNotice,
    async changeLanguage(language) {
      if (generation.generationJob) return;
      const retained = captureSession();
      await changeLanguage(language);
      if (!scope.active) return;
      retained.city3d = city3d;
      languageHandoff = true;
      languageSessions.set(root, retained);
      setEditorPageMetadata("cityEditor");
      mountCityEditorSession(root, options);
      root.querySelector<HTMLSelectElement>(".ce-language select")?.focus({ preventScroll: true });
    }
  });
  try {
    if (retainedLanguage) {
      restoreLanguageControls(root, retainedLanguage.ui);
      syncGenerateControls();
      syncStageUi(generation.currentStageStep);
      stepStatus.textContent = retainedLanguage.stepStatus;
      failureDebugSummary.textContent = retainedLanguage.failureSummary.text;
      failureDebugSummary.hidden = retainedLanguage.failureSummary.hidden;
      closeFailurePreview.hidden = retainedLanguage.failureSummary.closeHidden;
      refresh();
      for (const sample of generation.generationSamples) generationLog.append(sample, generation.generateSeed);
      if (retainedLanguage.camera) city3d.restoreView(retainedLanguage.camera);
      restoreLanguageUi(root, retainedLanguage.ui);
      return editorDisposer(root, languageLifetime);
    }
    const incoming = initialDocument ? null : readIncomingCity();
    if (initialDocument) applyImportedMap({ document: clone(initialDocument), source: "city-editor" });
    // An FMG city opens in the meshless editor, which generates it there (P9k-1, the user's decision 2026-11-30):
    // the mesh city is not generated first.
    // A shared link keeps the editor it was made in.
    const fmgSite =
      incoming?.origin === "world" && !!incoming.share.descriptor && !incoming.share.input && !incoming.share.stage;
    sharedSettings = !!incoming;
    if (incoming) applyShare(incoming.share, incoming.origin, !fmgSite);
    else if (!initialDocument) refresh();
    if (fmgSite) {
      refresh();
      openVectorDocument(undefined, true);
    } else if (!initialDocument && options.startMode === "meshless") openVectorDocument();
  } catch (error) {
    refresh();
    showNotice(error instanceof Error ? error.message : editorText("cityEditor.messages.couldNotLoadFMGRegionData"));
  }

  // The bound handle follows language rebuilds without retaining this mount's closures.
  return editorDisposer(root, languageLifetime);

  function captureSession(): CityEditorLanguageSession {
    return {
      documents: { ...documents },
      generation: { ...generation, generationJob: null },
      display: { ...display },
      interaction: { ...interaction },
      ui: captureLanguageUi(root),
      lifetime: languageLifetime,
      camera: city3d.getPerformance?.()?.camera ?? null,
      cityModeGrid,
      stepStatus: stepStatus.textContent ?? "",
      failureSummary: {
        text: failureDebugSummary.textContent ?? "",
        hidden: Boolean(failureDebugSummary.hidden),
        closeHidden: Boolean(closeFailurePreview.hidden)
      }
    };
  }

  /** `handoff`: an FMG city just handed over, generated at once with its opening settings (P9k-1). */
  function openVectorDocument(document?: VectorCityDocument, handoff = false): void {
    if (!scope.active || generation.generationJob) return;
    meshModeSessions.set(root, captureSession());
    const retained = document || handoff ? undefined : vectorModeSessions.get(root);
    const session: VectorEditorSession = retained ?? {
      history: new VectorDocumentHistory(document ?? createVectorDocument())
    };
    // The meshless settings the user last had, kept over a switch to the mesh editor and back.
    const previous = retained?.generationInput?.settings;
    session.generationInput = structuredClone({
      seed: generation.generateSeed,
      settings: generation.generateSettings,
      frame: documents.documentState.frame
    });
    const descriptor = generation.generateSettings.descriptor;
    if (handoff && descriptor) {
      Object.assign(
        session.generationInput.settings,
        vectorHandoffSettings(descriptor, session.generationInput.settings)
      );
      session.generateOnOpen = true;
    } else if (!document && !descriptor && !sharedSettings) {
      // A standalone city opens with the meshless defaults, not the mesh editor's.
      Object.assign(
        session.generationInput.settings,
        vectorStandaloneSettings(session.generationInput.settings, previous)
      );
    }
    session.sourceDescriptor ??= generation.generateSettings.descriptor;
    session.sourceDocument = clone(documents.documentState);
    mountVectorMode(root, options, session);
  }

  function appendSelectedEdge(edgeId: Id, kind: "road" | "wall"): void {
    getRoutesController().appendSelectedEdge(edgeId, kind);
  }

  function appendSelectedRiverVertex(vertexId: Id): void {
    getRoutesController().appendSelectedRiverVertex(vertexId);
  }

  function commit(next: CityDocument, label = editorText("cityEditor.messages.edit")): void {
    getEditingController().commit(next, label);
  }

  function runContextAction(
    operation: () => CityDocument | null,
    label = editorText("cityEditor.messages.edit")
  ): void {
    getContextMenuController().runContextAction(operation, label);
  }

  function showContextMenu(event: MouseEvent, actions: ContextMenuAction[]): void {
    getContextMenuController().showContextMenu(event, actions);
  }

  function showContextMenuAt(clientX: number, clientY: number, actions: ContextMenuAction[]): void {
    getContextMenuController().showContextMenuAt(clientX, clientY, actions);
  }

  function hideContextMenu(): void {
    getContextMenuController().hideContextMenu();
  }

  function setDistanceFromHere(point: [number, number]): void {
    getContextMenuController().setDistanceFromHere(point);
  }

  function setDistanceToHere(point: [number, number]): void {
    getContextMenuController().setDistanceToHere(point);
  }

  function clearMeasurement(): void {
    getContextMenuController().clearMeasurement();
  }

  function updateMeasureOverlay(): void {
    getContextMenuController().updateMeasureOverlay();
  }

  function rememberGenerationState(
    seed = generation.completeResult?.generationSeed ??
      documents.documentState.generationSeed ??
      generation.generateSeed,
    stage = generation.currentStageStep
  ): void {
    getGenerationPlaybackController().rememberGenerationState(seed, stage);
  }

  /** Editing a rejected city must not turn its repaired mesh into the input
   * for earlier stages when that edit is restored through History. */
  function rememberFailureGenerationState(): void {
    getGenerationPlaybackController().rememberFailureGenerationState();
  }

  function restore(next: CityDocument | null): void {
    getEditingController().restore(next);
  }

  function refresh(): void {
    syncStepControls();
    biomeControls.sync();
    appearanceControls.sync();
    forestControls.sync();
    getMapDisplayController().refresh();
    syncMarketControls();
    syncCity3d();
  }

  /**
   * Everything refresh() does except the map redraw. Ward/sea painting calls
   * this directly after finishing a stroke, since it already kept the SVG
   * current itself (patchFaceRender) and a redrawMap() pass here would just
   * redo, over the whole mesh, work already done for the touched cells.
   */
  function refreshUiOnly(): void {
    syncStepControls();
    biomeControls.sync();
    appearanceControls.sync();
    forestControls.sync();
    getMapDisplayController().refreshUiOnly();
  }

  /** Repaint on the next frame, collapsing bursts of pointermove events. */
  function scheduleRedraw(): void {
    getMapDisplayController().scheduleRedraw();
  }

  /** Force a pending frame-deferred repaint now, before code reads the SVG
   *  (hit-testing, getScreenCTM) and would otherwise see stale geometry. */
  function flushRedraw(): void {
    getMapDisplayController().flushRedraw();
  }

  // Panning/zooming changes only the camera, never rebuild the city's SVG or fabric.
  function updateViewport(zoomChanged = false): void {
    getMapDisplayController().updateViewport(zoomChanged);
  }

  function showFailurePreview(preview: GenerationDebugPreview, heading: string): void {
    getGenerationPlaybackController().showFailurePreview(preview, heading);
  }

  function clearFailurePreview(): void {
    getGenerationPlaybackController().clearFailurePreview();
  }

  function redrawMap(): void {
    getMapDisplayController().redrawMap();
    syncCity3d();
  }

  function selectedLandmarkAsset(): LandmarkAsset | null {
    return getMapDisplayController().selectedLandmarkAsset();
  }

  function preservedLandmarkLanes(): InfillLane[] {
    return getMapDisplayController().preservedLandmarkLanes();
  }

  function updateShipPreview(): void {
    getMapDisplayController().updateShipPreview();
  }

  function updateBuildingPreview(): void {
    getMapDisplayController().updateBuildingPreview();
  }

  function updateWayPreview(): void {
    getMapDisplayController().updateWayPreview();
  }

  function updateLedgerPreview(): void {
    getMapDisplayController().updateLedgerPreview();
  }

  function finishLedger(): void {
    const placed = commitDrawnLedger(documents.documentState, interaction);
    if ("error" in placed) {
      showNotice(ledgerRejectText(placed.error));
      updateLedgerPreview();
      return;
    }
    commit(
      placed.document,
      editorText(interaction.tool === "zone" ? "cityEditor.messages.zoneFinish" : "cityEditor.messages.freeRiverFinish")
    );
  }

  function finishWay(): void {
    const placed = commitDrawnWay(documents.documentState, interaction);
    if ("error" in placed) {
      showNotice(wayRejectText(placed.preview));
      updateWayPreview();
      return;
    }
    commit(placed.document, editorText("cityEditor.messages.wayFinish"));
  }

  function updateLandmarkPreview(): void {
    getMapDisplayController().updateLandmarkPreview();
  }

  /**
   * Patch one face's rendered fill and Ward-landmark marker in place, without
   * a full redrawMap() pass. Only ward/sea painting may call this: it never
   * adds, removes, or moves a vertex/edge and never touches featureGroups,
   * gates, or elements. Cemetery layers are updated separately when needed.
   */
  function patchFaceRender(faceId: Id): void {
    getMapDisplayController().patchFaceRender(faceId);
  }

  function updateRoutePreview(): void {
    getMapDisplayController().updateRoutePreview();
  }

  /** Repaint only the hover marks (glowing route, edge, nearest vertex). */
  function updateHoverOverlay(): void {
    getMapDisplayController().updateHoverOverlay();
  }

  /**
   * Fast path: update selection highlight CSS classes, selection labels and hover
   * overlay in place without rebuilding the entire SVG (which contains thousands of nodes).
   */
  function patchSelectionRender(): boolean {
    return getMapDisplayController().patchSelectionRender();
  }

  function applySelection(nextSelection: RenderSelection): void {
    getSelectionController().applySelection(nextSelection);
  }

  function refreshScaleBar(): void {
    getMapDisplayController().refreshScaleBar();
  }

  function refreshJunctionGapScale(): void {
    getMapDisplayController().refreshJunctionGapScale();
  }

  function renderInspector(): void {
    facilityPanel.sync();
    getInspectorController().renderInspector();
  }

  function renderGroups(): void {
    getLayersController().renderGroups();
  }

  function appendGenerationException(error: unknown, seed: string): void {
    getGenerationPlaybackController().appendGenerationException(error, seed);
  }

  function hoverGenerationLogObjects(ids: string[], seed: string): void {
    getMapDisplayController().hoverGenerationLogObjects(ids, seed);
  }

  function renderHistory(): void {
    getHistoryController().renderHistory();
  }

  function localPoint(event: PointerEvent): [number, number] {
    return getSelectionController().localPoint(event);
  }

  function closestVertexId(point: [number, number]): Id | null {
    return getSelectionController().closestVertexId(point);
  }

  function closestMergeCandidate(vertexId: Id): Id | null {
    return getSelectionController().closestMergeCandidate(vertexId);
  }

  function rebuildEditorIndexes(): void {
    getSpatialIndexController().rebuildEditorIndexes();
  }

  function faceAtPoint(point: Point): Id | null {
    return getSelectionController().faceAtPoint(point);
  }

  function updateHover(event: PointerEvent): void {
    getSelectionController().updateHover(event);
  }

  function paintCellsAtPoint(point: Point): void {
    getBrushesController().paintCellsAtPoint(point);
  }

  function canPaintAtPoint(point: Point): boolean {
    return getBrushesController().canPaintAtPoint(point);
  }

  function paintHistoryLabel(): string {
    return getBrushesController().paintHistoryLabel();
  }

  function brushSizeText(): string {
    return getBrushesController().brushSizeText();
  }

  function optimizeJunctionsAtPoint(point: Point): void {
    getBrushesController().optimizeJunctionsAtPoint(point);
  }

  function updateWardBrushPreview(event?: PointerEvent): void {
    getBrushesController().updateWardBrushPreview(event);
  }

  function hideWardBrushPreview(): void {
    getBrushesController().hideWardBrushPreview();
  }

  function updateCircularWallPreview(event?: PointerEvent): void {
    getBrushesController().updateCircularWallPreview(event);
  }

  function hideCircularWallPreview(): void {
    getBrushesController().hideCircularWallPreview();
  }

  function extendRouteStroke(point: Point): void {
    getRoutesController().extendRouteStroke(point);
  }

  function finishRouteStroke(stroke: RouteStroke, point: Point): void {
    getRoutesController().finishRouteStroke(stroke, point);
  }

  function closestMeshEdgeId(point: Point, radiusPixels: number): Id | null {
    return getRoutesController().closestMeshEdgeId(point, radiusPixels);
  }

  function routeEndpointOnEdge(kind: RoutePaintKind, edgeId: Id, point: Point): { groupId: Id; vertexId: Id } | null {
    return getRoutesController().routeEndpointOnEdge(kind, edgeId, point);
  }

  function routeHitRadius(pixels = 18): number {
    return getRoutesController().routeHitRadius(pixels);
  }

  function routeAtEvent(
    event: Event,
    point: Point,
    allowNearby: boolean,
    allowLocked = false
  ): { groupId: Id; edgeId: Id } | null {
    return getRoutesController().routeAtEvent(event, point, allowNearby, allowLocked);
  }

  function closestGroupEdgeId(group: FeatureGroup, point: Point): Id | null {
    return getRoutesController().closestGroupEdgeId(group, point);
  }

  function localPointAt(clientX: number, clientY: number): [number, number] {
    return getSelectionController().localPointAt(clientX, clientY);
  }

  async function importDocument(): Promise<void> {
    const current = scope.ticket("import");
    const parsed = await pickCityMap(fixedApproachProvider);
    if (!current()) return;
    applyImportedMap(parsed);
  }

  async function importMapFile(file: File | undefined): Promise<void> {
    return getDocumentIOController().importMapFile(file);
  }

  function applyImportedMap(parsed: ImportedCityMap | null): void {
    getDocumentIOController().applyImportedMap(parsed);
  }

  function showNotice(value: string, redraw = true): void {
    if (!scope.active) return;
    display.notice = value;
    if (redraw) refresh();
    else refreshUiOnly();
    scope.timeout(() => {
      if (display.notice !== value) return;
      display.notice = "";
      if (redraw) refresh();
      else refreshUiOnly();
    }, 1800);
  }

  function syncGenerateControls(): void {
    getGenerationController().syncGenerateControls();
    syncStepControls();
  }

  function importedFrame() {
    return getDocumentIOController().importedFrame();
  }

  async function copyShareLink(button: HTMLButtonElement): Promise<void> {
    return getDocumentIOController().copyShareLink(button);
  }

  function applyStandaloneSite(): void {
    getDocumentIOController().applyStandaloneSite();
  }

  function applyShare(share: CityEditorShare, origin: IncomingOrigin, generate = true): void {
    getDocumentIOController().applyShare(share, origin, generate);
  }

  /** Roll a new random town, then re-show it at whatever stage is on screen. */
  function rollNewTown(): void {
    getGenerationController().rollNewTown();
  }

  function rerunLastStage(): void {
    getMapDisplayController().cancelFarmland();
    getGenerationController().rerunLastStage();
  }

  function runCompleteGeneration(): void {
    getMapDisplayController().cancelFarmland();
    getGenerationController().runCompleteGeneration();
  }

  function runGenerationStage(stage: GenerationStage): void {
    getMapDisplayController().cancelFarmland();
    getGenerationController().runGenerationStage(stage);
  }

  /** ◀/▶: scrub whichever process ①…⑨ was last activated one loop iteration at
   * a time, right on the mesh (towngen-comparison.md) — independent of the
   * stage buttons themselves, which still jump straight to the finished result. */
  function runStep(delta: number): void {
    getGenerationController().runStep(delta);
  }

  // --- Grid evolution (Phase G1) --------------------------------------------

  /** Rebuild the captured stages for the current params + seed, and jump to the
   * final one. Runs on the Preview button and live on every parameter-slider
   * `input` — `buildGridEvolution` is ~25 ms (stage count is capped), fast
   * enough to run per tick. */
  function runGridEvo(): void {
    getGridPreviewController().runGridEvo();
  }

  function stepGridEvo(delta: number): void {
    getGridPreviewController().stepGridEvo(delta);
  }

  function clearGridEvo(): void {
    getGridPreviewController().clearGridEvo();
  }

  function syncGridEvoUi(): void {
    getGridPreviewController().syncGridEvoUi();
  }

  function gridOverlayForRender(): GridOverlay | null {
    return getGridPreviewController().gridOverlayForRender();
  }

  /** Replace the document mesh with the shown stage's cells. Topology changes
   * wholesale, so feature groups / gates / elements are cleared (design §5.1
   * transfer report is a later milestone). */
  function adoptGridEvo(): void {
    getGridPreviewController().adoptGridEvo();
  }
}

/** A ◀/▶ step result, unified across all generation processes — mirrors
 * `GenerationStepResult` but also carries ③'s face-tint highlight, since that
 * one adapts `generateUrbanPatchStep`'s own (slightly different) shape. */

/** The exact land faces a Generate press just marked buildable — the ③ urban-
 * core debug highlight's source set (towngen-comparison.md §2.1). */

/** Whether a circular Ward brush reaches any part of a cell polygon. */
