import { randomGeography, randomSeed } from "@/city-editor/generators/generation/settings";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DisplayState, DocumentsState, GenerationState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import { buildCastleControls } from "./castleControls";
import { buildDecorationControls } from "./decorationControls";
import type { DocumentPanelUi } from "./documentPanel";
import { type createEditorControls, div, text } from "./editorControls";
import { buildElevationReliefControls } from "./elevationReliefControls";
import { buildGenerationModeControl, type CityModeGrid } from "./generationModeControl";
import type { GenerationPanelUi } from "./generationPanel";
import type { buildGenerationStatus } from "./generationStatus";
import { generationSection, generationTabs, standaloneSettings } from "./generationWorkspace";
import { buildMoatInputs } from "./moatControls";
import { buildTerrainFieldControls } from "./terrainFieldControls";
import { buildWallTowerSpacingInput } from "./wallTowerSpacingControl";

export interface GenerateWindowContext {
  /** The window's content, filled here. */
  content: HTMLElement;
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  documents: DocumentsState;
  generation: GenerationState;
  display: Pick<DisplayState, "hideBuildings">;
  documentUi: Pick<DocumentPanelUi, "size" | "gridKindSelect" | "hexSizeInput" | "syncGridKindUi">;
  generationUi: GenerationPanelUi;
  statusUi: ReturnType<typeof buildGenerationStatus>;
  cityModeGrid: CityModeGrid | undefined;
  commit: (next: CityDocument, label?: string) => void;
  runContextAction: (operation: () => CityDocument | null, label?: string) => void;
  rememberGenerationState: () => void;
  syncGenerateControls: () => void;
  showNotice: (value: string, redraw?: boolean) => void;
  syncCity3d: () => void;
  generateFarmland: () => void;
  generateFromEdits: () => void;
  rerunLastStage: () => void;
  runCompleteGeneration: () => void;
  rollNewTown: () => void;
}

/** The Generate window: the mode, the run buttons and the tabs that arrange every generation setting. */
export function buildGenerateWindow(ctx: GenerateWindowContext) {
  const { scope, documents, statusUi, commit } = ctx;
  const { checkbox, label, makeButton } = ctx.controls;
  const moatInputs = buildMoatInputs(ctx);
  const castle = buildCastleControls(ctx);
  const terrainField = buildTerrainFieldControls(ctx);
  const synthControls = buildSynthControls(ctx);
  const elevationTintInput = checkbox(documents.documentState.showElevationTint !== false, visible => {
    commit(
      { ...documents.documentState, showElevationTint: visible },
      editorText("cityEditor.messages.showElevationTint")
    );
  });
  const decorationUi = buildDecorationControls(ctx);
  const { generationModeSelect, getCityModeGrid } = buildGenerationModeControl(ctx);
  const newGenerationButton = makeButton(editorText("cityEditor.messages.newCity"), () => ctx.rollNewTown());
  newGenerationButton.classList.add("ce-new-generation");
  const reliefUi = buildElevationReliefControls(ctx);
  const wallTowerSpacingInput = buildWallTowerSpacingInput(ctx);

  const elements = div();
  elements.append(
    synthControls,
    terrainElements(ctx, reliefUi, terrainField),
    appearanceSection(ctx, castle.castleInputs.get("style")!.closest("label")!),
    cityElements(ctx, castle.castleControls, moatInputs, wallTowerSpacingInput),
    generationSection("cityEditor.forest.title", [ctx.generationUi.forestControls.root])
  );
  const decoration = div();
  decoration.append(decorationUi.decorationControls);
  ctx.content.append(
    label(editorText("cityEditor.messages.generationMode"), generationModeSelect),
    newGenerationButton,
    statusUi.generationProgress,
    statusUi.cancelGeneration,
    overview(ctx),
    ctx.generationUi.settingFeedback,
    generationTabs(scope, [
      { id: "basics", title: "cityEditor.generationWorkspace.basics", content: basicsTab(ctx) },
      { id: "elements", title: "cityEditor.generationWorkspace.elements", content: elements },
      { id: "view", title: "cityEditor.generationWorkspace.view", content: viewTab(ctx, elevationTintInput) },
      { id: "debug", title: "cityEditor.generationWorkspace.debug", content: debugTab(ctx) },
      { id: "decoration", title: "cityEditor.generationWorkspace.decoration", content: decoration }
    ])
  );
  return {
    moatInputs,
    castleInputs: castle.castleInputs,
    synthControls,
    elevationTintInput,
    decorationUi,
    getCityModeGrid
  };
}

/** The coast, rivers and relief of a standalone site. */
function buildSynthControls(ctx: GenerateWindowContext): HTMLDivElement {
  const { label, toggleLabel } = ctx.controls;
  const ui = ctx.generationUi;
  const synthControls = div("ce-generate-synth ce-terrain-generation-controls");
  synthControls.append(
    label(editorText("cityEditor.messages.coast"), ui.coastSelect),
    label(editorText("cityEditor.messages.rivers"), ui.riversSelect),
    toggleLabel(editorText("cityEditor.messages.reliefHilltop"), ui.reliefInput)
  );
  return synthControls;
}

