/**
 * The monthly settlement report (docs/plan/economy/advance-time-economy-pipeline.md §4.6, Phase 5).
 *
 * One report per `production.settle` run: the period from the end of the previous settlement (or from the start of
 * the recording) to the end of this one, so the month's food calendar, daily steps and the settlement itself all fall
 * in it. It carries:
 * - money: each account kind's balance at the start and the end (moneyBalances.ts), what the money ledger received
 *   for it (accounts.ts), and the residual end - start - posted, which is 0 unless a write bypassed accounts.ts;
 *   the posted amounts by step (`measureTickStep` label), channel and account kind;
 * - claims: what the markets owe and are owed, by kind (payables.ts), and the States' debts, at the start and end;
 * - goods: each enabled Good's stock at the start and the end, counted as the goods balance interval counts it (the
 *   staple food and crops in the granaries), what the stock ledger posted for it (stockMoves.ts, granaryMoves.ts),
 *   and the residual; the posted moves by step, channel, Good and store (market rows and granaries both, the staple
 *   rows' copies of the granaries included);
 * - undeclaredMoves: what a settlement step changed outside its declared `moves` (settlementSteps.ts).
 *
 * Money is in coin and goods in units throughout; no field mixes the two. Analyses read the report instead of the
 * world's internal fields (§2.5). `npm run sim -- --settlement-reports f.ndjson` writes one line per report; the
 * Balance History controller keeps them for the session.
 *
 * While recording, the ledgers are attached alongside any other (addMoneyLedger, addStockLedger,
 * addTickStepObserver), so a script's own recorder keeps working. Recording reads the world and never writes it.
 * Not recording, closeSettlementPeriod() does nothing.
 */

