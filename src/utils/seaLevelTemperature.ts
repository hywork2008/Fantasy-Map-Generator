/**
 * Latitude-only sea-level annual mean temperature, °C — the baseline `calculateTemperatures()`
 * (src/main.ts) builds every cell's temperature from: a shallow tropical slope between 16°N and
 * 20°S, then straight lines to the user's pole temperatures. Shared with the simulated ocean
 * current correction (docs/plan/ocean-current-gyre-climate.md §3.1), which advects this baseline.
 */
export interface SeaLevelTemperatureSettings {
  readonly temperatureEquator: number;
  readonly temperatureNorthPole: number;
  readonly temperatureSouthPole: number;
}

const NORTH_TROPIC = 16;
const SOUTH_TROPIC = -20;
const TROPICAL_GRADIENT = 0.15;

export function seaLevelTemperatureC(latitude: number, settings: SeaLevelTemperatureSettings): number {
  const { temperatureEquator, temperatureNorthPole, temperatureSouthPole } = settings;
  if (latitude <= NORTH_TROPIC && latitude >= SOUTH_TROPIC)
    return temperatureEquator - Math.abs(latitude) * TROPICAL_GRADIENT;
  if (latitude > 0) {
    const tempNorthTropic = temperatureEquator - NORTH_TROPIC * TROPICAL_GRADIENT;
    const northernGradient = (tempNorthTropic - temperatureNorthPole) / (90 - NORTH_TROPIC);
    return tempNorthTropic - (latitude - NORTH_TROPIC) * northernGradient;
  }
  const tempSouthTropic = temperatureEquator + SOUTH_TROPIC * TROPICAL_GRADIENT;
  const southernGradient = (tempSouthTropic - temperatureSouthPole) / (90 + SOUTH_TROPIC);
  return tempSouthTropic + (latitude - SOUTH_TROPIC) * southernGradient;
}
