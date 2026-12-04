// @vitest-environment node
/**
 * The monthly settlement report (docs/plan/economy/advance-time-economy-pipeline.md Phase 5, §4.6): over real months,
 * one report per settlement, the periods follow each other, and every account kind's and Good's change is what the
 * ledgers posted (residual 0). The report records alongside another money ledger and step observer.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getExportWarehouseSeeded, setExportWarehouseSeeded } from "../extensions/economy/context/trade";
import { getCaravans, getMarkets, getWorldContext } from "../extensions/economy/economyContext";
import { postBurgCash, postMarketCash, startMoneyFlowTotals } from "../extensions/economy/generators/accounts";
import {
  beginGoodsBalanceInterval,
  clearGoodsBalanceLedger,
  closeGoodsBalanceInterval,
  type GoodBalanceInterval
} from "../extensions/economy/generators/goodsBalanceLedger";
import { LONG_DISTANCE_TRADE_SETTING } from "../extensions/economy/generators/longDistanceTradeSettings";
import {
  type MonthlySettlementReport,
  restartSettlementPeriod,
  startSettlementReports
} from "../extensions/economy/generators/settlementReport";
import { runSettlementSteps } from "../extensions/economy/generators/settlementSteps";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";
import { worldSettings } from "./worldSettings";

it("reports each settlement with its money and goods fully posted", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const reports: MonthlySettlementReport[] = [];
  const stop = startSettlementReports(report => reports.push(report));
  // A script's own ledger and step observer in the slots, as `npm run sim -- --money-flows` would have.
  const other = startMoneyFlowTotals();
  try {
    await advanceWorld(host, { months: 2 });
  } finally {
    other.stop();
    stop();
  }

  expect(reports.map(report => report.kind)).toEqual(["calendarMonth", "calendarMonth"]);
  expect(reports[1].start).toEqual(reports[0].end);
  expect(reports[0].money.opening).not.toEqual(reports[0].money.closing);
  for (const report of reports) {
    expect(report.money.flows.length).toBeGreaterThan(0);
    expect(report.goods.flows.length).toBeGreaterThan(0);
    // Each kind's opening carries on from the last closing, and the residuals are rounding at most.
    expect(report.conservation.money).toBeLessThan(1e-6);
    expect(report.conservation.goods).toBeLessThan(1e-6);
    // Every step changed only the accounts and stores its `moves` names (settlementSteps.ts).
    expect(report.undeclaredMoves).toBeUndefined();
    // The per-step flows add up to the posted totals.
    for (const kind of Object.keys(report.money.posted) as (keyof typeof report.money.posted)[]) {
      const sum = report.money.flows.filter(row => row.kind === kind).reduce((total, row) => total + row.amount, 0);
      expect(sum).toBeCloseTo(report.money.posted[kind], 6);
    }
  }
  // A change that replaces the economy (here money written past the accounts) is left out of the next period.
  const market = getMarkets().find(entry => entry.marketTreasury)!;
  const burg = getWorldContext().pack.burgs[market.centerBurgId];
  const restarted: MonthlySettlementReport[] = [];
  const stopAgain = startSettlementReports(report => restarted.push(report));
  try {
    market.marketTreasury = { ...market.marketTreasury!, balance: market.marketTreasury!.balance + 1000 };
    restartSettlementPeriod();
    // A step that pays from a purse it does not declare, and one it does.
    const pay = () => {
      postMarketCash(market.marketTreasury!, -1, "test.undeclared");
      postBurgCash(burg, 1, "test.undeclared");
    };
    runSettlementSteps([{ id: "group", steps: [{ id: "step", moves: ["burg"], run: pay }] }], {});
    await advanceWorld(host, { months: 1 });
  } finally {
    stopAgain();
  }
  expect(restarted).toHaveLength(1);
  expect(restarted[0].conservation.money).toBeLessThan(1e-6);
  expect(restarted[0].undeclaredMoves).toEqual([
    { step: "group/step", target: "market", channel: "test.undeclared", amount: expect.closeTo(1, 6) }
  ]);
  // Markets regenerated alone are re-partitioned (docs/plan/economy/regeneration-balance.md §4.2): the period goes on, the
  // money and goods they move are posted in it, and every market has its cash and granary.
  const regenerated: MonthlySettlementReport[] = [];
  const stopRegenerated = startSettlementReports(report => regenerated.push(report));
  // Balance History's goods interval was open before and stays open: no stock is replaced.
  const beforeRegeneration = { year: 1, month: 1, day: 1, tickCount: 0 };
  beginGoodsBalanceInterval(beforeRegeneration);
  let goodsIntervals: GoodBalanceInterval[] = [];
  try {
    const oldCenters = new Map(getMarkets().map(entry => [entry.i, entry.centerBurgId]));
    const cargo = getCaravans().filter(caravan => caravan.buyerType === "market");
    const oldBuyers = cargo.map(caravan => caravan.buyer);
    host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "markets" } });
    // Cargo on the way goes to the market that now serves the old buyer's centre, whatever its new number.
    const { burgs } = getWorldContext().pack;
    expect(cargo.length).toBeGreaterThan(0);
    expect(cargo.map(caravan => caravan.buyer)).toEqual(oldBuyers.map(id => burgs[oldCenters.get(id)!].market));
    for (const entry of getMarkets()) {
      expect(entry.marketTreasury, `market ${entry.i}`).toBeDefined();
      expect(entry.foodLedger, `market ${entry.i}`).toBeDefined();
    }
    await advanceWorld(host, { months: 1 });
    goodsIntervals = closeGoodsBalanceInterval(regenerated[0].end).intervals;
  } finally {
    clearGoodsBalanceLedger();
    stopRegenerated();
  }
  expect(goodsIntervals.length).toBeGreaterThan(0);
  expect(goodsIntervals[0].start).toEqual(beforeRegeneration);
  expect(Math.max(...goodsIntervals.map(interval => Math.abs(interval.accountingGap)))).toBeLessThan(1e-6);
  expect(regenerated).toHaveLength(1);
  expect(regenerated[0].money.opening.market).toBeGreaterThan(0);
  expect(regenerated[0].conservation.money).toBeLessThan(1e-6);
  expect(regenerated[0].conservation.goods).toBeLessThan(1e-6);
  // The other ledger and observer kept receiving while the report recorded (neither displaced the other).
  expect(other.totals.byStep.size).toBeGreaterThan(1);
  host.dispose();
}, 300_000);

// Map preparation stocks the export warehouses once, so only a world without that mark does it in a month's settlement.
it("declares what stocking the export warehouses moves, paid long-distance trade included", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  worldSettings.setItem(LONG_DISTANCE_TRADE_SETTING, "on");
  setExportWarehouseSeeded(false);
  const reports: MonthlySettlementReport[] = [];
  const stop = startSettlementReports(report => reports.push(report));
  try {
    await advanceWorld(host, { months: 1 });
  } finally {
    stop();
  }
  expect(getExportWarehouseSeeded()).toBe(true);
  const [report] = reports;
  const moved = [...report.money.flows, ...report.goods.flows].filter(row => row.step === "production:merchantPrep");
  expect(new Set(moved.map(row => row.channel))).toEqual(
    new Set(["tradeCapital.lock", "trade.goodsReturn", "export.staging"])
  );
  expect(report.undeclaredMoves).toBeUndefined();
  host.dispose();
}, 300_000);

it("a gunpowder-era refresh endows its new markets, re-addresses their cargo and leaves the next month posted", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: 1 });
  const oldCenters = new Map(getMarkets().map(entry => [entry.i, entry.centerBurgId]));
  const oldBuyers = new Map(
    getCaravans()
      .filter(caravan => caravan.buyerType === "market")
      .map(caravan => [caravan.i, caravan.buyer])
  );
  const reports: MonthlySettlementReport[] = [];
  const stop = startSettlementReports(report => reports.push(report));
  try {
    host.dispatch({ extensionId: "economy", name: "refreshGunpowderEra", payload: undefined });
    const { burgs } = getWorldContext().pack;
    const kept = getCaravans().filter(caravan => oldBuyers.has(caravan.i));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.map(caravan => caravan.buyer)).toEqual(
      kept.map(caravan => burgs[oldCenters.get(oldBuyers.get(caravan.i)!)!].market)
    );
    for (const entry of getMarkets()) expect(entry.foodLedger, `market ${entry.i}`).toBeDefined();
    await advanceWorld(host, { months: 1 });
  } finally {
    stop();
  }
  expect(reports[0].conservation.money).toBeLessThan(1e-6);
  expect(reports[0].conservation.goods).toBeLessThan(1e-6);
  host.dispose();
}, 300_000);
