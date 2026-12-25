import { DEFAULT_TERRACE_STEP_METERS } from "@/city-editor/generators/terracePlanning";
import { convertCellsToField } from "@/city-editor/generators/terrainField/cellsToField";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DocumentsState, GenerationState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import type { TerrainTemplateId } from "@/city-editor/types/terrain";
import { editorText } from "@/i18n/editorMessages";
import type { createEditorControls } from "./editorControls";

/** The natural terrain template, the conversion of cell elevations into one, and the terraces. */
export function buildTerrainFieldControls(ctx: {
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState">;
  generation: Pick<GenerationState, "generateSettings">;
  commit: (next: CityDocument, label?: string) => void;
  showNotice: (value: string) => void;
  syncGenerateControls: () => void;
}) {
  const { scope, documents, generation, commit, showNotice, syncGenerateControls } = ctx;
  const { makeButton, numberInput, select } = ctx.controls;
  // Terraces level the site's relief into flat steps; streets cross them as ramps or stairs.
  const terrainFieldSelect = select(
    ["off", "dome", "crag", "spur", "meander", "escarpment", "noise"],
    generation.generateSettings.terrainField?.template === "cells"
      ? "off"
      : (generation.generateSettings.terrainField?.template ?? "off")
  );
  terrainFieldSelect.className = "ce-terrain-field";
  const terrainFieldLabel = (value: string) =>
    editorText(
      value === "off"
        ? "cityEditor.messages.terrainFieldOff"
        : value === "dome"
          ? "cityEditor.messages.terrainFieldDome"
          : value === "crag"
            ? "cityEditor.messages.terrainFieldCrag"
            : value === "spur"
              ? "cityEditor.messages.terrainFieldSpur"
              : value === "meander"
                ? "cityEditor.messages.terrainFieldMeander"
                : value === "escarpment"
                  ? "cityEditor.messages.terrainFieldEscarpment"
                  : "cityEditor.messages.terrainFieldNoise"
    );
  for (const option of terrainFieldSelect.options) option.textContent = terrainFieldLabel(option.value);
  scope.listen(terrainFieldSelect, "change", () => {
    const template = terrainFieldSelect.value;
    if (template === "off") delete generation.generateSettings.terrainField;
    else {
      generation.generateSettings.terrainField = {
        template: template as TerrainTemplateId
      };
      generation.generateSettings.elevationPreset = "flat";
      const castle = generation.generateSettings.castle ?? {};
      generation.generateSettings.castle = {
        ...castle,
        ground: castle.ground ?? "cliff",
        groundRiseMeters: castle.groundRiseMeters ?? 0
      };
    }
    syncGenerateControls();
  });
  const convertCellsButton = makeButton(editorText("cityEditor.messages.convertCellElevations"), () => {
    const next = convertCellsToField(documents.documentState);
    if (!next) {
      showNotice(editorText("cityEditor.messages.buildingNeedsField"));
      return;
    }
    commit(next, editorText("cityEditor.messages.convertCellElevations"));
    generation.generateSettings.elevationPreset = "flat";
    delete generation.generateSettings.terrainField;
    syncGenerateControls();
  });
  convertCellsButton.className = "ce-convert-cells";
  const terraceSelect = select(["natural", "terraces"], generation.generateSettings.terraces ? "terraces" : "natural");
  for (const option of terraceSelect.options)
    option.textContent = editorText(
      option.value === "terraces" ? "cityEditor.messages.terracesOn" : "cityEditor.messages.terracesOff"
    );
  const terraceStepInput = numberInput(
    String(generation.generateSettings.terraces?.stepMeters ?? DEFAULT_TERRACE_STEP_METERS),
    "1",
    "0.5"
  );
  const applyTerraces = () => {
    const step = Number(terraceStepInput.value);
    if (terraceSelect.value === "terraces" && Number.isFinite(step) && step > 0)
      generation.generateSettings.terraces = { stepMeters: step };
    else delete generation.generateSettings.terraces;
  };
  scope.listen(terraceSelect, "change", applyTerraces);
  scope.listen(terraceStepInput, "change", applyTerraces);
  return { terrainFieldSelect, convertCellsButton, terraceSelect, terraceStepInput };
}
