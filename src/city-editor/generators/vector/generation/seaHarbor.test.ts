import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { validateVectorHarbor } from "@/city-editor/generators/vector/harbor";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { vectorInputFromEditor } from "./editorInput";
import { cropVectorCityToMap } from "./mapCrop";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { GENERATED_HARBOR_ID } from "./seaHarbor";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };

describe("generated sea harbour (feature parity P5b)", () => {
  it("raises quays, a crane quay, piers and moored ships on an unwalled bay town", () => {
    const seed = "w1",
      settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "bay",
      rivers: [],
      features: { ...settings.config.features, port: true, walls: false }
    };
    const doc = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, seed, "ageOfExploration");
    expect(wall.port).toBe(true);
    const skeleton = generateVectorSkeleton(doc, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      harbor = skeleton.environment?.harbor;
    expect(harbor?.id).toBe(GENERATED_HARBOR_ID);
    expect(validateVectorHarbor(skeleton)).toEqual([]);
    expect(harbor!.spaces.some(s => s.kind === "quay")).toBe(true);
    expect(harbor!.piers.length).toBeGreaterThan(0);
    expect(harbor!.quays.length).toBeGreaterThan(0);
    expect(harbor!.ships.some(s => s.cargo)).toBe(true);
    expect(harbor!.accesses.length).toBeGreaterThan(0);
    // The houses keep off the harbour and the whole town is housed.
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
    // The urban pass keeps the harbour, as it stands on the map the town is cut to (widened frame §10.2).
    expect(city.environment?.harbor).toEqual(cropVectorCityToMap(skeleton).environment?.harbor);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });

  it("raises a river port with short bank piers and a barge on an inland river town (P5b-3)", () => {
    const seed = "w4",
      settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "none",
      rivers: ["through"],
      features: { ...settings.config.features, port: true, walls: false }
    };
    const doc = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, seed, "ageOfExploration"),
      skeleton = generateVectorSkeleton(doc, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      harbor = skeleton.environment?.harbor;
    expect(validateVectorHarbor(skeleton)).toEqual([]);
    expect(harbor!.piers.length).toBeGreaterThan(0);
    // A river pier reaches at most a quarter of the way across, leaving the fairway open.
    for (const pier of harbor!.piers) expect(pier.depthMeters).toBeLessThan(6);
    expect(harbor!.ships.length).toBeGreaterThan(0);
    expect(harbor!.ships.every(s => s.type === "barge")).toBe(true);
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });

  // Late medieval and walled. c0-1: the furthest-downstream bank lies where the wall meets the river, out of the
  // streets' reach, and the next reach up the river takes the quays. c0-3: the bank curves past the pier, and the
  // barge moves out from it.
  it.each(["c0-1", "c0-3"])("raises a river port with a barge floating under the land on a walled town (%s)", seed => {
    const settings = {
      ...defaultGenerationSettings(),
      population: defaultPopulationSettings(5000),
      historicalPeriod: "lateMedieval" as const
    };
    settings.config = withPortTargets(
      { ...settings.config, coast: "none", rivers: ["through"] },
      { coast: false, rivers: [true, false] }
    );
    const town = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      doc = vectorInputFromEditor({ settings, seed, frame: town, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, seed, doc.context.historicalPeriod, town.extentMeters),
      skeleton = generateVectorSkeleton(doc, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      harbor = skeleton.environment?.harbor;
    expect(harbor?.accesses.length).toBeGreaterThan(0);
    expect(harbor!.ships.length).toBeGreaterThan(0);
    // On level ground the river lies a metre under the land as the mesh editor's does, the harbour's water plane
    // only a pick target, and the barge floats on it.
    const data = vectorRenderData(skeleton);
    expect(data.water?.map(w => w.kind)).toContain("river");
    const planes = data.surfaces.filter(s => s.pieceRole === "harbor-water");
    expect(planes.length).toBeGreaterThan(0);
    expect(planes.every(s => s.hidden3d)).toBe(true);
    for (const ship of data.surfaces.filter(s => s.harborShip)) expect(ship.elevationMeters).toBe(-1);
  });

  it.each(["auto", "opening"] as const)("opens the sea side of a walled port town (%s) and berths inside it", coast => {
    const seed = "w2",
      settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "straight",
      rivers: [],
      features: { ...settings.config.features, port: true, walls: true },
      wall: { ...settings.config.wall, coast }
    };
    const doc = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, seed, "lateMedieval");
    expect(wall.wallCoast).toBe(coast === "auto" ? "open" : "opening");
    const skeleton = generateVectorSkeleton(doc, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      sea = skeleton.site!.water.filter(w => !w.riverPathId).flatMap(w => w.polygons),
      walls = Object.values(skeleton.paths).filter(p => p.role === "wall");
    expect(walls.length).toBe(1);
    // An open line whose ends stand at the shore and whose body keeps off the sea.
    expect(pathIsClosed(walls[0])).toBe(false);
    expect(
      regionBoolean([pathSurface(walls[0])], sea, "intersection").reduce((n, r) => n + regionArea(r), 0)
    ).toBeLessThan(1);
    expect(skeleton.environment?.harbor?.piers.length).toBeGreaterThan(0);
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });

  // A coast town with a river through it to the sea: the port's waters by their own toggles (Coast / River 1).
  const estuary = (ports?: { coast: boolean; rivers: boolean[] }) => {
    const seed = "a1",
      settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = withPortTargets(
      {
        ...settings.config,
        coast: "straight",
        rivers: ["toCoast"],
        features: { ...settings.config.features, port: true, walls: true }
      },
      ports
    );
    const doc = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, seed, "lateMedieval");
    return { wall, skeleton: generateVectorSkeleton(doc, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document };
  };
  // The site's water is the sea (body 0), then the river (body 1); a harbour space is named by its shore.
  const onRiver = (id: string) => id.startsWith("harbor:shore:1:");

  it("lays the river's quays along a landing reach downstream and links each quayside by one cart path", () => {
    const { skeleton } = estuary(),
      harbor = skeleton.environment!.harbor!,
      riverShores = new Set(harbor.spaces.filter(s => onRiver(s.id)).map(s => s.id.split(":")[3]));
    // 120 m of bank in shores of at most 60 m.
    expect(riverShores.size).toBeGreaterThan(0);
    expect(riverShores.size).toBeLessThanOrEqual(10);
    // Touching quays are one quayside, a street in itself: one cart path links it to the town's streets, not one
    // from every quay (a row of parallel paths with lanes between them).
    const quayShores = new Set(harbor.spaces.map(s => s.id.split(":").slice(0, 4).join(":")));
    expect(harbor.accesses.length).toBeGreaterThan(0);
    expect(harbor.accesses.length).toBeLessThan(quayShores.size / 2);
    // The harbour's water lies under the bridges in the plan view.
    const surfaces = vectorRenderData(skeleton).surfaces,
      water = surfaces.findIndex(s => s.pieceRole === "harbor-water"),
      bridge = surfaces.findIndex(s => s.kind === "bridge");
    expect(bridge).toBeGreaterThan(-1);
    expect(water).toBeLessThan(bridge);
  });

  it("puts a port only on the waters whose toggles are on", () => {
    const coast = estuary({ coast: true, rivers: [false] });
    expect(coast.wall.wallCoast).toBe("open");
    const coastSpaces = coast.skeleton.environment!.harbor!.spaces;
    expect(coastSpaces.length).toBeGreaterThan(0);
    expect(coastSpaces.some(s => onRiver(s.id))).toBe(false);
    const river = estuary({ coast: false, rivers: [true] });
    // A river port alone leaves the sea side of the wall closed.
    expect(river.wall.wallCoast).toBeUndefined();
    const riverSpaces = river.skeleton.environment!.harbor!.spaces;
    expect(riverSpaces.length).toBeGreaterThan(0);
    expect(riverSpaces.every(s => onRiver(s.id))).toBe(true);
  });
});

