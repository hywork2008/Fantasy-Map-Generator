// @vitest-environment node
/**
 * A world advanced earlier in the same page must not change how another world advances
 * (docs/plan/world-teardown.md §2.7, T1). WorldRuntime keeps the same world objects across a
 * replace, so module caches keyed on them, or on the date alone, must be dropped by the world
 * teardown (src/runtime/worldTeardown.ts) for the next load to advance like a fresh page.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";
import { diffWorldHashes, hashArchiveBytes } from "./goldenHash";

it("advances a load like a fresh page after another world ran past the same dates", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const fixture = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const run = async (days: number) => {
    const host = createNodeSimulationHost();
    await loadWorld(host, fixture);
    await advanceWorld(host, { days });
    const saved = await host.saveArchive();
    host.dispose();
    return hashArchiveBytes(saved);
  };
  // 31 days: through January's settlement, which reads the trade routes, ports and seasons.
  const fresh = await run(31);
  // Past the next 1 January: annual gates, paved roads and the next year's caches.
  await run(366);
  expect(diffWorldHashes(fresh, await run(31))).toEqual([]);
}, 600_000);
