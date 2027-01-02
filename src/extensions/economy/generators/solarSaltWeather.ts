/**
 * The year's weather on the salt pans (docs/analytics/price-drivers-20270103.md §4). The sun made the salt: Guérande
 * gathered 1,500 t in the rain of 2001, 8,000 t in 2002 and 23,000 t in the drought of 1976, and the rain of 1315-16
 * that rotted the corn left England without salt too. The pans take the same weather as the harvest of their climate
 * zone (climateDisasters.ts), so dear corn and dear salt come together.
 */
import { getHarvestWeatherByZone } from "@/extensions/economy/context/agriculture";
import { getWorldContext } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { type ClimateZones, getClimateZones } from "@/utils/climateZones";
import { getAnnualPrecipitationProxy } from "@/utils/precipitationUnits";
import { getHarvestWeatherFactor } from "./harvestWeather";

/**
 * Rain (100 mm a year) from which a bad harvest year is a wet one, as climateDisasters.ts names it. Where it is drier,
 * the bad years are droughts and a pan's summer is dry in any year.
 */
export const WET_BAD_YEAR_PRECIPITATION = 6;

/** The climate zones of the world's map (cached by getClimateZones). */
export function getWorldClimateZones(): ClimateZones | undefined {
  const world = getWorldContext();
  const gridCells = world.grid?.cells;
  if (!world.pack.cells?.i?.length || !gridCells) return undefined;
  const coordinates = world.mapCoordinates as { latN?: number; latT?: number } | undefined;
  return getClimateZones({
    cells: world.pack.cells,
    gridCells,
    latN: coordinates?.latN ?? 90,
    latT: coordinates?.latT ?? 180,
    graphHeight: world.graphHeight,
    distanceScale: world.distanceScale
  });
}

/** What a pan makes this year over its normal year, long-run mean 1, at a zone's weather `z` (positive = a bad year). */
export function getSolarSaltYield(precipitation: number, z: number, variability: number): number {
  return precipitation < WET_BAD_YEAR_PRECIPITATION ? 1 : getHarvestWeatherFactor(variability, z);
}

/** Reads each cell's yield of solar salt this year; 1 everywhere before the first year's weather is drawn. */
export function createSolarSaltYieldReader(): (cellId: number) => number {
  const settings = getMarketSettings();
  const variability = settings.solarSaltVariability * settings.harvestVariability;
  const weather = getHarvestWeatherByZone();
  const zones = variability > 0 && weather.length ? getWorldClimateZones() : undefined;
  if (!zones || zones.count !== weather.length) return () => 1;
  const { pack, grid } = getWorldContext();
  return cellId => {
    const zone = zones.zoneByCell[cellId];
    if (!(zone >= 0)) return 1;
    const precipitation = getAnnualPrecipitationProxy(grid.cells, pack.cells.g?.[cellId] ?? cellId) ?? 0;
    return getSolarSaltYield(precipitation, weather[zone], variability);
  };
}
