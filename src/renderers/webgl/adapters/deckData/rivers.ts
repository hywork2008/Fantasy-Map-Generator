import type { Color } from "@deck.gl/core";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { LavaFlows } from "@/generators/lavaFlows";
import { Rivers } from "@/generators/river-generator";
import { isCellInScope } from "@/renderers/core/focusScope";
import { cutRiverAtCoast } from "@/services/riverCoastCut";
import { sampleCatmullRomPolyline } from "@/utils/coastlineFractal";
import type { DeckPosition } from "../deckGeometryTypes";
import { colorToRgba } from "./color";
import type { DeckPath } from "./paths";

export interface DeckRiverPolygon {
  id: string;
  kind: "river" | "lavaFlow";
  cellId: number | null;
  polygon: DeckPosition[];
  fillColor: Color;
}

export function buildRiverPaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  color: Color = colorToRgba("#3f75a2", "#3f75a2")
): DeckPath[] {
  return (worldContext.pack.rivers ?? [])
    .filter(
      river => river.cells?.length >= 2 && (!focusScope || river.cells.some(cell => isCellInScope(focusScope, cell)))
    )
    .map(river => {
      const resolvedPoints = river.points && river.points.length === river.cells.length ? river.points : null;
      let path = Rivers.addMeandering(river.cells, resolvedPoints).map(([x, y]) => [x, y] as DeckPosition);
      if (path.length >= 3) {
        path = sampleCatmullRomPolyline(path, 0.1, false, 0.5);
      }
      return {
        id: `river-${river.i}`,
        path,
        color,
        width: Math.max(0.6, river.sourceWidth + river.widthFactor),
        kind: "river" as const,
        cellId: river.cells[0] ?? null
      };
    });
}

/**
 * Convert each river into tapered bank-to-bank quads. Unlike PathLayer's one width per path,
 * these polygons preserve SVG's source-to-mouth width progression and flow-derived colour depth.
 */
export function buildRiverPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  baseColor: Color = colorToRgba("#3f75a2", "#3f75a2"),
  /** Drawn width level (riverDrawZoom); the banks lie at riverDrawOffset for it. */
  drawZoom = 1
): DeckRiverPolygon[] {
  return (worldContext.pack.rivers ?? []).flatMap(river => {
    if (river.cells.length < 2 || (focusScope && !river.cells.some(cell => isCellInScope(focusScope, cell)))) return [];

    const resolvedPoints = river.points && river.points.length === river.cells.length ? river.points : null;
    // On maps with riverMouthAtCoast the river ends at the drawn coast, as its physical water does.
    let points = cutRiverAtCoast(worldContext, river, Rivers.addMeandering(river.cells, resolvedPoints));
    if (points.length >= 3) {
      const sampled = sampleCatmullRomPolyline(points as unknown as [number, number][], 0.1, false, 0.5);
      points = interpolateRiverWidths(points, sampled);
    }
    if (points.length < 2) return [];

    const banks = Rivers.getRiverBanks(points, river.widthFactor, river.sourceWidth, drawZoom);
    const maxWidth = Math.max(...banks.widths, 0.0001);
    const maxFlux = Math.max(...banks.fluxes, 0.0001);
    const polygons: DeckRiverPolygon[] = [];

    for (let index = 0; index < points.length - 1; index++) {
      const left = banks.left[index];
      const nextLeft = banks.left[index + 1];
      const right = banks.right[index];
      const nextRight = banks.right[index + 1];
      if (!left || !nextLeft || !right || !nextRight) continue;

      polygons.push({
        // Keep the river id as the trailing segment so existing tooltip/editor pick parsing still works.
        id: `river-segment-${index}-${river.i}`,
        kind: "river",
        cellId: river.cells[0] ?? null,
        polygon: [left, nextLeft, nextRight, right],
        fillColor: getRiverSegmentColor(
          baseColor,
          Math.max(banks.widths[index], banks.widths[index + 1]) / maxWidth,
          Math.max(banks.fluxes[index], banks.fluxes[index + 1]) / maxFlux
        )
      });
    }

    return polygons;
  });
}

