import {
  addTerrainWaterSource,
  canRecalculateHydrologySafely,
  DEFAULT_WATER_SOURCE_DISCHARGE,
  MAX_TERRAIN_WATER_SOURCES,
  recalculateTerrainHydrology,
  recalculateTerrainWoodland,
  removeTerrainWaterSource,
  setTerrainFloodLevel,
  type TerrainHydrologyRiverMode,
  updateTerrainWaterSource
} from "@/city-editor/generators/vector/editing/terrainHydrology";
import {
  applyBrushDab,
  applyBrushStrokeSegment,
  applyGlobalTerrainErode,
  applyGlobalTerrainSmooth,
  applyTerrainRamp,
  bakeRockMassesToLattice,
  commitSculptedGridToDocument,
  DEFAULT_TERRAIN_BRUSH_SETTINGS,
  type DirtyGridBounds,
  extractSculptableGrid,
  MAX_BRUSH_RADIUS_METERS,
  MIN_BRUSH_RADIUS_METERS,
  mergeDirtyBounds,
  type SculptableLatticeState,
  sampleHeightmapGrid,
  sampleSculptCursorInfo,
  TERRAIN_BRUSH_KINDS,
  type TerrainBrushFalloff,
  type TerrainBrushKind,
  type TerrainBrushSettings,
  type TerrainFlattenMode
} from "@/city-editor/generators/vector/editing/terrainSculpt";
import type { HeightmapGrid } from "@/city-editor/generators/vector/terrain/heightmapEngine";
import type { VectorSculptBrushCursor } from "@/city-editor/renderers/vector/sculptPreview";
import type { Vector3dSculptCallbacks } from "@/city-editor/renderers/vector/view3d";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorWaterSource } from "@/city-editor/types/vector/relief";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";

const text = (key: string, values?: Record<string, string | number>) =>
  editorText(`cityEditor.vector.terrainSculpt.${key}` as EditorMessageKey, values);

export interface VectorTerrainSculptHost {
  is3dView(): boolean;
  ensure3dView(): Promise<boolean>;
  frameTopDown(): void;
  setSculptCallbacks(callbacks: Vector3dSculptCallbacks | null): void;
  patchTerrainPreview(grid: HeightmapGrid, dirty: DirtyGridBounds): void;
  clearTerrainPreview(): void;
  updateBrushCursor(cursor: VectorSculptBrushCursor | null): void;
  setWaterSourcesOverlay(sources: readonly VectorWaterSource[], selectedId?: string | null): void;
  setFloodPreviewLevel(levelMeters: number | null): void;
}

/**
 * 3D terrain sculpting, water source Fill-Spill placement, flood-level preview,
 * and hydrology/woodland recalculation panel under `TOOLS > Terrain`.
 */
