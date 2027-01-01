import { describe, expect, it, vi } from "vitest";
import { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandUse } from "@/city-editor/types/vector/landUse";
import { createVectorLandRelay } from "./vectorLandRelay";

const city = (name: string, land = true) =>
  ({ id: name, urban: {}, environment: land ? { landUse: { version: 1 } } : {} }) as unknown as VectorCityDocument;
const use = (landClass: string) => ({ version: 1, landClass, zones: [] }) as unknown as VectorLandUse;

function setUp() {
  const history = { currentEntryKey: {} },
    jobs: { resolve(land: VectorLandUse): void; cancel: ReturnType<typeof vi.fn> }[] = [],
    commit = vi.fn(),
    relay = createVectorLandRelay(new EditorLifetime(document.createElement("div")), history, commit, vi.fn(), () => {
      let resolve!: (land: VectorLandUse) => void;
      const result = new Promise<VectorLandUse>(done => {
          resolve = done;
        }),
        cancel = vi.fn();
      jobs.push({ resolve, cancel });
      return { result, cancel };
    });
  return { history, jobs, commit, relay };
}

describe("sharing out the open city's land anew", () => {
  it("commits the city once, with the land of the latest change alone", async () => {
    const { jobs, commit, relay } = setUp();
    relay.lay(city("first"));
    relay.lay(city("second"));
    expect(jobs[0].cancel).toHaveBeenCalled();
    expect(relay.pending).toMatchObject({ id: "second" });
    jobs[0].resolve(use("moor"));
    jobs[1].resolve(use("steppe"));
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0][0]).toMatchObject({ id: "second", environment: { landUse: { landClass: "steppe" } } });
    expect(relay.pending).toBeUndefined();
  });

  it("drops the land of a city changed meanwhile, and commits one without land as it is", async () => {
    const { history, jobs, commit, relay } = setUp();
    relay.lay(city("old"));
    history.currentEntryKey = {};
    jobs[0].resolve(use("moor"));
    await vi.waitFor(() => expect(relay.pending).toBeUndefined());
    expect(commit).not.toHaveBeenCalled();
    relay.lay(city("bare", false));
    expect(jobs).toHaveLength(1);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
