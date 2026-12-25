import { riverDropMeters } from "@/city-editor/generators/riverSurface";
import { type City3dMountOptions, mountCity3d } from "@/city-editor/renderers/cityView";
import {
  readModelQualityPreference,
  readSimplificationPreferences,
  readTerrainSpacingPreference
} from "@/city-editor/services/browserPreferences";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { readForestViewPreferences } from "@/city-editor/services/forestViewPreferences";
import type {
  DisplayState,
  DocumentsState,
  GenerationState,
  InteractionState
} from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { createBuildingPlacement3d } from "./buildingPlacement3d";
import type { GenerationPanelUi } from "./generationPanel";
import { mountModelAuthorsPanel } from "./modelAuthorsPanel";
import { meshPerformanceCity, mountPerformancePanel } from "./performancePanel";

export type City3dView = ReturnType<typeof mountCity3d>;

/** The 3D view over the map, with its performance and model-author panels. */
export function mountCity3dView(ctx: {
  scope: EditorLifetime;
  canvas: HTMLDivElement;
  map: HTMLDivElement;
  documents: DocumentsState;
  generation: Pick<GenerationState, "generateSettings">;
  display: DisplayState;
  interaction: InteractionState;
  generationUi: Pick<GenerationPanelUi, "renderQualitySelect" | "coreLayerInput" | "regionalLayerInput">;
  /** The live view of the mount before a language change, taken over as it is. */
  retained: City3dView | undefined;
  /** Whether the next mount takes the view over, so that this one must not dispose it. */
  isHandedOver: () => boolean;
  commit: (next: CityDocument, label?: string) => void;
  showNotice: (value: string, redraw?: boolean) => void;
  updateBuildingPreview: () => void;
  adopt3dView: (center: readonly [number, number], halfView: number) => void;
}): City3dView {
  const { scope, canvas, map, documents, generation, display, interaction, generationUi } = ctx;
  const { commit, showNotice, updateBuildingPreview } = ctx;
  const options: City3dMountOptions = {
    canvasHost: canvas,
    map,
    scope,
    getDocument: () => documents.documentState,
    getViewHalfSize: () => display.halfView,
    getViewCenter: () => display.viewCenter,
    onReturnTo2d: ctx.adopt3dView,
    getModelQuality: readModelQualityPreference,
    getSimplification: readSimplificationPreferences,
    getForestQuality: () => readForestViewPreferences().quality,
    isFmgLinked: () => Boolean(generation.generateSettings.descriptor),
    getTerrainSpacing: readTerrainSpacingPreference,
    getRiverDropMeters: () => riverDropMeters(generation.generateSettings.riverDropMeters),
    placement: createBuildingPlacement3d({ documents, interaction, commit, showNotice, updateBuildingPreview })
  };
  const city3d = ctx.retained ?? mountCity3d(options);
  if (ctx.retained) city3d.adopt(options);
  scope.own(() => {
    if (!ctx.isHandedOver()) city3d.dispose();
  });
  const performancePanel = mountPerformancePanel({
    host: canvas,
    map,
    scope,
    getCity: () => meshPerformanceCity(documents.documentState),
    get3d: () => city3d.getPerformance(),
    getSettings: () => ({
      forestView: readForestViewPreferences(),
      modelQuality: readModelQualityPreference(),
      renderQuality: generationUi.renderQualitySelect.value,
      terrainSpacing: readTerrainSpacingPreference(),
      riverDropMeters: riverDropMeters(generation.generateSettings.riverDropMeters),
      coreLayer: generationUi.coreLayerInput.checked,
      regionalLayer: generationUi.regionalLayerInput.checked,
      hideBuildings: display.hideBuildings,
      hideStreetLines: display.hideStreetLines
    })
  });
  scope.own(() => performancePanel.dispose());
  const modelAuthorsPanel = mountModelAuthorsPanel({
    host: canvas,
    scope,
    getModelVariants: () => city3d.getModelVariants()
  });
  scope.own(() => modelAuthorsPanel.dispose());
  return city3d;
}