import { listNavyWagesOwed } from "@/extensions/economy/context/navyWages";
import {
  getGoods,
  getMarkets,
  getSimulationContext,
  getSimulationDay,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { SettlementRequest } from "@/extensions/economy/monthlySettlement";
import { addTickStepObserver } from "@/extensions/hostUtils";
import { type AccountKind, addMoneyLedger } from "./accounts";
import { currentStocks, granaryGoodIds, restartGoodsBalanceInterval } from "./goodsBalanceLedger";
import { claimsBy, craftClaims, type KeyedClaim, readClaim, type ScalarClaim } from "./marketClaims";
import { type MoneyBalances, readMoneyBalances } from "./moneyBalances";
import { getRunningSettlementStep, type MoveTarget, stockMoveTarget } from "./settlementSteps";
import { addStockLedger, type StockStore } from "./stockMoves";

export const SETTLEMENT_REPORT_SCHEMA_VERSION = 1;

export interface SettlementPoint {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly tickCount: number;
}

/** Money posted under one step and channel to one account kind, in coin (negative: paid out of that kind). */
export interface MoneyFlowRow {
  readonly step: string;
  readonly channel: string;
  readonly kind: AccountKind;
  readonly amount: number;
}

/** Stock posted under one step and channel for one Good in one store, in units (negative: taken out). */
export interface StockFlowRow {
  readonly step: string;
  readonly channel: string;
  readonly goodId: number;
  readonly store: StockStore;
  readonly units: number;
}

/** Changes a settlement step made to an account kind or store its `moves` does not name (settlementSteps.ts). */
export interface UndeclaredMoveRow {
  /** The step's id path, e.g. "startCycle/settleLordsDues". */
  readonly step: string;
  readonly target: MoveTarget;
  readonly channel: string;
  /** Sum of the changes' sizes, in coin or (goods, granary) in units. */
  readonly amount: number;
}

/** One Good's stock over the period, in units, as the goods balance interval counts it. */
export interface GoodStockRow {
  readonly goodId: number;
  readonly good: string;
  /** Counted in the granaries (staple food and crops) or in the markets' rows. */
  readonly store: StockStore;
  readonly opening: number;
  readonly posted: number;
  readonly closing: number;
  /** closing - opening - posted: a change no stock move posted (0 when every write goes through stockMoves.ts). */
  readonly residual: number;
}

/**
 * What the markets owe and are owed, summed over the markets, in coin, plus the States' debts and the crew wages
 * they owe (`navyWages`, cents below a payment included). `titheGrain` and
 * `landTaxGrain` are parts of `ruralGrain` and `grainTrade` part of `trade`; `ruralSaltReceivable` is owed to the markets by the farms. Each
 * amount is summed as stored (a negative claim stays negative).
 */
export type ClaimTotals = Record<
  ScalarClaim | KeyedClaim | "craft" | "statePublicDebt" | "stateForeignDebt" | "navyWages",
  number
>;

export interface MonthlySettlementReport {
  readonly schemaVersion: typeof SETTLEMENT_REPORT_SCHEMA_VERSION;
  /** The settlement that closed the period. */
  readonly kind: SettlementRequest["kind"];
  /** Months the settlement covered: 1 for a calendar month, the months a Fast-Forward flush settled. */
  readonly months: number;
  readonly start: SettlementPoint;
  readonly end: SettlementPoint;
  readonly money: {
    readonly opening: MoneyBalances;
    readonly closing: MoneyBalances;
    readonly posted: MoneyBalances;
    /** closing - opening - posted per account kind. */
    readonly residual: MoneyBalances;
    readonly flows: readonly MoneyFlowRow[];
  };
  readonly claims: { readonly opening: ClaimTotals; readonly closing: ClaimTotals };
  readonly goods: { readonly stocks: readonly GoodStockRow[]; readonly flows: readonly StockFlowRow[] };
  /** The largest |residual| over the account kinds and over the Goods: 0 when the ledgers saw every change. */
  readonly conservation: { readonly money: number; readonly goods: number };
  /** Only when there are any: a step moved what it does not declare. */
  readonly undeclaredMoves?: readonly UndeclaredMoveRow[];
}

const SCALAR_CLAIMS: readonly ScalarClaim[] = [
  "ruralGrain",
  "titheGrain",
  "landTaxGrain",
  "ruralHay",
  "ruralGoods",
  "ruralSaltReceivable"
];
const KEYED_CLAIMS: readonly KeyedClaim[] = ["salt", "trade", "grainTrade"];

const finite = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

export function readClaimTotals(): ClaimTotals {
  const out = {} as ClaimTotals;
  for (const kind of [
    ...SCALAR_CLAIMS,
    ...KEYED_CLAIMS,
    "craft",
    "statePublicDebt",
    "stateForeignDebt",
    "navyWages"
  ] as const)
    out[kind] = 0;
  for (const market of getMarkets()) {
    const treasury = market.marketTreasury;
    if (!treasury) continue;
    for (const kind of SCALAR_CLAIMS) out[kind] += finite(readClaim(treasury, kind));
    for (const kind of KEYED_CLAIMS)
      for (const value of Object.values(claimsBy(treasury, kind) ?? {})) out[kind] += finite(value);
    for (const byGood of Object.values(craftClaims(treasury) ?? {}))
      for (const row of Object.values(byGood)) out.craft += finite(row?.[1]);
  }
  for (const state of getWorldContext().pack.states ?? []) {
    if (!state?.i) continue;
    out.statePublicDebt += finite(state.publicDebt);
    out.stateForeignDebt += finite(state.foreignDebt);
  }
  for (const { owed } of listNavyWagesOwed()) out.navyWages += finite(owed);
  return out;
}

function readPoint(): SettlementPoint {
  return {
    year: getSimulationYear(),
    month: getSimulationMonth(),
    day: getSimulationDay(),
    tickCount: getSimulationContext()?.tickCount ?? 0
  };
}

interface Opening {
  readonly point: SettlementPoint;
  readonly money: MoneyBalances;
  readonly claims: ClaimTotals;
  readonly stocks: Map<number, number>;
}

interface Recorder {
  opening: Opening;
  /** step → channel → kind → coin */
  moneyMoves: Map<string, Map<string, Map<AccountKind, number>>>;
  /** step → channel → "store:goodId" → units */
  goodsMoves: Map<string, Map<string, Map<string, number>>>;
  /** step path → target → channel → summed size of the changes outside the step's `moves` */
  undeclared: Map<string, Map<MoveTarget, Map<string, number>>>;
  readonly onReport: (report: MonthlySettlementReport) => void;
  readonly detach: () => void;
}

let recorder: Recorder | null = null;

function readOpening(): Opening {
  // An observation: recording must not change the world it records (docs/plan/dom-free-generation.md §9).
  return {
    point: readPoint(),
    money: readMoneyBalances({ observe: true }),
    claims: readClaimTotals(),
    stocks: currentStocks()
  };
}

function nested<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    map.set(key, value);
  }
  return value;
}

