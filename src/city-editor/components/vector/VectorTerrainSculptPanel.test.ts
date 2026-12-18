import { afterEach, describe, expect, it, vi } from "vitest";
import { createVectorExample } from "@/city-editor/generators/vector/document";
import { extractSculptableGrid, sampleHeightmapGrid } from "@/city-editor/generators/vector/editing/terrainSculpt";
import { generateVectorTerrain } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Vector3dSculptCallbacks } from "@/city-editor/renderers/vector/view3d";
import { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { createVectorTerrainSculptPanel, type VectorTerrainSculptHost } from "./VectorTerrainSculptPanel";

function createMockHost(ensure3dResult = true) {
  let currentCallbacks: Vector3dSculptCallbacks | null = null;
  const host: VectorTerrainSculptHost = {
    is3dView: vi.fn(() => ensure3dResult),
    ensure3dView: vi.fn(async () => ensure3dResult),
    frameTopDown: vi.fn(),
    setSculptCallbacks: vi.fn(cb => {
      currentCallbacks = cb;
    }),
    patchTerrainPreview: vi.fn(),
    clearTerrainPreview: vi.fn(),
    updateBrushCursor: vi.fn(),
    setWaterSourcesOverlay: vi.fn(),
    setFloodPreviewLevel: vi.fn()
  };
  return {
    host,
    getCallbacks: () => currentCallbacks
  };
}

function setupPanel(initialDoc?: VectorCityDocument, ensure3dResult = true) {
  const doc =
    initialDoc ??
    generateVectorTerrain(undefined, {
      seed: "ui-sculpt-test",
      terrainGeneration: { archetype: "rolling-hills" }
    }).document;
  const history = new VectorDocumentHistory(doc);
  const root = document.createElement("div");
  document.body.append(root);
  const scope = new EditorLifetime(root);
  const mock = createMockHost(ensure3dResult);
  const onActivate = vi.fn();

  const panel = createVectorTerrainSculptPanel(
    scope,
    root,
    mock.host,
    () => history.document,
    (next, label) => {
      history.commit(next, label);
      panel.refresh();
    },
    () => history.peek(),
    onActivate
  );

  return { root, scope, history, panel, onActivate, ...mock };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe("VectorTerrainSculptPanel", () => {
  it("switches to 3D on sculpt toggle, handles Escape/deactivation, and reports 3D unavailable errors", async () => {
    const unavailable = setupPanel(undefined, false);
    const toggleFail = unavailable.root.querySelector<HTMLButtonElement>('[data-sculpt-action="toggle"]')!;
    toggleFail.click();
    await vi.waitFor(() => expect(unavailable.host.ensure3dView).toHaveBeenCalledTimes(1));
    expect(unavailable.panel.isActive()).toBe(false);
    expect(unavailable.root.querySelector("[data-sculpt-status]")?.textContent).toContain("3D");
    unavailable.scope.dispose();

    const s = setupPanel();
    const toggle = s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="toggle"]')!;
    toggle.click();
    await vi.waitFor(() => expect(s.panel.isActive()).toBe(true));
    expect(s.onActivate).toHaveBeenCalledTimes(1);
    expect(s.getCallbacks()?.mode).toBe("sculpt");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(s.panel.isActive()).toBe(false);
    expect(s.getCallbacks()).toBeNull();
    s.scope.dispose();
  });

  it("commits one history entry per completed 3D stroke and supports Undo and cancelled strokes", async () => {
    const s = setupPanel();
    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="toggle"]')!.click();
    await vi.waitFor(() => expect(s.panel.isActive()).toBe(true));

    const beforeElev = sampleHeightmapGrid(extractSculptableGrid(s.history.peek()).grid, [0, 0]);
    const cb = s.getCallbacks()!;
    const ptrEvent = { shiftKey: false } as PointerEvent;

    // Cancelled stroke must not change history or document.
    cb.onStrokeStart?.([0, 0], ptrEvent);
    cb.onStrokeMove?.([25, 0], ptrEvent);
    cb.onStrokeEnd?.(true);
    expect(s.history.entries).toHaveLength(1);
    expect(s.host.clearTerrainPreview).toHaveBeenCalled();

    // Completed stroke creates exactly 1 Undo step and raises terrain.
    cb.onStrokeStart?.([0, 0], ptrEvent);
    cb.onStrokeMove?.([20, 10], ptrEvent);
    expect(s.host.patchTerrainPreview).toHaveBeenCalled();
    cb.onStrokeEnd?.(false);

    expect(s.history.entries).toHaveLength(2);
    expect(validateVectorDocument(s.history.peek())).toEqual([]);
    const afterElev = sampleHeightmapGrid(extractSculptableGrid(s.history.peek()).grid, [0, 0]);
    expect(afterElev).toBeGreaterThan(beforeElev + 4);

    // Undo restores exact prior elevation.
    s.history.undo();
    s.panel.refresh();
    expect(sampleHeightmapGrid(extractSculptableGrid(s.history.peek()).grid, [0, 0])).toBeCloseTo(beforeElev, 5);
    s.scope.dispose();
  });

  it("switches 7 brush kinds, shows flatten options conditionally, handles [ / ] shortcuts, and triggers top-down view", async () => {
    const s = setupPanel();
    const flattenBox = s.root.querySelector<HTMLElement>("[data-sculpt-flatten-box]")!;
    expect(flattenBox.hidden).toBe(true);

    s.root.querySelector<HTMLButtonElement>('[data-sculpt-brush="flatten"]')!.click();
    expect(flattenBox.hidden).toBe(false);

    s.root.querySelector<HTMLButtonElement>('[data-sculpt-brush="steep"]')!.click();
    expect(flattenBox.hidden).toBe(true);

    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="toggle"]')!.click();
    await vi.waitFor(() => expect(s.panel.isActive()).toBe(true));

    const radiusReadout = s.root.querySelector<HTMLElement>('[data-sculpt-readout="radius"]')!;
    expect(radiusReadout.textContent).toBe("60");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "]" }));
    expect(radiusReadout.textContent).toBe("70");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "[" }));
    expect(radiusReadout.textContent).toBe("60");

    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="topDown"]')!.click();
    await vi.waitFor(() => expect(s.host.frameTopDown).toHaveBeenCalledTimes(1));
    s.scope.dispose();
  });

  it("places, selects, updates discharge, and removes water sources with 3D overlay sync", async () => {
    const s = setupPanel();
    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="placeSource"]')!.click();
    await vi.waitFor(() => expect(s.getCallbacks()?.mode).toBe("water-source"));

    const cb = s.getCallbacks()!;
    cb.onWaterSourceClick?.([0, 40], null, {} as PointerEvent);
    expect(s.history.peek().environment?.relief?.waterSources).toHaveLength(1);
    expect(s.host.setWaterSourcesOverlay).toHaveBeenCalled();

    const dischargeInput = s.root.querySelector<HTMLInputElement>('[data-sculpt-field="sourceDischarge"]')!;
    dischargeInput.value = "14";
    dischargeInput.dispatchEvent(new Event("change"));
    expect(s.history.peek().environment?.relief?.waterSources?.[0].discharge).toBe(14);

    // Selecting existing source via 3D hit and then removing it.
    cb.onWaterSourceClick?.([0, 40], "source-1", {} as PointerEvent);
    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="removeSource"]')!.click();
    expect(s.history.peek().environment?.relief?.waterSources).toBeUndefined();
    s.scope.dispose();
  });

  it("previews flood elevation live and recalculates hydrology cleanly", async () => {
    const s = setupPanel();
    const floodEnabled = s.root.querySelector<HTMLInputElement>('[data-sculpt-field="floodEnabled"]')!;
    const floodLevel = s.root.querySelector<HTMLInputElement>('[data-sculpt-field="floodLevel"]')!;

    const midLevel =
      Math.round(
        ((s.history.peek().context.terrainSummary!.minElevationMeters +
          s.history.peek().context.terrainSummary!.maxElevationMeters) /
          2) *
          10
      ) / 10;

    floodEnabled.checked = true;
    floodLevel.value = String(midLevel);
    floodEnabled.dispatchEvent(new Event("change"));
    expect(s.host.setFloodPreviewLevel).toHaveBeenCalledWith(midLevel);

    floodLevel.value = String(midLevel + 2);
    floodLevel.dispatchEvent(new Event("input"));
    expect(s.host.setFloodPreviewLevel).toHaveBeenLastCalledWith(midLevel + 2);

    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="recalculateHydrology"]')!.click();
    expect(validateVectorDocument(s.history.peek())).toEqual([]);
    expect(s.history.peek().site?.water.some(w => !w.riverPathId)).toBe(true);
    s.scope.dispose();
  });

  it("disables full hydrology recalculation on urban documents while keeping quick ops active", () => {
    const urban = createVectorExample();
    const s = setupPanel(urban);
    const recalcBtn = s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="recalculateHydrology"]')!;
    const urbanNote = s.root.querySelector<HTMLElement>("[data-sculpt-urban-note]")!;
    expect(recalcBtn.disabled).toBe(true);
    expect(urbanNote.hidden).toBe(false);

    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="smoothAll"]')!.click();
    expect(validateVectorDocument(s.history.peek())).toEqual([]);
    expect(s.history.peek().environment?.relief?.parts[0]?.kind).toBe("lattice");
    s.scope.dispose();
  });

  it("accumulates overlapping raise strokes across pointer releases and restores preview on Escape", async () => {
    const s = setupPanel();
    s.root.querySelector<HTMLButtonElement>('[data-sculpt-action="toggle"]')!.click();
    await vi.waitFor(() => expect(s.panel.isActive()).toBe(true));

    s.root.querySelector<HTMLButtonElement>('[data-sculpt-brush="raise"]')!.click();
    const strength = s.root.querySelector<HTMLInputElement>('[data-sculpt-field="strength"]')!;
    strength.value = "1.0";
    strength.dispatchEvent(new Event("input"));

    const cb = s.getCallbacks()!;
    const h0 = sampleHeightmapGrid(extractSculptableGrid(s.history.peek()).grid, [0, 0]);

    // Stroke A at [0, 0]
    cb.onStrokeStart?.([0, 0], { shiftKey: false } as PointerEvent);
    cb.onStrokeEnd?.(false);
    expect(s.history.entries).toHaveLength(2);
    const h1 = sampleHeightmapGrid(extractSculptableGrid(s.history.peek()).grid, [0, 0]);
    expect(h1).toBeGreaterThan(h0 + 5);

    // Overlapping Stroke B at [20, 0] must build on top of Stroke A, not reset it
    cb.onStrokeStart?.([20, 0], { shiftKey: false } as PointerEvent);
    cb.onStrokeEnd?.(false);
    expect(s.history.entries).toHaveLength(3);
    const h2 = sampleHeightmapGrid(extractSculptableGrid(s.history.peek()).grid, [0, 0]);
    expect(h2).toBeGreaterThan(h1 + 5);

    // Active stroke cancelled by Escape must patch preview back to h2 and leave history untouched
    vi.mocked(s.host.patchTerrainPreview).mockClear();
    cb.onStrokeStart?.([0, 0], { shiftKey: false } as PointerEvent);
    cb.onStrokeMove?.([10, 0], { shiftKey: false } as PointerEvent);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(s.history.entries).toHaveLength(3);
    const lastCall = vi.mocked(s.host.patchTerrainPreview).mock.calls.at(-1);
    expect(lastCall).toBeDefined();
    expect(sampleHeightmapGrid(lastCall![0], [0, 0])).toBeCloseTo(h2, 4);
    s.scope.dispose();
  });
});
