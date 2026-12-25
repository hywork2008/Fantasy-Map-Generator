import { describe, expect, it } from "vitest";
import { createCastleAssembly } from "@/buildings/fortresses/castleKit";
import fixture from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { vectorFortApproachPlan } from "@/city-editor/generators/vector/generation/castleApproach";
import { vectorCastleGlacis } from "@/city-editor/generators/vector/generation/castleGlacis";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorCastleAssembly } from "@/city-editor/generators/vector/generation/castleKitAssembly";
import { vectorFortFacilityLayout } from "@/city-editor/generators/vector/generation/castlePlan";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { resolveFortApproachMode } from "@/city-editor/generators/vector/generation/fortApproach";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { reliefPartHeight } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { verifyFortApproach } from "@/city-editor/generators/vector/validation/fortApproach";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { vectorRoadRibbons } from "@/city-editor/renderers/vector/roadRibbons";
import type { CastleSiteTerrain, ResolvedFortApproachMode } from "@/city-editor/types/castle";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorCompoundBreakdown } from "./breakdown";
import { CAMP_BARRACKS_CAPACITY, CAMP_TENT_CAPACITY } from "./fortCompound";
import { compoundSupportDwellings } from "./support";

const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

/** A standalone fort of `population` people on the editor's settings, generated as the panel's Generate city does. */
function fort(population: number, seed: string, rivers = false, extra: Partial<GenerationSettings> = {}) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(population),
    historicalPeriod: "highMedieval",
    ...extra
  };
  settings.config = withPortTargets({
    ...settings.config,
    ...(rivers ? {} : { rivers: [] }),
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed, settings, frame, lotOccupancy: 1 },
    request = vectorCityRequest(
      editorInput,
      { ...defaultVectorCityChoices(editorInput), seed, targetPopulation: population, mode: "medieval-facilities" },
      () => {
        throw new Error("editor input expected");
      }
    );
  return { request, doc: dispatchVectorGeneration(request.source, request.task).document };
}

describe("fort compound (docs/plan/ce-meshless-burg-group-generation.md G2)", () => {
  it.each([
    [50, "fort-50"],
    [400, "fort-400"],
    [1000, "fort-1000"]
  ])(
    "houses a fort of %i in its castle, camp and huts, with no town around it",
    (population, seed) => {
      const { request, doc } = fort(population, seed),
        u = doc.urban!,
        r = u.report;
      expect(request.task.settings).toMatchObject({ wall: "none", settlement: "fort", settlementGroup: "fort" });
      expect(request.task.urban.population).toBe(population);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(u.algorithm).toBe("vector-urban-compound-v1");
      expect(u.compound!.group).toBe("fort");
      // No street blocks, houses, plaza or parish church: only the huts' dwellings and the camp.
      expect(doc.fabric).toBeUndefined();
      expect(r.requiredDwellings).toBe(compoundSupportDwellings("fort", population));
      expect(r.housingBuildings).toBeLessThanOrEqual(4);
      // An isolated fort has no plaza, parish church, standalone cemetery, river mills, windmills or gallows.
      expect(Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith("feature:civic-"))).toEqual([]);
      expect(doc.environment?.features["feature:civic-church"]).toBeUndefined();
      expect(doc.environment?.features["feature:civic-plaza"]).toBeUndefined();
      expect(doc.environment?.watermills ?? []).toEqual([]);
      expect(doc.environment?.landmarks?.windmills ?? []).toEqual([]);
      expect(doc.environment?.landmarks?.gallows ?? []).toEqual([]);
      expect(Object.keys(doc.environment?.inns ?? [])).toEqual([]);
      expect(Object.values(doc.paths).some(p => p.role === "wall" && !p.id.startsWith(CASTLE_FEATURE_ID))).toBe(false);
      // The castle quarters what its buildings hold; the camp the rest, a barrack or a tent each.
      const castle = u.compound!.entries.find(e => e.role === "castle")!;
      expect(castle.id).toBe(CASTLE_FEATURE_ID);
      for (const e of u.compound!.entries.filter(e => e.role === "camp"))
        expect([CAMP_BARRACKS_CAPACITY, CAMP_TENT_CAPACITY]).toContain(e.capacity);
      expect(r.assignedPopulation + r.coreHousedPopulation! + r.unplacedPopulation).toBe(population);
      const shares = vectorCompoundBreakdown(doc)!;
      expect(shares.core).toBe(castle.housed);
      expect(shares.core + shares.annex + shares.support + shares.unplaced).toBe(population);
      // Every person finds a place on a site sized for the castle and camp.
      expect(r.unplacedPopulation).toBe(0);
      // The 2D and 3D views draw it: the castle kit's parts, and the camp's barracks and huts as their MV models (G5).
      expect(vectorRenderData(doc).castle).toBeDefined();
      const camp = Object.values(doc.placements).filter(p => p.modelId.startsWith("compound-"));
      expect(camp.every(p => p.building?.provenance === "bv")).toBe(true);
      const coreTarget = u.compound!.entries.reduce((sum, e) => sum + e.housed, 0);
      if (population >= 400 && castle.housed < coreTarget)
        expect(camp.filter(p => p.modelId === "compound-facility.barracks").length).toBeGreaterThan(0);
    },
    240000
  );

  it("keeps a standalone fort's camp to the castle's bank where its river has no bridge", () => {
    const { doc } = fort(300, "fr-1", true);
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
  }, 240000);

  it("houses an FMG fort handed over without its citadel flag in its castle, camp and huts", () => {
    const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
    Object.assign(descriptor.burg, {
      group: "fort",
      population: 600,
      walls: false,
      citadel: false,
      plaza: false,
      temple: true,
      port: false
    });
    descriptor.burg.dwellings = Math.ceil(600 / 4.5);
    const settings: GenerationSettings = {
        ...defaultGenerationSettings(),
        ...vectorHandoffSettings(descriptor),
        population: defaultPopulationSettings(600),
        descriptor
      },
      editorInput = { seed: "fmg-fort", settings, frame, lotOccupancy: 1 },
      request = vectorCityRequest(
        editorInput,
        {
          ...defaultVectorCityChoices(editorInput),
          seed: "fmg-fort",
          targetPopulation: 600,
          mode: "medieval-facilities"
        },
        () => {
          throw new Error("editor input expected");
        }
      ),
      doc = dispatchVectorGeneration(request.source, request.task).document;
    expect(request.task.settings).toMatchObject({ wall: "none", settlementGroup: "fort" });
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.context.settlementGroup).toBe("fort");
    expect(doc.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
    // A Christian fort's temple flag raises no parish church beside its castle's chapel.
    expect(doc.environment!.features["feature:civic-church"]).toBeUndefined();
    expect(doc.urban!.report.housingBuildings).toBeLessThanOrEqual(4);
    const r = doc.urban!.report;
    expect(r.assignedPopulation + r.coreHousedPopulation! + r.unplacedPopulation + (r.outsideMapPopulation ?? 0)).toBe(
      600
    );
  }, 240000);
});

