/**
 * docs/plan/harvest-weather-variability.md §7.6: on a cold map, how a cold episode cuts each peopled
 * cell's best staple crop, split into the crop calendar (no crop cycle left), the temperature
 * suitability (`getStapleCropSuitability` at the cooled growing-season mean) and the per-°C loss
 * (`getColdAnomalyYieldFactor`). The month means already hold the anomaly, so all three apply today.
 *
 *   npx tsx docs/analytics/cold-margin-20261126/probe.mts <map.fmg> <out.json> [depthC=0.5]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getStapleCropSuitability } from "../../../src/data/stapleCrops";
import * as agriculture from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { getCellSoilType, getCropSuitability } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import {
  getColdAnomalyYieldFactor,
  getSeasonalCropPlan,
  createAgriculturalClimateReader
} from "../../../src/extensions/economy/generators/seasonalCropClimate";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getAnnualPrecipitationProxy } from "../../../src/utils/precipitationUnits";

const [input, output, depthArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const world = getWorldContext();
const crops = getGoods().filter(g => g.crop);
const base = world.options.climateVariability;
const cultivated = agriculture.getCultivatedArea();

type Best = { crop: string; suit: number; temp: number; cycles: number; cold: number; tempSuit: number };
function best(cellId: number, read: (id: number) => ReturnType<ReturnType<typeof createAgriculturalClimateReader>>): Best {
  const climate = read(cellId);
  const g = world.pack.cells.g[cellId];
  const prec = getAnnualPrecipitationProxy(world.grid.cells, g) ?? 45;
  const soil = getCellSoilType(world, cellId);
  let out: Best = { crop: "", suit: 0, temp: NaN, cycles: 0, cold: 1, tempSuit: 0 };
  for (const good of crops) {
    const suit = getCropSuitability(world, cellId, good, { climateByCell: read });
    if (suit <= out.suit && out.crop) continue;
    const plan = good.crop?.calendar ? getSeasonalCropPlan(good.crop.calendar, climate, false) : undefined;
    const temp = plan?.growingMeanTemperatureC ?? climate.monthlyMeanTemperatureC[0];
    out = {
      crop: good.name,
      suit,
      temp,
      cycles: plan?.calendar.cropCycles ?? 0,
      cold: getColdAnomalyYieldFactor(climate, plan),
      tempSuit: good.crop ? getStapleCropSuitability(good.crop, temp, prec, soil, 0) : 0
    };
  }
  return out;
}

const cells = Array.from(world.pack.cells.i).filter(c => world.pack.cells.h[c] >= 20 && (world.pack.cells.pop[c] ?? 0) > 0);
const run = (cv: unknown) => {
  world.options.climateVariability = cv as typeof base;
  // A fresh reader: the shared one is cached per year and would keep the first climate.
  const read = createAgriculturalClimateReader(world);
  return cells.map(c => best(c, read));
};
const normal = run({ ...base, start: "off" });
const cold = run({ ...base, start: "fromStart", depthC: Number(depthArg ?? 0.5), volcanicPerCentury: 0, anchorYear: world.options.year });
const coldCv = { ...base, start: "fromStart", depthC: Number(depthArg ?? 0.5), volcanicPerCentury: 0, anchorYear: world.options.year };
world.options.climateVariability = coldCv as typeof base;
const coldRead = createAgriculturalClimateReader(world);
const rows = cells.map((c, k) => ({
  cell: c,
  annualC: world.grid.cells.temp[world.pack.cells.g[c]],
  area: Math.round(cultivated[c] ?? 0),
  normal: normal[k],
  cold: cold[k],
  anomalyC: (() => {
    const a = coldRead(c).climateAnomalyC;
    return a ? Math.round((Array.from(a).reduce((s, v) => s + v, 0) / 12) * 100) / 100 : 0;
  })()
}));
writeFileSync(output, JSON.stringify({ input, depthC: Number(depthArg ?? 0.5), rows }));
process.exit(0);
