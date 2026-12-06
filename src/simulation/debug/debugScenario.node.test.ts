// @vitest-environment node
/**
 * A debug scenario runs through the real host (docs/plan/simulation-debug-commands.md §6), and
 * the log of world-changing commands is saved and loaded with the world (§8).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import { defineDebugCommand } from "./debugState";

it("runs commands, advances and reads, and keeps the log across save and load", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  expect(host.simulation.debug).toBeUndefined();

  const unregister = host.api.registerExtensionCommand(
    defineDebugCommand({
      extensionId: "debug",
      name: "debug.state.rename",
      execute: payload => {
        const { stateId, name } = payload as { stateId: number; name: string };
        host.world.pack.states[stateId].name = name;
        return { changed: true, result: { id: stateId } };
      }
    })
  );
  try {
    const startDay = host.simulation.currentDay;
    const run = await host.runDebugScenario([
      { command: "debug.find", payload: { kind: "state", order: "population" }, as: "largest" },
      { command: "debug.state.rename", payload: { stateId: "$largest", name: "Debugland" }, as: "renamed" },
      { advance: { days: 2 } },
      { command: "debug.read", payload: { path: "pack.states" }, optional: true },
      { command: "debug.find", payload: { kind: "burg", where: { state: "$renamed" } } }
    ]);
    expect(run.results.filter(result => !result.ok)).toEqual([]);
    expect(host.simulation.currentDay).not.toBe(startDay);
    const stateId = run.results[0].result as { id: number };
    expect(host.world.pack.states[stateId.id].name).toBe("Debugland");
    expect(host.simulation.debug?.log).toMatchObject([
      { extensionId: "debug", command: "debug.state.rename", payload: { stateId: stateId.id, name: "Debugland" } }
    ]);

    await host.loadArchive(await host.saveArchive());
    expect(host.simulation.debug?.log).toHaveLength(1);
  } finally {
    unregister();
    host.dispose();
  }
}, 300_000);
