// What holds the smiths below their floor (docs/plan/iron-supply.md §25.14): each month, over the world, for each
// iron good, the labour its calibrated lots asked for (`remainingLots` × labour a lot) against the cap the metal trade's
// workers and the good's share put on it (`getCalibratedLaborBudget`), the decisions that found no materials or margin
// (`makeProductionDecision` returning nothing), and the lots made (`executeManufacture`), read by wrapping those
// private methods of the production pass.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { laborPointsForLots } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { recordProductionDiagnostic } from "../../../src/extensions/economy/generators/productionDiagnostics";
import { Production } from "../../../src/extensions/economy/generators/production-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const NAMES = new Set(["Nails", "Tools", "Cauldrons", "Horseshoes", "Arrows", "Arms"]);
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
type Row = {
  asked: number;
  budget: number;
  capped: number;
  cappedCalls: number;
  noDecision: number;
  made: number;
  calls: number;
};
let rows: Record<string, Row> = {};
const row = (name: string) => (rows[name] ??= { asked: 0, budget: 0, capped: 0, cappedCalls: 0, noDecision: 0, made: 0, calls: 0 });
const production = Production as any;

const budget = production.getCalibratedLaborBudget.bind(production);
production.getCalibratedLaborBudget = (state: any, good: any, workersLeft: number, rate: number) => {
  const result = budget(state, good, workersLeft, rate);
  if (NAMES.has(good.name)) {
    const asked = (state.remainingCalibratedLots.get(good.i) ?? 0) * laborPointsForLots(good.name, 1, rate);
    const r = row(good.name);
    r.asked += asked;
    r.budget += result;
    if (result < asked - 1e-9) {
      r.capped += asked - result;
      r.cappedCalls++;
    }
    r.calls++;
  }
  return result;
};
const decide = production.makeProductionDecision.bind(production);
let reasons: Record<string, Record<string, number>> = {};
let lacking: Record<string, Record<string, number>> = {};
production.makeProductionDecision = (...args: any[]) => {
  const goods = args[7] as { name: string }[] | undefined;
  const watched = goods?.length === 1 && NAMES.has(goods[0].name);
  if (!watched) return decide(...args);
  // The planning guard's reasons for a failed decision, read from a fresh diagnostic and copied back.
  const state = args[1];
  const kept = state.productionDiagnostics;
  state.productionDiagnostics = { rows: [], steps: 0, maxSteps: 0 };
  const decision = decide(...args);
  const fresh = state.productionDiagnostics.rows as any[];
  state.productionDiagnostics = kept;
  for (const r of fresh)
    recordProductionDiagnostic(kept, r.stage, r.goodId, r.constraints, undefined, r.count);
  if (!decision) {
    const name = goods![0].name;
    row(name).noDecision++;
    const key = fresh.map(r => `${r.stage}:${r.constraints.join("+")}`).join(",") || "none";
    const byReason = (reasons[name] ??= {});
    byReason[key] = (byReason[key] ?? 0) + 1;
    // The inputs the town had none of, in its stores or its market.
    const good = goods![0] as any;
    const market = state.market;
    const empty = new Set<string>();
    for (const recipe of good.recipes ?? [])
      for (const id of Object.keys(recipe)) {
        const have = (state.inventory[Number(id)] || 0) + (market?.goods?.[Number(id)]?.stock || 0);
        if (have < 1e-3) empty.add(getGoods().find(g => g.i === Number(id))?.name ?? id);
      }
    const missing = (lacking[name] ??= {});
    const label = [...empty].sort().join("+") || "none";
    missing[label] = (missing[label] ?? 0) + 1;
  }
  return decision;
};
const execute = production.executeManufacture.bind(production);
production.executeManufacture = (state: any, index: any, decision: any, laborBudget: number) => {
  const result = execute(state, index, decision, laborBudget);
  const name = decision?.action?.good?.name;
  if (NAMES.has(name)) row(name).made += result.yieldLots ?? 0;
  return result;
};

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const rate = Math.max(1, getWorldContext().populationRate ?? 1000);
  const out = Object.fromEntries(
    Object.entries(rows).map(([name, r]) => [
      name,
      {
        ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v, 3)])),
        laborPerLot: round(laborPointsForLots(name, 1, rate), 5),
        reasons: reasons[name] ?? {},
        lacking: lacking[name] ?? {}
      }
    ])
  );
  appendFileSync(output, `${JSON.stringify({ month, days, goods: out })}\n`);
  console.error(`[smith] month ${month}`);
  rows = {};
  reasons = {};
  lacking = {};
}
