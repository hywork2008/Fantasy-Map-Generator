import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { containsRegion, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorEnvironment } from "@/city-editor/generators/vector/validation/environment";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { vectorStructures } from "@/city-editor/renderers/vector/structureMassing";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { ditchBand, isMoatPath, isNaturalRiverPath, isTownDitch } from "./townMoat";
import { TOWN_MOAT_ID } from "./townMoatIds";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { waterDistance } from "./urbanPacking";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
function city(seed: string) {
  const settings = {
      ...defaultGenerationSettings(),
      population: defaultPopulationSettings(5000),
      moats: { town: true }
    },
    wall = vectorWallChoice(settings, seed, "ageOfExploration"),
    skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...wall
    });
  return {
    wall,
    skeleton,
    urban: generateVectorUrban(skeleton.document, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 })
  };
}

describe("meshless town moat from the mesh editor's settings (feature parity P4c-2)", () => {
  it("rings the outer wall with a wet moat bridged on every road, and houses everyone", () => {
    const { wall, urban } = city("m3");
    expect(wall.townMoat).toBe(true);
    const moat = urban.paths[TOWN_MOAT_ID];
    expect(moat.role).toBe("river");
    expect(moat.width.leftMeters + moat.width.rightMeters).toBe(12);
    const bridges = Object.values(urban.connections.bridges).filter(b => b.riverAnchor.pathId === TOWN_MOAT_ID);
    expect(bridges.length).toBeGreaterThanOrEqual(3);
    // No road surface over the moat is left without a deck, and no house stands in it.
    expect(regionBoolean([pathSurface(moat)], [pathSurface(urban.paths["auto-wall"])], "intersection")).toHaveLength(0);
    expect(allVectorWater(urban).length).toBeGreaterThan(0);
    expect(urban.urban!.report.unplacedPopulation).toBe(0);
    expect(regionArea(pathSurface(moat))).toBeGreaterThan(0);
  });

  it("keeps the wall without a moat and says so when no turn bridges every road squarely", () => {
    // Roads are laid square through their gates (pre-acceptance U1), so most outlines now take a moat; seed m39
    // (m19 before U1, m39 before a bastioned wall took bastions by its size) still finds no turn whose moat every
    // road crosses on one straight piece.
    const { skeleton } = city("m59");
    expect(skeleton.document.paths[TOWN_MOAT_ID]).toBeUndefined();
    expect(skeleton.document.generation!.diagnostics.map(d => d.code)).toContain("town-moat-unplaced");
  });

  it("keeps a town moat around an organic walled city with an inner-wall castle", () => {
    const seed = "audit-city-02",
      settings = {
        ...defaultGenerationSettings(),
        historicalPeriod: "highMedieval" as const,
        wallShape: "organic" as const,
        population: defaultPopulationSettings(4000),
        moats: { town: true, castle: true },
        config: {
          ...defaultGenerationSettings().config,
          coast: "none" as const,
          rivers: [],
          features: {
            ...defaultGenerationSettings().config.features,
            walls: true,
            citadel: true,
            plaza: true,
            temple: true
          }
        }
      },
      wall = vectorWallChoice(settings, seed, "highMedieval"),
      skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...wall
      }).document;
    expect(skeleton.paths[TOWN_MOAT_ID]).toBeDefined();
    expect(skeleton.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
    expect(
      Object.values(skeleton.connections.bridges).filter(b => b.riverAnchor?.pathId === TOWN_MOAT_ID).length
    ).toBeGreaterThan(0);
    expect(skeleton.generation?.diagnostics.map(d => d.code)).not.toContain("town-moat-unplaced");
    expect(skeleton.generation?.diagnostics.map(d => d.code)).not.toContain("castle-unplaced");
    // Artificial town and castle moats are not treated as natural river water for district classification.
    expect(waterDistance(skeleton, skeleton.site!.domain)).toBe(Infinity);
    expect(Object.values(skeleton.paths).filter(isNaturalRiverPath)).toEqual([]);
    expect(isMoatPath({ id: TOWN_MOAT_ID, role: "river" })).toBe(true);
    expect(isMoatPath({ id: "feature:castle:moat", role: "river" })).toBe(true);
    expect(isMoatPath({ id: "river:0", role: "river" })).toBe(false);
    expect(isMoatPath({ id: "road:0", role: "road" })).toBe(false);
    expect(isNaturalRiverPath({ id: TOWN_MOAT_ID, role: "river" })).toBe(false);
    expect(isNaturalRiverPath({ id: "feature:castle:moat", role: "river" })).toBe(false);
    expect(isNaturalRiverPath({ id: "river:0", role: "river" })).toBe(true);
    expect(isNaturalRiverPath({ id: "road:0", role: "road" })).toBe(false);
    expect(validateVectorEnvironment(skeleton)).toEqual([]);

    // Moving a castle structure onto the town moat must still fail environment validation.
    const bad = structuredClone(skeleton);
    const moatPt = samplePath(bad.paths[TOWN_MOAT_ID])[0].point;
    const structure = bad.environment!.features[CASTLE_FEATURE_ID].pieces.find(p => p.role !== "ground")!;
    const [ox, oy] = structure.polygon.outer[0];
    structure.polygon = {
      outer: structure.polygon.outer.map(([x, y]) => [x - ox + moatPt[0], y - oy + moatPt[1]]),
      holes: []
    };
    expect(validateVectorEnvironment(bad).length).toBeGreaterThan(0);
  });
});

