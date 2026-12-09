// @vitest-environment node
/**
 * The host's debug commands on the golden map (docs/plan/simulation-debug-commands.md §5.1,
 * §5.2, §9): the prerequisite rule holds after raising and lowering, a lowered world advances,
 * pins survive the annual recalculation and a save, and no command draws simulation randomness.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getActiveTechnologyDefinitions } from "@/generators/technologyDefinitions";
import {
  currentTechnologyWorldGates,
  getTechnologyState,
  seedTechnologyStartProfile
} from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast, type TechnologyStage } from "@/generators/technologyTypes";
import { createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import { setErroneousKnowledgeEnabled } from "@/simulation/erroneousKnowledgeSettings";
import type { SimulationHost } from "@/simulation/host";

let host: SimulationHost;
/**
 * The start profile already breaks the rule on this map (gunpowder tradition and maritime start
 * biases seed nodes above prerequisites that stay locked); commands must not add to it.
 */
let startViolations: Set<string>;

beforeAll(async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../tests/fixtures/sim-golden.fmg"));
  host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  setErroneousKnowledgeEnabled(true);
  // Rows for the nodes the setting adds, as the next annual evaluation would seed them.
  seedTechnologyStartProfile();
  startViolations = new Set(prerequisiteViolations());
}, 300_000);

afterAll(() => host?.dispose());

const run = (name: string, payload: unknown) =>
  host.dispatch({ extensionId: "debug", name, payload })?.result as Record<string, unknown> | undefined;

function stage(stateId: number, technologyId: string): TechnologyStage {
  return (
    getTechnologyState().progress.find(row => row.ownerId === stateId && row.technologyId === technologyId)?.stage ??
    "locked"
  );
}

/** §3.2: every node above locked has every prerequisite adopted or more, in every state. */
function prerequisiteViolations(): string[] {
  const graph = getActiveTechnologyDefinitions(currentTechnologyWorldGates());
  const violations: string[] = [];
  for (const row of getTechnologyState().progress) {
    if (row.stage === "locked") continue;
    const def = graph.find(candidate => candidate.id === row.technologyId);
    for (const id of def?.prerequisites ?? []) {
      if (!isTechnologyStageAtLeast(stage(row.ownerId, id), "adopted"))
        violations.push(`${row.ownerId}:${row.technologyId} needs ${id}`);
    }
  }
  return violations;
}

/** Violations the commands added (none expected). */
const newViolations = () => prerequisiteViolations().filter(violation => !startViolations.has(violation));

function liveStateId(): number {
  return host.world.pack.states.find(state => state?.i && !state.removed)!.i;
}

it("raises with prerequisites, lowers with dependents, and undoes a replacement", () => {
  const stateId = liveStateId();
  const rng = JSON.stringify(host.simulation.rng);

  const raised = run("debug.technology.setStage", { stateId, technologyId: "mercurialTherapy", stage: "adopted" });
  expect(stage(stateId, "mercurialTherapy")).toBe("adopted");
  expect(stage(stateId, "humoralTheory")).toMatch(/adopted|diffused/);
  expect(stage(stateId, "apothecaryCompounding")).toMatch(/adopted|diffused/);
  expect((raised?.changes as unknown[] | undefined)?.length).toBeGreaterThan(0);

  run("debug.technology.setStage", { stateId, technologyId: "arsenicalChemotherapy", stage: "adopted" });
  run("debug.technology.setAbandonment", { stateId, technologyId: "mercurialTherapy", abandonment: 0.4 });
  const mercurial = getTechnologyState().progress.find(
    row => row.ownerId === stateId && row.technologyId === "mercurialTherapy"
  )!;
  mercurial.supersededYear = host.simulation.currentYear;

  // germTheory is a prerequisite of arsenicalChemotherapy: lowering it locks the successor, so
  // mercurial therapy was never replaced.
  const lowered = run("debug.technology.setStage", { stateId, technologyId: "germTheory", stage: "locked" });
  expect(stage(stateId, "arsenicalChemotherapy")).toBe("locked");
  expect(lowered?.changes).toEqual(
    expect.arrayContaining([expect.objectContaining({ technologyId: "arsenicalChemotherapy", to: "locked" })])
  );
  expect(mercurial.supersededYear).toBeUndefined();
  expect(mercurial.abandonment).toBeUndefined();

  expect(newViolations()).toEqual([]);
  expect(JSON.stringify(host.simulation.rng)).toBe(rng);
});

it("rejects writes the stage does not allow", () => {
  const stateId = liveStateId();
  run("debug.technology.setStage", { stateId, technologyId: "germTheory", stage: "known" });
  expect(() => run("debug.technology.setDiffusion", { stateId, technologyId: "germTheory", diffusion: 0.5 })).toThrow();
  expect(() =>
    run("debug.technology.setAbandonment", { stateId, technologyId: "germTheory", abandonment: 0.5 })
  ).toThrow();
  expect(() => run("debug.technology.setStage", { stateId, technologyId: "noSuchNode", stage: "known" })).toThrow();
  expect(() => run("debug.technology.setStage", { stateId: 0, technologyId: "germTheory", stage: "known" })).toThrow();
});

it("lowers a whole world, advances a year and keeps pins through recalculation and a save", async () => {
  const stateId = liveStateId();
  run("debug.technology.setWorld", { technologyId: "basicMetallurgy", stage: "known" });
  expect(newViolations()).toEqual([]);

  run("debug.state.setContactMobility", { stateId, value: 0.9, pin: true });
  run("debug.state.setMedicalDoctrine", { stateId, shares: { mercurialTherapy: 0.7 } });

  const burg = host.world.pack.burgs.find(candidate => candidate?.i && !candidate.removed && candidate.state)!;
  run("debug.burg.setPopulation", { burgId: burg.i, population: 120 });
  expect(host.simulation.burgs[burg.i].population).toBe(120);
  expect(host.simulation.burgs[burg.i].demographics?.maleAdults).toBeGreaterThan(0);

  host.advance({ years: 1 });
  expect(newViolations()).toEqual([]);
  const state = host.world.pack.states[stateId];
  expect(state.contactMobility).toBe(0.9);
  // Not pinned: the annual recalculation wrote its own shares.
  expect(state.medicalDoctrine?.mercurialTherapy ?? 0).not.toBe(0.7);

  await host.loadArchive(await host.saveArchive());
  expect(host.simulation.debug?.pins?.states?.[stateId]?.contactMobility).toBe(0.9);

  run("debug.unpin", { command: "debug.state.setContactMobility", id: stateId });
  expect(host.simulation.debug?.pins).toBeUndefined();
  host.advance({ years: 1 });
  expect(host.world.pack.states[stateId].contactMobility).not.toBe(0.9);
  expect(host.simulation.debug?.log.some(entry => entry.command === "debug.unpin")).toBe(true);
}, 300_000);

it("sets a State's form with its usual form name and full name (debug.state.setForm)", () => {
  const state = host.world.pack.states.find(entry => entry.i && !entry.removed && entry.form !== "Republic")!;
  const result = run("debug.state.setForm", { stateId: state.i, form: "Republic" });
  expect(result).toMatchObject({ id: state.i, form: "Republic", formName: "Republic" });
  expect(state.form).toBe("Republic");
  expect(state.formName).toBe("Republic");
  expect(state.fullName).toBe(result?.fullName);
  run("debug.state.setForm", { stateId: state.i, form: "Union", formName: "League" });
  expect([state.form, state.formName]).toEqual(["Union", "League"]);
  expect(() => run("debug.state.setForm", { stateId: state.i, form: "Empire" })).toThrow(/form must be/);
});
