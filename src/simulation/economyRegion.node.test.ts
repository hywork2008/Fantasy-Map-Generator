// @vitest-environment node
/** The region requested for a new map is written to it, saved, and not replaced by the next host's request. */
import { expect, it, vi } from "vitest";
import { createNodeSimulationHost } from "./adapters/node";
import { getEconomyRegionProfile } from "./economyRegion";
import { MARKET_SETTINGS_KEY } from "./marketSettings";
import { worldSettings } from "./worldSettings";

const SMALL_MAP = {
  template: "continents",
  mapScope: "province",
  mapScopeCells: "500",
  mapWidth: "1920",
  mapHeight: "1080"
};

it("keeps the region a map was made with through saving and loading", async () => {
  const first = createNodeSimulationHost({
    extensions: [],
    settings: { ...SMALL_MAP, economyRegionProfile: "japanSengoku" }
  });
  await first.generate({ seed: "3101" });
  expect(first.world.options.economyRegionProfile).toBe("japanSengoku");
  const saved = await first.saveArchive();
  first.dispose();

  const second = createNodeSimulationHost({ extensions: [], settings: SMALL_MAP });
  try {
    await second.generate({ seed: "3101" });
    expect(second.world.options.economyRegionProfile).toBe("europe1300");
    await second.loadArchive(saved);
    expect(getEconomyRegionProfile(second.world)).toBe("japanSengoku");
  } finally {
    second.dispose();
  }
}, 300_000);

it("generates a map without reading the settings of the map open before it", async () => {
  const host = createNodeSimulationHost({ extensions: [], settings: SMALL_MAP });
  try {
    const previous = { [MARKET_SETTINGS_KEY]: "{}" };
    host.simulation.worldSettings = previous;
    const read = vi.spyOn(worldSettings, "getItem");
    const settingsAtRead: unknown[] = [];
    read.mockImplementation(key => {
      settingsAtRead.push(host.simulation.worldSettings);
      return host.simulation.worldSettings?.[key] ?? null;
    });
    await host.generate({ seed: "3101" });
    expect(settingsAtRead.length).toBeGreaterThan(0);
    expect(settingsAtRead.some(settings => settings === previous)).toBe(false);
  } finally {
    vi.restoreAllMocks();
    host.dispose();
  }
}, 300_000);
