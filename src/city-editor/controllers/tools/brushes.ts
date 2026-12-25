import { circleIntersectsPolygon, pointToSegmentDistance } from "@/city-editor/controllers/editorGeometry";
import type { SpatialIndex } from "@/city-editor/controllers/spatialIndex";
import { syncDocumentCemeteries } from "@/city-editor/generators/cemeteryLayout";
import { removeEdgesFromGroups } from "@/city-editor/generators/features";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { facePoints, optimizeJunctions } from "@/city-editor/generators/mesh";
import { renderCemeteries } from "@/city-editor/renderers/cemeterySvg";
import type { DisplayState, DocumentsState, InteractionState } from "@/city-editor/state/editorSession";
import type { CityDocument, Id, Point } from "@/city-editor/types/document";
import { formatDistance } from "@/city-editor/utils/editorUnits";
import { editorText } from "@/i18n/editorMessages";
import { isBrushTool } from "./toolTypes";

export interface BrushesContext {
  spatialIndex: Pick<SpatialIndex, "faceBucketSize" | "faceBuckets">;
  faceAtPoint: (point: Point) => Id | null;
  map: HTMLDivElement;
  patchFaceRender: (faceId: Id) => void;
  scheduleRedraw: () => void;
  /** One refresh after a stroke that changed faces. The view returns immediately while closed. */
  syncCity3d: () => void;
  canvas: HTMLDivElement;
  wardBrushPreview: HTMLDivElement;
  circularWallCenter: HTMLDivElement;
  circularWallPreview: HTMLDivElement;
  localPoint: (event: PointerEvent) => [number, number];
  documents: Pick<DocumentsState, "documentState">;
  interaction: Pick<
    InteractionState,
    | "tool"
    | "wardBrush"
    | "eraseTarget"
    | "paintedWardFaceIds"
    | "selection"
    | "wardPaintChanged"
    | "paintedEdgeIds"
    | "edgePaintChanged"
    | "brushSizeCells"
    | "junctionMaxGapMeters"
    | "junctionPaintChanged"
    | "wardBrushPointer"
    | "circularWallPointer"
    | "circularWallStroke"
    | "elevationBrush"
    | "elevationPowerMeters"
    | "elevationStampPoint"
  >;
  display: Pick<DisplayState, "halfView">;
}

