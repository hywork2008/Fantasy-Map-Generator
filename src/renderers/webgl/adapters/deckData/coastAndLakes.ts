import type { Color } from "@deck.gl/core";
import { polygonHull } from "d3";
import type { AppServices } from "@/context/appServices";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import type { PackedGraphFeature } from "@/types/models";
import { drawnFeatureShape, sampleCoastlineShape } from "@/utils/coastlineFractal";
import type { DeckPosition } from "../deckGeometryTypes";
import type { DeckCellPolygon } from "./cellPolygons";
import { closePath, type DeckPath } from "./paths";

export interface DeckFeaturePolygon extends DeckCellPolygon {
  featureId: number;
  group: string;
}

/** One land feature with zero or more lake holes for deck.gl's nested polygon representation. */
export interface DeckLandMaskPolygon {
  id: string;
  polygon: DeckPosition[][];
  fillColor: Color;
}

export function buildLakePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  appServices: AppServices,
  getFillColor: (group: string) => Color
): DeckFeaturePolygon[] {
  return getRenderableFeatures(worldContext, focusScope, "lake", appServices).map(feature => ({
    id: `lake-${feature.feature.i}`,
    kind: "lake",
    cellId: feature.feature.firstCell,
    featureId: feature.feature.i,
    group: feature.feature.group || "freshwater",
    polygon: feature.points,
    fillColor: getFillColor(feature.feature.group || "freshwater")
  }));
}

export function buildLakeOutlinePaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  appServices: AppServices,
  getStrokeColor: (group: string) => Color,
  getStrokeWidth: (group: string) => number
): DeckPath[] {
  return getRenderableFeatures(worldContext, focusScope, "lake", appServices).map(feature => {
    const group = feature.feature.group || "freshwater";
    return {
      id: `lake-outline-${feature.feature.i}`,
      path: closePath(feature.points),
      color: getStrokeColor(group),
      width: getStrokeWidth(group),
      kind: "lake",
      cellId: feature.feature.firstCell,
      group
    };
  });
}

export function buildCoastlinePaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  appServices: AppServices,
  getStrokeColor: (group: string) => Color,
  getStrokeWidth: (group: string) => number
): DeckPath[] {
  return getRenderableFeatures(worldContext, focusScope, "island", appServices).map(feature => {
    const group = feature.feature.group === "lake_island" ? "lake_island" : "sea_island";
    return {
      id: `coastline-${feature.feature.i}`,
      path: closePath(feature.points),
      color: getStrokeColor(group),
      width: getStrokeWidth(group),
      kind: "coastline",
      cellId: feature.feature.firstCell,
      group
    };
  });
}

/**
 * Build the curved, fractalized island geometry used as a GPU land mask. SVG applies the same
 * feature geometry through #land, preventing political and land overlays from spilling into sea.
 */
export function buildLandMaskPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  appServices: AppServices
): DeckLandMaskPolygon[] {
  const islands = getRenderableFeatures(worldContext, focusScope, "island", appServices);
  // Lakes must remain in the mask even when a focused state excludes their water cells. Otherwise
  // adjacent land fills and river polygons would bridge straight across their surface.
  const lakes = getRenderableFeatures(worldContext, null, "lake", appServices);

  return islands.map(island => ({
    id: `land-mask-${island.feature.i}`,
    polygon: [
      island.points,
      ...lakes.filter(lake => isFullyInsidePolygon(lake.points, island.points)).map(lake => lake.points)
    ],
    fillColor: [255, 255, 255, 255] as Color
  }));
}

/**
 * A hole ring that only partially overlaps the outer ring (e.g. a lake dragged far enough that
 * part of its shoreline now sits outside its island) is invalid input for deck.gl's `MaskExtension`
 * hole-punching. `MaskExtension` renders every land-mask polygon into one shared stencil texture,
 * so a single malformed hole/outer pairing can corrupt the mask for the *entire* map (every other
 * island goes fully unmasked, not just the one containing the bad lake) rather than failing locally
 * the way a lone SVG `<path>` or an ordinary (non-mask) deck.gl polygon would. Requiring every point
 * of the hole to be inside the outer ring — not just its first point — rejects that pairing outright;
 * the land there briefly renders solid instead of the lake being cut out, which is the safe direction
 * to fail in.
 */
