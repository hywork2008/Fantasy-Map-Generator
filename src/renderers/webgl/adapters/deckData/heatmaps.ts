import { interpolateMagma, interpolateRdYlGn, interpolateYlOrRd } from "d3";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import { dangerValueToMagmaT } from "@/renderers/dangerColorScale";
import { buildPopulationColorMetrics, heatBucketToColorT } from "@/renderers/populationColorScale";
import type { LandGeometryProjection } from "@/renderers/webgl/flatLandTopology";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { isWater } from "@/utils";
import { buildCellPolygons, buildLandPolygons, type DeckCellPolygon } from "./cellPolygons";
import { colorToRgba } from "./color";

export function buildDangerPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  maxOpacity = 0.75
): DeckCellPolygon[] {
  const { pack } = worldContext;
  const { cells } = pack;
  if (!cells?.i || !cells.danger) return [];

  // Per-cell absolute scale (0–255): color from this cell's danger only.
  return buildCellPolygons(
    worldContext,
    focusScope,
    "danger",
    cellId => {
      const d = cells.danger[cellId] as number;
      if (!(d > 0)) return [0, 0, 0, 0];
      const hexColor = interpolateMagma(dangerValueToMagmaT(d));
      return colorToRgba(hexColor, "#999999", maxOpacity);
    },
    cellId => (cells.danger[cellId] ?? 0) > 0
  ).filter(polygon => (polygon.fillColor[3] ?? 255) > 0);
}

/**
 * Battlefield combat-death heatmap (rolling window from populationLossTracker).
 * Choropleth only — matches danger/population WebGL path; SVG still supports contour.
 */
export function buildCombatDeathsPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  byCell: ReadonlyMap<number, number>,
  maxOpacity = 0.7
): DeckCellPolygon[] {
  const { pack } = worldContext;
  const { cells } = pack;
  if (!cells?.i || byCell.size === 0) return [];

  let maxDeaths = 0;
  for (const [cellId, people] of byCell) {
    if (!isCellInScope(focusScope, cellId)) continue;
    if (people > maxDeaths) maxDeaths = people;
  }
  if (maxDeaths <= 0) return [];

  const getBucket = (cellId: number): number => {
    const people = byCell.get(cellId) ?? 0;
    if (people <= 0) return -1;
    if (maxDeaths <= 1) return 0;
    const ratio = Math.log(people + 1) / Math.log(maxDeaths + 1);
    return Math.min(9, Math.floor(ratio * 10));
  };

  return buildCellPolygons(
    worldContext,
    focusScope,
    "combatDeaths",
    cellId => {
      const bucket = getBucket(cellId);
      if (bucket < 0) return [0, 0, 0, 0];
      const hexColor = interpolateYlOrRd((bucket + 1) / 10);
      return colorToRgba(hexColor, "#999999", maxOpacity);
    },
    cellId => (byCell.get(cellId) ?? 0) > 0
  ).filter(polygon => (polygon.fillColor[3] ?? 255) > 0);
}

/**
 * Inland-sea/enclosure heatmap (pack.cells.enclosure). Every water cell gets a polygon —
 * unlike danger/combatDeaths, a score of 0 is a real "open ocean" reading, not "nothing here",
 * so it is not filtered out. Matches EnclosureRenderer's SVG choropleth (same color scale).
 */
export function buildEnclosurePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  maxOpacity = 0.75
): DeckCellPolygon[] {
  const { pack } = worldContext;
  const { cells } = pack;
  if (!cells?.i || !cells.enclosure) return [];

  return buildCellPolygons(
    worldContext,
    focusScope,
    "enclosure",
    cellId => {
      const hexColor = interpolateRdYlGn((cells.enclosure[cellId] as number) / 100);
      return colorToRgba(hexColor, "#999999", maxOpacity);
    },
    cellId => isWater(cellId, pack)
  );
}

export function buildPopulationPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  landCells?: LandGeometryProjection,
  maxOpacity = 0.72
): DeckCellPolygon[] {
  const { pack, populationRate, urbanization } = worldContext;
  const { cells, burgs } = pack;
  if (!cells?.i) return [];

  const colorScale = appPreferencesStore.getState().populationColorScale;
  const { totalPop, getBucket } = buildPopulationColorMetrics({
    cellIds: cells.i,
    pop: cells.pop,
    area: cells.area,
    capacity: cells.subsistenceCapacity ?? cells.capacity,
    height: cells.h,
    burgs,
    populationRate,
    urbanization,
    colorScale,
    isInScope: i => isCellInScope(focusScope, i)
  });

  return buildLandPolygons(
    worldContext,
    focusScope,
    "population",
    cellId => {
      // Zero population: fully transparent (no gray unsettled footprint).
      if (totalPop[cellId] <= 0) return [0, 0, 0, 0];
      const bucket = getBucket(cellId);
      if (bucket <= 0) return [0, 0, 0, 0];
      const hexColor = interpolateYlOrRd(heatBucketToColorT(bucket));
      return colorToRgba(hexColor, "#999999", maxOpacity);
    },
    landCells
  ).filter(polygon => (polygon.fillColor[3] ?? 255) > 0);
}