function expectFortClearOfLandform(doc: VectorCityDocument, terrain: Exclude<CastleSiteTerrain, "auto" | "natural">) {
  expect(validateVectorDocument(doc)).toEqual([]);
  expect(doc.urban!.report.unplacedPopulation).toBe(0);
  const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  expect(landform?.kind).toBe("castle-landform");
  if (landform?.kind !== "castle-landform") return;
  expect(landform.variant).toBe(terrain);
  expect(vectorCastleGlacis(doc).length).toBeGreaterThan(0);

  for (const placement of Object.values(doc.placements)) {
    for (const pt of placement.site.outer) {
      expect(reliefPartHeight(landform, pt), `placement=${placement.id}`).toBe(0);
    }
  }
  for (const road of Object.values(doc.paths)) {
    if (road.role !== "road" || road.id.startsWith(`${CASTLE_FEATURE_ID}:`)) continue;
    for (const s of samplePath(road)) {
      expect(reliefPartHeight(landform, s.point), `road=${road.id}`).toBe(0);
    }
  }
  for (const feature of Object.values(doc.environment?.features ?? {})) {
    if (feature.id === CASTLE_FEATURE_ID) continue;
    for (const pt of feature.boundary.outer) {
      expect(reliefPartHeight(landform, pt), `feature=${feature.id}`).toBe(0);
    }
  }
}

