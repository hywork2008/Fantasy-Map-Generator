// Why the town smiths find no Charcoal on the shelf in some markets without iron works (docs/plan/arms-stockpile.md
// §9.12 decision H9, docs/analytics/smith-charcoal-20261220.md). From the month given on, each month and market:
// - Charcoal: the towns' floor lots at the start of production and left at its end, the manufactures (made, the
//   smallest cap, the reason) and the planning diagnostics (the furnaces' own kilns are not counted);
// - the Charcoal the smiths' goods took (made × the Charcoal of the good's first recipe that burns it), by good;
// - Charcoal and Wood stock and price over value after the month, and the deals of both in and out.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <first recorded month>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import {
  setBurgProductionEndObserver,
  setManufactureCapObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, firstArg] = process.argv.slice(2);
const months = Number(length);
const firstRecorded = Number(firstArg ?? 1);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const r = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const byName = (name: string) => getGoods().find(g => g.name === name)!;
const CHARCOAL = byName("Charcoal");
const WOOD = byName("Wood");
const SMITH = ["Tools", "Horseshoes", "Nails", "Cauldrons", "Arms", "Bronze"].map(byName).filter(Boolean);
const charcoalPerLot = new Map(
  SMITH.map(good => {
    const recipe = (good.recipes ?? []).find(rc => (rc as Record<number, number>)[CHARCOAL.i] > 0) as
      | Record<number, number>
      | undefined;
    return [good.i, recipe ? recipe[CHARCOAL.i] : 0];
  })
);
const smithName = new Map(SMITH.map(g => [g.i, g.name]));

let recording = false;
type Row = {
  start: number;
  left: number;
  made: number;
  n: number;
  reasons: Record<string, number>;
  binding: Record<string, number>;
  planning: Record<string, number>;
  burned: Record<string, number>;
  deals: Record<string, [number, number]>;
};
let rows: Record<number, Row> = {};
const row = (m: number) =>
  (rows[m] ??= { start: 0, left: 0, made: 0, n: 0, reasons: {}, binding: {}, planning: {}, burned: {}, deals: {} });

setManufactureCapObserver(event => {
  if (!recording) return;
  const x = row(event.marketId);
  if (event.goodId === CHARCOAL.i) {
    x.n++;
    x.made += event.made;
    const reason = event.reason ?? "none";
    x.reasons[reason] = (x.reasons[reason] ?? 0) + 1;
    const caps: [string, number][] = [
      ["labour", event.labour],
      ["target", event.target],
      ["funds", event.funds],
      ["materials", event.materials]
    ];
    const finite = caps.filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[1] - b[1]);
    if (finite.length) x.binding[finite[0][0]] = (x.binding[finite[0][0]] ?? 0) + 1;
    return;
  }
  const name = smithName.get(event.goodId);
  if (name && event.made > 0)
    x.burned[name] = (x.burned[name] ?? 0) + event.made * (charcoalPerLot.get(event.goodId) ?? 0);
});
setBurgProductionEndObserver(event => {
  if (!recording) return;
  const x = row(event.marketId);
  const target = event.calibratedTargets.get(CHARCOAL.i);
  if (target) {
    x.start += target[0];
    x.left += event.remainingCalibratedLots.get(CHARCOAL.i) ?? 0;
  }
  for (const diag of event.diagnostics?.rows ?? []) {
    if (diag.stage !== "planning" || diag.goodId !== CHARCOAL.i) continue;
    const key = diag.constraints.join(",") || "none";
    x.planning[key] = (x.planning[key] ?? 0) + diag.count;
  }
});
setTradeStageObserver(event => {
  if (!recording || event.stage !== "deal") return;
  const name = event.goodId === CHARCOAL.i ? "Charcoal" : event.goodId === WOOD.i ? "Wood" : null;
  if (!name) return;
  const units = event.units ?? 0;
  (row(event.importerId).deals[name] ??= [0, 0])[0] += units;
  (row(event.exporterId).deals[name] ??= [0, 0])[1] += units;
});

const ironDeposits = new Set(
  getMineralDeposits()
    .filter(d => d.commodities.includes("iron"))
    .map(d => d.i)
);
const iron = new Set(
  [...getMineOperations(), ...getSmelterOperations()]
    .filter(w => w.active && ironDeposits.has(w.depositId))
    .map(w => w.marketId)
);
const smelters = new Set(getSmelterOperations().filter(w => w.active).map(w => w.marketId));
writeFileSync(
  output,
  `${JSON.stringify({ header: true, file: input, iron: [...iron], smelters: [...smelters], charcoalPerLot: Object.fromEntries([...charcoalPerLot].map(([k, v]) => [smithName.get(k), v])) })}\n`
);
for (let month = 1; month <= months; month++) {
  recording = month >= firstRecorded;
  rows = {};
  await advanceWorld(host, { months: 1 });
  if (!recording) continue;
  const markets: Record<number, number[]> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const c = market.goods[CHARCOAL.i];
    const w = market.goods[WOOD.i];
    markets[market.i] = [
      r(c?.stock ?? 0),
      r((c?.price ?? 0) / CHARCOAL.value),
      r(w?.stock ?? 0),
      r((w?.price ?? 0) / WOOD.value)
    ];
  }
  const out = Object.fromEntries(
    Object.entries(rows).map(([k, v]) => [
      k,
      {
        ...v,
        start: r(v.start),
        left: r(v.left),
        made: r(v.made),
        burned: Object.fromEntries(Object.entries(v.burned).map(([a, b]) => [a, r(b)])),
        deals: Object.fromEntries(Object.entries(v.deals).map(([a, [b, c]]) => [a, [r(b), r(c)]]))
      }
    ])
  );
  appendFileSync(output, `${JSON.stringify({ month, markets, rows: out })}\n`);
  console.error(`[charcoal] month ${month}`);
}
process.exit(0);
