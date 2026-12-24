/** Offline calibration only. Run FOOD_CLIMATE_CALIBRATE=1 npx vitest run src/extensions/economy/generators/foodClimateCalibration.test.ts. */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getDryFullYieldPrecipitation } from "@/data/stapleCrops";
import type { WorldContext } from "@/extensions/hostCore";
import { calculateAgriculturalLandProfile, getCropMix, getCropSuitability } from "./agriculturalLandUse";
import { GOODS_DATA, type Good } from "./goods-generator";
import type { AgriculturalClimateReader } from "./seasonalCropClimate";

const temperatures = Array.from({ length: 46 }, (_, index) => index - 5);
const amplitudes = [0, 1, 2, 4, 5, 6, 8, 10, 12, 16, 18, 22, 26];
// 2.5 is wheat's dry floor (docs/plan/dry-side-crop-yield.md §4.2); cells now read 50 mm steps.
const rainfall = [0, 2, 2.5, 3, 4, 5, 6, 8, 10, 11, 12, 13, 15, 16, 17, 20, 23, 30, 35, 40, 60, 120, 255];
const water = [0, 1, 2, 4, 8, 16];
function monthlyClimate(temperature: number, amplitude: number) {
  return {
    year: 2001,
    monthlyMeanTemperatureC: Float64Array.from(
      { length: 12 },
      (_, m) => temperature + amplitude * Math.cos((2 * Math.PI * (m - 6)) / 12)
    )
  };
}
const soils = ["loam", "alluvial", "humus", "clay", "sandy", "thin"];
const cultures = [
  "Generic",
  "Hunting",
  "Highland",
  "River",
  "Lake",
  "Naval",
  "Nomadic",
  "Desert",
  "Marsh",
  "Industrial",
  "Colonial"
];
const crops = GOODS_DATA.flatMap((good, i) => (good.crop ? [{ ...good, i: i + 1 } as Good] : []));
const root = resolve(import.meta.dirname, "../../../..");
const sourceFiles = [
  "src/data/stapleCrops.ts",
  "src/data/cropCalendars.ts",
  "src/extensions/economy/generators/seasonalCropClimate.ts",
  "src/extensions/economy/generators/agriculturalLandUse.ts",
  "src/extensions/economy/generators/cropAcreageShares.ts",
  "src/extensions/economy/generators/goods-generator.ts",
  // The goods catalogue (crop rows) is split out of goods-generator.ts.
  "src/extensions/economy/generators/goods/goodsCatalog.ts",
  "src/extensions/economy/generators/goods/catalogSlice1.ts",
  "src/extensions/economy/generators/goods/catalogSlice2.ts",
  "src/extensions/economy/generators/goods/catalogSlice3.ts",
  "src/extensions/economy/generators/goods/catalogSlice4.ts",
  "src/extensions/economy/generators/goods/goodsCatalogConstants.ts",
  "src/extensions/economy/generators/floodHazard.ts",
  "src/extensions/economy/generators/foodConstants.ts",
  "src/generators/settlementClearance.ts"
];

const samplesPerCulture = 4;
const count = soils.length * cultures.length * samplesPerCulture;

function fixture(): WorldContext {
  return {
    populationRate: 1,
    distanceScale: 1,
    biomesData: {
      habitability: [100, 100, 100, 100, 100, 100],
      tags: [["arable"], ["arable"], ["forest", "cold"], ["wetland"], ["desert"], ["mountain"]]
    },
    grid: { cells: { temp: new Float32Array(count), prec: new Float32Array(count) } },
    pack: {
      burgs: [],
      cultures: cultures.map(type => ({ type })),
      cells: {
        i: Uint16Array.from({ length: count }, (_, i) => i),
        g: Uint16Array.from({ length: count }, (_, i) => i),
        h: new Uint8Array(count).fill(50),
        area: new Float32Array(count).fill(1),
        forestCover: new Float32Array(count),
        capacity: new Float32Array(count).fill(100),
        r: Uint16Array.from({ length: count }, (_, i) =>
          Math.floor(i / (cultures.length * samplesPerCulture)) === 1 ? 1 : 0
        ),
        fl: new Float32Array(count),
        pop: new Float32Array(count),
        maleAdults: new Float32Array(count),
        femaleAdults: new Float32Array(count),
        culture: Uint16Array.from({ length: count }, (_, i) => Math.floor(i / samplesPerCulture) % cultures.length),
        biomeCode: Uint8Array.from({ length: count }, (_, i) => Math.floor(i / (cultures.length * samplesPerCulture)))
      }
    }
  } as unknown as WorldContext;
}

