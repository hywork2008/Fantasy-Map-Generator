/**
 * Salt and iron price probe (docs/analytics/salt-iron-price-20261120.md): why salt and iron ingots sell at
 * 2.5-3.7 times their value. Every month: every flow of Salt, Iron Ingot, Iron Ore and Tools in units by
 * direction and category; the state salt ledgers; saltworks and the limits on their output, iron mines and smelters. Every 6 months,
 * per market: stock, price, price demand (rawGoodDemand), the salt reference and landed cost.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/salt-iron-price-20261120/probe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getSaltworks, getSmelterOperations, getStateSaltLedgers } from "../../../src/extensions/economy/context/industry";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getMarketPriceLevel, getMoneyPriceLevelForMarket } from "../../../src/extensions/economy/generators/currencySufficiency";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const TRACKED = ["Salt", "Iron Ingot", "Iron Ore", "Tools"];
const goods = getGoods();
const idOf = new Map(goods.map(g => [g.name, g.i]));
const nameOf = new Map(goods.map(g => [g.i, g.name]));
let flows: Record<string, number> = {};
setGoodFlowObserver(flow => {
  const name = nameOf.get(flow.goodId);
  if (!name || !TRACKED.includes(name) || !(flow.units > 0)) return;
  const key = `${name}|${flow.direction === "source" ? "+" : "-"}${flow.category}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
});

const sum = <T>(rows: T[], f: (r: T) => number | undefined) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
const snaps: unknown[] = [];
for (let month = 1; month <= months; month++) {
  flows = {};
  await advanceWorld(host, { months: 1 });
  const ledgers = getStateSaltLedgers();
  const salt = Object.fromEntries(
    ["population", "monthlyProvisionBags", "monthlyHouseholdDemandBags", "monthlyOutputBags", "monthlyDispatchedBags", "monthlyDeliveredBags",
      "monthlyImportedBags", "monthlyExportedBags", "monthlyUnmetHouseholdBags", "monthlyLivestockDemandBags", "monthlyLivestockSuppliedBags",
      "monthlyUnmetLivestockBags", "monthlyLivestockTotalRequirementBags", "monthlyProcessingForecastBags", "monthlyHouseholdPaid", "monthlyLivestockPaid"]
      .map(k => [k, sum(ledgers, l => (l as unknown as Record<string, number>)[k])])
  );
  const works = getSaltworks();
  const saltworks = { n: works.length, annualCapacityBags: sum(works, w => w.annualCapacityBags), monthlyOutputBags: sum(works, w => w.monthlyOutputBags),
    monthlyCapacityBags: sum(works, w => w.monthlyCapacityBags), monthlyFuelWoodUnits: sum(works, w => w.monthlyFuelWoodUnits) };
  // What held summer output below capacity (saltworks monthlyLimitBags), by production method.
  const limits: Record<string, Record<string, number>> = {};
  for (const w of works) {
    const row = (limits[w.productionMethod ?? "unknown"] ??= { n: 0, monthCapacity: 0, output: 0 });
    row.n++;
    row.monthCapacity += w.monthlyCapacityBags ?? 0;
    row.output += w.monthlyOutputBags ?? 0;
    for (const [k, v] of Object.entries(w.monthlyLimitBags ?? {})) row[k] = (row[k] ?? 0) + v;
  }
  const mines = getMineOperations().filter(m => m.active);
  const smelters = getSmelterOperations().filter(s => s.active);
  const industry = { mines: mines.length, ironMines: mines.filter(m => (m.annualOutputTons as Record<string, number>).iron > 0).length,
    mineAnnualIronTons: sum(mines, m => (m.annualOutputTons as Record<string, number>).iron), mineWorkers: sum(mines, m => m.workers),
    smelters: smelters.length, smelterAnnualCapacityTons: sum(smelters, s => s.annualCapacityTons), smelterWorkers: sum(smelters, s => s.workers) };
  const snap: Record<string, unknown> = { month, flows, salt, saltworks, limits, industry };
  if (month % 6 === 0) {
    const markets: unknown[] = [];
    for (const m of getMarkets()) {
      if (!m?.goods) continue;
      const row: Record<string, unknown> = { i: m.i, level: getMarketPriceLevel(m), money: getMoneyPriceLevelForMarket(m), saltLandedUnitCost: m.saltLandedUnitCost };
      for (const name of TRACKED) {
        const id = idOf.get(name)!;
        const g = m.goods[id];
        row[name] = { stock: g?.stock ?? 0, price: g?.price ?? 0, demand: m.rawGoodDemand?.[id] };
      }
      markets.push(row);
    }
    snap.markets = markets;
    snap.values = Object.fromEntries(TRACKED.map(n => [n, goods.find(g => g.name === n)?.value]));
  }
  snaps.push(snap);
  console.log(`month ${month}`);
}
writeFileSync(output, JSON.stringify({ snaps }));
