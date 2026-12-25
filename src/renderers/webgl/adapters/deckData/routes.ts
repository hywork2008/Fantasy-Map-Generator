import type { Color } from "@deck.gl/core";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { Routes } from "@/generators/routes-generator";
import { isCellInScope } from "@/renderers/core/focusScope";
import type { Route } from "@/types/models";
import { sampleCatmullRomPolyline } from "@/utils/coastlineFractal";
import { colorToRgba } from "./color";
import {
  applyDashOpacity,
  type DeckPath,
  type DeckPathDashArray,
  getNormalizedDashArray,
  getValidDeckPath
} from "./paths";

export function buildRoutePaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  dashArrays?: Partial<Record<"roads" | "trails" | "searoutes" | "railways", DeckPathDashArray>>,
  colors?: Partial<Record<"roads" | "trails" | "searoutes" | "railways", Color>>
): DeckPath[] {
  return (worldContext.pack.routes ?? []).flatMap(route => {
    if (
      route.registeredConnectionId !== undefined ||
      (worldContext.options.landConnectionGeneration && route.group !== "searoutes")
    )
      return [];
    if (focusScope && !(route.cells ?? []).some(cell => isCellInScope(focusScope, cell))) return [];

    // Imported maps can contain incomplete route point arrays. deck.gl cannot render NaN / missing
    // coordinates reliably, so omit the entire route instead of connecting unrelated valid endpoints.
    // Land routes use getRenderPoints so multi-route junctions share one cell anchor (SVG parity).
    let path = getValidDeckPath(Routes.getRenderPoints(route, worldContext.pack));
    if (!path) return [];

    if (
      path.length >= 3 &&
      !route.riverRoadConvergence &&
      !route.fixedSettlementApproach &&
      route.geometry !== "waterMesh" &&
      route.geometry !== "bankGraph"
    ) {
      // FMG uses alpha 0.5 for searoutes, 0.1 for land routes
      const alpha = route.group === "searoutes" ? 0.5 : 0.1;
      path = sampleCatmullRomPolyline(path, alpha, false, 0.5);
    }

    const width =
      route.group === "searoutes" ? 0.7 : route.group === "roads" ? 1.1 : route.group === "railways" ? 0.85 : 0.65;
    const dashArray =
      route.group === "roads" || route.group === "trails" || route.group === "searoutes" || route.group === "railways"
        ? dashArrays?.[route.group]
        : undefined;
    const color =
      route.group === "roads" || route.group === "trails" || route.group === "searoutes" || route.group === "railways"
        ? (colors?.[route.group] ?? getRouteColor(route))
        : getRouteColor(route);

    return [
      {
        id: `route-${route.i}`,
        path,
        color: applyDashOpacity(color, dashArray, width),
        width,
        kind: "route" as const,
        cellId: route.cells?.[0] ?? null,
        group: route.group,
        dashArray: getNormalizedDashArray(dashArray, width)
      }
    ];
  });
}

function getRouteColor(route: Route): Color {
  if (route.group === "searoutes") return colorToRgba("#4f8fc6", "#4f8fc6", 0.8);
  if (route.group === "roads") return colorToRgba("#7b4b2a", "#7b4b2a");
  if (route.group === "railways") return colorToRgba("#7a3b8f", "#7a3b8f", 0.9);
  return colorToRgba("#8b6f47", "#8b6f47", 0.9);
}
