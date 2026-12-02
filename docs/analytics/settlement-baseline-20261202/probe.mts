/**
 * Phase 0 of docs/plan/economy/advance-time-economy-pipeline.md:
 *
 *   1. Baseline — every month: the world hash (same as the golden checkpoints), every account's balance and
 *      claim, and the goods balance ledger's interval (sources, sinks, accountingGap). Phase 1 onward compares
 *      against this file: a "same numbers" refactor must reproduce every month's world digest.
 *   4. Money conservation — every change in the money stocks, attributed to the innermost measureTickStep running
 *      when it happened (same method as scripts/lib/observeViews.mts createMoneyFlowRecorder). A step that only moves
 *      money between holders nets to 0; `netCash` ≠ 0 is money created or destroyed there. Claims (payables) are not
 *      money and are kept out of `netCash`.
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/settlement-baseline-20261202/probe.mts <map.fmg> <out.json> [months=25]
 *
 * FMG_SETTLEMENT_REPORTS=<f.ndjson> also records the monthly settlement reports (Phase 5) while the probe runs, which
 * must not change any month's world digest.
 */
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { createMoneyFlowRecorder } from "../../../scripts/lib/observeViews.mts";
import { getBurgMarketLedgers } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import {
  beginGoodsBalanceInterval,
  closeGoodsBalanceInterval
} from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getLordPurses } from "../../../src/extensions/economy/generators/rightsOwnership";
import { getDeals, getMarkets } from "../../../src/extensions/economy/context/trade";
import { startSettlementReports } from "../../../src/extensions/economy/generators/settlementReport";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { hashArchiveBytes } from "../../../src/simulation/goldenHash";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg = "25"] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: probe.mts <map.fmg> <out.json> [months]");
const months = Number(monthsArg);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

const bytes = readFileSync(input);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(bytes));
await host.prepare();
applyConflictAutonomyFromEnv();
if (process.env.FMG_CARAVAN_RAIDS === "off") {
  const sim = host.simulation as { worldSettings?: Record<string, string> };
  sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
}
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const sim = host.simulation as unknown as { currentYear: number; currentMonth: number; currentDay: number; tickCount?: number };
const point = () => ({
  year: sim.currentYear,
  month: sim.currentMonth,
  day: sim.currentDay,
  tickCount: sim.tickCount ?? 0
});

// ---- 4. money conservation ----------------------------------------------------------------------------------
// observeViews' holders, plus the State credit pool (not in that list), plus claims kept apart from cash.
const base = createMoneyFlowRecorder(getWorldContext);
type Stocks = Record<string, number>;
function stocks(): Stocks {
  const out: Stocks = { ...base.totals() };
  // observeViews counts the unpaid rural grain as a holder; it is a claim, not cash.
  delete out.marketPayable;
  let creditPool = 0;
  for (const st of getWorldContext().pack.states) if (st?.i && !st.removed) creditPool += st.creditPoolBalance ?? 0;
  out.stateCreditPool = creditPool;
  return out;
}
// A market's claims: one `claims` record (payables.ts) or, in code from before it, separate MarketTreasury fields.
const LEGACY_CLAIM_FIELDS: Record<string, string> = {
  ruralGrain: "ruralGrainPayable",
  titheGrain: "titheGrainPayable",
  ruralHay: "ruralHayPayable",
  ruralGoods: "ruralGoodsPayable",
  craft: "craftPayables",
  salt: "saltPayables",
  trade: "tradePayables",
  grainTrade: "grainTradePayables",
  ruralSaltReceivable: "ruralSaltReceivable"
};
function claim(t: Record<string, unknown>, kind: string): unknown {
  const record = t.claims as Record<string, unknown> | undefined;
  return record ? record[kind] : t[LEGACY_CLAIM_FIELDS[kind]];
}
function claims(): Stocks {
  const out: Stocks = {
    ruralGrainPayable: 0,
    ruralHayPayable: 0,
    ruralGoodsPayable: 0,
    titheGrainPayable: 0,
    craftPayables: 0,
    tradePayables: 0,
    publicDebt: 0,
    foreignDebt: 0,
    // Taxes written on this cycle's deals: the seller was paid net, the State is credited at production:taxes.
    // Deals are wiped at the next cycle's start, so a drop there is taxes leaving the list (collected or not).
    dealTax: 0
  };
  for (const d of getDeals()) out.dealTax += (d.tax || 0) + (d.importTax || 0);
  for (const m of getMarkets()) {
    const t = m.marketTreasury as Record<string, unknown> | undefined;
    if (!t) continue;
    out.ruralGrainPayable += Number(claim(t, "ruralGrain") ?? 0);
    out.ruralHayPayable += Number(claim(t, "ruralHay") ?? 0);
    out.ruralGoodsPayable += Number(claim(t, "ruralGoods") ?? 0);
    out.titheGrainPayable += Number(claim(t, "titheGrain") ?? 0);
    for (const v of Object.values((claim(t, "craft") ?? {}) as Record<string, unknown>)) out.craftPayables += sumNumbers(v);
    for (const v of Object.values((claim(t, "trade") ?? {}) as Record<string, number>)) out.tradePayables += v;
  }
  for (const st of getWorldContext().pack.states) {
    if (!st?.i || st.removed) continue;
    out.publicDebt += st.publicDebt ?? 0;
    out.foreignDebt += Number((st as { foreignDebt?: number }).foreignDebt ?? 0);
  }
  return out;
}
function sumNumbers(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value && typeof value === "object") {
    // craftPayables entries may be plain amounts or { value, units } records; money is `value`.
    const record = value as Record<string, unknown>;
    if (typeof record.value === "number") return record.value;
    return Object.values(record).reduce<number>((s, v) => s + sumNumbers(v), 0);
  }
  return 0;
}

