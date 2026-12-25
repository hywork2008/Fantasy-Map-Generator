import {
  type CivicElementKind,
  createCastlePlanFromCells,
  finishManualGeometry,
  placeCivicElement,
  registerTownFromWalls,
  settleManualCity
} from "@/city-editor/generators/manualCompletion";
import type { DocumentsState, GenerationState, InteractionState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { type createEditorControls, div } from "./editorControls";

/** Stages of "New city" that no drawing tool reproduces, applied to the live edits. */
export function buildManualCompletionPanel(ctx: {
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState">;
  interaction: Pick<InteractionState, "selection">;
  generation: Pick<GenerationState, "generateSeed" | "generateSettings">;
  commit: (next: CityDocument, label?: string) => void;
  showNotice: (value: string) => void;
  generateFromEdits: () => void;
}): HTMLDivElement {
  const { documents, interaction, generation, commit, showNotice, generateFromEdits } = ctx;
  const { makeButton } = ctx.controls;
  const manualCompletionAction = (
    labelKey: EditorMessageKey,
    failureKey: EditorMessageKey,
    operation: () => CityDocument | null
  ): HTMLButtonElement =>
    makeButton(editorText(labelKey), () => {
      let next: CityDocument | null = null;
      try {
        next = operation();
      } catch (error) {
        console.error(error);
      }
      if (next) commit(next, editorText(labelKey));
      else showNotice(editorText(failureKey));
    });
  const selectedFaceId = () => interaction.selection.faceId ?? null;
  const placeCivic = (kind: CivicElementKind) => () => {
    const faceId = selectedFaceId();
    return faceId ? placeCivicElement(documents.documentState, faceId, kind) : null;
  };
  const manualSeed = () => documents.documentState.generationSeed ?? generation.generateSeed;
  const manualCompletionGrid = div("ce-manual-completion");
  manualCompletionGrid.append(
    manualCompletionAction(
      "cityEditor.manualCompletion.registerTown",
      "cityEditor.manualCompletion.registerTownFailed",
      () => registerTownFromWalls(documents.documentState)
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.castlePlan",
      "cityEditor.manualCompletion.castlePlanFailed",
      () => createCastlePlanFromCells(documents.documentState, selectedFaceId())
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.plaza",
      "cityEditor.manualCompletion.selectLandCell",
      placeCivic("plaza")
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.temple",
      "cityEditor.manualCompletion.selectLandCell",
      placeCivic("temple")
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.harbor",
      "cityEditor.manualCompletion.selectHarborCell",
      placeCivic("harbor")
    ),
    manualCompletionAction(
      "cityEditor.manualCompletion.finishGeometry",
      "cityEditor.manualCompletion.finishGeometryFailed",
      () => finishManualGeometry(documents.documentState, manualSeed())
    ),
    manualCompletionAction("cityEditor.manualCompletion.settle", "cityEditor.manualCompletion.settleFailed", () =>
      settleManualCity(documents.documentState, manualSeed(), {
        historicalPeriod: generation.generateSettings.historicalPeriod
      })
    ),
    makeButton(editorText("cityEditor.messages.generateFromEdits"), () => generateFromEdits())
  );
  for (const button of manualCompletionGrid.querySelectorAll("button")) button.title = button.textContent ?? "";
  return manualCompletionGrid;
}