/**
 * A new town's or market's household purse is filled the first time anything reads it, so in any step
 * (burgMarketLedgers.ts, householdWealth.ts).
 */
const FIRST_READ_CHANNELS: ReadonlySet<string> = new Set([
  "household.seed",
  "rural.seed",
  "rural.newMarket",
  "rural.farmMove"
]);

function checkDeclared(active: Recorder, target: MoveTarget, channel: string, delta: number): void {
  const step = getRunningSettlementStep();
  if (!step || step.moves.includes(target) || FIRST_READ_CHANNELS.has(channel)) return;
  const byChannel = nested(
    nested(active.undeclared, step.path, () => new Map()),
    target,
    () => new Map()
  );
  byChannel.set(channel, (byChannel.get(channel) ?? 0) + Math.abs(delta));
}

/**
 * Starts recording a report per settlement, from now; `onReport` receives each one. Stops any recording already
 * running. Returns the stop.
 */
export function startSettlementReports(onReport: (report: MonthlySettlementReport) => void): () => void {
  stopSettlementReports();
  const steps: string[] = [];
  const step = () => (steps.length ? steps[steps.length - 1] : "-");
  const detachObserver = addTickStepObserver({
    enter: label => void steps.push(label),
    exit: () => void steps.pop()
  });
  const detachMoney = addMoneyLedger({
    post(kind, channel, delta) {
      if (!recorder || !delta) return;
      const byKind = nested(
        nested(recorder.moneyMoves, step(), () => new Map()),
        channel,
        () => new Map()
      );
      byKind.set(kind, (byKind.get(kind) ?? 0) + delta);
      checkDeclared(recorder, kind, channel, delta);
    }
  });
  const detachStock = addStockLedger({
    post(goodId, channel, delta, store) {
      if (!recorder || !delta) return;
      const byGood = nested(
        nested(recorder.goodsMoves, step(), () => new Map()),
        channel,
        () => new Map()
      );
      const key = `${store}:${goodId}`;
      byGood.set(key, (byGood.get(key) ?? 0) + delta);
      checkDeclared(recorder, stockMoveTarget(store), channel, delta);
    }
  });
  const detach = () => {
    detachObserver();
    detachMoney();
    detachStock();
  };
  recorder = {
    opening: readOpening(),
    moneyMoves: new Map(),
    goodsMoves: new Map(),
    undeclared: new Map(),
    onReport,
    detach
  };
  return stopSettlementReports;
}

/** Stops recording (the open period is dropped). */
export function stopSettlementReports(): void {
  recorder?.detach();
  recorder = null;
}

export function isRecordingSettlementReports(): boolean {
  return recorder !== null;
}

/**
 * Drops the open period and starts a new one from the world as it is now, with no report. For changes that replace
 * the economy rather than move money and goods in it (map preparation, regeneration): their writes are not posted
 * and would show as a residual. Balance History's goods interval starts again with it, for the same reason. Each is a
 * no-op unless it is recording.
 */
export function restartSettlementPeriod(): void {
  restartGoodsBalanceInterval(readPoint());
  if (!recorder) return;
  recorder.opening = readOpening();
  recorder.moneyMoves = new Map();
  recorder.goodsMoves = new Map();
  recorder.undeclared = new Map();
}

