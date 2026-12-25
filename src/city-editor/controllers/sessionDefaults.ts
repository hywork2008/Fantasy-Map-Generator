import { createGridDocument, DEFAULT_CITY_SIZE, DEFAULT_GRID_KIND } from "@/city-editor/generators/document";
import { defaultGenerationSettings, randomSeed } from "@/city-editor/generators/generation/settings";
import { DEFAULT_HEX_SIZE_METERS } from "@/city-editor/generators/hexGrid";
import { DocumentHistory } from "@/city-editor/generators/history";
import { clone } from "@/city-editor/generators/mesh";
import { DEFAULT_PATCH_PARAMS } from "@/city-editor/generators/patches";
import { SHIP_SPECS } from "@/city-editor/renderers/shipSpecifications";
import { readMaxPatchesPreference } from "@/city-editor/services/browserPreferences";
import type {
  DisplayState,
  DocumentsState,
  GenerationState,
  InteractionState
} from "@/city-editor/state/editorSession";
import type { FixedApproachProvider } from "@/city-editor/types/contracts/fixedApproachAdoption";
import type { CityDocument, Id } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import { generationStages } from "./generationStages";

/** The document a new mount opens with, and its history. */
export function initializeDocuments(
  documents: DocumentsState,
  initialDocument: CityDocument | undefined,
  fixedApproachProvider: FixedApproachProvider
): void {
  documents.lastOutputDocInput = null;
  documents.lastOutputDocProvider = null;
  documents.lastOutputDocResult = null;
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
  documents.importedOrigin = null;
}

/** The tools as a new mount offers them, with no gesture under way. */
export function initializeInteraction(interaction: InteractionState): void {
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
  interaction.closeContextMenuOnPointerMove = false;
  interaction.measureFrom = null;
  interaction.measureTo = null;
}

/** The generation settings, seeds and previews of a new mount. */
export function initializeGeneration(generation: GenerationState): void {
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
  // link. Re-rolled by the "New city" button; every stage regenerates THIS town so
  // ①→⑧ stay consistent with each other.
  generation.generateSeed = randomSeed();
  // The complete-city stage; population facilities insert a stage before it.
  generation.currentStageStep = generationStages(generation.generateSettings).find(s => s.id === "buildings")!.step;
  generation.completeSource = null;
  generation.completeResult = null;
  generation.completeResultSettings = null;
  generation.generationHistory = new WeakMap();
  generation.generationJob = null;
  generation.generationSamples = [];
  generation.generationLogHover = { ids: [], seed: "" };
  generation.pendingFailurePreview = null;
  generation.failurePreview = null;
  generation.failureRenderContext = null;
  generation.failurePreviewHistoryIndex = null;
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
  // (not on the document) until the Adopt button takes a stage's cells as the new mesh.
  generation.gridEvoParams = {
    ...DEFAULT_PATCH_PARAMS,
    maxPatches: readMaxPatchesPreference()
  };
  generation.gridEvoSeed = randomSeed();
  generation.gridEvoStages = null;
  generation.gridEvoIndex = 0;
}

/** What the map shows on a new mount of `document`. */
export function initializeDisplay(display: DisplayState, document: CityDocument): void {
  display.showSelectionLabels = false;
  display.viewCenter = [0, 0];
  display.notice = "";
  display.hideBuildings = false;
  /** Stage ⑬. Same document as ⑫; the town drawing omits intramural roads and block lanes. */
  display.hideStreetLines = false;
  display.showBlockMesh = false;
  display.showGridLines = false;
  display.gridEvoLayers = { showCells: true, showDelaunay: false, showSites: true };
  display.halfView = document.frame.extentMeters / 2;
}
