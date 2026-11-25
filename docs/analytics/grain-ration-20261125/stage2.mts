/**
 * Stage 2 of docs/plan/grain-ration-1300.md (docs/analytics/grain-ration-20261125.md): the grain probe
 * of grain-surplus-20261125 plus hunger (markets in food stress), people and the grain price. The
 * settings go in before the world is prepared, so the fields are sized for the chosen ration. The
 * earlier ration was compared through a temporary switch, removed after this measurement.
 *
 *   FMG_SETTINGS='{"townGrainDietShare":0.75}' npx tsx docs/analytics/grain-ration-20261125/stage2.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { getRuralHouseholdFoodStock } from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

type Row = Record<string, number>;
const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 24);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ rows: Row[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);

const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const value of values) total += Number.isFinite(value) ? value : 0;
  return Math.round(total * 100) / 100;
};

function people(): Row {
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
    const market = markets[burg.market ?? -1];
    priceTown += n * (market?.goods?.[stapleId]?.price ?? 0);
  }
  let ruralStress = 0;
  let urbanStress = 0;
  let ruralSevere = 0;
  let urbanSevere = 0;
  for (const m of markets) {
    const l = m?.foodLedger;
    if (!l) continue;
    if (l.ruralFoodStressQuarters > 0) ruralStress++;
    if (l.urbanFoodStressQuarters > 0) urbanStress++;
    if ((l.ruralSevereDeficitQuarters ?? 0) > 0) ruralSevere++;
    if ((l.urbanSevereDeficitQuarters ?? 0) > 0) urbanSevere++;
  }
  return {
    ruralPeople: Math.round(rural),
    townPeople: Math.round(town),
    grainPrice: town > 0 ? Math.round((priceTown / town) * 1000) / 1000 : 0,
    ruralStressMarkets: ruralStress,
    urbanStressMarkets: urbanStress,
    ruralSevereMarkets: ruralSevere,
    urbanSevereMarkets: urbanSevere
  };
}

function snapshot(month: number): Row {
  const ledgers = getMarkets()
    .map(m => m?.foodLedger)
    .filter(l => l !== undefined);
  const inventories = ledgers.flatMap(l => Object.values(l.stapleCropInventories ?? {}));
  const year = (values: number[] | undefined) => sum((values ?? []).map(v => Math.max(0, v)));
  return {
    month,
    bought: sum(ledgers.map(l => l.foodProduced)),
    unsold: sum(ledgers.map(l => l.unsoldHarvest ?? 0)),
    spoiled: sum(ledgers.map(l => l.storageSpoiled ?? 0)),
    age0: sum(inventories.map(i => i.age0)),
    age1: sum(inventories.map(i => i.age1)),
    age2: sum(inventories.map(i => i.age2)),
    age3: sum(inventories.map(i => i.age3 ?? 0)),
    overflow: sum(inventories.map(i => i.overflow)),
    exportable: sum(ledgers.map(l => l.exportable)),
    exportReserve: sum(ledgers.map(l => l.exportReserve ?? 0)),
    urbanNeed: sum(ledgers.map(l => l.urbanNeed)),
    brewingYear: sum(ledgers.map(l => l.brewingGrainDemand ?? 0)),
    outflowYear: sum(ledgers.map(l => year(l.outflowByMonth))),
    offeredYear: sum(ledgers.map(l => year(l.offeredIntakeByMonth))),
    larders: sum(getRuralHouseholdFoodStock()),
    ...people()
  };
}

const rows: Row[] = run.state?.rows ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  rows.push(snapshot(month));
  const r = rows[rows.length - 1];
  console.log(
    `month ${month} bought ${r.bought} spoiled ${r.spoiled} overflow ${r.overflow} stock ${r.age0 + r.age1 + r.age2 + r.age3} rural ${r.ruralPeople} town ${r.townPeople} price ${r.grainPrice} stress ${r.ruralStressMarkets}/${r.urbanStressMarkets} severe ${r.ruralSevereMarkets}/${r.urbanSevereMarkets}`
  );
  await run.save(host, month, { rows });
}
writeFileSync(output, JSON.stringify({ input, rows, world: getGoodsAnnualBalance() }));
