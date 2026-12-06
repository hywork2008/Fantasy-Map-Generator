// @vitest-environment node
/**
 * Mineral and mine debug commands on the golden map (docs/plan/simulation-debug-commands.md §5.3,
 * §5.4, §9): a deposit placed anywhere is mined, a pinned crew survives the annual reconcile, a
 * given market survives re-anchoring, and the pins survive a save until `debug.unpin`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createNodeSimulationHost, loadWorld } from "../../../simulation/adapters/node";
import { debugFind } from "../../../simulation/debug/debugFind";
import type { SimulationHost } from "../../../simulation/host";
import type { MineOperation, MineralDeposit } from "../generators/mineralResourcesTypes";

let host: SimulationHost;

beforeAll(async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../../tests/fixtures/sim-golden.fmg"));
  host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}, 300_000);

afterAll(() => host?.dispose());

const economy = () => host.simulation.extensions.economy as Record<string, unknown>;
const deposits = () => economy().mineralDeposits as MineralDeposit[];
const mines = () => economy().mineOperations as MineOperation[];
const run = (name: string, payload: unknown) =>
  host.dispatch({ extensionId: "economy", name, payload })?.result as Record<string, unknown> | undefined;

it("opens a pinned mine on a new deposit, keeps it through a year and a save, and unpins it", async () => {
  const { id: stateId } = debugFind({ kind: "state", order: "population" });
  const { id: cell } = debugFind({ kind: "cell", where: { state: stateId, hasBurg: false, hasDeposit: false } });
  const rng = JSON.stringify(host.simulation.rng);

  const added = run("debug.mineral.addDeposit", { cell, commodity: "iron", discovered: true });
  const deposit = deposits().find(candidate => candidate.i === added?.id)!;
  expect(deposit).toMatchObject({ cell, primaryCommodity: "iron", accessibility: 1, discovered: true });
  expect(debugFind({ kind: "deposit", where: { state: stateId, commodity: "iron", hasMine: false } }).id).toBeDefined();

  const opened = run("debug.mines.open", { depositId: deposit.i });
  const mine = mines().find(candidate => candidate.i === opened?.id)!;
  expect(mine.active).toBe(true);
  run("debug.mines.update", { mineId: mine.i, workers: 40, ignoreMarketPrice: true, pin: true });
  expect(mine.debugPin).toEqual({ workers: true, ignoreMarketPrice: true });
  expect(JSON.stringify(host.simulation.rng)).toBe(rng);

  const reserve = deposit.yields[0].reserveTons;
  host.advance({ years: 1 });
  const minedMine = mines().find(candidate => candidate.i === mine.i)!;
  expect(minedMine.workers).toBe(40);
  expect(deposits().find(candidate => candidate.i === deposit.i)!.yields[0].reserveTons).toBeLessThan(reserve);

  await host.loadArchive(await host.saveArchive());
  expect(mines().find(candidate => candidate.i === mine.i)?.debugPin).toEqual({
    workers: true,
    ignoreMarketPrice: true
  });

  host.dispatch({ extensionId: "debug", name: "debug.unpin", payload: { command: "debug.mines.update", id: mine.i } });
  expect(mines().find(candidate => candidate.i === mine.i)?.debugPin).toBeUndefined();
  host.advance({ years: 1 });
  expect(mines().find(candidate => candidate.i === mine.i)?.workers).not.toBe(40);
}, 600_000);

it("keeps a given market through re-anchoring, and removing a deposit stops its mine", () => {
  const { id: cell } = debugFind({ kind: "cell", where: { hasBurg: false, hasDeposit: false } });
  const added = run("debug.mineral.addDeposit", { cell, commodity: "coal" });
  const coverMarket = host.world.pack.burgs.find(burg => burg?.i && !burg.removed && burg.market)!.market!;
  const otherMarket = host.world.pack.burgs.find(
    burg => burg?.i && !burg.removed && burg.market && burg.market !== coverMarket
  )!.market!;
  const opened = run("debug.mines.open", { depositId: added?.id, marketId: otherMarket });
  const mine = mines().find(candidate => candidate.i === opened?.id)!;
  expect(mine).toMatchObject({ marketId: otherMarket, debugPin: { anchor: true } });
  host.advance({ months: 2 });
  expect(mines().find(candidate => candidate.i === mine.i)?.marketId).toBe(otherMarket);

  const removed = run("debug.mineral.removeDeposit", { depositId: added?.id });
  expect(removed?.stoppedMines).toEqual([mine.i]);
  expect(deposits().some(deposit => deposit.i === added?.id)).toBe(false);
  expect(mines().find(candidate => candidate.i === mine.i)?.active).toBe(false);
  expect(() => run("debug.mines.update", { mineId: mine.i, ignoreMarketPrice: true })).toThrow();
  expect(() => run("debug.mineral.addDeposit", { cell, commodity: "unobtainium" })).toThrow();
}, 600_000);
