// @vitest-environment node
/**
 * The editor's removals hand over what the removed records hold (docs/plan/economy/orphaned-asset-attribution.md §3.1,
 * §3.4; settlement-remaining-tasks.md T24): removing a town, merging States, removing a State, a province and the
 * markets down to the last one moves no money out of the world (but for a removed market's sub-cent custody
 * rounding), every account's change is posted, nothing is left on a removed record, and the next month settles with
 * no residual.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getBurgMarketLedgers } from "../extensions/economy/context/trade";
import { getMarkets, getWorldContext } from "../extensions/economy/economyContext";
import { startMoneyFlowTotals } from "../extensions/economy/generators/accounts";
import { readMoneyBalances } from "../extensions/economy/generators/moneyBalances";
import { readOffAccountMoney } from "../extensions/economy/generators/regenerationBalance";
import { getLordPurses } from "../extensions/economy/generators/rightsOwnership";
import {
  type MonthlySettlementReport,
  startSettlementReports
} from "../extensions/economy/generators/settlementReport";
import { setConflictAuthorizations, setRulerId } from "../extensions/nobility/nobilityContext";
import { mergeStates, removeBurg, removeEntity, removeState } from "../runtime/worldRuntime";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";

const MAP = resolve(__dirname, "../../tests/fixtures/sim-golden.fmg");

const total = (): number =>
  Object.values(readMoneyBalances()).reduce((sum, value) => sum + value, 0) +
  Object.values(readOffAccountMoney()).reduce((sum, value) => sum + value, 0);

/** Runs `act` with the money ledger attached: what `external` received, and each kind's change it did not receive. */
function measure(act: () => void): { external: number; unposted: number } {
  const before = { total: total(), kinds: readMoneyBalances() };
  const flows = startMoneyFlowTotals();
  try {
    act();
  } finally {
    flows.stop();
  }
  const posted: Record<string, number> = {};
  for (const channels of flows.totals.byStep.values())
    for (const kinds of channels.values())
      for (const [kind, delta] of kinds) posted[kind] = (posted[kind] ?? 0) + delta;
  const after = readMoneyBalances();
  let unposted = 0;
  for (const kind of Object.keys(after) as (keyof typeof after)[])
    unposted += Math.abs(after[kind] - before.kinds[kind] - (posted[kind] ?? 0));
  const external = posted.external ?? 0;
  // The world's money changed by what `external` gave.
  expect(total() - before.total + external).toBeCloseTo(0, 4);
  return { external, unposted };
}

async function start() {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: 1 });
  return host;
}

const liveStates = () => getWorldContext().pack.states.filter(state => state?.i && !state.removed);

/**
 * Nobility holds a State's ruler and conflict records as references that forbid removing it (the runtime refuses),
 * so the States are measured as States without them.
 */
function releaseNobilityHold(...stateIds: number[]): void {
  for (const id of stateIds) {
    const state = getWorldContext().pack.states[id];
    setRulerId(state, undefined);
    setConflictAuthorizations(state, {});
  }
}

/** Runs `act`, then a month: the month settles with no money residual. */
async function expectSettlesAfter(host: Awaited<ReturnType<typeof start>>, act: () => void): Promise<void> {
  const reports: MonthlySettlementReport[] = [];
  const stopReports = startSettlementReports(report => reports.push(report));
  try {
    act();
    await advanceWorld(host, { months: 1 });
  } finally {
    stopReports();
  }
  expect(reports.length).toBeGreaterThan(0);
  for (const report of reports) expect(report.conservation.money).toBeCloseTo(0, 6);
}

it("removes a State with no successor, handing its money to the towns it leaves", async () => {
  const host = await start();
  const { pack } = getWorldContext();
  const doomed = liveStates()[liveStates().length - 1];
  const provinces = pack.provinces.filter(p => p?.i && !p.removed && p.state === doomed.i).map(p => p.i);
  try {
    releaseNobilityHold(doomed.i);
    await expectSettlesAfter(host, () => {
      const result = measure(() => removeState({ stateId: doomed.i }));
      expect(result).toEqual({ external: expect.closeTo(0, 4), unposted: expect.closeTo(0, 4) });
      for (const id of provinces) expect(`province:${id}` in getLordPurses()).toBe(false);
    });
  } finally {
    host.dispose();
  }
}, 1_200_000);

it("hands over what removed towns, merged States, provinces and markets held", async () => {
  const host = await start();
  const { pack } = getWorldContext();
  expect(liveStates().length).toBeGreaterThanOrEqual(2);
  const settled = (step: string, result: { external: number; unposted: number }) =>
    expect({ step, ...result }).toEqual({
      step,
      external: expect.closeTo(0, 4),
      unposted: expect.closeTo(0, 4)
    });

  try {
    await expectSettlesAfter(host, () => {
      // A town: its households, treasury and guild chests go elsewhere; nothing stays on the removed record.
      const town = pack.burgs.find(
        burg => burg.i && !burg.removed && !burg.capital && burg.market && (burg.treasury ?? 0) > 0
      )!;
      expect(town).toBeDefined();
      settled(
        "town",
        measure(() => removeBurg({ burgId: town.i! }))
      );
      expect(town.treasury ?? 0).toBeCloseTo(0, 6);
      expect(getBurgMarketLedgers().find(ledger => ledger.burgId === town.i)?.householdWealth ?? 0).toBeCloseTo(0, 6);

      // A province alone: its lords' purse goes to its State.
      const province = pack.provinces.find(p => p?.i && !p.removed && liveStates().some(s => s.i === p.state))!;
      expect(province).toBeDefined();
      settled(
        "province",
        measure(() => removeEntity({ kind: "province", entityId: province.i }))
      );
      expect(`province:${province.i}` in getLordPurses()).toBe(false);

      // A merge: the absorbed State keeps no money and owes nothing.
      const [ruling, absorbed] = liveStates();
      releaseNobilityHold(absorbed.i);
      settled(
        "merge",
        measure(() => mergeStates({ rulingStateId: ruling.i, absorbedStateIds: [absorbed.i] }))
      );
      expect([absorbed.treasury ?? 0, absorbed.householdPurse ?? 0, absorbed.publicDebt ?? 0]).toEqual([0, 0, 0]);
      expect(Object.values(absorbed.departmentBalances ?? {}).every(value => value === 0)).toBe(true);

      // Markets: each but the last is absorbed by another.
      while (getMarkets().length > 1) {
        const marketId = getMarkets()[getMarkets().length - 1].i;
        settled(
          `market ${marketId}`,
          measure(() => host.dispatch({ extensionId: "economy", name: "markets.remove", payload: { marketId } }))
        );
      }
    });

    // The last market is wound up: its households' money is kept in custody, in whole cents. (A month with no
    // market is not settled here: a town without a market loses the household ledger its wages recreate.)
    const marketId = getMarkets()[0].i;
    const last = measure(() =>
      host.dispatch({ extensionId: "economy", name: "markets.remove", payload: { marketId } })
    );
    expect(getMarkets()).toHaveLength(0);
    expect(last.unposted).toBeCloseTo(0, 4);
    expect(Math.abs(last.external)).toBeLessThan(0.01 * (pack.burgs.length + 2));
    expect(getBurgMarketLedgers().every(ledger => !ledger.householdWealth)).toBe(true);
  } finally {
    host.dispose();
  }
}, 1_200_000);
