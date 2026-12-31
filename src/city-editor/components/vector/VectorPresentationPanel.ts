import { MODEL_QUALITIES, type ModelQuality } from "@/buildings/modelQuality";
import { mountPerformancePanel } from "@/city-editor/components/performancePanel";
import type { DirtyGridBounds } from "@/city-editor/generators/vector/editing/terrainSculpt";
import type { HeightmapGrid } from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorUrbanStages } from "@/city-editor/generators/vector/validation/urban";
import { createFogControls, readFogSettings } from "@/city-editor/renderers/fogControls";
import { createSceneryControls, readScenerySettings } from "@/city-editor/renderers/sceneryControls";
import {
  createSeasonControls,
  DEFAULT_SEASON_SETTINGS,
  type SeasonSettings
} from "@/city-editor/renderers/seasonControls";
import { createSunControls } from "@/city-editor/renderers/sunControls";
import { readSunSettings, writeSunSettings } from "@/city-editor/renderers/sunLighting";
import { VECTOR_MAP_STYLES, type VectorMapStyle } from "@/city-editor/renderers/vector/mapStyles";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { VectorSculptBrushCursor } from "@/city-editor/renderers/vector/sculptPreview";
import type {
  mountVector3d,
  Vector3dSculptCallbacks,
  VectorLighting,
  VectorPlanView
} from "@/city-editor/renderers/vector/view3d";
import {
  readModelQualityPreference,
  readSimplificationPreferences,
  writeModelQualityPreference,
  writeSimplificationPreferences
} from "@/city-editor/services/browserPreferences";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { readForestViewPreferences, writeForestViewPreferences } from "@/city-editor/services/forestViewPreferences";
import { downloadVectorBlob, serializeVectorSvg, vectorGlb, vectorPng } from "@/city-editor/services/io/vector/exports";
import { type VectorRecipe, vectorRecipe, vectorShareUrl } from "@/city-editor/services/io/vector/share";
import { landUseShown } from "@/city-editor/services/landUseViewPreferences";
import {
  drawVectorMap,
  readVectorMapStyle,
  restyledVectorMap,
  writeVectorMapStyle
} from "@/city-editor/services/vectorMapDrawing";
import type { ForestQualityPreference } from "@/city-editor/types/contracts/forest";
import type { SimplificationPreference } from "@/city-editor/types/contracts/simplification";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorWaterSource } from "@/city-editor/types/vector/relief";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import { FOREST_3D_BUDGET } from "@/city3d/forestBudget";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";

