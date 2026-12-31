// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { writeLandUseViewPreferences } from "@/city-editor/services/landUseViewPreferences";
import type { VectorLandUseJob } from "@/city-editor/services/vectorLandUseWorkerClient";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandUse } from "@/city-editor/types/vector/landUse";
import { createVectorLandUseJobs } from "./vectorLandUseJobs";

const town = (name: string) => ({ name, urban: {}, environment: { features: {}, hidden: [] } }) as never;
const land = { zones: [] } as unknown as VectorLandUse;

/** A history of entries named by key, as the page's: the current entry and its documents only. */
function fakeHistory(first: VectorCityDocument) {
  const entries = new Map<object, VectorCityDocument>();
  let key = {};
  entries.set(key, first);
  return {
    entries,
    peek: () => entries.get(key)!,
    get currentEntryKey() {
      return key;
    },
    dress(at: object, doc: VectorCityDocument) {
      if (!entries.has(at)) return false;
      entries.set(at, doc);
      return true;
    },
    commit(doc: VectorCityDocument) {
      key = {};
      entries.set(key, doc);
    }
  };
}

function fakeStart() {
  const started: { source: VectorCityDocument; resolve(land: VectorLandUse | null): void; cancelled: boolean }[] = [];
  const start = (source: Readonly<VectorCityDocument>): VectorLandUseJob => {
    let resolve!: (land: VectorLandUse | null) => void, reject!: (error: Error) => void;
    const result = new Promise<VectorLandUse | null>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    const job = { source: source as VectorCityDocument, resolve, cancelled: false };
    started.push(job);
    return {
      result,
      cancel() {
        job.cancelled = true;
        reject(new Error("land-use-cancelled"));
      }
    };
  };
  return { started, start };
}

afterEach(() => writeLandUseViewPreferences({ landUseMode: "background", visible: true }));

it("adds the open land to the entry it was split for, in place, and saves wait for it", async () => {
  writeLandUseViewPreferences({ landUseMode: "background", visible: true });
  const history = fakeHistory(town("a")),
    { started, start } = fakeStart(),
    dressed: object[] = [],
    source = history.peek();
  const jobs = createVectorLandUseJobs(
    new EditorLifetime(document.createElement("div")),
    history,
    (...dress) => dressed.push(dress),
    () => {},
    start
  );
  const key = history.currentEntryKey;
  jobs.sync();
  expect(started).toHaveLength(1);
  let saved = false;
  const save = jobs.whenLandUseReady().then(() => (saved = true));
  await Promise.resolve();
  expect(saved).toBe(false);
  started[0].resolve(land);
  await save;
  expect(history.currentEntryKey).toBe(key);
  expect(history.peek().environment?.landUse).toBe(land);
  expect(dressed).toEqual([[key, source]]);
  expect((dressed[0] as object[])[1]).toBe(source);
  jobs.sync();
  expect(started).toHaveLength(1);
});

it("splits the land of the entry shown, and adds a superseded split only to its own entry", async () => {
  writeLandUseViewPreferences({ landUseMode: "background", visible: true });
  const history = fakeHistory(town("a")),
    { started, start } = fakeStart();
  const jobs = createVectorLandUseJobs(
    new EditorLifetime(document.createElement("div")),
    history,
    () => {},
    () => {},
    start
  );
  jobs.sync();
  history.commit(town("b"));
  jobs.sync();
  expect(started.map(s => s.cancelled)).toEqual([true, false]);
  expect(started[1].source).toBe(history.peek());
  started[1].resolve(land);
  await jobs.whenLandUseReady();
  expect(history.peek().environment?.landUse).toBe(land);
});

it("splits nothing on demand until asked, and saves then go on without waiting", async () => {
  writeLandUseViewPreferences({ landUseMode: "on-demand", visible: true });
  const history = fakeHistory(town("a")),
    { started, start } = fakeStart();
  const jobs = createVectorLandUseJobs(
    new EditorLifetime(document.createElement("div")),
    history,
    () => {},
    () => {},
    start
  );
  jobs.sync();
  expect(started).toHaveLength(0);
  await jobs.whenLandUseReady();
  jobs.add();
  expect(jobs.running).toBe(true);
  started[0].resolve(null);
  await jobs.whenLandUseReady();
  expect(jobs.running).toBe(false);
  expect(history.peek().environment?.landUse).toBeUndefined();
});