describe("the port quarter of an FMG port whose water lies beyond its land (feature parity P9g-1)", () => {
  const skeletonOf = (fixture: string) => {
    const d = JSON.parse(readFileSync(resolve(__dirname, `../../../data/fixtures/${fixture}.json`), "utf8")).descriptor,
      settings = {
        ...defaultGenerationSettings(),
        descriptor: d,
        population: defaultPopulationSettings(d.burg.population),
        historicalPeriod: d.historicalPeriod ?? ("ageOfExploration" as const)
      },
      cityFrame = {
        extentMeters: d.frame.extentMeters,
        cityRadiusMeters: d.frame.cityRadiusMeters,
        blockSizeMeters: 50
      },
      input = vectorInputFromEditor({ settings, seed: "p", frame: cityFrame, lotOccupancy: 1 });
    return generateVectorSkeleton(input, {
      ...DEFAULT_VECTOR_GENERATION,
      seed: "p",
      ...vectorWallChoice(settings, "p", settings.historicalPeriod, cityFrame.extentMeters)
    }).document;
  };

  it("takes quayside land on the river 427 m out, beyond the wall, reached by its road", () => {
    // Myosiasos: walled, its river bank 427 m from its centre, its town sized for its people well short of it.
    const doc = skeletonOf("myosiasos-20261007"),
      harbor = doc.environment?.harbor;
    expect(harbor).toBeDefined();
    expect(validateVectorHarbor(doc)).toEqual([]);
    expect(harbor!.piers.length + harbor!.quays.length).toBeGreaterThan(0);
    // The quays stand on the bank beyond the wall.
    const c = doc.site!.center,
      out = (p: [number, number]) => Math.hypot(p[0] - c[0], p[1] - c[1]),
      wall = Math.max(...samplePath(doc.paths["auto-wall"]).map(s => out(s.point)));
    expect(Math.max(...harbor!.piers.flatMap(p => p.polygon.outer.map(out)))).toBeGreaterThan(wall + 100);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("harbor-unplaced");
  });

  it("navigates a sea whose outline runs to thousands of points", () => {
    // Obern: its sea and river outlines exceed the harbour's own 512-point rings.
    const doc = skeletonOf("obern-20261027");
    expect(doc.environment?.harbor).toBeDefined();
    expect(validateVectorHarbor(doc)).toEqual([]);
  });
});

