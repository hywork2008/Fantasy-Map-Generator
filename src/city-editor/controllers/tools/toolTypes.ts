import type { Id, Tool } from "@/city-editor/types/document";
import type { RoutePaintKind } from "@/city-editor/types/editor";
import type { RenderSelection } from "@/city-editor/types/selection";
export function emptySelection(): RenderSelection {
  return {
    faceId: null,
    edgeId: null,
    vertexId: null,
    groupId: null,
    hoverGroupId: null,
    hoverVertexId: null,
    hoverEdgeId: null
  };
}

export function isRoutePaintTool(tool: Tool): tool is RoutePaintKind {
  return tool === "river" || tool === "road" || tool === "wall";
}

export function isBrushTool(tool: Tool): tool is "ward" | "sea" | "junction" | "elevation" {
  return isPaintBrushTool(tool) || tool === "junction" || tool === "elevation";
}

export function isPaintBrushTool(tool: Tool): tool is "ward" | "sea" {
  return tool === "ward" || tool === "sea";
}

export function targetId(event: Event, kind: "vertex" | "route-vertex" | "edge" | "face" | "group"): Id | null {
  const target = event.target instanceof Element ? event.target.closest(`[data-${kind}]`) : null;
  return target?.getAttribute(`data-${kind}`) ?? null;
}