/** The 2D map's north-up view, read from its SVG viewBox (plan +y is SVG -y). */
function readPlanView(map: HTMLElement): VectorPlanView | null {
  const box = map.querySelector<SVGSVGElement>(".ce-vector-svg")?.getAttribute("viewBox")?.split(/\s+/).map(Number);
  if (box?.length !== 4 || !box.every(Number.isFinite) || !(box[2] > 0 && box[3] > 0)) return null;
  return {
    center: [box[0] + box[2] / 2, -(box[1] + box[3] / 2)],
    halfView: Math.max(box[2], box[3]) / 2
  };
}
/** Show a plan view on the 2D map, within the wheel zoom's range of the drawn extent. */
function adoptPlanView(map: HTMLElement, plan: VectorPlanView) {
  const svg = map.querySelector<SVGSVGElement>(".ce-vector-svg"),
    box = svg?.getAttribute("viewBox")?.split(/\s+/).map(Number);
  if (!svg || !box || box.length !== 4 || !(box[2] > 0)) return;
  const extent = vectorViewExtent(svg, box[2]),
    size = Math.min(extent, Math.max(extent / 20, plan.halfView * 2)),
    [x, y] = plan.center;
  svg.setAttribute("viewBox", `${x - size / 2} ${-y - size / 2} ${size} ${size}`);
}
/** The widest viewBox width of a drawn map, kept on it before its first zoom changes the viewBox. */
export function vectorViewExtent(svg: SVGSVGElement, width: number): number {
  const extent = Number(svg.dataset.viewExtent) || width;
  svg.dataset.viewExtent = String(extent);
  return extent;
}
const MODEL_QUALITY_LABELS: Record<ModelQuality, EditorMessageKey> = {
  low: "cityEditor.messages.modelQualityLow",
  standard: "cityEditor.messages.modelQualityStandard",
  high: "cityEditor.messages.modelQualityHigh"
};
const text = (key: string) => editorText(`cityEditor.vector.presentation.${key}` as EditorMessageKey);
export function createVectorPresentationPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  map: HTMLElement,
  host: HTMLElement,
  read: () => VectorCityDocument,
  onSelect?: (id: string) => void,
  /** Awaited before an export or a share: the town's open land being split (ce-meshless-deferred-land-use.md §4.2). */
  beforeExport: () => Promise<void> = async () => {},
  /** Optional full-viewport container for floating overlay widgets (Performance, Lighting & atmosphere). */
  overlayHost?: HTMLElement,
  /** Called before the 2D map is shown again after the 3D view, to finish a drawing put off while it was hidden. */
  beforeMapShown?: () => void
) {
  const box = document.createElement("fieldset"),
    legend = document.createElement("legend"),
    stage = document.createElement("select"),
    view = document.createElement("select"),
    status = document.createElement("output"),
    link = document.createElement("textarea");
  box.dataset.vectorPresentation = "";
  legend.textContent = text("title");
  stage.dataset.presentationField = "stage";
  view.dataset.presentationField = "view";
  for (const value of ["2d", "3d"]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text(value);
    view.append(option);
  }
  link.readOnly = true;
  link.rows = 2;
  link.setAttribute("aria-label", text("shareLink"));
  link.hidden = true;
  status.setAttribute("aria-live", "polite");
  status.className = "ce-vector-presentation-status";
  // The 2D map's look, in the exported pictures too; the 3D view keeps its own materials.
  const styleRow = document.createElement("label"),
    mapStyle = document.createElement("select");
  mapStyle.dataset.presentationField = "mapStyle";
  for (const value of VECTOR_MAP_STYLES) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text(`mapStyles.${value}`);
    mapStyle.append(option);
  }
  mapStyle.value = readVectorMapStyle();
  styleRow.append(text("mapStyle"), mapStyle);
  box.append(legend, view, stage, styleRow);
  parent.append(box);
  // The mesh editor's 3D display settings (P9j-1): model quality, simplification and forest quality are the editor's
  // shared preferences, the trees' month and a standalone town's latitude a preference of this view only.
  const season: SeasonSettings = { ...DEFAULT_SEASON_SETTINGS },
    display = document.createElement("details"),
    displayTitle = document.createElement("summary");
  displayTitle.textContent = text("display");
  display.dataset.vectorDisplay = "";
  display.append(displayTitle);
  const choice = (
    name: string,
    caption: string,
    values: readonly string[],
    selected: string,
    labelOf: (v: string) => string
  ) => {
    const label = document.createElement("label"),
      control = document.createElement("select");
    control.name = name;
    for (const value of values) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = labelOf(value);
      control.append(option);
    }
    control.value = selected;
    label.append(caption, control);
    display.append(label);
    return control;
  };
  const modelQuality = choice(
      "modelQuality",
      editorText("cityEditor.messages.modelQuality"),
      MODEL_QUALITIES,
      readModelQualityPreference(),
      v => editorText(MODEL_QUALITY_LABELS[v as ModelQuality])
    ),
    simplification = (["urban", "outskirts"] as const).map(region =>
      choice(
        `${region}Simplification`,
        editorText(
          region === "urban" ? "cityEditor.messages.urbanSimplification" : "cityEditor.messages.outskirtsSimplification"
        ),
        ["auto", "off"],
        readSimplificationPreferences()[region],
        v =>
          editorText(v === "off" ? "cityEditor.messages.simplificationOff" : "cityEditor.messages.simplificationAuto")
      )
    ),
    forest = choice(
      "forestQuality",
      editorText("cityEditor.forest.quality"),
      ["auto", "light", "standard", "high"],
      readForestViewPreferences().quality,
      v => editorText(`cityEditor.forest.${v}` as EditorMessageKey)
    );
  // The forest quality's limits, as the mesh editor's forest controls list them (P9j-3).
  const forestHelp = document.createElement("p"),
    forestLimits = document.createElement("details"),
    forestLimitsTitle = document.createElement("summary");
  forestHelp.textContent = editorText("cityEditor.forest.autoHelp");
  forestLimitsTitle.textContent = editorText("cityEditor.forest.limits");
  forestLimits.append(forestLimitsTitle);
  for (const tier of ["light", "standard", "high"] as const) {
    const row = document.createElement("p");
    row.textContent = `${editorText(`cityEditor.forest.${tier}`)}: ${editorText("cityEditor.forest.budget", FOREST_3D_BUDGET[tier])}`;
    forestLimits.append(row);
  }
  display.append(forestHelp, forestLimits);
  const seasonControls = createSeasonControls(
    season,
    () => {
      const descriptor = read().site?.descriptor;
      return {
        month: descriptor?.date?.month,
        climate: (descriptor?.climate?.monthlyMeanTemperatureC?.length ?? 0) >= 12
      };
    },
    (target, type, handler) => scope.listen(target, type, handler),
    () => scene?.setDisplay({ season })
  );
  // The mesh editor's lighting and atmosphere (P9j-2): the sun and its shadows, distance fog and the scenery round
  // the town, shared with its view. An FMG city shows no scenery, as there: the world map is its surroundings.
  const lighting: VectorLighting = { sun: readSunSettings(), fog: readFogSettings(), scenery: readScenerySettings() };
  if (read().site?.kind === "fmg") lighting.scenery.style = "none";
  const listen = (target: EventTarget, type: string, handler: () => void) => scope.listen(target, type, handler),
    relight = () => scene?.relight(),
    sun = createSunControls(lighting.sun, listen, () => {
      writeSunSettings(lighting.sun);
      relight();
    });
  sun.hidden = false;
  sun.append(
    createFogControls(lighting.fog, listen, relight),
    createSceneryControls(lighting.scenery, listen, relight)
  );
  display.append(seasonControls.panel);
  if (overlayHost) {
    overlayHost.append(sun);
    scope.own(() => sun.remove());
  } else {
    display.append(sun);
  }
  // The mesh editor's performance panel on the meshless map and 3D view (P9j-2).
  const performancePanel = mountPerformancePanel({
    host: overlayHost ?? box,
    map,
    scope,
    getCity: () => {
      const doc = read();
      return {
        population: doc.urban?.report.targetPopulation ?? doc.context.targetPopulation ?? null,
        city: {
          seed: doc.recipe.seed,
          frame: doc.frame,
          historicalPeriod: doc.context.historicalPeriod ?? null,
          site: doc.site?.kind ?? null,
          stage: selected
        },
        settings: { plotFabric: doc.urban?.settings.plotFabric ?? null }
      };
    },
    get3d: () => (view.value === "3d" && !host.hidden ? (scene?.getPerformance() ?? null) : null),
    getSettings: () => ({
      editor: "meshless",
      forestView: readForestViewPreferences(),
      modelQuality: readModelQualityPreference(),
      simplification: readSimplificationPreferences()
    })
  });
  scope.own(() => performancePanel.dispose());
  box.append(display);
  scope.listen(modelQuality, "change", () => {
    writeModelQualityPreference(modelQuality.value as ModelQuality);
    scene?.setDisplay({ quality: modelQuality.value as ModelQuality });
  });
  for (const control of simplification)
    scope.listen(control, "change", () => {
      const next = {
        urban: simplification[0].value as SimplificationPreference,
        outskirts: simplification[1].value as SimplificationPreference
      };
      writeSimplificationPreferences(next);
      scene?.setDisplay({ simplification: next });
    });
  scope.listen(forest, "change", () => {
    const quality = forest.value as ForestQualityPreference;
    writeForestViewPreferences({ ...readForestViewPreferences(), quality });
    scene?.setDisplay({ forestQuality: quality });
  });
  box.style.cssText = "min-width:0";
  host.hidden = true;
  let displayed = read(),
    selected: VectorStage = displayed.urban ? "housing" : "regions",
    scene: ReturnType<typeof mountVector3d> | undefined;
  let sculptCallbacks: Vector3dSculptCallbacks | null = null;
  let waterSourcesOverlay: { sources: readonly VectorWaterSource[]; selectedId: string | null } = {
    sources: [],
    selectedId: null
  };
  let floodPreviewLevel: number | null = null;
  const syncSculptToScene = (target: ReturnType<typeof mountVector3d> | undefined) => {
    if (!target) return;
    target.setSculptCallbacks?.(sculptCallbacks);
    target.setWaterSourcesOverlay?.(waterSourcesOverlay.sources, waterSourcesOverlay.selectedId);
    target.setFloodPreviewLevel?.(floodPreviewLevel);
  };
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "ce-view-toggle";
  host.parentElement?.append(toggle);
  const syncToggle = () => {
    toggle.textContent = editorText(view.value === "3d" ? "cityEditor.messages.view2d" : "cityEditor.messages.view3d");
  };
  syncToggle();
  scope.listen(toggle, "click", () => {
    view.value = view.value === "3d" ? "2d" : "3d";
    void draw3d();
  });
  scope.own(() => toggle.remove());
  // The 3D view is kept while the 2D map is shown, as in the mesh editor: switching back shows it at once, and a
  // document or stage changed meanwhile is redrawn in place, rebuilding only the layers whose inputs changed.
  let sceneDoc: VectorCityDocument | undefined, sceneStage: VectorStage | undefined;
  const release = () => {
    scope.invalidate("vector-3d");
    scene?.dispose();
    scene = sceneDoc = sceneStage = undefined;
  };
  scope.own(release);
  const showStatus = () => {
    status.textContent = scene?.warnings.length ? `${text("massing")}: ${scene.warnings.length}` : text("ready");
  };
  /** Brings the 2D map to the chosen style, unless it is in it already. */
  const restyleMap = () => {
    const shown = map.querySelector<SVGSVGElement>(".ce-vector-svg"),
      next = shown && restyledVectorMap(shown, displayed, selected);
    if (next) shown.replaceWith(next);
  };
  const draw3d = async () => {
    syncToggle();
    // The month list follows the city shown: an FMG city's month and climate, else a standalone town's latitude.
    seasonControls.refresh();
    if (view.value !== "3d") {
      scope.invalidate("vector-3d");
      // Leaving a shown 3D view hands its target and scale to the 2D map, as in the mesh editor.
      const plan = !host.hidden ? scene?.getPlanView() : null;
      beforeMapShown?.();
      restyleMap();
      if (plan) adoptPlanView(map, plan);
      host.hidden = true;
      map.hidden = false;
      status.textContent = text("ready");
      return;
    }
    const current = scope.ticket("vector-3d");
    map.hidden = true;
    host.hidden = false;
    if (scene) {
      if (sceneDoc !== displayed || sceneStage !== selected) {
        sceneDoc = displayed;
        sceneStage = selected;
        scene.update(vectorRenderData(structuredClone(landUseShown(displayed)), selected));
      }
      showStatus();
      return;
    }
    const doc = displayed,
      at = selected;
    status.textContent = text("loading");
    let mounted: ReturnType<typeof mountVector3d> | undefined;
    try {
      const { mountVector3d } = await import("@/city-editor/renderers/vector/view3d");
      if (!current()) return;
      // Model quality, simplification and forest quality are the editor's shared preferences, set in the mesh
      // editor (High, automatic LOD and automatic forest unless changed there).
      mounted = scene = mountVector3d(
        host,
        vectorRenderData(structuredClone(landUseShown(doc)), at),
        onSelect,
        readModelQualityPreference(),
        {
          simplification: readSimplificationPreferences(),
          forestQuality: readForestViewPreferences().quality,
          season,
          lighting,
          planView: readPlanView(map)
        }
      );
      sceneDoc = doc;
      sceneStage = at;
      syncSculptToScene(mounted);
      await mounted.ready;
      if (!current()) return;
      syncSculptToScene(mounted);
      showStatus();
    } catch {
      // A view that could not start is never kept, even when the request that mounted it was superseded.
      if (mounted && scene !== mounted) return;
      const latest = current();
      release();
      if (!latest) return;
      view.value = "2d";
      syncToggle();
      beforeMapShown?.();
      restyleMap();
      host.hidden = true;
      map.hidden = false;
      status.textContent = text("unavailable");
    }
  };
  const rendered = (doc: VectorCityDocument, at: VectorStage = doc.urban ? "housing" : "regions") => {
    // An open 3D view of the same stage redraws in place, as the mesh editor's view: the camera stays and only the
    // layers whose inputs changed are rebuilt.
    if (scene && view.value === "3d" && at === selected && doc !== displayed) {
      scope.invalidate("vector-export");
      stopReplay();
      displayed = sceneDoc = doc;
      scene.update(vectorRenderData(structuredClone(landUseShown(doc)), at));
      showStatus();
      return;
    }
    if (scene && view.value === "3d" && at === selected) return;
    scope.invalidate("vector-export");
    stopReplay();
    // Rendered documents are history snapshots or finished candidates, never edited afterwards.
    displayed = doc;
    selected = at;
    const values = doc.urban
      ? vectorUrbanStages(doc.urban.settings.mode)
      : (["inputs", "skeleton", "regions"] as VectorStage[]);
    stage.replaceChildren(
      ...values.map((value, i) => {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = `${i + 1}/${values.length} ${editorText(`cityEditor.vector.generation.${value}` as EditorMessageKey)}`;
        return o;
      })
    );
    stage.value = at;
    void draw3d();
  };
  scope.listen(view, "change", () => void draw3d());
  scope.listen(mapStyle, "change", () => {
    writeVectorMapStyle(mapStyle.value as VectorMapStyle);
    // A map hidden behind the 3D view is drawn again when it is shown.
    if (!map.hidden) restyleMap();
  });
  scope.listen(stage, "change", () => {
    selected = stage.value as VectorStage;
    const svg = drawVectorMap(displayed, selected);
    svg.style.cssText = "width:100%;height:100%;min-height:300px";
    map.replaceChildren(svg);
    void draw3d();
  });
  const button = (key: string, action: () => Promise<void> | void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text(key);
    b.dataset.presentationAction = key;
    box.append(b);
    scope.listen(b, "click", () => {
      void beforeExport()
        .then(action)
        .catch(() => {
          if (scope.active) status.textContent = text("failed");
        });
    });
    return b;
  };
  button("svg", () =>
    downloadVectorBlob(
      new Blob([serializeVectorSvg(landUseShown(displayed), selected)], {
        type: "image/svg+xml"
      }),
      "svg"
    )
  );
  button("png", async () => {
    const current = scope.ticket("vector-export"),
      doc = structuredClone(landUseShown(displayed)),
      at = selected,
      blob = view.value === "3d" && scene ? await scene.png() : await vectorPng(doc, at);
    if (current()) downloadVectorBlob(blob, "png");
  });
  const glbButton = button("glb", async () => {
    const current = scope.ticket("vector-export"),
      doc = structuredClone(landUseShown(displayed)),
      at = selected;
    status.textContent = text("loading");
    const blob = await vectorGlb(doc, at);
    if (current()) {
      downloadVectorBlob(blob, "glb");
      status.textContent = text("ready");
    }
  });
  if (glbButton) glbButton.title = text("glbHint");
  const share = async (recipe: boolean) => {
    let recipeValue: ReturnType<typeof vectorRecipe> | undefined;
    if (recipe)
      try {
        recipeValue = vectorRecipe(displayed);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "";
        const messages = {
          "vector-recipe-outdated": "recipeOutdated",
          "vector-recipe-edited": "recipeEdited",
          "vector-recipe-cropped": "recipeCropped"
        } as const;
        if (!Object.hasOwn(messages, reason)) throw error;
        status.textContent = text(messages[reason as keyof typeof messages]);
        return;
      }
    const url = vectorShareUrl(
      recipeValue
        ? {
            kind: "fmg-vector-city-share",
            version: 1,
            mode: "recipe",
            recipe: recipeValue
          }
        : {
            kind: "fmg-vector-city-share",
            version: 1,
            mode: "document",
            document: displayed,
            stage: selected
          }
    );
    link.value = url;
    link.hidden = false;
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = text(recipe ? "recipeCopied" : "documentCopied");
    } catch {
      link.select();
      status.textContent = text("manualCopy");
    }
  };
  button("shareDocument", () => share(false));
  button("shareRecipe", () => share(true));
  box.append(status, link);
  let replayWorker: Worker | undefined, replayTimer: ReturnType<typeof setTimeout> | undefined;
  const stopReplay = () => {
    scope.invalidate("vector-replay");
    replayWorker?.terminate();
    replayWorker = undefined;
    if (replayTimer !== undefined) clearTimeout(replayTimer);
    replayTimer = undefined;
  };
  scope.own(stopReplay);
  scope.listen(box, "click", stopReplay, { capture: true });
  scope.listen(box, "input", stopReplay, { capture: true });
  return {
    rendered,
    refresh() {
      rendered(read());
    },
    /** Takes `next` over for the shown `previous` without drawing, when both draw the same: exports and shares then
     * carry it. False when another document is shown. */
    replaceUndrawn(previous: Readonly<VectorCityDocument>, next: Readonly<VectorCityDocument>) {
      if (displayed !== previous) return false;
      if (sceneDoc === previous) sceneDoc = next as VectorCityDocument;
      displayed = next as VectorCityDocument;
      return true;
    },
    /** Draws the 3D view of the shown document again, after a display choice changed (its open land shown). */
    redraw() {
      sceneDoc = undefined;
      void draw3d();
    },
    is3dView() {
      return view.value === "3d" && !host.hidden && Boolean(scene);
    },
    async ensure3dView() {
      if (view.value !== "3d") view.value = "3d";
      await draw3d();
      return view.value === "3d" && !host.hidden && Boolean(scene);
    },
    frameTopDown() {
      scene?.frameTopDown?.();
    },
    setSculptCallbacks(callbacks: Vector3dSculptCallbacks | null) {
      sculptCallbacks = callbacks;
      scene?.setSculptCallbacks?.(callbacks);
    },
    patchTerrainPreview(grid: HeightmapGrid, dirty: DirtyGridBounds) {
      scene?.patchTerrainPreview?.(grid, dirty);
    },
    clearTerrainPreview() {
      scene?.clearTerrainPreview?.();
    },
    updateBrushCursor(cursor: VectorSculptBrushCursor | null) {
      scene?.updateBrushCursor?.(cursor);
    },
    setWaterSourcesOverlay(sources: readonly VectorWaterSource[], selectedId: string | null = null) {
      waterSourcesOverlay = { sources, selectedId };
      scene?.setWaterSourcesOverlay?.(sources, selectedId);
    },
    setFloodPreviewLevel(levelMeters: number | null) {
      floodPreviewLevel = levelMeters;
      scene?.setFloodPreviewLevel?.(levelMeters);
    },
    replay(recipe: VectorRecipe, commit: (doc: VectorCityDocument) => void) {
      stopReplay();
      const current = scope.ticket("vector-replay"),
        initial = JSON.stringify(read());
      status.textContent = text("loading");
      const worker = new Worker(new URL("../../services/vectorRecipeWorker.ts", import.meta.url), { type: "module" });
      replayWorker = worker;
      replayTimer = setTimeout(() => {
        worker.terminate();
        if (current()) status.textContent = text("failed");
      }, 60000);
      worker.onmessage = ({ data }) => {
        worker.terminate();
        if (replayTimer !== undefined) clearTimeout(replayTimer);
        if (replayWorker === worker) replayWorker = undefined;
        if (!current() || initial !== JSON.stringify(read())) return;
        if (data.error) {
          status.textContent = text("failed");
          return;
        }
        try {
          assertVectorDocument(data.document);
          commit(data.document);
        } catch {
          status.textContent = text("failed");
        }
      };
      worker.onerror = worker.onmessageerror = () => {
        worker.terminate();
        if (replayTimer !== undefined) clearTimeout(replayTimer);
        if (current()) status.textContent = text("failed");
      };
      worker.postMessage(recipe);
    }
  };
}
