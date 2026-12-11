// Wall-clock profile of Advance Time on a loaded map: per month wall time, and per tick-step label the
// inclusive and self time (nested measureTickStep labels), via the tick-step observer.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> <months>
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
let t0 = performance.now();
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const loadMs = performance.now() - t0;
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on"
};
setMarketSettings({ harvestVariability: 0 });

type Entry = { calls: number; incl: number; self: number; max: number };
const entries = new Map<string, Entry>();
const monthEntries: Array<Map<string, number>> = [];
let current = new Map<string, number>();
const stack: Array<{ label: string; start: number; child: number }> = [];
setTickStepObserver({
  enter(label) {
    stack.push({ label, start: performance.now(), child: 0 });
  },
  exit(label) {
    const frame = stack.pop()!;
    if (frame.label !== label) throw new Error(`mismatched ${frame.label} / ${label}`);
    const incl = performance.now() - frame.start;
    const self = incl - frame.child;
    if (stack.length) stack[stack.length - 1].child += incl;
    // Recursive labels: count only the outermost for inclusive time.
    const nested = stack.some(f => f.label === label);
    const e = entries.get(label) ?? { calls: 0, incl: 0, self: 0, max: 0 };
    e.calls++;
    if (!nested) e.incl += incl;
    e.self += self;
    e.max = Math.max(e.max, incl);
    entries.set(label, e);
    current.set(label, (current.get(label) ?? 0) + self);
  }
});

const sim = host.simulation as any;
const monthly: Array<{ month: number; wallMs: number; days: number; untrackedMs: number }> = [];
const runStart = performance.now();
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  t0 = performance.now();
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const wallMs = performance.now() - t0;
  const tracked = [...current.values()].reduce((a, b) => a + b, 0);
  monthly.push({ month, wallMs: Math.round(wallMs), days, untrackedMs: Math.round(wallMs - tracked) });
  monthEntries.push(current);
  current = new Map();
  console.error(`[timing] month ${month} ${Math.round(wallMs)} ms (untracked ${Math.round(wallMs - tracked)} ms) heap ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB`);
}
const totalMs = performance.now() - runStart;
setTickStepObserver(null);
const r = (v: number) => Math.round(v);
writeFileSync(
  output,
  JSON.stringify(
    {
      input,
      months,
      loadMs: r(loadMs),
      totalMs: r(totalMs),
      monthly,
      steps: [...entries]
        .map(([label, e]) => ({ label, calls: e.calls, inclMs: r(e.incl), selfMs: r(e.self), maxMs: r(e.max) }))
        .sort((a, b) => b.selfMs - a.selfMs),
      perMonthSelf: monthEntries.map(m => Object.fromEntries([...m].filter(([, v]) => v >= 50).map(([k, v]) => [k, r(v)])))
    },
    null,
    1
  )
);
host.dispose();
