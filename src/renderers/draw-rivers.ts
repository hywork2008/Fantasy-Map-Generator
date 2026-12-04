import type { AppServices } from "../context/appServices";
import type { EnvironmentLayers, FocusFields } from "../context/viewContext";
import type { WorldContext } from "../context/worldContext";
import { Rivers } from "../generators/river-generator";
import { cutRiverAtCoast } from "../services/riverCoastCut";
import { TIME } from "../utils/debug";
import { riverDrawZoom } from "../utils/riverShape";
import { isCellInScope } from "./core/focusScope";
import type { IRenderer } from "./core/IRenderer";

export const RiversRenderer: IRenderer = {
  id: "rivers",

  render(
    worldContext: Readonly<WorldContext>,
    viewContext: Readonly<EnvironmentLayers & FocusFields & { scale?: number }>,
    _appServices: AppServices
  ): void {
    TIME && console.time("drawRivers");
    const { pack } = worldContext;
    const { rivers, focusScope } = viewContext;
    // Drawn at the zoom's river width (riverDrawOffset); invokeActiveZooming redraws on a new level.
    const zoom = riverDrawZoom(viewContext.scale ?? 1);
    rivers.attr("data-draw-zoom", zoom);

    rivers.selectAll("*").remove();

    const riverPaths = pack.rivers
      .filter(
        river =>
          river.cells && river.cells.length >= 2 && (!focusScope || river.cells.some(c => isCellInScope(focusScope, c)))
      )
      .map(river => {
        const { cells: riverCells, points, i, widthFactor, sourceWidth } = river;

        let resolvedPoints = points;
        if (resolvedPoints && resolvedPoints.length !== riverCells!.length) {
          console.error(
            `River ${i} has ${riverCells!.length} cells, but only ${resolvedPoints.length} points defined. Resetting points data`
          );
          resolvedPoints = undefined;
        }

        // On maps with riverMouthAtCoast the river ends at the drawn coast, as its physical water does.
        const meanderedPoints = cutRiverAtCoast(
          worldContext,
          river,
          Rivers.addMeandering(riverCells!, resolvedPoints ?? null)
        );
        const path = Rivers.getRiverPath(meanderedPoints, widthFactor, sourceWidth, zoom);
        return `<path id="river${i}" d="${path}"/>`;
      });

    rivers.html(riverPaths.join(""));

    TIME && console.timeEnd("drawRivers");
  },

  clear(viewContext: Readonly<EnvironmentLayers>): void {
    viewContext.rivers.selectAll("*").remove();
  }
};

export const removeRivers = (viewContext: Readonly<EnvironmentLayers>, riverIds: number[]): void => {
  for (const id of riverIds) {
    viewContext.rivers.select(`#river${id}`).remove();
  }
};

/** The zoom the SVG rivers were last drawn at (riverDrawZoom), or null when they were not drawn. */
export const drawnRiverZoom = (viewContext: Readonly<EnvironmentLayers>): number | null => {
  const value = viewContext.rivers.attr("data-draw-zoom");
  return value === null || value === undefined ? null : Number(value);
};