export function createVectorTerrainSculptPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  host: VectorTerrainSculptHost,
  read: () => VectorCityDocument,
  commit: (doc: VectorCityDocument, label: string) => void,
  peek: () => Readonly<VectorCityDocument> = read,
  onActivate?: () => void
) {
  const root = document.createElement("div");
  root.className = "ce-vector-terrain-sculpt";
  root.dataset.terrainSculptPanel = "";
  root.style.cssText = "display:flex;flex-direction:column;gap:8px";
  parent.append(root);

  const settings: TerrainBrushSettings = { ...DEFAULT_TERRAIN_BRUSH_SETTINGS };
  let activeMode: "off" | "sculpt" | "water-source" = "off";
  let selectedSourceId = "";
  let hoverState: SculptableLatticeState | null = null;
  let strokeState: SculptableLatticeState | null = null;
  let strokeBaseElevations: Float32Array | null = null;
  let strokeDirty: DirtyGridBounds | null = null;
  let strokeChanged = false;
  let lastStrokePoint: Point | null = null;
  let rampStartPoint: Point | null = null;
  let rampBaseElevations: Float32Array | undefined;
  let autoFlattenTarget = 0;

  const status = document.createElement("output");
  status.dataset.sculptStatus = "";
  status.setAttribute("aria-live", "polite");
  status.style.cssText = "font-size:11px";

  const setStatus = (message: string, isError = false) => {
    status.textContent = message;
    if (isError) {
      status.dataset.sculptError = "true";
      status.style.color = "#b91c1c";
    } else {
      delete status.dataset.sculptError;
      status.style.color = "";
    }
  };

  const fail = (error: unknown) => {
    const code = error instanceof Error ? error.message : String(error);
    const key = `cityEditor.vector.terrainSculpt.errors.${code}` as EditorMessageKey;
    const translated = editorText(key);
    setStatus(`${text("statusFailed")} ${translated === key ? code : translated}`, true);
  };

  // --- Header controls: Sculpt toggle, Top-down view, cursor readout ---
  const headerRow = document.createElement("div");
  headerRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.dataset.sculptAction = "toggle";
  const topDownBtn = document.createElement("button");
  topDownBtn.type = "button";
  topDownBtn.dataset.sculptAction = "topDown";
  topDownBtn.textContent = text("topDown");
  headerRow.append(toggleBtn, topDownBtn);

  const cursorInfo = document.createElement("output");
  cursorInfo.dataset.sculptCursorInfo = "";
  cursorInfo.textContent = text("cursorEmpty");
  cursorInfo.style.cssText = "font-size:11px;opacity:0.85";

  root.append(headerRow, cursorInfo, status);

  // --- Brush selection & parameters ---
  const brushBox = document.createElement("fieldset");
  brushBox.dataset.sculptBrushes = "";
  brushBox.style.cssText = "display:flex;flex-direction:column;gap:6px";
  const brushLegend = document.createElement("legend");
  brushLegend.textContent = text("brushLabel");
  brushBox.append(brushLegend);

  const brushGrid = document.createElement("div");
  brushGrid.style.cssText = "display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px";
  const brushButtons = new Map<TerrainBrushKind, HTMLButtonElement>();
  for (const kind of TERRAIN_BRUSH_KINDS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.sculptBrush = kind;
    btn.textContent = text(`brushes.${kind}`);
    brushButtons.set(kind, btn);
    brushGrid.append(btn);
    scope.listen(btn, "click", () => {
      settings.kind = kind;
      syncBrushUi();
    });
  }
  brushBox.append(brushGrid);

  const makeRangeRow = (labelText: string, field: string, min: number, max: number, step: number, value: number) => {
    const row = document.createElement("label");
    row.style.cssText = "display:flex;align-items:center;gap:6px";
    const title = document.createElement("span");
    title.textContent = labelText;
    title.style.minWidth = "76px";
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.dataset.sculptField = field;
    input.style.flex = "1";
    const readout = document.createElement("span");
    readout.dataset.sculptReadout = field;
    readout.textContent = String(value);
    readout.style.minWidth = "38px";
    readout.style.textAlign = "right";
    row.append(title, input, readout);
    return { row, input, readout };
  };

  const radiusCtrl = makeRangeRow(
    text("radius"),
    "radius",
    MIN_BRUSH_RADIUS_METERS,
    MAX_BRUSH_RADIUS_METERS,
    5,
    settings.radiusMeters
  );
  const strengthCtrl = makeRangeRow(text("strength"), "strength", 0.1, 1.0, 0.05, settings.strength);
  brushBox.append(radiusCtrl.row, strengthCtrl.row);

  const makeSelectRow = (labelText: string, field: string, options: readonly [string, string][], initial: string) => {
    const row = document.createElement("label");
    row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px";
    const select = document.createElement("select");
    select.dataset.sculptField = field;
    for (const [val, label] of options) select.append(new Option(label, val));
    select.value = initial;
    row.append(labelText, select);
    return { row, select };
  };

  const falloffCtrl = makeSelectRow(
    text("falloff"),
    "falloff",
    (["smooth", "sharp", "plateau"] as const).map(v => [v, text(`falloffs.${v}`)]),
    settings.falloff
  );
  brushBox.append(falloffCtrl.row);

  // Flatten-specific options
  const flattenBox = document.createElement("div");
  flattenBox.dataset.sculptFlattenBox = "";
  flattenBox.style.cssText = "display:flex;flex-direction:column;gap:4px;padding-left:6px;border-left:2px solid #8884";
  const flattenTargetModeCtrl = makeSelectRow(
    text("flattenTargetMode"),
    "flattenTargetMode",
    (["auto", "fixed"] as const).map(v => [v, text(`flattenTargetModes.${v}`)]),
    settings.flattenTargetMode
  );
  const flattenElevRow = document.createElement("label");
  flattenElevRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px";
  const flattenElevInput = document.createElement("input");
  flattenElevInput.type = "number";
  flattenElevInput.step = "1";
  flattenElevInput.min = "-80";
  flattenElevInput.max = "450";
  flattenElevInput.value = String(settings.flattenTargetMeters);
  flattenElevInput.dataset.sculptField = "flattenTargetMeters";
  flattenElevRow.append(text("flattenElevation"), flattenElevInput);
  const flattenDirCtrl = makeSelectRow(
    text("flattenDirection"),
    "flattenMode",
    (["both", "raise-only", "lower-only"] as const).map(v => [v, text(`flattenDirections.${v}`)]),
    settings.flattenMode
  );
  flattenBox.append(flattenTargetModeCtrl.row, flattenElevRow, flattenDirCtrl.row);
  brushBox.append(flattenBox);

  const preserveWaterRow = document.createElement("label");
  const preserveWaterInput = document.createElement("input");
  preserveWaterInput.type = "checkbox";
  preserveWaterInput.dataset.sculptField = "preserveWater";
  preserveWaterInput.checked = settings.preserveWater;
  preserveWaterRow.append(preserveWaterInput, text("preserveWater"));
  brushBox.append(preserveWaterRow);

  const shortcutHint = document.createElement("p");
  shortcutHint.textContent = text("shortcutHint");
  shortcutHint.style.cssText = "margin:0;font-size:11px;opacity:0.75";
  brushBox.append(shortcutHint);
  root.append(brushBox);

  // --- Water Sources & Flood Level ---
  const sourcesBox = document.createElement("fieldset");
  sourcesBox.dataset.sculptSources = "";
  sourcesBox.style.cssText = "display:flex;flex-direction:column;gap:6px";
  const sourcesLegend = document.createElement("legend");
  sourcesLegend.textContent = text("waterSourcesTitle");
  sourcesBox.append(sourcesLegend);

  const sourceTopRow = document.createElement("div");
  sourceTopRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px";
  const placeSourceBtn = document.createElement("button");
  placeSourceBtn.type = "button";
  placeSourceBtn.dataset.sculptAction = "placeSource";
  const sourcesCountLabel = document.createElement("span");
  sourcesCountLabel.dataset.sculptSourcesCount = "";
  sourceTopRow.append(placeSourceBtn, sourcesCountLabel);
  sourcesBox.append(sourceTopRow);

  const selectedSourceCtrl = makeSelectRow(text("selectedSource"), "selectedSource", [], "");
  sourcesBox.append(selectedSourceCtrl.row);

  const sourceDischargeCtrl = makeRangeRow(
    text("discharge"),
    "sourceDischarge",
    0.5,
    30,
    0.5,
    DEFAULT_WATER_SOURCE_DISCHARGE
  );
  const removeSourceBtn = document.createElement("button");
  removeSourceBtn.type = "button";
  removeSourceBtn.dataset.sculptAction = "removeSource";
  removeSourceBtn.textContent = text("removeSource");
  sourcesBox.append(sourceDischargeCtrl.row, removeSourceBtn);

  const floodEnableRow = document.createElement("label");
  const floodEnabledInput = document.createElement("input");
  floodEnabledInput.type = "checkbox";
  floodEnabledInput.dataset.sculptField = "floodEnabled";
  floodEnableRow.append(floodEnabledInput, text("floodEnabled"));
  const floodLevelCtrl = makeRangeRow(text("floodLevel"), "floodLevel", -40, 250, 1, 0);
  sourcesBox.append(floodEnableRow, floodLevelCtrl.row);
  root.append(sourcesBox);

  // --- Hydrology & Woodland Recalculation ---
  const hydroBox = document.createElement("fieldset");
  hydroBox.dataset.sculptHydrology = "";
  hydroBox.style.cssText = "display:flex;flex-direction:column;gap:6px";
  const hydroLegend = document.createElement("legend");
  hydroLegend.textContent = text("hydrologyTitle");
  hydroBox.append(hydroLegend);

  const riverModeCtrl = makeSelectRow(
    text("riverMode"),
    "riverMode",
    (["from-sources", "retrace-existing", "drainage", "keep-rivers"] as const).map(v => [v, text(`riverModes.${v}`)]),
    "retrace-existing"
  );
  const riverCountCtrl = makeSelectRow(
    text("riverCount"),
    "riverCount",
    [
      ["0", "0"],
      ["1", "1"],
      ["2", "2"]
    ],
    "1"
  );
  const riverWidthCtrl = makeRangeRow(text("riverWidth"), "riverWidthScale", 0.5, 2.0, 0.1, 1.0);
  hydroBox.append(riverModeCtrl.row, riverCountCtrl.row, riverWidthCtrl.row);

  const makeCheckRow = (labelText: string, field: string, checked: boolean) => {
    const row = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    input.dataset.sculptField = field;
    row.append(input, labelText);
    return { row, input };
  };
  const updateWaterCheck = makeCheckRow(text("updateStandingWater"), "updateStandingWater", true);
  const updateWoodlandCheck = makeCheckRow(text("updateWoodland"), "updateWoodland", true);
  const autoHydroCheck = makeCheckRow(text("autoUpdateHydrology"), "autoUpdateHydrology", false);
  hydroBox.append(updateWaterCheck.row, updateWoodlandCheck.row, autoHydroCheck.row);

  const hydroBtnRow = document.createElement("div");
  hydroBtnRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
  const recalcHydroBtn = document.createElement("button");
  recalcHydroBtn.type = "button";
  recalcHydroBtn.dataset.sculptAction = "recalculateHydrology";
  recalcHydroBtn.textContent = text("recalculateHydrology");
  const updateWoodlandBtn = document.createElement("button");
  updateWoodlandBtn.type = "button";
  updateWoodlandBtn.dataset.sculptAction = "updateWoodland";
  updateWoodlandBtn.textContent = text("updateWoodlandOnly");
  hydroBtnRow.append(recalcHydroBtn, updateWoodlandBtn);

  const urbanNote = document.createElement("p");
  urbanNote.dataset.sculptUrbanNote = "";
  urbanNote.textContent = text("urbanHydrologyNote");
  urbanNote.style.cssText = "margin:0;font-size:11px;opacity:0.8";
  urbanNote.hidden = true;
  hydroBox.append(hydroBtnRow, urbanNote);
  root.append(hydroBox);

  // --- Quick Global Ops ---
  const quickOps = document.createElement("details");
  quickOps.dataset.sculptQuickOps = "";
  const quickOpsSummary = document.createElement("summary");
  quickOpsSummary.textContent = text("quickOpsTitle");
  const quickOpsBody = document.createElement("div");
  quickOpsBody.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:6px";
  const smoothAllBtn = document.createElement("button");
  smoothAllBtn.type = "button";
  smoothAllBtn.dataset.sculptAction = "smoothAll";
  smoothAllBtn.textContent = text("smoothAll");
  const erodeAllBtn = document.createElement("button");
  erodeAllBtn.type = "button";
  erodeAllBtn.dataset.sculptAction = "erodeAll";
  erodeAllBtn.textContent = text("erodeAll");
  const bakeRockBtn = document.createElement("button");
  bakeRockBtn.type = "button";
  bakeRockBtn.dataset.sculptAction = "bakeRockMass";
  bakeRockBtn.textContent = text("bakeRockMass");
  const rockMassNote = document.createElement("p");
  rockMassNote.dataset.sculptRockMassNote = "";
  rockMassNote.textContent = text("rockMassNote");
  rockMassNote.style.cssText = "margin:0;font-size:11px;opacity:0.8";
  rockMassNote.hidden = true;
  quickOpsBody.append(smoothAllBtn, erodeAllBtn, bakeRockBtn, rockMassNote);
  quickOps.append(quickOpsSummary, quickOpsBody);
  root.append(quickOps);

  // --- UI Synchronization Helpers ---
  function syncBrushUi() {
    for (const [kind, btn] of brushButtons) {
      btn.setAttribute("aria-pressed", String(settings.kind === kind));
    }
    radiusCtrl.input.value = String(settings.radiusMeters);
    radiusCtrl.readout.textContent = String(settings.radiusMeters);
    strengthCtrl.input.value = String(settings.strength);
    strengthCtrl.readout.textContent = settings.strength.toFixed(2);
    falloffCtrl.select.value = settings.falloff;
    flattenBox.hidden = settings.kind !== "flatten";
    flattenElevRow.hidden = settings.flattenTargetMode !== "fixed";
    preserveWaterInput.checked = settings.preserveWater;
  }

  function syncModeButtons() {
    toggleBtn.textContent = text(activeMode === "sculpt" ? "stopSculpt" : "startSculpt");
    toggleBtn.setAttribute("aria-pressed", String(activeMode === "sculpt"));
    placeSourceBtn.textContent = text(activeMode === "water-source" ? "stopSource" : "placeSource");
    placeSourceBtn.setAttribute("aria-pressed", String(activeMode === "water-source"));
  }

  function buildHydrologyOptions(): Parameters<typeof recalculateTerrainHydrology>[1] {
    return {
      floodLevelMeters: floodEnabledInput.checked ? Number(floodLevelCtrl.input.value) : null,
      updateStandingWater: updateWaterCheck.input.checked,
      riverMode: riverModeCtrl.select.value as TerrainHydrologyRiverMode,
      riverCount: Number(riverCountCtrl.select.value) as 0 | 1 | 2,
      riverWidthScale: Number(riverWidthCtrl.input.value),
      updateWoodland: updateWoodlandCheck.input.checked
    };
  }

  function runHydrologyOnDoc(doc: VectorCityDocument, label: string) {
    const res = recalculateTerrainHydrology(doc, buildHydrologyOptions());
    commit(res.document, label);
    setStatus(
      text("statusHydrologyDone", {
        rivers: res.riverCount,
        lakes: res.lakeCount,
        ms: Math.round(res.elapsedMs)
      })
    );
  }

  function ensureHoverState(): SculptableLatticeState {
    if (!hoverState) hoverState = extractSculptableGrid(peek());
    return hoverState;
  }

  function updateCursorInfo(grid: HeightmapGrid, point: Point | null, waterMask?: Uint8Array) {
    if (!point) {
      cursorInfo.textContent = text("cursorEmpty");
      return;
    }
    const sample = sampleSculptCursorInfo(grid, point, waterMask);
    cursorInfo.textContent =
      text("cursorInfo", {
        elevation: sample.elevationMeters.toFixed(1),
        slope: sample.slope.toFixed(2)
      }) + (sample.inWater ? text("cursorInWater") : "");
  }

  function rollbackStrokePreview(
    finished: SculptableLatticeState | null,
    base: Float32Array | null,
    dirty: DirtyGridBounds | null
  ) {
    if (finished && base && dirty) {
      host.patchTerrainPreview({ ...finished.grid, elevations: base }, dirty);
    }
    host.clearTerrainPreview();
  }

  function clearActiveStrokeState() {
    strokeState = null;
    strokeBaseElevations = null;
    strokeDirty = null;
    strokeChanged = false;
    lastStrokePoint = null;
    rampStartPoint = null;
    rampBaseElevations = undefined;
  }

  function stop() {
    if (activeMode === "off" && !strokeState) return;
    activeMode = "off";
    rollbackStrokePreview(strokeState, strokeBaseElevations, strokeDirty);
    clearActiveStrokeState();
    host.updateBrushCursor(null);
    host.setSculptCallbacks(null);
    syncModeButtons();
    setStatus(text("statusReady"));
  }

  function makeCallbacks(mode: "sculpt" | "water-source"): Vector3dSculptCallbacks {
    return {
      mode,
      onHover(point) {
        if (activeMode !== mode) return;
        const state = strokeState ?? ensureHoverState();
        updateCursorInfo(state.grid, point, state.waterMask);
        if (mode === "sculpt") {
          host.updateBrushCursor(
            point
              ? {
                  kind: settings.kind,
                  center: point,
                  radiusMeters: settings.radiusMeters,
                  falloff: settings.falloff,
                  rampStart: rampStartPoint ?? undefined,
                  heightAt: p => sampleHeightmapGrid(state.grid, p)
                }
              : null
          );
        }
      },
      onStrokeStart(point, event) {
        if (activeMode !== "sculpt") return;
        strokeState = extractSculptableGrid(peek());
        strokeBaseElevations = new Float32Array(strokeState.grid.elevations);
        strokeDirty = null;
        strokeChanged = false;
        lastStrokePoint = point;
        autoFlattenTarget = sampleHeightmapGrid(strokeState.grid, point);
        if (settings.kind === "ramp") {
          rampStartPoint = point;
          rampBaseElevations = new Float32Array(strokeState.grid.elevations);
        } else {
          rampStartPoint = null;
          rampBaseElevations = undefined;
          const dirty = applyBrushDab(strokeState.grid, point, settings, {
            flattenTargetMeters: autoFlattenTarget,
            invert: event.shiftKey,
            waterMask: strokeState.waterMask
          });
          if (dirty) {
            strokeChanged = true;
            strokeDirty = mergeDirtyBounds(strokeDirty, dirty);
            host.patchTerrainPreview(strokeState.grid, dirty);
          }
        }
        updateCursorInfo(strokeState.grid, point, strokeState.waterMask);
        host.updateBrushCursor({
          kind: settings.kind,
          center: point,
          radiusMeters: settings.radiusMeters,
          falloff: settings.falloff,
          rampStart: rampStartPoint ?? undefined,
          heightAt: p => sampleHeightmapGrid(strokeState!.grid, p)
        });
      },
      onStrokeMove(point, event) {
        if (activeMode !== "sculpt" || !strokeState || !lastStrokePoint) return;
        let dirty: DirtyGridBounds | null = null;
        if (settings.kind === "ramp" && rampStartPoint && rampBaseElevations) {
          dirty = applyTerrainRamp(strokeState.grid, rampStartPoint, point, settings, {
            baseElevations: rampBaseElevations,
            waterMask: strokeState.waterMask
          });
          if (dirty) strokeChanged = true;
        } else {
          dirty = applyBrushStrokeSegment(strokeState.grid, lastStrokePoint, point, settings, {
            flattenTargetMeters: autoFlattenTarget,
            invert: event.shiftKey,
            waterMask: strokeState.waterMask
          });
          if (dirty) strokeChanged = true;
        }
        lastStrokePoint = point;
        if (dirty) {
          strokeDirty = mergeDirtyBounds(strokeDirty, dirty);
          host.patchTerrainPreview(strokeState.grid, dirty);
        }
        updateCursorInfo(strokeState.grid, point, strokeState.waterMask);
        host.updateBrushCursor({
          kind: settings.kind,
          center: point,
          radiusMeters: settings.radiusMeters,
          falloff: settings.falloff,
          rampStart: rampStartPoint ?? undefined,
          heightAt: p => sampleHeightmapGrid(strokeState!.grid, p)
        });
      },
      onStrokeEnd(cancelled) {
        const finished = strokeState;
        const base = strokeBaseElevations;
        const dirty = strokeDirty;
        const changed = strokeChanged;
        clearActiveStrokeState();
        hoverState = null;
        if (cancelled || !finished || !changed) {
          rollbackStrokePreview(finished, base, dirty);
          return;
        }
        host.clearTerrainPreview();
        try {
          const sculpted = commitSculptedGridToDocument(read(), finished.grid);
          if (autoHydroCheck.input.checked && canRecalculateHydrologySafely(sculpted).safe) {
            runHydrologyOnDoc(sculpted, text("historyLabels.sculpt", { brush: text(`brushes.${settings.kind}`) }));
          } else {
            commit(sculpted, text("historyLabels.sculpt", { brush: text(`brushes.${settings.kind}`) }));
            setStatus(text("statusSculpting"));
          }
        } catch (error) {
          rollbackStrokePreview(finished, base, dirty);
          fail(error);
        }
      },
      onWaterSourceClick(point, hitSourceId) {
        if (activeMode !== "water-source") return;
        if (hitSourceId) {
          selectedSourceId = hitSourceId;
          const doc = peek();
          const sources = doc.environment?.relief?.waterSources ?? [];
          selectedSourceCtrl.select.value = hitSourceId;
          const chosen = sources.find(s => s.id === hitSourceId);
          if (chosen) {
            sourceDischargeCtrl.input.value = String(chosen.discharge);
            sourceDischargeCtrl.readout.textContent = String(chosen.discharge);
          }
          host.setWaterSourcesOverlay(sources, selectedSourceId);
          return;
        }
        try {
          const { document: next, sourceId } = addTerrainWaterSource(
            read(),
            point,
            Number(sourceDischargeCtrl.input.value),
            "spring"
          );
          selectedSourceId = sourceId;
          if (autoHydroCheck.input.checked && canRecalculateHydrologySafely(next).safe) {
            runHydrologyOnDoc(next, text("historyLabels.addSource"));
          } else {
            commit(next, text("historyLabels.addSource"));
          }
        } catch (error) {
          fail(error);
        }
      }
    };
  }

  async function activateMode(mode: "sculpt" | "water-source") {
    if (activeMode === mode) {
      stop();
      return;
    }
    onActivate?.();
    const ok = await host.ensure3dView();
    if (!scope.active) return;
    if (!ok) {
      setStatus(text("status3dUnavailable"), true);
      return;
    }
    activeMode = mode;
    host.updateBrushCursor(null);
    host.setSculptCallbacks(makeCallbacks(mode));
    syncModeButtons();
    setStatus(text(mode === "sculpt" ? "statusSculpting" : "statusPlacingSource"));
  }

  // --- Wire UI Events ---
  scope.listen(toggleBtn, "click", () => void activateMode("sculpt"));
  scope.listen(placeSourceBtn, "click", () => void activateMode("water-source"));
  scope.listen(topDownBtn, "click", async () => {
    const ok = await host.ensure3dView();
    if (!scope.active) return;
    if (!ok) {
      setStatus(text("status3dUnavailable"), true);
      return;
    }
    host.frameTopDown();
  });

  scope.listen(radiusCtrl.input, "input", () => {
    settings.radiusMeters = Number(radiusCtrl.input.value);
    radiusCtrl.readout.textContent = String(settings.radiusMeters);
  });
  scope.listen(strengthCtrl.input, "input", () => {
    settings.strength = Number(strengthCtrl.input.value);
    strengthCtrl.readout.textContent = settings.strength.toFixed(2);
  });
  scope.listen(falloffCtrl.select, "change", () => {
    settings.falloff = falloffCtrl.select.value as TerrainBrushFalloff;
  });
  scope.listen(flattenTargetModeCtrl.select, "change", () => {
    settings.flattenTargetMode = flattenTargetModeCtrl.select.value as "auto" | "fixed";
    syncBrushUi();
  });
  scope.listen(flattenElevInput, "change", () => {
    settings.flattenTargetMeters = Number(flattenElevInput.value) || 0;
  });
  scope.listen(flattenDirCtrl.select, "change", () => {
    settings.flattenMode = flattenDirCtrl.select.value as TerrainFlattenMode;
  });
  scope.listen(preserveWaterInput, "change", () => {
    settings.preserveWater = preserveWaterInput.checked;
  });

  scope.listen(selectedSourceCtrl.select, "change", () => {
    selectedSourceId = selectedSourceCtrl.select.value;
    const sources = peek().environment?.relief?.waterSources ?? [];
    const chosen = sources.find(s => s.id === selectedSourceId);
    if (chosen) {
      sourceDischargeCtrl.input.value = String(chosen.discharge);
      sourceDischargeCtrl.readout.textContent = String(chosen.discharge);
    }
    host.setWaterSourcesOverlay(sources, selectedSourceId || null);
  });
  scope.listen(sourceDischargeCtrl.input, "input", () => {
    sourceDischargeCtrl.readout.textContent = sourceDischargeCtrl.input.value;
  });
  scope.listen(sourceDischargeCtrl.input, "change", () => {
    if (!selectedSourceId) return;
    try {
      const updated = updateTerrainWaterSource(read(), selectedSourceId, {
        discharge: Number(sourceDischargeCtrl.input.value)
      });
      if (autoHydroCheck.input.checked && canRecalculateHydrologySafely(updated).safe) {
        runHydrologyOnDoc(updated, text("historyLabels.updateSource"));
      } else {
        commit(updated, text("historyLabels.updateSource"));
      }
    } catch (error) {
      fail(error);
    }
  });
  scope.listen(removeSourceBtn, "click", () => {
    if (!selectedSourceId) return;
    try {
      const updated = removeTerrainWaterSource(read(), selectedSourceId);
      selectedSourceId = "";
      if (autoHydroCheck.input.checked && canRecalculateHydrologySafely(updated).safe) {
        runHydrologyOnDoc(updated, text("historyLabels.removeSource"));
      } else {
        commit(updated, text("historyLabels.removeSource"));
      }
    } catch (error) {
      fail(error);
    }
  });

  scope.listen(floodEnabledInput, "change", () => {
    const level = floodEnabledInput.checked ? Number(floodLevelCtrl.input.value) : undefined;
    floodLevelCtrl.input.disabled = !floodEnabledInput.checked;
    host.setFloodPreviewLevel(level ?? null);
    try {
      commit(setTerrainFloodLevel(read(), level), text("historyLabels.floodLevel"));
    } catch (error) {
      fail(error);
    }
  });
  scope.listen(floodLevelCtrl.input, "input", () => {
    floodLevelCtrl.readout.textContent = floodLevelCtrl.input.value;
    if (floodEnabledInput.checked) {
      host.setFloodPreviewLevel(Number(floodLevelCtrl.input.value));
    }
  });
  scope.listen(floodLevelCtrl.input, "change", () => {
    if (!floodEnabledInput.checked) return;
    try {
      commit(setTerrainFloodLevel(read(), Number(floodLevelCtrl.input.value)), text("historyLabels.floodLevel"));
    } catch (error) {
      fail(error);
    }
  });

  scope.listen(riverModeCtrl.select, "change", () => {
    riverCountCtrl.select.disabled = riverModeCtrl.select.value !== "drainage";
  });
  scope.listen(riverWidthCtrl.input, "input", () => {
    riverWidthCtrl.readout.textContent = Number(riverWidthCtrl.input.value).toFixed(1);
  });

  scope.listen(recalcHydroBtn, "click", () => {
    try {
      runHydrologyOnDoc(read(), text("historyLabels.recalculateHydrology"));
    } catch (error) {
      fail(error);
    }
  });
  scope.listen(updateWoodlandBtn, "click", () => {
    try {
      commit(recalculateTerrainWoodland(read()), text("historyLabels.recalculateWoodland"));
      setStatus(text("statusWoodlandDone"));
    } catch (error) {
      fail(error);
    }
  });

  scope.listen(smoothAllBtn, "click", () => {
    try {
      commit(applyGlobalTerrainSmooth(read(), 0.5), text("historyLabels.smoothAll"));
    } catch (error) {
      fail(error);
    }
  });
  scope.listen(erodeAllBtn, "click", () => {
    try {
      commit(applyGlobalTerrainErode(read(), 0.5), text("historyLabels.erodeAll"));
    } catch (error) {
      fail(error);
    }
  });
  scope.listen(bakeRockBtn, "click", () => {
    try {
      commit(bakeRockMassesToLattice(read()), text("historyLabels.bakeRockMass"));
      setStatus(text("statusBaked"));
    } catch (error) {
      fail(error);
    }
  });

  scope.listen(window, "keydown", event => {
    if (activeMode === "off") return;
    if (event.target instanceof Element && event.target.matches("input,select,textarea")) return;
    if (event.key === "[") {
      settings.radiusMeters = Math.max(MIN_BRUSH_RADIUS_METERS, settings.radiusMeters - 10);
      syncBrushUi();
      event.preventDefault();
    } else if (event.key === "]") {
      settings.radiusMeters = Math.min(MAX_BRUSH_RADIUS_METERS, settings.radiusMeters + 10);
      syncBrushUi();
      event.preventDefault();
    } else if (event.key === "Escape") {
      if (strokeState) {
        rollbackStrokePreview(strokeState, strokeBaseElevations, strokeDirty);
        clearActiveStrokeState();
      } else {
        stop();
      }
      event.preventDefault();
    }
  });

  scope.own(() => {
    host.setSculptCallbacks(null);
    host.updateBrushCursor(null);
    host.clearTerrainPreview();
    host.setWaterSourcesOverlay([], null);
    host.setFloodPreviewLevel(null);
  });

  function refresh() {
    hoverState = null;
    const doc = peek();
    const relief = doc.environment?.relief;
    const sources = relief?.waterSources ?? [];
    sourcesCountLabel.textContent = text("sourcesCount", {
      count: sources.length,
      max: MAX_TERRAIN_WATER_SOURCES
    });
    if (sources.length === 0) {
      selectedSourceId = "";
      selectedSourceCtrl.select.replaceChildren(new Option(text("noSources"), ""));
      selectedSourceCtrl.select.disabled = true;
      sourceDischargeCtrl.input.disabled = true;
      removeSourceBtn.disabled = true;
    } else {
      selectedSourceCtrl.select.disabled = false;
      sourceDischargeCtrl.input.disabled = false;
      removeSourceBtn.disabled = false;
      selectedSourceCtrl.select.replaceChildren(
        ...sources.map(s => new Option(`${s.id} (${s.discharge.toFixed(1)})`, s.id))
      );
      if (!sources.some(s => s.id === selectedSourceId)) selectedSourceId = sources[0].id;
      selectedSourceCtrl.select.value = selectedSourceId;
      const chosen = sources.find(s => s.id === selectedSourceId);
      if (chosen) {
        sourceDischargeCtrl.input.value = String(chosen.discharge);
        sourceDischargeCtrl.readout.textContent = String(chosen.discharge);
      }
    }

    const floodLevel = relief?.floodLevelMeters;
    floodEnabledInput.checked = floodLevel !== undefined;
    floodLevelCtrl.input.disabled = floodLevel === undefined;
    if (floodLevel !== undefined) {
      floodLevelCtrl.input.value = String(floodLevel);
      floodLevelCtrl.readout.textContent = String(floodLevel);
    }

    const hasAutoRivers = Object.values(doc.paths).some(
      p => p.role === "river" && p.origin === "automatic" && p.editPolicy !== "fixed"
    );
    if (sources.length > 0) {
      riverModeCtrl.select.value = "from-sources";
    } else if (riverModeCtrl.select.value === "from-sources") {
      riverModeCtrl.select.value = hasAutoRivers ? "retrace-existing" : "drainage";
    }
    riverCountCtrl.select.disabled = riverModeCtrl.select.value !== "drainage";

    const safety = canRecalculateHydrologySafely(doc);
    recalcHydroBtn.disabled = !safety.safe;
    urbanNote.hidden = safety.safe;

    const hasRockMass = (relief?.parts ?? []).some(p => p.kind === "rock-mass");
    bakeRockBtn.disabled = !hasRockMass;
    rockMassNote.hidden = !hasRockMass;

    host.setWaterSourcesOverlay(sources, selectedSourceId || null);
    host.setFloodPreviewLevel(floodLevel ?? null);
  }

  syncBrushUi();
  syncModeButtons();
  refresh();

  return {
    refresh,
    stop,
    isActive: () => activeMode !== "off"
  };
}
