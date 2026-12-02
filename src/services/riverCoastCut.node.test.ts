// @vitest-environment node
/**
 * Rivers end at the drawn coast (docs/plan/fmg-harbour-model.md G2, stage H2), on the golden fixture.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { Rivers } from "../generators/river-generator";
import { createNodeSimulationHost } from "../simulation/adapters/node";
import { optionsStore } from "../state/optionsStore";
import type { Burg } from "../types/models";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { harbourDiagnostics } from "./harbourDiagnostics";
import { regionalRiverGeometry } from "./regionalRiverGeometry";
import { findRiverCoastCut, riverCenterline } from "./riverCoastCut";
import { catmullRomRiverCubics } from "./riverCurveGeometry";
import { resolveRiverCrossingsForRoutes } from "./riverRouteCrossings";
import { SETTLEMENT_RIVER_SETTINGS } from "./settlementRiverSite";
import { drawnShoreNearBurg } from "./waterfrontSettlement";
import { worldRiverGeometrySourceKey } from "./worldRiverGeometry";

it("ends ocean rivers at the drawn coast only on maps with riverMouthAtCoast", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const world = host.world;
  const { pack } = world;
  const unit = optionsStore.getState().distanceUnit;
  const scale = mapUnitMeters(world.distanceScale, unit);
  const meander = (river: (typeof pack.rivers)[number]) =>
    Rivers.addMeandering(river.cells, river.points?.length === river.cells.length ? river.points : null);

  // Saved maps (no option): the river and its geometry key are unchanged.
  expect(world.options.riverMouthAtCoast).toBeUndefined();
  for (const river of pack.rivers) {
    const meandered = meander(river);
    const line = riverCenterline(world, river, meandered);
    expect(line.cut).toBeNull();
    expect(line.points).toBe(meandered);
    expect(line.cubics).toEqual(catmullRomRiverCubics(meandered, 0.1));
    expect(worldRiverGeometrySourceKey(world, river, unit, SETTLEMENT_RIVER_SETTINGS).includes("coast-cut")).toBe(
      false
    );
  }

  world.options.riverMouthAtCoast = true;
  const ocean = pack.rivers.filter(river => {
    const last = river.cells.at(-1)!;
    return last >= 0 && pack.cells.h[last] < 20 && pack.features[pack.cells.f[last]]?.type === "ocean";
  });
  expect(ocean).toHaveLength(26);
  for (const river of ocean) {
    const meandered = meander(river);
    const cut = findRiverCoastCut(world, river, meandered);
    expect(cut, `river ${river.i}`).not.toBeNull();
    const line = riverCenterline(world, river, meandered, undefined, 1, false);
    // The kept curve is the original one, split at the coast: it ends exactly at the cut.
    expect(line.points.at(-1)!.slice(0, 2)).toEqual(cut!.point);
    expect(line.cubics!.at(-1)![3][0]).toBeCloseTo(cut!.point[0], 9);
    expect(line.cubics!.at(-1)![3][1]).toBeCloseTo(cut!.point[1], 9);
    expect(line.cubics).toHaveLength(line.points.length - 1);
    // The physical water keeps a short stretch past the coast (over the drawn sea) for oblique banks.
    const water = riverCenterline(world, river, meandered);
    expect(water.points.length).toBeGreaterThanOrEqual(line.points.length);
    expect(water.points.length).toBeLessThanOrEqual(meandered.length);
    // The cut lies on the drawn coast of the mouth's land.
    const mouth = river.cells.findLast(c => c >= 0 && pack.cells.h[c] >= 20)!;
    const shore = drawnShoreNearBurg(
      world,
      { cell: mouth, x: cut!.point[0], y: cut!.point[1] } as Burg,
      scale,
      1e5,
      new Map()
    );
    expect(shore!.distanceMeters, `river ${river.i}`).toBeLessThan(15);
    expect(worldRiverGeometrySourceKey(world, river, unit, SETTLEMENT_RIVER_SETTINGS).includes("coast-cut")).toBe(true);
  }
  // Every river still has its regional physical geometry.
  for (const river of pack.rivers)
    expect(regionalRiverGeometry(world, river, unit, SETTLEMENT_RIVER_SETTINGS), `river ${river.i}`).not.toHaveProperty(
      "reason"
    );

  // Crossings planned on the cut, curved centreline stand on physical water on the drawn land.
  resolveRiverCrossingsForRoutes(
    world,
    pack.routes.filter(route => route.group !== "searoutes" && !route.lock)
  );
  const { counts } = harbourDiagnostics(world, unit, { detailLimit: 0 });
  expect(counts.crossings).toBeGreaterThan(90);
  expect(counts.crossingsOffPhysicalWater).toBe(0);
  expect(counts.crossingsInSea).toBe(0);
  expect(counts.crossingsUnresolvedGeometry).toBe(0);
  host.dispose();
}, 300_000);