it.skipIf(process.env.FOOD_CLIMATE_CALIBRATE !== "1")(
  "samples the extension's actual crop selection and yield without a host runtime dependency",
  () => {
    const world = fixture();
    const areas = calculateAgriculturalLandProfile(world).cultivableArea;
    const irrigation = {
      irrigatedAreaHa: new Float32Array(count),
      irrigationSupplement: new Float32Array(count),
      irrigationDeliveredWater: new Float32Array(count),
      irrigationWaterStress: new Float32Array(count),
      residualFlowByCell: new Float32Array(count),
      allocation: {
        status: "complete" as const,
        allocations: [],
        residualFlowByCell: new Float32Array(count),
        withdrawnFlowByCell: new Float32Array(count),
        diagnostics: []
      }
    };
    const values: number[] = [];
    const targets: number[] = [];
    const rows: string[] = [
      "soil,temperatureC,amplitudeC,rainfallMm,supplementMm,irrigatedShare,meanYieldKgHa,p10YieldKgHa,p90YieldKgHa,mainCrops,legumes"
    ];
    let observedCells = 0;
    let climate = monthlyClimate(0, 0);
    const climateByCell: AgriculturalClimateReader = () => climate;
    for (const temp of temperatures) {
      world.grid.cells.temp.fill(temp);
      for (const amplitude of amplitudes) {
        climate = monthlyClimate(temp, amplitude);
        for (const rain of rainfall) {
          world.grid.cells.prec.fill(rain);
          // Probe viability at each crop's water target through the extension API.
          for (let soil = 0; soil < soils.length; soil++) {
            const id = soil * cultures.length * samplesPerCulture;
            const eligible = crops
              .filter(g => {
                const target = getDryFullYieldPrecipitation(g.crop!.precipitation);
                world.grid.cells.prec[id] = target;
                irrigation.irrigationSupplement[id] = 0;
                const viable = getCropSuitability(world, id, g, { irrigation, climateByCell }) > 0.1;
                world.grid.cells.prec[id] = rain;
                return viable && target > rain;
              })
              .map(g => getDryFullYieldPrecipitation(g.crop!.precipitation));
            targets.push(eligible.length ? Math.min(...eligible) : rain);
          }
          for (const extra of water) {
            irrigation.irrigationSupplement.fill(extra);
            for (const share of [0, 1]) {
              irrigation.irrigatedAreaHa.set(areas.map(area => area * share));
              irrigation.irrigationDeliveredWater.set(areas.map(area => area * share * extra));
              const profile = calculateAgriculturalLandProfile(
                world,
                undefined,
                undefined,
                {},
                { cropGoods: crops, irrigation, climateByCell }
              );
              for (let soil = 0; soil < soils.length; soil++) {
                const start = soil * cultures.length * samplesPerCulture;
                const yields = Array.from(
                  profile.yieldPerArea.slice(start, start + cultures.length * samplesPerCulture)
                ).sort((a, b) => a - b);
                const mean = yields.reduce((s, v) => s + v, 0) / yields.length;
                values.push(+mean.toFixed(5));
                const main: Record<string, number> = {},
                  legumes: Record<string, number> = {};
                for (let i = start; i < start + yields.length; i++)
                  for (const entry of getCropMix(world, i, crops, { irrigation, climateByCell })) {
                    const bucket = entry.good.crop!.kind === "legume" ? legumes : main;
                    bucket[entry.good.name] = (bucket[entry.good.name] ?? 0) + 1;
                  }
                rows.push(
                  [
                    soils[soil],
                    temp,
                    amplitude,
                    rain * 100,
                    extra * 100,
                    share,
                    mean.toFixed(5),
                    yields[Math.floor(yields.length * 0.1)].toFixed(5),
                    yields[Math.floor(yields.length * 0.9)].toFixed(5),
                    JSON.stringify(main),
                    JSON.stringify(legumes)
                  ]
                    .map(v => (typeof v === "string" && v.includes(",") ? `"${v.replaceAll('"', '""')}"` : v))
                    .join(",")
                );
                observedCells += yields.length;
              }
            }
          }
        }
      }
    }
    const fingerprint = createHash("sha256");
    for (const file of sourceFiles) fingerprint.update(readFileSync(resolve(root, file)));
    const data = {
      version: 2,
      model: "monthly-crop-v1",
      amplitudes,
      sourceHash: fingerprint.digest("hex"),
      observedCells,
      temperatures,
      rainfall,
      water,
      soils,
      cultures,
      samplesPerCulture,
      values,
      targets
    };
    mkdirSync(resolve(root, "docs/calibration"), { recursive: true });
    writeFileSync(resolve(root, "src/data/foodClimateCalibration.json"), JSON.stringify(data));
    writeFileSync(resolve(root, "docs/calibration/food-climate.csv"), `${rows.join("\n")}\n`);
    expect(observedCells).toBeGreaterThan(1000000);
    console.log(
      JSON.stringify({
        observedCells,
        climateCombinations: temperatures.length * amplitudes.length * rainfall.length * water.length * 2,
        cropNames: crops.map(g => g.name),
        sourceHash: data.sourceHash
      })
    );
  },
  // Offline only; the full grid takes about five minutes on a 16 GB Mac mini.
  900000
);

