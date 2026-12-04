// @vitest-environment node
/**
 * The check of docs/plan/economy/regeneration-balance.md §4.1 on the markets' regeneration (§5 step 2): read before and
 * after `regenerate` with `target: "markets"`, three times a month apart, the re-partition keeps the money, the
 * claims (less those it cancelled), the goods and the owners, and every account's change is posted to the ledger.
 *
 * The gunpowder-era switch (§5 step 3) is held to the same check, both ways, and production is not regenerated
 * after time has started (§7.2 A).
 *
 * The economy's initialization (§5 step 5, §14) may change the totals: every account's change is posted, the money
 * removed and made goes through `external`, and the month after it settles with no residual.
 *
 * REGEN_MAP, REGEN_MONTHS and REGEN_OUT measure another map: the readings are written to REGEN_OUT as JSON lines.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getCaravans, getGoods, getMarkets, getWorldContext } from "../extensions/economy/economyContext";
import { startMoneyFlowTotals } from "../extensions/economy/generators/accounts";
import {
  ECONOMY_INITIALIZATION_RESET,
  ECONOMY_INITIALIZATION_SEED
} from "../extensions/economy/generators/economyInitialization";
import type { RepartitionResult } from "../extensions/economy/generators/marketRegeneration";
import { PRODUCTION_REGENERATION_AFTER_START } from "../extensions/economy/generators/productionRegeneration";
import {
  compareRegenerationBalance,
  type RegenerationBalance,
  readRegenerationBalance
} from "../extensions/economy/generators/regenerationBalance";
import {
  type MonthlySettlementReport,
  startSettlementReports
} from "../extensions/economy/generators/settlementReport";
import { getShipbuildingRuntimeState } from "../extensions/shipbuilding/shipbuildingContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";

const MAP = process.env.REGEN_MAP ?? resolve(__dirname, "../../tests/fixtures/sim-golden.fmg");
const MONTHS = Number(process.env.REGEN_MONTHS ?? 1);
const OUT = process.env.REGEN_OUT;

const read = (): RegenerationBalance =>
  readRegenerationBalance({
    merchantHullOrderMarketIds: Object.keys(getShipbuildingRuntimeState().merchantHullOrders ?? {}).map(Number)
  });

/** Each account kind's change that the money ledger did not receive, rounded to float error. */
function unposted(
  before: RegenerationBalance,
  after: RegenerationBalance,
  byStep: Map<string, Map<string, Map<string, number>>>
): Record<string, number> {
  const posted: Record<string, number> = {};
  for (const channels of byStep.values())
    for (const kinds of channels.values())
      for (const [kind, delta] of kinds) posted[kind] = (posted[kind] ?? 0) + delta;
  const out: Record<string, number> = {};
  for (const kind of Object.keys(after.accounts) as (keyof RegenerationBalance["accounts"])[]) {
    const gap = after.accounts[kind] - before.accounts[kind] - (posted[kind] ?? 0);
    if (Math.abs(gap) > 0.01) out[kind] = gap;
  }
  return out;
}

it("keeps money, claims, goods and owners through the markets' regeneration", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  for (let round = 1; round <= 3; round++) {
    if (round > 1) await advanceWorld(host, { months: 1 });
    const before = read();
    // A reading compared with itself: the running world keeps the books with the cargo and the shelf copies with
    // the markets' stock, so a breach below is the regeneration's.
    expect({ round, self: compareRegenerationBalance(before, before) }).toEqual({ round, self: [] });

    const flows = startMoneyFlowTotals();
    let commit: ReturnType<typeof host.dispatch>;
    try {
      commit = host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "markets" } });
    } finally {
      flows.stop();
    }
    const repartition = (commit?.result as { repartition?: RepartitionResult } | undefined)?.repartition;
    expect(repartition).toBeDefined();
    const after = read();
    const breaches = compareRegenerationBalance(before, after, { cancelledClaims: repartition?.cancelled });
    const gaps = unposted(before, after, flows.totals.byStep);
    if (OUT) {
      const goods = Object.fromEntries(getGoods().map(good => [good.i, [good.name, good.value ?? 0]]));
      appendFileSync(
        OUT,
        `${JSON.stringify({ map: MAP, months: MONTHS, round, goods, repartition, before, after, breaches, gaps })}\n`
      );
    }
    expect({ round, breaches }).toEqual({ round, breaches: [] });
    expect({ round, gaps }).toEqual({ round, gaps: {} });
  }
  host.dispose();
}, 1_200_000);

