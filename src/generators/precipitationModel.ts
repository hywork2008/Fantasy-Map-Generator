/**
 * Deterministic annual precipitation proxy generation.
 *
 * The model deliberately returns the persisted 0–255 proxy only after all
 * moisture paths have been accumulated in floating-point precision. Keeping
 * the calculation here free of SVG work makes its climate contract testable.
 */
export interface PrecipitationModelInput {
  readonly cellsX: number;
  readonly cellsY: number;
  readonly elevations: ArrayLike<number>;
  readonly temperatures: ArrayLike<number>;
  readonly latN: number;
  readonly latS: number;
  readonly latT: number;
  readonly winds: readonly number[];
  /**
   * A second season whose wind brings `share` (0–1) of the year's rain; `winds` brings the rest.
   * Absent: the whole year has the one wind field.
   */
  readonly secondSeason?: PrecipitationSecondSeason;
  /** How moist the region's sea winds are against the rest of the world's. Absent: 1. */
  readonly regionalMoisture?: number;
  /** Grid-density correction; it must not include the precipitation setting. */
  readonly resolutionModifier: number;
  /** World Configurator global atmospheric-moisture setting, where 100 is standard. */
  readonly precipitationPercent: number;
}

export interface PrecipitationSecondSeason {
  readonly winds: readonly number[];
  readonly share: number;
}

export interface PrecipitationWindDirections {
  readonly westerly: readonly PrecipitationWindSource[];
  readonly easterly: readonly PrecipitationWindSource[];
  readonly northerly: boolean;
  readonly southerly: boolean;
}

export interface PrecipitationWindSource {
  readonly cellId: number;
  readonly windTier: number;
}

export interface PrecipitationModelResult {
  /** Annual precipitation proxy, saturated rather than wrapped into the 0–255 persistence range. */
  readonly precipitation: Uint8Array;
  /**
   * 1 where the floored proxy dropped half a unit or more (the cell's rain is 50 mm above
   * `precipitation`); read through getAnnualPrecipitationProxy (docs/plan/dry-side-crop-yield.md §4.5).
   */
  readonly precipitationHalf: Uint8Array;
  readonly windDirections: PrecipitationWindDirections;
}

const LATITUDE_MODIFIERS = [4, 2, 2, 2, 1, 1, 2, 2, 2, 2, 3, 3, 2, 2, 1, 1, 1, 0.5] as const;
const MAX_PRECIPITATION_PROXY = 255;
/** Cell size of an ordinary random map (10,000 cells, about 5,170 km wide), which CELLS_PER_MOISTURE_LOSS is for. */
const STANDARD_CELL_KM = 38.6;
/**
 * The next three were chosen together against station normals of Europe, the Mediterranean and both Atlantic coasts
 * (docs/analytics/inland-rain-20261226.md §4): changing one alone makes either coasts too wet or interiors too dry.
 */
/** Level land takes one part in this many of the wind's moisture per cell. */
const CELLS_PER_MOISTURE_LOSS = 20;
/** Share of the rain on land that evaporates back into the wind; 0.52-0.73 in studies of the land's water balance. */
const LAND_EVAPORATION_SHARE = 0.6;
/** Scales the moisture the sea gives and, with it, the rain that slopes wring out. */
const SEA_MOISTURE_SCALE = 0.85;
/**
 * Most of the wind's moisture one cell can take, however steep. Without it the cell below a range got up to 20,000 mm
 * (docs/analytics/inland-rain-20261226.md §8); with it the wettest get about 4,000.
 */
const MAX_MOISTURE_SHARE_PER_CELL = 0.15;
const KM_PER_LATITUDE_DEGREE = 111.2;

/**
 * Annual precipitation: the field of the map's winds, or its blend with a second season's field.
 * The seasons are blended in floating point, before the proxy is floored for persistence.
 */
