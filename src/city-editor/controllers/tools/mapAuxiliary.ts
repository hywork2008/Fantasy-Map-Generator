import { clamp } from "@/city-editor/components/editorControls";
import { snapFacing } from "@/city-editor/generators/freeform/facing";
import type { DisplayState, DocumentsState, InteractionState } from "@/city-editor/state/editorSession";
export interface MapAuxiliaryContext {
  scope: import("@/city-editor/services/editorLifetime").EditorLifetime;
  interaction: InteractionState;
  documents: DocumentsState;
  display: DisplayState;
  updateWardBrushPreview: (event?: PointerEvent) => void;
  map: HTMLDivElement;
  importMapFile: (file: File | undefined) => Promise<void>;
  hideWardBrushPreview: () => void;
  hideCircularWallPreview: () => void;
  finishDrag: (event: PointerEvent) => void;
  scheduleRedraw: () => void;
  updateViewport: (zoomChanged?: boolean) => void;
  updateCircularWallPreview: (event?: PointerEvent) => void;
  refreshScaleBar: () => void;
  updateBuildingPreview: () => void;
}
export function bindMapAuxiliary(ctx: MapAuxiliaryContext) {
  ctx.scope.listen(ctx.map, "dragover", event => {
    event.preventDefault();
    ctx.map.classList.add("ce-map--drop-target");
  });
  ctx.scope.listen(ctx.map, "dragleave", () => ctx.map.classList.remove("ce-map--drop-target"));
  ctx.scope.listen(ctx.map, "drop", event => {
    event.preventDefault();
    ctx.map.classList.remove("ce-map--drop-target");
    void ctx.importMapFile(event.dataTransfer?.files[0]);
  });
  ctx.scope.listen(ctx.map, "pointerleave", () => {
    if (ctx.interaction.tool === "object") {
      ctx.interaction.shipHoverPoint = null;
      ctx.map.querySelector(".ce-ship-preview")?.remove();
    }
    if (ctx.interaction.tool === "building") {
      ctx.interaction.buildingHoverPoint = null;
      ctx.updateBuildingPreview();
    }
    if (!ctx.interaction.isWardPainting && !ctx.interaction.isJunctionPainting) ctx.hideWardBrushPreview();
    if (!ctx.interaction.circularWallStroke) ctx.hideCircularWallPreview();
  });
  ctx.scope.listen(ctx.map, "pointerup", ctx.finishDrag);
  ctx.scope.listen(ctx.map, "pointercancel", ctx.finishDrag);
  ctx.scope.listen(
    ctx.map,
    "wheel",
    event => {
      if (ctx.interaction.tool === "building" && ctx.interaction.buildingGesture === "rotate") {
        event.preventDefault();
        const step = event.altKey ? 1 : 5;
        const sign = event.deltaY > 0 ? 1 : -1;
        ctx.interaction.buildingCtrl = event.ctrlKey || event.metaKey;
        ctx.interaction.buildingFine = event.altKey;
        ctx.interaction.buildingFacingDegrees = snapFacing(
          ctx.interaction.buildingFacingDegrees + sign * step,
          ctx.interaction.buildingCtrl ? 15 : null,
          !event.altKey
        );
        ctx.updateBuildingPreview();
        return;
      }
      event.preventDefault();
      const previousHalfView = ctx.display.halfView;
      ctx.display.halfView = clamp(
        ctx.display.halfView * Math.exp(event.deltaY * 0.0012),
        ctx.documents.documentState.frame.extentMeters / 40,
        ctx.documents.documentState.frame.extentMeters / 2
      );
      const rect = ctx.map.getBoundingClientRect();
      const size = Math.min(rect.width, rect.height);
      if (size > 0) {
        // The square SVG viewBox is centered in the viewport's shorter dimension.
        // Use current state so consecutive wheel events also work before a redraw.
        const scaleDelta = (2 * (previousHalfView - ctx.display.halfView)) / size;
        ctx.display.viewCenter = [
          ctx.display.viewCenter[0] + (event.clientX - rect.left - rect.width / 2) * scaleDelta,
          ctx.display.viewCenter[1] - (event.clientY - rect.top - rect.height / 2) * scaleDelta
        ];
      }
      if (ctx.display.showSelectionLabels) ctx.scheduleRedraw();
      else ctx.updateViewport(true);
      ctx.updateWardBrushPreview();
      ctx.updateCircularWallPreview();
      ctx.refreshScaleBar();
    },
    { passive: false }
  );
}
