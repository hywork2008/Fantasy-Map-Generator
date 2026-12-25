import {
  createEditorCommands,
  type EditorCommands,
  type EditorContext
} from "@/city-editor/controllers/editorCommands";
import { generationLogPanel } from "@/city-editor/controllers/generationLogPanel";
import { bindPanelEvents } from "@/city-editor/controllers/panelEvents";
import {
  initializeDisplay,
  initializeDocuments,
  initializeGeneration,
  initializeInteraction
} from "@/city-editor/controllers/sessionDefaults";
import { createSpatialIndex } from "@/city-editor/controllers/spatialIndex";
import { bindKeyboard } from "@/city-editor/controllers/tools/keyboard";
import { bindMapAuxiliary } from "@/city-editor/controllers/tools/mapAuxiliary";
import { bindMapClick } from "@/city-editor/controllers/tools/mapClick";
import { bindMapContext } from "@/city-editor/controllers/tools/mapContext";
import { bindPointerDown } from "@/city-editor/controllers/tools/pointerDown";
import { bindPointerMove } from "@/city-editor/controllers/tools/pointerMove";
import { cityFixedApproachProvider } from "@/city-editor/generators/automaticFixedApproaches";
import { clearGenerationPreviewCache } from "@/city-editor/generators/generation/previews";
import { clone } from "@/city-editor/generators/mesh";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import {
  vectorHandoffSettings,
  vectorStandaloneSettings
} from "@/city-editor/generators/vector/generation/handoffSettings";
import { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import { clearRenderDerivedCaches } from "@/city-editor/renderers/derivedCaches";
import { beginEditorMount } from "@/city-editor/services/editorLifetime";
import { readIncomingCity } from "@/city-editor/services/io/incomingCity";
import { decodeVectorShare } from "@/city-editor/services/io/vector/share";
import type {
  DisplayState,
  DocumentsState,
  GenerationState,
  InteractionState
} from "@/city-editor/state/editorSession";
import { createDocumentsState } from "@/city-editor/state/editorSession";
import type { FixedApproachProvider } from "@/city-editor/types/contracts/fixedApproachAdoption";
import type { CityDocument } from "@/city-editor/types/document";
import type { EditorDocument } from "@/city-editor/types/editorDocument";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { editorText, setEditorPageMetadata } from "@/i18n/editorMessages";
import { changeLanguage } from "@/i18n/index";
import { type City3dView, mountCity3dView } from "./city3dView";
import { buildDocumentPanel } from "./documentPanel";
import { createEditorControls, text } from "./editorControls";
import { buildEditorLayout } from "./editorLayout";
import { buildGenerateWindow } from "./generateWindow";
import type { CityModeGrid } from "./generationModeControl";
import { buildGenerationPanel } from "./generationPanel";
import { buildGenerationStatus } from "./generationStatus";
import {
  captureLanguageUi,
  EditorLanguageLifetime,
  mountLanguagePanel,
  restoreLanguageControls,
  restoreLanguageUi
} from "./languagePanel";
import { buildManualCompletionPanel } from "./manualCompletionPanel";
import type { EditorMode } from "./modeSwitch";
import { mountOperationHelp } from "./operationHelp";
import { buildToolPalette } from "./toolPalette";
import { mountVectorCityEditor, type VectorEditorSession } from "./vector/VectorEditorPage";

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
  cityModeGrid: CityModeGrid | undefined;
  stepStatus: string;
  failureSummary: { text: string; hidden: boolean; closeHidden: boolean };
  city3d?: City3dView;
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
  /** The page opened a shared link or an FMG city: its settings are kept when the meshless editor opens. */
  let sharedSettings = false;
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
  if (!retainedLanguage) {
    clearGenerationPreviewCache();
    clearRenderDerivedCaches();
  }
  const fixedApproachProvider = options.fixedApproachProvider ?? cityFixedApproachProvider;
  initializeDocuments(documents, initialDocument, fixedApproachProvider);
  initializeInteraction(interaction);
  initializeGeneration(generation);
  initializeDisplay(display, documents.documentState);
  scope.own(releaseSession);
  if (retainedLanguage) {
    Object.assign(documents, retainedLanguage.documents);
    Object.assign(generation, retainedLanguage.generation);
    Object.assign(display, retainedLanguage.display);
    Object.assign(interaction, retainedLanguage.interaction);
  }

  // Filled in as the windows are built; see EditorContext.
  const editor = {
    root,
    scope,
    controls,
    documents,
    interaction,
    generation,
    display,
    fixedApproachProvider,
    spatialIndex: createSpatialIndex(documents.documentState.frame.blockSizeMeters * 2),
    openVectorDocument,
    syncStageUi: () => {},
    syncCity3d: () => {},
    resetCity3dCamera: () => {}
  } as unknown as EditorContext & EditorCommands;
  Object.assign(editor, createEditorCommands(editor));
  const statusUi = buildGenerationStatus(editor);
  const layout = buildEditorLayout({ root, scope, controls, openVectorDocument });
  const { canvas, toolbar, documentPanel } = layout;
  Object.assign(editor, statusUi, layout);
  // The new log panel clears its hover marks on the map at once, so it needs the layout in the editor.
  const generationLog = generationLogPanel(layout.logPanel.content, editor.hoverGenerationLogObjects);
  editor.generationLog = generationLog;
  bindPointerDown(editor);
  bindMapContext(editor);

  buildPanels();
  const generateWindow = buildGenerateWindow({
    ...editor,
    content: layout.generatePanel.content,
    statusUi,
    cityModeGrid: retainedLanguage?.cityModeGrid,
    syncCity3d: () => editor.syncCity3d()
  });
  Object.assign(editor, generateWindow);
  editor.syncGenerateControls();
  mountOperationHelp(root, scope, () => generation.generateSettings);

  bindPointerMove(editor);
  bindMapClick(editor);
  bindKeyboard({ ...editor, finishButton: editor.documentUi.finishButton });
  bindMapAuxiliary(editor);
  editor.rebuildEditorIndexes();
  const city3d = mountCity3dView({
    ...editor,
    retained: retainedLanguage?.city3d,
    isHandedOver: () => languageHandoff
  });
  editor.syncCity3d = () => city3d.sync();
  editor.resetCity3dCamera = () => city3d.resetCamera();
  mountLanguagePanel({
    host: canvas,
    scope,
    showError: editor.showNotice,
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
    if (retainedLanguage) resumeSession(retainedLanguage);
    else openInitialCity(initialDocument);
  } catch (error) {
    editor.refresh();
    editor.showNotice(
      error instanceof Error ? error.message : editorText("cityEditor.messages.couldNotLoadFMGRegionData")
    );
  }

  // The bound handle follows language rebuilds without retaining this mount's closures.
  return editorDisposer(root, languageLifetime);

  function releaseSession(): void {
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
  }

  /** The tool palette, the Document window and the Generate panel's controls, in the order they depend on each other. */
  function buildPanels(): void {
    editor.toolUi = buildToolPalette({ ...editor, toolbar: toolbar.content });
    for (const event of [
      "landmarkSelect:change",
      "landmarkAngle:change",
      "landmarkFile:change",
      "shipSelect:change",
      "shipSizeInput:input",
      "shipAngle:input"
    ] as const)
      bindPanelEvents(editor, event);
    editor.documentUi = buildDocumentPanel({
      ...controls,
      ...editor,
      toolbar,
      paintGrid: editor.toolUi.paintGrid,
      get stepStatus() {
        return editor.generationUi.stepStatus;
      },
      panelEventContext: () => editor
    });
    toolbar.content.append(
      controls.divider(),
      text(editorText("cityEditor.manualCompletion.title")),
      buildManualCompletionPanel(editor)
    );
    const { sizeLabel, gridKindLabel, hexSizeLabel, documentActions, scaleInput, smoothingModeInput, gridEvoControls } =
      editor.documentUi;
    editor.generationUi = buildGenerationPanel({
      ...controls,
      ...editor,
      documentPanel,
      sizeLabel,
      gridKindLabel,
      hexSizeLabel,
      documentActions,
      scaleInput,
      smoothingModeInput,
      gridEvoControls,
      openVectorDocument,
      restoringSession: !!retainedLanguage,
      // Set after this panel is built, so read when used.
      syncCity3d: () => editor.syncCity3d(),
      get syncStageUi() {
        return editor.syncStageUi;
      },
      set syncStageUi(value) {
        editor.syncStageUi = value;
      },
      panelEventContext: () => editor
    });
  }

  function resumeSession(retained: CityEditorLanguageSession): void {
    restoreLanguageControls(root, retained.ui);
    editor.syncGenerateControls();
    editor.syncStageUi(generation.currentStageStep);
    editor.generationUi.stepStatus.textContent = retained.stepStatus;
    statusUi.failureDebugSummary.textContent = retained.failureSummary.text;
    statusUi.failureDebugSummary.hidden = retained.failureSummary.hidden;
    statusUi.closeFailurePreview.hidden = retained.failureSummary.closeHidden;
    editor.refresh();
    for (const sample of generation.generationSamples) generationLog.append(sample, generation.generateSeed);
    if (retained.camera) city3d.restoreView(retained.camera);
    restoreLanguageUi(root, retained.ui);
  }

  /** The given document, the shared link or FMG city in the address, or a new city. */
  function openInitialCity(initialDocument: CityDocument | undefined): void {
    const incoming = initialDocument ? null : readIncomingCity();
    if (initialDocument) editor.applyImportedMap({ document: clone(initialDocument), source: "city-editor" });
    // An FMG city opens in the meshless editor, which generates it there (P9k-1, the user's decision 2026-11-30):
    // the mesh city is not generated first.
    // A shared link keeps the editor it was made in.
    const fmgSite =
      incoming?.origin === "world" && !!incoming.share.descriptor && !incoming.share.input && !incoming.share.stage;
    sharedSettings = !!incoming;
    if (incoming) editor.applyShare(incoming.share, incoming.origin, !fmgSite);
    else if (!initialDocument) editor.refresh();
    if (fmgSite) {
      editor.refresh();
      openVectorDocument(undefined, true);
    } else if (!initialDocument && options.startMode === "meshless") openVectorDocument();
  }

  function captureSession(): CityEditorLanguageSession {
    return {
      documents: { ...documents },
      generation: { ...generation, generationJob: null },
      display: { ...display },
      interaction: { ...interaction },
      ui: captureLanguageUi(root),
      lifetime: languageLifetime,
      camera: city3d.getPerformance?.()?.camera ?? null,
      cityModeGrid: generateWindow.getCityModeGrid(),
      stepStatus: editor.generationUi.stepStatus.textContent ?? "",
      failureSummary: {
        text: statusUi.failureDebugSummary.textContent ?? "",
        hidden: Boolean(statusUi.failureDebugSummary.hidden),
        closeHidden: Boolean(statusUi.closeFailurePreview.hidden)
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
}
