import { interpolateBlues, interpolateSpectral } from "d3";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { OceanCurrentConstants } from "@/data/constants";
import { ensureCellWindClimate } from "@/generators/cellWindClimate";
import { isGridCellInScope } from "@/renderers/core/focusScope";
import { lerp, minmax } from "@/utils";
import { getBeaufortForce } from "@/utils/windClimate";
import type { DeckPosition } from "../deckGeometryTypes";
import { type DeckCellPolygon, getCellPolygon } from "./cellPolygons";
import { colorToRgba } from "./color";
import type { DeckPath } from "./paths";

/** Roughly this many arrows on screen for a full map, independent of grid density. */
const WIND_ARROW_TARGET = 2500;

/** Speed (m/s) drawn at full arrow length. */
const WIND_ARROW_FULL_SPEED = 12;

/**
 * Arrows for the monthly mean surface wind (docs/plan/wind-aspect-climate-variability.md §5.7):
 * a decimated subset of grid cells, arrow pointing where the air goes, length from speed and
 * colour from Beaufort force. `month` is 1-based (SimulationContext.currentMonth).
 */
export function buildWindPaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  month: number
): DeckPath[] {
  const { grid } = worldContext;
  const n = grid.cells?.i?.length ?? 0;
  if (!n || !grid.points?.length) return [];
  const climate = ensureCellWindClimate(worldContext as WorldContext);
  const monthIndex = (((Math.round(month) - 1) % 12) + 12) % 12;
  const stride = Math.max(1, Math.round(Math.sqrt(n / WIND_ARROW_TARGET)));
  const isRaster = grid.cellsX > 0 && grid.cellsX * grid.cellsY === n;
  const maxLength = grid.spacing * stride * 0.85;

  const paths: DeckPath[] = [];
  for (let cellId = 0; cellId < n; cellId++) {
    if (isRaster) {
      if ((cellId % grid.cellsX) % stride || Math.floor(cellId / grid.cellsX) % stride) continue;
    } else if (cellId % (stride * stride)) continue;
    if (!isGridCellInScope(focusScope, cellId)) continue;
    const position = grid.points[cellId];
    if (!position) continue;
    const u = climate.u[cellId * 12 + monthIndex];
    const v = climate.v[cellId * 12 + monthIndex];
    const speed = Math.hypot(u, v);
    if (speed < 0.5) continue;
    const length = maxLength * Math.min(1, Math.max(0.2, speed / WIND_ARROW_FULL_SPEED));
    // Screen y grows southward.
    const dx = (u / speed) * length;
    const dy = (-v / speed) * length;
    const [x, y] = position;
    const tail: DeckPosition = [x - dx / 2, y - dy / 2];
    const head: DeckPosition = [x + dx / 2, y + dy / 2];
    const wing = 0.3;
    const left: DeckPosition = [head[0] - (dx - dy * 0.6) * wing, head[1] - (dy + dx * 0.6) * wing];
    const right: DeckPosition = [head[0] - (dx + dy * 0.6) * wing, head[1] - (dy - dx * 0.6) * wing];
    const force = getBeaufortForce(speed);
    paths.push({
      id: `wind-${cellId}`,
      path: [tail, head, left, head, right],
      color: colorToRgba(interpolateSpectral(1 - minmax(force / 8, 0, 1)), "#999999", 0.9),
      width: lerp(0.8, 2, minmax(speed / WIND_ARROW_FULL_SPEED, 0, 1)),
      kind: "wind",
      cellId
    });
  }
  return paths;
}

/**
 * One arrow per open-ocean grid cell, pointing in `grid.cells.currentAngle` with
 * length/width proportional to `grid.cells.currentSpeed` and color from `grid.cells.waterTemp`
 * (same cold-blue -> warm-red scale as `buildTemperaturePolygons`, but scoped to a
 * water-appropriate range so ocean temperature differences stay visible). Purely a visualization
 * of data `OceanCurrents.generate()` already computed on `grid.cells` — see
 * `docs/simulation/ocean-currents.md`.
 */
