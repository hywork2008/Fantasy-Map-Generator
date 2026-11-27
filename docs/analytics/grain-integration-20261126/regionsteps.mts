/**
 * Money of each Market's region by simulation step (grain-integration-20261126.md §15): for every
 * Market, the change of its farm households, its merchants' cash and trade capital, its towns'
 * households and its towns' treasuries inside every measured tick step (tickProfiler.ts), net of
 * nested steps, summed per year. Holders outside a region (guilds, people, States) are kept as one
 * "world" row. Same loop as money-flow-20261114/holdersteps.mts. Settings from FMG_SETTINGS.
 *
 *   npx tsx docs/analytics/grain-integration-20261126/regionsteps.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getSimulationCharacters as getCharacters } from "../../../src/extensions/characters/charactersContext";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGuildKnowledgeStocks } from "../../../src/extensions/economy/context/knowledge";
import { getBurgMarketLedgers, getMarkets } from "../../../src/extensions/economy/context/trade";
import { personalCashTotal, readPersonalCash } from "../../../src/extensions/economy/generators/personalCash";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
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
const { pack } = getWorldContext();
const HOLDERS = ["rural", "marketCash", "tradeCapital", "town", "burg"] as const;
const H = HOLDERS.length;
const marketIds = getMarkets()
  .filter(m => m?.i)
  .map(m => m.i);
const slot = new Map(marketIds.map((id, k) => [id, k]));
const WORLD = marketIds.length; // guilds + people + States
const SIZE = (WORLD + 1) * H;

function holders(): Float64Array {
  const out = new Float64Array(SIZE);
  for (const m of getMarkets()) {
    const k = slot.get(m?.i);
    if (k === undefined) continue;
    out[k * H] += m.foodLedger?.ruralHouseholdWealth ?? 0;
    out[k * H + 1] += m.marketTreasury?.balance ?? 0;
    out[k * H + 2] += m.marketTreasury?.tradeWorkingCapital ?? 0;
  }
  const burgMarket = new Map<number, number>();
  for (const b of pack.burgs ?? []) {
    if (!b?.i || b.removed) continue;
    const k = slot.get(b.market ?? -1);
    if (k === undefined) continue;
    burgMarket.set(b.i, k);
    out[k * H + 4] += b.treasury ?? 0;
  }
  for (const l of getBurgMarketLedgers()) {
    const k = burgMarket.get(l.burgId);
    if (k !== undefined) out[k * H + 3] += l.householdWealth ?? 0;
  }
  let state = 0;
  for (const s of pack.states ?? []) if (s?.i && !s.removed) state += s.treasury ?? 0;
  out[WORLD * H] = getGuildKnowledgeStocks().reduce((sum, g) => sum + (g.treasury ?? 0), 0);
  out[WORLD * H + 1] = readPersonalCash()
    ? personalCashTotal()
    : getCharacters().reduce((sum, c) => sum + (c?.wealth ?? 0), 0);
  out[WORLD * H + 2] = state;
  return out;
}

let bySteps: Record<string, Float64Array> = {};
const stack: { start: Float64Array; children: Float64Array }[] = [];
setTickStepObserver({
  enter() {
    stack.push({ start: holders(), children: new Float64Array(SIZE) });
  },
  exit(label) {
    const frame = stack.pop();
    if (!frame) return;
    const now = holders();
    const row = (bySteps[label] ??= new Float64Array(SIZE));
    const parent = stack[stack.length - 1];
    for (let i = 0; i < SIZE; i++) {
      const delta = now[i] - frame.start[i];
      row[i] += delta - frame.children[i];
      if (parent) parent.children[i] += delta;
    }
  }
});

const r1 = (v: number) => Math.round(v * 10) / 10;
const years: { year: number; start: number[]; end: number[]; steps: Record<string, number[]>; outside: number[] }[] = [];
let yearSteps: Record<string, Float64Array> = {};
let yearOutside = new Float64Array(SIZE);
let yearStart = holders();
for (let month = 1; month <= months; month++) {
  bySteps = {};
  const before = holders();
  await advanceWorld(host, { months: 1 });
  const after = holders();
  for (const [label, row] of Object.entries(bySteps)) {
    const acc = (yearSteps[label] ??= new Float64Array(SIZE));
    for (let i = 0; i < SIZE; i++) acc[i] += row[i];
  }
  for (let i = 0; i < SIZE; i++) {
    let inSteps = 0;
    for (const row of Object.values(bySteps)) inSteps += row[i];
    yearOutside[i] += after[i] - before[i] - inSteps;
  }
  if (month % 12 === 0 || month === months) {
    years.push({
      year: Math.ceil(month / 12),
      start: Array.from(yearStart, r1),
      end: Array.from(after, r1),
      steps: Object.fromEntries(Object.entries(yearSteps).map(([k, v]) => [k, Array.from(v, r1)])),
      outside: Array.from(yearOutside, r1)
    });
    yearSteps = {};
    yearOutside = new Float64Array(SIZE);
    yearStart = after;
    writeFileSync(output, JSON.stringify({ input, settings, holders: HOLDERS, marketIds, years }));
  }
  console.log(`[regions] month ${month}`);
}
process.exit(0);
