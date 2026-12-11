// @vitest-environment node
/**
 * `debug.climate.setDisaster` on the golden map (docs/plan/famine-relief-and-discontent.md §7, P0):
 * a forced State takes the stage and its land cells the harvest factor whatever the weather drew,
 * a pin holds through later annual settlements until unpinned, and a one-year pin is dropped by the
 * settlement that used it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  ANNUAL_GATE,
  getHarvestWeatherFactor,
  getSimulationYear,
  setAnnualGateYear
} from "@/extensions/economy/economyContext";
import { ClimateDisasters, getDebugDisasterPins } from "@/extensions/economy/generators/climateDisasters";
import { getFormReliefNorm } from "@/extensions/economy/generators/famineRelief";
import type { State } from "@/extensions/hostTypes";
import { createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import type { SimulationHost } from "@/simulation/host";

let host: SimulationHost;

beforeAll(async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../../tests/fixtures/sim-golden.fmg"));
  host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}, 300_000);

afterAll(() => host?.dispose());

const run = (payload: unknown) =>
  host.dispatch({ extensionId: "economy", name: "debug.climate.setDisaster", payload })?.result as
    | Record<string, unknown>
    | undefined;

/** Runs this year's annual climate settlement again, as if the year had just begun. */
function settleYearAgain(): void {
  setAnnualGateYear(ANNUAL_GATE.climateDisasters, getSimulationYear() - 1);
  expect(ClimateDisasters.settleAnnual(() => [])).toBe(true);
}

function landCells(stateId: number): number[] {
  const { cells } = host.world.pack;
  return Array.from(cells.i).filter(cellId => cells.h[cellId] >= 20 && cells.state[cellId] === stateId);
}

function largestState(): State {
  const states = (host.world.pack.states as State[]).filter(state => state.i && !state.removed);
  return states.sort((a, b) => (b.rural ?? 0) + (b.urban ?? 0) - ((a.rural ?? 0) + (a.urban ?? 0)))[0];
}

it("forces a pinned State's stage and harvest through later settlements until unpinned", () => {
  const state = largestState();
  const result = run({ stateId: state.i, stage: "severe", shortfall: 0.4, pin: true });
  expect(result).toMatchObject({ id: state.i, stage: "severe", shortfall: 0.4, kind: "drought", pin: true });

  const treasuryBefore = state.treasury ?? 0;
  settleYearAgain();
  expect(state.droughtStage).toBe("severe");
  expect(state.droughtSeverity).toBeCloseTo(0.4, 3);
  // Alms and grain stay within the form's share of the treasury (§4.3).
  const paid = (state.lastReliefByMeans?.alms ?? 0) + (state.lastReliefByMeans?.grain ?? 0);
  expect(paid).toBeLessThanOrEqual(treasuryBefore * getFormReliefNorm(state.form).treasuryShare + 0.01);
  // Relief leaves the harvest alone; irrigation may lift a cell above the forced factor.
  const factor = getHarvestWeatherFactor();
  for (const cellId of landCells(state.i)) {
    expect(factor[cellId]).toBeLessThan(1);
    expect(factor[cellId]).toBeGreaterThanOrEqual(0.6 - 1e-6);
  }
  expect(getDebugDisasterPins()).toEqual([{ stateId: state.i, stage: "severe", shortfall: 0.4, kind: "drought" }]);

  settleYearAgain();
  expect(state.droughtStage).toBe("severe");

  host.dispatch({
    extensionId: "debug",
    name: "debug.unpin",
    payload: { command: "debug.climate.setDisaster", id: state.i }
  });
  expect(getDebugDisasterPins()).toEqual([]);
});

it("holds a one-year force for the coming settlement only, then drops it", () => {
  const state = largestState();
  setAnnualGateYear(ANNUAL_GATE.climateDisasters, getSimulationYear() - 1);
  const result = run({ stateId: state.i, stage: "active", shortfall: 0.25, kind: "coldHarvest" });
  expect(result?.appliedNow).toBe(false);
  expect(getDebugDisasterPins()).toHaveLength(1);

  expect(ClimateDisasters.settleAnnual(() => [])).toBe(true);
  expect(state.droughtStage).toBe("active");
  expect(state.coldHarvestStage).toBe("active");
  expect(getDebugDisasterPins()).toEqual([]);
});

it("applies a force at once when this year's settlement has run, spending only the relief still wanted", () => {
  const state = largestState();
  settleYearAgain();
  const spentBefore = state.lastDisasterRelief ?? 0;
  const result = run({ stateId: state.i, stage: "severe", shortfall: 0.5 });
  expect(result?.appliedNow).toBe(true);
  expect(state.droughtStage).toBe("severe");
  expect(state.lastDisasterRelief ?? 0).toBeGreaterThanOrEqual(spentBefore);
  for (const cellId of landCells(state.i)) expect(getHarvestWeatherFactor()[cellId]).toBeLessThan(1);
  expect(getDebugDisasterPins()).toEqual([]);
});

it("rejects a shortfall of 1 or more and an unknown stage", () => {
  const state = largestState();
  expect(() => run({ stateId: state.i, stage: "severe", shortfall: 1 })).toThrow(/shortfall/);
  expect(() => run({ stateId: state.i, stage: "famine", shortfall: 0.3 })).toThrow(/stage/);
});

it("writes the discontent of one town or of every town of a State (P5)", () => {
  const set = (payload: unknown) =>
    host.dispatch({ extensionId: "economy", name: "debug.economy.setBurgDiscontent", payload })?.result as
      | { burgIds: number[]; discontent: number }
      | undefined;
  const state = largestState();
  const towns = host.world.pack.burgs.filter(burg => burg?.i && !burg.removed && burg.state === state.i);
  const all = set({ stateId: state.i, discontent: 85 });
  expect(all?.burgIds.sort()).toEqual(towns.map(burg => burg.i).sort());
  for (const burg of towns) expect(burg.discontent).toBe(85);
  expect(set({ burgId: towns[0].i, discontent: 10 })).toEqual({ burgIds: [towns[0].i], discontent: 10 });
  expect(towns[0].discontent).toBe(10);
  expect(() => set({ stateId: state.i, burgId: towns[0].i, discontent: 10 })).toThrow(/either/);
  expect(() => set({ stateId: state.i, discontent: 101 })).toThrow(/discontent/);
});
