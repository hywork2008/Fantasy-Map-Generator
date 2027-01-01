import { clamp, createEditorControls } from "@/city-editor/components/editorControls";
import type { EditorLanguageLifetime } from "@/city-editor/components/languagePanel";
import { createModeSwitch } from "@/city-editor/components/modeSwitch";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { createVectorDocument, createVectorExample } from "@/city-editor/generators/vector/document";
import { clearFabricHouse, detachFabricHouse } from "@/city-editor/generators/vector/editing/fabricHouses";
import { detachFabricLine } from "@/city-editor/generators/vector/editing/fabricLines";
import type { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { beginEditorMount } from "@/city-editor/services/editorLifetime";
import { exportCityMap, readCityMap } from "@/city-editor/services/io/cityEditorFile";
import { restoreLegacyCopy } from "@/city-editor/services/io/vector/legacyCopy";
import type { VectorRecipe } from "@/city-editor/services/io/vector/share";
import {
  type LandUseMode,
  readLandUseViewPreferences,
  writeLandUseViewPreferences
} from "@/city-editor/services/landUseViewPreferences";
import { drawVectorMap } from "@/city-editor/services/vectorMapDrawing";
import { createVectorPlanPreparation } from "@/city-editor/services/vectorPlanPreparation";
import { VECTOR_RELEASE_CHANNEL } from "@/city-editor/services/vectorRelease";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { FixedApproachProvider } from "@/city-editor/types/contracts/fixedApproachAdoption";
import type { CityDocument } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import { evaluateCeDocumentCoverage } from "@/city-simulator/core/ceImport";
import { openCitySimulatorWithDocument } from "@/city-simulator/core/handoff";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { createVectorCitySettingsPanel } from "./VectorCitySettingsPanel";
import { createVectorEditPanel } from "./VectorEditPanel";
import { createVectorEnvironmentPanel } from "./VectorEnvironmentPanel";
import { createVectorFabricHousePanel } from "./VectorFabricHousePanel";
import { createVectorGenerationPanel } from "./VectorGenerationPanel";
import { createVectorLandmarkPanel } from "./VectorLandmarkPanel";
import { createVectorLedgerPanel } from "./VectorLedgerPanel";
import { createVectorMarketAreaPanel } from "./VectorMarketAreaPanel";
import { createVectorObjectPanel } from "./VectorObjectPanel";
import { createVectorPlacementPanel } from "./VectorPlacementPanel";
import { createVectorPresentationPanel, vectorViewExtent } from "./VectorPresentationPanel";
import { createVectorReferenceOverlayPanel } from "./VectorReferenceOverlayPanel";
import { createVectorShipPanel } from "./VectorShipPanel";
import { createVectorTerrainSculptPanel } from "./VectorTerrainSculptPanel";
import { createVectorWorkbench } from "./VectorWorkbench";
import { createVectorLandRelay } from "./vectorLandRelay";
import { createVectorLandUseJobs, lacksVectorLandUse } from "./vectorLandUseJobs";
import { attachVectorMeasure } from "./vectorMeasure";

export interface VectorEditorSession {
  generationInput?: import("@/city-editor/generators/vector/generation/editorInput").VectorEditorGenerationInput;
  history: VectorDocumentHistory;
  sourceDescriptor?: BurgSiteDescriptor;
  sourceDocument?: CityDocument;
  sharedRecipe?: VectorRecipe;
  sharedStage?: VectorStage;
  shareError?: boolean;
  /** Generate the city once the editor is shown: an FMG city handed over to the meshless editor (P9k-1). */
  generateOnOpen?: boolean;
}

export function mountVectorCityEditor(
  root: HTMLElement,
  session: VectorEditorSession,
  options: {
    lifetime: EditorLanguageLifetime;
    fixedApproachProvider?: FixedApproachProvider;
    returnToMesh(): void;
    openMeshDocument(document: CityDocument): void;
    openSharedLink?(): void;
  }
): () => void {
  const scope = beginEditorMount(root);
  options.lifetime.attach(scope);
  scope.listen(window, "hashchange", () => {
    if (location.hash.startsWith("#vector.")) options.openSharedLink?.();
  });
  root.dataset.documentFormat = "fmg-vector-city";
  scope.own(() => {
    delete root.dataset.documentFormat;
  });
  const { floatingWindow, makeButton } = createEditorControls(scope);
  const layout = document.createElement("div");
  layout.className = "ce-vector-editor";
  const status = document.createElement("output");
  status.className = "ce-status ce-vector-status";
  status.setAttribute("aria-live", "polite");
  const map = document.createElement("main");
  map.className = "ce-vector-map";
  const toolsWindow = floatingWindow("ce-toolbar ce-vector-tools", editorText("cityEditor.messages.tools"));
  const documentWindow = floatingWindow("ce-document ce-vector-document", editorText("cityEditor.messages.document"));
  const generateWindow = floatingWindow("ce-generate ce-vector-generate", editorText("cityEditor.messages.generate"));
  const inspectorWindow = floatingWindow(
    "ce-inspector ce-vector-inspector",
    editorText("cityEditor.messages.inspector")
  );
  const objectsWindow = floatingWindow("ce-groups", editorText("cityEditor.messages.objects"));
  const historyWindow = floatingWindow("ce-history", editorText("cityEditor.messages.history"));
  objectsWindow.setCollapsed(true);
  historyWindow.setCollapsed(true);
  inspectorWindow.setCollapsed(true);
  const createTabDeck = (
    container: HTMLElement,
    tabs: readonly { id: string; label: string }[],
    tabBarClass = "ce-vector-tabs",
    onSelect?: (id: string) => void
  ) => {
    const bar = document.createElement("div");
    bar.className = tabBarClass;
    bar.setAttribute("role", "tablist");
    const panels = new Map<string, HTMLDivElement>();
    const buttons = new Map<string, HTMLButtonElement>();
    const selectTab = (activeId: string) => {
      for (const [id, btn] of buttons) {
        btn.setAttribute("aria-selected", id === activeId ? "true" : "false");
      }
      for (const [id, panel] of panels) {
        panel.hidden = id !== activeId;
      }
      onSelect?.(activeId);
    };
    for (const tab of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.dataset.vectorTab = tab.id;
      btn.textContent = tab.label;
      scope.listen(btn, "click", () => selectTab(tab.id));
      buttons.set(tab.id, btn);
      bar.append(btn);
      const panel = document.createElement("div");
      panel.className = "ce-vector-tabpanel ce-vector-panel-body";
      panel.dataset.vectorTabPanel = tab.id;
      panel.setAttribute("role", "tabpanel");
      panels.set(tab.id, panel);
    }
    container.append(bar, ...panels.values());
    if (tabs.length) selectTab(tabs[0].id);
    return { panels, buttons, selectTab };
  };
  scope.listen(
    map,
    "wheel",
    event => {
      const svg = map.querySelector<SVGSVGElement>(".ce-vector-svg");
      if (!svg) return;
      const [x, y, width, height] = svg.getAttribute("viewBox")!.split(/\s+/).map(Number);
      const rect = svg.getBoundingClientRect();
      const size = Math.min(rect.width, rect.height);
      if (!(width > 0 && height > 0 && size > 0)) return;
      event.preventDefault();
      const extent = vectorViewExtent(svg, width);
      const nextWidth = clamp(width * Math.exp(event.deltaY * 0.0012), extent / 20, extent);
      const scale = nextWidth / width;
      const nextHeight = height * scale;
      // Keep the map point under the cursor fixed, including letterboxed viewports.
      const centerX = x + width / 2 + ((event.clientX - rect.left - rect.width / 2) * (width - nextWidth)) / size;
      const centerY = y + height / 2 + ((event.clientY - rect.top - rect.height / 2) * (height - nextHeight)) / size;
      svg.setAttribute("viewBox", `${centerX - nextWidth / 2} ${centerY - nextHeight / 2} ${nextWidth} ${nextHeight}`);
    },
    { passive: false }
  );
  // Middle-button drag pans the 2D map, as in the mesh editor.
  let pan: { id: number; x: number; y: number } | undefined;
  scope.listen(map, "pointerdown", event => {
    if (event.button !== 1) return;
    event.preventDefault();
    pan = { id: event.pointerId, x: event.clientX, y: event.clientY };
    map.setPointerCapture?.(event.pointerId);
    map.style.cursor = "grabbing";
  });
  scope.listen(map, "pointermove", event => {
    if (!pan || event.pointerId !== pan.id) return;
    const svg = map.querySelector<SVGSVGElement>(".ce-vector-svg");
    const rect = svg?.getBoundingClientRect();
    if (!svg || !rect || !(rect.width > 0 && rect.height > 0)) return;
    const [x, y, width, height] = svg.getAttribute("viewBox")!.split(/\s+/).map(Number);
    const unitsPerPixel = Math.max(width / rect.width, height / rect.height);
    const nextX = x - (event.clientX - pan.x) * unitsPerPixel;
    const nextY = y - (event.clientY - pan.y) * unitsPerPixel;
    pan.x = event.clientX;
    pan.y = event.clientY;
    svg.setAttribute("viewBox", `${nextX} ${nextY} ${width} ${height}`);
  });
  const endPan = (event: PointerEvent) => {
    if (!pan || event.pointerId !== pan.id) return;
    pan = undefined;
    map.style.cursor = "";
  };
  scope.listen(map, "pointerup", endPan);
  scope.listen(map, "pointercancel", endPan);
  scope.listen(map, "auxclick", event => {
    if (event.button === 1) event.preventDefault();
  });
  attachVectorMeasure(scope, map, text => {
    status.textContent = text;
  });
  let environmentPanel: ReturnType<typeof createVectorEnvironmentPanel> | undefined;
  let placementPanel: ReturnType<typeof createVectorPlacementPanel> | undefined;
  let objectPanel: ReturnType<typeof createVectorObjectPanel> | undefined;
  let marketPanel: ReturnType<typeof createVectorMarketAreaPanel> | undefined;
  let shipPanel: ReturnType<typeof createVectorShipPanel> | undefined;
  const shipsEmptyNote = document.createElement("p");
  shipsEmptyNote.className = "ce-vector-inspector-empty";
  shipsEmptyNote.dataset.vectorShipsEmpty = "";
  shipsEmptyNote.textContent = editorText("cityEditor.vector.ships.errors.ship-harbor-required");
  let ledgerPanel: ReturnType<typeof createVectorLedgerPanel> | undefined;
  let landmarkPanel: ReturnType<typeof createVectorLandmarkPanel> | undefined;
  let housePanel: ReturnType<typeof createVectorFabricHousePanel> | undefined;
  let editPanel: ReturnType<typeof createVectorEditPanel> | undefined;
  let generationPanel: ReturnType<typeof createVectorGenerationPanel> | undefined;
  let citySettingsPanel: ReturnType<typeof createVectorCitySettingsPanel> | undefined;
  let terrainSculptPanel: ReturnType<typeof createVectorTerrainSculptPanel> | undefined;
  let referenceOverlayPanel: ReturnType<typeof createVectorReferenceOverlayPanel> | undefined;
  let syncGenerateTabs: ((switchToTerrain?: boolean) => void) | undefined;
  let workbench: ReturnType<typeof createVectorWorkbench> | undefined;
  const plans = createVectorPlanPreparation();
  scope.own(plans.dispose);
  const refresh = () => {
    const current = session.history.peek();
    plans.request(current);
    stopCopy();
    copyCandidate = undefined;
    adoptCopy.disabled = true;
    restoreCopy.disabled = !current.legacyCopy;
    if (current.legacyCopy) showCopyReport(current.legacyCopy.report);
    else copyList.replaceChildren();
    undo.disabled = !session.history.canUndo;
    redo.disabled = !session.history.canRedo;
    editPanel?.refresh();
    placementPanel?.refresh();
    objectPanel?.refresh();
    housePanel?.refresh();
    environmentPanel?.refresh();
    marketPanel?.refresh();
    shipPanel?.refresh();
    shipsEmptyNote.hidden = !!current.environment?.harbor;
    ledgerPanel?.refresh();
    landmarkPanel?.refresh();
    generationPanel?.refresh();
    citySettingsPanel?.refresh();
    terrainSculptPanel?.refresh();
    referenceOverlayPanel?.refresh();
    syncGenerateTabs?.();
    workbench?.refresh();
    landUse.sync();
    syncLandUse();
    status.textContent = editorText("cityEditor.vector.summary", {
      paths: Object.keys(current.paths).length,
      nodes: Object.keys(current.connections.nodes).length,
      revision: current.revision
    });
  };
  const newDocument = makeButton(editorText("cityEditor.vector.newDocument"), () => {
    scope.invalidate("import");
    session.history.commit(createVectorDocument(), editorText("cityEditor.vector.newDocument"));
    refresh();
  });
  const sample = makeButton(editorText("cityEditor.vector.loadExample"), () => {
    scope.invalidate("import");
    session.history.commit(createVectorExample(), editorText("cityEditor.vector.loadExample"));
    refresh();
  });
  sample.className = "ce-vector-example";
  const undo = makeButton(editorText("cityEditor.vector.undo"), () => {
    scope.invalidate("import");
    session.history.undo();
    refresh();
  });
  undo.className = "ce-vector-undo";
  const redo = makeButton(editorText("cityEditor.vector.redo"), () => {
    scope.invalidate("import");
    session.history.redo();
    refresh();
  });
  redo.className = "ce-vector-redo";
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.setAttribute("aria-label", editorText("cityEditor.vector.openDocument"));
  file.className = "ce-vector-file";
  scope.listen(file, "change", async () => {
    const current = scope.ticket("import");
    const selected = file.files?.[0];
    file.value = "";
    const imported = await readCityMap(selected, options.fixedApproachProvider);
    if (!current()) return;
    if (!imported) {
      status.textContent = editorText("cityEditor.vector.invalidDocument");
      return;
    }
    if (imported.source !== "vector-city") {
      options.openMeshDocument(imported.document);
      return;
    }
    session.history.commit(imported.document, editorText("cityEditor.vector.openDocument"));
    refresh();
  });
  const save = makeButton(editorText("cityEditor.vector.saveDocument"), async () => {
    // The open land being split goes into the saved document (ce-meshless-deferred-land-use.md §2.2).
    const current = scope.ticket("vector-save");
    await landUse.whenLandUseReady();
    if (current()) exportCityMap(session.history.document);
  });
  save.className = "ce-vector-save";
  const openSimulator = makeButton(editorText("cityEditor.vector.openCitySimulator"), () => {
    openCitySimulatorWithDocument(session.history.document);
  });
  openSimulator.className = "ce-vector-open-simulator";
  const checkComfort = makeButton(editorText("cityEditor.vector.checkComfort"), () => {
    const { imported, coverage } = evaluateCeDocumentCoverage(session.history.document);
    status.textContent = editorText("cityEditor.vector.comfortSummary")
      .replace("{comfort}", String(Math.round(coverage.averageComfort * 100)))
      .replace("{shops}", String(imported.shops.length))
      .replace("{bakery}", String(Math.round(coverage.byType.bakery.coverageRatio * 100)))
      .replace("{well}", String(Math.round(coverage.byType.well.coverageRatio * 100)));
  });
  checkComfort.className = "ce-vector-check-comfort";
  const back = makeButton(editorText("cityEditor.vector.returnToMesh"), options.returnToMesh);
  back.className = "ce-vector-return";
  const actions = document.createElement("div");
  actions.className = "ce-vector-panel-actions";
  actions.append(newDocument, sample, file, save, openSimulator, checkComfort, back);
  const historyActions = document.createElement("div");
  historyActions.className = "ce-vector-panel-actions";
  historyActions.append(undo, redo);
  historyWindow.content.append(historyActions);
  const release = document.createElement("p");
  release.className = "ce-vector-release-status";
  release.dataset.releaseChannel = VECTOR_RELEASE_CHANNEL;
  release.textContent = editorText("cityEditor.vector.release.preview");
  release.style.cssText = "margin:0;font-size:10.5px;opacity:0.75";
  // The town's open land, split after the town (ce-meshless-deferred-land-use.md §4.2, §4.3).
  const landUseText = (key: string) => editorText(`cityEditor.vector.landUse.${key}` as EditorMessageKey);
  const landUseBox = document.createElement("fieldset"),
    landUseLegend = document.createElement("legend"),
    landUseModeRow = document.createElement("label"),
    landUseModeSelect = document.createElement("select"),
    landUseVisibleRow = document.createElement("label"),
    landUseVisible = document.createElement("input"),
    landUseStatus = document.createElement("output");
  landUseBox.dataset.vectorLandUse = "";
  landUseBox.style.cssText = "display:flex;flex-direction:column;gap:6px;margin:10px 0";
  landUseLegend.textContent = landUseText("title");
  landUseModeSelect.dataset.landUseField = "mode";
  for (const value of ["background", "on-demand"] as LandUseMode[]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = landUseText(`modes.${value}`);
    landUseModeSelect.append(option);
  }
  landUseModeRow.append(landUseText("mode"), landUseModeSelect);
  landUseVisible.type = "checkbox";
  landUseVisible.dataset.landUseField = "visible";
  landUseVisibleRow.append(landUseVisible, landUseText("visible"));
  landUseStatus.setAttribute("aria-live", "polite");
  const landUseAdd = makeButton(landUseText("add"), () => {
    landUse.add();
    syncLandUse();
  });
  landUseAdd.dataset.landUseAction = "add";
  landUseBox.append(landUseLegend, landUseModeRow, landUseAdd, landUseVisibleRow, landUseStatus);
  {
    const prefs = readLandUseViewPreferences();
    landUseModeSelect.value = prefs.landUseMode;
    landUseVisible.checked = prefs.visible;
  }
  function syncLandUse() {
    const background = landUseModeSelect.value === "background";
    landUseAdd.hidden = background;
    landUseAdd.disabled = landUse.running || !lacksVectorLandUse(session.history.peek());
  }
  const landUse = createVectorLandUseJobs(
    scope,
    session.history,
    (key, source) => {
      if (key !== session.history.currentEntryKey) return;
      environmentPanel?.refresh();
      // Hidden open land changes no drawing: the views only take the dressed document over.
      const unchanged =
        !readLandUseViewPreferences().visible && presentation.replaceUndrawn(source, session.history.peek());
      // Drawn in place: no step is added, and what is being drawn or selected is kept.
      if (!unchanged) workbench?.redraw();
      syncLandUse();
    },
    state => {
      landUseStatus.textContent = state === "idle" ? "" : landUseText(state);
      syncLandUse();
    }
  );
  scope.listen(landUseModeSelect, "change", () => {
    writeLandUseViewPreferences({
      ...readLandUseViewPreferences(),
      landUseMode: landUseModeSelect.value as LandUseMode
    });
    landUse.sync();
    syncLandUse();
  });
  scope.listen(landUseVisible, "change", () => {
    writeLandUseViewPreferences({ ...readLandUseViewPreferences(), visible: landUseVisible.checked });
    workbench?.redraw();
    presentation.redraw();
  });
  const landRelay = createVectorLandRelay(
    scope,
    session.history,
    doc => {
      session.history.commit(doc, editorText("cityEditor.vector.settings.changeLandCover"));
      refresh();
    },
    state => {
      landUseStatus.textContent = state === "idle" ? "" : landUseText(state);
    }
  );
  documentWindow.content.append(actions);
  const viewport = document.createElement("div"),
    threeHost = document.createElement("div");
  viewport.className = "ce-vector-viewport";
  threeHost.className = "ce-vector-three";
  viewport.append(
    map,
    threeHost,
    createModeSwitch(scope, "meshless", () => options.returnToMesh())
  );
  layout.append(
    viewport,
    toolsWindow.root,
    documentWindow.root,
    generateWindow.root,
    inspectorWindow.root,
    objectsWindow.root,
    historyWindow.root,
    status
  );
  root.append(layout);
  const selectMapObject = (id: string, hint?: { kind?: string; featureKind?: string; pieceRole?: string }) => {
    const doc = session.history.peek();
    inspectorWindow.setCollapsed(false);
    housePanel?.selectObject(id, hint);
    placementPanel?.select(id);
    objectPanel?.select(id);
    if (shipPanel?.select(id)) return;
    const feature = Object.values(doc.environment?.features ?? {}).find(
      f => f.id === id || f.pieces.some(p => p.id === id)
    );
    if (feature) environmentPanel?.select(feature.id);
    else if (doc.regions[id]) environmentPanel?.select(id);
  };
  const presentation = createVectorPresentationPanel(
    scope,
    documentWindow.content,
    map,
    threeHost,
    () => session.history.document,
    id => {
      // Selection reads the current snapshot without copying it (see the block fabric scaling plan, S2.0).
      const doc = session.history.peek();
      inspectorWindow.setCollapsed(false);
      if (housePanel?.select(id)) {
        workbench?.selectHouse(id);
        return;
      }
      const pathId = doc.paths[id]
        ? id
        : (doc.connections.bridges[id]?.roadPathId ?? doc.connections.nodes[id]?.anchors[0]?.pathId);
      if (pathId) workbench?.select(pathId);
      if (!doc.paths[id]) {
        workbench?.selectObject(id);
        selectMapObject(id);
      }
    },
    () => landUse.whenLandUseReady(),
    layout,
    () => workbench?.flushRedraw()
  );
  documentWindow.content.append(landUseBox);
  referenceOverlayPanel = createVectorReferenceOverlayPanel(scope, documentWindow.content, map, () =>
    session.history.peek()
  );
  const copyStatus = document.createElement("output"),
    copyList = document.createElement("ul");
  let copyCandidate: VectorCityDocument | undefined;
  function showCopyReport(rows: NonNullable<VectorCityDocument["legacyCopy"]>["report"]) {
    const counts = { converted: 0, snapshot: 0, unsupported: 0 };
    for (const row of rows) counts[row.status]++;
    copyStatus.textContent = `${editorText("cityEditor.vector.presentation.copyReview")} ${Object.entries(counts)
      .map(([key, value]) => `${key}: ${value}`)
      .join(" / ")}`;
    copyList.replaceChildren(
      ...rows.map(row => {
        const li = document.createElement("li");
        li.textContent = `${row.status}: ${row.category} (${row.id}) — ${row.reason}`;
        return li;
      })
    );
  }
  let copyWorker: Worker | undefined, copyTimer: number | undefined;
  const stopCopy = () => {
    scope.invalidate("vector-copy");
    copyWorker?.terminate();
    copyWorker = undefined;
    if (copyTimer !== undefined) clearTimeout(copyTimer);
    copyTimer = undefined;
  };
  scope.own(stopCopy);
  scope.listen(
    documentWindow.root,
    "click",
    () => {
      if (copyWorker) {
        stopCopy();
        copyStatus.textContent = "";
      }
    },
    { capture: true }
  );
  const copyButton = makeButton(editorText("cityEditor.vector.presentation.copyLegacy"), () => {
    scope.invalidate("import");
    stopCopy();
    const source = session.sourceDocument;
    if (!source) return;
    copyCandidate = undefined;
    adoptCopy.disabled = true;
    copyStatus.textContent = editorText("cityEditor.vector.presentation.loading");
    const current = scope.ticket("vector-copy"),
      entry = session.history.currentEntryKey;
    try {
      const worker = new Worker(new URL("../../services/vectorCopyWorker.ts", import.meta.url), { type: "module" });
      copyWorker = worker;
      const fail = () => {
        worker.terminate();
        if (current()) {
          copyWorker = undefined;
          copyStatus.textContent = editorText("cityEditor.vector.presentation.failed");
        }
        if (copyTimer !== undefined) clearTimeout(copyTimer);
      };
      copyTimer = window.setTimeout(fail, 60000);
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        worker.terminate();
        if (copyTimer !== undefined) clearTimeout(copyTimer);
        if (!current() || entry !== session.history.currentEntryKey) return;
        copyWorker = undefined;
        if (data.error) {
          copyStatus.textContent = editorText("cityEditor.vector.presentation.failed");
          return;
        }
        try {
          assertVectorDocument(data.document);
          copyCandidate = data.document;
          showCopyReport(data.report);
          adoptCopy.disabled = false;
        } catch {
          copyStatus.textContent = editorText("cityEditor.vector.presentation.failed");
        }
      };
      worker.postMessage(source);
    } catch {
      copyStatus.textContent = editorText("cityEditor.vector.presentation.failed");
    }
  });
  copyButton.disabled = !session.sourceDocument;
  const adoptCopy = makeButton(editorText("cityEditor.vector.presentation.adoptCopy"), () => {
    if (!copyCandidate) return;
    session.history.commit(copyCandidate, editorText("cityEditor.vector.presentation.adoptCopy"));
    copyCandidate = undefined;
    adoptCopy.disabled = true;
    refresh();
  });
  adoptCopy.disabled = true;
  const restoreCopy = makeButton(editorText("cityEditor.vector.presentation.restoreLegacy"), () => {
    const source = restoreLegacyCopy(session.history.document, options.fixedApproachProvider);
    if (source) options.openMeshDocument(source);
  });
  const cancelCopy = makeButton(editorText("cityEditor.vector.presentation.cancelCopy"), () => {
    copyCandidate = undefined;
    adoptCopy.disabled = true;
    stopCopy();
    copyList.replaceChildren();
    copyStatus.textContent = "";
  });
  const legacyMigration = document.createElement("details");
  legacyMigration.className = "ce-vector-subdetails";
  legacyMigration.dataset.vectorLegacyMigration = "";
  const legacyMigrationTitle = document.createElement("summary");
  legacyMigrationTitle.textContent = editorText("cityEditor.vector.presentation.copyLegacy");
  const legacyMigrationBody = document.createElement("div");
  legacyMigrationBody.className = "ce-vector-panel-body";
  legacyMigrationBody.style.marginTop = "6px";
  legacyMigrationBody.append(copyButton, adoptCopy, cancelCopy, restoreCopy, copyStatus, copyList);
  legacyMigration.append(legacyMigrationTitle, legacyMigrationBody);
  documentWindow.content.append(legacyMigration, release);
  // The city settings are the meshless editor's own: a city opened without the mesh editor's settings starts
  // from the editor defaults (and its FMG site, if linked), so nothing has to be set in the mesh editor first.
  session.generationInput ??= {
    seed: session.history.document.recipe.seed,
    settings: {
      ...defaultGenerationSettings(),
      ...((session.sourceDescriptor ?? session.history.document.site?.descriptor)
        ? { descriptor: session.sourceDescriptor ?? session.history.document.site?.descriptor }
        : {})
    },
    frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 }
  };
  const genQuickHost = document.createElement("div");
  generateWindow.content.append(genQuickHost);
  const genTabs = createTabDeck(generateWindow.content, [
    { id: "basic", label: "Basic" },
    { id: "terrain", label: "Terrain" },
    { id: "walls", label: "Walls" },
    { id: "advanced", label: "Adv" }
  ]);
  syncGenerateTabs = (switchToTerrain = false) => {
    const isTerrain = session.generationInput?.settings.mode === "terrain";
    const wallsBtn = genTabs.buttons.get("walls");
    if (wallsBtn) {
      wallsBtn.disabled = isTerrain;
      wallsBtn.hidden = isTerrain;
    }
    if (isTerrain && (switchToTerrain || wallsBtn?.getAttribute("aria-selected") === "true")) {
      genTabs.selectTab("terrain");
    }
  };
  syncGenerateTabs(session.generationInput?.settings.mode === "terrain");
  generationPanel = createVectorGenerationPanel(
    scope,
    generateWindow.content,
    map,
    () => session.history.document,
    (doc, label) => {
      scope.invalidate("import");
      // The panel commits only generation results, which the worker handed over: kept without a copy.
      session.history.adopt(doc, label);
      refresh();
    },
    () => workbench?.refresh(),
    session.sourceDescriptor ?? session.history.document.site?.descriptor,
    (doc, stage) => presentation.rendered(doc, stage),
    undefined,
    () => session.history.currentEntryKey,
    session.generationInput,
    () => session.history.peek(),
    {
      quick: genQuickHost,
      advanced: genTabs.panels.get("advanced")!
    }
  );
  citySettingsPanel = createVectorCitySettingsPanel(
    scope,
    generateWindow.content,
    session.generationInput,
    () => session.history.document,
    (doc, label) => {
      // The housing culture only restyles the houses: the open 3D view redraws its house layer in place.
      session.history.commit(doc, label);
      refresh();
    },
    () => scope.invalidate("vector-generation-input"),
    {
      hideSettlementGroup: true,
      relayLand: doc => landRelay.lay(doc),
      pendingLand: () => landRelay.pending,
      tabs: {
        basic: genTabs.panels.get("basic")!,
        terrain: genTabs.panels.get("terrain")!,
        walls: genTabs.panels.get("walls")!
      }
    }
  );
  // The plot pattern and the settlement group chosen in the generation panel turn the city settings' wall settings on
  // or off; the settlement group chosen in either panel shows in the other (docs/plan/ce-meshless-burg-group-generation.md
  // D3).
  scope.listen(generateWindow.content, "change", event => {
    const target = event.target as HTMLElement;
    const genField = target.dataset?.generationField ?? "";
    // The people too: `auto` resolves a small castle town to a fort.
    if (
      [
        "plotRegion",
        "plotFabric",
        "settlementGroup",
        "population",
        "generationMode",
        "terrainType",
        "terrainReliefClass"
      ].includes(genField)
    ) {
      citySettingsPanel?.refresh();
    }
    if (genField === "generationMode") {
      const isTerrainMode = session.generationInput?.settings.mode === "terrain";
      syncGenerateTabs?.(isTerrainMode);
      if (isTerrainMode) toolTabs.selectTab("terrain");
    }
    const citySetting = target.dataset?.citySetting ?? "";
    if (citySetting) generationPanel?.syncSettlementGroup();
    if (citySetting === "terrainArchetype" || citySetting === "terrainReliefClass") {
      generationPanel?.syncTerrainSettings();
    }
  });
  const deactivateMapTools = (except?: "terrain" | "objects" | "landmarks" | "roads") => {
    if (except !== "terrain") terrainSculptPanel?.stop();
    if (except !== "objects") objectPanel?.stop();
    if (except !== "landmarks") landmarkPanel?.stop();
    if (except !== "roads") workbench?.cancel();
  };
  const toolTabs = createTabDeck(
    toolsWindow.content,
    [
      { id: "terrain", label: editorText("cityEditor.vector.terrainSculpt.tabLabel") },
      { id: "roads", label: "Roads" },
      { id: "objects", label: "Objects" },
      { id: "markets", label: "Markets" },
      { id: "ships", label: "Ships" },
      { id: "landmarks", label: "Landmarks" },
      { id: "ledger", label: "Ledger" }
    ],
    "ce-vector-tabs ce-vector-tabs--tools",
    id => deactivateMapTools(id as "terrain" | "objects" | "landmarks" | "roads")
  );
  editPanel = createVectorEditPanel(
    scope,
    inspectorWindow.content,
    map,
    () => session.history.document,
    () => session.history.currentEntryKey,
    (doc, label) => {
      session.history.commit(doc, label);
      refresh();
    },
    () => workbench?.refresh(),
    undefined,
    doc => presentation.rendered(doc)
  );
  placementPanel = createVectorPlacementPanel(
    scope,
    inspectorWindow.content,
    () => session.history.document,
    (doc, label) => editPanel!.submit(doc, label),
    () => session.history.peek()
  );
  objectPanel = createVectorObjectPanel(
    scope,
    toolTabs.panels.get("objects")!,
    map,
    () => session.history.document,
    (doc, label) => {
      // Objects take free ground only, so nothing generated around them has to be rebuilt.
      scope.invalidate("import");
      session.history.commit(doc, label);
      refresh();
    },
    () => session.history.peek(),
    id => {
      inspectorWindow.setCollapsed(false);
      placementPanel?.select(id);
      objectPanel?.select(id);
    },
    () => deactivateMapTools("objects")
  );
  housePanel = createVectorFabricHousePanel(
    scope,
    inspectorWindow.content,
    () => session.history.peek(),
    id => {
      // Detaching keeps every record and capacity; it is committed directly, without regeneration.
      try {
        const { document: next, placementId } = detachFabricHouse(session.history.document, id);
        session.history.commit(next, editorText("cityEditor.vector.fabricHouse.detach"));
        refresh();
        placementPanel?.select(placementId);
        return editorText("cityEditor.vector.fabricHouse.detached");
      } catch (error) {
        return `${editorText("cityEditor.vector.dependencies.failed")} ${error instanceof Error ? error.message : String(error)}`;
      }
    },
    id => {
      try {
        session.history.commit(
          clearFabricHouse(session.history.document, id),
          editorText("cityEditor.vector.fabricHouse.clear")
        );
        refresh();
        return editorText("cityEditor.vector.fabricHouse.cleared");
      } catch (error) {
        return `${editorText("cityEditor.vector.dependencies.failed")} ${error instanceof Error ? error.message : String(error)}`;
      }
    },
    id => {
      try {
        const { document: next, pathId } = detachFabricLine(session.history.document, id);
        session.history.commit(next, editorText("cityEditor.vector.fabricHouse.detachLine"));
        refresh();
        workbench?.select(pathId);
        return editorText("cityEditor.vector.fabricHouse.lineDetached");
      } catch (error) {
        return `${editorText("cityEditor.vector.dependencies.failed")} ${error instanceof Error ? error.message : String(error)}`;
      }
    }
  );
  environmentPanel = createVectorEnvironmentPanel(
    scope,
    inspectorWindow.content,
    map,
    () => session.history.document,
    (doc, label) => editPanel!.submit(doc, label),
    (doc, label) => {
      scope.invalidate("import");
      session.history.commit(doc, label);
      refresh();
    },
    options.openMeshDocument,
    () => session.history.currentEntryKey,
    () => session.history.peek()
  );
  // Market areas and ships stand beside the generated city: committed directly, nothing around them is rebuilt.
  const commitBeside = (doc: VectorCityDocument, label: string) => {
    scope.invalidate("import");
    session.history.commit(doc, label);
    refresh();
  };
  marketPanel = createVectorMarketAreaPanel(
    scope,
    toolTabs.panels.get("markets")!,
    map,
    () => session.history.document,
    commitBeside,
    () => session.history.peek()
  );
  shipPanel = createVectorShipPanel(
    scope,
    toolTabs.panels.get("ships")!,
    map,
    () => session.history.document,
    commitBeside,
    () => session.history.peek()
  );
  toolTabs.panels.get("ships")!.append(shipsEmptyNote);
  // The Freeform ledger and the landmark tool (P9k-3) stand beside the generated city too.
  ledgerPanel = createVectorLedgerPanel(
    scope,
    toolTabs.panels.get("ledger")!,
    map,
    () => session.history.document,
    commitBeside,
    () => session.history.peek()
  );
  landmarkPanel = createVectorLandmarkPanel(
    scope,
    toolTabs.panels.get("landmarks")!,
    map,
    () => session.history.document,
    commitBeside,
    () => session.history.peek(),
    () => deactivateMapTools("landmarks")
  );
  terrainSculptPanel = createVectorTerrainSculptPanel(
    scope,
    toolTabs.panels.get("terrain")!,
    presentation,
    () => session.history.document,
    commitBeside,
    () => session.history.peek(),
    () => deactivateMapTools("terrain")
  );
  scope.listen(toolTabs.panels.get("roads")!, "change", event => {
    const target = event.target as HTMLElement | null;
    if (target?.dataset?.field === "tool") deactivateMapTools("roads");
  });
  workbench = createVectorWorkbench(
    scope,
    toolTabs.panels.get("roads")!,
    map,
    status,
    () => session.history.document,
    (document, label) => {
      scope.invalidate("import");
      editPanel!.submit(document, label);
    },
    doc => presentation.rendered(doc),
    () => session.history.peek(),
    id => {
      if (id) inspectorWindow.setCollapsed(false);
      if (id) housePanel?.select(id);
      else housePanel?.clear();
    },
    id => {
      inspectorWindow.setCollapsed(false);
      housePanel?.selectLine(id);
    },
    selection => {
      if (selection) selectMapObject(selection.id, selection);
      else housePanel?.clear();
    },
    {
      inspector: inspectorWindow.content,
      objects: objectsWindow.content
    }
  );
  refresh();
  if (session.history.document.legacyCopy) {
    copyList.replaceChildren(
      ...session.history.document.legacyCopy.report.map(row => {
        const li = document.createElement("li");
        li.textContent = `${row.status}: ${row.category} (${row.id}) — ${row.reason}`;
        return li;
      })
    );
  }
  if (session.sharedStage) {
    presentation.rendered(session.history.document, session.sharedStage);
    const sharedSvg = drawVectorMap(session.history.document, session.sharedStage);
    sharedSvg.style.cssText = "width:100%;height:100%;min-height:300px";
    map.replaceChildren(sharedSvg);
    session.sharedStage = undefined;
  }
  if (session.shareError) copyStatus.textContent = editorText("cityEditor.vector.presentation.invalidShare");
  if (session.sharedRecipe) {
    const recipe = session.sharedRecipe;
    session.sharedRecipe = undefined;
    presentation.replay(recipe, doc => {
      session.history.commit(doc, editorText("cityEditor.vector.presentation.replay"));
      refresh();
    });
  }
  // An FMG city handed over to the meshless editor is generated at once, with its opening settings (P9k-1).
  if (session.generateOnOpen) {
    session.generateOnOpen = false;
    generationPanel?.generateCity();
  }
  return options.lifetime.dispose.bind(options.lifetime);
}
