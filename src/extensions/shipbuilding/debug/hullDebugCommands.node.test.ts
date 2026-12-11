// @vitest-environment node
/**
 * `debug.fleet.setTarget` and the shipyard find conditions on the golden map
 * (docs/plan/payment-verification-scenarios.md §3.2, §3.3): the scenario file finds a State yard,
 * raising the target lays a hull down there, and a treasury pinned at 0 holds the yard for want of money.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getShipbuildingRuntimeState } from "@/extensions/shipbuilding/shipbuildingContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import type { DebugScenarioStep } from "@/simulation/debug/debugScenario";
import type { SimulationHost } from "@/simulation/host";

const ROOT = resolve(__dirname, "../../../..");
let host: SimulationHost;

beforeAll(async () => {
  const bytes = readFileSync(resolve(ROOT, "tests/fixtures/sim-golden.fmg"));
  host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}, 300_000);

afterAll(() => host?.dispose());

const scenario = (name: string): DebugScenarioStep[] =>
  JSON.parse(readFileSync(resolve(ROOT, "docs/analytics/inputs/scenarios", name), "utf8"));

const setTarget = (payload: unknown) =>
  host.dispatch({ extensionId: "shipbuilding", name: "debug.fleet.setTarget", payload })?.result;

it("refuses a State without a State yard and a payload with both or neither of target and shortfall", async () => {
  const found = await host.runDebugScenario([
    { command: "debug.find", payload: { kind: "state", where: { hasStateShipyard: false } }, as: "state" }
  ]);
  const stateId = (found.results[0].result as { id: number }).id;
  expect(() => setTarget({ stateId, shortfall: 1 })).toThrow(/no State shipyard/);
  expect(() => setTarget({ stateId: 1, target: 3, shortfall: 1 })).toThrow(/either/);
  expect(() => setTarget({ stateId: 1 })).toThrow(/either/);
  const typo = await host.runDebugScenario([
    { command: "debug.find", payload: { kind: "burg", where: { shipyard: "navy" } } }
  ]);
  expect(typo.results[0].error).toMatch(/shipyard must be/);
});

it("raises the fleet target by a shortfall, and the State yard lays a hull down", async () => {
  const run = await host.runDebugScenario(scenario("state-yard-short.json"));
  expect(run.ok).toBe(true);
  const [state, yard, market, target] = run.results.map(result => result.result as Record<string, number>);
  expect(host.world.pack.burgs[yard.id]).toMatchObject({ state: state.id, market: market.id });
  expect(target).toMatchObject({ id: state.id, target: target.fleet + 1 });
  expect(getShipbuildingRuntimeState().stateFleetTargets?.[state.id]).toBe(target.fleet + 1);
  // The world keeps its debug mark (simulation-debug-commands.md §8).
  expect(host.simulation.debug?.log.some(entry => entry.command === "debug.fleet.setTarget")).toBe(true);

  await advanceWorld(host, { days: 5 });
  const entry = getShipbuildingRuntimeState().queues[yard.id];
  expect(entry?.owner).toBe("state");
  expect((entry?.progress ?? 0) + (entry?.pendingWorkPoints ?? 0)).toBeGreaterThan(0);

  // With the treasury pinned at 0 the yard stops at its first draw of materials for want of money. The
  // materials are checked before the money, so the sails the first scenario took away come back, and
  // the nails the hull takes (ship-value.md §6.5) are there whether the market's smiths made them yet.
  const noFunds = await host.runDebugScenario(scenario("state-yard-no-funds.json"));
  expect(noFunds.ok).toBe(true);
  for (const good of ["Sails", "Nails"])
    host.dispatch({
      extensionId: "economy",
      name: "debug.markets.setStock",
      payload: { marketId: market.id, good, units: 1000 }
    });
  const yardEntry = () => getShipbuildingRuntimeState().queues[yard.id];
  for (let day = 0; day < 60 && yardEntry()?.blockedReason !== "insufficientFunds"; day++)
    await advanceWorld(host, { days: 1 });
  expect(host.world.pack.states[state.id].treasury).toBe(0);
  expect(yardEntry()?.blockedReason).toBe("insufficientFunds");
}, 300_000);
