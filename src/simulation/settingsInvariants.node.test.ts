// @vitest-environment node
/**
 * The properties the three settings sections exist to guarantee (docs/plan/options-three-sections.md §3.5,
 * K7): a map's values survive a save, do not leak into the next map, leave this host's request,
 * preferences and locks alone, and make the map run the same whatever host opens it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { APP_STORAGE_KEY, LOCKS_STORAGE_KEY } from "@/state/optionLocks";
import { requestAndPreferenceValues } from "@/state/settingWrites";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";
import { diffWorldHashes, hashArchiveBytes } from "./goldenHash";
import type { SimulationHost } from "./host";
import { simulationSettings } from "./ports";

const fixture = (name: string): Uint8Array => {
  const bytes = readFileSync(resolve(__dirname, `../../tests/fixtures/${name}`));
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};

/** Every map value a load establishes: the options, the scales, the world settings and the style preset. */
async function mapValues(host: SimulationHost) {
  const { options, distanceScale, populationRate, urbanization, urbanDensity } = host.world;
  const { decodeAndValidateWorldArchive } = await import("@/runtime/worldArchive");
  const bytes = await host.saveArchive();
  const { document } = await decodeAndValidateWorldArchive({
    blob: new Blob([bytes as BlobPart]),
    header: bytes.subarray(0, 4)
  });
  return JSON.parse(
    JSON.stringify({
      options,
      scales: { distanceScale, populationRate, urbanization, urbanDensity },
      worldSettings: host.simulation.worldSettings,
      stylePreset: document.presentation.stylePreset
    })
  );
}

/** This host's own settings: the request, the preferences and the stored locks and preferences. */
function hostValues() {
  return JSON.parse(
    JSON.stringify({
      values: requestAndPreferenceValues(),
      locks: simulationSettings.getItem(LOCKS_STORAGE_KEY),
      app: simulationSettings.getItem(APP_STORAGE_KEY)
    })
  );
}

it("keeps a map's values across a save and a load, and carries none into the next map", async () => {
  const host = createNodeSimulationHost({ extensions: [] });
  try {
    await host.loadArchive(fixture("sim-golden.fmg"));
    const saved = await host.saveArchive();
    const first = await mapValues(host);

    await host.loadArchive(fixture("master-character-opening.fmg"));
    const other = await mapValues(host);
    expect(other.options.mapName).not.toBe(first.options.mapName);

    // Round trip.
    await host.loadArchive(saved);
    expect(await mapValues(host)).toEqual(first);

    // No cross-map inheritance: a value the first map changed does not reach the next one.
    host.world.options.warFrequency = 7;
    host.world.options.simManpower = !first.options.simManpower;
    await host.loadArchive(fixture("master-character-opening.fmg"));
    expect(await mapValues(host)).toEqual(other);
  } finally {
    host.dispose();
  }
}, 300_000);

it("leaves the request, the preferences and the locks as they were when a map loads", async () => {
  const host = createNodeSimulationHost({
    extensions: [],
    settings: { culturesSet: "darkFantasy", warFrequency: "3", simManpower: "false", uiSize: "1.5" }
  });
  try {
    const before = hostValues();
    await host.loadArchive(fixture("sim-golden.fmg"));
    expect(hostValues()).toEqual(before);
    await host.loadArchive(fixture("master-character-opening.fmg"));
    expect(hostValues()).toEqual(before);
  } finally {
    host.dispose();
  }
}, 300_000);

it("runs a saved map the same in hosts with different locks and preferences", async () => {
  const run = async (settings: Record<string, string>, archive: Uint8Array) => {
    const host = createNodeSimulationHost({ settings });
    try {
      await loadWorld(host, archive);
      await advanceWorld(host, { days: 10 });
      return hashArchiveBytes(await host.saveArchive());
    } finally {
      host.dispose();
    }
  };
  // A map saved by this code carries every map value; the fixture predates some and takes the host's.
  const writer = createNodeSimulationHost({ extensions: [] });
  let archive: Uint8Array;
  try {
    await writer.loadArchive(fixture("sim-golden.fmg"));
    archive = await writer.saveArchive();
  } finally {
    writer.dispose();
  }
  const plain = await run({}, archive);
  const other = await run(
    {
      culturesSet: "darkFantasy",
      warFrequency: "3",
      simManpower: "false",
      heightExponent: "2.1",
      distanceUnit: "mi",
      technologyDevelopmentSpeed: "10",
      uiSize: "1.5",
      "fmg-economy-apply-calibration": "off",
      "fmg-nobility-character-bias": "youngMaleHeavy"
    },
    archive
  );
  expect(diffWorldHashes(plain, other)).toEqual([]);
}, 600_000);