let lastStocks = stocks();
let lastClaims = claims();
const stack: string[] = [];
let flows = new Map<string, { cash: Stocks; claims: Stocks }>();
function attribute(label: string): void {
  const nowStocks = stocks();
  const nowClaims = claims();
  let row = flows.get(label);
  for (const [kind, now, last] of [
    ["cash", nowStocks, lastStocks],
    ["claims", nowClaims, lastClaims]
  ] as const) {
    for (const key of Object.keys(now)) {
      const delta = now[key] - (last[key] ?? 0);
      if (Math.abs(delta) < 1e-9) continue;
      row ??= { cash: {}, claims: {} };
      row[kind][key] = (row[kind][key] ?? 0) + delta;
    }
  }
  if (row) flows.set(label, row);
  lastStocks = nowStocks;
  lastClaims = nowClaims;
}
setTickStepObserver({
  enter(label) {
    attribute(stack.at(-1) ?? "(other)");
    stack.push(label);
  },
  exit(label) {
    attribute(label);
    stack.pop();
  }
});
function flushFlows() {
  attribute(stack.at(-1) ?? "(other)");
  const out = [...flows].map(([step, row]) => ({
    step,
    netCash: r3(Object.values(row.cash).reduce((s, v) => s + v, 0)),
    cash: Object.fromEntries(Object.entries(row.cash).map(([k, v]) => [k, r3(v)])),
    claims: Object.fromEntries(Object.entries(row.claims).map(([k, v]) => [k, r3(v)]))
  }));
  flows = new Map();
  return out.sort((a, b) => Math.abs(b.netCash) - Math.abs(a.netCash));
}

// ---- 1. baseline --------------------------------------------------------------------------------------------
function accounts() {
  const { pack } = getWorldContext();
  const states = pack.states
    .filter(s => s?.i && !s.removed)
    .map(s => ({
      i: s.i,
      treasury: s.treasury ?? 0,
      householdPurse: s.householdPurse ?? 0,
      departments: Object.values(s.departmentBalances ?? {}).reduce<number>((t, v) => t + (Number(v) || 0), 0),
      creditPool: s.creditPoolBalance ?? 0,
      publicDebt: s.publicDebt ?? 0
    }));
  const burgs = pack.burgs.filter(b => b?.i && !b.removed).map(b => [b.i, b.treasury ?? 0]);
  const households = getBurgMarketLedgers().map(l => [l.burgId, l.householdWealth ?? 0]);
  const markets = getMarkets().map(m => {
    const t = (m.marketTreasury ?? {}) as Record<string, unknown>;
    let stock = 0;
    for (const g of Object.values(m.goods)) stock += g?.stock ?? 0;
    return {
      i: m.i,
      balance: Number(t.balance ?? 0),
      tradeEscrow: Number(t.tradeEscrow ?? 0),
      tradeWorkingCapital: Number(t.tradeWorkingCapital ?? 0),
      ruralGrainPayable: Number(claim(t, "ruralGrain") ?? 0),
      ruralHayPayable: Number(claim(t, "ruralHay") ?? 0),
      ruralGoodsPayable: Number(claim(t, "ruralGoods") ?? 0),
      ruralHouseholdWealth: m.foodLedger?.ruralHouseholdWealth ?? 0,
      stock
    };
  });
  return { states, burgs, households, markets, lordPurses: getLordPurses() };
}

