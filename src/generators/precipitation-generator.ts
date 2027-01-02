import { worldContext } from "@/context/worldContext";
import { pow } from "@/simulation/deterministicMath";
import { mapSetting } from "@/simulation/mapOptions";
import { TIME } from "@/utils/debug";
import { mapDensityCells } from "@/utils/mapScope";
import { getShownEarthRegion, type MapWindow } from "./earthRegionWindow";
import { generateAnnualPrecipitation, type PrecipitationSecondSeason } from "./precipitationModel";

/** The second rain season of the map's Earth region, while the map still shows that region's window. */
export function getSecondRainSeason(world: {
  readonly options: { readonly earthRegion?: { readonly id: string }; readonly winds: readonly number[] };
  readonly mapCoordinates: MapWindow;
}): PrecipitationSecondSeason | undefined {
  const season = getShownEarthRegion(world)?.secondRainSeason;
  if (!season) return undefined;
  return { winds: world.options.winds.map(() => season.windBearing), share: season.share };
}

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
    secondSeason: getSecondRainSeason(worldContext),
    regionalMoisture: getShownEarthRegion(worldContext)?.rainMoisture,
    resolutionModifier: cellsNumberModifier,
    precipitationPercent: prec
  });
  gridCells.prec = model.precipitation;
  gridCells.precHalf = model.precipitationHalf;

  TIME && console.timeEnd("generatePrecipitation");
}
