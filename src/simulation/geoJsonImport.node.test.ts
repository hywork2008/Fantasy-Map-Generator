// @vitest-environment node
/**
 * Applying a GeoJSON import to a whole world (docs/plan/geojson-importer.md §6, Phase G2). Loading the world takes
 * most of the time, so the tests share it, in order: a failed import, one that succeeds, and another over it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { MINING_TOWN_GROUP } from "@/generators/burgDemographics";
import { planGeoJsonImport } from "@/generators/geoJsonPlan";
import { parseGeoJsonImport } from "@/io/geoJsonImport";
import {
  DEFAULT_GEO_JSON_APPLY_OPTIONS,
  type GeoJsonApplyOptions,
  type GeoJsonApplyRequest
} from "@/types/geoJsonApply";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";
import { simEvents } from "./events";
import { importGeoJsonIntoWorld } from "./geoJsonImport";
import type { SimulationHost } from "./host";

const MAP = resolve(__dirname, "../../tests/fixtures/sim-golden.fmg");
let host: SimulationHost;

beforeAll(async () => {
  const bytes = readFileSync(MAP);
  host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}, 120_000);
afterAll(() => host.dispose());

/** Three realms side by side, in the map's own degrees, with two towns on land of the first and the second. */
function createRequest(options: Partial<GeoJsonApplyOptions> = {}): GeoJsonApplyRequest {
  const { pack, graphWidth, graphHeight, mapCoordinates } = worldContext;
  const { cells } = pack;
  const { lonW, lonT, latN, latT } = mapCoordinates as Record<"lonW" | "lonT" | "latN" | "latT", number>;
  const toDegrees = ([x, y]: readonly [number, number]) => [
    lonW + (x / graphWidth) * lonT,
    latN - (y / graphHeight) * latT
  ];
  // Bands of equal land, so each has some wherever the continents lie.
  const land = Array.from(cells.i).filter(cell => cells.h[cell] >= 20);
  const xs = land.map(cell => cells.p[cell][0]).sort((a, b) => a - b);
  const edges = [0, xs[Math.floor(xs.length / 3)], xs[Math.floor((xs.length * 2) / 3)], graphWidth];
  const band = (index: number, properties: object) => {
    const [west, east] = [edges[index], edges[index + 1]];
    const corners = [
      [west, 0],
      [east, 0],
      [east, graphHeight],
      [west, graphHeight],
      [west, 0]
    ] as [number, number][];
    return { type: "Feature", properties, geometry: { type: "Polygon", coordinates: [corners.map(toDegrees)] } };
  };
  const richest = (index: number) =>
    land
      .filter(cell => cells.p[cell][0] > edges[index] && cells.p[cell][0] < edges[index + 1])
      .sort((a, b) => cells.s[b] - cells.s[a])[0];
  const town = (index: number, properties: object) => ({
    type: "Feature",
    properties,
    geometry: { type: "Point", coordinates: toDegrees(cells.p[richest(index)]) }
  });
  const text = JSON.stringify({
    type: "FeatureCollection",
    features: [
      band(0, { key: "en", name: "Kingdom of England", color: "#ff0000", capitalKey: "london" }),
      band(1, { key: "fr", name: "Kingdom of France", capitalKey: "paris" }),
      band(2, { key: "order", name: "Teutonic Order" }),
      band(0, { fmgLayer: "province", name: "Wessex", stateKey: "en" }),
      town(0, { key: "london", name: "London", population: 50000, walls: false }),
      town(1, { key: "paris", name: "Paris", population: 200000 }),
      { ...town(1, { fmgLayer: "marker", name: "Crécy", legend: "1346" }) }
    ],
    fmgScenario: { year: 1337, historicalPeriod: "lateMedieval", diplomacy: [{ a: "en", b: "fr", relation: "Vassal" }] }
  });
  const parsed = parseGeoJsonImport([{ name: "test", text }]);
  if (!parsed.ok) throw new Error(parsed.error);
  const map = { pack, graphWidth, graphHeight, mapCoordinates };
  const plan = planGeoJsonImport(parsed.document, map, { mode: "map-coordinates" });
  if (!plan) throw new Error("no plan");
  return { document: parsed.document, plan, options: { ...DEFAULT_GEO_JSON_APPLY_OPTIONS, ...options } };
}
const run = (request: GeoJsonApplyRequest) =>
  importGeoJsonIntoWorld({ request, dispatch: event => simEvents.dispatchEvent(event) });

/** What must hold between the states, provinces, towns and cells of any map. */
function findContradictions(): string[] {
  const { cells, states, burgs, provinces } = worldContext.pack;
  const found: string[] = [];
  for (const state of states) {
    if (!state.i || state.removed) continue;
    const capital = burgs[state.capital];
    if (!capital?.i || capital.removed || !capital.capital || capital.state !== state.i)
      found.push(`capital ${state.i}`);
    if (cells.state[state.center] !== state.i) found.push(`center ${state.i}`);
    if (state.diplomacy?.length !== states.length) found.push(`diplomacy ${state.i}`);
  }
  for (const burg of burgs) {
    if (!burg?.i || burg.removed) continue;
    if (burg.state !== cells.state[burg.cell] || states[burg.state]?.removed) found.push(`burg state ${burg.i}`);
    if (cells.burg[burg.cell] !== burg.i) found.push(`burg cell ${burg.i}`);
  }
  for (const cell of cells.i) {
    if (cells.state[cell] && cells.h[cell] < 20) found.push(`sea ${cell}`);
    if (cells.province[cell] && provinces[cells.province[cell]].state !== cells.state[cell])
      found.push(`province ${cell}`);
  }
  return found;
}