function goodsInterval() {
  const { intervals } = closeGoodsBalanceInterval(point());
  return intervals
    .filter(i => i.openingStock || i.closingStock || i.totalSources || i.totalSinks)
    .map(i => ({
      good: i.goodName,
      opening: r3(i.openingStock),
      closing: r3(i.closingStock),
      sources: r3(i.totalSources),
      sinks: r3(i.totalSinks),
      // The change no recorded flow explains, as before Phase 4; `unposted` is the change no stock move posted.
      gap: r3(i.unrecordedFlow ?? i.accountingGap),
      unposted: r3(i.accountingGap)
    }));
}

/**
 * The world hash, with each market's claims laid out as before the one `claims` record (settlement-baseline §19), so
 * the digest compares with baselines taken before it: the farms' grain credit always present (0 when absent), every
 * other claim present when the record has it. The hash sorts keys, so only the fields matter. Each treasury is put
 * back as it was, keys in the same order.
 */
async function worldHash() {
  const restore: (() => void)[] = [];
  for (const m of getMarkets()) {
    const t = m.marketTreasury as unknown as Record<string, unknown> | undefined;
    if (!t || (!("claims" in t) && "ruralGrainPayable" in t)) continue;
    const entries = Object.entries(t);
    const record = (t.claims ?? {}) as Record<string, unknown>;
    delete t.claims;
    t.ruralGrainPayable = record.ruralGrain ?? 0;
    for (const [kind, field] of Object.entries(LEGACY_CLAIM_FIELDS))
      if (kind !== "ruralGrain" && record[kind] !== undefined) t[field] = record[kind];
    restore.push(() => {
      for (const key of Object.keys(t)) delete t[key];
      for (const [key, value] of entries) t[key] = value;
    });
  }
  try {
    const report = await hashArchiveBytes(await host.saveArchive());
    return { digest: report.digest, sections: report.sections };
  } finally {
    for (const undo of restore) undo();
  }
}

const startHash = await worldHash();
const reportFile = process.env.FMG_SETTLEMENT_REPORTS;
if (reportFile) {
  writeFileSync(reportFile, "");
  startSettlementReports(report => appendFileSync(reportFile, `${JSON.stringify(report)}\n`));
}
beginGoodsBalanceInterval(point());
lastStocks = stocks();
lastClaims = claims();
const result = {
  schemaVersion: 1,
  input,
  inputSha256: createHash("sha256").update(bytes).digest("hex"),
  settings: process.env.FMG_SETTINGS ?? "{}",
  start: { point: point(), hash: startHash, stocks: stocks(), claims: claims(), accounts: accounts() },
  months: [] as unknown[]
};
for (let m = 1; m <= months; m++) {
  await advanceWorld(host, { months: 1 });
  const flowRows = flushFlows();
  const goods = goodsInterval();
  result.months.push({
    month: m,
    point: point(),
    hash: await worldHash(),
    stocks: stocks(),
    claims: claims(),
    netCash: r3(flowRows.reduce((s, f) => s + f.netCash, 0)),
    flows: flowRows,
    goodsGap: r3(goods.reduce((s, g) => s + Math.abs(g.gap), 0)),
    goods,
    accounts: accounts()
  });
  console.error(`[baseline] month ${m}/${months} ${point().year}-${point().month}`);
  writeFileSync(output, `${JSON.stringify(result)}\n`);
}
process.exit(0);
