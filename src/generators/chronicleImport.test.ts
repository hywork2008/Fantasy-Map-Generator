import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { EUROPE_REGION } from "@/data/earthRegions";
import { parseChronicleScenario } from "@/io/chronicleImport";
import { importChronicle } from "@/runtime/worldCommands/chronicle";
import type { ChronicleScenario } from "@/types/chronicleImport";
import type { ChronicleEvent, State } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import { computeBorderHeat, pairKey } from "@/utils/diplomacyHeat";
import { earthRegionGeoref, georefLonLatToMap } from "@/utils/localTerrainGeoref";
import { buildChronicleImport, matchChronicleBurgs, suggestChronicleStates } from "./chronicleImport";

const WIDTH = 1000;
const HEIGHT = 1040;
const georef = earthRegionGeoref(EUROPE_REGION, WIDTH, HEIGHT)!;
const at = (lon: number, lat: number): [number, number] => {
  const { x, y } = georefLonLatToMap(georef, lon, lat, WIDTH, HEIGHT);
  return [x, y];
};

const source = fs.readFileSync("docs/data/hundred-years-war/hundred-years-war.geojson", "utf8");
function readScenario(): ChronicleScenario {
  const result = parseChronicleScenario(source);
  if (!result.ok) throw new Error(`${result.error} ${result.path}`);
  return result.scenario;
}

/** Cells at London, Paris, Dijon and (unclaimed) Burgos; state 1 is named after England, the others have made-up names. */
function createPack(): PackedGraph {
  const p = [at(-0.1, 51.5), at(2.3, 48.9), at(5, 47.3), at(-3.7, 42.3)];
  const burg = (i: number, name: string, [x, y]: [number, number]) => ({ i, name, x, y, cell: i - 1, state: i });
  return {
    cells: { p, state: [1, 2, 3, 0] },
    states: [
      { i: 0, name: "Neutrals", diplomacy: [] },
      { i: 1, name: "England" },
      { i: 2, name: "Vorland" },
      { i: 3, name: "Estmark" }
    ],
    burgs: [0, burg(1, "Agen", at(1.9, 50.8)), burg(2, "Ránce", at(20, 60)), burg(3, "Reims", at(20, 40))]
  } as unknown as PackedGraph;
}

const states = { england: 1, france: 2, burgundy: 3, castile: 4, navarre: 5, portugal: 6, scotland: 7 };
const build = (today: { year: number; month: number; day: number }, ids: Record<string, number> = states) =>
  buildChronicleImport({ scenario: readScenario(), states: ids, burgs: {}, today, language: "en" });

describe("chronicle import", () => {
  it("matches states and towns by name, else by their place on the real terrain", () => {
    const pack = createPack();
    const map = { pack, georef, width: WIDTH, height: HEIGHT };
    expect(suggestChronicleStates(readScenario(), map)).toEqual({ england: 1, france: 2, burgundy: 3 });
    // One state holds both London and Paris: it stands for England only.
    pack.cells.state[1] = 1;
    expect(suggestChronicleStates(readScenario(), map)).toEqual({ england: 1, burgundy: 3 });
    const burgs = matchChronicleBurgs(readScenario(), map);
    expect(burgs.calais).toBe(1); // the nearest, about 20 km away
    expect(burgs.reims).toBe(3); // the name wins over the place
    expect(burgs.bordeaux).toBeUndefined(); // no town within the limit
    expect(suggestChronicleStates(readScenario(), { ...map, georef: undefined })).toEqual({ england: 1 });
  });

  it("imports the whole war on a 1454 map and keeps each event's year", () => {
    const { wars, report } = build({ year: 1454, month: 1, day: 1 });
    expect(report).toMatchObject({ imported: 48, scheduled: 0, withoutStates: 0 });
    expect(wars.map(war => war.campaign)).toMatchObject([
      { start: 1337, end: 1360 },
      { start: 1364, end: 1389 },
      { start: 1415, end: 1453 }
    ]);
    const crecy = wars[0].events.find(event => event.id.endsWith("hyw-009"))!;
    expect(1454 - crecy.yearsAgo).toBe(1346);
    expect(crecy.rawText).toMatch(/^26 August: Edward III/);
    expect(crecy.action.startsWith("launched a")).toBe(true);
  });

  it("sets the events after the current day to come", () => {
    const before = build({ year: 1337, month: 5, day: 23 });
    expect(before).toMatchObject({ wars: [], report: { imported: 0, scheduled: 48 } });
    expect(before.scheduled[0].events[0]).toMatchObject({ year: 1337, month: 5, day: 24, relationAfter: "Enemy" });
    // May 1369, known to the month only, counts as the first.
    expect(before.scheduled[1].events.find(event => event.year === 1369)).toMatchObject({ month: 5, day: 1 });
    const opened = build({ year: 1337, month: 5, day: 24 });
    expect(opened.report).toMatchObject({ imported: 1, scheduled: 47 });
    expect(opened.wars[0].campaign?.end).toBeUndefined();
  });

  it("leaves out events without two different states", () => {
    const { report } = build({ year: 1454, month: 1, day: 1 }, { england: 1, france: 2, burgundy: 2 });
    expect(report.imported + report.withoutStates).toBe(48);
    // Scotland 1, Castile 4, Navarre 1, and the three between France and Burgundy.
    expect(report.withoutStates).toBe(9);
  });

  it("gives truces and treaties no border heat", () => {
    const { wars } = build({ year: 1454, month: 1, day: 1 });
    const treaty = wars[2].events.find(event => event.action === "signed a treaty")!;
    expect(computeBorderHeat([["Peace", treaty]]).has(pairKey(treaty.from, treaty.to))).toBe(false);
  });
});

