import { worldContext } from "@/context/worldContext";
import { pow } from "@/simulation/deterministicMath";
import { mapSetting } from "@/simulation/mapOptions";
import { minmax, rn } from "@/utils";
import { DEBUG, TIME } from "@/utils/debug";
import { seaLevelTemperatureC } from "@/utils/seaLevelTemperature";
import { computeOceanCurrentAnnualOffset } from "./oceanCurrentClimateCorrection";
import { computeWorldTerrainAspect } from "./terrainAspect";

/** Annual mean temperature of every grid cell, °C (`grid.cells.temp`). */
export function calculateTemperatures() {
  TIME && console.time("calculateTemperatures");
  const { cells: gridCells } = worldContext.grid;
  gridCells.temp = new Int8Array(gridCells.i.length);
  // The live graph, not the startup canvas: Earth-region graphs keep their true km shape and loaded maps keep their own
  // size, so the module-level canvas size would misplace latitude rows (the ocean current offset reads worldContext too).
  const { graphHeight, options } = worldContext;

  const rawExp = mapSetting("heightExponent");
  const exponent = Number.isFinite(rawExp) && rawExp >= 1 && rawExp <= 5 ? rawExp : 1.8;

  // Annual mean of the slope-aspect offset is baked in so biomes and glaciers see shaded/sunny
  // flanks (docs/plan/wind-aspect-climate-variability.md §3.4); monthly deviation is applied in cellClimateNormals.
  const slopeOffset = computeWorldTerrainAspect(worldContext, exponent).annualOffsetC;
  // Warm/cold ocean currents: the Earth raster (docs/plan/ocean-current-temperature-correction.md §5.3) or the
  // simulated flow's advected sea temperature (docs/plan/ocean-current-gyre-climate.md §3).
  const currentOffset = computeOceanCurrentAnnualOffset(worldContext);

  for (let rowCellId = 0; rowCellId < gridCells.i.length; rowCellId += worldContext.grid.cellsX) {
    const [, y] = worldContext.grid.points[rowCellId];
    const rowLatitude = worldContext.mapCoordinates.latN! - (y / graphHeight) * worldContext.mapCoordinates.latT!;
    const tempSeaLevel = seaLevelTemperatureC(rowLatitude, options);
    DEBUG.temperature && console.info(`${rn(rowLatitude)}° sea temperature: ${rn(tempSeaLevel)}°C`);

    for (let cellId = rowCellId; cellId < rowCellId + worldContext.grid.cellsX; cellId++) {
      const tempAltitudeDrop = getAltitudeTemperatureDrop(gridCells.h[cellId]);
      const currentC = currentOffset ? currentOffset[cellId] : 0;
      gridCells.temp[cellId] = minmax(tempSeaLevel - tempAltitudeDrop + slopeOffset[cellId] + currentC, -128, 127);
    }
  }

  function getAltitudeTemperatureDrop(h: number) {
    if (h < 20) return 0;
    const height = pow(h - 18, exponent);
    return rn((height / 1000) * 6.5);
  }

  TIME && console.timeEnd("calculateTemperatures");
}
