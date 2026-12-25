import type { DecorationUi } from "@/city-editor/components/decorationControls";
import type { DocumentPanelUi } from "@/city-editor/components/documentPanel";
import type { GenerationPanelUi } from "@/city-editor/components/generationPanel";
import type { ToolPaletteUi } from "@/city-editor/components/toolPalette";
import { restoreFixedCrossingApproaches } from "@/city-editor/generators/fixedApproachAdoption";
import { clone } from "@/city-editor/generators/mesh";
import { pickCityMap } from "@/city-editor/services/io/cityEditorFile";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationStage } from "@/city-editor/types/generation";
import type { TerrainRiverCorridor } from "@/city-editor/types/terrain";
import { editorText } from "@/i18n/editorMessages";
import { type ContextMenuContext, createContextMenuController } from "./contextMenu";
import { createDocumentIOController, type DocumentIOContext } from "./documentIO";
import { createEditingController, type EditingContext } from "./editing";
import { createGenerationController, type GenerationContext } from "./generation";
import { createGenerationPlaybackController, type GenerationPlaybackContext } from "./generationPlayback";
import { createGridPreviewController, type GridPreviewContext } from "./gridPreview";
import { createHistoryController, type HistoryContext } from "./history";
import { createInspectorController, type InspectorContext } from "./inspector";
import { createLayersController, type LayersContext } from "./layers";
import { createMapDisplayController, type MapDisplayContext } from "./mapDisplay";
import { createSpatialIndexController, type SpatialIndexContext } from "./spatialIndex";
import { type BrushesContext, createBrushesController } from "./tools/brushes";
import { createDragCompletionController, type DragCompletionContext } from "./tools/dragCompletion";
import { commitDrawnLedger, ledgerRejectText } from "./tools/ledgerTool";
import { createRoutesController, type RoutesContext } from "./tools/routes";
import { createSelectionController, type SelectionContext } from "./tools/selection";
import { commitDrawnWay, wayRejectText } from "./tools/wayTool";

/**
 * One mounted mesh editor: its state, its windows and its commands in one object. Each controller names the part of
 * it that it uses in its own context type. The page fills it in while it mounts, so a controller must read it when a
 * command runs, never when the controller is created (`scope` and `controls` are there from the start).
 */
export type EditorContext = BrushesContext &
  ContextMenuContext &
  DocumentIOContext &
  DragCompletionContext &
  EditingContext &
  GenerationContext &
  GenerationPlaybackContext &
  GridPreviewContext &
  HistoryContext &
  InspectorContext &
  LayersContext &
  MapDisplayContext &
  RoutesContext &
  SelectionContext &
  SpatialIndexContext & {
    toolUi: ToolPaletteUi;
    documentUi: DocumentPanelUi;
    generationUi: GenerationPanelUi;
    decorationUi: DecorationUi;
  };

export type EditorCommands = ReturnType<typeof createEditorCommands>;

/** The commands of every controller, and those that need more than one of them. */
export function createEditorCommands(editor: EditorContext) {
  const { scope, documents, interaction, display } = editor;
  const mapDisplay = createMapDisplayController(editor);
  const generationRuns = createGenerationController(editor);
  const inspectorWindow = createInspectorController(editor);

  function syncPanels(): void {
    editor.generationUi.syncStepControls();
    editor.generationUi.biomeControls.sync();
    editor.generationUi.appearanceControls.sync();
    editor.generationUi.forestControls.sync();
  }

  function refresh(): void {
    syncPanels();
    mapDisplay.refresh();
    editor.documentUi.syncMarketControls();
    editor.syncCity3d();
  }

  /**
   * Everything refresh() does except the map redraw. Ward/sea painting calls
   * this directly after finishing a stroke, since it already kept the SVG
   * current itself (patchFaceRender) and a redrawMap() pass here would just
   * redo, over the whole mesh, work already done for the touched cells.
   */
  function refreshUiOnly(): void {
    syncPanels();
    mapDisplay.refreshUiOnly();
  }

  function redrawMap(): void {
    mapDisplay.redrawMap();
    editor.syncCity3d();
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

  function renderInspector(): void {
    editor.toolUi.facilityPanel.sync();
    inspectorWindow.renderInspector();
  }

  function syncGenerateControls(): void {
    generationRuns.syncGenerateControls();
    editor.generationUi.syncStepControls();
  }

  function generateFromEdits(): void {
    mapDisplay.cancelFarmland();
    generationRuns.generateFromEdits();
  }

  function rerunLastStage(): void {
    mapDisplay.cancelFarmland();
    generationRuns.rerunLastStage();
  }

  function runCompleteGeneration(): void {
    mapDisplay.cancelFarmland();
    generationRuns.runCompleteGeneration();
  }

  function runGenerationStage(stage: GenerationStage): void {
    mapDisplay.cancelFarmland();
    generationRuns.runGenerationStage(stage);
  }

  function syncWayList(): void {
    editor.toolUi.wayUi.sync(documents.documentState.terrain?.ways ?? []);
  }

  function syncLedgerList(): void {
    const { terrain, freeform } = documents.documentState;
    editor.toolUi.ledgerUi.sync(
      interaction.tool,
      (terrain?.features ?? []).filter((feature): feature is TerrainRiverCorridor => feature.kind === "riverCorridor"),
      freeform?.zones ?? []
    );
  }

  function finishLedger(): void {
    const placed = commitDrawnLedger(documents.documentState, interaction);
    if ("error" in placed) {
      showNotice(ledgerRejectText(placed.error));
      mapDisplay.updateLedgerPreview();
      return;
    }
    editor.commit(
      placed.document,
      editorText(interaction.tool === "zone" ? "cityEditor.messages.zoneFinish" : "cityEditor.messages.freeRiverFinish")
    );
  }

  function finishWay(): void {
    const placed = commitDrawnWay(documents.documentState, interaction);
    if ("error" in placed) {
      showNotice(wayRejectText(placed.preview));
      mapDisplay.updateWayPreview();
      return;
    }
    editor.commit(placed.document, editorText("cityEditor.messages.wayFinish"));
  }

  /** The document as drawn and exported: its fixed crossing approaches, as far as the current contract allows them. */
  function documentForOutput(current: CityDocument): CityDocument {
    const { fixedApproachProvider } = editor;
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

  const documentIO = createDocumentIOController(editor);
  async function importDocument(): Promise<void> {
    const current = scope.ticket("import");
    const parsed = await pickCityMap(editor.fixedApproachProvider);
    if (!current()) return;
    documentIO.applyImportedMap(parsed);
  }

  return {
    ...createSpatialIndexController(editor),
    ...createEditingController(editor),
    ...createHistoryController(editor),
    ...createLayersController(editor),
    ...createContextMenuController(editor),
    ...createBrushesController(editor),
    ...createRoutesController(editor),
    ...createSelectionController(editor),
    ...createDragCompletionController(editor),
    ...createGridPreviewController(editor),
    ...createGenerationPlaybackController(editor),
    ...documentIO,
    ...inspectorWindow,
    ...mapDisplay,
    ...generationRuns,
    // Below: the commands that replace a controller's own of the same name, and the page-wide ones.
    refresh,
    refreshUiOnly,
    redrawMap,
    renderInspector,
    syncGenerateControls,
    generateFromEdits,
    rerunLastStage,
    runCompleteGeneration,
    runGenerationStage,
    showNotice,
    syncWayList,
    syncLedgerList,
    finishLedger,
    finishWay,
    documentForOutput,
    importDocument
  };
}
