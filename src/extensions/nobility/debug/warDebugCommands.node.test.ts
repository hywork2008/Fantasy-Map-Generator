// @vitest-environment node
/**
 * `debug.war.start` / `debug.war.end` on the golden map (docs/plan/war-status-review.md §12): the
 * command's goal survives the planner's day and is a war to the economy (`isStateInActiveConflict`)
 * once troops march on it (autonomous, §13) or at once (player-directed), and ends cleanly. Peace
 * mode refuses it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isStateInActiveConflict } from "@/generators/activeConflict";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import type { SimulationHost } from "@/simulation/host";

const ROOT = resolve(__dirname, "../../../..");
let host: SimulationHost;
let attacker = 0;
let defender = 0;

beforeAll(async () => {
  const bytes = readFileSync(resolve(ROOT, "tests/fixtures/sim-golden.fmg"));
  host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const { states, burgs } = host.world.pack;
  const withTowns = states.filter(
    state => state.i && !state.removed && burgs.some(burg => burg?.i && !burg.removed && burg.state === state.i)
  );
  [attacker, defender] = withTowns.map(state => state.i);
}, 300_000);

afterAll(() => host?.dispose());

const war = (name: "debug.war.start" | "debug.war.end", payload: unknown) =>
  host.dispatch({ extensionId: "nobility", name, payload })?.result as Record<string, unknown>;
const setMode = (mode: string) => {
  (host.world.options as { conflictAutonomy?: string }).conflictAutonomy = mode;
};
const relation = (from: number, to: number) => host.world.pack.states[from].diplomacy?.[to];

it("refuses peace mode, one State and a town of another State", () => {
  setMode("peace");
  expect(() => war("debug.war.start", { attackerStateId: attacker, defenderStateId: defender })).toThrow(/peace/);
  setMode("autonomous");
  expect(() => war("debug.war.start", { attackerStateId: attacker, defenderStateId: attacker })).toThrow(/different/);
  const ownTown = host.world.pack.burgs.find(burg => burg?.i && !burg.removed && burg.state === attacker);
  expect(() =>
    war("debug.war.start", { attackerStateId: attacker, defenderStateId: defender, targetBurgId: ownTown?.i })
  ).toThrow(/not a live town/);
});

it("starts an autonomous war that the economy counts and the planner keeps, then ends it", async () => {
  setMode("autonomous");
  const started = war("debug.war.start", { attackerStateId: attacker, defenderStateId: defender });
  const target = host.world.pack.burgs[started.targetBurgId as number];
  expect(target.state).toBe(defender);
  expect(relation(attacker, defender)).toBe("Enemy");
  expect(relation(defender, attacker)).toBe("Enemy");
  const goal = () => host.simulation.strategicGoals[attacker]?.find(goal => goal.targetBurg === started.targetBurgId);
  expect(goal()).toMatchObject({ tension: 100, targetState: defender });

  // At war once the attacker's troops march on the town (war-status-review.md §13).
  await advanceWorld(host, { days: 1 });
  expect(goal()?.tension).toBe(100);
  const marching = host.world.pack.states[attacker].military?.some(
    regiment => regiment.a > 0 && (regiment.goalTargetBurg === target.i || regiment.destinationCell === target.cell)
  );
  expect(marching).toBe(true);
  expect(isStateInActiveConflict(attacker)).toBe(true);
  expect(isStateInActiveConflict(defender)).toBe(true);

  const ended = war("debug.war.end", { attackerStateId: attacker, defenderStateId: defender });
  expect(ended.removedGoals).toBeGreaterThanOrEqual(1);
  expect(relation(attacker, defender)).toBe("Neutral");
  expect(host.simulation.strategicGoals[attacker]?.some(goal => goal.targetState === defender) ?? false).toBe(false);
});

it("starts a player-directed war through a player authorization", () => {
  setMode("playerDirected");
  expect(isStateInActiveConflict(attacker)).toBe(false);
  war("debug.war.start", { attackerStateId: attacker, defenderStateId: defender });
  expect(isStateInActiveConflict(attacker)).toBe(true);
  expect(isStateInActiveConflict(defender)).toBe(true);
  war("debug.war.end", { attackerStateId: attacker, defenderStateId: defender, relation: "Rival" });
  expect(isStateInActiveConflict(attacker)).toBe(false);
  expect(relation(defender, attacker)).toBe("Rival");
});

it("sets the ruler's compassion that petitions read, and scenario steps find both families (P5)", async () => {
  const { getRulerCompassion } = await import("@/extensions/economy/generators/famineRelief");
  const state = host.world.pack.states[attacker];
  const result = host.dispatch({
    extensionId: "nobility",
    name: "debug.ruler.setPersonality",
    payload: { stateId: attacker, personality: { compassion: 90 } }
  })?.result as Record<string, unknown>;
  expect(result).toMatchObject({ id: attacker, personality: { compassion: 90 } });
  expect(getRulerCompassion(state)).toBe(90);
  const scenario = await host.runDebugScenario([
    { command: "debug.ruler.setPersonality", payload: { stateId: attacker, personality: { compassion: 20 } } },
    { command: "debug.war.end", payload: { attackerStateId: attacker, defenderStateId: defender } }
  ]);
  expect(scenario.ok).toBe(true);
  expect(getRulerCompassion(state)).toBe(20);
  expect(() =>
    host.dispatch({
      extensionId: "nobility",
      name: "debug.ruler.setPersonality",
      payload: { stateId: attacker, personality: { charm: 50 } }
    })
  ).toThrow(/Unknown personality trait/);
});
