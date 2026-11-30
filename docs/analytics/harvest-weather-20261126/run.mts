/**
 * docs/plan/harvest-weather-variability.md §6.2: month by month, people, the town-weighted grain
 * price, markets in food stress, famine deaths and harvest lost unsold; each market's grain price; and
 * on the new code each market's weather harvest index (Σ normal potential × h / Σ normal potential)
 * and each State's stage. Runs unchanged on the earlier code (a worktree copy), which has no harvest
 * weather factor.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/harvest-weather-20261126/run.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { simulationContext } from "../../../src/context/simulationContext";
import * as agriculture from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketCellColumn } from "../../../src/extensions/economy/context/cellTables";
import { getSimulationYear } from "../../../src/extensions/economy/context/economyApi";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

type Row = Record<string, number>;
type Year = { month: number; year: number; marketHarvest: Record<number, number>; states: Record<number, Row>; factor: Row };
const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ rows: Row[]; prices: Record<number, number>[]; markets: Record<number, number[]>[]; flows: FlowRow[][]; years: Year[]; lastDay: number }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);

const r3 = (n: number) => Math.round(n * 1000) / 1000;
// Merchant grain shipments (grain-price-integration.md §9.3); absent on earlier code.
type FlowRow = [number, number, number, number, number, number, number];
const arbitrage = (await import("../../../src/extensions/economy/generators/grainArbitrage").catch(() => undefined)) as
  | { getGrainArbitrageFlows?: () => readonly Record<string, number>[] }
  | undefined;
/** [from, to, loaded, delivered, exporter price, importer price after, cost per unit] per shipment. */
const monthFlows = (): FlowRow[] =>
  (arbitrage?.getGrainArbitrageFlows?.() ?? []).map(f => [
    f.fromMarketId,
    f.toMarketId,
    f.loaded,
    f.delivered,
    f.exporterPrice,
    f.importerPrice,
    f.costPerUnit
  ]);
const weatherFactor = (): Float32Array | undefined =>
  (agriculture as { getHarvestWeatherFactor?: () => Float32Array }).getHarvestWeatherFactor?.();
let lastDay = run.state?.lastDay ?? simulationContext.populationLoss.simDay;

/** Per market: food produced, granary stock (all ages), harvest lost unsold, imports met. */
function ledgers(): Record<number, number[]> {
  const out: Record<number, number[]> = {};
  for (const m of getMarkets()) {
    const l = m?.foodLedger;
    if (!m?.i || !l) continue;
    const stock = l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0);
    out[m.i] = [l.foodProduced, stock, l.unsoldHarvest ?? 0, l.satisfiedImport ?? 0].map(v => Math.round(v ?? 0));
  }
  return out;
}

function sample(month: number): { row: Row; prices: Record<number, number> } {
  const { pack, populationRate = 1000, urbanization = 1 } = getWorldContext();
  const rate = Math.max(1, populationRate);
  let rural = 0;
  for (const id of pack.cells.i) if (pack.cells.h[id] >= 20) rural += Math.max(0, pack.cells.pop[id] ?? 0) * rate;
  let town = 0;
  let priceTown = 0;
  const markets = getMarkets();
  const stapleId = getGoods().find(g => g.name === "Grain" && g.tags?.includes("stapleFood"))?.i ?? -1;
  for (const burg of pack.burgs ?? []) {
    if (!burg?.i || burg.removed) continue;
    const n = Math.max(0, burg.population ?? 0) * rate * urbanization;
    town += n;
    priceTown += n * (markets[burg.market ?? -1]?.goods?.[stapleId]?.price ?? 0);
  }
  let ruralStress = 0;
  let urbanStress = 0;
  let unsold = 0;
  const prices: Record<number, number> = {};
  for (const m of markets) {
    const l = m?.foodLedger;
    if (!m?.i || !l) continue;
    if (l.ruralFoodStressQuarters > 0) ruralStress++;
    if (l.urbanFoodStressQuarters > 0) urbanStress++;
    unsold += Math.max(0, l.unsoldHarvest ?? 0);
    const price = m.goods?.[stapleId]?.price;
    if (price) prices[m.i] = r3(price);
  }
  let famine = 0;
  const loss = simulationContext.populationLoss;
  for (const bucket of loss.history) {
    if (bucket.day < lastDay) continue;
    for (const totals of Object.values(bucket.byState)) famine += totals.famine ?? 0;
  }
  lastDay = loss.simDay;
  return {
    row: {
      month,
      ruralPeople: Math.round(rural),
      townPeople: Math.round(town),
      grainPrice: town > 0 ? r3(priceTown / town) : 0,
      ruralStressMarkets: ruralStress,
      urbanStressMarkets: urbanStress,
      famineDeaths: Math.round(famine),
      unsoldHarvest: Math.round(unsold)
    },
    prices
  };
}

function year(month: number): Year {
  const world = getWorldContext();
  const c = world.pack.cells;
  const h = weatherFactor();
  const potential = agriculture.getFoodPotential();
  const column = getMarketCellColumn();
  const sums = new Map<number, [number, number]>();
  const values: number[] = [];
  for (const i of c.i) {
    if (c.h[i] < 20 || !(potential[i] > 0)) continue;
    const f = h && h.length === c.i.length ? h[i] : 1;
    values.push(f);
    const s = sums.get(column[i]) ?? [0, 0];
    s[0] += potential[i] * f;
    s[1] += potential[i];
    sums.set(column[i], s);
  }
  const marketHarvest: Record<number, number> = {};
  for (const [m, [a, b]] of sums) if (m && b > 0) marketHarvest[m] = r3(a / b);
  const states: Record<number, Row> = {};
  for (const s of world.pack.states ?? []) {
    if (!s?.i || s.removed) continue;
    states[s.i] = {
      shortfall: s.droughtSeverity ?? 0,
      stage: ["calm", "watch", "active", "severe", "recovering"].indexOf(s.droughtStage ?? "calm"),
      relief: s.lastDisasterRelief ?? 0
    };
  }
  values.sort((a, b) => a - b);
  const q = (p: number) => (values.length ? r3(values[Math.min(values.length - 1, Math.floor(p * values.length))]) : 0);
  return {
    month,
    year: getSimulationYear(),
    marketHarvest,
    states,
    factor: { p05: q(0.05), p25: q(0.25), median: q(0.5), p75: q(0.75), p95: q(0.95) }
  };
}

const first = sample(0);
const rows: Row[] = run.state?.rows ?? [first.row];
const prices: Record<number, number>[] = run.state?.prices ?? [first.prices];
const markets: Record<number, number[]>[] = run.state?.markets ?? [ledgers()];
const years: Year[] = run.state?.years ?? [];
const flows: FlowRow[][] = run.state?.flows ?? [[]];
for (let month = run.nextMonth; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const s = sample(month);
  rows.push(s.row);
  prices.push(s.prices);
  markets.push(ledgers());
  flows.push(monthFlows());
  // The weather is drawn once a simulation year; record it in the first month of each new year.
  if (years[years.length - 1]?.year !== getSimulationYear()) years.push(year(month));
  const r = s.row;
  console.log(
    `month ${month} flows ${flows[flows.length - 1].length} rural ${r.ruralPeople} town ${r.townPeople} price ${r.grainPrice} stress ${r.ruralStressMarkets}/${r.urbanStressMarkets} famine ${r.famineDeaths}`
  );
  await run.save(host, month, { rows, prices, markets, flows, years, lastDay });
}
writeFileSync(output, JSON.stringify({ input, rows, prices, markets, flows, years }));
process.exit(0);