/** Closes the period at the end of a settlement and hands its report on; a new period starts. No-op unless recording. */
export function closeSettlementPeriod(request: SettlementRequest): void {
  const active = recorder;
  if (!active) return;
  const closing = readOpening();
  const report = buildReport(active, closing, request);
  active.opening = closing;
  active.moneyMoves = new Map();
  active.goodsMoves = new Map();
  active.undeclared = new Map();
  active.onReport(report);
}

function buildReport(active: Recorder, closing: Opening, request: SettlementRequest): MonthlySettlementReport {
  const { opening } = active;

  const moneyFlows: MoneyFlowRow[] = [];
  const posted = Object.fromEntries(Object.keys(closing.money).map(kind => [kind, 0])) as MoneyBalances;
  for (const [step, byChannel] of active.moneyMoves)
    for (const [channel, byKind] of byChannel)
      for (const [kind, amount] of byKind) {
        moneyFlows.push({ step, channel, kind, amount });
        if (kind !== "external") posted[kind] += amount;
      }
  const residual = {} as MoneyBalances;
  let moneyResidual = 0;
  for (const kind of Object.keys(closing.money) as (keyof MoneyBalances)[]) {
    residual[kind] = closing.money[kind] - opening.money[kind] - posted[kind];
    moneyResidual = Math.max(moneyResidual, Math.abs(residual[kind]));
  }

  // The goods balance's definition: a staple's posts count from the granaries, every other Good's from the rows.
  const granaryGoods = granaryGoodIds();
  const stockFlows: StockFlowRow[] = [];
  const postedUnits = new Map<number, number>();
  for (const [step, byChannel] of active.goodsMoves)
    for (const [channel, byGood] of byChannel)
      for (const [key, units] of byGood) {
        const [store, id] = key.split(":") as [StockStore, string];
        const goodId = Number(id);
        stockFlows.push({ step, channel, goodId, store, units });
        if ((store === "granary") === granaryGoods.has(goodId))
          postedUnits.set(goodId, (postedUnits.get(goodId) ?? 0) + units);
      }
  const names = new Map(getGoods().map(good => [good.i, good.name]));
  const stocks: GoodStockRow[] = [];
  let goodsResidual = 0;
  for (const goodId of new Set([...opening.stocks.keys(), ...closing.stocks.keys(), ...postedUnits.keys()])) {
    const open = opening.stocks.get(goodId) ?? 0;
    const close = closing.stocks.get(goodId) ?? 0;
    const moved = postedUnits.get(goodId) ?? 0;
    if (!open && !close && !moved) continue;
    const rest = close - open - moved;
    goodsResidual = Math.max(goodsResidual, Math.abs(rest));
    stocks.push({
      goodId,
      good: names.get(goodId) ?? String(goodId),
      store: granaryGoods.has(goodId) ? "granary" : "market",
      opening: open,
      posted: moved,
      closing: close,
      residual: rest
    });
  }
  stocks.sort((a, b) => a.goodId - b.goodId);

  const undeclaredMoves: UndeclaredMoveRow[] = [];
  for (const [step, byTarget] of active.undeclared)
    for (const [target, byChannel] of byTarget)
      for (const [channel, amount] of byChannel) undeclaredMoves.push({ step, target, channel, amount });

  return {
    schemaVersion: SETTLEMENT_REPORT_SCHEMA_VERSION,
    kind: request.kind,
    months: request.kind === "fastForward" ? request.monthsElapsed : 1,
    start: opening.point,
    end: closing.point,
    money: { opening: opening.money, closing: closing.money, posted, residual, flows: moneyFlows },
    claims: { opening: opening.claims, closing: closing.claims },
    goods: { stocks, flows: stockFlows },
    conservation: { money: moneyResidual, goods: goodsResidual },
    ...(undeclaredMoves.length ? { undeclaredMoves } : {})
  };
}