export function generateAnnualPrecipitation(input: PrecipitationModelInput): PrecipitationModelResult {
  const { secondSeason } = input;
  const main = accumulatePrecipitation(input);
  if (!secondSeason) return toPrecipitationResult(main.precipitation, main.windDirections);

  const second = accumulatePrecipitation({ ...input, winds: secondSeason.winds });
  const share = clamp(secondSeason.share, 0, 1);
  const blended = main.precipitation.map((value, cellId) => value * (1 - share) + second.precipitation[cellId] * share);
  return toPrecipitationResult(blended, mergeWindDirections(main.windDirections, second.windDirections));
}

function toPrecipitationResult(
  precipitation: Float32Array,
  windDirections: PrecipitationWindDirections
): PrecipitationModelResult {
  const cellCount = precipitation.length;
  const saturatedPrecipitation = new Uint8Array(cellCount);
  const precipitationHalf = new Uint8Array(cellCount);
  for (let cellId = 0; cellId < cellCount; cellId++) {
    const value = precipitation[cellId];
    saturatedPrecipitation[cellId] = saturatePrecipitation(value);
    precipitationHalf[cellId] = value >= 0 && value < MAX_PRECIPITATION_PROXY && value % 1 >= 0.5 ? 1 : 0;
  }
  return { precipitation: saturatedPrecipitation, precipitationHalf, windDirections };
}

/**
 * Resolves all wind paths of one wind field into a precipitation field.
 *
 * Increasing `precipitationPercent` only increases atmospheric water. Terrain,
 * path length, and the per-step release rate remain stable, so a wetter input
 * cannot make an otherwise identical cell drier.
 */
