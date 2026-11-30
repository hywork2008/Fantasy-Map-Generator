/**
 * Town money by town size and by market (docs/plan/economy-calibration-standard.md §4 item 4): every change in
 * the town households' cash and the town treasuries, attributed to the innermost tick step (as
 * createMoneyFlowRecorder), summed by town size band and by market; the market treasuries by market and step;
 * and at each month's end every town's people, market, cash and treasury and every market's balance,
 * payable and escrow; the farm families' rural purse by market and step; and each market's town budget and the
 * part the goods from stock took of it.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/town-money-20261122/bands.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getBurgMarketLedgers, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ snaps: unknown[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
const world = getWorldContext();
const rate = world.populationRate ?? 1000;
const urbanization = world.urbanization ?? 1;

const BANDS = [1000, 3000, 10000, Infinity];
const people = (b: { population?: number }) => (b.population ?? 0) * rate * urbanization;
const bandOf = (n: number) => BANDS.findIndex(edge => n < edge);

type Stock = { wallet: Map<number, number>; treasury: Map<number, number>; market: Map<number, number>; rural: Map<number, number> };
function read(): Stock {
  const wallet = new Map<number, number>();
  for (const l of getBurgMarketLedgers()) wallet.set(l.burgId, l.householdWealth ?? 0);
  const treasury = new Map<number, number>();
  for (const b of world.pack.burgs) if (b?.i && !b.removed) treasury.set(b.i, b.treasury ?? 0);
  const market = new Map<number, number>();
  for (const m of getMarkets()) if (m) market.set(m.i, (m.marketTreasury?.balance ?? 0) + (m.marketTreasury?.tradeEscrow ?? 0));
  const rural = new Map<number, number>();
  for (const m of getMarkets()) if (m) rural.set(m.i, m.foodLedger?.ruralHouseholdWealth ?? 0);
  return { wallet, treasury, market, rural };
}
const burgInfo = () => {
  const out = new Map<number, { band: number; market: number }>();
  for (const b of world.pack.burgs) if (b?.i && !b.removed) out.set(b.i, { band: bandOf(people(b)), market: b.market ?? 0 });
  return out;
};

// step -> key -> amount. Keys: `w:b<band>`, `t:b<band>`, `w:m<market>`, `t:m<market>`, `m:m<market>`, `r:m<market>`.
// townBudget: each market's farm-family town budget this month and what the goods from stock took of it, read
// as the town spending step starts (householdWealth.ts takeRuralTownBudgetLeft clears both).
let townBudget: Record<number, [number, number]> = {};
let flows = new Map<string, Record<string, number>>();
let info = burgInfo();
let last = read();
const stack: string[] = [];
function attribute(label: string) {
  const now = read();
  let row = flows.get(label);
  const add = (key: string, d: number) => {
    if (Math.abs(d) < 1e-9) return;
    row ??= {};
    row[key] = (row[key] ?? 0) + d;
  };
  for (const kind of ["wallet", "treasury"] as const) {
    const k = kind === "wallet" ? "w" : "t";
    for (const [id, v] of now[kind]) {
      const d = v - (last[kind].get(id) ?? 0);
      if (Math.abs(d) < 1e-9) continue;
      const b = info.get(id);
      add(`${k}:b${b?.band ?? -1}`, d);
      add(`${k}:m${b?.market ?? 0}`, d);
    }
  }
  for (const [id, v] of now.market) add(`m:m${id}`, v - (last.market.get(id) ?? 0));
  for (const [id, v] of now.rural) add(`r:m${id}`, v - (last.rural.get(id) ?? 0));
  if (row) flows.set(label, row);
  last = now;
}
setTickStepObserver({
  enter(label: string) {
    attribute(stack.at(-1) ?? "(other)");
    if (label === "production:ruralSpending")
      for (const m of getMarkets())
        if (m?.foodLedger) townBudget[m.i] = [m.foodLedger.ruralTownBudget ?? NaN, m.foodLedger.ruralTownGoodsPaid ?? 0];
    stack.push(label);
  },
  exit(label: string) {
    attribute(label);
    stack.pop();
  }
});

const snaps: unknown[] = run.state?.snaps ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  info = burgInfo();
  await advanceWorld(host, { months: 1 });
  attribute("(other)");
  const round = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  const steps = Object.fromEntries([...flows].map(([step, row]) => [step, round(row)]));
  flows = new Map();
  const ledgers = new Map(getBurgMarketLedgers().map(l => [l.burgId, l.householdWealth ?? 0]));
  const burgs = world.pack.burgs
    .filter(b => b?.i && !b.removed)
    .map(b => ({ i: b.i, market: b.market ?? 0, people: Math.round(people(b)), wallet: Math.round((ledgers.get(b.i) ?? 0) * 100) / 100, treasury: Math.round((b.treasury ?? 0) * 100) / 100 }));
  const markets = getMarkets()
    .filter(Boolean)
    .map(m => ({ i: m.i, balance: m.marketTreasury?.balance ?? 0, escrow: m.marketTreasury?.tradeEscrow ?? 0, payable: m.marketTreasury?.ruralGrainPayable ?? 0, rural: m.foodLedger?.ruralHouseholdWealth ?? 0 }));
  snaps.push({ month, steps, burgs, markets, townBudget });
  townBudget = {};
  console.log("month", month);
  await run.save(host, month, { snaps });
}
writeFileSync(output, JSON.stringify({ input, bands: BANDS.map(String), snaps }));
run.finish();
