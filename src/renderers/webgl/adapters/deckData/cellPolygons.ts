import type { Color } from "@deck.gl/core";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope, isGridCellInScope } from "@/renderers/core/focusScope";
import {
  isFlatLandTopology,
  type LandGeometryProjection,
  materializeLandPolygon
} from "@/renderers/webgl/flatLandTopology";
import type { PackedGraphCells, PackedGraphVertices } from "@/types/PackedGraph";
import type { WebglPickKind } from "@/types/webglPicking";
import type { DeckLandCellGeometry, DeckPosition } from "../deckGeometryTypes";

export interface DeckCellPolygon {
  id: string;
  kind: WebglPickKind;
  cellId: number;
  polygon: DeckPosition[];
  fillColor: Color;
}

/**
 * Land-cell vertex-to-polygon geometry, shared by every land-based cell overlay (land fill, biomes,
 * cultures, religions, states, provinces, zones, precipitation, danger, population) so simultaneously
 * active overlays don't each repeat the same per-cell vertex lookup — only `fillColor` differs between them.
 */
export function buildLandCellGeometry(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null
): DeckLandCellGeometry[] {
  const { cells, vertices } = worldContext.pack;
  if (!cells?.i || !vertices) return [];
  const geometry: DeckLandCellGeometry[] = [];

  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (cells.h[cellId] < 20 || !isCellInScope(focusScope, cellId)) continue;
    const polygon = getCellPolygon(cells, vertices, cellId);
    if (!polygon) continue;
    geometry.push({ cellId, polygon });

    const fringes = getCoastalFringePolygons(cells, vertices, cellId);
    for (const fringe of fringes) {
      geometry.push({ cellId, polygon: fringe, isFringe: true });
    }
  }

  return geometry;
}

export function buildLandPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  kind: WebglPickKind,
  getFillColor: (cellId: number) => Color,
  landCells?: LandGeometryProjection
): DeckCellPolygon[] {
  if (landCells) {
    const polygons: DeckCellPolygon[] = [];
    appendLandPolygons(polygons, landCells, kind, getFillColor);
    return polygons;
  }

  return buildCellPolygons(
    worldContext,
    focusScope,
    kind,
    getFillColor,
    cellId => worldContext.pack.cells.h[cellId] >= 20
  );
}

export function appendLandPolygons(
  target: DeckCellPolygon[],
  landCells: LandGeometryProjection,
  kind: WebglPickKind,
  getFillColor: (cellId: number) => Color,
  idPrefix: string = kind
): void {
  // Coastal fringe entries exist only to close the anti-gap seam under the opaque base "land" fill.
  // Every other colour overlay shares this same topology but paints its own per-cell fillColor, so
  // re-emitting the fringe there draws a second overlapping translucent shape for that one cell —
  // its alpha compounds with the main polygon's instead of blending once, and cells with several
  // coastal edges (or a state's many small boundary-adjacent cells) turn visibly darker/near-opaque.
  // See `DeckLandCellGeometry.isFringe`'s doc comment.
  const includeFringes = kind === "land";

  if (isFlatLandTopology(landCells)) {
    for (let index = 0; index < landCells.cellIds.length; index++) {
      if (!includeFringes && landCells.isFringe[index]) continue;
      const cellId = landCells.cellIds[index];
      target.push({
        id: `${idPrefix}-cell-${cellId}`,
        kind,
        cellId,
        polygon: materializeLandPolygon(landCells, index),
        fillColor: getFillColor(cellId)
      });
    }
    return;
  }

  for (const { cellId, polygon, isFringe } of landCells) {
    if (!includeFringes && isFringe) continue;
    target.push({
      id: `${idPrefix}-cell-${cellId}`,
      kind,
      cellId,
      polygon,
      fillColor: getFillColor(cellId)
    });
  }
}

export function buildCellPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  kind: WebglPickKind,
  getFillColor: (cellId: number) => Color,
  includeCell: (cellId: number) => boolean = () => true
): DeckCellPolygon[] {
  const { cells, vertices } = worldContext.pack;
  const polygons: DeckCellPolygon[] = [];

  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (!includeCell(cellId) || !isCellInScope(focusScope, cellId)) continue;
    const polygon = getCellPolygon(cells, vertices, cellId);
    if (!polygon) continue;
    polygons.push({ id: `${kind}-cell-${cellId}`, kind, cellId, polygon, fillColor: getFillColor(cellId) });
  }

  return polygons;
}

