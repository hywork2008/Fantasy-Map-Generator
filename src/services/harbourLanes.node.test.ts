// @vitest-environment node
/**
 * Water lanes from quay to quay, stage H4 (docs/plan/fmg-harbour-model.md §6, G6), on the golden fixture.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { createNodeSimulationHost } from "../simulation/adapters/node";
import { optionsStore } from "../state/optionsStore";
import { isSeaLane } from "../utils/routeVessel";
import { harbourDiagnostics } from "./harbourDiagnostics";
import { keepLaneOffLand, prepareHarbourLanes } from "./harbourLanes";
import { deriveHarbours } from "./harbourModel";

async function loadFixture() {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return host;
}

it("ends sea lanes at sea quays and keeps the drawn lanes off the drawn land", async () => {
  const host = await loadFixture();
  const world = host.world;
  const { pack } = world;
  const unit = optionsStore.getState().distanceUnit;
  // As saved (before H4): lanes end at cell-edge anchors and are drawn on to the towns.
  const before = harbourDiagnostics(world, unit, { detailLimit: 0 }).counts;
  world.options.harbourModel = true;

  const lanes = prepareHarbourLanes(world, unit);
  const seaQuays = new Map(
    deriveHarbours(world, unit)
      .filter(h => h.kind === "sea" || h.kind === "estuary")
      .map(h => [h.burg, h.frontages.find(f => f.kind === "sea")?.quay])
  );
  expect(lanes.quays.size).toBeGreaterThan(0);
  // Every lane quay is its harbour's sea quay, on the drawn shore.
  for (const [burg, quay] of lanes.quays) expect(quay).toEqual(seaQuays.get(burg));
  expect(lanes.quays.size + Object.values(lanes.rejected).reduce((a, b) => a + b, 0)).toBe(seaQuays.size);

  // Re-end the fixture's sea lanes at their quays (as generation does), then keep them off land.
  let ends = 0;
  for (const route of pack.routes.filter(isSeaLane)) {
    const points = route.points.map(p => {
      const quay = lanes.cellQuays.get(p[2]);
      if (!quay) return p;
      ends++;
      return [quay[0], quay[1], p[2]] as [number, number, number];
    });
    const kept = keepLaneOffLand(lanes, points);
    // The lane still starts and ends where it did: only interior points are added or moved.
    expect(kept.points[0]).toEqual(points[0]);
    expect(kept.points.at(-1)).toEqual(points.at(-1));
    route.points = kept.points;
  }
  expect(ends).toBeGreaterThan(0);
  const after = harbourDiagnostics(world, unit, { detailLimit: 0 }).counts;
  expect(before.laneCrossesLand).toBeGreaterThan(0);
  expect(after.laneCrossesLand).toBe(0);
  expect(after.seaLanes).toBe(before.seaLanes);
  host.dispose();
}, 300_000);
