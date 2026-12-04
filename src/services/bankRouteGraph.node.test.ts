// @vitest-environment node
/**
 * Land roads on the bank graph, stage H5 (docs/plan/fmg-harbour-model.md §5.1, §4.1, §20), on the
 * golden fixture: roads regenerated as on a harbour-model map cross rivers only on straight
 * crossings at right angles, and meet their towns at gates on the reserved circle.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { appServices } from "../context/appServices";
import { Routes } from "../generators/routes-generator";
import { createNodeSimulationHost } from "../simulation/adapters/node";
import { optionsStore } from "../state/optionsStore";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { BankRouteGraph, segmentsCross } from "./bankRouteGraph";
import { harbourDiagnostics } from "./harbourDiagnostics";

async function loadFixture() {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return host;
}

it("keeps river banks apart and joins them only by straight crossings", async () => {
  const host = await loadFixture();
  const world = host.world;
  const { pack } = world;
  const unit = optionsStore.getState().distanceUnit;
  world.options.harbourModel = true;
  const bank = new BankRouteGraph(world, unit);
  expect(bank.record.splitCells).toBeGreaterThan(0);
  expect(bank.record.extraNodes).toBeGreaterThanOrEqual(bank.record.splitCells);

  // A town's node is its own point; a node stands in its cell's polygon or on its edge.
  for (const burg of pack.burgs) {
    if (!burg?.i || burg.removed || pack.cells.burg[burg.cell] !== burg.i) continue;
    expect(bank.point(bank.burgNode(burg))).toEqual([burg.x, burg.y]);
  }

  // Every crossing edge is one straight span over exactly one river, at right angles to it.
  let crossings = 0;
  for (let node = 0; node < bank.graph.cells.c.length; node++)
    for (const other of bank.graph.cells.c[node]) {
      if (bank.cellOf(node) !== bank.cellOf(other)) continue;
      const crossing = bank.crossing(node, other)!;
      expect(crossing).not.toBeNull();
      expect(crossing.plan.kind).not.toBe("none");
      expect(bank.crosses(crossing.from, crossing.to)).toBe(true);
      crossings++;
    }
  expect(crossings).toBeGreaterThan(0);
  host.dispose();
}, 300_000);

it("lays harbour-model roads that cross rivers only on their crossings and meet towns at gates", async () => {
  const host = await loadFixture();
  const world = host.world;
  const { pack, grid, seed, options, nameBases, biomesData, notes } = world;
  const unit = optionsStore.getState().distanceUnit;
  options.harbourModel = true;
  // Every town reserves a circle its roads meet (§4.1); the fixture predates the reservation.
  for (const burg of pack.burgs) if (burg?.i && !burg.removed) burg.siteRadiusMeters ??= 300;
  Routes.generate(world, undefined, appServices, { pack, grid, seed, options, nameBases, biomesData, notes });

  const land = pack.routes.filter(r => r.group !== "searoutes");
  expect(land.length).toBeGreaterThan(0);
  expect(land.every(r => r.geometry === "bankGraph")).toBe(true);
  expect(pack.bankRoutes?.gates).toBeGreaterThan(0);
  const counts = harbourDiagnostics(world, unit, { detailLimit: 0 }).counts;
  expect(counts.crossings).toBeGreaterThan(0);
  expect(counts.crossingsOffBridge).toBe(0);
  expect(counts.routeNotAtGate).toBe(0);
  expect(counts.landRouteDanglingEnds).toBe(0);
  // Legs keep to the drawn land (§22): over the drawn sea or a lake only on a town's own ground.
  expect(pack.bankRoutes?.coastCells).toBeGreaterThan(0);
  expect(counts.landRouteOverSea).toBe(counts.landRouteOverSeaAtWetTown);
  expect(counts.landRouteOverLake).toBe(counts.landRouteOverLakeAtWetTown);
  // Wet towns (no river site found) are the only crossings off a right angle.
  expect(counts.crossingSkewOverMax).toBeLessThanOrEqual(pack.bankRoutes?.townsInWater ?? 0);

  // Gates: a town leg longer than nothing ends on the reserved circle.
  const metres = mapUnitMeters(world.distanceScale, unit);
  for (const route of land)
    route.points.forEach((p, i) => {
      const town = pack.burgs.find(b => b?.i && b.cell === p[2] && b.x === p[0] && b.y === p[1]);
      if (!town) return;
      for (const other of [route.points[i - 1], route.points[i + 1]])
        if (other) expect(Math.hypot(other[0] - p[0], other[1] - p[1]) * metres).toBeLessThanOrEqual(300 + 1e-6);
    });
  host.dispose();
}, 300_000);

it("finds touching and crossing segments", () => {
  expect(segmentsCross([0, 0], [2, 2], [0, 2], [2, 0])).toBe(true);
  expect(segmentsCross([0, 0], [1, 0], [0, 1], [1, 1])).toBe(false);
  expect(segmentsCross([0, 0], [1, 0], [1, 0], [1, 1])).toBe(true);
});