describe("harbour types, warehouses and the closed sea wall (feature parity P9g-2)", () => {
  it("lays a port's quays before its closed sea wall, reached through a water gate", () => {
    const seed = "w1",
      settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "straight",
      rivers: [],
      features: { ...settings.config.features, port: true, walls: true },
      wall: { ...settings.config.wall, coast: "seaWall" }
    };
    const wall = vectorWallChoice(settings, seed, "lateMedieval");
    expect(wall.wallCoast).toBeUndefined();
    const doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...wall
    }).document;
    expect(doc.environment?.harbor).toBeDefined();
    expect(validateVectorHarbor(doc)).toEqual([]);
    // The wall stays closed; a road goes out to the quays through a gate in it.
    expect(pathIsClosed(doc.paths["auto-wall"])).toBe(true);
    const harborRoads = Object.keys(doc.paths).filter(id => id.startsWith("harbor-road:"));
    expect(harborRoads.length).toBeGreaterThan(0);
    expect(
      Object.values(doc.connections.gates).some(g =>
        doc.connections.nodes[g.nodeId].anchors.some(a => harborRoads.includes(a.pathId))
      )
    ).toBe(true);
  });

  it("raises the port's warehouses on the quays by its economy's port profile", () => {
    const d = JSON.parse(
      readFileSync(resolve(__dirname, "../../../data/fixtures/obern-20261027.json"), "utf8")
    ).descriptor;
    d.economy.portWarehouse = { ...d.economy.portWarehouse, layout: "quayRow", floorAreaM2: 3000, queuedSlots: 400 };
    const settings = {
        ...defaultGenerationSettings(),
        descriptor: d,
        population: defaultPopulationSettings(d.burg.population),
        historicalPeriod: d.historicalPeriod ?? ("ageOfExploration" as const)
      },
      cityFrame = {
        extentMeters: d.frame.extentMeters,
        cityRadiusMeters: d.frame.cityRadiusMeters,
        blockSizeMeters: 50
      },
      doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed: "p", frame: cityFrame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "p",
        ...vectorWallChoice(settings, "p", settings.historicalPeriod, cityFrame.extentMeters)
      }).document,
      stores = doc.environment?.commerce?.warehouses ?? [];
    expect(stores.length).toBeGreaterThan(0);
    expect(stores.every(w => w.layout === "quayRow" && w.ridge)).toBe(true);
    // Clear of the harbour's quays and yards.
    const quays = doc.environment!.harbor!.spaces.map(s => s.polygon);
    for (const w of stores)
      expect(
        regionArea(
          regionBoolean([{ outer: w.footprint, holes: [] }], quays, "intersection")[0] ?? { outer: [], holes: [] }
        )
      ).toBeLessThan(1);
  });

  it("keeps a harbour on a bay with a closed sea wall and citadel instead of dropping it", () => {
    const seed = "audit-city-09",
      settings = {
        ...defaultGenerationSettings(),
        historicalPeriod: "lateMedieval" as const,
        wallShape: "organic" as const,
        population: defaultPopulationSettings(5000)
      };
    settings.config = {
      ...settings.config,
      coast: "bay",
      rivers: [],
      features: { ...settings.config.features, port: true, walls: true, citadel: true, plaza: true, temple: true },
      wall: { ...settings.config.wall, coast: "seaWall" }
    };
    const wall = vectorWallChoice(settings, seed, "lateMedieval");
    const doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...wall
    }).document;
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("harbor-unplaced");
    expect(doc.environment?.harbor).toBeDefined();
    expect(validateVectorHarbor(doc)).toEqual([]);
  });
});
