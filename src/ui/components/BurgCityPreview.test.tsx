import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { BurgData } from "@/store/burgEditorState";
import { BurgCityPreview } from "./BurgCityPreview";

const mocks = vi.hoisted(() => ({
  jobs: [] as Array<{
    source: unknown;
    task: unknown;
    resolve: (result: { document: VectorCityDocument } | null) => void;
    cancel: ReturnType<typeof vi.fn>;
  }>,
  serialize: vi.fn(() => "<svg/>"),
  request: vi.fn((input: unknown) => ({ source: { input }, task: { kind: "city" } })),
  grid: vi.fn(() => ({ frame: { extentMeters: 1500 } })),
  frame: vi.fn(() => ({})),
  shoreDistance: vi.fn(() => 632),
  crop: vi.fn((doc: unknown) => doc),
  view: vi.fn((doc: { frame: { extentMeters: number } }, scale: number) =>
    Math.min(doc.frame.extentMeters, 400 * scale)
  ),
  revision: "one"
}));
vi.mock("react-i18next", async importOriginal => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock("@/controllers/burg-editor", () => ({ burgEditorActions: { openCityEditor: vi.fn() } }));
vi.mock("@/services/burgSiteDescriptor", () => ({
  getHandoffSiteDescriptor: (id: number) => ({
    burg: {
      id,
      seed: "same",
      group: "village",
      population: 400,
      walls: false,
      waterAccess: { port: { river: true, sea: true, lake: false } },
      riverPlacement: { bankDistanceMeters: 492 }
    },
    frame: { extentMeters: 1500 },
    biome: { id: 6 },
    revision: mocks.revision
  })
}));
vi.mock("@/city-editor/services/io/incomingCity", () => ({
  parseDescriptor: JSON.parse,
  shareFromDescriptor: (descriptor: unknown) => ({
    seed: "same",
    size: "small",
    grid: "evolution",
    settings: { population: { targetPopulation: 400 } },
    descriptor
  })
}));
vi.mock("@/city-editor/generators/document", () => ({
  createGridDocument: mocks.grid,
  descriptorFrameGridOptions: mocks.frame,
  seaPortShoreDistanceMeters: mocks.shoreDistance
}));
vi.mock("@/city-editor/generators/generation/settings", () => ({ defaultGenerationSettings: () => ({}) }));
vi.mock("@/city-editor/generators/vector/generation/editorCity", () => ({
  defaultVectorCityChoices: () => ({ seed: "same" }),
  vectorCityRequest: mocks.request
}));
vi.mock("@/city-editor/services/vectorGenerationWorkerClient", () => ({
  startVectorGeneration: (source: unknown, task: unknown) => {
    let resolve!: (result: { document: VectorCityDocument } | null) => void;
    const result = new Promise<{ document: VectorCityDocument } | null>(r => {
      resolve = r;
    });
    const cancel = vi.fn();
    mocks.jobs.push({ source, task, resolve, cancel });
    return { result, cancel };
  }
}));
vi.mock("@/city-editor/services/io/vector/exports", () => ({ serializeVectorSvg: mocks.serialize }));
vi.mock("@/city-editor/generators/vector/generation/mapCrop", () => ({
  cropVectorCityToMap: mocks.crop,
  vectorWallViewMeters: mocks.view
}));
vi.mock("./CityPreviewViewport", () => ({
  CityPreviewViewport: ({ url }: { url: string }) => <img src={url} alt="preview" />
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let createUrl: ReturnType<typeof vi.fn>;
let revokeUrl: ReturnType<typeof vi.fn>;
const city = { document: { frame: { extentMeters: 1500 } } as VectorCityDocument };
async function render(id: number) {
  await act(async () => {
    root.render(<BurgCityPreview burgData={{ id } as BurgData} />);
  });
  await act(async () => {
    await vi.dynamicImportSettled();
  });
}
beforeEach(() => {
  mocks.jobs.length = 0;
  mocks.revision = "one";
  mocks.serialize.mockClear();
  mocks.grid.mockClear();
  mocks.request.mockClear();
  mocks.frame.mockClear();
  mocks.shoreDistance.mockClear();
  mocks.crop.mockClear();
  createUrl = vi.fn().mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second");
  revokeUrl = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("cancels old requests, ignores their completion, and releases displayed URLs", async () => {
  await render(1);
  await render(2);
  expect(mocks.jobs).toHaveLength(2);
  expect(mocks.jobs[0].cancel).toHaveBeenCalledOnce();
  await act(async () => mocks.jobs[0].resolve(city));
  expect(createUrl).not.toHaveBeenCalled();
  await act(async () => mocks.jobs[1].resolve(city));
  expect(host.querySelector("img")?.getAttribute("src")).toBe("blob:first");
  await render(3);
  expect(revokeUrl).toHaveBeenCalledWith("blob:first");
  await act(async () => mocks.jobs[2].resolve(city));
  await act(async () => root.unmount());
  expect(revokeUrl).toHaveBeenCalledWith("blob:second");
});
it("uses the full snapshot key, ignores object identity changes and regenerates changed inputs", async () => {
  await render(1);
  await render(1);
  expect(mocks.jobs).toHaveLength(1);
  mocks.revision = "two";
  await render(1);
  expect(mocks.jobs).toHaveLength(2);
  expect(mocks.jobs[0].cancel).toHaveBeenCalledOnce();
});
it("retries the same failed input", async () => {
  await render(1);
  await act(async () => mocks.jobs[0].resolve(null));
  const retry = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("previewRetry"))!;
  expect(retry).toBeTruthy();
  await act(async () => retry.click());
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  expect(mocks.jobs).toHaveLength(2);
  await act(async () => mocks.jobs[1].resolve(city));
  expect(host.querySelector("img")).not.toBeNull();
});

it("generates the meshless city CE opens an FMG city with, in CE's frame", async () => {
  await render(1);
  expect(mocks.frame).toHaveBeenCalledWith({ extentMeters: 1500 }, true, 492, 632);
  expect(mocks.grid).toHaveBeenCalledWith(expect.objectContaining({ biome: { id: 6 } }));
  expect(mocks.request).toHaveBeenCalledWith(
    expect.objectContaining({
      seed: "same",
      frame: { extentMeters: 1500 },
      settings: expect.objectContaining({ plotFabric: "burgage-village", wallShape: "round" })
    }),
    { seed: "same" },
    expect.any(Function)
  );
  // The preview shows the town without its open land (ce-meshless-deferred-land-use.md §4.4).
  expect(mocks.jobs[0].task).toEqual({ kind: "city", landUse: false });
});

it("shows the town about its wall by the preference, cut from the town on its whole range (ce-meshless-widened-frame.md §12)", async () => {
  const { appPreferencesStore } = await import("@/store/appPreferencesState");
  appPreferencesStore.getState().setPreference("cityPreviewWallScale", 1.5);
  await render(1);
  expect(mocks.request).toHaveBeenCalledWith(
    expect.objectContaining({ frameScale: expect.any(Number) }),
    expect.anything(),
    expect.any(Function)
  );
  await act(async () => mocks.jobs[0].resolve(city));
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  expect(mocks.crop).toHaveBeenLastCalledWith(
    expect.objectContaining({ frame: expect.objectContaining({ mapExtentMeters: 600 }) })
  );
  // A new range draws the same town again, without generating it again.
  await act(async () => appPreferencesStore.getState().setPreference("cityPreviewWallScale", 2));
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  expect(mocks.crop).toHaveBeenLastCalledWith(
    expect.objectContaining({ frame: expect.objectContaining({ mapExtentMeters: 800 }) })
  );
  expect(mocks.jobs).toHaveLength(1);
});
