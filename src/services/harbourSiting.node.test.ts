// @vitest-environment node
/**
 * Harbour siting, stage H3 (docs/plan/fmg-harbour-model.md G3–G5), on the golden fixture.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { createNodeSimulationHost } from "../simulation/adapters/node";
import { optionsStore } from "../state/optionsStore";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { cellAtPoint, deriveHarbours } from "./harbourModel";
import {
  HARBOUR_RESERVATION_FACTOR,
  reservationRadiusMeters,
  settleHarbourPorts,
  sitedShoreTown
} from "./harbourSiting";
import { burgCityRadiusMeters, waterfrontRadiusMeters } from "./waterfrontSettlement";

async function loadFixture() {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return host;
}

it("sites a pinned-coast harbour town for its reserved radius inside its own cell", async () => {
  const host = await loadFixture();
  const world = host.world;
  world.options.portCoastPlacement = "pinned";
  const scale = mapUnitMeters(world.distanceScale, optionsStore.getState().distanceUnit);
  const { pack } = world;
  const sea = pack.burgs.filter(b => b?.i && b.port && pack.cells.haven[b.cell]);
  expect(sea.length).toBeGreaterThan(0);
  for (const burg of sea) {
    const haven = pack.cells.haven[burg.cell];
    const shared = pack.cells.v[burg.cell].filter(v => pack.vertices.c[v].includes(haven));
    if (shared.length !== 2) continue;
    const [a, b] = shared.map(v => pack.vertices.p[v]);
    const edge: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const population = (burg.population ?? 0) * world.populationRate * world.urbanization;
    const radius = reservationRadiusMeters(pack, burg, population);
    // Rres is the radius of the provisional population × the reservation factor.
    expect(radius).toBeGreaterThanOrEqual(burgCityRadiusMeters(pack, burg, world.populationRate, world.urbanization));
    expect(HARBOUR_RESERVATION_FACTOR).toBe(1.25);
    const sited = sitedShoreTown(world, burg.cell, haven, edge, radius, scale, new Map());
    expect(sited, `burg ${burg.i}`).not.toBeNull();
    expect(sited!.quay).toEqual(edge);
    expect(cellAtPoint(world, sited!.point[0], sited!.point[1], burg.cell)).toBe(burg.cell);
    // The reserved town reaches the quay strip: centre Rres − min(20 m, Rres/4) from the quay.
    const distance = Math.hypot(sited!.point[0] - edge[0], sited!.point[1] - edge[1]) * scale;
    expect(distance).toBeLessThanOrEqual(radius - Math.min(20, radius / 4) + 1);
  }
  host.dispose();
}, 300_000);

it("drops only the frontages that fail, and checks a harbour-model town against its reserved radius", async () => {
  const host = await loadFixture();
  const world = host.world;
  const { pack } = world;
  const unit = optionsStore.getState().distanceUnit;
  world.options.harbourModel = true;

  const burg = pack.burgs.find(b => b?.i && b.port && pack.cells.haven[b.cell])!;
  expect(waterfrontRadiusMeters(world, burg)).toBe(
    burgCityRadiusMeters(pack, burg, world.populationRate, world.urbanization)
  );
  burg.siteRadiusMeters = 999;
  expect(waterfrontRadiusMeters(world, burg)).toBe(999);
  delete burg.siteRadiusMeters;

  // Town-cell-only quays: the fixture's two sea quays on the adjacent water cell fail H2.
  world.options.harbourQuayScope = "homeCell";
  const failing = deriveHarbours(world, unit).filter(h => h.status === "invalid");
  expect(failing).toHaveLength(2);
  const result = settleHarbourPorts(world, unit);
  // The two fail first; dropping them un-pins their coast edges, which moves a neighbour's
  // drawn shore off its cell too, and the next pass drops that one.
  expect(result.dropped + result.narrowed).toBe(3);
  expect(Object.values(result.reasons).reduce((a, b) => a + b, 0)).toBe(3);
  for (const harbour of failing) {
    const town = pack.burgs[harbour.burg];
    expect(town.waterAccess?.port.sea).toBe(false);
  }
  expect(deriveHarbours(world, unit).filter(h => h.status === "invalid")).toHaveLength(0);
  host.dispose();
}, 300_000);
