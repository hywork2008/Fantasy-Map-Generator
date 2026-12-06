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