/** Live getters prevent snapshots of the current document or UI state. */
export function createBrushesController(ctx: BrushesContext) {
  function faceIdsWithinWardBrush(center: Point): Id[] {
    return faceIdsWithinBrush(center, paintBrushRadiusMeters());
  }

  function faceIdsWithinBrush(center: Point, radius: number): Id[] {
    if (radius <= 0) {
      const faceId = ctx.faceAtPoint(center);
      return faceId ? [faceId] : [];
    }
    const faceIds = new Set<Id>();
    const minX = Math.floor((center[0] - radius) / ctx.spatialIndex.faceBucketSize);
    const maxX = Math.floor((center[0] + radius) / ctx.spatialIndex.faceBucketSize);
    const minY = Math.floor((center[1] - radius) / ctx.spatialIndex.faceBucketSize);
    const maxY = Math.floor((center[1] + radius) / ctx.spatialIndex.faceBucketSize);
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (const faceId of ctx.spatialIndex.faceBuckets.get(`${x},${y}`) ?? []) faceIds.add(faceId);
      }
    }
    return [...faceIds].filter(faceId => {
      const face = ctx.documents.documentState.mesh.faces[faceId];
      return !!face && circleIntersectsPolygon(center, radius, facePoints(ctx.documents.documentState.mesh, face));
    });
  }

  function paintCellsAtPoint(point: Point): void {
    if (ctx.interaction.tool === "elevation") {
      stampElevation(point);
      return;
    }
    const erasing = ctx.interaction.tool === "ward" && ctx.interaction.wardBrush === null;
    const eraseCells = !erasing || ctx.interaction.eraseTarget !== "edges";
    const eraseEdges = erasing && ctx.interaction.eraseTarget !== "cells";
    const faceIds = eraseCells ? faceIdsWithinWardBrush(point) : [];
    // Copy-on-write: a stroke fires this on every pointermove, so cloning the
    // whole document (all vertices/edges plus every face's boundary) here
    // would scale with total mesh size instead of the handful of cells the
    // brush actually touches — on a Large mesh that's ~16x the work of Small
    // for the same brush. Only the faces map is shallow-copied, and only the
    // faces the brush actually changes get a fresh object; every untouched
    // face keeps its original reference.
    let faces: CityDocument["mesh"]["faces"] | null = null;
    const touched: Id[] = [];
    let cemeteryChanged = false;
    for (const faceId of faceIds) {
      if (ctx.interaction.paintedWardFaceIds.has(faceId)) continue;
      ctx.interaction.paintedWardFaceIds.add(faceId);
      const face = ctx.documents.documentState.mesh.faces[faceId];
      if (!face || face.properties.locked) continue;
      if (ctx.interaction.tool === "sea") {
        if (face.properties.water === "sea" && face.properties.elevation === 0) continue;
      } else if (face.properties.ward === ctx.interaction.wardBrush) continue;
      if (!faces) faces = { ...ctx.documents.documentState.mesh.faces };
      const properties = { ...face.properties };
      if (ctx.interaction.tool === "sea") {
        // Match the Inspector's Water = sea operation exactly.
        properties.water = "sea";
        properties.elevation = 0;
      } else {
        if (properties.ward === "cemetery" || ctx.interaction.wardBrush === "cemetery") cemeteryChanged = true;
        properties.ward = ctx.interaction.wardBrush;
      }
      faces[faceId] = { ...face, properties };
      touched.push(faceId);
    }
    if (faces) {
      ctx.documents.documentState = {
        ...ctx.documents.documentState,
        mesh: { ...ctx.documents.documentState.mesh, faces }
      };
      if (cemeteryChanged) {
        ctx.documents.documentState.cemeteries = [...(ctx.documents.documentState.cemeteries ?? [])];
        syncDocumentCemeteries(ctx.documents.documentState, touched);
        ctx.map
          .querySelector(".ce-cemeteries")
          ?.replaceWith(renderCemeteries(ctx.documents.documentState, ctx.interaction.selection.inspectedId));
      }
      ctx.interaction.wardPaintChanged = true;
      // Patch just the touched faces' <path>/landmark directly, rather than
      // scheduling a full redrawMap() pass over the whole mesh next frame — on
      // a Large mesh a 1-cell brush touches one face out of ~9,000.
      for (const faceId of touched) ctx.patchFaceRender(faceId);
      ctx.syncCity3d();
      if (ctx.documents.documentState.fixedCrossingApproaches !== undefined) {
        // Face-only painting can change support/passage without changing mesh edges.
        for (const path of ctx.map.querySelectorAll("[data-fixed-approach-id]")) path.remove();
        ctx.map.querySelector("svg")?.setAttribute("data-fixed-approach-status", "unvalidated");
        ctx.scheduleRedraw();
      }
    }
    if (eraseEdges) eraseEdgesAtPoint(point);
  }

  function canPaintAtPoint(point: Point): boolean {
    if (ctx.interaction.tool === "elevation") {
      return faceIdsWithinBrush(point, paintBrushRadiusMeters()).some(faceId => {
        const face = ctx.documents.documentState.mesh.faces[faceId];
        return !!face && !face.properties.locked && face.properties.water === "land";
      });
    }
    if (ctx.interaction.tool !== "ward" || ctx.interaction.wardBrush !== null)
      return faceIdsWithinWardBrush(point).length > 0;
    return (
      (ctx.interaction.eraseTarget !== "edges" && faceIdsWithinWardBrush(point).length > 0) ||
      (ctx.interaction.eraseTarget !== "cells" && edgeIdsWithinEraseBrush(point).length > 0)
    );
  }

  function edgeIdsWithinEraseBrush(point: Point): Id[] {
    const radius = brushSizeMeters() / 2;
    const edgeIds = new Set<Id>();
    for (const faceId of faceIdsWithinBrush(point, radius)) {
      const face = ctx.documents.documentState.mesh.faces[faceId];
      if (face) for (const ref of face.boundary) edgeIds.add(ref.edgeId);
    }
    return [...edgeIds].filter(edgeId => {
      const edge = ctx.documents.documentState.mesh.edges[edgeId];
      const a = edge && ctx.documents.documentState.mesh.vertices[edge.a]?.point;
      const b = edge && ctx.documents.documentState.mesh.vertices[edge.b]?.point;
      return !!a && !!b && pointToSegmentDistance(point, a, b) <= radius;
    });
  }

  function eraseEdgesAtPoint(point: Point): void {
    const edgeIds = edgeIdsWithinEraseBrush(point).filter(edgeId => !ctx.interaction.paintedEdgeIds.has(edgeId));
    if (!edgeIds.length) return;
    for (const edgeId of edgeIds) ctx.interaction.paintedEdgeIds.add(edgeId);
    const next = removeEdgesFromGroups(ctx.documents.documentState, edgeIds);
    if (!next) return;
    ctx.documents.documentState = next;
    ctx.interaction.wardPaintChanged = true;
    ctx.interaction.edgePaintChanged = true;
    // Route groups cannot be patched face-by-face, so coalesce redraws while
    // dragging and finish with one final redraw on pointerup.
    ctx.scheduleRedraw();
  }

  function stampElevation(point: Point): void {
    const block = Math.max(1, ctx.documents.documentState.frame.blockSizeMeters);
    const last = ctx.interaction.elevationStampPoint;
    const travel = last ? Math.hypot(point[0] - last[0], point[1] - last[1]) : block;
    // A slow drag is many short events. Keep the last applied dab until the
    // pointer has moved, or a held brush never stacks and a crawl never paints.
    if (last && travel < 0.5) return;
    ctx.interaction.elevationStampPoint = point;
    const scale = Math.min(1, travel / block);
    const radius = paintBrushRadiusMeters();
    const power = ctx.interaction.elevationPowerMeters;
    const mode = ctx.interaction.elevationBrush;
    const samples: Array<{ id: Id; falloff: number; elevation: number }> = [];
    for (const faceId of faceIdsWithinBrush(point, radius)) {
      const face = ctx.documents.documentState.mesh.faces[faceId];
      if (!face || face.properties.locked || face.properties.water !== "land") continue;
      const center = polygonCentroid(facePoints(ctx.documents.documentState.mesh, face));
      const falloff =
        radius <= 0 ? 1 : Math.max(0, 1 - Math.hypot(center[0] - point[0], center[1] - point[1]) / radius);
      if (falloff <= 0) continue;
      samples.push({ id: faceId, falloff, elevation: face.properties.elevation });
    }
    if (!samples.length) return;
    const mean = samples.reduce((sum, sample) => sum + sample.elevation, 0) / samples.length;
    let faces: CityDocument["mesh"]["faces"] | null = null;
    const touched: Id[] = [];
    for (const sample of samples) {
      const face = ctx.documents.documentState.mesh.faces[sample.id];
      if (!face) continue;
      const delta =
        mode === "smooth"
          ? (mean - sample.elevation) * sample.falloff * scale
          : (mode === "lower" ? -power : power) * sample.falloff * scale;
      const elevation = Math.max(1, Math.round((sample.elevation + delta) * 10) / 10);
      if (Math.abs(elevation - face.properties.elevation) < 1e-6) continue;
      if (!faces) faces = { ...ctx.documents.documentState.mesh.faces };
      faces[sample.id] = { ...face, properties: { ...face.properties, elevation } };
      touched.push(sample.id);
    }
    if (!faces) return;
    ctx.documents.documentState = {
      ...ctx.documents.documentState,
      mesh: { ...ctx.documents.documentState.mesh, faces }
    };
    ctx.interaction.wardPaintChanged = true;
    for (const faceId of touched) ctx.patchFaceRender(faceId);
    ctx.syncCity3d();
  }

  function paintHistoryLabel(): string {
    if (ctx.interaction.tool === "elevation") {
      return editorText(
        ctx.interaction.elevationBrush === "lower"
          ? "cityEditor.messages.paintElevationLower"
          : ctx.interaction.elevationBrush === "smooth"
            ? "cityEditor.messages.paintElevationSmooth"
            : "cityEditor.messages.paintElevationRaise"
      );
    }
    if (ctx.interaction.tool === "sea") return editorText("cityEditor.messages.paintSea");
    if (ctx.interaction.wardBrush)
      return editorText("cityEditor.messages.paintWard", { value0: ctx.interaction.wardBrush });
    return ctx.interaction.eraseTarget === "cells"
      ? editorText("cityEditor.messages.eraseCells")
      : ctx.interaction.eraseTarget === "edges"
        ? editorText("cityEditor.messages.eraseEdges")
        : editorText("cityEditor.messages.eraseCellsAndEdges");
  }

  function paintBrushRadiusMeters(): number {
    return Math.max(0, (brushSizeMeters() - ctx.documents.documentState.frame.blockSizeMeters) / 2);
  }

  function brushSizeMeters(): number {
    return ctx.interaction.brushSizeCells * ctx.documents.documentState.frame.blockSizeMeters;
  }

  function brushSizeText(): string {
    const unit = ctx.interaction.brushSizeCells === 1 ? "cell" : "cells";
    return `${ctx.interaction.brushSizeCells} ${unit} · ${formatDistance(brushSizeMeters())}`;
  }

  function optimizeJunctionsAtPoint(point: Point): void {
    const next = optimizeJunctions(
      ctx.documents.documentState,
      point,
      brushSizeMeters() / 2,
      ctx.interaction.junctionMaxGapMeters
    );
    if (!next) return;
    ctx.documents.documentState = next;
    ctx.interaction.junctionPaintChanged = true;
    ctx.scheduleRedraw();
  }

  function updateWardBrushPreview(event?: PointerEvent): void {
    if (event) ctx.interaction.wardBrushPointer = { clientX: event.clientX, clientY: event.clientY };
    if (!isBrushTool(ctx.interaction.tool) || !ctx.interaction.wardBrushPointer) {
      hideWardBrushPreview();
      return;
    }
    const bounds = ctx.canvas.getBoundingClientRect();
    const metersPerPixel = (ctx.display.halfView * 2) / Math.max(ctx.map.getBoundingClientRect().width, 1);
    const radiusPixels = Math.max(5, brushSizeMeters() / 2 / metersPerPixel);
    ctx.wardBrushPreview.style.width = `${radiusPixels * 2}px`;
    ctx.wardBrushPreview.style.height = `${radiusPixels * 2}px`;
    ctx.wardBrushPreview.style.left = `${ctx.interaction.wardBrushPointer.clientX - bounds.left}px`;
    ctx.wardBrushPreview.style.top = `${ctx.interaction.wardBrushPointer.clientY - bounds.top}px`;
    ctx.wardBrushPreview.hidden = false;
  }

  function hideWardBrushPreview(): void {
    ctx.wardBrushPreview.hidden = true;
    ctx.interaction.wardBrushPointer = null;
  }

  function updateCircularWallPreview(event?: PointerEvent): void {
    if (event) ctx.interaction.circularWallPointer = { clientX: event.clientX, clientY: event.clientY };
    if (ctx.interaction.tool !== "wardWall" || !ctx.interaction.circularWallPointer) {
      hideCircularWallPreview();
      return;
    }
    const bounds = ctx.canvas.getBoundingClientRect();
    const stroke = ctx.interaction.circularWallStroke;
    const centerClient = stroke?.centerClient ?? ctx.interaction.circularWallPointer;
    ctx.circularWallCenter.style.left = `${centerClient.clientX - bounds.left}px`;
    ctx.circularWallCenter.style.top = `${centerClient.clientY - bounds.top}px`;
    ctx.circularWallCenter.hidden = false;
    if (!stroke) {
      ctx.circularWallPreview.hidden = true;
      return;
    }
    const pointer = event ? ctx.localPoint(event) : stroke.center;
    stroke.radiusMeters = Math.hypot(pointer[0] - stroke.center[0], pointer[1] - stroke.center[1]);
    const metersPerPixel = (ctx.display.halfView * 2) / Math.max(ctx.map.getBoundingClientRect().width, 1);
    const radiusPixels = stroke.radiusMeters / metersPerPixel;
    ctx.circularWallPreview.style.width = `${radiusPixels * 2}px`;
    ctx.circularWallPreview.style.height = `${radiusPixels * 2}px`;
    ctx.circularWallPreview.style.left = `${centerClient.clientX - bounds.left}px`;
    ctx.circularWallPreview.style.top = `${centerClient.clientY - bounds.top}px`;
    ctx.circularWallPreview.hidden = radiusPixels < 1;
  }

  function hideCircularWallPreview(): void {
    ctx.circularWallPreview.hidden = true;
    ctx.circularWallCenter.hidden = true;
    ctx.interaction.circularWallPointer = null;
  }

  return {
    faceIdsWithinWardBrush,
    faceIdsWithinBrush,
    paintCellsAtPoint,
    canPaintAtPoint,
    edgeIdsWithinEraseBrush,
    eraseEdgesAtPoint,
    paintHistoryLabel,
    paintBrushRadiusMeters,
    brushSizeMeters,
    brushSizeText,
    optimizeJunctionsAtPoint,
    updateWardBrushPreview,
    hideWardBrushPreview,
    updateCircularWallPreview,
    hideCircularWallPreview
  };
}