function accumulatePrecipitation(input: PrecipitationModelInput): {
  precipitation: Float32Array;
  windDirections: PrecipitationWindDirections;
} {
  const {
    cellsX,
    cellsY,
    elevations,
    temperatures,
    latN,
    latS,
    latT,
    winds,
    resolutionModifier,
    precipitationPercent,
    regionalMoisture = 1
  } = input;
  const cellCount = elevations.length;
  const precipitation = new Float32Array(cellCount);
  const moistureScale = SEA_MOISTURE_SCALE * regionalMoisture;
  const moistureMultiplier = (moistureScale * Math.max(0, precipitationPercent)) / 100;
  const safeResolutionModifier = Math.max(resolutionModifier, Number.EPSILON);
  // Smaller cells each take less of the moisture, or a map of a small area rains out at its coasts
  // (docs/analytics/britain-rain-20261226.md §7.2). Denser grids already do by the resolution modifier.
  const cellKm = (latT * KM_PER_LATITUDE_DEGREE) / cellsY;
  const cellsPerMoistureLoss =
    CELLS_PER_MOISTURE_LOSS * Math.max(safeResolutionModifier, cellKm > 0 ? Math.sqrt(STANDARD_CELL_KM / cellKm) : 0);
  const { westerly, easterly, northerlyCount, southerlyCount } = scanWindSources(
    cellCount,
    cellsX,
    cellsY,
    latN,
    latT,
    winds
  );

  const baseHorizontalHumidity = 120 * safeResolutionModifier * moistureMultiplier;
  const sourceHumidityCap = MAX_PRECIPITATION_PROXY * moistureMultiplier;
  passWind(
    westerly.map(source => ({ ...source, latitudeModifier: getLatitudeModifier(getLatitudeForCell(source.cellId)) })),
    baseHorizontalHumidity,
    1,
    cellsX,
    sourceHumidityCap
  );
  passWind(
    easterly.map(source => ({ ...source, latitudeModifier: getLatitudeModifier(getLatitudeForCell(source.cellId)) })),
    baseHorizontalHumidity,
    -1,
    cellsX,
    sourceHumidityCap
  );

  const verticalCount = northerlyCount + southerlyCount;
  if (northerlyCount) {
    const latitudeModifier = latT > 60 ? meanLatitudeModifier() : getLatitudeModifier(latN);
    const maximumHumidity =
      (northerlyCount / verticalCount) * 60 * safeResolutionModifier * latitudeModifier * moistureMultiplier;
    passWind(range(cellsX), maximumHumidity, cellsX, cellsY, maximumHumidity);
  }
  if (southerlyCount) {
    const latitudeModifier = latT > 60 ? meanLatitudeModifier() : getLatitudeModifier(latS);
    const maximumHumidity =
      (southerlyCount / verticalCount) * 60 * safeResolutionModifier * latitudeModifier * moistureMultiplier;
    passWind(rangeFrom(cellCount - cellsX, cellCount), maximumHumidity, -cellsX, cellsY, maximumHumidity);
  }

  return {
    precipitation,
    windDirections: toWindDirections(westerly, easterly, northerlyCount, southerlyCount)
  };

  function getLatitudeForCell(cellId: number): number {
    const row = Math.floor(cellId / cellsX);
    return latN - (row / cellsY) * latT;
  }

  function passWind(
    sources: readonly ({ readonly cellId: number; readonly latitudeModifier: number } | number)[],
    maximumHumidity: number,
    next: number,
    steps: number,
    humidityCap: number
  ): void {
    for (const source of sources) {
      const sourceCell = typeof source === "number" ? source : source.cellId;
      const sourceMaximumHumidity =
        typeof source === "number" ? maximumHumidity : Math.min(maximumHumidity * source.latitudeModifier, humidityCap);
      let humidity = sourceMaximumHumidity - (elevations[sourceCell] ?? 0);
      if (humidity <= 0) continue;

      for (
        let step = 0, current = sourceCell;
        step < steps && current >= 0 && current < cellCount;
        step++, current += next
      ) {
        const nextCell = current + next;
        // Past the last step lies the map's edge, or the far end of the next row.
        const nextElevation = step < steps - 1 ? elevations[nextCell] : undefined;
        if ((elevations[current] ?? 0) < 20) {
          // Frozen sea gives no moisture. Frozen land still takes its share, as snow.
          if ((temperatures[current] ?? -128) < -5) continue;
          // The first land cell takes its rain in its own step, by the rule of all land. Rain added to it here as
          // well, out of no moisture, made coasts about 1.4 times as wet (docs/analytics/britain-rain-20261226.md §7).
          if (nextElevation === undefined || nextElevation < 20) {
            const recharge = 5 * safeResolutionModifier * moistureMultiplier;
            humidity = Math.min(humidity + recharge, sourceMaximumHumidity);
            precipitation[current] += recharge;
          }
          continue;
        }

        const rainfall = getRainfall(humidity, elevations[current] ?? 0, nextElevation);
        precipitation[current] += rainfall;
        // No range stops the wind: the slopes dry it, and the summits need their snow to feed the rivers
        // (docs/analytics/inland-rain-20261226.md §9).
        humidity -= rainfall * (1 - LAND_EVAPORATION_SHARE);
      }
    }
  }

  function getRainfall(humidity: number, elevation: number, nextElevation = elevation): number {
    const normalLoss = humidity / cellsPerMoistureLoss;
    const elevationDifference = Math.max(nextElevation - elevation, 0);
    const terrainRise = nextElevation / 70;
    const terrainModifier = terrainRise * terrainRise;
    const slopeRain = moistureScale * elevationDifference * terrainModifier;
    return Math.min(normalLoss + slopeRain, humidity * MAX_MOISTURE_SHARE_PER_CELL);
  }
}

export interface PrecipitationWindInput {
  /** Grid cells, as `elevations.length` in the model. */
  readonly cellCount: number;
  readonly cellsX: number;
  readonly cellsY: number;
  readonly latN: number;
  readonly latT: number;
  readonly winds: readonly number[];
  readonly secondSeason?: PrecipitationSecondSeason;
}