/** The town features, above the tabs. */
function overview({ generationUi: ui }: GenerateWindowContext): HTMLDivElement {
  const cityGenerationControls = div("ce-city-generation-controls ce-generation-overview");
  const importedFeaturesNotice = text(
    editorText("cityEditor.generationWorkspace.importedFeatures", {
      action: editorText("cityEditor.messages.useStandaloneSite")
    })
  );
  importedFeaturesNotice.className = "ce-imported-features-notice";
  cityGenerationControls.append(
    generationSection("cityEditor.messages.features", [ui.featureGrid, importedFeaturesNotice])
  );
  return cityGenerationControls;
}

/** The seed, period, population and town structure. */
function basicsTab(ctx: GenerateWindowContext): HTMLDivElement {
  const { generation } = ctx;
  const { label, makeButton } = ctx.controls;
  const ui = ctx.generationUi;
  const randomizeGeographyButton = makeButton(editorText("cityEditor.messages.randomizeGeography"), () => {
    generation.generateSettings.config = randomGeography();
    if (generation.generateSettings.generationMethod === "skeleton-first") {
      generation.generateSettings.config.features.citadel = false;
      generation.generateSettings.config.layout = "organic";
      generation.generateSettings.layout = "organic";
    }
    generation.generateSeed = randomSeed();
    ctx.syncGenerateControls();
    generation.stepIndex = -1;
    ctx.rerunLastStage();
    ctx.showNotice(editorText("cityEditor.messages.geographyRandomized"));
  });
  const completeGenerationButton = makeButton(editorText("cityEditor.messages.generateCompleteCity"), () =>
    ctx.runCompleteGeneration()
  );
  completeGenerationButton.classList.add("ce-complete-generation");
  const basics = div();
  const cityBasics = div("ce-city-generation-controls");
  cityBasics.append(
    ui.importedBox,
    generationSection("cityEditor.generationWorkspace.population", [ui.populationControls]),
    generationSection("cityEditor.generationWorkspace.structure", [
      ui.skeletonControls,
      standaloneSettings(label(editorText("cityEditor.messages.cityLayout"), ui.layoutSelect))
    ]),
    standaloneSettings(randomizeGeographyButton)
  );
  basics.append(
    ui.seedLabel,
    completeGenerationButton,
    ui.copyLinkButton,
    label(editorText("cityEditor.messages.historicalPeriod"), ui.historicalPeriodSelect),
    cityBasics
  );
  return basics;
}

/** The relief, the terrain field with its terraces, and the rivers. */
function terrainElements(
  ctx: GenerateWindowContext,
  reliefUi: ReturnType<typeof buildElevationReliefControls>,
  terrainField: ReturnType<typeof buildTerrainFieldControls>
): HTMLDivElement {
  const { label } = ctx.controls;
  const ui = ctx.generationUi;
  const terrainElements = div("ce-terrain-generation-controls");
  terrainElements.append(
    generationSection("cityEditor.generationWorkspace.terrain", [
      label(editorText("cityEditor.messages.elevationPreset"), reliefUi.elevationPresetSelect),
      label(editorText("cityEditor.messages.elevationRotation"), reliefUi.elevationRotationInput),
      label(editorText("cityEditor.messages.elevationRelief"), reliefUi.elevationReliefControl),
      reliefUi.updateElevationReliefButton,
      standaloneSettings(
        label(editorText("cityEditor.messages.terrainField"), terrainField.terrainFieldSelect),
        terrainField.convertCellsButton,
        (() => {
          const controls = div("ce-city-generation-controls");
          controls.append(
            label(editorText("cityEditor.messages.terraces"), terrainField.terraceSelect),
            label(editorText("cityEditor.messages.terraceStep"), terrainField.terraceStepInput)
          );
          return controls;
        })()
      )
    ]),
    generationSection(
      "cityEditor.messages.rivers",
      [
        standaloneSettings(label(editorText("cityEditor.messages.riverPlacement"), ui.riverPlacementSelect)),
        label(editorText("cityEditor.messages.riverDrop"), reliefUi.riverDropControl)
      ],
      "rivers"
    )
  );
  // Attach dependent controls to their owning elements without discarding saved values.
  terrainField.terraceStepInput.closest("label")!.dataset.generationRequires = "terraces";
  ui.riverPlacementSelect.closest("label")!.dataset.generationRequires = "singleRiver,walls";
  return terrainElements;
}

/** The look of the buildings and the castle. */
function appearanceSection({ controls, generationUi: ui }: GenerateWindowContext, castleStyleControl: HTMLElement) {
  return generationSection("cityEditor.generationWorkspace.appearance", [
    controls.label(editorText("cityEditor.messages.currentBuildingGeneration"), ui.currentBuildingPatternSelect),
    ui.appearanceControls.root,
    castleStyleControl
  ]);
}

