// @vitest-environment node
/**
 * Quarries, volcanic works, builders and mines trade on the market that serves their site as soon as the catchments
 * are redrawn (settlement-remaining-tasks.md T16, T17): after a month whose settlement dissolved a market, right after
 * the Markets dialog removes or adds one, and when a promoted town founds one. The January hiring review and the inns
 * run before the next month's settlement re-anchors them, so a number left over until then would price on the old (or
 * a removed) market.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getMineOperations, getMineralDeposits } from "@/extensions/economy/context/industry";
import {
  getConstructionOperations,
  getMarketCellColumn,
  getMarkets,
  getQuarryOperations,
  getVolcanicOperations,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { canMarketCrewWorks } from "@/extensions/economy/generators/basicEmployment";
import { Burgs } from "@/generators/burgs-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";
import { simEvents } from "./events";
import { MARKET_SETTINGS_KEY } from "./marketSettings";
import { worldSettings } from "./worldSettings";

/**
 * Works whose market is not the one serving their burg (or, for a mine at work, its deposit's cell, unless that
 * market cannot crew it and it stays with the one that did: docs/plan/arms-stockpile.md §9.13 H30).
 */
function misanchored(): string[] {
  const { burgs } = getWorldContext().pack;
  const column = getMarketCellColumn();
  const off: string[] = [];
  for (const [kind, operations] of [
    ["quarry", getQuarryOperations()],
    ["volcanic", getVolcanicOperations()],
    ["construction", getConstructionOperations()]
  ] as const) {
    for (const operation of operations) {
      const burg = burgs[operation.burgId];
      if (burg && !burg.removed && operation.marketId !== (column[burg.cell] || burg.market || 0))
        off.push(`${kind} ${operation.i}`);
    }
  }
  const deposits = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  for (const mine of getMineOperations()) {
    const deposit = deposits.get(mine.depositId);
    if (!mine.active || !deposit || deposit.exhausted || !column[deposit.cell]) continue;
    if (mine.marketId === column[deposit.cell]) continue;
    const kept =
      getMarkets().some(market => market.i === mine.marketId) && !canMarketCrewWorks(column[deposit.cell], [mine]);
    if (!kept) off.push(`mine ${mine.i}`);
  }
  return off;
}

/** How many works trade on `marketId`, so a test can see it moved something. */
const worksOn = (marketId: number) =>
  [...getQuarryOperations(), ...getConstructionOperations()].filter(operation => operation.marketId === marketId)
    .length;

it("moves the works to their market after a dissolution and the Markets dialog's remove and add", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  try {
    // The month's settlement dissolves its first low-wealth market (market 5 on this map) after production.
    worldSettings.setItem(
      MARKET_SETTINGS_KEY,
      JSON.stringify({ dissolveWealthShare: 1, dissolveMonths: 1, dissolveCargo: "handOver" })
    );
    const before = getMarkets().map(market => market.i);
    await advanceWorld(host, { months: 1 });
    const gone = before.filter(id => !getMarkets().some(market => market.i === id));
    expect(gone).toHaveLength(1);
    expect(misanchored()).toEqual([]);

    const removed = getMarkets()[getMarkets().length - 1];
    expect(worksOn(removed.i)).toBeGreaterThan(0);
    host.dispatch({ extensionId: "economy", name: "markets.remove", payload: { marketId: removed.i } });
    expect(getMarkets().some(market => market.i === removed.i)).toBe(false);
    expect(misanchored()).toEqual([]);

    // A market on a town with its own works, away from the other centres.
    const centers = new Set(getMarkets().map(market => market.centerBurgId));
    const town = getQuarryOperations().find(operation => !centers.has(operation.burgId))!.burgId;
    const commit = host.dispatch({ extensionId: "economy", name: "markets.add", payload: { burgId: town } });
    const added = (commit?.result as { marketId: number } | undefined)?.marketId ?? 0;
    expect(worksOn(added)).toBeGreaterThan(0);
    expect(misanchored()).toEqual([]);
  } finally {
    host.dispose();
  }
}, 300_000);

it("moves the works to their market as soon as a promoted town founds one", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  try {
    // On 1066-1-1 this map promotes a town on cell 1388 (state 2) that founds a market and takes a quarry town from
    // its neighbour. Found the same town on the first day instead of running two years; the January hiring review
    // runs right after the promotion, before the month's settlement re-anchors anything.
    const cellId = 1388;
    const { cells, burgs } = getWorldContext().pack;
    const anchors = () =>
      [...getQuarryOperations(), ...getConstructionOperations()].map(operation => operation.marketId).join();
    const before = anchors();
    const { burgId } = Burgs.add(cells.p[cellId], { routeStateId: 2, developPort: true });
    expect(burgs[burgId].cell).toBe(cellId);
    simEvents.dispatchEvent(new CustomEvent("fmg:settlement-promoted", { detail: { burgId, cellId, stateId: 2 } }));
    expect(getMarkets().some(market => market.centerBurgId === burgId)).toBe(true);
    expect(anchors()).not.toBe(before);
    expect(misanchored()).toEqual([]);
  } finally {
    host.dispose();
  }
}, 300_000);
