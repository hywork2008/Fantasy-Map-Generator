/**
 * How hard the drought rule (climateDisasters.ts) cuts each State's harvest over the long run
 * (docs/analytics/drought-20261126.md): each State's aridity from its land cells, then 2,000 years of
 * the same anomaly walk, stage machine and yield damage, without relief. Also prints the stage the
 * loaded map actually holds. `meanYieldCutNoWatch` is the same with no loss in the watch stage.
 *
 *   npx tsx docs/analytics/drought-20261126/states.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import {
  getCultivatedArea,
  getIrrigationDevelopment,
  getYieldPerArea
} from "../../../src/extensions/economy/context/agriculture";
import {
  DROUGHT_IRRIGATION_YIELD_MITIGATION,
  DROUGHT_YIELD_DAMAGE_SEVERITY
} from "../../../src/extensions/economy/generators/agriculturalLandUse";
import {
  advanceDisasterStage,
  climateFoodStressForStage,
  computeDroughtSeverity,
  computeStateAridity,
  type DisasterStage,
  rollClimateAnomaly
} from "../../../src/extensions/economy/generators/climateDisasters";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const YEARS = 2000;
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const world = getWorldContext();
const c = world.pack.cells;
const rate = world.populationRate ?? 1000;
const irrigation = getIrrigationDevelopment();
const ha = getCultivatedArea();
const y = getYieldPerArea();

// Deterministic normal draws (Box-Muller on a small LCG), clamped and rounded as rng.gauss does.
let seed = 12345;
const uniform = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) + 0.5) / 2147483648;
const rng = {
  gauss(mean: number, sd: number, min: number, max: number, round: number) {
    const z = Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
    const v = Math.min(max, Math.max(min, mean + z * sd));
    const f = 10 ** round;
    return Math.round(v * f) / f;
  }
};

type Acc = { prec: number; temp: number; irr: number; n: number; people: number; harvest: number; dryHarvest: number };
const acc = new Map<number, Acc>();
for (const i of c.i) {
  if (c.h[i] < 20 || !c.state?.[i]) continue;
  const g = c.g?.[i] ?? i;
  const a = acc.get(c.state[i]) ?? { prec: 0, temp: 0, irr: 0, n: 0, people: 0, harvest: 0, dryHarvest: 0 };
  const prec = world.grid.cells.prec?.[g] ?? 45;
  a.prec += prec;
  a.temp += world.grid.cells.temp?.[g] ?? 12;
  a.irr += irrigation[i] ?? 0;
  a.n++;
  a.people += (c.pop[i] ?? 0) * rate;
  a.harvest += (ha[i] ?? 0) * (y[i] ?? 0);
  if (prec < 5) a.dryHarvest += (ha[i] ?? 0) * (y[i] ?? 0);
  acc.set(c.state[i], a);
}

const rows: Record<string, unknown>[] = [];
let harvestAll = 0;
let lostAll = 0;
let lostNoWatch = 0;
for (const state of world.pack.states ?? []) {
  const a = state?.i && !state.removed ? acc.get(state.i) : undefined;
  if (!a) continue;
  const avgPrec = a.prec / a.n;
  const avgTemp = a.temp / a.n;
  const avgIrr = a.irr / a.n;
  const aridity = computeStateAridity(avgPrec, avgTemp);
  let anomaly = 0;
  let stage: DisasterStage = "calm";
  let years = 0;
  const count: Record<string, number> = { calm: 0, watch: 0, active: 0, severe: 0, recovering: 0 };
  let damage = 0;
  let damageNoWatch = 0;
  let badYears = 0;
  for (let t = 0; t < YEARS + 50; t++) {
    anomaly = rollClimateAnomaly(anomaly, rng, 1);
    const severity = computeDroughtSeverity(aridity, anomaly, avgIrr);
    stage = advanceDisasterStage(stage, severity, years);
    years = stage === "active" || stage === "severe" ? years + 1 : 0;
    if (t < 50) continue;
    count[stage]++;
    const stress = climateFoodStressForStage(stage, severity);
    const cut = stress * (1 - avgIrr * DROUGHT_IRRIGATION_YIELD_MITIGATION) * DROUGHT_YIELD_DAMAGE_SEVERITY;
    damage += cut;
    if (stage !== "watch") damageNoWatch += cut;
    if (cut >= 0.2) badYears++;
  }
  const meanCut = damage / YEARS;
  harvestAll += a.harvest;
  lostAll += a.harvest * meanCut;
  lostNoWatch += (a.harvest * damageNoWatch) / YEARS;
  rows.push({
    state: state.i,
    people: Math.round(a.people),
    precMm: Math.round(avgPrec * 100),
    tempC: +avgTemp.toFixed(1),
    dryHarvestShare: +(a.dryHarvest / Math.max(1, a.harvest)).toFixed(2),
    aridity: +aridity.toFixed(2),
    yearsShare: Object.fromEntries(Object.entries(count).map(([k, v]) => [k, +(v / YEARS).toFixed(2)])),
    meanYieldCut: +meanCut.toFixed(3),
    meanYieldCutNoWatch: +(damageNoWatch / YEARS).toFixed(3),
    yearsCut20: +(badYears / YEARS).toFixed(3),
    nowStage: state.droughtStage ?? "calm",
    nowSeverity: state.droughtSeverity ?? 0,
    nowStress: state.climateFoodStress ?? 0
  });
}
rows.sort((p, q) => (q.meanYieldCut as number) - (p.meanYieldCut as number));
console.log(JSON.stringify({ harvestWeightedMeanCut: +(lostAll / harvestAll).toFixed(3),
    harvestWeightedMeanCutNoWatch: +(lostNoWatch / harvestAll).toFixed(3), states: rows }));
