/**
 * Buyer purchase room in trade between markets (docs/plan/economy-calibration-standard.md §4 item 4):
 * per month, for every good, the trade matching's stage counts and units (tradeStageObserver.ts), the
 * `noBuyerCash` stops and the deals by importer market; and, as each global trade pass starts and
 * ends, every market's cash, trade payables, open-account commitments, escrow, rural payables and
 * purchase room (merchantTradeCapital.ts getImporterPurchaseRoom).
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/buyer-room-20261122/probe.mts <map.fmg> <out.json> <months> [fromMonth]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import {
  getImporterPurchaseRoom,
  getOpenAccountCommitments
} from "../../../src/extensions/economy/generators/merchantTradeCapital";

const [input, output, monthsArg, fromArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const from = Number(fromArg ?? 1);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
const nameById = new Map(getGoods().map(g => [g.i, g.name]));
const r2 = (v: number) => Math.round(v * 100) / 100;

function marketCash() {
  const committed = getOpenAccountCommitments();
  const room = getImporterPurchaseRoom();
  const out: Record<number, number[]> = {};
  for (const m of getMarkets()) {
    if (!m?.i) continue;
    const t = m.marketTreasury;
    const payables = Object.values(t?.tradePayables ?? {}).reduce((s, v) => s + Math.max(0, v), 0);
    // [balance, tradePayables, committed, escrow, ruralGrainPayable, ruralGoodsPayable, room]
    out[m.i] = [
      t?.balance ?? 0,
      payables,
      committed.get(m.i) ?? 0,
      t?.tradeEscrow ?? 0,
      t?.ruralGrainPayable ?? 0,
      t?.ruralGoodsPayable ?? 0,
      room.get(m.i) ?? 0
    ].map(r2);
  }
  return out;
}

let month = 0;
let passes: { start: Record<number, number[]>; end?: Record<number, number[]> }[] = [];
// good|stage -> [n, units, value]; noBuyerCash and deal by importer: good|importer -> [n, units, value]
let stages: Record<string, number[]> = {};
let blocked: Record<string, number[]> = {};
let deals: Record<string, number[]> = {};
const bump = (rec: Record<string, number[]>, key: string, units = 0, value = 0) => {
  const row = (rec[key] ??= [0, 0, 0]);
  row[0]++;
  row[1] += units;
  row[2] += value;
};
setTradeStageObserver(e => {
  if (month < from) return;
  const name = nameById.get(e.goodId) ?? String(e.goodId);
  bump(stages, `${name}|${e.stage}`, e.units ?? 0, e.value ?? 0);
  if (e.stage === "noBuyerCash") bump(blocked, `${name}|${e.importerId}|${e.exporterId}`);
  if (e.stage === "deal") bump(deals, `${name}|${e.importerId}`, e.units ?? 0, e.value ?? 0);
});
setTickStepObserver({
  enter(label: string) {
    if (label === "production:globalTrade" && month >= from) passes.push({ start: marketCash() });
  },
  exit(label: string) {
    if (label === "production:globalTrade" && month >= from && passes.length) passes[passes.length - 1].end = marketCash();
  }
});

const rows: unknown[] = [];
for (month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  if (month >= from) {
    const round = (rec: Record<string, number[]>) => Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v.map(r2)]));
    rows.push({ month, passes, stages: round(stages), blocked: round(blocked), deals: round(deals) });
  }
  passes = [];
  stages = {};
  blocked = {};
  deals = {};
  console.log("month", month);
}
writeFileSync(output, JSON.stringify({ input, fields: ["balance", "tradePayables", "committed", "escrow", "ruralGrainPayable", "ruralGoodsPayable", "room"], rows }));