describe("fort hill-foot clearance (docs/plan/ce-meshless-fort-structure-and-relief.md Phase F0)", () => {
  it.each([
    ["low-hill", 50, "fort-50", false],
    ["low-hill", 400, "fort-400", false],
    ["low-hill", 1000, "fort-1000", false],
    ["low-hill", 300, "fr-1", true],
    ["steep-hill", 50, "fort-50", false],
    ["steep-hill", 400, "fort-400", false],
    ["steep-hill", 1000, "fort-1000", false],
    ["steep-hill", 300, "fr-1", true],
    ["cliff-crag", 50, "fort-50", false],
    ["cliff-crag", 400, "fort-400", false],
    ["cliff-crag", 1000, "fort-1000", false],
    ["cliff-crag", 300, "fr-1", true]
  ] as const)(
    "keeps camp buildings, huts, non-castle roads and features off %s slopes for fort(%i, %s, rivers=%s)",
    (terrain, population, seed, rivers) => {
      const { doc } = fort(population, seed, rivers, {
        fortTerrain: "off",
        castle: { position: "auto", size: "auto", siteTerrain: terrain }
      });
      expectFortClearOfLandform(doc, terrain);
    },
    240000
  );

  it.each(["low-hill", "steep-hill", "cliff-crag"] as const)(
    "keeps FMG fort roads, camp buildings and features off %s slopes",
    terrain => {
      const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
      Object.assign(descriptor.burg, {
        group: "fort",
        population: 600,
        walls: false,
        citadel: false,
        plaza: false,
        temple: true,
        port: false
      });
      descriptor.burg.dwellings = Math.ceil(600 / 4.5);
      const settings: GenerationSettings = {
          ...defaultGenerationSettings(),
          ...vectorHandoffSettings(descriptor),
          fortTerrain: "off",
          population: defaultPopulationSettings(600),
          castle: { position: "auto", size: "auto", siteTerrain: terrain },
          descriptor
        },
        editorInput = { seed: "fmg-fort", settings, frame, lotOccupancy: 1 },
        request = vectorCityRequest(
          editorInput,
          {
            ...defaultVectorCityChoices(editorInput),
            seed: "fmg-fort",
            targetPopulation: 600,
            mode: "medieval-facilities"
          },
          () => {
            throw new Error("editor input expected");
          }
        ),
        doc = dispatchVectorGeneration(request.source, request.task).document;
      expectFortClearOfLandform(doc, terrain);
    },
    240000
  );
});

function curtainVertices(doc: VectorCityDocument): Point[] {
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  expect(curtain).toBeDefined();
  const pts = samplePath(curtain!)
    .map(s => s.point)
    .filter((p, i, arr) => i === 0 || distance(p, arr[i - 1]) > 1e-5);
  if (pts.length > 1 && distance(pts[0], pts.at(-1)!) < 1e-5) pts.pop();
  return pts;
}

function isNonSquareCurtain(ring: Point[]): boolean {
  if (ring.length !== 4) return ring.length >= 5;
  const edges = ring.map((p, i) => distance(p, ring[(i + 1) % ring.length]));
  if (Math.max(...edges) / Math.min(...edges) >= 1.15) return true;
  const dot =
    (ring[1][0] - ring[0][0]) * (ring[3][0] - ring[0][0]) + (ring[1][1] - ring[0][1]) * (ring[3][1] - ring[0][1]);
  return Math.abs(dot) / (edges[0] * edges[3]) > 0.05;
}

