import type { DocumentPanelUi } from "@/city-editor/components/documentPanel";
import type { GenerationPanelUi } from "@/city-editor/components/generationPanel";
import type { ToolPaletteUi } from "@/city-editor/components/toolPalette";
import { orientTempleHybrid } from "@/city-editor/generators/civicPlacement";
import { setBuildingPattern } from "@/city-editor/generators/fabricDistricts";
import { clearGenerationPreviewCache } from "@/city-editor/generators/generation/previews";
import { randomSeed, riversForCount } from "@/city-editor/generators/generation/settings";
import { validateLandmarks } from "@/city-editor/generators/landmarks";
import { SHIP_SPECS } from "@/city-editor/renderers/shipSpecifications";
import type {
  DisplayState,
  DocumentsState,
  GenerationState,
  InteractionState
} from "@/city-editor/state/editorSession";
import type { GridKind } from "@/city-editor/types/contracts/document";
import type {
  CityLayout,
  SiteConfig,
  WallCoastChoice,
  WallMaterialChoice
} from "@/city-editor/types/contracts/siteConfig";
import type { FarNodeMode } from "@/city-editor/types/contracts/streets";
import type { CityDocument, LandmarkAsset } from "@/city-editor/types/document";
import type { EraseTarget } from "@/city-editor/types/editor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { ShipType } from "@/city-editor/types/ships";
import { formatDistance } from "@/city-editor/utils/editorUnits";
import { editorText } from "@/i18n/editorMessages";
import { generationStages } from "./generationStages";
export interface PanelEventsContext {
  toolUi: Pick<
    ToolPaletteUi,
    "landmarkSelect" | "landmarkAngle" | "landmarkFile" | "shipSelect" | "shipSizeInput" | "shipAngle"
  >;
  documentUi: Pick<
    DocumentPanelUi,
    | "hexSizeInput"
    | "hexSizeValue"
    | "gridKindSelect"
    | "syncGridKindUi"
    | "showLabelsInput"
    | "brushSizeInput"
    | "brushSizeValue"
    | "eraseTargetInput"
    | "junctionMaxGapInput"
    | "junctionMaxGapValue"
    | "gridEvoSlider"
  >;
  generationUi: Pick<
    GenerationPanelUi,
    | "currentBuildingPatternSelect"
    | "historicalPeriodSelect"
    | "layoutSelect"
    | "buildingPatternSelect"
    | "coastSelect"
    | "seaWallSelect"
    | "wallMaterialSelect"
    | "riversSelect"
    | "riverPlacementSelect"
    | "stageSlider"
    | "setStageStep"
    | "urbanNPatchesInput"
    | "urbanCoreModeSelect"
    | "walledShareInput"
    | "townWallBuildOrderSelect"
    | "townWallRingsSelect"
    | "inferredHistoryWalls"
    | "farNodeSelect"
    | "syncBearingsRow"
    | "bearingsInput"
    | "renderQualitySelect"
    | "seedInput"
  >;

