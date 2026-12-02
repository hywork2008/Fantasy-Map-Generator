// @vitest-environment node
/**
 * Every write of money goes through the account functions (docs/plan/economy/advance-time-economy-pipeline.md
 * Phase 3, §4.3): over real months, each account kind's balance changes by exactly what the money ledger received
 * for it. A write that bypasses accounts.ts shows as a difference here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { startMoneyFlowTotals } from "../extensions/economy/generators/accounts";
import { readMoneyBalances } from "../extensions/economy/generators/moneyBalances";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";

it("changes each account kind's money by exactly what its ledger received", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const before = readMoneyBalances();
  const flows = startMoneyFlowTotals();
  try {
    // Two months: two monthly settlements, production cycles, and the money's turnover in between.
    await advanceWorld(host, { months: 2 });
  } finally {
    flows.stop();
  }
  const after = readMoneyBalances();
  const posted = Object.fromEntries(Object.keys(after).map(kind => [kind, 0])) as Record<string, number>;
  for (const channels of flows.totals.byStep.values())
    for (const kinds of channels.values())
      for (const [kind, delta] of kinds) posted[kind] = (posted[kind] ?? 0) + delta;
  const unposted = Object.fromEntries(
    Object.keys(after).map(kind => {
      const key = kind as keyof typeof after;
      return [kind, Math.round((after[key] - before[key] - posted[kind]) * 1e4) / 1e4 || 0];
    })
  );
  // Both sides of the crews' wages post under one channel and move by the same amount (navy-wage-rounding.md).
  const wages: Record<string, number> = {};
  for (const channels of flows.totals.byStep.values())
    for (const [kind, delta] of channels.get("navy.wages") ?? []) wages[kind] = (wages[kind] ?? 0) + delta;
  expect(wages.urbanHousehold).toBeGreaterThan(0);
  expect(wages.urbanHousehold + wages.state).toBeCloseTo(0, 6);
  // The ledger saw money move at all, and every kind's change is fully accounted for.
  expect(Object.values(posted).some(delta => Math.abs(delta) > 1)).toBe(true);
  expect(unposted).toEqual(Object.fromEntries(Object.keys(after).map(kind => [kind, 0])));
  host.dispose();
}, 300_000);