describe("fort freeform curtain and area scaling (docs/plan/ce-meshless-fort-structure-and-relief.md Phase F1)", () => {
  it.each([
    [10, "f1-10", "natural", "highMedieval"],
    [50, "f1-50", "natural", "highMedieval"],
    [180, "f1-180", "low-hill", "highMedieval"],
    [400, "f1-400", "steep-hill", "highMedieval"],
    [1000, "f1-1000", "cliff-crag", "highMedieval"],
    [400, "f1-roman", "low-hill", "classicalAntiquity"],
    [500, "f1-bastion", "natural", "ageOfExploration"]
  ] as const)(
    "generates a valid non-square freeform curtain for fort(%i, %s, %s, %s)",
    (population, seed, terrain, historicalPeriod) => {
      const { doc } = fort(population, seed, false, {
        historicalPeriod,
        ...(terrain === "steep-hill" || terrain === "cliff-crag" ? { fortTerrain: "off" as const } : {}),
        castle: { position: "auto", size: "auto", siteTerrain: terrain }
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.report.unplacedPopulation).toBe(0);

      const ring = curtainVertices(doc);
      expect(isNonSquareCurtain(ring)).toBe(true);
      expect(vectorRenderData(doc).castle).toBeDefined();

      if (terrain === "steep-hill" || terrain === "cliff-crag") {
        expect(ring.length).toBeGreaterThanOrEqual(5);
        const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
        expect(landform?.kind).toBe("castle-landform");
        if (landform?.kind === "castle-landform") {
          expect(landform.summitPolygon?.length ?? 0).toBeGreaterThanOrEqual(5);
        }
        expectFortClearOfLandform(doc, terrain);
      }
    },
    240000
  );

  it("scales fort curtain area continuously from 50 to 1,500 people beyond the legacy 18,000 m² cap", () => {
    const areaFor = (population: number, seed: string) => {
      const { doc } = fort(population, seed, false, {
        settlementGroup: "fort",
        historicalPeriod: "lateMedieval",
        castle: { position: "auto", size: "auto", siteTerrain: "natural" }
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      return Math.abs(regionArea({ outer: curtainVertices(doc), holes: [] }));
    };

    const a50 = areaFor(50, "scale-50");
    const a400 = areaFor(400, "scale-400");
    const a1000 = areaFor(1000, "scale-1000");
    const a1500 = areaFor(1500, "scale-1500");

    expect(a50).toBeLessThan(a400);
    expect(a400).toBeLessThan(a1000);
    expect(a1000).toBeGreaterThanOrEqual(22000);
    expect(a1500).toBeGreaterThanOrEqual(32000);
    expect(a1500).toBeLessThanOrEqual(45000);
  }, 240000);

  it("keeps coastal fort curtains clear of non-river water while preserving non-square geometry", () => {
    const settings: GenerationSettings = {
      ...defaultGenerationSettings(),
      settlementGroup: "fort",
      fortTerrain: "off",
      population: defaultPopulationSettings(400),
      historicalPeriod: "highMedieval",
      castle: { position: "auto", size: "auto", siteTerrain: "cliff-crag" }
    };
    settings.config = withPortTargets({
      ...settings.config,
      coast: "bay",
      features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
    });
    const editorInput = { seed: "f1-coast", settings, frame, lotOccupancy: 1 };
    const request = vectorCityRequest(
      editorInput,
      {
        ...defaultVectorCityChoices(editorInput),
        seed: "f1-coast",
        targetPopulation: 400,
        mode: "medieval-facilities"
      },
      () => {
        throw new Error("editor input expected");
      }
    );
    const doc = dispatchVectorGeneration(request.source, request.task).document;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    const ring = curtainVertices(doc);
    expect(isNonSquareCurtain(ring)).toBe(true);
    const nonRiverWater = (doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons);
    if (nonRiverWater.length) {
      expect(regionsOverlap([{ outer: ring, holes: [] }], nonRiverWater, 1e-5)).toBe(false);
    }
    expectFortClearOfLandform(doc, "cliff-crag");
  }, 240000);
});

describe("fort multi-ward inner/outer wards and elevation step (docs/plan/ce-meshless-fort-structure-and-relief.md Phase F2)", () => {
  it.each([
    [400, "fort-400", "natural", "highMedieval"],
    [400, "f2-steep", "steep-hill", "highMedieval"],
    [1000, "f2-1000", "cliff-crag", "highMedieval"],
    [600, "f2-conc", "natural", "lateMedieval"]
  ] as const)(
    "generates two-tier inner/outer wards, stone ramp and inner terrace for fort(%i, %s, %s, %s)",
    (population, seed, terrain, historicalPeriod) => {
      // The flat castle's two wards (Phase F2): a fort on a stronghold's rock is stepped instead (stepped castle §9.2).
      const { doc } = fort(population, seed, false, {
        historicalPeriod,
        fortTerrain: "off",
        castle: { position: "auto", size: "auto", siteTerrain: terrain }
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.report.unplacedPopulation).toBe(0);

      const assembly = vectorCastleAssembly(doc);
      expect(assembly).toBeDefined();
      expect(assembly!.input.walls).toHaveLength(2);
      expect(assembly!.input.walls[0].baseMeters ?? 0).toBe(0);
      const innerRise = assembly!.input.walls[1].baseMeters!;
      expect(innerRise).toBeGreaterThanOrEqual(3);
      expect(innerRise).toBeLessThanOrEqual(8);

      expect(assembly!.input.gates).toHaveLength(2);
      expect(assembly!.input.gates[0].baseMeters ?? 0).toBe(0);
      expect(assembly!.input.gates[1].baseMeters).toBe(innerRise);

      expect(assembly!.input.bridges!.length).toBeGreaterThanOrEqual(1);
      expect(
        assembly!.input.bridges!.some(
          b => !b.kind && b.fromMeters === 0 && b.toMeters === innerRise && b.material === "stone"
        )
      ).toBe(true);
      expect(assembly!.innerTerrace).toBeDefined();
      expect(assembly!.innerTerrace!.topMeters).toBeCloseTo(assembly!.baseMeters + innerRise, 4);

      const innerBuildings = assembly!.input.buildings.filter(b => b.baseMeters === innerRise);
      const outerBuildings = assembly!.input.buildings.filter(b => (b.baseMeters ?? 0) === 0);
      expect(innerBuildings.length).toBeGreaterThan(0);
      expect(outerBuildings.length).toBeGreaterThan(0);

      const rd = vectorRenderData(doc);
      expect(rd.prisms?.some(p => p.id === `${CASTLE_FEATURE_ID}:inner-terrace`)).toBe(true);
      const kit3d = createCastleAssembly(assembly!.input);
      expect(kit3d.group.children.length).toBeGreaterThan(0);

      if (terrain === "steep-hill" || terrain === "cliff-crag") {
        expectFortClearOfLandform(doc, terrain);
      }
    },
    240000
  );

  it("generates a multi-ward FMG fort when historicalPeriod is highMedieval", () => {
    const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
    Object.assign(descriptor.burg, {
      group: "fort",
      population: 600,
      walls: false,
      citadel: false,
      plaza: false,
      temple: true,
      port: false
    });
    descriptor.burg.dwellings = Math.ceil(600 / 4.5);
    descriptor.historicalPeriod = "highMedieval";
    const settings: GenerationSettings = {
        ...defaultGenerationSettings(),
        ...vectorHandoffSettings(descriptor),
        population: defaultPopulationSettings(600),
        historicalPeriod: "highMedieval",
        fortTerrain: "off",
        castle: { position: "auto", size: "auto", siteTerrain: "steep-hill" },
        descriptor
      },
      editorInput = { seed: "fmg-f2", settings, frame, lotOccupancy: 1 },
      request = vectorCityRequest(
        editorInput,
        {
          ...defaultVectorCityChoices(editorInput),
          seed: "fmg-f2",
          targetPopulation: 600,
          mode: "medieval-facilities"
        },
        () => {
          throw new Error("editor input expected");
        }
      ),
      doc = dispatchVectorGeneration(request.source, request.task).document;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    const assembly = vectorCastleAssembly(doc)!;
    expect(assembly.input.walls).toHaveLength(2);
    expect(assembly.input.walls[1].baseMeters).toBeGreaterThanOrEqual(5);
    expect(vectorRenderData(doc).prisms?.some(p => p.id === `${CASTLE_FEATURE_ID}:inner-terrace`)).toBe(true);
  }, 240000);

  it.each([
    [180, "f2-single-small", "low-hill", "highMedieval"],
    [400, "f2-single-roman", "low-hill", "classicalAntiquity"],
    [500, "f2-single-bastion", "natural", "ageOfExploration"]
  ] as const)(
    "keeps a single-ward layout for fort(%i, %s, %s, %s)",
    (population, seed, terrain, historicalPeriod) => {
      const { doc } = fort(population, seed, false, {
        historicalPeriod,
        fortTerrain: "off",
        castle: { position: "auto", size: "auto", siteTerrain: terrain }
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      const assembly = vectorCastleAssembly(doc)!;
      expect(assembly.input.walls).toHaveLength(1);
      expect(assembly.innerTerrace).toBeUndefined();
      expect((assembly.input.bridges ?? []).some(b => !b.kind)).toBe(false);
    },
    240000
  );
});

describe("fort elevation & Corvin-style approach (docs/plan/ce-meshless-fort-structure-and-relief.md Phase F3)", () => {
  it.each([
    ["crag-viaduct", 220, "f3-crag-viaduct", "cliff-crag"],
    ["drawbridge-moat", 120, "f3-drawbridge-moat", "natural"],
    ["stone-bridge-moat", 120, "f3-stone-moat", "natural"],
    ["barbican-moat", 180, "f3-barbican-moat", "low-hill"],
    ["barbican-flat", 120, "f3-barbican-flat", "natural"],
    ["graded-ramp", 180, "f3-graded-ramp", "steep-hill"]
  ] as readonly [ResolvedFortApproachMode, number, string, CastleSiteTerrain][])(
    "generates explicit approach mode %s cleanly with approach reserve and finite 3D assembly",
    (mode, population, seed, terrain) => {
      // Pre-T4 local `castle-landform.front` tests run with `fortTerrain: "off"`; Phase T4 adds broad-terrain
      // `platform` + `ditch` shaping and `castle-approach-fallback` coverage for `fortTerrain: "auto"`.
      const { doc } = fort(population, seed, false, {
        fortTerrain: "off",
        forestSettings: { mode: "surroundings", density: 0.6 },
        castle: { position: "auto", size: "auto", siteTerrain: terrain, approachMode: mode }
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.report.unplacedPopulation).toBe(0);

      const plan = vectorFortApproachPlan(doc);
      expect(plan).toBeDefined();
      expect(plan!.mode).toBe(mode);
      // Every structure the mode calls for is laid on a fort's roomy site, and none is reported missing.
      expect(plan!.missing).toEqual([]);
      expect(doc.generation!.diagnostics.filter(d => d.code.startsWith("castle-approach-"))).toEqual([]);

      // Reserve corridor and ditch footprint stay inside glacis and free of camp placements and trees.
      expect(vectorCastleGlacis(doc).length).toBeGreaterThan(0);
      const excludePolys = [plan!.reserve, ...(plan!.ditch ? [plan!.ditch.footprint] : [])];
      for (const placement of Object.values(doc.placements)) {
        expect(regionsOverlap([placement.site], excludePolys, 0.25), `placement=${placement.id}`).toBe(false);
      }
      if (doc.environment?.forest?.regions.length) {
        expect(regionsOverlap(doc.environment.forest.regions, excludePolys, 0.25)).toBe(false);
      }

      const assembly = vectorCastleAssembly(doc);
      expect(assembly).toBeDefined();
      // The 2D view draws the bridge and outworks the 3D kit raises (fort approach consistency §9).
      const drawn = vectorRenderData(doc, "housing")
        .surfaces.filter(s => s.id.startsWith(CASTLE_FEATURE_ID) && s.kind !== "road" && s.pieceRole !== "ground")
        .flatMap(s => s.polygons);
      const violations = verifyFortApproach(doc, drawn);
      expect(violations.filter(v => v.rule === "§9")).toEqual([]);
      // The barbican closes the way in and the road runs straight through it (fort approach consistency §8, A2); the
      // bridge meets the gate and the level ground before it, which faces the way up (§6, §7, A3); the road keeps off
      // the curtain (R1, A5); the combination stands on its terrain (§5.1, A4).
      expect(violations).toEqual([]);
      const model = createCastleAssembly(assembly!.input);
      expect(model.pickables.length).toBeGreaterThan(0);
      model.dispose();

      if (mode === "crag-viaduct") {
        expect(assembly!.input.walls[0].skirtMeters).toBeGreaterThanOrEqual(2);
        // On a crag each stretch reaches its own foot: the skirt is not one depth all round (design doc 1 §4.3).
        const stretches = assembly!.input.walls[0].segmentSkirtMeters ?? [];
        expect(stretches.length).toBeGreaterThan(2);
        expect(Math.min(...stretches)).toBeGreaterThanOrEqual(2);
        expect(Math.max(...stretches) - Math.min(...stretches)).toBeGreaterThan(1);
        expect(assembly!.input.towers.some(t => (t.skirtMeters ?? 0) >= 2)).toBe(true);

        const approachDitch = doc.environment?.relief?.earthworks.find(
          w => w.kind === "ditch" && w.id === `${CASTLE_FEATURE_ID}:approach-ditch`
        );
        expect(approachDitch).toBeDefined();
        expect(plan!.ditch!.depthMeters).toBeGreaterThanOrEqual(8);
        expect(plan!.ditch!.depthMeters).toBeLessThanOrEqual(18);

        const bridges = assembly!.input.bridges ?? [];
        const viaductBridge = bridges.find(b => b.kind === "viaduct");
        const drawBridge = bridges.find(b => b.kind === "drawbridge");
        expect(viaductBridge).toBeDefined();
        expect(drawBridge).toBeDefined();
        expect(viaductBridge!.pierFloorMeters! + assembly!.baseMeters).toBeLessThanOrEqual(
          plan!.ditch!.floorMeters - 2.0 + 0.05
        );

        // No ground-draped approach road strip beneath the viaduct gorge span.
        const ribbons = vectorRoadRibbons(doc).ribbons;
        expect(ribbons.length).toBeGreaterThan(0);
        if (plan!.viaduct) {
          const midCut: [number, number] = [
            (plan!.viaduct.stoneFrom[0] + plan!.viaduct.stoneTo[0]) / 2,
            (plan!.viaduct.stoneFrom[1] + plan!.viaduct.stoneTo[1]) / 2
          ];
          for (const r of ribbons) {
            for (let i = 1; i < r.centerline.length; i++) {
              const segMid: [number, number] = [
                (r.centerline[i - 1][0] + r.centerline[i][0]) / 2,
                (r.centerline[i - 1][1] + r.centerline[i][1]) / 2
              ];
              expect(distance(segMid, midCut)).toBeGreaterThan(1.5);
            }
          }
        }
      } else if (mode === "drawbridge-moat" || mode === "barbican-moat") {
        expect(assembly!.input.bridges?.some(b => b.kind === "drawbridge")).toBe(true);
        if (mode === "barbican-moat") {
          expect(assembly!.input.outworks.length).toBeGreaterThan(0);
        }
      } else if (mode === "stone-bridge-moat") {
        expect(assembly!.input.bridges?.some(b => b.kind === "stone-arch")).toBe(true);
      } else if (mode === "barbican-flat") {
        expect(assembly!.input.outworks.length).toBeGreaterThan(0);
      }
    },
    240000
  );

  it("keeps a crag's winding approach off the ditch strip before the gate, so the ditch is dug", () => {
    // This crag's way down once turned straight back under the gate past the bridge and left the ditch no length.
    const { doc } = fort(1000, "probe-cliff-crag-stone-bridge-moat-4", false, {
      fortTerrain: "off",
      castle: { position: "auto", size: "auto", siteTerrain: "cliff-crag", approachMode: "stone-bridge-moat" }
    });
    const plan = vectorFortApproachPlan(doc);
    expect(plan?.mode).toBe("stone-bridge-moat");
    expect(plan!.missing).toEqual([]);
    expect(plan!.ditch).toBeDefined();
  }, 240000);

  it.each([
    // A field running off the map and back was cut into an outline meeting itself on the map's edge (`land-use`).
    ["dome", "steep-hill", "auto", 80, "probe-steep-hill-auto-1"],
    // The castle's road wound off the map and back: the crop kept the longer piece, not the castle's way in.
    ["slope", "steep-hill", "barbican-moat", 300, "probe-steep-hill-barbican-moat-2"],
    // The approach itself wound off the map and back: the crop kept the piece without the gate (`gate-access`).
    ["valley", "cliff-crag", "crag-viaduct", 1000, "probe-cliff-crag-crag-viaduct-4"]
  ] as const)(
    "cuts a %s-relief %s fort (%s, %d people) to its map with its land use, way in and gate intact",
    (elevationPreset, siteTerrain, approachMode, population, seed) => {
      const { doc } = fort(population, seed, false, {
        fortTerrain: "off",
        elevationPreset,
        elevationRelief: 30,
        castle: { position: "auto", size: "auto", siteTerrain, approachMode }
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(vectorFortApproachPlan(doc)!.missing).toEqual([]);
    },
    240000
  );

  it("auto-selects and generates crag-viaduct on cliff-crag when approachMode is auto", () => {
    const seed =
      Array.from({ length: 20 }, (_, i) => `f3-auto-${i}`).find(
        s =>
          resolveFortApproachMode({
            explicit: "auto",
            terrain: "cliff-crag",
            isFort: true,
            isMotte: false,
            hasMoat: false,
            seed: s
          }) === "crag-viaduct"
      ) ?? "f3-auto-0";
    const { doc } = fort(220, seed, false, {
      fortTerrain: "off",
      castle: { position: "auto", size: "auto", siteTerrain: "cliff-crag" }
    });
    expect(validateVectorDocument(doc)).toEqual([]);
    const plan = vectorFortApproachPlan(doc);
    expect(plan?.mode).toBe("crag-viaduct");
    expect(doc.environment?.relief?.earthworks.some(w => w.id === `${CASTLE_FEATURE_ID}:approach-ditch`)).toBe(true);
    const assembly = vectorCastleAssembly(doc)!;
    expect(assembly.input.bridges?.some(b => b.kind === "viaduct")).toBe(true);
    expect(assembly.input.bridges?.some(b => b.kind === "drawbridge")).toBe(true);
  }, 240000);

  it("replaces an approach its site terrain cannot carry and says so (fort approach consistency §5.3)", () => {
    const { doc } = fort(120, "a4-natural-crag-viaduct", false, {
      fortTerrain: "off",
      castle: { position: "auto", size: "auto", siteTerrain: "natural", approachMode: "crag-viaduct" }
    });
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(vectorFortApproachPlan(doc)?.mode).toBe("barbican-moat");
    expect(doc.generation!.diagnostics.filter(d => d.code === "castle-approach-incompatible")).toEqual([
      {
        code: "castle-approach-incompatible",
        entityId: `${CASTLE_FEATURE_ID}:approach`,
        severity: "warning",
        reason: "natural/crag-viaduct/barbican-moat"
      }
    ]);
    expect(verifyFortApproach(doc).filter(v => v.rule === "§5.1")).toEqual([]);
  }, 240000);
});

describe("fort interior facility layout & zero exterior camp (docs/plan/ce-meshless-fort-structure-and-relief.md Phase F4)", () => {
  it.each([
    [10, "f4-int-10", "low-hill", "highMedieval"],
    [80, "f4-int-80", "natural", "highMedieval"],
    [250, "f4-int-250", "cliff-crag", "highMedieval"],
    [400, "f4-int-400", "steep-hill", "highMedieval"],
    [1000, "f4-int-1000", "natural", "lateMedieval"],
    [400, "f4-int-roman", "low-hill", "classicalAntiquity"],
    [500, "f4-int-bastion", "natural", "ageOfExploration"],
    [120, "f4-int-motte", "natural", "earlyMedieval"]
  ] as const)(
    "houses 100%% of fort(%i, %s, %s, %s) inside castle with 0 camp buildings and 0 support huts",
    (population, seed, siteTerrain, historicalPeriod) => {
      // A flat castle's ways and training yard (design doc 1 §5.2); a stepped castle's tiers are tested apart.
      const { doc } = fort(population, seed, false, {
        historicalPeriod,
        fortTerrain: "off",
        castle: { position: "auto", size: "auto", siteTerrain }
      });
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      expect(doc.urban!.report.housingBuildings).toBe(0);
      expect(doc.urban!.report.assignedPopulation).toBe(0);

      const layout = vectorFortFacilityLayout(doc);
      expect(layout).toBeDefined();
      expect(layout!.overflowPopulation).toBe(0);
      expect(layout!.castleHoused).toBeGreaterThanOrEqual(population);
      // The ways from each gate and the training yard are kept before any building is set (design doc 1 §5.2).
      const wards = new Set(layout!.facilities.map(f => f.wardId));
      expect(layout!.circulation.some(w => w.wardId === (wards.has("outer") ? "outer" : "inner"))).toBe(true);
      expect(layout!.trainingYard).toBeDefined();
      const kept = [...layout!.circulation.flatMap(w => w.strips), layout!.trainingYard!].map(outer => ({
        outer,
        holes: []
      }));
      for (const f of layout!.facilities)
        expect(regionsOverlap([{ outer: f.footprint, holes: [] }], kept, 0.25), f.id).toBe(false);

      const campEntries = doc.urban!.compound!.entries.filter(e => e.role === "camp");
      expect(campEntries).toHaveLength(0);
      expect(Object.keys(doc.placements).some(id => id.startsWith("compound:camp:"))).toBe(false);
      expect(Object.keys(doc.paths).some(id => id.startsWith("compound:camp-street:"))).toBe(false);

      const assembly = vectorCastleAssembly(doc)!;
      expect(assembly.input.buildings.length).toBeGreaterThan(0);
      expect(assembly.input.buildings.every(b => !!b.fortFacilityId && (b.skirtMeters ?? 0) >= 2)).toBe(true);
      const model = createCastleAssembly(assembly.input);
      expect(model.pickables.length).toBeGreaterThan(0);
      model.dispose();
    },
    240000
  );

  it("spills into exterior camp only as a safety valve when fort size is forced too small (design doc 1 §6.2)", () => {
    const { doc } = fort(800, "f4-overflow", false, {
      fortTerrain: "off",
      historicalPeriod: "highMedieval",
      castle: { position: "auto", size: "small", siteTerrain: "steep-hill" }
    });
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    const layout = vectorFortFacilityLayout(doc)!;
    expect(layout.overflowPopulation).toBeGreaterThan(0);
    expect(doc.urban!.compound!.entries.some(e => e.role === "camp")).toBe(true);
    expectFortClearOfLandform(doc, "steep-hill");
  }, 240000);

  it("camps on easy ground by the roads of a castle too small for its garrison on natural ground", () => {
    const { doc } = fort(900, "cc-mesa-2", false, {
      fortTerrain: "mesa",
      castle: { position: "auto", size: "small" }
    });
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.compound!.entries.some(e => e.role === "camp")).toBe(true);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    const { heightAt } = vectorTerrain(doc);
    for (const { id, position } of Object.values(doc.placements).filter(p => p.id.startsWith("compound:camp:"))) {
      const [x, y] = position,
        fall = Math.hypot(heightAt([x + 5, y]) - heightAt([x - 5, y]), heightAt([x, y + 5]) - heightAt([x, y - 5]));
      expect(fall / 10, id).toBeLessThan(0.25);
    }
  });

  it("generates browser-default fort (population 5000 with default rivers) well under 3 s without hanging", () => {
    const settings: GenerationSettings = {
      ...defaultGenerationSettings(),
      settlementGroup: "fort",
      population: defaultPopulationSettings(5000)
    };
    const editorInput = { seed: "fort-b", settings, frame, lotOccupancy: 1 };
    const request = vectorCityRequest(
      editorInput,
      { ...defaultVectorCityChoices(editorInput), seed: "fort-b", targetPopulation: 5000, mode: "medieval-facilities" },
      () => {
        throw new Error("editor input expected");
      }
    );
    const t0 = performance.now();
    const doc = dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(3000);
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
    const layout = vectorFortFacilityLayout(doc)!;
    expect(layout.facilities.length).toBeGreaterThan(10);
    expect(layout.castleHoused).toBeGreaterThan(2000);
    // The garrison the castle does not house camps outside it; a stepped castle may house it all.
    expect(doc.urban!.compound!.entries.some(e => e.role === "camp") || layout.castleHoused >= 5000).toBe(true);
  });
});
