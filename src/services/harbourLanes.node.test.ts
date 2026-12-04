// @vitest-environment node
/**
 * Water lanes on the drawn water, stages H4 and H4b (docs/plan/fmg-harbour-model.md §6, §17, §18),
 * on the golden fixture.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { createNodeSimulationHost } from "../simulation/adapters/node";
import { optionsStore } from "../state/optionsStore";
import { isSeaLane } from "../utils/routeVessel";
import { harbourDiagnostics } from "./harbourDiagnostics";
import { prepareHarbourLanes, seaLaneEdgeOpen, seaLaneGeometry } from "./harbourLanes";
import { deriveHarbours } from "./harbourModel";

async function loadFixture() {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return host;
}

it("lays sea lanes from quay to quay on clear drawn water", async () => {
  const host = await loadFixture();
  const world = host.world;
  const { pack } = world;
  const unit = optionsStore.getState().distanceUnit;
  // As saved (before H4): lanes end at cell-edge anchors and are drawn as curves on to the towns.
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

  // Lay the fixture's sea lanes again along their cell paths, as generation does.
  const seaLanes = pack.routes.filter(isSeaLane);
  const junctions = new Set(
    seaLanes.flatMap(r => [r.cells![0], r.cells!.at(-1)!]).filter(cell => pack.cells.h[cell] < 20)
  );
  let laid = 0;
  for (const route of seaLanes) {
    const path = route.cells!;
    const open = path.every((cell, k) => !k || seaLaneEdgeOpen(lanes, path[k - 1], cell));
    const points = open ? seaLaneGeometry(lanes, path, junctions) : null;
    if (!points) {
      pack.routes.splice(pack.routes.indexOf(route), 1);
      continue;
    }
    laid++;
    // Every cell of the path is named in order, and the lane ends at the ports' quays.
    expect([...new Set(points.map(p => p[2]))]).toEqual([...new Set(path)]);
    for (const end of [points[0], points.at(-1)!])
      if (pack.cells.h[end[2]] >= 20) expect(end.slice(0, 2)).toEqual(lanes.cellQuays.get(end[2]));
    route.points = points;
    route.geometry = "waterMesh";
  }
  expect(laid).toBeGreaterThan(seaLanes.length / 2);
  const after = harbourDiagnostics(world, unit, { detailLimit: 0 }).counts;
  expect(before.laneCrossesLand).toBeGreaterThan(0);
  expect(after.laneCrossesLand).toBe(0);
  expect(after.laneTooCloseToLand).toBe(0);
  host.dispose();
}, 300_000);
