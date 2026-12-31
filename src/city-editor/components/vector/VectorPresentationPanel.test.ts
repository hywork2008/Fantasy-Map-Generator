import { afterEach, describe, expect, it, vi } from "vitest";
import { createVectorExample } from "@/city-editor/generators/vector/document";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION } from "@/city-editor/generators/vector/generation/pipeline";
import { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { drawVectorMap, writeVectorMapStyle } from "@/city-editor/services/vectorMapDrawing";
import { createVectorPresentationPanel } from "./VectorPresentationPanel";

const mounted = vi.hoisted(() => ({
  dispose: vi.fn(),
  calls: vi.fn(),
  update: vi.fn(),
  setDisplay: vi.fn(),
  view: vi.fn(),
  relight: vi.fn()
}));
vi.mock("@/city-editor/renderers/vector/view3d", () => ({
  mountVector3d: (host: HTMLElement, data: unknown, _select: unknown, quality: unknown, view: unknown) => {
    host.replaceChildren(document.createElement("canvas"));
    mounted.calls(data);
    mounted.view(quality, view);
    return {
      warnings: [],
      png: async () => new Blob(),
      dispose: mounted.dispose,
      update: mounted.update,
      setDisplay: mounted.setDisplay,
      relight: mounted.relight,
      getPerformance: () => ({
        camera: null,
        frame: null,
        scene: { objects: 1, meshes: 1, instances: 0, geometries: 1, materials: 1, vertices: 3 },
        buildings: 4,
        quality: "high"
      }),
      getPlanView: () => null
    };
  }
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const setup = () => {
  const root = document.createElement("div"),
    map = document.createElement("main"),
    host = document.createElement("main"),
    panel = document.createElement("aside");
  root.append(panel, map, host);
  document.body.append(root);
  const scope = new EditorLifetime(root),
    doc = createVectorExample(),
    ui = createVectorPresentationPanel(scope, panel, map, host, () => doc);
  ui.refresh();
  return {
    root,
    panel,
    map,
    host,
    scope,
    doc,
    ui,
    close: () => {
      scope.dispose();
      root.remove();
    }
  };
};
describe("vector presentation lifetime", () => {
  it("keeps the 3D view across 2D switches, redraws it in place when stale and releases it on disposal", async () => {
    const s = setup();
    try {
      const view = s.panel.querySelector<HTMLSelectElement>('[data-presentation-field="view"]')!,
        stage = s.panel.querySelector<HTMLSelectElement>('[data-presentation-field="stage"]')!;
      view.value = "3d";
      view.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(mounted.calls).toHaveBeenCalledOnce());
      expect(s.map.hidden).toBe(true);
      expect(mounted.calls.mock.calls[0][0].revision).toBe(s.doc.revision);
      view.value = "2d";
      view.dispatchEvent(new Event("change"));
      expect(mounted.dispose).not.toHaveBeenCalled();
      expect(s.map.hidden).toBe(false);
      expect(s.host.hidden).toBe(true);
      view.value = "3d";
      view.dispatchEvent(new Event("change"));
      expect(s.host.hidden).toBe(false);
      expect(mounted.update).not.toHaveBeenCalled();
      view.value = "2d";
      view.dispatchEvent(new Event("change"));
      stage.value = stage.options[0].value;
      stage.dispatchEvent(new Event("change"));
      expect(mounted.update).not.toHaveBeenCalled();
      view.value = "3d";
      view.dispatchEvent(new Event("change"));
      expect(mounted.update).toHaveBeenCalledOnce();
      expect(mounted.update.mock.calls[0][0].stage).toBe(stage.value);
      expect(mounted.calls).toHaveBeenCalledOnce();
      s.scope.dispose();
      expect(mounted.dispose).toHaveBeenCalledOnce();
    } finally {
      s.close();
    }
  });
  it("draws the 2D map in the chosen style in its view, and one hidden behind the 3D view when it is shown", async () => {
    const s = setup();
    try {
      const field = (name: string) => s.panel.querySelector<HTMLSelectElement>(`[data-presentation-field="${name}"]`)!,
        choose = (name: string, value: string) => {
          field(name).value = value;
          field(name).dispatchEvent(new Event("change"));
        },
        svg = () => s.map.querySelector<SVGSVGElement>(".ce-vector-svg")!;
      s.map.replaceChildren(drawVectorMap(s.doc, "regions"));
      expect(svg().dataset.mapStyle).toBe("standard");
      svg().setAttribute("viewBox", "1 2 30 30");
      const draft = document.createElementNS("http://www.w3.org/2000/svg", "path");
      svg().append(draft);
      choose("mapStyle", "parchment");
      expect(svg().dataset.mapStyle).toBe("parchment");
      expect(svg().getAttribute("viewBox")).toBe("1 2 30 30");
      expect(draft.parentElement).toBe(svg());
      choose("view", "3d");
      await vi.waitFor(() => expect(mounted.calls).toHaveBeenCalledOnce());
      choose("mapStyle", "standard");
      expect(svg().dataset.mapStyle).toBe("parchment");
      choose("view", "2d");
      expect(svg().dataset.mapStyle).toBe("standard");
      expect(mounted.update).not.toHaveBeenCalled();
    } finally {
      writeVectorMapStyle("standard");
      s.close();
    }
  });
  it("takes over a document that draws the same without redrawing the 3D view", async () => {
    const s = setup();
    try {
      const view = s.panel.querySelector<HTMLSelectElement>('[data-presentation-field="view"]')!,
        show = (value: string) => {
          view.value = value;
          view.dispatchEvent(new Event("change"));
        },
        next = { ...s.doc };
      show("3d");
      await vi.waitFor(() => expect(mounted.calls).toHaveBeenCalledOnce());
      expect(s.ui.replaceUndrawn({ ...s.doc }, next)).toBe(false);
      expect(s.ui.replaceUndrawn(s.doc, next)).toBe(true);
      show("2d");
      show("3d");
      s.ui.rendered(next, "regions");
      expect(mounted.update).not.toHaveBeenCalled();
    } finally {
      s.close();
    }
  });
  it("sets the mesh editor's 3D display settings and the trees' month on the shown view (P9j-1)", async () => {
    const s = setup();
    try {
      const view = s.panel.querySelector<HTMLSelectElement>('[data-presentation-field="view"]')!,
        field = (name: string) => s.panel.querySelector<HTMLSelectElement>(`[data-vector-display] [name="${name}"]`)!;
      view.value = "3d";
      view.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(mounted.calls).toHaveBeenCalledOnce());
      expect(mounted.view.mock.calls[0][1].season).toMatchObject({ month: "descriptor", latitude: 45 });
      field("forestQuality").value = "light";
      field("forestQuality").dispatchEvent(new Event("change"));
      expect(mounted.setDisplay).toHaveBeenLastCalledWith({ forestQuality: "light" });
      field("modelQuality").value = "low";
      field("modelQuality").dispatchEvent(new Event("change"));
      expect(mounted.setDisplay).toHaveBeenLastCalledWith({ quality: "low" });
      field("outskirtsSimplification").value = "off";
      field("outskirtsSimplification").dispatchEvent(new Event("change"));
      expect(mounted.setDisplay).toHaveBeenLastCalledWith({ simplification: { urban: "auto", outskirts: "off" } });
      // A standalone town has no monthly climate: its month and latitude are sliders.
      const latitude = s.panel.querySelector<HTMLInputElement>('[data-vector-display] [name="treeSeasonLatitude"]')!;
      latitude.value = "60";
      latitude.dispatchEvent(new Event("input"));
      expect(mounted.setDisplay.mock.lastCall![0].season).toMatchObject({ latitude: 60 });
    } finally {
      localStorage.clear();
      s.close();
    }
  });
  it("lights the shown view with the mesh editor's sun, fog and scenery and reports its performance (P9j-2)", async () => {
    const s = setup();
    try {
      const view = s.panel.querySelector<HTMLSelectElement>('[data-presentation-field="view"]')!;
      view.value = "3d";
      view.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(mounted.calls).toHaveBeenCalledOnce());
      const lighting = mounted.view.mock.calls[0][1].lighting;
      expect(Object.keys(lighting).sort()).toEqual(["fog", "scenery", "sun"]);
      const sun = s.panel.querySelector<HTMLElement>("[data-vector-display] .ce-sun-controls")!;
      expect(sun.hidden).toBe(false);
      const enabled = sun.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      enabled.checked = true;
      enabled.dispatchEvent(new Event("change"));
      expect(mounted.relight).toHaveBeenCalled();
      expect(lighting.sun.enabled).toBe(true);
      const performance = s.panel.querySelector<HTMLDetailsElement>(".ce-performance")!;
      performance.open = true;
      performance.dispatchEvent(new Event("toggle"));
      expect(performance.querySelector("pre")!.textContent).toContain("3D");
      performance.open = false;
      performance.dispatchEvent(new Event("toggle"));
    } finally {
      localStorage.clear();
      s.close();
    }
  });
  it("ignores a late recipe worker result after a new document render", () => {
    const s = setup(),
      commit = vi.fn();
    let latest: { onmessage?: (event: MessageEvent) => void; terminate: ReturnType<typeof vi.fn> };
    class FakeWorker {
      onmessage?: (e: MessageEvent) => void;
      terminate = vi.fn();
      postMessage() {}
      constructor() {
        latest = this;
      }
    }
    vi.stubGlobal("Worker", FakeWorker);
    try {
      s.ui.replay({ input: syntheticVectorInput(), skeleton: DEFAULT_VECTOR_GENERATION }, commit);
      const delayed = latest!.onmessage!;
      s.ui.refresh();
      delayed({ data: { document: s.doc } } as MessageEvent);
      expect(latest!.terminate).toHaveBeenCalled();
      expect(commit).not.toHaveBeenCalled();
    } finally {
      s.close();
    }
  });
});
