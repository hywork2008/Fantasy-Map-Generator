import type { Color } from "@deck.gl/core";
import { interpolateSpectral } from "d3";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { createPrecipitationDisplayReader } from "@/generators/precipitationDisplay";
import { isGridCellInScope } from "@/renderers/core/focusScope";
import { mapDensityCells } from "@/utils/mapScope";
import type { DeckPosition } from "../deckGeometryTypes";
import { buildGridCellPolygons, type DeckCellPolygon } from "./cellPolygons";
import { colorToRgba } from "./color";

/** A precipitation circle, matching the radius-based SVG precipitation renderer. */
export interface DeckPrecipitationSymbol {
  id: string;
  kind: "precipitation";
  /** Grid-cell id. Precipitation is generated on the grid, before reGraph creates pack cells. */
  cellId: number;
  position: DeckPosition;
  radius: number;
  fillColor: Color;
}

/**
 * An array keeps deck.gl's normal datum lookup for picking, while `attributes` bypasses
 * per-datum accessors when uploading dense precipitation data to the GPU.
 */
export type DeckBinaryPrecipitationData = DeckPrecipitationSymbol[] & {
  attributes: {
    getPosition: { value: Float32Array; size: 2 };
    getRadius: { value: Float32Array; size: 1 };
    getFillColor: { value: Uint8Array; size: 4 };
  };
};

export function buildTemperaturePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  opacity = 0.72
): DeckCellPolygon[] {
  const { grid } = worldContext;
  const tMax = 50;
  const tMin = -50;
  const delta = tMax - tMin;
  // seasonalTemp (temp + this month's seasonal offset) is preferred once the live simulation
  // clock has produced it; it falls back to the generation-time annual average otherwise (no
  // simulation started yet, or an older save loaded before this field existed).
  const temperatures = grid.cells.seasonalTemp ?? grid.cells.temp;

  return buildGridCellPolygons(worldContext, focusScope, "temperature", cellId => {
    const temp = temperatures?.[cellId] ?? 0;
    const tNormalized = 1 - (temp - tMin) / delta;
    const hexColor = interpolateSpectral(Math.max(0, Math.min(1, tNormalized)));
    return colorToRgba(hexColor, "#999999", opacity);
  });
}

/**
 * Builds the same rain circles as `PrecipitationRenderer`: precipitation controls each circle's
 * area, rather than tinting every land polygon. The latter obscured the rainfall distribution in
 * WebGL hybrid mode.
 */
export function buildPrecipitationSymbols(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  fillColor: Color
): DeckPrecipitationSymbol[] {
  const { cells, points } = worldContext.grid;
  const cellsNumberModifier = (mapDensityCells(worldContext.grid) / 10000) ** 0.25;
  const symbols: DeckPrecipitationSymbol[] = [];
  const readPrecipitation = createPrecipitationDisplayReader(worldContext);

  for (const cellId of cells.i) {
    const precipitation = readPrecipitation(cellId);
    if (cells.h[cellId] < 20 || !precipitation || !isGridCellInScope(focusScope, cellId)) continue;

    const position = points[cellId];
    if (!position) continue;
    symbols.push({
      id: `precipitation-grid-cell-${cellId}`,
      kind: "precipitation",
      cellId,
      position: [position[0], position[1]],
      radius: Math.round((Math.sqrt(precipitation / 4) / cellsNumberModifier) * 100) / 100,
      fillColor
    });
  }

  return symbols;
}

export function buildBinaryPrecipitationData(symbols: DeckPrecipitationSymbol[]): DeckBinaryPrecipitationData {
  const positions = new Float32Array(symbols.length * 2);
  const radii = new Float32Array(symbols.length);
  const colors = new Uint8Array(symbols.length * 4);

  for (let index = 0; index < symbols.length; index++) {
    const symbol = symbols[index];
    positions[index * 2] = symbol.position[0];
    positions[index * 2 + 1] = symbol.position[1];
    radii[index] = symbol.radius;
    colors.set(symbol.fillColor, index * 4);
  }

  Object.defineProperty(symbols, "attributes", {
    value: {
      getPosition: { value: positions, size: 2 as const },
      getRadius: { value: radii, size: 1 as const },
      getFillColor: { value: colors, size: 4 as const }
    },
    enumerable: false
  });
  return symbols as DeckBinaryPrecipitationData;
}
