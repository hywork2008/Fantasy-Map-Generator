import type { Color } from "@deck.gl/core";
import type { WebglPickKind } from "@/types/webglPicking";
import type { DeckPosition } from "../deckGeometryTypes";

export type DeckPathDashArray = readonly [number, number];

export interface DeckPath {
  id: string;
  path: DeckPosition[];
  color: Color;
  width: number;
  kind: WebglPickKind;
  cellId: number | null;
  group?: string;
  /** Dash and gap lengths normalized for deck.gl's PathStyleExtension, if this path is dashed. */
  dashArray?: DeckPathDashArray;
}

/**
 * Convert a persisted route's untrusted point array into a deck.gl-safe path.
 * A single corrupt point invalidates the route: silently removing only that point could join
 * two non-adjacent segments and visually invent a road.
 */
export function getValidDeckPath(points: unknown): DeckPosition[] | null {
  if (!Array.isArray(points) || points.length < 2) return null;

  const path: DeckPosition[] = [];
  for (const point of points) {
    if (
      !Array.isArray(point) ||
      typeof point[0] !== "number" ||
      !Number.isFinite(point[0]) ||
      typeof point[1] !== "number" ||
      !Number.isFinite(point[1])
    ) {
      return null;
    }
    path.push([point[0], point[1]]);
  }

  return path;
}

export function closePath(points: DeckPosition[]): DeckPosition[] {
  if (!points.length) return [];
  const first = points[0];
  const last = points.at(-1);
  if (last && first[0] === last[0] && first[1] === last[1]) return points;
  return [...points, first];
}

/**
 * PathStyleExtension interprets dash sizes in multiples of the path width. SVG stores absolute
 * stroke-dasharray lengths, so normalize here to retain the configured visual rhythm.
 */
export function getNormalizedDashArray(
  dashArray: DeckPathDashArray | undefined,
  width: number
): DeckPathDashArray | undefined {
  if (!dashArray || width <= 0) return undefined;
  return [dashArray[0] / width, dashArray[1] / width];
}

/**
 * SVG's blank dash segments reduce a line's perceived colour density. deck.gl may reset the dash
 * phase at short path segments, so apply the same dash-to-gap coverage to its alpha explicitly.
 */
export function applyDashOpacity(color: Color, dashArray: DeckPathDashArray | undefined, width: number): Color {
  if (!dashArray) return color;
  const [dash, gap] = dashArray;
  if (dash <= 0 && gap <= 0) return color;

  // SVG's `0 gap` pattern with round caps renders dots one stroke-width long.
  const visibleLength = dash > 0 ? dash : width;
  const coverage = visibleLength / (visibleLength + gap);
  return [color[0], color[1], color[2], Math.round((color[3] ?? 255) * coverage)];
}
