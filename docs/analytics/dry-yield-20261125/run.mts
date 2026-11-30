/**
 * 24-month check of docs/plan/dry-side-crop-yield.md §7 step 5: people, the grain price and food
 * stress each month (as grain-ration-20261125 stage 2), and at months 0, 12 and 24 the rural fields by
 * rain band: people, adults, field adults, sown hectares and harvest. Run on the earlier code (a
 * worktree copy) and on the new code with the same map; nothing old is kept as a setting.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/dry-yield-20261125/run.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import {
  getCultivatedArea,
  getFarmLaborRequired,
  getYieldPerArea
} from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

type Row = Record<string, number>;
type Bands = Record<string, Row>;
const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 24);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ rows: Row[]; bands: Record<number, Bands> }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);

const r2 = (n: number) => Math.round(n * 100) / 100;

function people(month: number): Row {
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
  for (const m of markets) {
    const l = m?.foodLedger;
    if (!l) continue;
    if (l.ruralFoodStressQuarters > 0) ruralStress++;
    if (l.urbanFoodStressQuarters > 0) urbanStress++;
  }
  return {
    month,
    ruralPeople: Math.round(rural),
    townPeople: Math.round(town),
    grainPrice: town > 0 ? Math.round((priceTown / town) * 1000) / 1000 : 0,
    ruralStressMarkets: ruralStress,
    urbanStressMarkets: urbanStress
  };
}

/** Rain bands on the stored integer proxy; the measurement map predates the 50 mm flag. */
function bands(): Bands {
  const world = getWorldContext();
  const c = world.pack.cells;
  const rate = world.populationRate ?? 1000;
  const ha = getCultivatedArea();
  const y = getYieldPerArea();
  const lab = getFarmLaborRequired();
  const out: Bands = {};
  for (const i of c.i) {
    if (c.h[i] < 20 || !(ha[i] > 0)) continue;
    const prec = world.grid?.cells.prec?.[c.g?.[i] ?? i] ?? 0;
    const key = prec < 3 ? "<300" : prec < 4 ? "300s" : prec < 5 ? "400s" : prec < 8 ? "500-700s" : "800+";
    const b = (out[key] ??= { cells: 0, people: 0, adults: 0, fieldAdults: 0, ha: 0, harvestKg: 0 });
    b.cells++;
    b.people += (c.pop[i] ?? 0) * rate;
    b.adults += ((c.maleAdults?.[i] ?? 0) + (c.femaleAdults?.[i] ?? 0)) * rate;
    b.fieldAdults += (lab[i] ?? 0) * rate;
    b.ha += ha[i];
    b.harvestKg += ha[i] * (y[i] ?? 0);
  }
  for (const b of Object.values(out)) for (const k of Object.keys(b)) b[k] = r2(b[k]);
  return out;
}

const rows: Row[] = run.state?.rows ?? [people(0)];
const bandsByMonth: Record<number, Bands> = run.state?.bands ?? { 0: bands() };
for (let month = run.nextMonth; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  rows.push(people(month));
  if (month % 12 === 0) bandsByMonth[month] = bands();
  const r = rows[rows.length - 1];
  console.log(
    `month ${month} rural ${r.ruralPeople} town ${r.townPeople} price ${r.grainPrice} stress ${r.ruralStressMarkets}/${r.urbanStressMarkets}`
  );
  await run.save(host, month, { rows, bands: bandsByMonth });
}
writeFileSync(output, JSON.stringify({ input, rows, bands: bandsByMonth }));
