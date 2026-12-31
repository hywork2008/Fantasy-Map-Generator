import { withVectorLandUse } from "@/city-editor/generators/vector/generation/urban";
import type { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { readLandUseViewPreferences } from "@/city-editor/services/landUseViewPreferences";
import { startVectorLandUse } from "@/city-editor/services/vectorLandUseWorkerClient";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

export type VectorLandUseState = "idle" | "running" | "failed";

/** Whether a document is a town still without its open land (ce-meshless-deferred-land-use.md §4.2). */
export const lacksVectorLandUse = (doc: Readonly<VectorCityDocument>) => !!doc.urban && !doc.environment?.landUse;

/**
 * The page's open-land jobs (ce-meshless-deferred-land-use.md §4.2): a town is generated without its open land, which
 * is split here in a worker of its own and added to the history entry it was split for, in place, so it is no step
 * of Undo. One job at a time, for the current entry.
 */
export function createVectorLandUseJobs(
  scope: EditorLifetime,
  history: Pick<VectorDocumentHistory, "peek" | "currentEntryKey" | "dress">,
  /** The entry `key`, which held `source`, was given its open land; called before waiting saves go on. */
  onDressed: (key: object, source: Readonly<VectorCityDocument>) => void,
  onState: (state: VectorLandUseState) => void,
  start = startVectorLandUse
) {
  let job: { key: object; cancel(): void; done: Promise<void> } | undefined;
  // Entries whose town has no open land to split, or whose split failed: not tried again by themselves.
  const settled = new WeakSet<object>();
  const begin = () => {
    const key = history.currentEntryKey,
      source = history.peek() as VectorCityDocument;
    if (!lacksVectorLandUse(source) || job?.key === key) return;
    job?.cancel();
    const started = start(source);
    let state: VectorLandUseState = "idle";
    const done = started.result.then(
      landUse => {
        settled.add(key);
        if (landUse && history.dress(key, withVectorLandUse(source, landUse))) onDressed(key, source);
      },
      (error: unknown) => {
        if (error instanceof Error && error.message === "land-use-cancelled") return;
        settled.add(key);
        state = "failed";
      }
    );
    const mine = { key, cancel: started.cancel, done };
    job = mine;
    onState("running");
    void done.then(() => {
      if (job !== mine) return;
      job = undefined;
      if (scope.active) onState(state);
    });
  };
  scope.own(() => job?.cancel());
  return {
    /** After the current entry changed: in the background mode its open land is begun when it lacks it. */
    sync() {
      const key = history.currentEntryKey;
      if (readLandUseViewPreferences().landUseMode === "background" && !settled.has(key)) begin();
    },
    /** The add button of the on-demand mode: begins the current entry's open land. */
    add() {
      settled.delete(history.currentEntryKey);
      begin();
    },
    /** Whether the current entry's open land is being split. */
    get running() {
      return !!job && job.key === history.currentEntryKey;
    },
    /**
     * Resolves once the current entry's open land being split is added, or its job ends without it (§2.2). At once
     * when nothing is being split for it: in the on-demand mode before the add button is pressed.
     */
    async whenLandUseReady(): Promise<void> {
      while (job && job.key === history.currentEntryKey) await job.done;
    }
  };
}
