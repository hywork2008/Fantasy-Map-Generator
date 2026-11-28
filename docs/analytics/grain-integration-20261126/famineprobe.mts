/**
 * Where famine deaths fall, merchant grain on vs off (grain-integration-20261126.md §16). Each month:
 * famine deaths per State (populationLoss), and per town its population points, its food security
 * (burg.foodSecurity, written by the Food Ledger at quarter ends) and its carrying capacities; per
 * Market its town grain need, what towns got, the gaps for want of money and for want of grain,
 * the towns' relief, granary, price, town households' and treasuries' money, and farms' money.
 * The demography step's two town famine paths (ledger famine below foodSecurity 0.85, and
 * overcrowding above effectiveCapacity) are estimated from these afterwards (famineprobe.py).
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/grain-integration-20261126/famineprobe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { simulationContext } from "../../../src/context/simulationContext";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getBurgMarketLedgers, getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);

const r2 = (n: number) => Math.round((n ?? 0) * 100) / 100;
const { populationRate = 1, urbanization = 1 } = getWorldContext();
const stapleId = getGoods().find(g => g.tags?.includes("stapleFood"))?.i ?? -1;
let lastDay = simulationContext.populationLoss.simDay;

function sample() {
  const { pack } = getWorldContext();
  const famineByState: Record<number, number> = {};
  for (const bucket of simulationContext.populationLoss.history) {
    if (bucket.day < lastDay) continue;
    for (const [s, t] of Object.entries(bucket.byState))
      famineByState[Number(s)] = r2((famineByState[Number(s)] ?? 0) + ((t as { famine?: number }).famine ?? 0));
  }
  lastDay = simulationContext.populationLoss.simDay;
  const wealth = new Map(getBurgMarketLedgers().map(l => [l.burgId, l.householdWealth ?? 0]));
  /** [burg, market, state, population points, foodSecurity, capacity, effectiveCapacity, household money, treasury] */
  const burgs: number[][] = [];
  for (const b of pack.burgs ?? []) {
    if (!b?.i || b.removed || !b.population || !b.demographics) continue;
    burgs.push([
      b.i,
      b.market ?? 0,
      b.state ?? 0,
      r2(b.population),
      typeof b.foodSecurity === "number" ? b.foodSecurity : 1,
      r2(b.demographics.capacity ?? 0),
      r2(b.demographics.effectiveCapacity ?? b.demographics.capacity ?? 0),
      r2(wealth.get(b.i) ?? 0),
      r2(b.treasury ?? 0)
    ]);
  }
  /** [urbanNeed, urbanSupplied, urbanBudgetGap, urbanStockGap, townRelief, granary, price, farms' money, severe quarters, rural need, rural supplied, church alms, consigned units, paid to consigning merchants, unpaid share, towns' unpaid share] */
  const markets: Record<number, number[]> = {};
  for (const m of getMarkets()) {
    const l = m?.foodLedger;
    if (!m?.i || !l) continue;
    const c = l.monthlyConsumption;
    const stock = l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0);
    markets[m.i] = [
      c?.urbanNeed ?? 0,
      c?.urbanSupplied ?? 0,
      c?.urbanBudgetGap ?? 0,
      c?.urbanStockGap ?? 0,
      c?.townRelief ?? 0,
      stock,
      m.goods?.[stapleId]?.price ?? 0,
      l.ruralHouseholdWealth ?? 0,
      l.urbanSevereDeficitQuarters ?? 0,
      c?.ruralNeed ?? 0,
      c?.ruralSupplied ?? 0,
      c?.churchAlms ?? 0,
      Object.values(l.consignedGrain ?? {}).reduce((sum, v) => sum + v, 0),
      l.consignedGrainPaid ?? 0,
      l.unpaidGrainShare ?? 0,
      l.urbanUnpaidGrainShare ?? 0
    ].map(r2);
  }
  return { famineByState, burgs, markets };
}

const snapshots = [{ month: 0, ...sample() }];
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  snapshots.push({ month, ...sample() });
  const famine = Object.values(snapshots[snapshots.length - 1].famineByState).reduce((a, b) => a + b, 0);
  console.log(`[famine] month ${month} famine ${Math.round(famine)}`);
  writeFileSync(output, JSON.stringify({ input, settings, populationRate, urbanization, snapshots }));
}
process.exit(0);