function isFullyInsidePolygon(points: readonly DeckPosition[], polygon: DeckPosition[]): boolean {
  return points.length > 0 && points.every(point => isPointInsidePolygon(point, polygon));
}

function isPointInsidePolygon(point: DeckPosition | undefined, polygon: DeckPosition[]): boolean {
  if (!point || polygon.length < 3) return false;
  const [x, y] = point;
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [currentX, currentY] = polygon[index];
    const [previousX, previousY] = polygon[previous];
    const intersects =
      currentY > y !== previousY > y &&
      x < ((previousX - currentX) * (y - currentY)) / (previousY - currentY) + currentX;
    if (intersects) inside = !inside;
  }
  return inside;
}

function getRenderableFeatures(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  type: "lake" | "island",
  appServices: AppServices
): Array<{ feature: PackedGraphFeature; points: DeckPosition[] }> {
  const features = (
    Array.isArray(worldContext.pack.features)
      ? worldContext.pack.features
      : Object.values(worldContext.pack.features || {})
  ) as PackedGraphFeature[];

  return features
    .filter(
      feature =>
        Boolean(feature) &&
        feature.type === type &&
        (!focusScope || featureFeatureIntersectsScope(worldContext, focusScope, feature))
    )
    .map(feature => {
      const points = getFeaturePolygon(worldContext, appServices, feature);
      return points.length >= 3 ? { feature, points } : null;
    })
    .filter((feature): feature is { feature: PackedGraphFeature; points: DeckPosition[] } => Boolean(feature));
}

function featureFeatureIntersectsScope(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope,
  feature: PackedGraphFeature
): boolean {
  if (focusScope.cellIds.has(feature.firstCell)) return true;
  return worldContext.pack.cells.i.some(
    cellId => worldContext.pack.cells.f[cellId] === feature.i && focusScope.cellIds.has(cellId)
  );
}

function getFeaturePolygon(
  worldContext: Readonly<WorldContext>,
  _appServices: AppServices,
  feature: PackedGraphFeature
): DeckPosition[] {
  const fractalShape = drawnFeatureShape(worldContext, feature, { skipMissing: true, afterClip: toSimplePolygon });
  if (!fractalShape) return [];
  return sampleCoastlineShape(fractalShape, 0.5).map(([x, y]) => [x, y] as DeckPosition);
}

/**
 * A manually dragged feature vertex (lake/island editor) can pull a ring edge across other
 * edges of the same ring. SVG's native path fill tolerates a self-intersecting "d" gracefully,
 * but deck.gl's GPU polygon triangulation does not: on a self-intersecting ring it can emit
 * huge, wrong triangles that blanket most of the map in the feature's fill color instead of
 * just the feature's own area. Falling back to the convex hull guarantees a valid simple
 * polygon whenever the dragged ring crosses itself, at the cost of losing concavity only for
 * that (rare, already-degenerate) edit.
 */
function toSimplePolygon(points: [number, number][]): [number, number][] {
  if (points.length < 4 || !hasSelfIntersection(points)) return points;
  const hull = polygonHull(points);
  return hull ?? points;
}

function hasSelfIntersection(ring: readonly [number, number][]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a1 = ring[i];
    const a2 = ring[(i + 1) % n];
    // start at i+2 to skip the adjacent edge; stop before wrapping back onto edge i itself
    for (let j = i + 2; j < n && !(i === 0 && j === n - 1); j++) {
      const b1 = ring[j];
      const b2 = ring[(j + 1) % n];
      if (segmentsProperlyIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

function segmentsProperlyIntersect(
  a1: readonly [number, number],
  a2: readonly [number, number],
  b1: readonly [number, number],
  b2: readonly [number, number]
): boolean {
  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function cross(origin: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number {
  return (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (b[0] - origin[0]);
}
