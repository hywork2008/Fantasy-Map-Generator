// @vitest-environment node
/**
 * The check of docs/plan/economy/regeneration-balance.md §4.1 on the markets' regeneration (§5 step 2): read before and
 * after `regenerate` with `target: "markets"`, three times a month apart, the re-partition keeps the money, the
 * claims (less those it cancelled), the goods and the owners, and every account's change is posted to the ledger.
 *
 * REGEN_MAP, REGEN_MONTHS and REGEN_OUT measure another map: the readings are written to REGEN_OUT as JSON lines.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getGoods } from "../extensions/economy/economyContext";
import { startMoneyFlowTotals } from "../extensions/economy/generators/accounts";
import type { RepartitionResult } from "../extensions/economy/generators/marketRegeneration";
import {
  compareRegenerationBalance,
  type RegenerationBalance,
  readRegenerationBalance
} from "../extensions/economy/generators/regenerationBalance";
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
