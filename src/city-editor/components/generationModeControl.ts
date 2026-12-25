import { type CitySizePreset, createGridDocument } from "@/city-editor/generators/document";
import { clone } from "@/city-editor/generators/mesh";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DocumentsState, GenerationState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import type { DocumentPanelUi } from "./documentPanel";
import type { createEditorControls } from "./editorControls";

/** The grid and source document city mode had when fort mode took its small hex grid. */
export type CityModeGrid = { size: string; grid: DocumentsState["gridKind"]; hexSize: number; source: CityDocument };

/** City, fort or terrain mode. Fort mode has a grid of its own; leaving it restores the city's. */
export function buildGenerationModeControl(ctx: {
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState" | "gridKind" | "gridSeed" | "hexSizeMeters">;
  generation: Pick<GenerationState, "generateSettings" | "completeSource" | "completeResult" | "lastGeneratedStep">;
  documentUi: Pick<DocumentPanelUi, "size" | "gridKindSelect" | "hexSizeInput" | "syncGridKindUi">;
  /** Kept from the mount before a language change. */
  cityModeGrid: CityModeGrid | undefined;
  syncGenerateControls: () => void;
}) {
  const { scope, documents, generation, documentUi, syncGenerateControls } = ctx;
  const { select } = ctx.controls;
  let cityModeGrid = ctx.cityModeGrid;
  const generationModeSelect = select(["city", "fort", "terrain"], generation.generateSettings.mode ?? "city");
  generationModeSelect.className = "ce-generation-mode";
  generationModeSelect.options[0].textContent = editorText("cityEditor.messages.cityMode");
  generationModeSelect.options[1].textContent = editorText("cityEditor.messages.fortMode");
  generationModeSelect.options[2].textContent = editorText("cityEditor.messages.terrainMode");
  scope.listen(generationModeSelect, "change", () => {
    const mode = generationModeSelect.value as "city" | "fort" | "terrain";
    generation.generateSettings.mode = mode;
    generation.generateSettings.generationRetry = undefined;
    generation.completeResult = documents.documentState;
    generation.lastGeneratedStep = null;
    if (mode === "terrain" && !generation.generateSettings.forestSettings)
      generation.generateSettings.forestSettings = { version: 1, mode: "surroundings", density: "standard" };
    if (mode === "fort") {
      cityModeGrid = {
        size: documentUi.size.value,
        grid: documents.gridKind,
        hexSize: documents.hexSizeMeters,
        source: clone(generation.completeSource ?? documents.documentState)
      };
      documentUi.size.value = "micro";
      documents.gridKind = "hex";
      documents.hexSizeMeters = 20;
    } else if (cityModeGrid) {
      documentUi.size.value = cityModeGrid.size;
      documents.gridKind = cityModeGrid.grid;
      documents.hexSizeMeters = cityModeGrid.hexSize;
    }
    documentUi.gridKindSelect.value = documents.gridKind;
    documentUi.hexSizeInput.value = String(documents.hexSizeMeters);
    documentUi.hexSizeInput.dispatchEvent(new Event("input"));
    documentUi.syncGridKindUi();
    generation.completeSource =
      mode !== "fort" && cityModeGrid
        ? clone(cityModeGrid.source)
        : mode === "terrain"
          ? clone(generation.completeSource ?? documents.documentState)
          : createGridDocument({
              size: documentUi.size.value as CitySizePreset,
              grid: documents.gridKind,
              hexSizeMeters: documents.hexSizeMeters,
              seed: documents.gridSeed
            });
    syncGenerateControls();
  });
  return { generationModeSelect, getCityModeGrid: () => cityModeGrid };
}
