import { worldContext } from "@/context/worldContext";
import { pow } from "@/simulation/deterministicMath";
import { mapSetting } from "@/simulation/mapOptions";
import { rand } from "@/utils";
import { TIME } from "@/utils/debug";
import { mapDensityCells } from "@/utils/mapScope";
import { generateAnnualPrecipitation } from "./precipitationModel";

/**
 * Annual precipitation of every grid cell (`grid.cells.prec`, `precHalf`). The wind arrows of the
 * precipitation layer are drawn by `redrawPrecipitationWindDirections()` in the renderer.
 */
export function generatePrecipitation() {
  TIME && console.time("generatePrecipitation");
  const { cells: gridCells, cellsX, cellsY } = worldContext.grid;
  const prec = mapSetting("prec");
  const cellsNumberModifier = pow(mapDensityCells(worldContext.grid) / 10000, 0.25);
  const model = generateAnnualPrecipitation({
    cellsX,
    cellsY,
    elevations: gridCells.h,
    temperatures: gridCells.temp,
    latN: worldContext.mapCoordinates.latN ?? 0,
    latS: worldContext.mapCoordinates.latS ?? 0,
    latT: worldContext.mapCoordinates.latT ?? 0,
    winds: worldContext.options.winds,
    resolutionModifier: cellsNumberModifier,
    precipitationPercent: prec,
    randomInteger: rand
  });
  gridCells.prec = model.precipitation;
  gridCells.precHalf = model.precipitationHalf;

  TIME && console.timeEnd("generatePrecipitation");
}