// The host table may already be imported transitively before the calibration writes it.
// Validate in a fresh process so the production interpolator reads the regenerated table.
it.skipIf(process.env.FOOD_CLIMATE_CALIBRATE === "1")(
  "validates the host estimate on climates and culture/cell pairings excluded from calibration",
  async () => {
    const { estimateFoodClimateYield } = await import("@/generators/foodClimateEstimate");
    const world = fixture();
    for (const id of world.pack.cells.i)
      world.pack.cells.culture[id] = (world.pack.cells.culture[id] + 3) % cultures.length;
    const areas = calculateAgriculturalLandProfile(world).cultivableArea;
    const irrigation = {
      irrigatedAreaHa: new Float32Array(count),
      irrigationSupplement: new Float32Array(count),
      irrigationDeliveredWater: new Float32Array(count),
      irrigationWaterStress: new Float32Array(count),
      residualFlowByCell: new Float32Array(count),
      allocation: {
        status: "complete" as const,
        allocations: [],
        residualFlowByCell: new Float32Array(count),
        withdrawnFlowByCell: new Float32Array(count),
        diagnostics: []
      }
    };
    let climate = monthlyClimate(0, 0);
    const climateByCell: AgriculturalClimateReader = () => climate;
    const errors: number[] = [];
    const worstExamples: {
      error: number;
      temp: number;
      amplitude: number;
      rain: number;
      extra: number;
      share: number;
      soil: string;
      observed: number;
      estimated: number;
    }[] = [];
    const examples: unknown[] = [];
    for (const temp of [
      -3.75, -0.75, 4.25, 11.25, 13.25, 15.25, 17.25, 19.25, 21.25, 23.25, 25.25, 27.25, 29.25, 31.25, 32.25, 34.25,
      35.25, 37.25, 39.25
    ]) {
      world.grid.cells.temp.fill(temp);
      for (const amplitude of [1, 5, 10, 16, 22]) {
        climate = monthlyClimate(temp, amplitude);
        for (const rain of [4, 5, 8, 11, 13, 17, 23, 35, 70]) {
          world.grid.cells.prec.fill(rain);
          for (const extra of [0, 0.75, 1.5, 3, 6, 12])
            for (const share of extra > 0 ? [0.1, 0.5] : [0]) {
              irrigation.irrigationSupplement.fill(extra);
              irrigation.irrigatedAreaHa.set(areas.map(area => area * share));
              const actual = calculateAgriculturalLandProfile(
                world,
                undefined,
                undefined,
                {},
                { cropGoods: crops, irrigation, climateByCell }
              );
              for (let soil = 0; soil < soils.length; soil++) {
                const start = soil * cultures.length * samplesPerCulture;
                const observed =
                  actual.yieldPerArea
                    .slice(start, start + cultures.length * samplesPerCulture)
                    .reduce((s, v) => s + v, 0) /
                  (cultures.length * samplesPerCulture);
                const estimated = estimateFoodClimateYield(temp, rain, soils[soil] as "loam", extra, share, amplitude);
                const error = Math.abs(observed - estimated);
                errors.push(error);
                if (worstExamples.length < 10 || error > worstExamples[worstExamples.length - 1].error) {
                  worstExamples.push({
                    error,
                    temp,
                    amplitude,
                    rain,
                    extra,
                    share,
                    soil: soils[soil],
                    observed,
                    estimated
                  });
                  worstExamples.sort((a, b) => b.error - a.error);
                  worstExamples.splice(10);
                }
                if (temp === 4.25 && amplitude === 10 && rain === 5 && extra === 0)
                  examples.push({ soil: soils[soil], observedYieldKgHa: observed, estimatedYieldKgHa: estimated });
              }
            }
        }
      }
    }
    errors.sort((a, b) => a - b);
    const validation = {
      comparisons: errors.length,
      meanAbsoluteErrorKgHa: errors.reduce((s, v) => s + v, 0) / errors.length,
      p95AbsoluteErrorKgHa: errors[Math.floor(errors.length * 0.95)],
      maximumAbsoluteErrorKgHa: errors.at(-1),
      examples,
      worstExamples
    };
    if (process.env.FOOD_CLIMATE_VALIDATE === "1")
      writeFileSync(
        resolve(root, "docs/calibration/food-climate-validation.json"),
        `${JSON.stringify(validation, null, 2)}\n`
      );
    expect(validation.meanAbsoluteErrorKgHa).toBeLessThan(15);
    // Yields rose about 1.7x once the generic rainfall factor stopped double-counting crop
    // rainfall suitability (docs/plan/rural-food-labor-audit.md, problem D); the bound scales with them.
    expect(validation.p95AbsoluteErrorKgHa).toBeLessThan(40);
  },
  300000
);

it("keeps the offline table tied to the measured economy model", () => {
  const fingerprint = createHash("sha256");
  for (const file of sourceFiles) fingerprint.update(readFileSync(resolve(root, file)));
  const recorded = JSON.parse(readFileSync(resolve(root, "src/data/foodClimateCalibration.json"), "utf8"));
  expect(recorded.sourceHash).toBe(fingerprint.digest("hex"));
});