it("switches the gunpowder era both ways keeping the markets, the cargo and the balance", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });
  const { options } = getWorldContext();
  const enabled = options.gunpowderEraEnabled !== false;

  for (const switchTo of [!enabled, enabled]) {
    const before = read();
    const centers = getMarkets().map(market => [market.i, market.centerBurgId]);
    const cargo = getCaravans().map(caravan => [caravan.i, caravan.buyer, caravan.units]);
    const flows = startMoneyFlowTotals();
    try {
      options.gunpowderEraEnabled = switchTo;
      host.dispatch({ extensionId: "economy", name: "refreshGunpowderEra", payload: undefined });
    } finally {
      flows.stop();
    }
    const after = read();
    expect({ switchTo, breaches: compareRegenerationBalance(before, after) }).toEqual({ switchTo, breaches: [] });
    expect({ switchTo, gaps: unposted(before, after, flows.totals.byStep) }).toEqual({ switchTo, gaps: {} });
    expect(getMarkets().map(market => [market.i, market.centerBurgId])).toEqual(centers);
    expect(getCaravans().map(caravan => [caravan.i, caravan.buyer, caravan.units])).toEqual(cargo);
    // The next month settles the switch: its report is fully posted.
    const reports: MonthlySettlementReport[] = [];
    const stop = startSettlementReports(report => reports.push(report));
    try {
      await advanceWorld(host, { months: 1 });
    } finally {
      stop();
    }
    expect(reports.length).toBeGreaterThan(0);
    for (const report of reports) {
      expect({ switchTo, money: report.conservation.money < 1e-6, goods: report.conservation.goods < 1e-6 }).toEqual({
        switchTo,
        money: true,
        goods: true
      });
    }
  }

  expect(() =>
    host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "production" } })
  ).toThrow(PRODUCTION_REGENERATION_AFTER_START);
  host.dispose();
}, 1_200_000);

/** What the money ledger received for each account kind and for `external`, summed over steps and channels. */
function postedByKind(byStep: Map<string, Map<string, Map<string, number>>>): Record<string, number> {
  const posted: Record<string, number> = {};
  for (const channels of byStep.values())
    for (const kinds of channels.values())
      for (const [kind, delta] of kinds) posted[kind] = (posted[kind] ?? 0) + delta;
  return posted;
}

/** What `external` received, by channel. */
function externalByChannel(byStep: Map<string, Map<string, Map<string, number>>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const channels of byStep.values())
    for (const [channel, kinds] of channels) {
      const delta = kinds.get("external");
      if (delta) out[channel] = (out[channel] ?? 0) + delta;
    }
  return out;
}

it("posts all the economy's initialization moves, the money removed and made through `external`", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  for (let round = 1; round <= 2; round++) {
    const reports: MonthlySettlementReport[] = [];
    const stopReports = startSettlementReports(report => reports.push(report));
    try {
      const before = read();
      const flows = startMoneyFlowTotals();
      try {
        host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "economy" } });
      } finally {
        flows.stop();
      }
      const after = read();
      const posted = postedByKind(flows.totals.byStep);
      const gaps = unposted(before, after, flows.totals.byStep);
      // The kinds' changes and the money held outside the accounts are what `external` gave.
      const net = after.money - before.money + (posted.external ?? 0);
      if (OUT)
        appendFileSync(
          OUT,
          `${JSON.stringify({ map: MAP, months: MONTHS, round, initialization: true, before, after, posted })}\n`
        );
      expect({ round, gaps }).toEqual({ round, gaps: {} });
      expect({ round, net: Math.abs(net) < Math.max(0.01, 1e-6 * before.money) }).toEqual({ round, net: true });
      // `external` took all the money there was and gave all there is now.
      const external = externalByChannel(flows.totals.byStep);
      const close = (a: number, b: number) => Math.abs(a - b) < Math.max(0.01, 1e-6 * Math.abs(b));
      expect({
        round,
        removed: close(external[ECONOMY_INITIALIZATION_RESET] ?? 0, before.money),
        made: close(external[ECONOMY_INITIALIZATION_SEED] ?? 0, -after.money)
      }).toEqual({ round, removed: true, made: true });
      expect({ round, missingOwners: after.missingOwners }).toEqual({ round, missingOwners: [] });
      expect({ round, books: compareRegenerationBalance(after, after) }).toEqual({ round, books: [] });

      // The month after it settles with the initialization in its period: every move of money and goods was posted.
      await advanceWorld(host, { months: 1 });
    } finally {
      stopReports();
    }
    expect(reports.length).toBeGreaterThan(0);
    for (const report of reports)
      expect({ round, money: report.conservation.money, goods: report.conservation.goods }).toEqual({
        round,
        money: expect.closeTo(0, 6),
        goods: expect.closeTo(0, 6)
      });
  }
  host.dispose();
}, 1_200_000);
