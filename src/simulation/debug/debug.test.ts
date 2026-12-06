import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simulationContext } from "../../context/simulationContext";
import { worldContext } from "../../context/worldContext";
import type { PackedGraph } from "../../types/PackedGraph";
import { debugFind, registerDebugFinder } from "./debugFind";
import { DEBUG_READ_ARRAY_LIMIT, debugRead } from "./debugRead";
import { type DebugScenarioPorts, runDebugScenario } from "./debugScenario";
import { assertValidDebugState, defineDebugCommand, getDebugLog, resetDebugState } from "./debugState";

const savedPack = worldContext.pack;

beforeEach(() => {
  resetDebugState();
  worldContext.pack = {
    states: [
      { i: 0, name: "Neutrals" },
      { i: 1, name: "A", burgs: 2, rural: 100, urban: 50, area: 10, neighbors: [2] },
      { i: 2, name: "B", burgs: 1, rural: 300, urban: 10, area: 5, neighbors: [1] },
      { i: 3, name: "Gone", removed: true }
    ],
    burgs: [
      0,
      { i: 1, cell: 1, state: 1, population: 5, port: 0, market: 1 },
      { i: 2, cell: 2, state: 1, population: 9, port: 1, capital: 1, market: 1 },
      { i: 3, cell: 4, state: 2, population: 7, port: 0, market: 2 }
    ],
    cells: {
      i: new Uint32Array(5),
      h: new Uint8Array([10, 30, 40, 50, 60]),
      state: new Uint16Array([0, 1, 1, 2, 2]),
      burg: new Uint16Array([0, 1, 2, 0, 3])
    }
  } as unknown as PackedGraph;
});

afterEach(() => {
  worldContext.pack = savedPack;
  resetDebugState();
});

describe("debug command log", () => {
  it("logs a command only when it changed the world", () => {
    let changed = false;
    const command = defineDebugCommand({
      extensionId: "debug",
      name: "debug.test.touch",
      execute: () => ({ changed })
    });
    command.execute({ value: 1 });
    expect(getDebugLog()).toEqual([]);
    changed = true;
    command.execute({ value: 2 });
    expect(getDebugLog()).toMatchObject([{ extensionId: "debug", command: "debug.test.touch", payload: { value: 2 } }]);
    expect(() => assertValidDebugState(simulationContext.debug)).not.toThrow();
  });

  it("rejects a command name outside debug.* and a malformed saved log", () => {
    expect(() =>
      defineDebugCommand({ extensionId: "debug", name: "touch", execute: () => ({ changed: true }) })
    ).toThrow();
    expect(() => assertValidDebugState(undefined)).not.toThrow();
    expect(() => assertValidDebugState({ log: [{ year: 1 }] })).toThrow(/log\[0\]/);
  });
});

describe("debugRead", () => {
  it("reads by path and summarizes typed and long arrays", () => {
    expect(debugRead({ path: "pack.states.1.neighbors" })).toEqual([2]);
    expect(debugRead({ path: "pack.cells.h" })).toEqual({ summary: "array", length: 5, min: 10, max: 60 });
    expect(debugRead({ path: "pack.cells.h", range: [1, 2] })).toEqual([30, 40]);
    (worldContext.pack as unknown as { long: number[] }).long = Array.from(
      { length: DEBUG_READ_ARRAY_LIMIT + 1 },
      (_, i) => i
    );
    expect(debugRead({ path: "pack.long" })).toMatchObject({ summary: "array", min: 0, max: DEBUG_READ_ARRAY_LIMIT });
    expect(() => debugRead({ path: "elsewhere.x" })).toThrow(/pack, world or simulation/);
    expect(() => debugRead({ path: "pack.states.9" })).toThrow(/does not exist/);
  });
});

