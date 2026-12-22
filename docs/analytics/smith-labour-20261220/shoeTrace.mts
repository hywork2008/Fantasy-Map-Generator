// Copied from horseshoe-shortfall-20261220 for docs/analytics/smith-labour-20261220.md (H6). Changed: an optional 4th
// argument, the first month recorded; every month from it on is kept (each town row carries its month).
// Copied from horseshoe-shortfall-a2-20261211 for docs/analytics/horseshoe-shortfall-20261220.md (owners buy, H1/H2).
// Why the town smiths make far fewer Horseshoes than the state's budget buys (docs/plan/arms-stockpile.md §9.4):
// each town's Horseshoes target at the start of its production, every planning and making attempt for the shoes
// (the shelves of Iron Ingot and Charcoal, the town's purse, the labour budget, what was made), and the target left.
// Wraps ProductionModule's methods; records the last month only.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> [months=3]
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { ProductionModule } from "../../../src/extensions/economy/generators/production-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "3", firstArg] = process.argv.slice(2);
const months = Number(length);
const firstRecorded = Number(firstArg ?? length);
let recordingMonth = 0;
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off", "fmg-shipyard-viability-check": "on" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const id = (name: string) => getGoods().find(g => g.name === name)!.i;
const SHOES = id("Horseshoes");
const INGOT = id("Iron Ingot");
const CHARCOAL = id("Charcoal");
const r2 = (v: number) => Math.round(v * 1000) / 1000;
const stock = (market: any, goodId: number) => r2(market?.goods?.[goodId]?.stock ?? 0);

let recording = false;
type Burg = { id: number; month: number; market: number; workforce: number; target0: number; ordered: number; left?: number; events: any[] };
const burgs: Burg[] = [];
let current: Burg | null = null;
const proto = ProductionModule.prototype as any;

const runWorkerLoop = proto.runWorkerLoop;
proto.runWorkerLoop = function (index: any, state: any) {
  const target0 = state.remainingCalibratedLots?.get(SHOES) ?? 0;
  current =
    recording && target0 > 0
      ? {
          id: state.burg.i,
          month: recordingMonth,
          market: state.market.i,
          workforce: r2(state.workforce),
          target0: r2(target0),
          ordered: r2(state.orderedCalibratedLots?.get(SHOES) ?? 0),
          events: []
        }
      : null;
  const result = runWorkerLoop.call(this, index, state);
  if (current) {
    current.left = r2(state.remainingCalibratedLots.get(SHOES) ?? 0);
    burgs.push(current);
  }
  current = null;
  return result;
};

const planGoodAction = proto.planGoodAction;
proto.planGoodAction = function (index: any, state: any, good: any, target: number, step: number, workersLeft: number, effect: any, path: boolean[], constraints?: Set<string>) {
  const top = current && good.i === SHOES && !(path ?? []).some(Boolean);
  const before = top ? new Set(constraints ?? []) : null;
  const plan = planGoodAction.call(this, index, state, good, target, step, workersLeft, effect, path, constraints);
  if (top && current)
    current.events.push({
      kind: "plan",
      units: r2(target),
      workersLeft: r2(workersLeft),
      ok: Boolean(plan),
      gain: plan ? r2(plan.projectedGain) : null,
      added: [...(constraints ?? [])].filter(c => !before!.has(c)),
      ingot: stock(state.market, INGOT),
      charcoal: stock(state.market, CHARCOAL),
      treasury: r2(state.burg.treasury ?? 0)
    });
  return plan;
};

// Every make of the smithing row's goods in a recording town, for the labour they take before the shoes.
const SMITHING = new Set(["Tools", "Arms", "Harnesses", "Horseshoes"].map(id));
const execute = proto.executeManufacture;
proto.executeManufacture = function (state: any, index: any, decision: any, laborBudget: number) {
  const mine =
    current && (decision.action.good.i === SHOES || decision.goalGoodId === SHOES || SMITHING.has(decision.action.good.i));
  const before = mine
    ? { ingot: stock(state.market, INGOT), charcoal: stock(state.market, CHARCOAL), treasury: r2(state.burg.treasury ?? 0) }
    : null;
  const result = execute.call(this, state, index, decision, laborBudget);
  if (mine && current)
    current.events.push({
      kind: "make",
      good: decision.action.good.name,
      laborBudget: r2(laborBudget),
      maxYield: r2(decision.action.maxYield),
      ...before,
      made: r2(result.yieldLots),
      laborUsed: r2(result.laborUsed)
    });
  return result;
};

for (let month = 1; month <= months; month++) {
  recording = month >= firstRecorded;
  recordingMonth = month;
  const start = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === start && days < 40);
  console.error(`[shoe-trace] month ${month}`);
}

const byMarket = new Map<number, { target: number; made: number; burgs: number; ingotEnd: number; charcoalEnd: number }>();
for (const burg of burgs) {
  const made = burg.events.filter(e => e.kind === "make" && e.good === "Horseshoes").reduce((a, e) => a + e.made, 0);
  const row = byMarket.get(burg.market) ?? { target: 0, made: 0, burgs: 0, ingotEnd: 0, charcoalEnd: 0 };
  row.target += burg.target0;
  row.made += made;
  row.burgs++;
  byMarket.set(burg.market, row);
}
for (const market of getMarkets()) {
  const row = byMarket.get(market.i);
  if (row) {
    row.ingotEnd = stock(market, INGOT);
    row.charcoalEnd = stock(market, CHARCOAL);
  }
}
writeFileSync(
  output,
  JSON.stringify({ file: input, month: months, markets: Object.fromEntries(byMarket), burgs }, null, 1)
);