it("puts the whole world back when the import fails halfway", async () => {
  const fingerprint = () => {
    const { states, burgs, cells, routes } = worldContext.pack;
    return JSON.stringify([
      states.map(({ i, name, capital, treasury }) => [i, name, capital, treasury]),
      burgs.map(({ i, name, state, population }) => [i, name, state, population]),
      Array.from(cells.state),
      routes.length,
      simulationContext.currentYear,
      worldContext.options.ruralUrbanMigration,
      simulationContext.extensions.economy
    ]);
  };
  const before = fingerprint();
  const request = createRequest();
  const towns = [...request.plan.states.towns, { ...request.plan.states.towns[0], town: 999 }];
  const broken = { ...request, plan: { ...request.plan, states: { ...request.plan.states, towns } } };
  await expect(run(broken)).rejects.toThrow();
  expect(fingerprint()).toBe(before);
  await advanceWorld(host, { days: 1 });
  expect(findContradictions()).toEqual([]);
});

it("replaces the states and keeps the world whole through time and a reload", async () => {
  const { pack } = worldContext;
  const oldStates = pack.states.length;
  const townsBefore = pack.burgs.filter(burg => burg.i && !burg.removed).length;
  worldContext.options.ruralUrbanMigration = "independent";
  const result = await run(createRequest());
  expect(result.issues).toEqual([]);
  expect(findContradictions()).toEqual([]);

  const [england, france, order] = result.states.map(id => pack.states[id]);
  expect(england.i).toBe(oldStates); // no number of an old state is used again
  expect(pack.states.slice(1, oldStates).every(state => state.removed)).toBe(true);
  expect(england).toMatchObject({ name: "England", fullName: "Kingdom of England", color: "#ff0000", campaigns: [] });
  expect(france.color).toMatch(/^(#|rgb)/);
  expect(order).toMatchObject({ name: "Teutonic Order", fullName: "Teutonic Order", form: "Theocracy" });
  expect([england.diplomacy?.[france.i], france.diplomacy?.[england.i]]).toEqual(["Vassal", "Suzerain"]);
  expect(england.tributeRate).toBeGreaterThan(0);
  expect(france.diplomacy?.[order.i]).toBe("Neutral");
  expect(pack.states[0].diplomacy).toEqual([]);
  expect(simulationContext.currentYear).toBe(1337);

  const [london, paris] = result.towns.map(id => pack.burgs[id]);
  const people = (burg: typeof london) =>
    (burg.population ?? 0) * worldContext.populationRate * worldContext.urbanization;
  // Raising the army takes a few men.
  expect(people(paris) / 200000).toBeGreaterThan(0.9);
  expect(people(paris) / 200000).toBeLessThan(1.01);
  expect(paris.group).toBe("capital");
  expect(london.walls).toBe(0);
  expect(pack.burgs.filter(burg => burg.i && !burg.removed).length).toBeGreaterThanOrEqual(townsBefore);
  expect(pack.provinces[result.provinces[0]]).toMatchObject({ name: "Wessex", state: england.i });
  expect(pack.provinces[result.provinces[0]].lock).toBeUndefined();
  expect(worldContext.notes.find(note => note.id === `marker${result.markers[0]}`)?.legend).toBe("1346");

  await advanceWorld(host, { months: 1 });
  expect(findContradictions()).toEqual([]);
  await loadWorld(host, await host.saveArchive());
  expect(findContradictions()).toEqual([]);
  expect(worldContext.pack.states[england.i].name).toBe("England");
  // The file gives towns their people, so migrants keep them up, also after the reload.
  expect(worldContext.options.ruralUrbanMigration).toBe("megacity");
});

it("founds a capital for a state left without a town", async () => {
  worldContext.options.ruralUrbanMigration = "independent";
  const result = await run(
    createRequest({
      existingTowns: "remove",
      generateProvinces: false,
      generateMilitary: false,
      enableTownMigration: false
    })
  );
  expect(worldContext.options.ruralUrbanMigration).toBe("independent");
  const { burgs, states, provinces } = worldContext.pack;
  // Economy founds its mining towns anew afterwards.
  const towns = burgs.filter(burg => burg.i && !burg.removed && burg.group !== MINING_TOWN_GROUP);
  expect(towns.map(burg => burg.name)).toEqual(["London", "Paris", "Teutonic Order"]);
  expect(result.foundedCapitals).toEqual([states[result.states[2]].capital]);
  expect(provinces.filter(province => province?.i).map(({ name }) => name)).toEqual(["Wessex"]);
  expect(result.states.map(id => states[id].military)).toEqual([[], [], []]);
  expect(findContradictions()).toEqual([]);
});
