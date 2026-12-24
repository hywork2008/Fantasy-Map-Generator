// @vitest-environment node
/**
 * A new map saved in the middle of a month goes on as if it had not been (docs/analytics/reload-reproducibility-20261223.md).
 * The golden fixture has no month of the current Economy behind it, so its test (reloadReproducibility.node.test.ts)
 * sees less of what a month leaves for the next.
 */
import { expect, it } from "vitest";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import { diffWorldHashes, hashArchiveBytes } from "@/simulation/goldenHash";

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
  await advanceWorld(start, { days: 45 });
  const saved = await start.saveArchive();
  await advanceWorld(start, { days: 45 });
  const straight = await hashArchiveBytes(await start.saveArchive());
  start.dispose();

  const reloaded = createNodeSimulationHost();
  await loadWorld(reloaded, saved);
  await advanceWorld(reloaded, { days: 45 });
  const continued = await hashArchiveBytes(await reloaded.saveArchive());
  reloaded.dispose();
  expect(diffWorldHashes(straight, continued)).toEqual([]);
}, 300_000);
