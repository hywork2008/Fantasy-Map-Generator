import calibration from "@/data/foodClimateCalibration.json";
import japan from "@/data/foodClimateCalibrationJapan.json";
import { DEFAULT_ECONOMY_REGION_PROFILE, type EconomyRegionProfile } from "@/types/economyRegion";
import { ANNUAL_SOWN_SHARE } from "./settlementClearance";

export type EstimatedFoodSoil = "loam" | "alluvial" | "humus" | "clay" | "sandy" | "thin";

function bracket(axis: readonly number[], value: number): [number, number, number] {
  const finite = Number.isFinite(value) ? value : axis[0];
  if (finite <= axis[0]) return [0, 0, 0];
  for (let i = 1; i < axis.length; i++) {
    if (finite <= axis[i]) return [i - 1, i, (finite - axis[i - 1]) / (axis[i] - axis[i - 1])];
  }
  return [axis.length - 1, axis.length - 1, 0];
}

/**
 * Tables of a region with a field table of its own (economyRegionData.ts `fieldCropping`): kilograms a hectare of
 * field, all its sowings counted, rain-fed only.
 */
const FIELD_TABLES: Readonly<Partial<Record<EconomyRegionProfile, typeof japan>>> = { japanSengoku: japan };

/** Hectares the estimated yield counts a hectare of field: the European fallow, or 1 where it is already the field's. */
export function getEstimatedSownShare(region: EconomyRegionProfile): number {
  return FIELD_TABLES[region] ? 1 : ANNUAL_SOWN_SHARE;
}

function estimateFieldYield(
  table: typeof japan,
  temperature: number,
  precipitation: number,
  soil: EstimatedFoodSoil,
  amplitudeC: number
): number {
  const t = bracket(table.temperatures, temperature);
  const a = bracket(table.amplitudes, amplitudeC);
  const p = bracket(table.rainfall, precipitation);
  const soilIndex = Math.max(0, table.soils.indexOf(soil));
  let value = 0;
  for (let ti = 0; ti < 2; ti++)
    for (let ai = 0; ai < 2; ai++)
      for (let pi = 0; pi < 2; pi++) {
        const weight = (ti ? t[2] : 1 - t[2]) * (ai ? a[2] : 1 - a[2]) * (pi ? p[2] : 1 - p[2]);
        const row = (t[ti] * table.amplitudes.length + a[ai]) * table.rainfall.length + p[pi];
        value += weight * table.values[row * table.soils.length + soilIndex];
      }
  return Math.max(0, value);
}

/**
 * Offline-measured mean kg/sown ha, or kg a hectare of field where the region has a field table; multiply by
 * getEstimatedSownShare() for the field's harvest. Contains no crop selection or extension runtime dependency.
 */
export function estimateFoodClimateYield(
  temperature: number,
  precipitation: number,
  soil: EstimatedFoodSoil,
  irrigationSupplement = 0,
  irrigatedShare = 0,
  amplitudeC = 0,
  region: EconomyRegionProfile = DEFAULT_ECONOMY_REGION_PROFILE
): number {
  const fieldTable = FIELD_TABLES[region];
  if (fieldTable) return estimateFieldYield(fieldTable, temperature, precipitation, soil, amplitudeC);
  const t = bracket(calibration.temperatures, temperature);
  const a = bracket(calibration.amplitudes, amplitudeC);
  const p = bracket(calibration.rainfall, precipitation);
  const w = bracket(calibration.water, Math.max(0, irrigationSupplement));
  const soilIndex = Math.max(0, calibration.soils.indexOf(soil));
  const share = Number.isFinite(irrigatedShare) ? Math.max(0, Math.min(1, irrigatedShare)) : 0;
  let value = 0;
  for (let ti = 0; ti < 2; ti++)
    for (let ai = 0; ai < 2; ai++)
      for (let pi = 0; pi < 2; pi++)
        for (let wi = 0; wi < 2; wi++) {
          const weight =
            (ti ? t[2] : 1 - t[2]) * (ai ? a[2] : 1 - a[2]) * (pi ? p[2] : 1 - p[2]) * (wi ? w[2] : 1 - w[2]);
          const index =
            (((t[ti] * calibration.amplitudes.length + a[ai]) * calibration.rainfall.length + p[pi]) *
              calibration.water.length +
              w[wi]) *
              2 *
              calibration.soils.length +
            soilIndex;
          const dry = calibration.values[index];
          const irrigated = calibration.values[index + calibration.soils.length];
          value += weight * (dry * (1 - share) + irrigated * share);
        }
  return Math.max(0, value);
}

/** Nearest measured irrigation target, in the map's 100 mm precipitation units. */
export function estimateFoodWaterTarget(
  temperature: number,
  precipitation: number,
  soil: EstimatedFoodSoil,
  amplitudeC = 0,
  region: EconomyRegionProfile = DEFAULT_ECONOMY_REGION_PROFILE
): number {
  // The paddies' stream and pond water is in the crops' own rain ranges; no river is drawn on for them.
  if (FIELD_TABLES[region]) return precipitation;
  const t = bracket(calibration.temperatures, temperature);
  const p = bracket(calibration.rainfall, precipitation);
  const ti = t[t[2] < 0.5 ? 0 : 1];
  const pi = p[p[2] < 0.5 ? 0 : 1];
  const a = bracket(calibration.amplitudes, amplitudeC);
  const ai = a[a[2] < 0.5 ? 0 : 1];
  const s = Math.max(0, calibration.soils.indexOf(soil));
  return Math.max(
    precipitation,
    calibration.targets[
      ((ti * calibration.amplitudes.length + ai) * calibration.rainfall.length + pi) * calibration.soils.length + s
    ]
  );
}
