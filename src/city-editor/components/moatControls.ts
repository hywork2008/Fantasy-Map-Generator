import { clearGenerationPreviewCache } from "@/city-editor/generators/generation/previews";
import type { DocumentsState, GenerationState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { editorOptionText, editorText } from "@/i18n/editorMessages";
import type { createEditorControls } from "./editorControls";

/** The moats outside the town wall and the citadel; a change also applies to the unlocked circuits of the current town. */
export function buildMoatInputs(ctx: {
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState">;
  generation: Pick<GenerationState, "generateSettings" | "completeResult">;
  runContextAction: (operation: () => CityDocument | null, label?: string) => void;
}): Map<"town" | "castle", HTMLInputElement> {
  const { documents, generation, runContextAction } = ctx;
  const { checkbox, toggleLabel } = ctx.controls;
  const moatInputs = new Map<"town" | "castle", HTMLInputElement>();
  for (const scope of ["town", "castle"] as const) {
    const input = checkbox(!!generation.generateSettings.moats?.[scope], checked => {
      generation.generateSettings.moats = { ...generation.generateSettings.moats, [scope]: checked };
      generation.completeResult = null;
      clearGenerationPreviewCache();
      runContextAction(() => {
        const next = structuredClone(documents.documentState);
        if (next.fabric?.generation)
          next.fabric.generation.settings.moats = { ...next.fabric.generation.settings.moats, [scope]: checked };
        for (const circuit of next.defenseCircuits ?? []) {
          if (circuit.scope === scope && !circuit.locked)
            circuit.moat = { enabled: checked, widthMeters: circuit.moat?.widthMeters ?? (scope === "town" ? 12 : 8) };
        }
        return next;
      }, editorOptionText("moat"));
    });
    input.className = `ce-moat-${scope}`;
    moatInputs.set(scope, input);
    const row = toggleLabel(
      scope === "town"
        ? editorText("cityEditor.messages.townWallOuterMoat")
        : editorText("cityEditor.messages.citadelOuterMoat"),
      input
    );
    row.classList.add("ce-moat-settings");
  }
  return moatInputs;
}
