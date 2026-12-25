import {
  applyElevationRelief,
  ELEVATION_PRESETS,
  ELEVATION_RELIEF_MAX,
  ELEVATION_RELIEF_MIN,
  ELEVATION_RELIEF_STEP,
  elevationReliefScale,
  elevationRotationDegrees,
  isElevationPreset,
  presetAmplitude
} from "@/city-editor/generators/elevationPreset";
import { clone } from "@/city-editor/generators/mesh";
import { RIVER_DROP_MIN, riverDropMeters, riverDropUpperFor } from "@/city-editor/generators/riverSurface";
import { installNaturalTerrainField } from "@/city-editor/generators/terrainGeneration";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DocumentsState, GenerationState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import { type createEditorControls, div } from "./editorControls";

/** The height preset of the site with its direction and strength, and how deep the rivers lie in it. */
export function buildElevationReliefControls(ctx: {
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState">;
  generation: Pick<GenerationState, "generateSettings" | "generateSeed">;
  commit: (next: CityDocument, label?: string) => void;
  syncGenerateControls: () => void;
  syncCity3d: () => void;
}) {
  const { scope, documents, generation, commit, syncGenerateControls, syncCity3d } = ctx;
  const { makeButton, numberInput, rangeInput, select } = ctx.controls;
  const elevationPresetSelect = select([...ELEVATION_PRESETS], generation.generateSettings.elevationPreset ?? "flat");
  elevationPresetSelect.className = "ce-elevation-preset";
  elevationPresetSelect.title = editorText("cityEditor.messages.elevationPresetHelp");
  const elevationPresetLabel = (value: string) =>
    editorText(
      value === "slope"
        ? "cityEditor.messages.elevationSlope"
        : value === "dome"
          ? "cityEditor.messages.elevationDome"
          : value === "basin"
            ? "cityEditor.messages.elevationBasin"
            : value === "valley"
              ? "cityEditor.messages.elevationValley"
              : "cityEditor.messages.elevationFlat"
    );
  for (const option of elevationPresetSelect.options) option.textContent = elevationPresetLabel(option.value);
  scope.listen(elevationPresetSelect, "change", () => {
    const value = elevationPresetSelect.value;
    generation.generateSettings.elevationPreset = isElevationPreset(value) ? value : "flat";
    if (generation.generateSettings.elevationPreset !== "flat") delete generation.generateSettings.terrainField;
    syncGenerateControls();
  });
  const elevationRotationInput = numberInput(
    String(elevationRotationDegrees(generation.generateSettings.elevationRotation) ?? ""),
    "0",
    "any"
  );
  elevationRotationInput.max = "360";
  elevationRotationInput.className = "ce-elevation-rotation";
  elevationRotationInput.placeholder = editorText("cityEditor.messages.elevationRotationAuto");
  elevationRotationInput.title = editorText("cityEditor.messages.elevationRotationHelp");
  elevationRotationInput.disabled = !["slope", "valley"].includes(
    generation.generateSettings.elevationPreset ?? "flat"
  );
  scope.listen(elevationRotationInput, "change", () => {
    if (!elevationRotationInput.validity.valid) return;
    const rotation =
      elevationRotationInput.value === "" ? undefined : elevationRotationDegrees(elevationRotationInput.valueAsNumber);
    if (rotation === undefined) delete generation.generateSettings.elevationRotation;
    else generation.generateSettings.elevationRotation = rotation;
    elevationRotationInput.value = String(rotation ?? "");
    applyElevationReliefToDocument();
  });
  const elevationReliefInput = rangeInput(
    String(elevationReliefScale(generation.generateSettings.elevationRelief)),
    String(ELEVATION_RELIEF_MIN),
    String(ELEVATION_RELIEF_MAX),
    String(ELEVATION_RELIEF_STEP)
  );
  elevationReliefInput.className = "ce-elevation-relief";
  elevationReliefInput.title = editorText("cityEditor.messages.elevationReliefHelp");
  const elevationReliefValue = document.createElement("span");
  elevationReliefValue.className = "ce-elevation-relief-value";
  const elevationReliefControl = div("ce-elevation-relief-control");
  elevationReliefControl.append(elevationReliefInput, elevationReliefValue);
  const updateElevationReliefButton = makeButton(editorText("cityEditor.messages.updateElevationRelief"), () => {
    applyElevationReliefToDocument();
  });
  updateElevationReliefButton.className = "ce-update-elevation-relief";
  updateElevationReliefButton.title = editorText("cityEditor.messages.elevationReliefHelp");
  updateElevationReliefButton.disabled = (generation.generateSettings.elevationPreset ?? "flat") === "flat";
  function paintElevationReliefReadout(): void {
    const scale = elevationReliefScale(Number(elevationReliefInput.value));
    elevationReliefValue.textContent = editorText("cityEditor.messages.elevationReliefValue", {
      value0: scale.toFixed(1),
      value1: String(presetAmplitude(documents.documentState.frame.extentMeters, scale))
    });
  }
  function rememberElevationRelief(): void {
    const scale = elevationReliefScale(Number(elevationReliefInput.value));
    if (scale === ELEVATION_RELIEF_MIN) delete generation.generateSettings.elevationRelief;
    else generation.generateSettings.elevationRelief = scale;
    paintElevationReliefReadout();
    showRiverDrop(riverDropMeters(generation.generateSettings.riverDropMeters));
  }
  function applyElevationReliefToDocument(): void {
    rememberElevationRelief();
    const preset = generation.generateSettings.elevationPreset ?? "flat";
    if (preset === "flat") return;
    if (generation.generateSettings.mode === "terrain") {
      const next = clone(documents.documentState);
      installNaturalTerrainField(next, generation.generateSettings, generation.generateSeed);
      if (next.fabric?.generation) next.fabric.generation.settings = clone(generation.generateSettings);
      commit(next, editorText("cityEditor.messages.updateElevationRelief"));
      return;
    }
    const next = applyElevationRelief(documents.documentState, {
      elevationPreset: preset,
      elevationRelief: generation.generateSettings.elevationRelief,
      elevationRotation: generation.generateSettings.elevationRotation,
      elevationSeed: generation.generateSeed
    });
    if (next !== documents.documentState) {
      commit(next, editorText("cityEditor.messages.updateElevationRelief"));
    }
  }
  scope.listen(elevationReliefInput, "input", () => {
    rememberElevationRelief();
  });
  scope.listen(elevationReliefInput, "change", () => {
    applyElevationReliefToDocument();
  });
  paintElevationReliefReadout();
  const riverDropInput = rangeInput(
    String(riverDropMeters(generation.generateSettings.riverDropMeters)),
    String(RIVER_DROP_MIN),
    String(RIVER_DROP_MIN),
    "1"
  );
  riverDropInput.className = "ce-river-drop";
  riverDropInput.title = editorText("cityEditor.messages.riverDropHelp");
  const riverDropValue = document.createElement("span");
  riverDropValue.className = "ce-river-drop-value";
  const riverDropControl = div("ce-river-drop-control");
  riverDropControl.append(riverDropInput, riverDropValue);
  function riverDropMax(): number {
    const planned =
      (generation.generateSettings.elevationPreset ?? "flat") === "flat"
        ? 0
        : 2 + presetAmplitude(documents.documentState.frame.extentMeters, generation.generateSettings.elevationRelief);
    return riverDropUpperFor(documents.documentState, planned);
  }
  function showRiverDrop(drop: number): void {
    const max = riverDropMax();
    const shown = Math.min(max, drop);
    riverDropInput.max = String(max);
    riverDropInput.value = String(shown);
    if (shown === RIVER_DROP_MIN) delete generation.generateSettings.riverDropMeters;
    else generation.generateSettings.riverDropMeters = shown;
    riverDropValue.textContent = editorText("cityEditor.messages.riverDropValue", { value0: String(shown) });
  }
  scope.listen(riverDropInput, "input", () => {
    showRiverDrop(riverDropMeters(Number(riverDropInput.value)));
    syncCity3d();
  });
  showRiverDrop(riverDropMeters(generation.generateSettings.riverDropMeters));
  return {
    elevationPresetSelect,
    elevationRotationInput,
    elevationReliefControl,
    updateElevationReliefButton,
    riverDropControl
  };
}