describe("debugFind", () => {
  it("finds in a fixed order under the conditions", () => {
    expect(debugFind({ kind: "state" })).toEqual({ id: 1 });
    expect(debugFind({ kind: "state", order: "population" })).toEqual({ id: 2 });
    expect(debugFind({ kind: "state", where: { hasPort: true } })).toEqual({ id: 1 });
    expect(debugFind({ kind: "state", where: { neighborOf: 1 } })).toEqual({ id: 2 });
    expect(debugFind({ kind: "burg", where: { state: 1 }, order: "population" })).toEqual({ id: 2 });
    expect(debugFind({ kind: "burg", where: { port: true } })).toEqual({ id: 2 });
    expect(debugFind({ kind: "cell", where: { state: 2, hasBurg: false } })).toEqual({ id: 3 });
    expect(debugFind({ kind: "market", where: { state: 2 } })).toEqual({ id: 2 });
  });

  it("rejects unknown conditions and reports no match", () => {
    expect(() => debugFind({ kind: "burg", where: { porr: true } })).toThrow(/no condition porr/);
    expect(() => debugFind({ kind: "burg", where: { minPopulation: 100 } })).toThrow(/no burg matches/);
    expect(() => debugFind({ kind: "dragon" })).toThrow(/unknown kind/);
  });

  it("asks a registered finder for an extension's records", () => {
    const unregister = registerDebugFinder("character", { keys: [], orders: ["id"], find: () => [42] });
    try {
      expect(debugFind({ kind: "character" })).toEqual({ id: 42 });
    } finally {
      unregister();
    }
  });
});

describe("runDebugScenario", () => {
  function ports(results: Record<string, unknown> = {}) {
    const calls: { extensionId: string; name: string; payload: unknown }[] = [];
    const advances: unknown[] = [];
    const port: DebugScenarioPorts = {
      dispatch: request => {
        calls.push(request as (typeof calls)[number]);
        if (request.name === "debug.mines.fail") throw new Error("no such deposit");
        return { result: results[request.name], changes: {} as never };
      },
      advance: duration => {
        advances.push(duration);
      },
      date: () => "1500-1-1"
    };
    return { port, calls, advances };
  }

  it("binds ids, finds owners, reads and advances in order", async () => {
    const { port, calls, advances } = ports({ "debug.mineral.addDeposit": { id: 7 } });
    const run = await runDebugScenario(
      [
        { command: "debug.find", payload: { kind: "burg", where: { port: true } }, as: "port" },
        { command: "debug.mineral.addDeposit", payload: { cell: 3 }, as: "deposit" },
        { command: "debug.mines.open", payload: { depositId: "$deposit", burgId: "$port" } },
        { command: "setSpecializations", extensionId: "characters", payload: { characterId: 1 } },
        { advance: { years: 1 } },
        { command: "debug.read", payload: { path: "pack.burgs.$port.population" } }
      ],
      port
    );
    expect(run.ok).toBe(true);
    expect(calls).toEqual([
      { extensionId: "economy", name: "debug.mineral.addDeposit", payload: { cell: 3 } },
      { extensionId: "economy", name: "debug.mines.open", payload: { depositId: 7, burgId: 2 } },
      { extensionId: "characters", name: "setSpecializations", payload: { characterId: 1 } }
    ]);
    expect(advances).toEqual([{ years: 1, months: 0, days: 0 }]);
    expect(run.results.at(-1)?.result).toBe(9);
  });

  it("stops at a failing step unless it is optional", async () => {
    const { port, calls } = ports();
    const optional = await runDebugScenario(
      [{ command: "debug.mines.fail", optional: true }, { command: "debug.mines.close" }],
      port
    );
    expect(optional.ok).toBe(false);
    expect(calls.map(call => call.name)).toEqual(["debug.mines.fail", "debug.mines.close"]);

    const stopped = await runDebugScenario(
      [{ command: "debug.mines.open", payload: { depositId: "$missing" } }, { command: "debug.mines.close" }],
      ports().port
    );
    expect(stopped.results).toMatchObject([{ index: 0, ok: false, error: "No earlier step was bound as missing" }]);
    expect((await runDebugScenario([{ command: "touch" }], ports().port)).results[0].error).toMatch(/extensionId/);
    expect((await runDebugScenario([{ advance: { years: 0 } }], ports().port)).ok).toBe(false);
  });
});
