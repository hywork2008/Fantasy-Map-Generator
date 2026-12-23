/**
 * The host's yield table for `japanSengoku` (docs/plan/staple-crops-japan.md §6.6), as foodClimateCalibration.test.ts
 * makes the European one. Kilograms a hectare of FIELD a year, every sowing of it counted; the paddies' water is part
 * of the crops' own profiles, so there is no irrigated half. Culture does not move a field table's shares, and one
 * cell a soil is enough. Write it with (about ten seconds):
 *   FOOD_CLIMATE_CALIBRATE=1 npx vitest run src/extensions/economy/generators/foodClimateCalibrationJapan.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import type { WorldContext } from "@/extensions/hostCore";
import { estimateFoodClimateYield } from "@/generators/foodClimateEstimate";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { calculateAgriculturalLandProfile, getFieldSownShare } from "./agriculturalLandUse";
import { type Good, getCatalogueRows } from "./goods-generator";
import { JAPAN_CROP_OVERRIDES } from "./japanCrops";

const REGION = "japanSengoku";
const temperatures = [...Array.from({ length: 36 }, (_, index) => index - 5), 35, 40];
const amplitudes = [0, 2, 4, 6, 8, 9, 10, 11, 12, 13, 14, 16, 20, 26];
const rainfall = [0, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 22, 24, 27, 30, 32, 35, 40, 45, 60, 120, 255];
const soils = ["loam", "alluvial", "humus", "clay", "sandy", "thin"] as const;
const crops = getCatalogueRows(REGION).flatMap((good, i) => (good.crop ? [{ ...good, i: i + 1 } as Good] : []));

const root = resolve(import.meta.dirname, "../../../..");
const TABLE = resolve(root, "src/data/foodClimateCalibrationJapan.json");
const sourceFiles = [
  "src/data/cropCalendars.ts",
  "src/data/stapleCrops.ts",
  "src/extensions/economy/generators/seasonalCropClimate.ts",
  "src/extensions/economy/generators/agriculturalLandUse.ts",
  "src/extensions/economy/generators/cropAcreageShares.ts",
  "src/extensions/economy/generators/floodHazard.ts",
  "src/generators/settlementClearance.ts"
];

/** The code the yields come from, with the region's crops and field table by value. */
function fingerprint(): string {
  const hash = createHash("sha256");
  for (const file of sourceFiles) hash.update(readFileSync(resolve(root, file)));
  hash.update(JSON.stringify([JAPAN_CROP_OVERRIDES, ECONOMY_REGION_DATA[REGION].fieldCropping]));
  return hash.digest("hex");
}

const world = {
  populationRate: 1,
  distanceScale: 1,
  options: { economyRegionProfile: REGION },
  biomesData: {
    habitability: soils.map(() => 100),
    tags: [["arable"], ["arable"], ["forest", "cold"], ["wetland"], ["desert"], ["mountain"]]
  },
  grid: { cells: { temp: new Float32Array(soils.length), prec: new Float32Array(soils.length) } },
  pack: {
    burgs: [],
    cultures: [{}],
    cells: {
      i: Uint16Array.from(soils, (_, i) => i),
      g: Uint16Array.from(soils, (_, i) => i),
      h: new Uint8Array(soils.length).fill(50),
      area: new Float32Array(soils.length).fill(1),
      forestCover: new Float32Array(soils.length),
      r: Uint16Array.from(soils, soil => (soil === "alluvial" ? 1 : 0)),
      fl: new Float32Array(soils.length),
      pop: new Float32Array(soils.length),
      culture: new Uint16Array(soils.length),
      biomeCode: Uint8Array.from(soils, (_, i) => i)
    }
  }
} as unknown as WorldContext;

/** Kilograms a hectare of field a year on each soil, by the economy's own calculation. */
function measure(temperature: number, amplitude: number, rain: number): number[] {
  world.grid.cells.temp.fill(temperature);
  world.grid.cells.prec.fill(rain);
  const climate = {
    year: 2001,
    monthlyMeanTemperatureC: Float64Array.from(
      { length: 12 },
      (_, m) => temperature + amplitude * Math.cos((2 * Math.PI * (m - 6)) / 12)
    )
  };
  const conditions = { cropGoods: crops, climateByCell: () => climate };
  const { yieldPerArea } = calculateAgriculturalLandProfile(world, undefined, undefined, {}, conditions);
  return soils.map((_, cell) => yieldPerArea[cell] * getFieldSownShare(world, cell, crops, conditions)!);
}

it.skipIf(process.env.FOOD_CLIMATE_CALIBRATE !== "1")(
  "samples the economy's own yields a hectare of Japanese field",
  () => {
    const values: number[] = [];
    for (const temperature of temperatures)
      for (const amplitude of amplitudes)
        for (const rain of rainfall) values.push(...measure(temperature, amplitude, rain).map(kg => +kg.toFixed(1)));
    expect(Math.max(...values)).toBeGreaterThan(1000);
    const table = {
      perFieldHectare: true,
      sourceHash: fingerprint(),
      temperatures,
      amplitudes,
      rainfall,
      soils,
      values
    };
    writeFileSync(TABLE, JSON.stringify(table));
  },
  120000
);

it.skipIf(process.env.FOOD_CLIMATE_CALIBRATE === "1")("estimates climates between the sampled ones", () => {
  const errors: number[] = [];
  const yields: number[] = [];
  for (const temperature of [6.5, 8.5, 10.5, 12.5, 14.5, 16.5])
    for (const amplitude of [9.5, 10.5, 11.5, 12.5])
      for (const rain of [9.5, 12.5, 17.5, 23, 28.5, 37.5])
        measure(temperature, amplitude, rain).forEach((observed, soil) => {
          const estimated = estimateFoodClimateYield(temperature, rain, soils[soil], 0, 0, amplitude, REGION);
          errors.push(Math.abs(observed - estimated));
          yields.push(observed);
        });
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  // The cold edge of the rice, where a paddy is planted or left empty, is a step no table follows closely.
  expect(mean(errors) / mean(yields)).toBeLessThan(0.05);
});

it("keeps the Japanese table tied to the measured economy model", () => {
  expect(JSON.parse(readFileSync(TABLE, "utf8")).sourceHash).toBe(fingerprint());
});