describe("a town moat on sloping ground (docs/plan/ce-meshless-walled-city-medieval-fixes.md D1)", () => {
  it("is a dry ditch that leaves the river below its banks and its water gates' arches", () => {
    const seed = "ap-27",
      base = defaultGenerationSettings(),
      settings = {
        ...base,
        historicalPeriod: "lateMedieval" as const,
        elevationPreset: "valley" as const,
        population: defaultPopulationSettings(5000),
        moats: { town: true },
        config: {
          ...base.config,
          rivers: ["through" as const],
          features: { ...base.config.features, walls: true, citadel: false }
        }
      },
      doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...vectorWallChoice(settings, seed, "lateMedieval")
      }).document,
      terrain = vectorTerrain(doc),
      parts = vectorStructures(doc).flatMap(s => s.parts),
      gates = Object.values(doc.connections.gates).filter(g => g.kind === "water");
    expect(doc.paths[TOWN_MOAT_ID]).toBeUndefined();
    expect(doc.generation!.diagnostics.map(d => d.code)).toContain("town-moat-dry");
    expect(doc.environment!.relief!.earthworks.some(isTownDitch)).toBe(true);
    expect(validateVectorEnvironment(doc)).toEqual([]);
    expect(gates.length).toBeGreaterThan(0);
    for (const gate of gates) {
      const at = evaluateAnchor(doc.paths[gate.wallPathId], gate.anchor),
        arch = parts.find(p => p.id === `gate:${gate.id}:lintel`);
      // Headroom for a river cargo boat, 4 m over the water.
      expect(arch!.baseElevationsMeters![0]).toBeGreaterThanOrEqual(terrain.waterAt(at)! + 4);
    }
  });
});

describe("a town moat by the sea (docs/plan/ce-meshless-walled-city-medieval-fixes.md D7)", () => {
  const coastal = (seed: string, elevationPreset: "flat" | "slope") => {
    const base = defaultGenerationSettings(),
      settings = {
        ...base,
        historicalPeriod: "highMedieval" as const,
        wallShape: "round" as const,
        elevationPreset,
        population: defaultPopulationSettings(5000),
        moats: { town: true },
        config: {
          ...base.config,
          coast: "cape" as const,
          rivers: [],
          features: { ...base.config.features, walls: true, citadel: false, port: false }
        }
      },
      doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...vectorWallChoice(settings, seed, "highMedieval")
      }).document;
    return { doc, sea: doc.site!.water.filter(w => !w.riverPathId).flatMap(w => w.polygons) };
  };
  const area = (regions: ReturnType<typeof regionBoolean>) => regions.reduce((n, r) => n + regionArea(r), 0);

  it("is dug on the land side only, from shore to shore, and drawn no farther than the shore", () => {
    const { doc, sea } = coastal("sea-moat-1", "flat"),
      moat = doc.paths[TOWN_MOAT_ID],
      line = samplePath(moat).map(s => s.point);
    expect(pathIsClosed(moat)).toBe(false);
    for (const end of [line[0], line.at(-1)!]) expect(containsRegion(sea, end)).toBe(true);
    // Its two mouths, not a stretch of it.
    expect(area(regionBoolean([pathSurface(moat)], sea, "intersection"))).toBeLessThan(250);
    const drawn = vectorRenderData(doc).surfaces.find(s => s.id === TOWN_MOAT_ID)!;
    expect(area(regionBoolean(drawn.polygons, sea, "intersection"))).toBeLessThan(0.1);
  });

  it("keeps a dry ditch off the shore", () => {
    const { doc, sea } = coastal("sea-moat-1", "slope"),
      ditch = doc.environment!.relief!.earthworks.filter(isTownDitch) as Parameters<typeof ditchBand>[0][];
    expect(ditch.length).toBeGreaterThan(0);
    expect(area(regionBoolean(ditch.map(ditchBand), sea, "intersection"))).toBeLessThan(0.1);
  });
});