export function buildGridCellPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  kind: WebglPickKind,
  getFillColor: (cellId: number) => Color
): DeckCellPolygon[] {
  const { cells, vertices } = worldContext.grid;
  const polygons: DeckCellPolygon[] = [];

  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (!isGridCellInScope(focusScope, cellId)) continue;
    const vertexIds = cells.v[cellId] ?? [];
    const polygon = vertexIds
      .map(vertexId => vertices.p[vertexId])
      .filter((point): point is [number, number] => Boolean(point))
      .map(([x, y]) => [x, y] as DeckPosition);

    if (polygon.length >= 3) {
      polygons.push({
        id: `${kind}-grid-cell-${cellId}`,
        kind,
        cellId,
        polygon,
        fillColor: getFillColor(cellId)
      });
    }
  }

  return polygons;
}

// Structural (not PackedGraph-specific) so this also works on `grid.cells`/`grid.vertices` —
// both `PackedGraphCells`/`PackedGraphVertices` and the `Grid` graph's `Cells`/`Vertices`
// (`src/types/voronoi.ts`) share this shape from the same underlying Voronoi computation.
export function getCellPolygon(
  cells: Readonly<{ v: number[][] }>,
  vertices: Readonly<{ p: readonly ([number, number] | undefined)[] }>,
  cellId: number
): DeckPosition[] | null {
  const polygon = (cells.v[cellId] ?? [])
    .map(vertexId => vertices.p[vertexId])
    .filter((point): point is [number, number] => Boolean(point))
    .map(([x, y]) => [x, y] as DeckPosition);

  return polygon.length >= 3 ? polygon : null;
}

export function getGridCellPolygon(
  cells: Readonly<{ v: number[][] }>,
  vertices: Readonly<{ p: [number, number][] }>,
  cellId: number
): DeckPosition[] | null {
  const polygon = (cells.v[cellId] ?? [])
    .map(vertexId => vertices.p[vertexId])
    .filter((point): point is [number, number] => Boolean(point))
    .map(([x, y]) => [x, y] as DeckPosition);

  return polygon.length >= 3 ? polygon : null;
}

function getCoastalFringePolygons(
  cells: Readonly<PackedGraphCells>,
  vertices: Readonly<PackedGraphVertices>,
  cellId: number
): DeckPosition[][] {
  const fringes: DeckPosition[][] = [];
  const vIds = cells.v[cellId] ?? [];
  if (vIds.length < 3) return fringes;

  const edgeDisplacements: { vA: number; vB: number; vA_out: DeckPosition; vB_out: DeckPosition }[] = [];

  for (let i = 0; i < vIds.length; i++) {
    const vA_id = vIds[i];
    const vB_id = vIds[(i + 1) % vIds.length];

    const sharedCells = vertices.c[vA_id]?.filter(c => vertices.c[vB_id]?.includes(c)) || [];
    const neighborId = sharedCells.find(c => c !== cellId);
    if (neighborId === undefined) continue;

    const isCoastalEdge = cells.h[neighborId] < 20;

    if (isCoastalEdge) {
      const vA = vertices.p[vA_id];
      const vB = vertices.p[vB_id];
      const neighborP = cells.p[neighborId];

      if (vA && vB && neighborP) {
        let nx = -(vB[1] - vA[1]);
        let ny = vB[0] - vA[0];
        const len = Math.sqrt(nx * nx + ny * ny) || 1;
        nx /= len;
        ny /= len;

        const midX = (vA[0] + vB[0]) / 2;
        const midY = (vA[1] + vB[1]) / 2;
        const dot = nx * (neighborP[0] - midX) + ny * (neighborP[1] - midY);

        if (dot < 0) {
          nx = -nx;
          ny = -ny;
        }

        const distToNeighbor = Math.sqrt((neighborP[0] - midX) ** 2 + (neighborP[1] - midY) ** 2);
        const expansion = Math.min(15, Math.max(1, distToNeighbor * 0.9));

        const vA_out: DeckPosition = [vA[0] + nx * expansion, vA[1] + ny * expansion];
        const vB_out: DeckPosition = [vB[0] + nx * expansion, vB[1] + ny * expansion];

        fringes.push([[vA[0], vA[1]], [vB[0], vB[1]], vB_out, vA_out]);
        edgeDisplacements.push({ vA: vA_id, vB: vB_id, vA_out, vB_out });
      }
    }
  }

  for (let i = 0; i < edgeDisplacements.length; i++) {
    const current = edgeDisplacements[i];
    const next = edgeDisplacements.find(e => e.vA === current.vB);
    if (next) {
      const vB = vertices.p[current.vB];
      if (vB) {
        fringes.push([[vB[0], vB[1]], current.vB_out, next.vA_out]);
      }
    }
  }

  return fringes;
}