  scope: import("@/city-editor/services/editorLifetime").EditorLifetime;
  interaction: InteractionState;
  refresh: () => void;
  updateLandmarkPreview: () => void;
  documents: DocumentsState;
  commit: (next: CityDocument, label?: string) => void;
  showNotice: (value: string, redraw?: boolean) => void;
  updateShipPreview: () => void;
  display: DisplayState;
  redrawMap: () => void;
  brushSizeText: () => string;
  updateWardBrushPreview: (event?: PointerEvent) => void;
  refreshJunctionGapScale: () => void;
  generation: GenerationState;
  syncGridEvoUi: () => void;
  syncGenerateControls: () => void;
  rerunLastStage: () => void;
  syncStageUi: (step: number) => void;
  runCompleteGeneration: () => void;
}
export function bindPanelEvents(ctx: PanelEventsContext, binding: PanelBinding) {
  switch (binding) {
    case "landmarkSelect:change": {
      ctx.scope.listen(ctx.toolUi.landmarkSelect, "change", () => {
        ctx.interaction.landmarkAssetId = ctx.toolUi.landmarkSelect.value;
        ctx.refresh();
      });
      break;
    }
    case "landmarkAngle:change": {
      ctx.scope.listen(ctx.toolUi.landmarkAngle, "change", () => {
        ctx.interaction.landmarkRotationDegrees = Number(ctx.toolUi.landmarkAngle.value) || 0;
        ctx.updateLandmarkPreview();
      });
      break;
    }
    case "landmarkFile:change": {
      ctx.scope.listen(ctx.toolUi.landmarkFile, "change", () => {
        const file = ctx.toolUi.landmarkFile.files?.[0];
        if (!file) return;
        void file.text().then(source => {
          if (!ctx.scope.active) return;
          try {
            const asset = JSON.parse(source) as LandmarkAsset;
            const trial: CityDocument = {
              ...ctx.documents.documentState,
              version: ctx.documents.documentState.sceneRegions ? 4 : 3,
              landmarkAssets: [asset],
              landmarks: []
            };
            if (validateLandmarks(trial).length) throw new Error(editorText("cityEditor.messages.invalidAsset"));
            const already = (ctx.documents.documentState.landmarkAssets ?? []).some(
              item => item.id === asset.id && item.revision === asset.revision
            );
            if (!already)
              ctx.commit(
                {
                  ...ctx.documents.documentState,
                  version: ctx.documents.documentState.sceneRegions ? 4 : 3,
                  landmarkAssets: [...(ctx.documents.documentState.landmarkAssets ?? []), asset]
                },
                editorText("cityEditor.messages.import", { value0: asset.name })
              );
            ctx.interaction.landmarkAssetId = `${asset.id}@${asset.revision}`;
            ctx.interaction.tool = "landmark";
            ctx.refresh();
          } catch {
            ctx.showNotice(editorText("cityEditor.messages.checkTheLandmarkAssetFormat"));
          }
        });
      });
      break;
    }
    case "shipSelect:change": {
      ctx.scope.listen(ctx.toolUi.shipSelect, "change", () => {
        ctx.interaction.shipType = ctx.toolUi.shipSelect.value as ShipType;
        ctx.interaction.shipSizeMeters = SHIP_SPECS[ctx.interaction.shipType].defaultSizeMeters;
        ctx.toolUi.shipSizeInput.value = String(ctx.interaction.shipSizeMeters);
        ctx.updateShipPreview();
        ctx.refresh();
      });
      break;
    }
    case "shipSizeInput:input": {
      ctx.scope.listen(ctx.toolUi.shipSizeInput, "input", () => {
        ctx.interaction.shipSizeMeters =
          Number(ctx.toolUi.shipSizeInput.value) || SHIP_SPECS[ctx.interaction.shipType].defaultSizeMeters;
        ctx.updateShipPreview();
      });
      break;
    }
    case "shipAngle:input": {
      ctx.scope.listen(ctx.toolUi.shipAngle, "input", () => {
        ctx.interaction.shipAngleDegrees = Number(ctx.toolUi.shipAngle.value) || 0;
        ctx.updateShipPreview();
      });
      break;
    }
    case "hexSizeInput:input": {
      ctx.scope.listen(ctx.documentUi.hexSizeInput, "input", () => {
        ctx.documents.hexSizeMeters = Number(ctx.documentUi.hexSizeInput.value);
        ctx.documentUi.hexSizeValue.textContent = formatDistance(ctx.documents.hexSizeMeters);
      });
      break;
    }
    case "gridKindSelect:change": {
      ctx.scope.listen(ctx.documentUi.gridKindSelect, "change", () => {
        ctx.documents.gridKind = ctx.documentUi.gridKindSelect.value as GridKind;
        ctx.documentUi.syncGridKindUi();
      });
      break;
    }
    case "showLabelsInput:change": {
      ctx.scope.listen(ctx.documentUi.showLabelsInput, "change", () => {
        ctx.display.showSelectionLabels = ctx.documentUi.showLabelsInput.checked;
        ctx.redrawMap();
      });
      break;
    }
    case "brushSizeInput:input": {
      ctx.scope.listen(ctx.documentUi.brushSizeInput, "input", () => {
        ctx.interaction.brushSizeCells = Number(ctx.documentUi.brushSizeInput.value);
        ctx.documentUi.brushSizeValue.textContent = ctx.brushSizeText();
        ctx.updateWardBrushPreview();
      });
      break;
    }
    case "eraseTargetInput:change": {
      ctx.scope.listen(ctx.documentUi.eraseTargetInput, "change", () => {
        ctx.interaction.eraseTarget = ctx.documentUi.eraseTargetInput.value as EraseTarget;
      });
      break;
    }
    case "junctionMaxGapInput:input": {
      ctx.scope.listen(ctx.documentUi.junctionMaxGapInput, "input", () => {
        ctx.interaction.junctionMaxGapMeters = Number(ctx.documentUi.junctionMaxGapInput.value);
        ctx.documentUi.junctionMaxGapValue.textContent = formatDistance(ctx.interaction.junctionMaxGapMeters);
        ctx.refreshJunctionGapScale();
      });
      break;
    }
    case "gridEvoSlider:input": {
      ctx.scope.listen(ctx.documentUi.gridEvoSlider, "input", () => {
        ctx.generation.gridEvoIndex = Number(ctx.documentUi.gridEvoSlider.value);
        ctx.syncGridEvoUi();
        ctx.redrawMap();
      });
      break;
    }
    case "currentBuildingPatternSelect:change": {
      ctx.scope.listen(ctx.generationUi.currentBuildingPatternSelect, "change", () => {
        const pattern = ctx.generationUi.currentBuildingPatternSelect.value as "legacy" | "medieval";
        ctx.generation.generateSettings.buildingPattern = pattern;
        ctx.commit(
          setBuildingPattern(ctx.documents.documentState, pattern),
          editorText("cityEditor.messages.changeBuildingPattern")
        );
        if (ctx.documents.documentState.appearance === "town") {
          ctx.generation.completeResult = ctx.documents.documentState;
          ctx.generation.completeResultSettings = JSON.stringify(ctx.generation.generateSettings);
        }
        ctx.syncGenerateControls();
      });
      break;
    }
    case "historicalPeriodSelect:change": {
      ctx.scope.listen(ctx.generationUi.historicalPeriodSelect, "change", () => {
        const period = ctx.generationUi.historicalPeriodSelect
          .value as import("@/city-editor/types/document").HistoricalPeriod;
        ctx.generation.generateSettings.historicalPeriod = period;
        const next = { ...ctx.documents.documentState, historicalPeriod: period };
        const plaza = next.elements.find(e => e.kind === "plaza");
        for (const elem of next.elements) {
          if (elem.kind === "temple" && elem.point && !elem.locked) {
            elem.rotation = orientTempleHybrid(elem.point, elem.rotation ?? 0, plaza?.point, period);
          }
        }
        ctx.commit(next, editorText("cityEditor.messages.changeHistoricalPeriod"));
        if (ctx.documents.documentState.appearance === "town") {
          ctx.generation.completeResult = next;
          ctx.generation.completeResultSettings = JSON.stringify(ctx.generation.generateSettings);
        }
        ctx.syncGenerateControls();
      });
      break;
    }
    case "layoutSelect:change": {
      ctx.scope.listen(ctx.generationUi.layoutSelect, "change", () => {
        const val = ctx.generationUi.layoutSelect.value as CityLayout;
        ctx.generation.generateSettings.layout = val;
        ctx.generation.generateSettings.config.layout = val;
      });
      break;
    }
    case "buildingPatternSelect:change": {
      ctx.scope.listen(ctx.generationUi.buildingPatternSelect, "change", () => {
        const currentStage = generationStages(ctx.generation.generateSettings).find(
          stage => stage.step === ctx.generation.currentStageStep
        );
        const facilities = ctx.generationUi.buildingPatternSelect.value === "medieval-facilities";
        ctx.generation.generateSettings.buildingPattern = facilities
          ? "medieval"
          : (ctx.generationUi.buildingPatternSelect.value as "legacy" | "medieval");
        ctx.generation.generateSettings.facilityLayout = facilities ? "population" : undefined;
        ctx.generation.completeResult = null;
        clearGenerationPreviewCache();
        const stage = generationStages(ctx.generation.generateSettings).find(
          stage => stage.id === (currentStage?.id === "facilities" && !facilities ? "blocks" : currentStage?.id)
        );
        ctx.syncStageUi(stage?.step ?? 1);
      });
      break;
    }
    case "coastSelect:change": {
      ctx.scope.listen(ctx.generationUi.coastSelect, "change", () => {
        ctx.generation.generateSettings.config.coast = ctx.generationUi.coastSelect.value as SiteConfig["coast"];
        ctx.generation.generateSettings.config.rivers = riversForCount(
          ctx.generation.generateSettings.config,
          ctx.generation.generateSettings.config.rivers.length
        );
      });
      break;
    }
    case "seaWallSelect:change": {
      ctx.scope.listen(ctx.generationUi.seaWallSelect, "change", () => {
        ctx.generation.generateSettings.config.wall.coast = ctx.generationUi.seaWallSelect.value as WallCoastChoice;
        ctx.generation.completeResult = null;
        clearGenerationPreviewCache();
      });
      break;
    }
    case "wallMaterialSelect:change": {
      ctx.scope.listen(ctx.generationUi.wallMaterialSelect, "change", () => {
        ctx.generation.generateSettings.config.wall.material = ctx.generationUi.wallMaterialSelect
          .value as WallMaterialChoice;
        ctx.generation.completeResult = null;
        clearGenerationPreviewCache();
      });
      break;
    }
    case "riversSelect:change": {
      ctx.scope.listen(ctx.generationUi.riversSelect, "change", () => {
        ctx.generation.generateSettings.config.rivers = riversForCount(
          ctx.generation.generateSettings.config,
          Number(ctx.generationUi.riversSelect.value)
        );
      });
      break;
    }
    case "riverPlacementSelect:change": {
      ctx.scope.listen(ctx.generationUi.riverPlacementSelect, "change", () => {
        ctx.generation.generateSettings.riverPlacement = ctx.generationUi.riverPlacementSelect
          .value as GenerationSettings["riverPlacement"];
        ctx.generation.completeResult = null;
        clearGenerationPreviewCache();
      });
      break;
    }
    case "stageSlider:input": {
      ctx.scope.listen(ctx.generationUi.stageSlider, "input", () => {
        const step = Number(ctx.generationUi.stageSlider.value);
        ctx.generationUi.setStageStep(step);
      });
      break;
    }
    case "urbanNPatchesInput:change": {
      ctx.scope.listen(ctx.generationUi.urbanNPatchesInput, "change", () => {
        const raw = ctx.generationUi.urbanNPatchesInput.value.trim();
        if (raw === "") {
          ctx.generation.generateSettings.urbanNPatches = undefined;
          return;
        }
        const n = Math.round(Number(raw));
        if (!Number.isFinite(n) || n < 1) {
          ctx.generationUi.urbanCoreModeSelect.value = ctx.generation.generateSettings.urbanCoreMode ?? "legacy";
          ctx.generationUi.urbanNPatchesInput.value =
            ctx.generation.generateSettings.urbanNPatches != null
              ? String(ctx.generation.generateSettings.urbanNPatches)
              : "";
          return;
        }
        ctx.generation.generateSettings.urbanNPatches = n;
      });
      break;
    }
    case "urbanCoreModeSelect:change": {
      ctx.scope.listen(ctx.generationUi.urbanCoreModeSelect, "change", () => {
        ctx.generation.generateSettings.urbanCoreMode = ctx.generationUi.urbanCoreModeSelect.value as
          | "legacy"
          | "compact";
        ctx.generation.completeResult = null;
        clearGenerationPreviewCache();
        ctx.generation.completeResultSettings = null;
        ctx.rerunLastStage();
      });
      break;
    }
    case "walledShareInput:change": {
      ctx.scope.listen(ctx.generationUi.walledShareInput, "change", () => {
        const raw = ctx.generationUi.walledShareInput.value.trim();
        const n = Number(raw);
        if (!raw) ctx.generation.generateSettings.walledAreaShare = undefined;
        else if (Number.isFinite(n) && n >= 5 && n <= 100) ctx.generation.generateSettings.walledAreaShare = n / 100;
        ctx.generationUi.walledShareInput.value =
          ctx.generation.generateSettings.walledAreaShare === undefined
            ? ""
            : String(ctx.generation.generateSettings.walledAreaShare * 100);
      });
      break;
    }
    case "townWallBuildOrderSelect:change": {
      ctx.scope.listen(ctx.generationUi.townWallBuildOrderSelect, "change", () => {
        ctx.generation.generateSettings.townWallBuildOrder =
          ctx.generationUi.townWallBuildOrderSelect.value === "inner-first" ? "inner-first" : undefined;
        delete ctx.generation.generateSettings.townWallDefensePolicy;
        ctx.generation.completeResult = null;
        clearGenerationPreviewCache();
        ctx.generation.completeResultSettings = null;
        ctx.syncStageUi(ctx.generation.currentStageStep);
      });
      break;
    }
    case "townWallRingsSelect:change": {
      ctx.scope.listen(ctx.generationUi.townWallRingsSelect, "change", () => {
        const value = ctx.generationUi.townWallRingsSelect.value;
        ctx.generation.generateSettings.townWallRings =
          value === "single" ? (ctx.generationUi.inferredHistoryWalls() ? "single" : undefined) : "double";
        ctx.generation.generateSettings.innerWallState = value === "razed" ? "razed" : undefined;
        ctx.generationUi.townWallBuildOrderSelect.disabled = value === "single";
        ctx.generation.completeResult = null;
        clearGenerationPreviewCache();
        ctx.generation.completeResultSettings = null;
        ctx.syncStageUi(ctx.generation.currentStageStep);
      });
      break;
    }
    case "farNodeSelect:change": {
      ctx.scope.listen(ctx.generationUi.farNodeSelect, "change", () => {
        ctx.generation.streets.farNode = ctx.generationUi.farNodeSelect.value as FarNodeMode;
        ctx.generationUi.syncBearingsRow();
      });
      break;
    }
    case "bearingsInput:change": {
      ctx.scope.listen(ctx.generationUi.bearingsInput, "change", () => {
        const parsed = ctx.generationUi.bearingsInput.value
          .split(/[,\s]+/)
          .map(s => Number(s))
          .filter(n => Number.isFinite(n));
        ctx.generation.streets.manualBearings = parsed.length ? parsed.map(n => ((n % 360) + 360) % 360) : undefined;
        ctx.generationUi.bearingsInput.value =
          ctx.generation.streets.manualBearings?.map(n => String(n)).join(", ") ?? "";
      });
      break;
    }
    case "renderQualitySelect:change": {
      ctx.scope.listen(ctx.generationUi.renderQualitySelect, "change", () => ctx.redrawMap());
      break;
    }
    case "seedInput:input": {
      ctx.scope.listen(ctx.generationUi.seedInput, "input", () => {
        ctx.generation.generateSeed = ctx.generationUi.seedInput.value;
      });
      break;
    }
    case "seedInput:keydown": {
      ctx.scope.listen(ctx.generationUi.seedInput, "keydown", event => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        if (!ctx.generation.generateSeed.trim()) ctx.generation.generateSeed = randomSeed();
        ctx.generationUi.seedInput.value = ctx.generation.generateSeed;
        ctx.runCompleteGeneration();
      });
      break;
    }
  }
}

export type PanelBinding =
  | "landmarkSelect:change"
  | "landmarkAngle:change"
  | "landmarkFile:change"
  | "shipSelect:change"
  | "shipSizeInput:input"
  | "shipAngle:input"
  | "hexSizeInput:input"
  | "gridKindSelect:change"
  | "showLabelsInput:change"
  | "brushSizeInput:input"
  | "eraseTargetInput:change"
  | "junctionMaxGapInput:input"
  | "gridEvoSlider:input"
  | "currentBuildingPatternSelect:change"
  | "historicalPeriodSelect:change"
  | "layoutSelect:change"
  | "buildingPatternSelect:change"
  | "coastSelect:change"
  | "seaWallSelect:change"
  | "wallMaterialSelect:change"
  | "riversSelect:change"
  | "riverPlacementSelect:change"
  | "stageSlider:input"
  | "urbanNPatchesInput:change"
  | "urbanCoreModeSelect:change"
  | "walledShareInput:change"
  | "townWallBuildOrderSelect:change"
  | "townWallRingsSelect:change"
  | "farNodeSelect:change"
  | "bearingsInput:change"
  | "renderQualitySelect:change"
  | "seedInput:input"
  | "seedInput:keydown";
