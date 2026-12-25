import { randomSeed } from "@/city-editor/generators/generation/settings";
import { regenerateRuralLand } from "@/city-editor/generators/roadsideFarms";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DisplayState, DocumentsState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import { type createEditorControls, div } from "./editorControls";
import { generationSection } from "./generationWorkspace";

/** The trees on vacant lots and the farmland around a finished town. */
export function buildDecorationControls(ctx: {
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState">;
  display: Pick<DisplayState, "hideBuildings">;
  commit: (next: CityDocument, label?: string) => void;
  generateFarmland: () => void;
}) {
  const { scope, documents, display, commit, generateFarmland } = ctx;
  const { makeButton, checkbox, select, label, toggleLabel } = ctx.controls;
  const vacantTreesInput = checkbox(false, visible => {
    const current = documents.documentState;
    if (!current.vacantLotTrees) return;
    commit(
      { ...current, vacantLotTrees: { ...current.vacantLotTrees, visible } },
      editorText("cityEditor.messages.showVacantLotTrees")
    );
  });
  const generateVacantTreesButton = makeButton(editorText("cityEditor.messages.generateVacantLotTrees"), () => {
    const current = documents.documentState;
    if (current.appearance !== "town" || display.hideBuildings) return;
    commit(
      { ...current, vacantLotTrees: { seed: randomSeed(), visible: true } },
      editorText("cityEditor.messages.generateVacantLotTrees")
    );
  });
  const regenerateFarmlandButton = makeButton(editorText("cityEditor.messages.regenerateFarmland"), () => {
    if (documents.documentState.appearance !== "town" || display.hideBuildings) return;
    const current = documents.documentState;
    commit(
      regenerateRuralLand({
        ...current,
        ruralFieldSettings: {
          ...current.ruralFieldSettings,
          mode: current.ruralFieldSettings?.mode === "off" ? "manual" : current.ruralFieldSettings?.mode,
          coveragePercent: current.ruralFieldSettings?.coveragePercent ?? 70
        }
      }),
      editorText("cityEditor.messages.regenerateFarmland")
    );
    generateFarmland();
  });
  const farmlandSystemSelect = select(["auto", "open-field", "bocage", "planned", "mechanized"], "auto");
  const farmlandSystems = ["auto", "open-field", "bocage", "planned", "mechanized"] as const;
  for (const [index, option] of Array.from(farmlandSystemSelect.options).entries())
    option.textContent = editorText(`cityEditor.messages.farmlandSystem_${farmlandSystems[index]}`);
  farmlandSystemSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandSystem"));
  const farmlandYearInput = document.createElement("input");
  farmlandYearInput.type = "number";
  farmlandYearInput.min = "0";
  farmlandYearInput.step = "1";
  farmlandYearInput.style.width = "5em";
  farmlandYearInput.setAttribute("aria-label", editorText("cityEditor.messages.farmlandYear"));
  const farmlandModeSelect = select(["manual", "background", "off"], "manual");
  for (const [i, value] of (["manual", "background", "off"] as const).entries())
    farmlandModeSelect.options[i].textContent = editorText(`cityEditor.messages.farmlandMode_${value}`);
  farmlandModeSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandGeneration"));
  const farmlandRangeSelect = select(["whole-frame", "near-city"], "whole-frame");
  for (const [i, value] of (["whole-frame", "near-city"] as const).entries())
    farmlandRangeSelect.options[i].textContent = editorText(`cityEditor.messages.farmlandRange_${value}`);
  farmlandRangeSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandRange"));
  const farmlandDirectionSelect = select(["all", "north", "east", "south", "west"], "all");
  for (const [i, value] of (["all", "north", "east", "south", "west"] as const).entries())
    farmlandDirectionSelect.options[i].textContent = editorText(`cityEditor.messages.farmlandDirection_${value}`);
  farmlandDirectionSelect.setAttribute("aria-label", editorText("cityEditor.messages.farmlandDirection"));
  const farmlandCoverageInput = document.createElement("input");
  Object.assign(farmlandCoverageInput, { type: "number", min: "0", max: "100", step: "10", value: "70" });
  farmlandCoverageInput.style.width = "5em";
  farmlandCoverageInput.setAttribute("aria-label", editorText("cityEditor.messages.farmlandCoverage"));
  const farmlandSummary = document.createElement("output");
  farmlandSummary.hidden = true;
  const updateFarmland = () => {
    const current = documents.documentState;
    const year = Number(farmlandYearInput.value);
    const coverage = Number(farmlandCoverageInput.value);
    if (!Number.isSafeInteger(year) || year < 0 || !Number.isFinite(coverage) || coverage < 0 || coverage > 100) return;
    const system = farmlandSystemSelect.value as NonNullable<CityDocument["ruralFieldSettings"]>["system"] | "auto";
    commit(
      regenerateRuralLand({
        ...current,
        ruralFieldSettings: {
          ...current.ruralFieldSettings,
          system: system === "auto" ? undefined : system,
          rotationYear: year,
          mode: farmlandModeSelect.value as "manual" | "background" | "off",
          range: farmlandRangeSelect.value as "near-city" | "whole-frame",
          direction: farmlandDirectionSelect.value as "all" | "north" | "east" | "south" | "west",
          coveragePercent: coverage
        }
      }),
      editorText("cityEditor.messages.regenerateFarmland")
    );
  };
  scope.listen(farmlandSystemSelect, "change", updateFarmland);
  scope.listen(farmlandYearInput, "change", updateFarmland);
  for (const input of [farmlandModeSelect, farmlandRangeSelect, farmlandDirectionSelect, farmlandCoverageInput])
    scope.listen(input, "change", updateFarmland);
  const decorationControls = div("ce-city-decoration");
  decorationControls.append(
    generationSection("cityEditor.generationWorkspace.trees", [
      generateVacantTreesButton,
      toggleLabel(editorText("cityEditor.messages.showVacantLotTrees"), vacantTreesInput)
    ]),
    generationSection("cityEditor.generationWorkspace.farmland", [
      regenerateFarmlandButton,
      label(editorText("cityEditor.messages.farmlandGeneration"), farmlandModeSelect),
      label(editorText("cityEditor.messages.farmlandRange"), farmlandRangeSelect),
      label(editorText("cityEditor.messages.farmlandDirection"), farmlandDirectionSelect),
      label(editorText("cityEditor.messages.farmlandCoverage"), farmlandCoverageInput),
      label(editorText("cityEditor.messages.farmlandSystem"), farmlandSystemSelect),
      label(editorText("cityEditor.messages.farmlandYear"), farmlandYearInput),
      farmlandSummary
    ])
  );
  return {
    decorationControls,
    vacantTreesInput,
    generateVacantTreesButton,
    regenerateFarmlandButton,
    farmlandSystemSelect,
    farmlandYearInput,
    farmlandModeSelect,
    farmlandRangeSelect,
    farmlandDirectionSelect,
    farmlandCoverageInput,
    farmlandSummary
  };
}

export type DecorationUi = ReturnType<typeof buildDecorationControls>;
