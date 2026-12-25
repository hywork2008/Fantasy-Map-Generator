import type { Color } from "@deck.gl/core";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import type { PackedGraphCells, PackedGraphVertices } from "@/types/PackedGraph";
import type { DeckPosition } from "../deckGeometryTypes";
import { getCellPolygon } from "./cellPolygons";
import { colorToRgba } from "./color";
import { applyDashOpacity, type DeckPath, type DeckPathDashArray, getNormalizedDashArray } from "./paths";

export type DeckDivisionBoundaryKind = "state" | "province" | "culture" | "religion";

export function buildCellOutlinePaths(worldContext: Readonly<WorldContext>, focusScope: FocusScope | null): DeckPath[] {
  const { cells, vertices } = worldContext.pack;
  const paths: DeckPath[] = [];

  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (!isCellInScope(focusScope, cellId)) continue;
    const polygon = getCellPolygon(cells, vertices, cellId);
    if (!polygon) continue;
    paths.push({
      id: `cell-${cellId}`,
      path: [...polygon, polygon[0]],
      color: colorToRgba("#333333", "#333333", 0.45),
      width: 0.25,
      kind: "cell",
      cellId
    });
  }

  return paths;
}

export function buildGridPaths(worldContext: Readonly<WorldContext>, focusScope: FocusScope | null): DeckPath[] {
  const { cells, vertices } = worldContext.pack;
  const paths: DeckPath[] = [];
  const seen = new Set<string>();

  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (!isCellInScope(focusScope, cellId)) continue;
    for (const neighborId of cells.c[cellId] ?? []) {
      if (neighborId < cellId || !isCellInScope(focusScope, neighborId)) continue;
      const edge = getSharedEdge(cells, vertices, cellId, neighborId);
      if (!edge) continue;
      const key = `${edge[0][0]},${edge[0][1]}-${edge[1][0]},${edge[1][1]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      paths.push({
        id: `grid-${cellId}-${neighborId}`,
        path: edge,
        color: colorToRgba("#555555", "#555555", 0.45),
        width: 0.2,
        kind: "grid",
        cellId
      });
    }
  }

  return paths;
}

export function buildBorderPaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  dashArrays?: { state: DeckPathDashArray; province: DeckPathDashArray },
  colors?: { state: Color; province: Color }
): DeckPath[] {
  const { cells, vertices } = worldContext.pack;
  const paths: DeckPath[] = [];
  const seen = new Set<string>();

  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (!isCellInScope(focusScope, cellId) || cells.h[cellId] < 20) continue;
    for (const neighborId of cells.c[cellId] ?? []) {
      if (neighborId < cellId || cells.h[neighborId] < 20 || !isCellInScope(focusScope, neighborId)) continue;
      const hasStateOwners = Boolean(cells.state[cellId] && cells.state[neighborId]);
      const isStateBorder = hasStateOwners && cells.state[cellId] !== cells.state[neighborId];
      const isProvinceBorder =
        hasStateOwners &&
        !isStateBorder &&
        cells.province[cellId] &&
        cells.province[cellId] !== cells.province[neighborId];
      if (!isStateBorder && !isProvinceBorder) continue;

      const edge = getSharedEdge(cells, vertices, cellId, neighborId);
      if (!edge) continue;
      const key = `${cellId}-${neighborId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const width = isStateBorder ? 1.1 : 0.45;
      const dashArray = isStateBorder ? dashArrays?.state : dashArrays?.province;
      paths.push({
        id: `border-${key}`,
        path: edge,
        color: applyDashOpacity(
          isStateBorder ? (colors?.state ?? getBorderColor()) : (colors?.province ?? getBorderColor()),
          dashArray,
          width
        ),
        width,
        kind: "border",
        cellId,
        dashArray: getNormalizedDashArray(dashArray, width)
      });
    }
  }

  return paths;
}

export function buildDivisionBoundaryPaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  division: DeckDivisionBoundaryKind,
  dashArray?: DeckPathDashArray,
  color?: Color
): DeckPath[] {
  const { cells, vertices } = worldContext.pack;
  const paths: DeckPath[] = [];
  const seen = new Set<string>();

  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (!isCellInScope(focusScope, cellId) || cells.h[cellId] < 20) continue;
    const value = cells[division][cellId];
    if (!value) continue;

    for (const neighborId of cells.c[cellId] ?? []) {
      if (neighborId < cellId || cells.h[neighborId] < 20 || !isCellInScope(focusScope, neighborId)) continue;
      const neighborValue = cells[division][neighborId];
      if (!neighborValue || value === neighborValue) continue;
      if (division === "state" && (!cells.state[cellId] || !cells.state[neighborId])) continue;
      if (
        division === "province" &&
        (!cells.state[cellId] || !cells.state[neighborId] || cells.state[cellId] !== cells.state[neighborId])
      )
        continue;

      const edge = getSharedEdge(cells, vertices, cellId, neighborId);
      if (!edge) continue;

      const key = `${division}-${cellId}-${neighborId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const width = getDivisionBoundaryWidth(division);
      paths.push({
        id: `${division}-boundary-${cellId}-${neighborId}`,
        path: edge,
        color: applyDashOpacity(color ?? getDivisionBoundaryColor(division), dashArray, width),
        width,
        kind: "border",
        cellId,
        dashArray: getNormalizedDashArray(dashArray, width)
      });
    }
  }

  return paths;
}

function getSharedEdge(
  cells: Readonly<PackedGraphCells>,
  vertices: Readonly<PackedGraphVertices>,
  fromCell: number,
  toCell: number
): [DeckPosition, DeckPosition] | null {
  const shared = (cells.v[fromCell] ?? []).filter(vertexId => vertices.c[vertexId]?.includes(toCell));
  if (shared.length < 2) return null;
  const [first, second] = shared;
  const a = vertices.p[first];
  const b = vertices.p[second];
  return a && b ? ([a, b] as [DeckPosition, DeckPosition]) : null;
}

function getBorderColor(): Color {
  return colorToRgba("#56566d", "#56566d", 0.8);
}

function getDivisionBoundaryColor(division: DeckDivisionBoundaryKind): Color {
  if (division === "state") return colorToRgba("#111111", "#111111", 0.72);
  if (division === "province") return colorToRgba("#222222", "#222222", 0.42);
  return colorToRgba("#ffffff", "#ffffff", 0.45);
}

function getDivisionBoundaryWidth(division: DeckDivisionBoundaryKind): number {
  if (division === "state") return 0.9;
  if (division === "province") return 0.45;
  return 0.55;
}
