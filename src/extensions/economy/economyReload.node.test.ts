// @vitest-environment node
/**
 * A new map saved in the middle of a month goes on as if it had not been (docs/analytics/reload-reproducibility-20261223.md).
 * The golden fixture has no month of the current Economy behind it, so its test (reloadReproducibility.node.test.ts)
 * sees less of what a month leaves for the next.
 */
import { expect, it } from "vitest";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import { diffWorldHashes, hashArchiveBytes } from "@/simulation/goldenHash";

/**
 * The day of the save and the days it goes on for. The first is a new map's first spring; by the second, past a year,
 * towns, ports and roads have been added, which caches made before them miss
 * (docs/analytics/reload-shipyards-and-routes-20261227.md).
 */
const SAVES = [
  { day: 45, days: 45 },
  { day: 410, days: 31 }
];

it("goes on from a save within a month exactly as without it", async () => {
  const start = createNodeSimulationHost({
    settings: {
      template: "continents",
      mapScope: "province",
      mapScopeCells: "500",
      mapWidth: "1920",
      mapHeight: "1080",
      culturesSet: "european",
      initialSettlementPattern: "standard",
      historicalPeriod: "lateMedieval",
      latitude: "38",
      prec: "50"
    }
  });
  await start.generate({ seed: "3102" });
  const runs = [];
  let today = 0;
  for (const { day, days } of SAVES) {
    await advanceWorld(start, { days: day - today });
    const saved = await start.saveArchive();
    await advanceWorld(start, { days });
    today = day + days;
    runs.push({ day, days, saved, straight: await hashArchiveBytes(await start.saveArchive()) });
  }
  start.dispose();

  const differing: Record<string, string[]> = {};
  for (const { day, days, saved, straight } of runs) {
    const reloaded = createNodeSimulationHost();
    await loadWorld(reloaded, saved);
    await advanceWorld(reloaded, { days });
    differing[`day ${day}`] = diffWorldHashes(straight, await hashArchiveBytes(await reloaded.saveArchive()));
    reloaded.dispose();
  }
  expect(differing).toEqual({ "day 45": [], "day 410": [] });
}, 300_000);
