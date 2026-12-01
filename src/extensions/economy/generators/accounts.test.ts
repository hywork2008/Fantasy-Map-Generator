import { afterEach, describe, expect, it } from "vitest";
import { measureTickStep, rn } from "../../hostUtils";
import { postMarketCash, setMarketCash, startMoneyFlowTotals } from "./accounts";
import type { MarketTreasury } from "./marketTypes";

const treasury = (balance: number): MarketTreasury => ({ balance, ruralGrainPayable: 0 });

describe("market cash", () => {
  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    stop = undefined;
  });

  it("matches the rounded subtraction and addition it replaces, bit for bit", () => {
    // Pseudo-random balances and amounts with long fractions, where rounding order would show.
    let seed = 12345;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 20000; i++) {
      const balance = (next() - 0.3) * 1e6 * next();
      const amount = next() * 1e5 * next();
      for (const digits of [2, 4]) {
        const paid = treasury(balance);
        postMarketCash(paid, -amount, "test", digits);
        expect(Object.is(paid.balance, rn(balance - amount, digits))).toBe(true);
        const received = treasury(balance);
        postMarketCash(received, amount, "test", digits);
        expect(Object.is(received.balance, rn(balance + amount, digits))).toBe(true);
      }
      const unrounded = treasury(balance);
      postMarketCash(unrounded, amount, "test", null);
      expect(Object.is(unrounded.balance, balance + amount)).toBe(true);
      expect(Object.is(rn(balance + amount, 2), Math.round((balance + amount) * 100) / 100)).toBe(true);
    }
  });

  it("sums each change by step, channel and account kind while a ledger is attached", () => {
    const flows = startMoneyFlowTotals();
    stop = flows.stop;
    const t = treasury(100);
    measureTickStep("production:heating", () => {
      postMarketCash(t, 12.5, "heating.merchantRevenue");
      postMarketCash(t, 0.25, "heating.merchantRevenue");
    });
    measureTickStep("production:marketMaintenance", () => setMarketCash(t, 0, "market.maintenance"));
    postMarketCash(t, -1, "outside");

    expect(t.balance).toBe(-1);
    const { byStep } = flows.totals;
    expect(byStep.get("production:heating")?.get("heating.merchantRevenue")?.get("market")).toBe(12.75);
    expect(byStep.get("production:marketMaintenance")?.get("market.maintenance")?.get("market")).toBe(-112.75);
    expect(byStep.get("-")?.get("outside")?.get("market")).toBe(-1);
  });

  it("records nothing once stopped", () => {
    const flows = startMoneyFlowTotals();
    flows.stop();
    const t = treasury(5);
    postMarketCash(t, 1, "after");
    expect(flows.totals.byStep.size).toBe(0);
    expect(t.balance).toBe(6);
  });
});
