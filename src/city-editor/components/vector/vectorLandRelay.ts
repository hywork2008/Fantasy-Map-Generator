import { withVectorLandUse } from "@/city-editor/generators/vector/generation/urban";
import type { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { startVectorLandUse } from "@/city-editor/services/vectorLandUseWorkerClient";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * Shares out the open city's land anew under changed settings, the town itself as it stands
 * (docs/plan/ce-meshless-woods-and-fields.md §6). The old land stays in view until the new is ready, and the two are
 * one step of Undo. Only the latest change counts.
 */
export function createVectorLandRelay(
  scope: EditorLifetime,
  history: Pick<VectorDocumentHistory, "currentEntryKey">,
  commit: (doc: VectorCityDocument) => void,
  onState: (state: "idle" | "running" | "failed") => void,
  start = startVectorLandUse
) {
  let cancel: (() => void) | undefined, last: VectorCityDocument | undefined;
  const drop = () => {
    cancel?.();
    cancel = last = undefined;
  };
  scope.own(drop);
  return {
    /** The city the next change builds on, while one is being laid. */
    get pending() {
      return last;
    },
    /** `doc`: the city with its new settings; it is committed once its land is laid. */
    lay(doc: VectorCityDocument): void {
      drop();
      // Without land there is none to lay anew: it comes as it does after a generation.
      if (!doc.urban || !doc.environment?.landUse) {
        commit(doc);
        return;
      }
      const key = history.currentEntryKey,
        job = start(doc);
      cancel = job.cancel;
      last = doc;
      onState("running");
      job.result.then(
        landUse => {
          if (cancel !== job.cancel) return;
          cancel = last = undefined;
          onState("idle");
          // The city was changed meanwhile: its own next step keeps its land.
          if (scope.active && history.currentEntryKey === key) commit(withVectorLandUse(doc, landUse ?? undefined));
        },
        (error: unknown) => {
          if (cancel !== job.cancel) return;
          cancel = last = undefined;
          onState(error instanceof Error && error.message === "land-use-cancelled" ? "idle" : "failed");
        }
      );
    }
  };
}
