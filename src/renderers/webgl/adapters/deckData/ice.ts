import type { Color } from "@deck.gl/core";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isGridCellInScope } from "@/renderers/core/focusScope";
import type { IceElement } from "@/types/models";
import type { DeckPosition } from "../deckGeometryTypes";

export interface DeckIcePolygon {
  id: string;
  kind: "ice";
  cellId: number | null;
  polygon: DeckPosition[];
  fillColor: Color;
  lineColor: Color;
  lineWidth: number;
  iceType: IceElement["type"];
}

export function buildIcePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  fillColor: Color,
  lineColor: Color,
  lineWidth: number
): DeckIcePolygon[] {
  return (worldContext.pack.ice ?? [])
    .filter(iceElement => iceElement.type === "glacier" || isGridCellInScope(focusScope, iceElement.cellId))
    .map(iceElement => ({
      id: `${iceElement.type}-${iceElement.i}`,
      kind: "ice" as const,
      cellId: iceElement.type === "iceberg" ? iceElement.cellId : null,
      polygon: applyOffset(iceElement.points, iceElement.offset),
      fillColor,
      lineColor,
      lineWidth,
      iceType: iceElement.type
    }))
    .filter(iceElement => iceElement.polygon.length >= 3);
}

function applyOffset(points: [number, number][], offset: [number, number] | undefined): DeckPosition[] {
  if (!offset) return points.map(([x, y]) => [x, y]);
  return points.map(([x, y]) => [x + offset[0], y + offset[1]]);
}