/** The walls, citadel, housing and streets of a town. */
function cityElements(
  ctx: GenerateWindowContext,
  castleControls: HTMLElement,
  moatInputs: ReturnType<typeof buildMoatInputs>,
  wallTowerSpacingInput: HTMLInputElement
): HTMLDivElement {
  const { label, toggleLabel } = ctx.controls;
  const ui = ctx.generationUi;
  const cityElements = div("ce-city-generation-controls");
  cityElements.append(
    ui.wallShapeControls,
    generationSection(
      "cityEditor.messages.walls",
      [
        ui.fortificationControls,
        label(editorText("cityEditor.messages.wallMaterial"), ui.wallMaterialSelect),
        label(editorText("cityEditor.messages.coastalWalls"), ui.seaWallSelect),
        moatInputs.get("town")!.closest("label")!,
        label(editorText("cityEditor.messages.townWallRings"), ui.townWallRingsSelect),
        label(editorText("cityEditor.messages.townWallBuildOrder"), ui.townWallBuildOrderSelect),
        label(editorText("cityEditor.messages.urbanAreaInsideWalls"), ui.walledShareInput),
        label(editorText("cityEditor.messages.wallTowerSpacing"), wallTowerSpacingInput)
      ],
      "walls"
    ),
    generationSection(
      "cityEditor.messages.citadel",
      [castleControls, moatInputs.get("castle")!.closest("label")!],
      "citadel"
    ),
    generationSection("cityEditor.generationWorkspace.housing", [
      label(editorText("cityEditor.messages.buildingGeneration"), ui.buildingPatternSelect),
      label(editorText("cityEditor.messages.urbanCoreAllocationMode"), ui.urbanCoreModeSelect),
      ui.housingSummary
    ]),
    generationSection("cityEditor.generationWorkspace.streets", [
      toggleLabel(editorText("cityEditor.messages.avoidSea"), ui.avoidSeaInput),
      approachCommerceToggle(ctx),
      label(editorText("cityEditor.messages.streetFarEnd"), ui.farNodeSelect),
      ui.bearingsLabel
    ])
  );
  ui.seaWallSelect.closest("label")!.dataset.generationRequires = "coast";
  return cityElements;
}

/** Whether trade gathers along the approach roads. */
function approachCommerceToggle({ controls, generation }: GenerateWindowContext): HTMLLabelElement {
  const input = controls.checkbox(generation.generateSettings.approachCommerce === "on", checked => {
    if (checked) generation.generateSettings.approachCommerce = "on";
    else delete generation.generateSettings.approachCommerce;
  });
  input.className = "ce-approach-commerce";
  input.title = editorText("cityEditor.messages.approachCommerceHint");
  return controls.toggleLabel(editorText("cityEditor.messages.approachCommerce"), input);
}

/** The layers and render quality. */
function viewTab(ctx: GenerateWindowContext, elevationTintInput: HTMLInputElement): HTMLDivElement {
  const { label, toggleLabel } = ctx.controls;
  const ui = ctx.generationUi;
  const view = div();
  view.append(
    generationSection("cityEditor.generationWorkspace.layers", [
      ui.meshToggleRow,
      toggleLabel(editorText("cityEditor.messages.showUrbanCore"), ui.coreLayerInput),
      toggleLabel(editorText("cityEditor.messages.showFMGSurroundings"), ui.regionalLayerInput),
      toggleLabel(editorText("cityEditor.messages.showElevationTint"), elevationTintInput)
    ]),
    label(editorText("cityEditor.messages.renderQuality"), ui.renderQualitySelect),
    ui.appearanceControls.viewControls,
    generationSection("cityEditor.forest.title", [ui.forestControls.view])
  );
  return view;
}

/** The failure preview and the generation stages, one at a time. */
function debugTab(ctx: GenerateWindowContext): HTMLDivElement {
  const { label, makeButton, toggleLabel } = ctx.controls;
  const ui = ctx.generationUi;
  const { failureDebugInput, failureDebugSummary, closeFailurePreview } = ctx.statusUi;
  const debug = div();
  const cityDebug = div("ce-city-generation-controls");
  cityDebug.append(
    generationSection("cityEditor.generationStages.title", [
      ui.stageContainer,
      ui.stepRow,
      Object.assign(
        makeButton(editorText("cityEditor.messages.generateFromEdits"), () => ctx.generateFromEdits()),
        { className: "ce-generate-from-edits", title: editorText("cityEditor.messages.generateFromEditsHelp") }
      ),
      label(editorText("cityEditor.messages.3NPatchesBlankAuto"), ui.urbanNPatchesInput)
    ])
  );
  debug.append(
    toggleLabel(editorText("cityEditor.messages.debugShowGenerationFailurePreview"), failureDebugInput),
    failureDebugSummary,
    closeFailurePreview,
    cityDebug
  );
  return debug;
}
