import {
  aimBuilding,
  applyBuildingPlace,
  buildingModelName,
  cancelBuildingGesture,
  previewBuilding
} from "@/city-editor/controllers/tools/buildingTool";
import { snapFacing } from "@/city-editor/generators/freeform/facing";
import type { City3dMountOptions } from "@/city-editor/renderers/cityView";
import type { DocumentsState, InteractionState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";

/** Placing a building in the 3D view with the settings and rules of the 2D tool. */
export function createBuildingPlacement3d(ctx: {
  documents: Pick<DocumentsState, "documentState">;
  interaction: InteractionState;
  commit: (next: CityDocument, label?: string) => void;
  showNotice: (value: string) => void;
  updateBuildingPreview: () => void;
}): NonNullable<City3dMountOptions["placement"]> {
  const { documents, interaction, commit, showNotice, updateBuildingPreview } = ctx;
  return {
    active: () => interaction.tool === "building",
    rotating: () => interaction.tool === "building" && interaction.buildingGesture === "rotate",
    hover(point, ctrl) {
      aimBuilding(interaction, point, ctrl);
      updateBuildingPreview();
    },
    place(point, _shift, ctrl) {
      aimBuilding(interaction, point, ctrl);
      const placed = applyBuildingPlace(documents.documentState, interaction);
      if (!placed) return;
      if ("error" in placed) {
        showNotice(placed.error);
        return;
      }
      commit(
        placed.document,
        editorText(placed.editing ? "cityEditor.messages.updateObject" : "cityEditor.messages.placeCityEditorPage", {
          value0: buildingModelName(interaction.buildingModelId)
        })
      );
    },
    cancel() {
      cancelBuildingGesture(interaction);
      updateBuildingPreview();
    },
    wheel(delta, ctrl, fine) {
      interaction.buildingCtrl = ctrl;
      interaction.buildingFine = fine;
      interaction.buildingFacingDegrees = snapFacing(
        interaction.buildingFacingDegrees + delta,
        ctrl ? 15 : null,
        !fine
      );
      updateBuildingPreview();
    },
    ghost() {
      const preview = previewBuilding(documents.documentState, interaction);
      if (!preview) return null;
      return {
        building: preview.building,
        plot: preview.plot,
        level: preview.level,
        ok: preview.ok,
        facingDegrees: preview.facingDegrees
      };
    }
  };
}