export function buildLavaFlowPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  fillColor: Color
): DeckRiverPolygon[] {
  return (worldContext.pack.lavaFlows ?? []).flatMap(flow => {
    if (flow.cells.length < 2 || (focusScope && !flow.cells.some(cell => isCellInScope(focusScope, cell)))) {
      return [];
    }

    let points = LavaFlows.getBankPoints(flow, worldContext.pack);
    if (points.length >= 3) {
      const sampled = sampleCatmullRomPolyline(points as unknown as [number, number][], 0.1, false, 0.5);
      points = interpolateRiverWidths(points, sampled);
    }
    if (points.length < 2) return [];

    const banks = Rivers.getRiverBanks(points, flow.widthFactor, flow.sourceWidth);
    const polygons: DeckRiverPolygon[] = [];
    for (let index = 0; index < points.length - 1; index++) {
      const left = banks.left[index];
      const nextLeft = banks.left[index + 1];
      const right = banks.right[index];
      const nextRight = banks.right[index + 1];
      if (!left || !nextLeft || !right || !nextRight) continue;
      polygons.push({
        id: `lava-flow-segment-${index}-${flow.i}`,
        kind: "lavaFlow",
        cellId: flow.cells[0] ?? null,
        polygon: [left, nextLeft, nextRight, right],
        fillColor
      });
    }
    return polygons;
  });
}

function interpolateRiverWidths(
  original: [number, number, number][],
  sampled: [number, number][]
): [number, number, number][] {
  if (original.length === 0 || sampled.length === 0) return [];

  const out: [number, number, number][] = [];
  const origDists = [0];
  let totalOrigDist = 0;
  for (let i = 1; i < original.length; i++) {
    const dx = original[i][0] - original[i - 1][0];
    const dy = original[i][1] - original[i - 1][1];
    totalOrigDist += Math.sqrt(dx * dx + dy * dy);
    origDists.push(totalOrigDist);
  }

  if (totalOrigDist === 0) {
    return sampled.map(p => [p[0], p[1], original[0][2]]);
  }

  let totalSampleDist = 0;
  for (let i = 1; i < sampled.length; i++) {
    const dx = sampled[i][0] - sampled[i - 1][0];
    const dy = sampled[i][1] - sampled[i - 1][1];
    totalSampleDist += Math.sqrt(dx * dx + dy * dy);
  }

  const ratio = totalOrigDist / (totalSampleDist || 1);
  let dist = 0;
  let origIdx = 0;

  out.push([sampled[0][0], sampled[0][1], original[0][2]]);

  for (let i = 1; i < sampled.length; i++) {
    const dx = sampled[i][0] - sampled[i - 1][0];
    const dy = sampled[i][1] - sampled[i - 1][1];
    dist += Math.sqrt(dx * dx + dy * dy) * ratio;

    while (origIdx < original.length - 2 && origDists[origIdx + 1] <= dist) {
      origIdx++;
    }

    const d0 = origDists[origIdx];
    const d1 = origDists[origIdx + 1];
    let t = (dist - d0) / (d1 - d0 || 1);
    if (t < 0) t = 0;
    if (t > 1) t = 1;

    const z0 = original[origIdx][2];
    const z1 = original[origIdx + 1][2];
    out.push([sampled[i][0], sampled[i][1], z0 + (z1 - z0) * t]);
  }

  return out;
}

function getRiverSegmentColor(baseColor: Color, widthRatio: number, fluxRatio: number): Color {
  const intensity = Math.min(1, Math.max(0, Math.sqrt(widthRatio * fluxRatio)));
  const shade = 1 - intensity * 0.12;
  const alpha = (baseColor[3] ?? 255) * (0.68 + intensity * 0.32);
  return [
    Math.round(baseColor[0] * shade),
    Math.round(baseColor[1] * shade),
    Math.round(baseColor[2] * shade),
    Math.round(alpha)
  ];
}