/**
 * The rows and edges the prevailing winds enter the map through. Free of randomness and of the
 * precipitation itself, so the renderer can draw the wind arrows without running the model.
 */
export function getPrecipitationWindDirections(input: PrecipitationWindInput): PrecipitationWindDirections {
  const { cellCount, cellsX, cellsY, latN, latT, winds } = input;
  const { westerly, easterly, northerlyCount, southerlyCount } = scanWindSources(
    cellCount,
    cellsX,
    cellsY,
    latN,
    latT,
    winds
  );
  const main = toWindDirections(westerly, easterly, northerlyCount, southerlyCount);
  const { secondSeason, ...rest } = input;
  if (!secondSeason) return main;
  return mergeWindDirections(main, getPrecipitationWindDirections({ ...rest, winds: secondSeason.winds }));
}

/** Every side the rain comes in from in either season, without repeating a row. */
function mergeWindDirections(
  a: PrecipitationWindDirections,
  b: PrecipitationWindDirections
): PrecipitationWindDirections {
  const union = (first: readonly PrecipitationWindSource[], second: readonly PrecipitationWindSource[]) => {
    const seen = new Set(first.map(source => source.cellId));
    return [...first, ...second.filter(source => !seen.has(source.cellId))].sort((x, y) => x.cellId - y.cellId);
  };
  return {
    westerly: union(a.westerly, b.westerly),
    easterly: union(a.easterly, b.easterly),
    northerly: a.northerly || b.northerly,
    southerly: a.southerly || b.southerly
  };
}

function scanWindSources(
  cellCount: number,
  cellsX: number,
  cellsY: number,
  latN: number,
  latT: number,
  winds: readonly number[]
) {
  const westerly: PrecipitationWindSource[] = [];
  const easterly: PrecipitationWindSource[] = [];
  let northerlyCount = 0;
  let southerlyCount = 0;

  for (let firstCell = 0, row = 0; firstCell < cellCount; firstCell += cellsX, row++) {
    const latitude = latN - (row / cellsY) * latT;
    const windTier = Math.floor(Math.abs(latitude - 89) / 30);
    const { isWest, isEast, isNorth, isSouth } = getWindDirections(winds[windTier] ?? 0);

    if (isWest) westerly.push({ cellId: firstCell, windTier });
    if (isEast) easterly.push({ cellId: firstCell + cellsX - 1, windTier });
    if (isNorth) northerlyCount++;
    if (isSouth) southerlyCount++;
  }
  return { westerly, easterly, northerlyCount, southerlyCount };
}

function toWindDirections(
  westerly: readonly PrecipitationWindSource[],
  easterly: readonly PrecipitationWindSource[],
  northerlyCount: number,
  southerlyCount: number
): PrecipitationWindDirections {
  return { westerly, easterly, northerly: northerlyCount > 0, southerly: southerlyCount > 0 };
}

function getLatitudeModifier(latitude: number): number {
  const band = Math.max(0, Math.min(LATITUDE_MODIFIERS.length - 1, Math.floor((Math.abs(latitude) - 1) / 5)));
  return LATITUDE_MODIFIERS[band];
}

function meanLatitudeModifier(): number {
  return LATITUDE_MODIFIERS.reduce((sum, modifier) => sum + modifier, 0) / LATITUDE_MODIFIERS.length;
}

function getWindDirections(angle: number) {
  return {
    isWest: angle > 40 && angle < 140,
    isEast: angle > 220 && angle < 320,
    isNorth: angle > 100 && angle < 260,
    isSouth: angle > 280 || angle < 80
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function saturatePrecipitation(value: number): number {
  return Math.min(MAX_PRECIPITATION_PROXY, Math.max(0, Math.floor(value)));
}

function range(length: number): number[] {
  return Array.from({ length }, (_, index) => index);
}

function rangeFrom(start: number, end: number): number[] {
  return Array.from({ length: Math.max(0, end - start) }, (_, index) => start + index);
}
