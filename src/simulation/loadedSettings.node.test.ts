// @vitest-environment node
/**
 * `--settings` reaches the generation request and the locks, so an older map the Node host loads fills its missing map
 * values from them, as a browser fills them from its stored values (options-three-sections.md K2).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { testSettings } from "@/test-support/settings";
import { createNodeSimulationHost, seedOptionsFromSettings } from "./adapters/node";

it("fills a culture set the map lacks from --settings", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [], settings: { culturesSet: "darkFantasy" } });
  try {
    expect(testSettings().culturesSet).toBe("darkFantasy");
    await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    expect(host.world.options.culturesSet).toBe("darkFantasy");
  } finally {
    host.dispose();
  }
}, 300_000);

it("reads values as the setting's type and rejects unreadable ones", () => {
  seedOptionsFromSettings({ dangerEnabled: "true", warFrequency: "2", "fmg-money-supply": "on" });
  expect(testSettings().dangerEnabled).toBe(true);
  expect(testSettings().warFrequency).toBe(2);
  expect(() => seedOptionsFromSettings({ points: "many" })).toThrow(/points/);
});

it("starts every value it is not given from the default, not from an earlier host's", () => {
  seedOptionsFromSettings({ culturesSet: "darkFantasy", uiSize: "1.5" });
  seedOptionsFromSettings({});
  expect(testSettings().culturesSet).toBe("world");
  expect(testSettings().uiSize).toBe(1);
});

it("keeps the values a map saved since K3 carries, whatever the host's", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const first = createNodeSimulationHost({ extensions: [] });
  await first.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const saved = await first.saveArchive();
  const { simManpower, heightExponent, warFrequency } = first.world.options;
  first.dispose();
  const host = createNodeSimulationHost({
    extensions: [],
    settings: { simManpower: "false", heightExponent: "2.1", warFrequency: "3", "fmg-economy-apply-calibration": "off" }
  });
  try {
    await host.loadArchive(saved);
    expect(simManpower).toBe(true);
    expect(host.world.options).toMatchObject({ simManpower, heightExponent, warFrequency });
    expect(host.simulation.worldSettings).toMatchObject({ "fmg-economy-apply-calibration": "on" });
  } finally {
    host.dispose();
  }
}, 300_000);

it("gives the emblems of an archive saved without a charge one that every later load repeats", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  try {
    await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const readCharge = (i: number) => host.world.pack.states[i].coa?.charges?.[0].charge;
    const state = host.world.pack.states.find(({ i, removed, coa }) => i && !removed && coa?.charges?.length);
    if (!state?.coa?.charges) throw new Error("The fixture has no state with a charge");
    const { i } = state;
    delete (state.coa.charges[0] as { charge?: string }).charge;
    const broken = await host.saveArchive();

    await host.loadArchive(broken);
    const repaired = readCharge(i);
    expect(repaired).toMatch(/^[a-z]\w+$/i);
    expect(repaired).not.toBe("undefined");
    await host.loadArchive(broken);
    expect(readCharge(i)).toBe(repaired);
  } finally {
    host.dispose();
  }
}, 300_000);
