// @vitest-environment node
/**
 * Harbour-model baseline (docs/plan/fmg-harbour-model.md §7, H0) on the committed golden fixture.
 * The counts pin the fixture's current defects so a change to placement or routing shows up here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { createNodeSimulationHost } from "../simulation/adapters/node";
import { optionsStore } from "../state/optionsStore";
import { harbourDiagnostics } from "./harbourDiagnostics";

it("measures the golden fixture's harbours, lanes, roads and crossings", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const result = harbourDiagnostics(host.world, optionsStore.getState().distanceUnit, { detailLimit: 5 });
  const { counts } = result;

  expect(counts.burgs).toBe(95);
  expect(counts.portFlags).toEqual({ sea: 8, lake: 0, river: 15 });
  // Lanes ending on open water join another lane (a shared trunk): not orphans.
  expect(counts.orphanLanes).toBe(0);
  // Route 68 ends on its town's cell centre, 18 km from the town: the drawn leg crosses land.
  expect(counts.laneCrossesLand).toBe(4);
  expect(result.details.laneCrossesLand).toContainEqual(expect.objectContaining({ route: 68, ends: [43, 58] }));
  // Loading this fixture regenerates its routes. Crossings now lie on the drawn (curved) centreline,
  // so every bridge stands on the physical river water (H2; on the polyline it was 41 of 96), and
  // none lies off the drawn coast.
  expect(counts.crossings).toBe(101);
  expect(counts.crossingsOffPhysicalWater).toBe(0);
  expect(counts.crossingsInSea).toBe(0);
  expect(result.notYetMeasurable).toEqual(["routeNotAtGate", "radiusOverflow"]);
  // H2: both off-cell sea quays lie on the drawn shore of the adjacent water cell.
  expect(result.harbourQuayScope).toBe("cellAndAdjacentWater");
  expect(counts.quaysInAdjacentWater).toBe(2);
  expect(counts.harbourOffShore).toEqual({ sea: 0, lake: 0, river: 0 });
  const strict = harbourDiagnostics(host.world, optionsStore.getState().distanceUnit, {
    detailLimit: 0,
    quayScope: "homeCell"
  });
  expect(strict.counts.harbourOffShore).toEqual({ sea: 2, lake: 0, river: 0 });
  host.dispose();
}, 300_000);
