import { clone } from "@/city-editor/generators/mesh";
import {
  DEFAULT_WALL_TOWER_SPACING_METERS,
  WALL_TOWER_SPACING_RANGE,
  wallTowerSpacingMeters
} from "@/city-editor/generators/wallTowerSpacing";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DocumentsState, GenerationState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import type { createEditorControls } from "./editorControls";

/** Curtain tower spacing: towers are laid when the walls are drawn, so a generated town takes a new value at once. */
export function buildWallTowerSpacingInput(ctx: {
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState">;
  generation: Pick<GenerationState, "generateSettings">;
  commit: (next: CityDocument, label?: string) => void;
}): HTMLInputElement {
  const { scope, documents, generation, commit } = ctx;
  const { numberInput } = ctx.controls;
  const wallTowerSpacingInput = numberInput(
    String(wallTowerSpacingMeters(generation.generateSettings.wallTowerSpacingMeters)),
    String(WALL_TOWER_SPACING_RANGE.min),
    "5"
  );
  wallTowerSpacingInput.max = String(WALL_TOWER_SPACING_RANGE.max);
  wallTowerSpacingInput.title = editorText("cityEditor.messages.wallTowerSpacingHelp");
  scope.listen(wallTowerSpacingInput, "change", () => {
    const spacing = wallTowerSpacingMeters(Number(wallTowerSpacingInput.value));
    wallTowerSpacingInput.value = String(spacing);
    if (spacing === DEFAULT_WALL_TOWER_SPACING_METERS) delete generation.generateSettings.wallTowerSpacingMeters;
    else generation.generateSettings.wallTowerSpacingMeters = spacing;
    const generated = documents.documentState.fabric?.generation;
    if (!generated || wallTowerSpacingMeters(generated.settings.wallTowerSpacingMeters) === spacing) return;
    const next = clone(documents.documentState);
    if (spacing === DEFAULT_WALL_TOWER_SPACING_METERS) delete next.fabric!.generation!.settings.wallTowerSpacingMeters;
    else next.fabric!.generation!.settings.wallTowerSpacingMeters = spacing;
    commit(next, editorText("cityEditor.messages.updateWallTowerSpacing"));
  });
  return wallTowerSpacingInput;
}
