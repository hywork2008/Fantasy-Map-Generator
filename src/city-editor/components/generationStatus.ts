import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { GenerationState } from "@/city-editor/state/editorSession";
import { editorText } from "@/i18n/editorMessages";
import type { createEditorControls } from "./editorControls";

/** The progress line, its cancel button and the failure preview's switch; a running generation locks the rest of the editor. */
export function buildGenerationStatus(ctx: {
  root: HTMLElement;
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  generation: Pick<GenerationState, "generationJob">;
  clearFailurePreview: () => void;
}) {
  const { root, scope, generation, clearFailurePreview } = ctx;
  const { checkbox, makeButton } = ctx.controls;
  const failureDebugInput = checkbox(false, checked => {
    if (!checked) clearFailurePreview();
  });
  failureDebugInput.setAttribute("aria-label", editorText("cityEditor.messages.debugShowGenerationFailurePreview"));
  const failureDebugSummary = document.createElement("div");
  failureDebugSummary.className = "ce-generation-debug-summary";
  failureDebugSummary.setAttribute("aria-live", "polite");
  failureDebugSummary.hidden = true;
  const closeFailurePreview = makeButton(editorText("cityEditor.messages.closeFailureHighlighting"), () =>
    clearFailurePreview()
  );
  closeFailurePreview.hidden = true;
  const generationProgress = document.createElement("output");
  generationProgress.className = "ce-generation-progress";
  generationProgress.setAttribute("aria-live", "polite");
  const cancelGeneration = makeButton(editorText("cityEditor.messages.cancelGeneration"), () =>
    generation.generationJob?.cancel()
  );
  cancelGeneration.hidden = true;
  // Keep the document and settings stable until the result is committed.
  for (const eventName of ["click", "pointerdown", "change", "input", "keydown"]) {
    scope.listen(
      root,
      eventName,
      event => {
        if (!generation.generationJob || event.target === cancelGeneration) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true
    );
  }
  return { failureDebugInput, failureDebugSummary, closeFailurePreview, generationProgress, cancelGeneration };
}
