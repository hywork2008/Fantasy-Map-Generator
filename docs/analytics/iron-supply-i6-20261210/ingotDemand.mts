// Iron Ingot demand by market, split: metallurgy orders (State / town), the pricing demand, population.
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMetallurgWorkOrders, getSmelterOperations, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
const host = createNodeSimulationHost();
const bytes = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
applyConflictAutonomyFromEnv();
const sim = host.simulation as any;
for (let m = 0; m < Number(process.argv[3] ?? 2); m++) {
  const start = sim.currentMonth; let d = 0;
  do { await advanceWorld(host, { days: 1 }); d++; } while (sim.currentMonth === start && d < 40);
}
const ingot = getGoods().find(g => g.name === "Iron Ingot")!;
const iron = new Set(getSmelterOperations().filter(s => s.active).map(s => s.marketId));
const burgs = (getWorldContext() as any).pack.burgs;
const out = new Map<number, Record<string, number>>();
const add = (mid: number, k: string, v: number) => { const r = out.get(mid) ?? {}; r[k] = (r[k] ?? 0) + v; out.set(mid, r); };
for (const o of getMetallurgWorkOrders()) {
  if (o.status === "completed") continue;
  const outstanding = Math.max(0, o.requestedUnits - o.completedUnits);
  const frac = outstanding / Math.max(0.001, o.requestedUnits);
  for (const mat of o.materials) if (mat.goodId === ingot.i) add(o.destinationMarketId, `order:${o.ownerKind}`, mat.units * frac);
}
let sums: Record<string, Record<string, number>> = { iron: {}, noIron: {} };
for (const m of getMarkets()) {
  const pop = burgs.filter((b: any) => b?.i && !b.removed && b.market === m.i).reduce((s: number, b: any) => s + (b.population ?? 0), 0);
  const r = out.get(m.i) ?? {};
  r.pop = pop; r.priceDemand = (m as any).rawGoodDemand?.[ingot.i] ?? 0; r.stock = m.goods[ingot.i]?.stock ?? 0;
  const side = iron.has(m.i) ? "iron" : "noIron";
  for (const [k, v] of Object.entries(r)) sums[side][k] = (sums[side][k] ?? 0) + v;
  console.log(`m${m.i} ${side} ${Object.entries(r).map(([k, v]) => `${k}=${v.toFixed(1)}`).join(" ")}`);
}
console.log(JSON.stringify(sums, (_k, v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v)));