export function buildOceanCurrentPaths(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null
): DeckPath[] {
  const { grid } = worldContext;
  const { cells, points, features, spacing } = grid;
  const { currentAngle, currentSpeed, waterTemp } = cells;
  if (!currentAngle || !currentSpeed || !waterTemp) return [];

  const tMin = OceanCurrentConstants.RENDER_TEMP_MIN;
  const tMax = OceanCurrentConstants.RENDER_TEMP_MAX;
  const delta = tMax - tMin;
  const minLength = spacing * 0.15;
  const maxLength = spacing * 0.55;

  const paths: DeckPath[] = [];
  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    const speed = currentSpeed[cellId];
    if (!speed) continue;
    if (cells.h[cellId] >= 20 || features[cells.f[cellId]]?.type !== "ocean") continue;
    if (!isGridCellInScope(focusScope, cellId)) continue;

    const position = points[cellId];
    if (!position) continue;

    const speedNorm = minmax(speed / 255, 0, 1);
    const length = lerp(minLength, maxLength, speedNorm);
    const angleRad = (currentAngle[cellId] * Math.PI) / 180;
    const [x, y] = position;
    const dx = Math.cos(angleRad) * length;
    const dy = Math.sin(angleRad) * length;
    const end: DeckPosition = [x + dx, y + dy];
    // Use the same arrowhead proportions as the Winds layer, pointing downstream.
    const wing = 0.3;
    const left: DeckPosition = [end[0] - (dx - dy * 0.6) * wing, end[1] - (dy + dx * 0.6) * wing];
    const right: DeckPosition = [end[0] - (dx + dy * 0.6) * wing, end[1] - (dy - dx * 0.6) * wing];

    const tNormalized = 1 - (waterTemp[cellId] - tMin) / delta;
    const hexColor = interpolateSpectral(minmax(tNormalized, 0, 1));

    paths.push({
      id: `ocean-current-${cellId}`,
      path: [[x, y], end, left, end, right],
      color: colorToRgba(hexColor, "#999999", 0.85),
      width: lerp(0.5, 2.5, speedNorm),
      kind: "oceanCurrent",
      cellId
    });
  }

  return paths;
}

/**
 * Choropleth alternative to `buildOceanCurrentPaths()`: one polygon per open-ocean grid cell,
 * shaded purely by `currentSpeed` (0 = calmest/palest, 255 = strongest/darkest) instead of drawn
 * as a directional line segment.
 *
 * Deliberately gives every ocean cell a polygon, including ones reading exactly 0 — the line mode
 * above skips zero-speed cells entirely (a zero-length segment has nothing to draw), which makes a
 * calm patch visually indistinguishable from "no data here." Full, gapless coverage is the whole
 * point of this mode: it exists so a continuous calm region (or a discontinuity between one) reads
 * as a clearly bounded shape instead of a gap in an otherwise-arrow-covered map — useful for
 * spotting patterns in the resolved field that a sparse arrow field can hide.
 */
export function buildOceanCurrentIntensityPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  maxOpacity = 0.85
): DeckCellPolygon[] {
  const { grid } = worldContext;
  const { cells, vertices, features } = grid;
  const { currentSpeed } = cells;
  if (!currentSpeed) return [];

  const polygons: DeckCellPolygon[] = [];
  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    if (cells.h[cellId] >= 20 || features[cells.f[cellId]]?.type !== "ocean") continue;
    if (!isGridCellInScope(focusScope, cellId)) continue;

    const polygon = getCellPolygon(cells, vertices, cellId);
    if (!polygon) continue;

    const speedNorm = minmax(currentSpeed[cellId] / 255, 0, 1);
    const hexColor = interpolateBlues(speedNorm);

    polygons.push({
      id: `ocean-current-intensity-${cellId}`,
      kind: "oceanCurrent",
      cellId,
      polygon,
      fillColor: colorToRgba(hexColor, "#999999", maxOpacity)
    });
  }

  return polygons;
}