describe("chronicle.import command", () => {
  const event = (id: string, yearsAgo: number): ChronicleEvent => ({
    id,
    yearsAgo,
    from: 1,
    to: 2,
    action: "besieged",
    rawText: id
  });
  const ids = { england: 1, france: 2, burgundy: 3 };
  const firstIds = (world: WorldContext) =>
    (world.pack.states[0].diplomacy as unknown as [string, ChronicleEvent][]).map(group => group[1].id);

  it("keeps other groups, sorts by date and replaces a war imported before", () => {
    const pack = createPack();
    pack.states[0].diplomacy = [
      [],
      ["New", event("new", 0)],
      ["Old", event("old", 300)]
    ] as unknown as State["diplomacy"];
    const world = { pack } as WorldContext;
    const simulation = {} as SimulationContext;
    const { wars, scheduled } = build({ year: 1454, month: 1, day: 1 }, ids);
    const expected = ["new", "chronicle-hyw-lancastrian-hyw-027", "chronicle-hyw-caroline-hyw-019"];
    for (let run = 0; run < 2; run++) {
      expect(importChronicle({ world, simulation }, { wars, scheduled }).topics).toContain("map.politics");
      expect(simulation.scheduledChronicle).toBeUndefined();
      expect(firstIds(world)).toEqual([...expected, "chronicle-hyw-edwardian-hyw-001", "old"]);
      expect(pack.states[1].campaigns).toHaveLength(3);
      expect(pack.states[2].campaigns).toHaveLength(3);
      expect(pack.states[3].campaigns).toBeUndefined();
    }
  });

  it("replaces what was to come of a war imported before", () => {
    const pack = createPack();
    const simulation = {} as SimulationContext;
    const target = { world: { pack } as WorldContext, simulation };
    importChronicle(target, build({ year: 1337, month: 1, day: 1 }, ids));
    importChronicle(target, build({ year: 1420, month: 1, day: 1 }, ids));
    expect(simulation.scheduledChronicle?.map(war => war.key)).toEqual(["hyw-lancastrian"]);
    expect(firstIds(target.world)).toHaveLength(3);
  });

  it("changes nothing when a state is missing", () => {
    const pack = createPack();
    const request = build({ year: 1337, month: 1, day: 1 }, { england: 1, france: 9 });
    const simulation = {} as SimulationContext;
    expect(() => importChronicle({ world: { pack } as WorldContext, simulation }, request)).toThrow(/state 9/);
    expect(simulation.scheduledChronicle).toBeUndefined();
    expect(pack.states[0].diplomacy).toEqual([]);
    expect(pack.states[1].campaigns).toBeUndefined();
  });
});

describe("parseChronicleScenario", () => {
  const parseWith = (edit: (war: { events: Record<string, unknown>[] }) => void) => {
    const root = JSON.parse(source);
    edit(root.fmgScenario.chronicle[0]);
    return parseChronicleScenario(JSON.stringify(root));
  };

  it("names what is wrong with a file", () => {
    expect(parseChronicleScenario("{")).toMatchObject({ error: "invalidJson" });
    expect(parseChronicleScenario('{"type":"FeatureCollection","features":[]}')).toMatchObject({
      error: "noChronicle"
    });
    const path = "chronicle[0].events[1]";
    expect(parseWith(war => Object.assign(war.events[1], { month: 2, day: 30 }))).toMatchObject({
      path: `${path}.day`
    });
    expect(parseWith(war => Object.assign(war.events[1], { relationAfter: "Vassal" }))).toMatchObject({
      path: `${path}.relationAfter`
    });
    expect(parseWith(war => Object.assign(war.events[1], { kind: "feast" }))).toMatchObject({ path: `${path}.kind` });
    expect(parseWith(war => Object.assign(war.events[1], { key: 'a"b' }))).toMatchObject({ path: `${path}.key` });
    expect(parseWith(war => Object.assign(war.events[1], { key: war.events[0].key }))).toMatchObject({
      path: `${path}.key`
    });
  });
});
